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
  // NUNCA sobrescrever o trabalho de outro aparelho (29/12/2026: um computador
  // com a lista de usuários de 15/12 aberta apagou 4 usuários ao cadastrar um
  // novo). Cada gravação agora:
  //   1. busca a versão atual da chave no servidor;
  //   2. junta as mudanças DESTE aparelho (o que mudou desde a versão em que ele
  //      se baseou — `_base`) com a versão do servidor (merge de 3 vias);
  //   3. grava só se o servidor ainda estiver naquela versão (updated_at) —
  //      se outro aparelho gravou no meio, repete o passo 1;
  //   4. aplica o resultado juntado na memória deste aparelho.
  // `_base` nunca fica mais nova do que o que a memória deste aparelho tem:
  // é o que garante que "não está aqui" só vira exclusão quando foi mesmo
  // excluído aqui.
  let _sbClient = null;
  const _base   = new Map();   // key → versão em que a memória deste aparelho se baseia
  const _updAt  = new Map();   // key → updated_at mais recente que este aparelho viu
  const _pend   = new Map();   // key → valor local esperando para subir
  const _voando = new Set();   // keys com gravação em andamento
  const _timers = {};

  const _json = v => JSON.stringify(v === undefined ? null : v);
  const _igual = (a, b) => a === b || _json(a) === _json(b);
  const _ehObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const _copia = v => (v === undefined ? undefined : JSON.parse(_json(v)));
  // updated_at chega em formatos diferentes (select / realtime): compara como número
  const _ts = v => { const t = Date.parse(String(v || '').replace(' ', 'T').replace(/\+00$/, '+00:00')); return Number.isFinite(t) ? t : 0; };

  // Identidade de um elemento de lista: o id, se tiver; senão o conteúdo
  function _chaves(arr) {
    const vistos = new Map();
    return (arr || []).map(el => {
      const k0 = _ehObj(el) && el.id !== undefined && el.id !== null ? 'i:' + _json(el.id) : 'j:' + _json(el);
      const n = vistos.get(k0) || 0; vistos.set(k0, n + 1);
      return n ? k0 + '#' + n : k0;
    });
  }

  function _mergeLista(B, L, R) {
    B = Array.isArray(B) ? B : []; R = Array.isArray(R) ? R : [];
    const kB = _chaves(B), kL = _chaves(L), kR = _chaves(R);
    const mB = new Map(kB.map((k, i) => [k, B[i]]));
    const mR = new Map(kR.map((k, i) => [k, R[i]]));
    const mL = new Map(kL.map((k, i) => [k, L[i]]));
    const out = [], usados = new Set();
    // ids numéricos já usados (para renumerar um item novo que colida)
    let maxId = 0;
    for (const a of [B, L, R]) for (const el of a) if (_ehObj(el) && typeof el.id === 'number') maxId = Math.max(maxId, el.id);
    kL.forEach((k, i) => {
      const l = L[i];
      if (mB.has(k)) {
        const b = mB.get(k);
        if (mR.has(k)) { out.push(_merge(b, l, mR.get(k))); usados.add(k); }
        else if (!_igual(l, b)) out.push(l);            // apagado lá, editado aqui: mantém
        // apagado lá e intocado aqui: some
      } else if (mR.has(k)) {
        const r = mR.get(k); usados.add(k);
        if (_igual(l, r) || !(_ehObj(l) && k.startsWith('i:'))) out.push(_merge(undefined, l, r));
        else {
          // os dois criaram um item com o mesmo id: fica o do servidor e o daqui ganha id novo
          out.push(r);
          if (typeof l.id === 'number') { const n = { ...l, id: ++maxId }; console.warn('[db] id repetido, renumerado', l.id, '→', n.id); out.push(n); }
          else out.push(l);
        }
      } else out.push(l);                                // criado aqui
    });
    kR.forEach((k, i) => {
      if (usados.has(k) || mL.has(k)) return;
      if (!mB.has(k)) { out.push(R[i]); return; }        // criado em outro aparelho
      if (!_igual(R[i], mB.get(k))) out.push(R[i]);     // apagado aqui, mas editado lá: mantém
    });
    return out;
  }

  // Merge de 3 vias: B = base deste aparelho, L = local, R = servidor
  function _merge(B, L, R) {
    if (_igual(L, B)) return R;                         // aqui não mudou nada: vale o servidor
    if (_igual(R, B) || R === undefined && B === undefined) return L; // lá não mudou: vale o daqui
    if (_igual(L, R)) return L;
    if (Array.isArray(L) && (Array.isArray(R) || R === undefined)) return _mergeLista(B, L, R);
    if (_ehObj(L) && _ehObj(R)) {
      const b = _ehObj(B) ? B : {}, out = {};
      for (const k of new Set([...Object.keys(R), ...Object.keys(L), ...Object.keys(b)])) {
        const v = _merge(b[k], L[k], R[k]);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    if (typeof L === 'number' && typeof R === 'number') return Math.max(L, R); // contadores
    return L === undefined ? R : L;                       // conflito simples: vale a última edição
  }

  // Valor do servidor chegando (realtime, recarga): aplica se não houver
  // gravação deste aparelho em curso — ela mesma vai juntar e aplicar.
  function _aplicarRemoto(key, value, updatedAt) {
    if (_pend.has(key) || _voando.has(key)) return false;
    if (updatedAt && _updAt.get(key) && _ts(updatedAt) < _ts(_updAt.get(key))) return false;
    if (updatedAt) _updAt.set(key, updatedAt);
    if (_igual(_remoteCache.get(key), value)) return false;
    _remoteCache.set(key, value);
    _cacheLocal(key, value);
    let naMemoria = false;
    try { naMemoria = window._vtpSetGlobal?.(key, value) === true; } catch (_) {}
    // Só avança a base se a memória deste aparelho recebeu o valor novo
    if (naMemoria) _base.set(key, _copia(value));
    return true;
  }

  function _pushToSupabase(key, value) {
    if (!_sbClient) return;
    _pend.set(key, value);
    clearTimeout(_timers[key]);
    _timers[key] = setTimeout(() => _enviar(key), 400);
  }

  // Quem gravou e de qual aparelho: vai para o histórico do banco (kv_store_hist)
  function _identificar() {
    try {
      let ap = localStorage.getItem('vtp_aparelho');
      if (!ap) { ap = 'ap-' + Math.random().toString(36).slice(2, 8); localStorage.setItem('vtp_aparelho', ap); }
      const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
      const h = _sbClient?.rest?.headers;
      if (h) { h['x-vtp-usuario'] = encodeURIComponent(u ? `${u.name} (nº ${u.id})` : 'sem login'); h['x-vtp-aparelho'] = encodeURIComponent(ap + ' · ' + (navigator.userAgent || '').slice(0, 80)); }
    } catch (_) {}
  }

  async function _enviar(key) {
    if (_voando.has(key) || !_pend.has(key)) return;
    _voando.add(key);
    let L;
    try {
      while (_pend.has(key)) {
        L = _copia(_pend.get(key)); _pend.delete(key);
        const B = _base.get(key);
        let M, upd = null, ok = false;
        for (let t = 0; t < 8 && !ok; t++) {
          const { data, error } = await _sbClient.from('kv_store').select('value, updated_at').eq('key', key).maybeSingle();
          if (error) throw error;
          if (!data) {
            const r = await _sbClient.from('kv_store').insert({ key, value: L }).select('updated_at');
            if (!r.error) { M = L; upd = r.data?.[0]?.updated_at || null; ok = true; }
            continue;                                   // outro aparelho criou antes: junta na próxima volta
          }
          M = _merge(B, L, data.value);
          if (_igual(M, data.value)) { upd = data.updated_at; ok = true; break; }
          if (window._vtpOwnWrites) { window._vtpOwnWrites.add(key); setTimeout(() => window._vtpOwnWrites.delete(key), 4000); }
          _identificar();
          const r = await _sbClient.from('kv_store').update({ value: M }).eq('key', key).eq('updated_at', data.updated_at).select('updated_at');
          if (r.error) {
            // Trava do banco (gravação que apagaria várias pessoas): não insiste,
            // recarrega a versão certa e avisa
            if (/gravação bloqueada/.test(r.error.message || '')) {
              console.error('[db]', r.error.message);
              if (typeof toast === 'function') toast('Gravação bloqueada para não apagar cadastros. A tela foi atualizada — refaça a alteração.', 'err');
              _base.set(key, _copia(data.value)); _remoteCache.set(key, data.value); _cacheLocal(key, data.value);
              try { window._vtpSetGlobal?.(key, data.value); window._vtpOnRealtimeUpdate?.(key); } catch (_) {}
              ok = 'bloqueado'; break;
            }
            throw r.error;
          }
          if (r.data?.length) { upd = r.data[0].updated_at; ok = true; }
          else await new Promise(res => setTimeout(res, 150 + Math.random() * 350)); // alguém gravou no meio
        }
        if (!ok) throw new Error('conflito persistente');
        if (ok === 'bloqueado') continue;
        if (upd) _updAt.set(key, upd);
        const mais = _pend.has(key);
        let naMemoria = _igual(M, L);
        if (!naMemoria && !mais) {
          _remoteCache.set(key, M); _cacheLocal(key, M);
          try { naMemoria = window._vtpSetGlobal?.(key, _copia(M)) === true; } catch (_) {}
          if (naMemoria) try { window._vtpOnLocalWrite?.(key); } catch (_) {}
        }
        _base.set(key, naMemoria ? M : L);
      }
    } catch (e) {
      console.warn('[db] push error:', key, e?.message);
      // Não perde a gravação: tenta de novo daqui a pouco
      if (!_pend.has(key) && L !== undefined) _pend.set(key, L);
      clearTimeout(_timers[key]);
      _timers[key] = setTimeout(() => _enviar(key), 5000);
    } finally {
      _voando.delete(key);
    }
  }

  // Aparelho parado muito tempo (aba em segundo plano, tablet dormindo,
  // realtime caído): busca o que mudou no servidor desde então.
  let _ultimaRecarga = 0, _recarregando = false;
  async function recarregarAlterados() {
    if (!_sbClient || _recarregando) return 0;
    _recarregando = true;
    try {
      const { data, error } = await _sbClient.from('kv_store').select('key, updated_at');
      if (error || !data) return 0;
      const mudaram = data.filter(r => !_updAt.get(r.key) || _ts(r.updated_at) > _ts(_updAt.get(r.key))).map(r => r.key);
      let n = 0;
      for (let i = 0; i < mudaram.length; i += 20) {
        const { data: vals } = await _sbClient.from('kv_store').select('key, value, updated_at').in('key', mudaram.slice(i, i + 20));
        for (const r of vals || []) if (_aplicarRemoto(r.key, r.value, r.updated_at)) {
          n++; try { window._vtpOnRealtimeUpdate?.(r.key); } catch (_) {}
        }
      }
      _ultimaRecarga = Date.now();
      return n;
    } catch (_) { return 0; } finally { _recarregando = false; }
  }
  let _escondidoEm = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { _escondidoEm = Date.now(); return; }
    if (Date.now() - _escondidoEm > 20e3) recarregarAlterados();
  });
  window.addEventListener('online', () => { recarregarAlterados(); for (const k of _pend.keys()) _enviar(k); });
  setInterval(() => { if (!document.hidden && Date.now() - _ultimaRecarga > 3 * 60e3) recarregarAlterados(); }, 60e3);

  function subscribeRealtime() {
    if (!_sbClient) return;
    let conectouAntes = false;
    _sbClient.channel('vtp-kv-live')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'kv_store' }, payload => {
        const key = payload.new?.key;
        const value = payload.new?.value;
        if (!key || value === undefined) return;
        if (_aplicarRemoto(key, value, payload.new?.updated_at)) window._vtpOnRealtimeUpdate?.(key);
      })
      .subscribe(status => {
        // Reconectou depois de cair: o que mudou enquanto estava fora não chegou
        if (status === 'SUBSCRIBED') { if (conectouAntes) recarregarAlterados(); conectouAntes = true; }
      });
  }

  async function syncFromSupabase(client) {
    window._vtpSb = client;
    try {
      const { data, error } = await client.from('kv_store').select('key, value, updated_at');
      // Sync falhou: NÃO habilita push. Sem os dados remotos, qualquer save
      // (inclusive os seeds de data.js) sobrescreveria o Supabase com default.
      if (error) { console.warn('[db] sync error:', error.message); return false; }
      _sbClient = client;
      const remoteKeys = new Set((data || []).map(r => r.key));
      // Sincroniza dados do Supabase → memória + localStorage
      for (const row of (data || [])) {
        _remoteCache.set(row.key, row.value);
        _cacheLocal(row.key, row.value);
        _base.set(row.key, _copia(row.value));
        _updAt.set(row.key, row.updated_at);
      }
      _ultimaRecarga = Date.now();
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

  // Lê a versão atual de uma chave direto do servidor e aplica (usar antes de
  // decisões que não podem partir de dado velho, ex.: número de usuário novo)
  async function atualizarChave(key) {
    if (!_sbClient) return false;
    if (_pend.has(key) || _voando.has(key)) await esperarGravacao(key);
    const { data, error } = await _sbClient.from('kv_store').select('value, updated_at').eq('key', key).maybeSingle();
    if (error || !data) return false;
    _aplicarRemoto(key, data.value, data.updated_at);
    return true;
  }
  async function esperarGravacao(key, ms = 15000) {
    const ate = Date.now() + ms;
    while ((_pend.has(key) || _voando.has(key)) && Date.now() < ate) await new Promise(r => setTimeout(r, 120));
    return !_pend.has(key) && !_voando.has(key);
  }
  async function chavesExistentes(prefixo) {
    if (!_sbClient) return [];
    const { data } = await _sbClient.from('kv_store').select('key').like('key', prefixo + '%');
    return (data || []).map(r => r.key);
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

  return { _get, _set, _remove, get, set, healthCheck, usage, exportAll, syncFromSupabase, subscribeRealtime,
           recarregarAlterados, atualizarChave, esperarGravacao, chavesExistentes, _aplicarRemoto, _merge };

})();
