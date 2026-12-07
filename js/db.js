/**
 * VTP Compras — Vai Ter Pizza!
 * db.js — Camada de serviço de dados
 *
 * Abstrai todo o acesso ao localStorage com:
 *  - try/catch em todas as operações (sem crash por JSON corrompido)
 *  - tratamento de QuotaExceededError
 *  - interface pronta para substituição por Supabase na Fase 0
 *
 * USO:
 *   db._get('vtp_items', [])     — lê e parseia, retorna default em caso de erro
 *   db._set('vtp_items', value)  — serializa e salva, retorna bool de sucesso
 *   db.get.<entidade>()          — atalho semântico por entidade
 *   db.set.<entidade>(valor)     — atalho semântico por entidade
 */

const db = (() => {

  // ── Primitivas seguras ─────────────────────────────────────────

  // Cópia em memória do que veio do Supabase. Se o localStorage estourar a
  // cota (Safari/iOS ~5MB), _get cai aqui em vez de devolver o default —
  // senão data.js "semeia" a entidade vazia e sobrescreve o Supabase.
  const _remoteCache = new Map();

  // Grava o cache local; se não couber (cota cheia — o kv_store passa de 5 MB),
  // APAGA a cópia antiga da chave. Senão o localStorage fica com o valor velho e
  // _get (que lê o localStorage primeiro) devolve dado desatualizado pra sempre,
  // mesmo com o valor novo já em _remoteCache.
  function _cacheLocal(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); return true; }
    catch (e) {
      try { localStorage.removeItem(key); } catch (_) {}
      return false;
    }
  }

  function _get(key, defaultVal) {
    try {
      const raw = localStorage.getItem(key);
      if (raw === null || raw === undefined) {
        if (_remoteCache.has(key)) {
          const v = _remoteCache.get(key);
          return (v === null || v === undefined) ? defaultVal : v;
        }
        return defaultVal;
      }
      const parsed = JSON.parse(raw);
      return (parsed === null || parsed === undefined) ? defaultVal : parsed;
    } catch (e) {
      console.warn(`[db] Falha ao ler "${key}":`, e.message);
      return defaultVal;
    }
  }

  // ── Supabase sync ─────────────────────────────────────────────
  let _sbClient = null;
  const _debouncers = {};

  // Chaves que o kv_store não aceita mais por escrita direta (F2 do Supabase Auth):
  // vtp_users / vtp_perms vão pelas RPCs usuarios_salvar / perfis_salvar (ver
  // saveU / savePerms em data.js); vtp_pass_* e vtp_reset_tokens saíram do app.
  const _KV_PROTEGIDAS = new Set(['vtp_users', 'vtp_perms', 'vtp_reset_tokens']);
  const _kvProtegida = key => _KV_PROTEGIDAS.has(key) || String(key).startsWith('vtp_pass_');

  function _pushToSupabase(key, value) {
    if (!_sbClient || _kvProtegida(key)) return;
    clearTimeout(_debouncers[key]);
    _debouncers[key] = setTimeout(async () => {
      try {
        // Marca como escrita própria para suprimir echo do Realtime
        if (window._vtpOwnWrites) { window._vtpOwnWrites.add(key); setTimeout(() => window._vtpOwnWrites.delete(key), 4000); }
        await _sbClient.from('kv_store').upsert({ key, value }, { onConflict: 'key' });
      } catch (e) {
        console.warn('[db] push error:', e?.message);
      }
    }, 400);
  }

  function subscribeRealtime() {
    if (!_sbClient) return;
    _sbClient.channel('vtp-kv-live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'kv_store' }, payload => {
        const key = payload.new?.key;
        const value = payload.new?.value;
        if (!key || value === undefined) return;
        _remoteCache.set(key, value);
        _cacheLocal(key, value);
        window._vtpSetGlobal?.(key, value);
        window._vtpOnRealtimeUpdate?.(key);
      })
      .subscribe();
  }

  async function syncFromSupabase(client) {
    window._vtpSb = client;
    try {
      const { data, error } = await client.from('kv_store').select('key, value');
      // Sync falhou: NÃO habilita push. Sem os dados remotos, qualquer save
      // (inclusive os seeds de data.js) sobrescreveria o Supabase com default.
      if (error) { console.warn('[db] sync error:', error.message); return false; }
      _sbClient = client;
      const remoteKeys = new Set((data || []).map(r => r.key));
      // Sincroniza dados do Supabase → memória + localStorage
      for (const row of (data || [])) {
        _remoteCache.set(row.key, row.value);
        _cacheLocal(row.key, row.value);
      }
      // Remove do localStorage chaves vtp_ que não existem mais no Supabase
      const VTP_KEYS = Object.values(ENTITY_MAP || {});
      for (const key of VTP_KEYS) {
        if (!remoteKeys.has(key)) {
          try { localStorage.removeItem(key); } catch (_) {}
        }
      }
      return remoteKeys.size;
    } catch (e) {
      console.warn('[db] sync exception:', e?.message);
      return false;
    }
  }

  function _set(key, value) {
    _remoteCache.set(key, value);
    _pushToSupabase(key, value);
    try { window._vtpOnLocalWrite?.(key); } catch (_) {}
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      if (e.name === 'QuotaExceededError' || e.code === 22) {
        console.error('[db] localStorage cheio:', e);
        try { localStorage.removeItem(key); } catch (_) {} // não deixa a cópia antiga valendo
        // Já foi pro Supabase e está na memória — localStorage é só cache.
        if (_sbClient) return true;
        if (typeof toast === 'function') {
          toast(
            'Armazenamento local cheio. Exporte os dados ou limpe o histórico em Configurações.',
            'err'
          );
        }
      } else {
        console.error(`[db] Falha ao salvar "${key}":`, e.message);
      }
      return false;
    }
  }

  function _remove(key) {
    try { localStorage.removeItem(key); return true; }
    catch (e) { console.warn(`[db] Falha ao remover "${key}":`, e.message); return false; }
  }

  // ── Verificação de saúde do storage ───────────────────────────

  function healthCheck() {
    const probe = '__vtp_probe__';
    try {
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
      return { ok: true };
    } catch (e) {
      return { ok: false, reason: e.message };
    }
  }

  // ── Cálculo de uso ────────────────────────────────────────────

  function usage() {
    try {
      let total = 0;
      for (const key of Object.keys(localStorage)) {
        total += (localStorage.getItem(key) || '').length * 2;
      }
      return { bytes: total, kb: (total / 1024).toFixed(1), mb: (total / 1048576).toFixed(2) };
    } catch (e) {
      return { bytes: 0, kb: '0', mb: '0' };
    }
  }

  // ── Export completo (backup) ───────────────────────────────────

  function exportAll() {
    const snapshot = {};
    const VTP_KEYS = [
      'vtp_items','vtp_suppliers','vtp_users','vtp_ordens','vtp_listas',
      'vtp_cycle_history','vtp_price_history','vtp_carrinho','vtp_forn_memoria',
      'vtp_prestadores','vtp_terceirizados','vtp_funcionarios',
      'vtp_emp_terceir','vtp_emp_cargos','vtp_emp_tipos_desp','vtp_emp_cat_insumo',
      'vtp_emp_ausencias','vtp_rh_escalas','vtp_rh_presencas','vtp_rh_horasextras',
      'vtp_rh_materiais','vtp_rh_periodos','vtp_rh_config','vtp_rh_diaristas',
      'vtp_rh_avaliacoes','vtp_sabores','vtp_produtos','vtp_produtos_pizza','vtp_opcoes','vtp_cw_mapa','vtp_canais_comissao','vtp_perms','vtp_config',
      'vtp_movimentacoes','vtp_hist_contagens','vtp_contagensInv',
      'vtp_manut_itens','vtp_manut_cats_cfg','vtp_manut_grupos',
      'vtp_inv_locs','vtp_inv_cats','vtp_est_tipos_contagem','vtp_ck_turnos','vtp_tipos_lista',
      'vtp_auditlog','vtp_alertas',
      'vtp_etiq_metodos','vtp_etiq_validades','vtp_etiquetas','vtp_etiq_pontos',
    ];
    for (const key of VTP_KEYS) {
      const val = _get(key, null);
      if (val !== null) snapshot[key] = val;
    }
    snapshot._exported_at = new Date().toISOString();
    snapshot._version     = _get('vtp_v', '');
    return snapshot;
  }

  // ── Atalhos semânticos por entidade ───────────────────────────
  // get.<entidade>() / set.<entidade>(val)
  // Prontos para substituição por chamadas ao Supabase na Fase 0.

  const ENTITY_MAP = {
    items:             'vtp_items',
    suppliers:         'vtp_suppliers',
    users:             'vtp_users',
    ordens:            'vtp_ordens',
    listas:            'vtp_listas',
    cycleHistory:      'vtp_cycle_history',
    priceHistory:      'vtp_price_history',
    carrinho:          'vtp_carrinho',
    fornMemoria:       'vtp_forn_memoria',
    prestadores:       'vtp_prestadores',
    terceirizados:     'vtp_terceirizados',
    funcionarios:      'vtp_funcionarios',
    terceirFuncoes:    'vtp_emp_terceir',
    funcCargos:        'vtp_emp_cargos',
    tiposDesperdicio:  'vtp_emp_tipos_desp',
    categoriasInsumo:  'vtp_emp_cat_insumo',
    tiposAusencia:     'vtp_emp_ausencias',
    rhEscalas:         'vtp_rh_escalas',
    rhPresencas:       'vtp_rh_presencas',
    rhHorasExtras:     'vtp_rh_horasextras',
    rhMateriais:       'vtp_rh_materiais',
    rhPeriodos:        'vtp_rh_periodos',
    rhConfig:          'vtp_rh_config',
    rhDiaristas:       'vtp_rh_diaristas',
    rhAvaliacoes:      'vtp_rh_avaliacoes',
    sabores:           'vtp_sabores',
    produtos:          'vtp_produtos',
    produtosPizza:     'vtp_produtos_pizza',
    opcoes:            'vtp_opcoes',
    cwMapa:            'vtp_cw_mapa',
    perms:             'vtp_perms',
    config:            'vtp_config',
    movimentacoes:     'vtp_movimentacoes',
    histContagens:     'vtp_hist_contagens',
    contagensInv:      'vtp_contagensInv',
    manutItens:        'vtp_manut_itens',
    manutCats:         'vtp_manut_cats_cfg',
    manutGrupos:       'vtp_manut_grupos',
    inventarioLocs:    'vtp_inv_locs',
    inventarioCats:    'vtp_inv_cats',
    tiposContagem:     'vtp_est_tipos_contagem',
    checklistTurnos:   'vtp_ck_turnos',
    tiposLista:        'vtp_tipos_lista',
    auditLog:          'vtp_auditlog',
    alertas:           'vtp_alertas',
    desperdicios:      'vtp_desperdicios',
    manutSessoes:      'vtp_manut_sessoes',
    etiqMetodos:       'vtp_etiq_metodos',
    etiqValidades:     'vtp_etiq_validades',
    etiquetas:         'vtp_etiquetas',
    etiqPontos:        'vtp_etiq_pontos',
  };

  const get = {};
  const set = {};

  for (const [entity, key] of Object.entries(ENTITY_MAP)) {
    const isArray  = !['fornMemoria','rhConfig','config','perms','manutCats','manutGrupos',
                       'inventarioCats','terceirFuncoes','funcCargos','tiposLista'].includes(entity);
    get[entity] = () => _get(key, isArray ? [] : {});
    set[entity] = (val) => _set(key, val);
  }

  // ── Interface pública ─────────────────────────────────────────

  // Cache local de uma chave protegida depois que a RPC gravou (ou para desfazer
  // uma edição local recusada pelo servidor), sem tentar o upsert direto.
  function _setLocal(key, value) {
    _remoteCache.set(key, value);
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (_) {}
  }

  return { _get, _set, _setLocal, _remove, get, set, healthCheck, usage, exportAll, syncFromSupabase, subscribeRealtime };

})();
