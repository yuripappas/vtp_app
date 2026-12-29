/**
 * VTP360 — Etiquetagem
 * Módulo completo de etiquetagem para cozinha profissional
 * Inspirado na Suflex · Integrado com items, users e funcionarios do app
 *
 * Wizard de impressão + Validades + Produção + Cadastros. Impressão física
 * via fila (etiq_print_jobs) + Supabase Realtime — ver print-agent/.
 */

// ═══════════════════════════════════════════════════════════════
// ESTADO E CONSTANTES
// ═══════════════════════════════════════════════════════════════

const ETQ_METODOS_DEFAULT = [
  { id: 'resf',       nome: 'Resfriado',      status: null,          icone: 'wind',        cor: '#0EA5E9' },
  { id: 'resf_amos',  nome: 'Resfriado',      status: 'Amostra',     icone: 'wind',        cor: '#0EA5E9' },
  { id: 'resf_desc',  nome: 'Resfriado',      status: 'Descongelando', icone: 'wind',      cor: '#0EA5E9' },
  { id: 'resf_pist',  nome: 'Resfriado',      status: 'Pista fria',  icone: 'wind',        cor: '#0EA5E9' },
  { id: 'cong',       nome: 'Congelado',      status: null,          icone: 'thermometer', cor: '#6366F1' },
  { id: 'cong_amos',  nome: 'Congelado',      status: 'Amostra',     icone: 'thermometer', cor: '#6366F1' },
  { id: 'tamb',       nome: 'Temp. Ambiente', status: null,          icone: 'sun',         cor: '#F59E0B' },
];

// Mapa de ícones por categoria — usa exatamente os mesmos nomes que aparecem
// em item.cat (vindos do Cardápio Web ou cadastrados manualmente).
// Qualquer categoria não listada recebe o ícone genérico 'package'.
const ETQ_CAT_ICONS = {
  // Preparados / Produção interna
  'Produção Interna':   'chef-hat',
  'Preparados':         'chef-hat',
  'Processados':        'chef-hat',

  // Laticínios e derivados
  'Laticínios':         'droplets',
  'Queijos':            'droplets',

  // Proteínas
  'Proteínas':          'flame',
  'Carnes e Frios':     'flame',
  'Carnes':             'flame',
  'Frios':              'flame',

  // Massas / farinhas
  'Massas':             'layers',
  'Massas e Farinhas':  'layers',
  'Farinhas':           'layers',

  // Molhos / temperos
  'Molhos':             'droplets',
  'Molhos e Temperos':  'droplets',
  'Molhos e Pastas':    'droplets',
  'Temperos':           'tag',

  // Embalagens
  'Embalagens':         'box',
  'Descartáveis':       'box',

  // Bebidas
  'Bebidas':            'coffee',

  // Hortifruti / vegetais
  'Hortifruti':         'leaf',
  'Vegetais':           'leaf',
  'Frutas':             'leaf',

  // Higiene / limpeza
  'Limpeza':            'sparkles',
  'Higiene/Limpeza':    'sparkles',
  'Higiene':            'sparkles',

  // Secos / grãos
  'Secos':              'archive',
  'Grãos':              'archive',

  // Sobremesas / doces
  'Sobremesas':         'star',
  'Doces':              'star',

  // Outros
  'Outros':             'package',
};

// Retorna o ícone para qualquer categoria, com fallback genérico
function _etqIconCat(cat) {
  if (!cat) return 'package';
  if (ETQ_CAT_ICONS[cat]) return ETQ_CAT_ICONS[cat];
  const lower = cat.toLowerCase();
  for (const [key, icon] of Object.entries(ETQ_CAT_ICONS)) {
    if (lower.includes(key.toLowerCase()) || key.toLowerCase().includes(lower)) return icon;
  }
  return 'package';
}

// Normaliza o nome da categoria para exibição.
// Garante consistência mesmo que itens antigos ainda tenham 'Produção Interna'.
function _etqCatDisplay(item) {
  if (!item) return 'Outros';
  const cat = item.cat || '';
  if (item.isProd || cat.toLowerCase().includes('produção') || cat.toLowerCase().includes('interno')) return 'Processados';
  return cat || 'Outros';
}

// Categoria "virtual" do wizard: todos os processados, de qualquer categoria
const ETQ_CAT_PROCESSADOS = 'PROCESSADOS';
function _etqItensDaCat(lista, cat) {
  return cat === ETQ_CAT_PROCESSADOS ? lista.filter(i => i.isProd) : lista.filter(i => (i.cat || 'Outros') === cat);
}

// Estado do módulo
let _etqTab    = 'imprimir';
window._vtpGetTab_etiquetagem = () => _etqTab;
window._vtpSetTab_etiquetagem = (v) => { _etqTab = v; };
let _etqCadTab = 'metodos';
// O responsável é quem está logado (cada pessoa tem login): o assistente
// começa na Categoria. Passo 1 (escolher responsável) não é mais usado.
const ETQ_PRIMEIRO_PASSO = 2;
let _etqWizardStep = ETQ_PRIMEIRO_PASSO;
let _etqWizardState = {};
function _etqRespLogado() {
  const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  return u ? { id: 'u_' + u.id, nome: u.name, cargo: u.role } : null;
}
const _etqEstadoInicial = () => ({ responsavel: _etqRespLogado() });

// Dados
let _etqMetodos   = null;
let _etqValidades = null;
let _etiquetas    = null;
let _etqPontos    = null;

// Produção — filtro de período (padrão Dashboard: 0|7|30|60|'custom')
let _etqProdFiltro       = 0;
let _etqProdCustomInicio = null;
let _etqProdCustomFim    = null;
let _etqProdCustomAberto = false;

// Validades — filtro de período (prospectivo: vencendo nos próximos N dias)
let _etqValidFiltro       = 7;
let _etqValidCustomInicio = null;
let _etqValidCustomFim    = null;
let _etqValidCustomAberto = false;

// Validades — drill
let _etqValidDrill = null;

// Detalhe overlay — id do lote atual
let _etqDetalheId  = null;

// ── Persistência ──────────────────────────────────────────────

function _etqInit() {
  _etqMetodos   = db._get('vtp_etiq_metodos', null);
  if (!_etqMetodos || _etqMetodos.length === 0) {
    _etqMetodos = ETQ_METODOS_DEFAULT.map(m => ({ ...m }));
    db._set('vtp_etiq_metodos', _etqMetodos);
  }
  _etqValidades = db._get('vtp_etiq_validades', []);
  _etiquetas    = db._get('vtp_etiquetas', []);
  _etqPontos    = db._get('vtp_etiq_pontos', []);
}

const _saveEtqMetodos   = () => db._set('vtp_etiq_metodos',   _etqMetodos);
const _saveEtqValidades = () => db._set('vtp_etiq_validades', _etqValidades);
const _saveEtiquetas    = () => db._set('vtp_etiquetas',       _etiquetas);
const _saveEtqPontos    = () => db._set('vtp_etiq_pontos',    _etqPontos);

// ═══════════════════════════════════════════════════════════════
// PONTO DE ENTRADA
// ═══════════════════════════════════════════════════════════════

function renderEtiquetagem() {
  _etqInit();
  _etqTab = 'imprimir';
  _etqWizardStep = ETQ_PRIMEIRO_PASSO;
  _etqWizardState = _etqEstadoInicial();
  _etqValidDrill  = null;

  const el = document.getElementById('etqContent');
  if (!el) return;
  el.innerHTML = _etqShell();
  _etqRenderTab();
  _etqUpdateBadge();
}

function _etqCanProd()     {
  const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if (!u) return false;
  const p = typeof getUserPerms === 'function' ? getUserPerms(u) : (PERMS[u.role]?.perms || []);
  return p.includes('Etiquetagem: Produção');
}
function _etqCanCadastro() {
  const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  if (!u) return false;
  const p = typeof getUserPerms === 'function' ? getUserPerms(u) : (PERMS[u.role]?.perms || []);
  return p.includes('Etiquetagem: Cadastros');
}

function _etqShell() {
  const tabs = [
    { id: 'imprimir',  icon: 'printer', label: 'Imprimir'  },
    { id: 'validades', icon: 'clock',   label: 'Validades' },
  ];
  if (_etqCanProd()) tabs.push({ id: 'producao', icon: 'list', label: 'Produção' });

  return `
    <div style="display:flex;flex-direction:column;height:100%;min-height:calc(100vh - 56px)">
      <div class="tab-bar d-tabs d-tabs-border ds-tabbar" id="etqTabBar" style="padding:0 24px;flex-shrink:0;border-bottom:1px solid var(--border)">
        ${tabs.map(t => `
          <button id="etqTab-${t.id}" onclick="_etqSetTab('${t.id}')"
            class="tab-btn d-tab${_etqTab === t.id ? ' active' : ''}">
            ${lc(t.icon, 13, 'currentColor')}
            ${t.label}
          </button>
        `).join('')}
        ${_etqCanCadastro() ? `
          <button class="tab-btn d-tab" onclick="goModule('configuracoes');_cfgSection='etiquetagem';renderConfiguracoes()"
            style="margin-left:auto;color:var(--muted)">
            ${lc('settings', 13, 'currentColor')} Cadastros
          </button>
        ` : ''}
      </div>
      <div id="etqTabContent" style="flex:1;overflow-y:auto"></div>
    </div>
  `;
}

function _etqSetTab(tab) {
  // Bloqueia acesso a Produção sem permissão
  if (tab === 'producao' && !_etqCanProd()) {
    toast('Acesso não permitido para seu perfil', 'err');
    return;
  }
  _etqTab = tab;
  _etqWizardStep  = ETQ_PRIMEIRO_PASSO;
  _etqWizardState = _etqEstadoInicial();
  _etqValidDrill  = null;

  document.querySelectorAll('#etqTabBar .tab-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById(`etqTab-${tab}`);
  if (btn) btn.classList.add('active');
  _etqRenderTab();
}

async function _etqRenderTab() {
  const el = document.getElementById('etqTabContent');
  if (!el) return;
  if (_etqTab === 'imprimir') { _etqRenderWizard(el); return; }
  if (_etqTab !== 'validades' && _etqTab !== 'producao') { _etqRenderWizard(el); return; }

  // Validades/Produção mostram dados de todo mundo, não só do que foi
  // impresso nessa sessão — re-sincroniza do Supabase antes de renderizar,
  // em vez de confiar só no que foi carregado no boot da página.
  const tabNoInicio = _etqTab;
  el.innerHTML = `
    <div style="text-align:center;padding:60px 20px;color:var(--muted)">
      ${lc('refresh-cw',24,'currentColor')}
      <div style="margin-top:10px;font-size:var(--text-sm)">Carregando…</div>
    </div>`;
  try {
    if (window._vtpSb) await db.syncFromSupabase(window._vtpSb);
  } catch (e) {
    console.warn('[VTP Etiquetagem] Falha ao ressincronizar:', e?.message);
  }
  _etqInit();
  if (_etqTab !== tabNoInicio) return; // usuário trocou de aba enquanto sincronizava

  // Marca como 'vencida' quem passou da validade sem baixa — feito aqui (não
  // só dentro de Validades) pra Produção também refletir o status correto,
  // não importa qual aba o usuário abriu primeiro.
  const agora = new Date();
  let mudou = false;
  _etiquetas.forEach(e => {
    if (e.status === 'valida' && new Date(e.dt_validade) < agora) {
      e.status = 'vencida';
      mudou = true;
    }
  });
  if (_etqBackfillLotePosicao()) mudou = true;
  if (mudou) _saveEtiquetas();

  if (_etqTab === 'validades') _etqRenderValidades(el);
  else _etqRenderProducao(el);
}

// Etiquetas impressas antes do campo lote_posicao existir não têm sua
// posição real gravada. Como todas as etiquetas do mesmo lote são criadas
// com o mesmo created_at (mesmo "now" do loop de impressão) e na mesma
// ordem em que entram no array, dá pra reconstruir a posição de verdade
// agrupando por item+método+created_at exatos. Roda uma vez e persiste —
// depois disso os registros já ficam corrigidos permanentemente.
function _etqBackfillLotePosicao() {
  const grupos = {};
  let mudou = false;
  _etiquetas.forEach(e => {
    if (e.lote_posicao) return; // já tem posição real, não mexe
    const key = `${e.item_id}|${e.metodo_id}|${e.created_at}`;
    (grupos[key] = grupos[key] || []).push(e);
  });
  Object.values(grupos).forEach(grupo => {
    grupo.forEach((e, idx) => {
      e.lote_posicao = idx + 1;
      mudou = true;
    });
  });
  return mudou;
}

// ═══════════════════════════════════════════════════════════════
// WIZARD — 5 PASSOS + SUCESSO
// ═══════════════════════════════════════════════════════════════

function _etqRenderWizard(el) {
  const catLabel   = _etqWizardState.categoria || 'Produto';
  const stepTitles = ['','','Categoria', catLabel, 'Conservação','Confirmar'];
  const step = _etqWizardStep;
  const nPasso = step - ETQ_PRIMEIRO_PASSO + 1, totPassos = 5 - ETQ_PRIMEIRO_PASSO + 1;
  if (!_etqWizardState.responsavel) _etqWizardState.responsavel = _etqRespLogado();

  el.innerHTML = `
    <div style="display:flex;flex-direction:column;min-height:calc(100vh - 112px)">
      ${step <= 5 ? `
        <div style="padding:16px 24px 0;flex-shrink:0">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">
            ${step > ETQ_PRIMEIRO_PASSO ? `<button onclick="_etqWizBack()" style="background:none;border:none;cursor:pointer;color:var(--muted);padding:4px;border-radius:var(--radius-sm);display:flex;align-items:center;gap:4px;font-size:var(--text-xs);font-weight:600">${lc('arrow-left',14,'currentColor')} Voltar</button>` : ''}
            <div style="flex:1"></div>
            <span style="font-size:var(--text-xs);color:var(--muted);font-weight:600">${nPasso} de ${totPassos}</span>
          </div>
          <div style="height:4px;background:var(--surface2);border-radius:var(--radius-xs);overflow:hidden;margin-bottom:4px">
            <div style="height:100%;width:${nPasso / totPassos * 100}%;background:var(--brand-purple);border-radius:var(--radius-xs);transition:width .3s"></div>
          </div>
          <div style="font-size:var(--text-lg);font-weight:800;color:var(--text);padding:8px 0 4px">${stepTitles[step]}</div>
        </div>
      ` : ''}
      <div id="etqWizContent" style="flex:1;overflow-y:auto;padding:16px 24px 24px"></div>
    </div>
  `;
  _etqRenderWizStep(document.getElementById('etqWizContent'));
}

function _etqRenderWizStep(el) {
  if (!el) return;
  if (_etqWizardStep === 1) _etqStep1(el);
  else if (_etqWizardStep === 2) _etqStep2(el);
  else if (_etqWizardStep === 3) _etqStep3(el);
  else if (_etqWizardStep === 4) _etqStep4(el);
  else if (_etqWizardStep === 5) _etqStep5(el);
  else if (_etqWizardStep === 6) _etqStep6(el);
}

function _etqWizBack() {
  if (_etqWizardStep <= ETQ_PRIMEIRO_PASSO) return;
  _etqWizardStep--;
  _etqRenderWizard(document.getElementById('etqTabContent'));
}

function _etqWizNext() {
  _etqWizardStep++;
  _etqRenderWizard(document.getElementById('etqTabContent'));
}

// ── Passo 1: Responsável ──────────────────────────────────────

function _etqStep1(el) {
  const resp = _etqGetResponsaveis();
  const busca = _etqWizardState._buscaResp || '';

  const filtrados = resp.filter(r =>
    r.nome.toLowerCase().includes(busca.toLowerCase())
  );

  el.innerHTML = `
    <div style="margin-bottom:14px">
      <input class="inp d-input" id="etqBuscaResp" placeholder="Buscar responsável..." value="${busca}"
        oninput="_etqWizardState._buscaResp=this.value;_etqRenderWizStep(document.getElementById('etqWizContent'))"
        style="max-width:360px">
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:10px;max-width:700px">
      ${filtrados.map(r => `
        <button onclick="_etqWizardState.responsavel=${JSON.stringify(r).replace(/"/g,'&quot;')};_etqWizNext()"
          style="padding:14px 12px;border-radius:var(--radius-field);border:2px solid var(--border);background:var(--surface);
            cursor:pointer;text-align:left;transition:all .12s;font-family:Inter,sans-serif">
          <div style="width:36px;height:36px;border-radius:50%;background:var(--brand-purple);display:flex;align-items:center;justify-content:center;margin-bottom:8px">
            <span style="font-size:var(--text-md);font-weight:800;color:var(--fg-on-brand)">${r.nome.charAt(0).toUpperCase()}</span>
          </div>
          <div style="font-size:var(--text-sm);font-weight:700;color:var(--text);line-height:1.2">${r.nome}</div>
          ${r.cargo ? `<div style="font-size:var(--text-2xs);color:var(--muted);margin-top:2px">${r.cargo}</div>` : ''}
        </button>
      `).join('')}
    </div>
    ${filtrados.length === 0 ? `<div style="text-align:center;padding:40px 0;color:var(--muted);font-size:var(--text-sm)">Nenhum responsável encontrado</div>` : ''}
  `;
}

// ── Passo 2: Categoria ────────────────────────────────────────

function _etqStep2(el) {
  const allItems = typeof items !== 'undefined' ? items : [];
  // Categorias exatamente como estão em item.cat — sem normalização, sem mapeamento
  const habilitadas = typeof db !== 'undefined' ? db._get('vtp_etiq_categorias', null) : null;
  const usadas = new Set(allItems.map(i => i.cat));
  const todasCats = catLista().filter(c => usadas.has(c));
  const cats = habilitadas !== null ? todasCats.filter(c => habilitadas.includes(c)) : todasCats;
  // "Processado" não é categoria: é um tipo de item. Cada um fica na categoria
  // real (ex.: Mussarela Triturada em Laticínios) e, dentro dela, o filtro
  // Processados × Insumos e o selo no card separam os dois.

  el.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:12px;max-width:700px">
      ${cats.map(cat => {
        const doCat = _etqItensDaCat(allItems, cat).filter(i => i.active !== false);
        const count = doCat.length, nProc = doCat.filter(i => i.isProd).length;
        const icon  = _etqIconCat(cat);
        return `
          <button onclick="_etqWizardState._tipo='';_etqWizardState.categoria='${cat.replace(/'/g,'\\\'')
          }';_etqWizNext()"
            class="etq-card"
            style="padding:18px 14px;border-radius:var(--radius-box);border:2px solid var(--border);background:var(--surface);
              text-align:center;font-family:Inter,sans-serif;
              display:flex;flex-direction:column;align-items:center;gap:10px">
            <div style="width:44px;height:44px;border-radius:50%;background:var(--brand-purple);display:flex;align-items:center;justify-content:center">
              ${lc(icon, 20, '#fff')}
            </div>
            <div style="font-size:var(--text-sm);font-weight:700;color:var(--text);line-height:1.2">${cat}</div>
            <div style="font-size:var(--text-2xs);color:var(--muted)">${count} ${count === 1 ? 'item' : 'itens'}${nProc ? ` · <b style="color:var(--brand-purple)">${nProc} processado${nProc > 1 ? 's' : ''}</b>` : ''}</div>
          </button>
        `;
      }).join('')}
    </div>
    ${cats.length === 0 ? `<div style="text-align:center;padding:40px 0;color:var(--muted);font-size:var(--text-sm)">Nenhum insumo ou processado cadastrado</div>` : ''}
  `;
}

// ── Passo 3: Produto ──────────────────────────────────────────

function _etqStep3(el) {
  const allItems  = typeof items !== 'undefined' ? items : [];
  const cat       = _etqWizardState.categoria;
  // Processados primeiro; dentro da categoria dá pra separar Processados × Insumos
  // (ex.: Laticínios tem Mussarela em Barra = insumo e Mussarela Triturada = processado)
  const catItems  = _etqItensDaCat(allItems, cat).filter(i => i.active !== false)
    .sort((a, b) => (b.isProd ? 1 : 0) - (a.isProd ? 1 : 0) || a.name.localeCompare(b.name));
  const temOsDois = catItems.some(i => i.isProd) && catItems.some(i => !i.isProd);
  const tipo      = temOsDois ? (_etqWizardState._tipo || '') : '';
  const busca     = _etqWizardState._buscaProd || '';
  const filtrados = catItems.filter(i => i.name.toLowerCase().includes(busca.toLowerCase()))
    .filter(i => !tipo || (tipo === 'proc' ? i.isProd : !i.isProd));
  const selId     = _etqWizardState.item?.id;
  const chipTipo  = (id, label, n) => `<button onclick="_etqWizardState._tipo='${id}';_etqRenderWizStep(document.getElementById('etqWizContent'))"
    style="padding:7px 14px;border-radius:var(--radius-selector);border:1px solid ${tipo === id ? 'var(--brand-purple)' : 'var(--border)'};background:${tipo === id ? 'var(--brand-purple)' : 'var(--surface)'};
    color:${tipo === id ? '#fff' : 'var(--text2)'};font-weight:700;font-size:var(--text-xs);cursor:pointer;font-family:Inter,sans-serif">${label} <span style="opacity:.75">${n}</span></button>`;

  el.innerHTML = `
    <div style="margin-bottom:14px;display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <input class="inp d-input" id="etqBuscaProd" placeholder="Buscar produto..." value="${busca}"
        oninput="_etqWizardState._buscaProd=this.value;_etqRenderWizStep(document.getElementById('etqWizContent'))"
        style="max-width:300px">
      ${temOsDois ? `<div style="display:flex;gap:6px">${chipTipo('', 'Todos', catItems.length)}${chipTipo('proc', 'Processados', catItems.filter(i => i.isProd).length)}${chipTipo('ins', 'Insumos', catItems.filter(i => !i.isProd).length)}</div>` : ''}
      <span style="font-size:var(--text-xs);color:var(--muted)">${filtrados.length} ${filtrados.length === 1 ? 'item' : 'itens'}</span>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:8px;max-width:700px">
      ${filtrados.map(item => {
        const isSel = selId === item.id;
        const valids = _etqValidades.filter(v => v.item_id == item.id);
        return `
          <button onclick="_etqWizardState.item=${JSON.stringify({id:item.id,name:item.name,cat:item.cat,isProd:item.isProd,unit:item.unit}).replace(/"/g,'&quot;')};_etqWizNext()"
            class="etq-card"
            style="padding:14px;border-radius:var(--radius-field);border:2px solid ${isSel ? 'var(--brand-purple)' : 'var(--border)'};
              background:${isSel ? 'var(--purple-xlight)' : 'var(--surface)'};
              text-align:left;font-family:Inter,sans-serif">
            <div style="margin-bottom:6px"><span style="display:inline-block;font-size:var(--text-2xs);font-weight:800;letter-spacing:.04em;padding:2px 7px;border-radius:var(--radius-selector);
              ${item.isProd ? 'background:var(--brand-purple);color:var(--fg-on-brand)' : 'background:var(--surface2);color:var(--text2);border:1px solid var(--border)'}">${item.isProd ? 'PROCESSADO' : 'INSUMO'}</span></div>
            <div style="font-size:var(--text-sm);font-weight:700;color:${isSel ? 'var(--brand-purple)' : 'var(--text)'};line-height:1.3;margin-bottom:4px">${item.name}</div>
            <div style="font-size:var(--text-2xs);color:var(--muted)">${item.cat || 'Outros'}</div>
            <div style="font-size:var(--text-2xs);color:var(--muted);margin-top:3px">${valids.length} conservação${valids.length !== 1 ? 'ões' : ''} conf.</div>
          </button>
        `;
      }).join('')}
    </div>
    ${filtrados.length === 0 ? `<div style="text-align:center;padding:40px 0;color:var(--muted);font-size:var(--text-sm)">Nenhum produto encontrado</div>` : ''}
  `;
}

// ── Passo 4: Conservação ──────────────────────────────────────

function _etqStep4(el) {
  const itemId  = _etqWizardState.item?.id;
  // Validades configuradas para este item
  const valids  = _etqValidades.filter(v => v.item_id == itemId);

  if (valids.length === 0) {
    el.innerHTML = `
      <div style="text-align:center;padding:40px 24px;max-width:480px;margin:0 auto">
        <div style="width:56px;height:56px;border-radius:50%;background:var(--warning-bg);display:flex;align-items:center;justify-content:center;margin:0 auto 16px">
          ${lc('alert-triangle', 24, 'var(--warning-fg)')}
        </div>
        <div style="font-size:var(--text-base);font-weight:700;color:var(--text);margin-bottom:8px">
          Nenhuma conservação configurada
        </div>
        <div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:20px">
          Configure as validades de <strong>${_etqWizardState.item?.name}</strong> em
          Configurações → Etiquetagem antes de imprimir.
        </div>
        ${_etqCanCadastro() ? `
          <button class="btn d-btn btn-outline" onclick="goModule('configuracoes');_cfgSection='etiquetagem';_cfgEtqTab='validades';renderConfiguracoes()">
            ${lc('settings', 14, 'currentColor')} Ir para Configurações → Etiquetagem
          </button>
        ` : `
          <div style="font-size:var(--text-xs);color:var(--muted)">Solicite ao gerente ou supervisor que configure as validades deste produto.</div>
        `}
      </div>
    `;
    return;
  }

  el.innerHTML = `
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px;max-width:700px">
      ${valids.map(v => {
        const met = _etqMetodos.find(m => m.id === v.metodo_id);
        if (!met) return '';
        const label = met.status ? `${met.nome} · ${met.status}` : met.nome;
        const isSel = _etqWizardState.metodo?.id === v.metodo_id;
        return `
          <button onclick="_etqWizardState.metodo=${JSON.stringify({id:met.id,nome:met.nome,status:met.status,icone:met.icone,cor:met.cor,validade_dias:v.validade_dias}).replace(/"/g,'&quot;')};_etqWizNext()"
            class="etq-card"
            style="padding:20px 16px;border-radius:var(--radius-box);border:2px solid ${isSel ? 'var(--brand-purple)' : 'var(--border)'};
              background:${isSel ? 'var(--purple-xlight)' : 'var(--surface)'};
              text-align:center;font-family:Inter,sans-serif">
            <div style="width:44px;height:44px;border-radius:50%;background:${met.cor}22;display:flex;align-items:center;justify-content:center;margin:0 auto 10px">
              ${lc(met.icone || 'thermometer', 22, met.cor)}
            </div>
            <div style="font-size:var(--text-sm);font-weight:700;color:${isSel ? 'var(--brand-purple)' : 'var(--text)'};">${label}</div>
            <div style="font-size:var(--text-xs);color:var(--muted);margin-top:6px;font-weight:600">${v.validade_dias} dia${v.validade_dias !== 1 ? 's' : ''}</div>
          </button>
        `;
      }).join('')}
    </div>
  `;
}

// ── Passo 5: Preview + imprimir ───────────────────────────────

function _etqStep5(el) {
  const s    = _etqWizardState;
  const now  = new Date();
  const dias = s.metodo?.validade_dias || 0;
  const dtVal = new Date(now.getTime() + dias * 864e5);

  const cfg = _etqConfigEmpresa();

  el.innerHTML = `
    <div style="display:flex;gap:24px;flex-wrap:wrap;align-items:flex-start;max-width:800px">

      <!-- Preview da etiqueta -->
      <div style="flex-shrink:0">
        <div style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);margin-bottom:8px">Preview 60×60mm</div>
        <div id="etqPreviewBox" style="width:220px;padding:12px;border:1px solid var(--border);border-radius:var(--radius-field);background:var(--bg-elevated);font-variant-numeric:tabular-nums;font-size:var(--text-2xs);line-height:1.5;box-shadow:var(--shadow-md)">
          ${_etqPreviewHtml(s, cfg, now, dtVal)}
        </div>
      </div>

      <!-- Campos e ações -->
      <div style="flex:1;min-width:240px;display:flex;flex-direction:column;gap:14px">

        <!-- Campos opcionais -->
        <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-field);padding:14px">
          <div style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);margin-bottom:10px">Campos opcionais</div>
          <div class="f2" style="gap:8px">
            <div class="field" style="margin-bottom:8px">
              <label style="font-size:var(--text-xs)">Medida</label>
              <input class="inp d-input" type="number" id="etqMedida" placeholder="0" step="0.01" min="0"
                oninput="_etqStep5UpdatePreview()" style="font-size:var(--text-sm);padding:6px 10px">
            </div>
            <div class="field" style="margin-bottom:8px">
              <label style="font-size:var(--text-xs)">Unidade</label>
              <select class="inp d-select" id="etqUnidade" onchange="_etqStep5UpdatePreview()" style="font-size:var(--text-sm);padding:6px 10px">
                <option value="">—</option>
                <option value="g">g</option>
                <option value="kg">kg</option>
                <option value="ml">ml</option>
                <option value="L">L</option>
                <option value="un">un</option>
              </select>
            </div>
          </div>
          <div class="f2" style="gap:8px">
            <div class="field" style="margin-bottom:8px">
              <label style="font-size:var(--text-xs)">Val. original</label>
              <input class="inp d-input" type="date" id="etqValOrig" style="font-size:var(--text-sm);padding:6px 10px">
            </div>
            <div class="field" style="margin-bottom:8px">
              <label style="font-size:var(--text-xs)">Lote</label>
              <input class="inp d-input" id="etqLote" placeholder="Ex: L2025-01" style="font-size:var(--text-sm);padding:6px 10px">
            </div>
          </div>
          <div class="field" style="margin-bottom:0">
            <label style="font-size:var(--text-xs)">SIF (se aplicável)</label>
            <input class="inp d-input" id="etqSif" placeholder="Ex: 1234" style="font-size:var(--text-sm);padding:6px 10px">
          </div>
        </div>

        <!-- Quantidade -->
        <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-field);padding:14px">
          <div style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);margin-bottom:10px">Quantidade de etiquetas</div>
          <div style="display:flex;align-items:center;gap:14px">
            <button onclick="_etqQtyChange(-1)" style="width:36px;height:36px;border-radius:50%;border:2px solid var(--border);background:var(--surface);cursor:pointer;font-size:var(--text-lg);font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">−</button>
            <span id="etqQtyDisplay" style="font-size:var(--text-2xl);font-weight:800;color:var(--text);min-width:32px;text-align:center">1</span>
            <button onclick="_etqQtyChange(1)" style="width:36px;height:36px;border-radius:50%;border:2px solid var(--border);background:var(--surface);cursor:pointer;font-size:var(--text-lg);font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0">+</button>
          </div>
        </div>

        <!-- Botão imprimir -->
        <button class="btn d-btn btn-primary d-btn-primary" onclick="_etqImprimir()" style="justify-content:center;padding:13px;font-size:var(--text-md);gap:8px">
          ${lc('printer', 16, '#fff')} Imprimir etiqueta${1 > 1 ? 's' : ''}
        </button>

        <!-- Resumo -->
        <div style="font-size:var(--text-xs);color:var(--muted);line-height:1.6">
          <div>${lc('user', 12, 'currentColor')} <strong>Resp.:</strong> ${s.responsavel?.nome || '—'}</div>
          <div>${lc('package', 12, 'currentColor')} <strong>Produto:</strong> ${s.item?.name || '—'}</div>
          <div>${lc('thermometer', 12, 'currentColor')} <strong>Conservação:</strong> ${s.metodo ? (s.metodo.status ? `${s.metodo.nome} · ${s.metodo.status}` : s.metodo.nome) : '—'}</div>
          <div>${lc('clock', 12, 'currentColor')} <strong>Validade:</strong> ${dias} dia${dias !== 1 ? 's' : ''} (${_etqFmtDT(dtVal.toISOString())})</div>
        </div>
      </div>
    </div>
  `;

  // Gera hash de preview fixo para este step (reutilizado ao atualizar)
  if (!s._previewQR) s._previewQR = _etqQRHash();

  // Restaura estado dos campos
  if (s._medida)  document.getElementById('etqMedida').value  = s._medida;
  if (s._unidade) document.getElementById('etqUnidade').value = s._unidade;
  if (s._valOrig) document.getElementById('etqValOrig').value = s._valOrig;
  if (s._lote)    document.getElementById('etqLote').value    = s._lote;
  if (s._sif)     document.getElementById('etqSif').value     = s._sif;
  if (s._qty)     document.getElementById('etqQtyDisplay').textContent = s._qty;

  // Popula preview com QR real
  const box5 = document.getElementById('etqPreviewBox');
  if (box5) {
    box5.innerHTML = _etqPreviewHtml(s, cfg, now, dtVal, s._previewQR);
    _etqRenderQR('etqQRImg_preview', s._previewQR, 62);
  }
}

function _etqStep5UpdatePreview() {
  const s = _etqWizardState;
  s._medida  = document.getElementById('etqMedida')?.value  || '';
  s._unidade = document.getElementById('etqUnidade')?.value || '';
  const now  = new Date();
  const dias = s.metodo?.validade_dias || 0;
  const dtVal = new Date(now.getTime() + dias * 864e5);
  const cfg  = _etqConfigEmpresa();
  const box  = document.getElementById('etqPreviewBox');
  if (!s._previewQR) s._previewQR = _etqQRHash();
  if (box) {
    box.innerHTML = _etqPreviewHtml(s, cfg, now, dtVal, s._previewQR);
    _etqRenderQR('etqQRImg_preview', s._previewQR, 62);
  }
}

function _etqQtyChange(delta) {
  const s = _etqWizardState;
  const cur = parseInt(s._qty || 1);
  const next = Math.max(1, Math.min(99, cur + delta));
  s._qty = next;
  const el = document.getElementById('etqQtyDisplay');
  if (el) el.textContent = next;
  const btn = document.querySelector('[onclick="_etqImprimir()"]');
  if (btn) btn.innerHTML = `${lc('printer', 16, '#fff')} Imprimir ${next > 1 ? next + ' etiquetas' : 'etiqueta'}`;
}

function _etqPreviewHtml(s, cfg, dtManip, dtVal, qrHash) {
  const produto  = s.item?.name?.toUpperCase() || '';
  const metodo   = s.metodo ? (s.metodo.status ? `${s.metodo.nome.toUpperCase()} · ${s.metodo.status.toUpperCase()}` : s.metodo.nome.toUpperCase()) : '';
  const peso     = s._medida && s._unidade ? `${s._medida} ${s._unidade}` : '0 g';
  const resp     = s.responsavel?.nome?.toUpperCase() || '';
  const empresa  = (cfg.nome || 'VAI TER PIZZA!').toUpperCase();
  const cnpj     = cfg.cnpj || '';
  const cep      = cfg.cep  || '';
  const end      = cfg.endereco || '';
  const qr       = qrHash || '—';

  return `
    <div style="font-size:var(--text-2xs);font-variant-numeric:tabular-nums;line-height:1.5;color:#000">
      <div style="font-size:var(--text-xs);font-weight:bold;margin-bottom:3px;border-bottom:1px solid #333;padding-bottom:3px">${produto}</div>
      <div style="display:flex;justify-content:space-between;margin-bottom:2px;font-size:var(--text-2xs)">
        <span>${metodo}</span>
        <span>${peso}</span>
      </div>
      <div style="border-top:1px solid #ccc;padding-top:4px;margin-bottom:4px">
        <div><strong>MANIPULAÇÃO:</strong> ${_etqFmtDT(dtManip.toISOString())}</div>
        <div><strong>VALIDADE:</strong>    ${_etqFmtDT(dtVal.toISOString())}</div>
      </div>
      <div style="border-top:1px solid #ccc;padding-top:4px;margin-bottom:4px;display:flex;gap:8px;align-items:flex-end;justify-content:space-between">
        <div style="flex:1;min-width:0">
          <div style="font-weight:bold">RESP.: ${resp}</div>
          <div style="font-weight:bold">${empresa}</div>
          ${cnpj ? `<div>CNPJ: ${cnpj}</div>` : ''}
          ${cep  ? `<div>CEP: ${cep}${end ? ' ' + end : ''}</div>` : (end ? `<div style="font-size:var(--text-2xs)">${end}</div>` : '')}
          <div style="margin-top:4px;font-size:var(--text-2xs);font-weight:bold">${qr}</div>
        </div>
        <img id="etqQRImg_preview" width="62" height="62" alt="QR" style="border-radius:var(--radius-xs);flex-shrink:0">
      </div>
    </div>
  `;
}

// ── QR Code rendering (real matrix via qrcode.js) ─────────────

function _etqRenderQR(imgId, text, size = 80) {
  // qrcode-generator: usa createDataURL() nativo (GIF embutido, sem canvas, síncrono)
  const img = document.getElementById(imgId);
  if (!img || !text || text === '—') return;

  try {
    if (typeof qrcode !== 'undefined') {
      const qr = qrcode(0, 'M');
      qr.addData(text, 'Byte');
      qr.make();
      // cellSize: quantos px por módulo. Margem = 2 células.
      const cellSize = Math.max(2, Math.floor(size / (qr.getModuleCount() + 8)));
      img.src = qr.createDataURL(cellSize, cellSize * 2);
      return;
    }
  } catch(e) {
    console.warn('[VTP QR]', e);
  }

  // Fallback: SVG inline sem dependência externa
  _etqRenderQRSvgFallback(imgId, text, size);
}

function _etqRenderQRSvgFallback(imgId, text, size) {
  // Renderiza via canvas nativo se o fallback SVG for necessário
  const img = document.getElementById(imgId);
  if (!img) return;
  try {
    const qr = qrcode(0, 'M');
    qr.addData(text, 'Byte');
    qr.make();
    const n      = qr.getModuleCount();
    const canvas = document.createElement('canvas');
    const tile   = Math.max(2, Math.floor(size / n));
    canvas.width = canvas.height = n * tile;
    const ctx    = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++)
      for (let c = 0; c < n; c++)
        if (qr.isDark(r, c)) ctx.fillRect(c*tile, r*tile, tile, tile);
    img.src = canvas.toDataURL('image/png');
  } catch(_) {
    img.alt = text; // último recurso: mostra o hash como texto
  }
}

// ── Passo 6: Sucesso ──────────────────────────────────────────

function _etqStep6(el) {
  const hashes = _etqWizardState._impressas || [];
  el.innerHTML = `
    <div style="text-align:center;padding:40px 24px;max-width:480px;margin:0 auto">
      <div class="state-complete-icon" style="margin:0 auto 16px">
        ${lc('printer', 28, 'var(--success-fg)')}
      </div>
      <div class="state-complete-title">Etiqueta${hashes.length > 1 ? 's' : ''} registrada${hashes.length > 1 ? 's' : ''}!</div>
      <div class="state-complete-sub" style="margin-bottom:20px">
        ${hashes.length} etiqueta${hashes.length > 1 ? 's' : ''} gerada${hashes.length > 1 ? 's' : ''} para
        <strong>${_etqWizardState.item?.name}</strong>
        · ${_etqWizardState.metodo?.nome || ''}
        ${_etqWizardState.metodo?.status ? `· ${_etqWizardState.metodo.status}` : ''}
      </div>

      ${hashes.length > 0 ? `
        <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-field);padding:14px;text-align:left;margin-bottom:20px">
          <div style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);margin-bottom:8px">QR Codes gerados</div>
          <div style="display:flex;flex-wrap:wrap;gap:8px">
            ${hashes.map(h => `<span style="font-variant-numeric:tabular-nums;font-size:var(--text-sm);font-weight:700;background:var(--surface);border:1px solid var(--border);border-radius:var(--radius-sm);padding:4px 10px;color:var(--brand-purple)">${h}</span>`).join('')}
          </div>
        </div>
      ` : ''}

      <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap">
        <button class="btn d-btn btn-outline" onclick="_etqSetTab('imprimir')">
          ${lc('plus', 14, 'currentColor')} Nova etiqueta
        </button>
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="_etqSetTab('validades')">
          ${lc('clock', 14, 'currentColor')} Ver validades
        </button>
      </div>
    </div>
  `;
}

// ── Ação de imprimir ─────────────────────────────────────────

function _etqImprimir() {
  const s    = _etqWizardState;
  const qty  = parseInt(s._qty || 1);
  const now  = new Date();
  const dias = s.metodo?.validade_dias || 0;
  const dtVal = new Date(now.getTime() + dias * 864e5);

  const medida  = parseFloat(document.getElementById('etqMedida')?.value)  || null;
  const unidade = document.getElementById('etqUnidade')?.value  || null;
  const valOrig = document.getElementById('etqValOrig')?.value  || null;
  const lote    = document.getElementById('etqLote')?.value     || null;
  const sif     = document.getElementById('etqSif')?.value      || null;

  const hashes = [];
  const novasEtiquetas = [];
  for (let i = 0; i < qty; i++) {
    const qr = _etqQRHash();
    hashes.push(qr);
    const etq = {
      id:             _etqGenId(),
      item_id:        s.item?.id,
      item_nome:      s.item?.name || '',
      item_cat:       s.item?.cat  || '',
      item_isProd:    s.item?.isProd || false,
      metodo_id:      s.metodo?.id,
      metodo_nome:    s.metodo?.nome || '',
      metodo_status:  s.metodo?.status || null,
      responsavel_id:   s.responsavel?.id   || null,
      responsavel_nome: s.responsavel?.nome || '',
      dt_manipulacao: now.toISOString(),
      dt_validade:    dtVal.toISOString(),
      quantidade:     qty,
      lote_posicao:   i + 1, // qual etiqueta é essa dentro do lote (ex: 2 de "2/4")
      medida:         medida,
      unidade:        unidade,
      validade_original: valOrig,
      sif:            sif,
      lote:           lote,
      qr_hash:        qr,
      status:         'valida',
      ponto_id:       null,
      created_at:     now.toISOString(),
    };
    _etiquetas.push(etq);
    novasEtiquetas.push(etq);
  }

  _saveEtiquetas();
  _etqUpdateBadge();

  _etqWizardState._impressas = hashes;
  _etqWizardState._medida    = medida;
  _etqWizardState._unidade   = unidade;

  // Manda pra fila de impressão (Supabase) — o print-agent, rodando onde a
  // Zebra estiver conectada, escuta via Realtime e imprime. Funciona de
  // qualquer dispositivo/lugar, não só da máquina com a impressora.
  // Não bloqueia a UI (o registro da etiqueta já foi salvo de qualquer forma),
  // mas avisa se a fila estiver indisponível — senão parece que imprimiu.
  _etqEnfileirarImpressao(novasEtiquetas, _etqConfigEmpresa())
    .then(ok => {
      if (ok) toast(`${lc('printer',14,'#fff')} Etiqueta${novasEtiquetas.length>1?'s':''} enviada${novasEtiquetas.length>1?'s':''} para impressão`, 'ok');
      else    toast(`${lc('printer',14,'#fff')} Falha ao enviar para a impressora — etiqueta salva, mas não impressa. Tente novamente.`, 'err');
    });

  _etqWizardStep = 6;
  _etqRenderWizard(document.getElementById('etqTabContent'));
}

// ── Impressão real via fila (Supabase Realtime + Zebra ZD220) ─
// Qualquer navegador grava o ZPL na tabela etiq_print_jobs. O print-agent
// (ver print-agent/), rodando na máquina fisicamente ligada à Zebra, escuta
// via Realtime e imprime — funciona de qualquer lugar, não só da máquina
// com a impressora.

let _etqSbClient = null;
function _etqGetSbClient() {
  if (!_etqSbClient) _etqSbClient = supabase.createClient(VTP_SUPABASE_URL, VTP_SUPABASE_KEY);
  return _etqSbClient;
}

function _etqGerarZPL(etq, cfg) {
  const esc = s => String(s ?? '').replace(/\^/g, '').replace(/~/g, '');

  const produto = esc((etq.item_nome || '').toUpperCase());
  const metodo  = esc(etq.metodo_status
    ? `${etq.metodo_nome.toUpperCase()} · ${etq.metodo_status.toUpperCase()}`
    : (etq.metodo_nome || '').toUpperCase());
  const peso    = etq.medida && etq.unidade ? esc(`${etq.medida} ${etq.unidade}`) : '';
  const resp    = esc((etq.responsavel_nome || '').toUpperCase());
  const empresa = esc((cfg.nome || 'VAI TER PIZZA!').toUpperCase());
  const cnpj    = esc(cfg.cnpj || '');
  const dtManip = esc(_etqFmtDT(etq.dt_manipulacao));
  const dtVal   = esc(_etqFmtDT(etq.dt_validade));
  const hash    = esc(etq.qr_hash);
  // Posição dessa etiqueta física dentro do lote (ex: "2/4") — só mostra se
  // o lote tiver mais de 1 etiqueta, pra não poluir etiqueta avulsa.
  const posLote = etq.quantidade > 1 ? esc(`${etq.lote_posicao || 1}/${etq.quantidade}`) : '';

  // Etiqueta 60×60mm a 203dpi → 480×480 dots (^PW/^LL). QR nativo via ^BQN.
  // Bloco de rodapé (RESP/empresa/CNPJ/hash) começa mais perto do fim da
  // etiqueta e o QR fica alinhado com ele. Endereço não entra de propósito —
  // CNPJ já é suficiente e o campo colidia com a coluna do QR.
  return [
    '^XA',
    '^PW480',
    '^LL480',
    '^CI28',
    `^FO20,20^A0N,36,36^FD${produto}^FS`,
    `^FO20,65^A0N,22,22^FD${metodo}^FS`,
    peso ? `^FO380,65^A0N,22,22^FD${peso}^FS` : '',
    '^FO20,90^GB440,2,2^FS',
    '^FO20,105^A0N,22,22^FDMANIPULAÇÃO:^FS',
    `^FO260,105^A0N,22,22^FD${dtManip}^FS`,
    '^FO20,135^A0N,22,22^FDVALIDADE:^FS',
    `^FO260,135^A0N,22,22^FD${dtVal}^FS`,
    '^FO20,175^GB440,2,2^FS',
    `^FO20,195^A0N,22,22^FDRESP.: ${resp}^FS`,
    `^FO20,222^A0N,22,22^FD${empresa}^FS`,
    cnpj ? `^FO20,249^A0N,20,20^FDCNPJ: ${cnpj}^FS` : '',
    `^FO300,195^BQN,2,7^FDQA,${hash}^FS`,
    // Segunda divisória perto do fim da etiqueta + hash em destaque —
    // usa o espaço que antes ficava em branco, igual um rodapé de recibo.
    '^FO20,395^GB440,2,2^FS',
    `^FO20,412^A0N,28,28^FD${hash}^FS`,
    posLote ? `^FO320,418^A0N,22,22^FD${posLote}^FS` : '',
    '^XZ',
  ].filter(Boolean).join('\n');
}

async function _etqEnfileirarImpressao(etqList, cfg) {
  if (!etqList || etqList.length === 0) return false;
  try {
    const jobs = etqList.map(e => ({ zpl: _etqGerarZPL(e, cfg) }));
    const { error } = await _etqGetSbClient().from('etiq_print_jobs').insert(jobs);
    if (error) throw error;
    return true;
  } catch (e) {
    console.warn('[VTP Etiquetagem] Falha ao enfileirar impressão:', e?.message);
    return false;
  }
}

// ═══════════════════════════════════════════════════════════════
// ABA: VALIDADES
// ═══════════════════════════════════════════════════════════════

function _etqRenderValidades(el) {
  const hoje = new Date();
  hoje.setHours(0,0,0,0);
  const amanha  = new Date(hoje.getTime() + 864e5);
  const depAmanha = new Date(hoje.getTime() + 2 * 864e5);
  const ontem   = new Date(hoje.getTime() - 864e5);

  if (_etqValidDrill) {
    _etqRenderValidadesDrill(el, _etqValidDrill);
    return;
  }

  // Só etiquetas ainda pendentes ('valida') — quem já recebeu baixa não é
  // mais uma pendência, sai dessas listas (mas continua visível no histórico
  // de Produção, com o status real do que aconteceu com ela).
  const vencOntem   = _etiquetas.filter(e => e.status === 'valida' && _sameDay(new Date(e.dt_validade), ontem));
  const vencHoje    = _etiquetas.filter(e => e.status === 'valida' && _sameDay(new Date(e.dt_validade), hoje));
  const vencAmanha  = _etiquetas.filter(e => e.status === 'valida' && _sameDay(new Date(e.dt_validade), amanha));
  const vencDepAmanha = _etiquetas.filter(e => e.status === 'valida' && _sameDay(new Date(e.dt_validade), depAmanha));

  el.innerHTML = `
    <div style="padding:20px 24px">

      <div style="display:flex;align-items:center;gap:10px;margin-bottom:20px;flex-wrap:wrap">
        <button class="btn d-btn btn-primary d-btn-primary" onclick="_etqOpenScanner()" style="display:flex;align-items:center;gap:7px">
          ${lc('scan-line',16,'#fff')} Dar Baixa por QR
        </button>
        <button class="btn d-btn btn-primary d-btn-primary" onclick="_etqAbrirBaixaManual()" style="display:flex;align-items:center;gap:7px">
          ${lc('search',16,'#fff')} Baixa Manual
        </button>
        <div style="font-size:var(--text-xs);color:var(--muted)">ou abra uma etiqueta abaixo e use os botões de baixa</div>
      </div>

      <div class="ds-stats" style="max-width:900px;margin-bottom:24px">
        ${_etqValidCard('Ontem', vencOntem, 'var(--red)', 'var(--danger-bg)', ontem)}
        ${_etqValidCard('Hoje', vencHoje, 'var(--orange-dark,#D97706)', '#FEF3C7', hoje)}
        ${_etqValidCard('Amanhã', vencAmanha, 'var(--success-fg,#059669)', 'var(--success-bg,#D1FAE5)', amanha)}
        ${_etqValidCard('Depois de amanhã', vencDepAmanha, 'var(--muted)', 'var(--surface2)', depAmanha)}
      </div>

      <div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;flex-wrap:wrap">
          <div style="font-size:var(--text-sm);font-weight:700;color:var(--text)">Vencendo no período</div>
          ${_etqPeriodoFiltroHtml({
            RANGES: [[0,'Hoje'],[7,'7 dias'],[30,'30 dias'],[60,'60 dias']],
            filtroAtual: _etqValidFiltro,
            customAberto: _etqValidCustomAberto,
            customInicio: _etqValidCustomInicio,
            customFim: _etqValidCustomFim,
            fnSet: '_etqValidSetRange', fnToggle: '_etqValidToggleCustomRange', fnAplicar: '_etqValidAplicarCustomRange',
            idInicio: 'etqValidCustomInicio', idFim: 'etqValidCustomFim',
          })}
        </div>
        ${_etqValidTimelineHtml(_etqValidGetRange())}
      </div>
    </div>
  `;
}

// Padrão Dashboard, mas prospectivo (vencendo nos próximos N dias, não os últimos).
function _etqValidSetRange(dias) {
  _etqValidFiltro = dias;
  _etqValidCustomAberto = false;
  _etqRenderValidades(document.getElementById('etqTabContent'));
}
function _etqValidToggleCustomRange() {
  _etqValidCustomAberto = !_etqValidCustomAberto;
  _etqRenderValidades(document.getElementById('etqTabContent'));
}
function _etqValidAplicarCustomRange() {
  const i = document.getElementById('etqValidCustomInicio')?.value;
  const f = document.getElementById('etqValidCustomFim')?.value;
  if (!i || !f) { toast('Selecione as duas datas', 'err'); return; }
  if (i > f) { toast('Data inicial deve ser antes da final', 'err'); return; }
  _etqValidCustomInicio = i;
  _etqValidCustomFim    = f;
  _etqValidFiltro       = 'custom';
  _etqValidCustomAberto = false;
  _etqRenderValidades(document.getElementById('etqTabContent'));
}
function _etqValidGetRange() {
  const hoje = new Date();
  hoje.setHours(0,0,0,0);
  if (_etqValidFiltro === 'custom' && _etqValidCustomInicio && _etqValidCustomFim) {
    return { inicio: new Date(_etqValidCustomInicio + 'T00:00:00'), fim: new Date(_etqValidCustomFim + 'T23:59:59') };
  }
  const fim = new Date(hoje.getTime() + Math.max(_etqValidFiltro, 0) * 864e5);
  fim.setHours(23,59,59,999);
  return { inicio: hoje, fim };
}

function _etqValidCard(label, etqs, cor, bg, date) {
  return `
    <button onclick="_etqValidDrill='${date.toISOString()}';_etqRenderValidades(document.getElementById('etqTabContent'))"
      class="ds-kpi ds-kpi-btn">
      <div class="ds-kpi-l">${label}</div>
      <div class="ds-kpi-v" style="color:${cor}">${etqs.length}</div>
      <div class="ds-kpi-sub" style="color:var(--muted);font-weight:500">etiqueta${etqs.length !== 1 ? 's' : ''}</div>
    </button>
  `;
}

function _etqValidTimelineHtml({ inicio, fim }) {
  const hoje = new Date();
  hoje.setHours(0,0,0,0);
  const amanha = new Date(hoje.getTime() + 864e5);
  const dias = [];
  const cursor = new Date(inicio);
  cursor.setHours(0,0,0,0);
  const fimDia = new Date(fim);
  fimDia.setHours(0,0,0,0);
  let guard = 0;
  while (cursor <= fimDia && guard < 366) {
    const d = new Date(cursor);
    const etqs = _etiquetas.filter(e => e.status === 'valida' && _sameDay(new Date(e.dt_validade), d));
    if (etqs.length > 0) dias.push({ d, etqs });
    cursor.setDate(cursor.getDate() + 1);
    guard++;
  }
  if (dias.length === 0) return `<div style="text-align:center;padding:20px 0;color:var(--muted);font-size:var(--text-sm)">Nenhuma etiqueta vencendo no período selecionado</div>`;

  return dias.map(({ d, etqs }) => {
    const label = _sameDay(d, hoje) ? 'Hoje' : _sameDay(d, new Date(hoje.getTime() + 864e5)) ? 'Amanhã' : _etqFmtDate(d);
    return `
      <div style="display:flex;gap:12px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--border);cursor:pointer"
        onclick="_etqValidDrill='${d.toISOString()}';_etqRenderValidades(document.getElementById('etqTabContent'))">
        <div style="min-width:80px;font-size:var(--text-xs);font-weight:700;color:var(--text)">${label}</div>
        <div style="flex:1;display:flex;flex-wrap:wrap;gap:6px">
          ${etqs.slice(0, 6).map(e => `
            <span style="font-size:var(--text-xs);background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-sm);padding:2px 8px;color:var(--text)">${e.item_nome}</span>
          `).join('')}
          ${etqs.length > 6 ? `<span style="font-size:var(--text-xs);color:var(--muted)">+${etqs.length - 6}</span>` : ''}
        </div>
        <div style="font-size:var(--text-xs);font-weight:700;color:var(--muted)">${etqs.length}</div>
        ${lc('chevron-right', 14, 'var(--muted)')}
      </div>
    `;
  }).join('');
}

function _etqRenderValidadesDrill(el, dateIso) {
  const drillDate = new Date(dateIso);
  drillDate.setHours(0,0,0,0);
  const etqs = _etiquetas.filter(e => e.status === 'valida' && _sameDay(new Date(e.dt_validade), drillDate));

  el.innerHTML = `
    <div style="padding:16px 24px">
      <button onclick="_etqValidDrill=null;_etqRenderValidades(document.getElementById('etqTabContent'))"
        style="background:none;border:none;cursor:pointer;color:var(--muted);display:flex;align-items:center;gap:6px;font-size:var(--text-xs);font-weight:600;margin-bottom:14px">
        ${lc('arrow-left', 14, 'currentColor')} Voltar às validades
      </button>
      <div style="font-size:var(--text-base);font-weight:800;color:var(--text);margin-bottom:4px">
        Vencem em ${_etqFmtDate(drillDate)}
      </div>
      <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:16px">${etqs.length} etiqueta${etqs.length !== 1 ? 's' : ''}</div>

      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;max-width:900px">
        ${etqs.map(e => {
          const sv = _etqStatusInfo(e);
          const metLabel = e.metodo_status ? `${e.metodo_nome} · ${e.metodo_status}` : e.metodo_nome;
          return `
            <div onclick="_etqAbrirDetalheEtq('${e.id}')"
              style="padding:14px;border-radius:var(--radius-field);border:1px solid ${sv.cor}44;background:${sv.bg};
                cursor:pointer;transition:all .12s">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;margin-bottom:8px">
                <div style="font-size:var(--text-sm);font-weight:700;color:var(--text);line-height:1.3">${e.item_nome}</div>
                <span style="font-size:var(--text-2xs);font-weight:700;background:${sv.cor}22;color:${sv.cor};border-radius:var(--radius-xs);padding:2px 6px;flex-shrink:0;margin-left:6px">${sv.label}</span>
              </div>
              <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:4px">${metLabel}</div>
              <div style="font-size:var(--text-xs);color:var(--muted)">Resp.: ${e.responsavel_nome}</div>
              <div style="font-size:var(--text-2xs);color:var(--muted);margin-top:6px">Validade: ${_etqFmtDT(e.dt_validade)}</div>
              <div style="font-variant-numeric:tabular-nums;font-size:var(--text-xs);color:var(--brand-purple);margin-top:6px">${e.qr_hash}</div>
            </div>
          `;
        }).join('')}
      </div>
      ${etqs.length === 0 ? `<div style="text-align:center;padding:40px 0;color:var(--muted)">Nenhuma etiqueta vencendo neste dia</div>` : ''}
    </div>
  `;
}

function _etqAbrirDetalheEtq(id) {
  if (!_etqMetodos || !_etqValidades) _etqInit();
  const e = _etiquetas.find(x => x.id === id);
  if (!e) return;
  _etqDetalheId = id;

  const cfg = _etqConfigEmpresa();
  const sv  = _etqStatusInfo(e);
  const metLabel = e.metodo_status ? `${e.metodo_nome} · ${e.metodo_status}` : e.metodo_nome;
  const dtManip  = new Date(e.dt_manipulacao);
  const dtVal    = new Date(e.dt_validade);

  // Breadcrumb: categoria > produto
  document.getElementById('etqDetalheBreadcrumb').innerHTML =
    `<span style="color:var(--muted)">${e.item_cat || '—'}</span>
     <span style="margin:0 5px;color:var(--muted)">›</span>
     <span style="color:var(--brand-orange);font-weight:700">${e.item_nome}</span>`;
  document.getElementById('etqDetalheTitle').textContent = e.item_nome;

  // Preview (Suflex style)
  const previewEl = document.getElementById('etqDetalhePreview');
  const peso = e.medida ? `${e.medida} ${e.unidade || ''}` : '0 g';
  previewEl.innerHTML = `
    <div style="font-size:var(--text-xs);font-weight:bold;border-bottom:1px solid #333;padding-bottom:3px;margin-bottom:3px">${e.item_nome.toUpperCase()}</div>
    <div style="display:flex;justify-content:space-between;margin-bottom:3px;font-size:var(--text-2xs)">
      <span>${metLabel.toUpperCase()}</span><span>${peso}</span>
    </div>
    <div style="border-top:1px solid #ccc;padding-top:3px;margin-bottom:3px;font-size:var(--text-2xs)">
      <div><strong>MANIPULAÇÃO:</strong> ${_etqFmtDT(e.dt_manipulacao)}</div>
      <div><strong>VALIDADE:</strong>    ${_etqFmtDT(e.dt_validade)}</div>
    </div>
    <div style="border-top:1px solid #ccc;padding-top:3px;display:flex;gap:8px;align-items:flex-end;justify-content:space-between">
      <div style="flex:1;min-width:0;font-size:var(--text-2xs)">
        <div style="font-weight:bold">RESP.: ${(e.responsavel_nome || '').toUpperCase()}</div>
        <div style="font-weight:bold">${(cfg.nome || 'VAI TER PIZZA!').toUpperCase()}</div>
        ${cfg.cnpj ? `<div>CNPJ: ${cfg.cnpj}</div>` : ''}
        ${cfg.cep  ? `<div>CEP: ${cfg.cep}${cfg.endereco ? ' ' + cfg.endereco : ''}</div>` : ''}
        <div style="margin-top:4px;font-size:var(--text-2xs);font-weight:bold">${e.qr_hash}${e.quantidade > 1 ? ` · ${e.lote_posicao || 1}/${e.quantidade}` : ''}</div>
      </div>
      <img id="etqDetQRImg" width="62" height="62" alt="QR" style="border-radius:var(--radius-xs);flex-shrink:0">
    </div>
  `;
  // Gera QR real
  setTimeout(() => _etqRenderQR('etqDetQRImg', e.qr_hash, 62), 30);

  // Zona de baixa rápida (apenas se válida)
  const baixaEl = document.getElementById('etqDetalheBaixaZone');
  if (e.status === 'valida') {
    baixaEl.innerHTML = `
      <div style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);margin-bottom:8px">Dar baixa nesta etiqueta</div>
      <div style="display:flex;flex-direction:column;gap:6px">
        <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="_etqDarBaixa('${id}','consumida')" style="justify-content:flex-start;gap:8px">
          ${lc('check-circle',14,'var(--green)')} Consumida / Utilizada
        </button>
        <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="_etqDarBaixa('${id}','descartada')" style="justify-content:flex-start;gap:8px">
          ${lc('trash-2',14,'var(--orange-dark)')} Descartada / Perdida
        </button>
        <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="_etqDarBaixa('${id}','nao_encontrada')" style="justify-content:flex-start;gap:8px">
          ${lc('help-circle',14,'var(--muted)')} Não encontrada
        </button>
      </div>`;
  } else {
    const statusLabel = { excluida: 'Excluída', consumida: 'Consumida', descartada: 'Descartada', nao_encontrada: 'Não encontrada', vencida: 'Vencida' }[e.status] || e.status;
    baixaEl.innerHTML = `
      <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-field);padding:10px;font-size:var(--text-xs);color:var(--muted);text-align:center">
        ${lc('info',13,'currentColor')} Status: <strong>${statusLabel}</strong>
      </div>`;
  }

  // Etiquetas associadas (mesmo lote / mesmo item+metodo+data)
  const assocEl = document.getElementById('etqDetalheAssociadas');
  const sameBatch = _etiquetas.filter(x =>
    x.item_id === e.item_id &&
    x.metodo_id === e.metodo_id &&
    _sameDay(new Date(x.dt_manipulacao), dtManip) &&
    x.status !== 'excluida'
  ).sort((a, b) => new Date(a.created_at) - new Date(b.created_at));

  assocEl.innerHTML = sameBatch.map((x, idx) => {
    const xsv = _etqStatusInfo(x);
    const isThis = x.id === id;
    return `
      <label style="display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:var(--radius-field);
        border:1px solid ${isThis ? 'var(--brand-purple)' : 'var(--border)'};
        background:${isThis ? 'var(--purple-xlight)' : 'var(--surface)'};cursor:pointer">
        <span style="font-size:var(--text-xs);color:var(--muted);min-width:20px;text-align:right">${String(idx+1).padStart(2,'0')}</span>
        <span style="font-variant-numeric:tabular-nums;font-size:var(--text-xs);font-weight:700;color:var(--brand-purple);flex:1">${x.qr_hash}</span>
        ${x.quantidade > 1 ? `<span style="font-size:var(--text-2xs);color:var(--muted);font-variant-numeric:tabular-nums;">${x.lote_posicao || 1}/${x.quantidade}</span>` : ''}
        <span style="font-size:var(--text-2xs);font-weight:700;padding:2px 7px;border-radius:var(--radius-field);background:${xsv.bg};color:${xsv.cor}">${xsv.label}</span>
        <input type="checkbox" class="etq-assoc-chk" data-id="${x.id}" ${isThis ? 'checked' : ''}
          style="width:16px;height:16px;accent-color:var(--brand-purple)">
      </label>`;
  }).join('') || `<div style="text-align:center;padding:30px 0;color:var(--muted);font-size:var(--text-sm)">Nenhuma etiqueta associada</div>`;

  // Footer: Excluir só se há etiquetas válidas
  const delBtn = document.getElementById('etqDetalheExcluirBtn');
  if (delBtn) delBtn.style.display = sameBatch.length > 0 ? 'inline-flex' : 'none';

  document.getElementById('etqDetalheOverlay').classList.add('open');
}

function _etqDetalheToggleAll() {
  const chks = document.querySelectorAll('.etq-assoc-chk');
  const allChecked = [...chks].every(c => c.checked);
  chks.forEach(c => c.checked = !allChecked);
  const btn = document.getElementById('etqDetalheSelAll');
  if (btn) btn.textContent = allChecked ? 'Selecionar todas' : 'Desmarcar todas';
}

function _etqDarBaixaSelecao(tipo) {
  const chks = [...document.querySelectorAll('.etq-assoc-chk:checked')];
  const ids = chks.map(c => c.dataset.id);
  if (ids.length === 0) { toast('Selecione ao menos uma etiqueta', 'err'); return; }
  const tipoLabel = { excluida: 'excluir', consumida: 'marcar como consumida', descartada: 'marcar como descartada', nao_encontrada: 'marcar como não encontrada' }[tipo] || tipo;
  vtpConfirm({
    title: `${ids.length} etiqueta${ids.length > 1 ? 's' : ''} selecionada${ids.length > 1 ? 's' : ''}`,
    message: `Confirma ${tipoLabel} as etiquetas selecionadas?`,
    confirmLabel: tipo === 'excluida' ? 'Excluir' : 'Confirmar',
    danger: tipo === 'excluida',
    onConfirm: () => {
      ids.forEach(id => {
        const etq = _etiquetas.find(x => x.id === id);
        if (etq) etq.status = tipo;
      });
      _saveEtiquetas();
      _etqUpdateBadge();
      closeModal('etqDetalheOverlay');
      toast(`${ids.length} etiqueta${ids.length > 1 ? 's' : ''} ${tipoLabel === 'excluir' ? 'excluída' + (ids.length > 1 ? 's' : '') : 'atualizadas'}`, 'ok');
      const tabEl = document.getElementById('etqTabContent');
      if (tabEl) _etqRenderValidades(tabEl);
    },
  });
}

function _etqDarBaixa(id, tipo) {
  const e = _etiquetas.find(x => x.id === id);
  if (!e) return;

  // Descartada → abre modal de desperdício pré-preenchido
  if (tipo === 'descartada') {
    _etqAbrirModalDesperdicio(e);
    return;
  }

  const tipoLabel = { consumida: 'Consumida / Utilizada', nao_encontrada: 'Não encontrada', excluida: 'Excluída' }[tipo] || tipo;
  vtpConfirm({
    title: `Dar baixa: ${e.item_nome}`,
    message: `Marcar esta etiqueta como "${tipoLabel}"?`,
    confirmLabel: 'Confirmar baixa',
    danger: tipo === 'excluida',
    onConfirm: () => {
      e.status = tipo;
      _saveEtiquetas();
      _etqUpdateBadge();
      closeModal('etqDetalheOverlay');
      closeModal('etqScannerOverlay');
      closeModal('etqBaixaOverlay');
      toast(`${lc('check-circle',14,'var(--green)')} Etiqueta marcada como ${tipoLabel.toLowerCase()}`, 'ok');
      const tabEl = document.getElementById('etqTabContent');
      if (tabEl && _etqTab === 'validades') _etqRenderValidades(tabEl);
    },
  });
}

function _etqAbrirModalDesperdicio(e) {
  // Monta opções de tipo de desperdício
  const tiposOpts = '<option value="">Selecionar…</option>' + (typeof tiposSaidaDe === 'function' ? tiposSaidaDe('desperdicio') : [])
    .map(t => `<option value="${t.id}">${t.label}</option>`).join('');

  const qty    = e.medida  || e.quantidade || '';
  const unid   = e.unidade || '';
  const hoje   = new Date().toISOString().slice(0,10);

  // Cria overlay temporário
  const ovId = 'etqDespOverlay';
  let ov = document.getElementById(ovId);
  if (!ov) {
    ov = document.createElement('div');
    ov.id = ovId;
    ov.className = 'overlay';
    document.body.appendChild(ov);
  }

  ov.innerHTML = `
    <div class="mbox" style="max-width:420px">
      <div class="mh">
        <div class="mt">${lc('trash-2',16,'var(--orange-dark)')} Registrar Desperdício</div>
        <button class="mc" onclick="closeModal('${ovId}')"></button>
      </div>
      <div class="mb" style="display:flex;flex-direction:column;gap:14px">
        <div style="background:var(--surface2);border-radius:var(--radius-field);padding:10px 14px;font-size:var(--text-sm)">
          <div style="font-weight:700;color:var(--text)">${e.item_nome}</div>
          <div style="color:var(--muted);margin-top:2px">${qty ? qty + ' ' + unid : 'Quantidade não informada'}</div>
        </div>
        <div class="field">
          <label>Tipo de desperdício *</label>
          <select class="inp d-select" id="etqDespTipo">${tiposOpts}</select>
        </div>
        <div class="f2">
          <div class="field">
            <label>Quantidade *</label>
            <input class="inp d-input" type="number" id="etqDespQty" value="${qty}" min="0.001" step="0.001" placeholder="0">
          </div>
          <div class="field">
            <label>Unidade</label>
            <input class="inp d-input" id="etqDespUnid" value="${unid}" placeholder="kg, g, L…">
          </div>
        </div>
        <div class="field">
          <label>Responsável *</label>
          <input class="inp d-input" id="etqDespResp" placeholder="Nome de quem está registrando">
        </div>
        <div class="field">
          <label>Observação</label>
          <input class="inp d-input" id="etqDespObs" placeholder="Opcional">
        </div>
      </div>
      <div class="mf" style="gap:8px">
        <button class="btn d-btn btn-ghost d-btn-ghost" onclick="closeModal('${ovId}')">Cancelar</button>
        <button class="btn d-btn btn-primary d-btn-primary" style="background:var(--orange-dark);border-color:var(--orange-dark)"
          onclick="_etqConfirmarDesperdicio('${e.id}','${ovId}')">
          ${lc('check-circle',14,'#fff')} Confirmar desperdício
        </button>
      </div>
    </div>`;

  ov.classList.add('open');
}

function _etqConfirmarDesperdicio(etqId, ovId) {
  const e    = _etiquetas.find(x => x.id === etqId);
  if (!e) return;

  const tipo = document.getElementById('etqDespTipo')?.value;
  const qty  = parseFloat(document.getElementById('etqDespQty')?.value);
  const unid = document.getElementById('etqDespUnid')?.value.trim() || e.unidade || '';
  const resp = document.getElementById('etqDespResp')?.value.trim();
  const obs  = document.getElementById('etqDespObs')?.value.trim();

  if (!tipo)         { toast('Selecione o tipo de desperdício', 'err'); return; }
  if (!qty || qty <= 0) { toast('Informe a quantidade', 'err'); return; }
  if (!resp)         { toast('Informe o responsável', 'err'); return; }

  // Item cadastrado → baixa no estoque por ciclos (Movimentações › Baixa,
  // que também espelha em `desperdicios` pros Relatórios)
  const itemBx = (typeof items !== 'undefined') ? items.find(i => i.id === e.item_id) : null;
  if (itemBx && typeof estRegistrarBaixaItem === 'function') {
    estRegistrarBaixaItem(itemBx, qty, tipo, { obs: obs || `Descartada via Etiquetagem (etq #${etqId})`, refTipo: 'etiqueta', refId: etqId })
      .catch(err => toast('Etiqueta descartada, mas a baixa no estoque falhou: ' + err.message, 'err'));
    try { if (typeof logAudit === 'function') logAudit('desperdicio_registrado', tipo + ' — ' + e.item_nome + ' ' + qty + ' ' + unid, 'estoque'); } catch(_){}
  } else if (typeof desperdicios !== 'undefined') {
    const item   = null;
    const custo  = item ? (item.cost || 0) * qty : 0;
    const nextId = Math.max(0, ...desperdicios.map(x => x.id)) + 1;
    const d = {
      id:        nextId,
      itemId:    e.item_id || null,
      prodId:    null,
      origem:    'etiquetagem',
      nome:      e.item_nome,
      unidade:   unid,
      qty,
      tipo,
      custo,
      date:      new Date().toISOString().slice(0,10),
      resp,
      obs:       obs || `Descartada via Etiquetagem (etq #${etqId})`,
      createdAt: new Date().toISOString(),
    };
    desperdicios.push(d);
    if (typeof saveD === 'function') saveD();

    // Baixa no estoque
    if (item) {
      item.qty = Math.max(0, parseFloat((item.qty - qty).toFixed(3)));
      if (typeof saveI === 'function') saveI();
    }

    try { if (typeof logAudit === 'function') logAudit('desperdicio_registrado', tipo + ' — ' + e.item_nome + ' ' + qty + ' ' + unid, 'desperdicio'); } catch(_){}
    if (typeof renderDesperdicio === 'function') renderDesperdicio();
    if (typeof renderDashboard   === 'function') renderDashboard();
  }

  // Marca etiqueta como descartada
  e.status = 'descartada';
  _saveEtiquetas();
  _etqUpdateBadge();

  closeModal(ovId);
  closeModal('etqDetalheOverlay');
  closeModal('etqScannerOverlay');
  closeModal('etqBaixaOverlay');

  toast(`${lc('check-circle',14,'var(--green)')} Desperdício registrado e etiqueta baixada`, 'ok');

  const tabEl = document.getElementById('etqTabContent');
  if (tabEl && _etqTab === 'validades') _etqRenderValidades(tabEl);
}

// ═══════════════════════════════════════════════════════════════
// SCANNER QR — câmera + baixa manual
// ═══════════════════════════════════════════════════════════════

let _etqCamStream   = null;
let _etqScanActive  = false;
let _etqScanRAF     = null;

function _etqOpenScanner() {
  if (!_etqMetodos || !_etqValidades) _etqInit();
  document.getElementById('etqHashManual').value = '';
  document.getElementById('etqScanStatus').textContent = 'Aponte para o QR Code da etiqueta';
  document.getElementById('etqScannerOverlay').classList.add('open');
  setTimeout(_etqStartCamera, 200);
}

function _etqStartCamera() {
  if (_etqCamStream) return; // já ativa
  const video = document.getElementById('etqCamVideo');
  if (!video) return;
  navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } })
    .then(stream => {
      _etqCamStream  = stream;
      _etqScanActive = true;
      video.srcObject = stream;
      video.play();
      video.onloadedmetadata = () => _etqScanLoop();
    })
    .catch(err => {
      const st = document.getElementById('etqScanStatus');
      if (st) st.textContent = 'Câmera não disponível — use o campo manual abaixo';
    });
}

function _etqStopCamera() {
  _etqScanActive = false;
  if (_etqScanRAF) { cancelAnimationFrame(_etqScanRAF); _etqScanRAF = null; }
  if (_etqCamStream) {
    _etqCamStream.getTracks().forEach(t => t.stop());
    _etqCamStream = null;
  }
  const video = document.getElementById('etqCamVideo');
  if (video) { video.srcObject = null; }
}

function _etqScanLoop() {
  if (!_etqScanActive) return;
  const video  = document.getElementById('etqCamVideo');
  const canvas = document.getElementById('etqCamCanvas');
  if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) {
    _etqScanRAF = requestAnimationFrame(_etqScanLoop);
    return;
  }
  canvas.width  = video.videoWidth;
  canvas.height = video.videoHeight;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

  if (typeof jsQR !== 'undefined') {
    const code = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: 'dontInvert' });
    if (code?.data) {
      _etqScanActive = false; // pausa scan
      _etqHandleQRFound(code.data.trim().toUpperCase());
      return;
    }
  }
  _etqScanRAF = requestAnimationFrame(_etqScanLoop);
}

function _etqHandleQRFound(hash) {
  if (typeof navigator.vibrate === 'function') navigator.vibrate(80);
  const st = document.getElementById('etqScanStatus');
  if (st) st.textContent = `✅ Lido: ${hash}`;
  setTimeout(() => _etqBaixaPorHash(hash), 300);
}

function _etqBaixaManual() {
  const raw = (document.getElementById('etqHashManual')?.value || '').trim().toUpperCase();
  if (!raw) { toast('Digite o código da etiqueta', 'err'); return; }
  const hash = raw.startsWith('#') ? raw : '#' + raw;
  _etqBaixaPorHash(hash);
}

function _etqBaixaPorHash(hash) {
  if (!_etqMetodos || !_etqValidades) _etqInit();
  const e = _etiquetas.find(x => x.qr_hash === hash);

  if (!e) {
    toast(`QR ${hash} não encontrado no sistema`, 'err');
    // Reativa scan
    setTimeout(() => { _etqScanActive = true; _etqScanLoop(); }, 1500);
    return;
  }

  // Fecha scanner e abre resultado
  _etqStopCamera();
  closeModal('etqScannerOverlay');

  const sv  = _etqStatusInfo(e);
  const cfg = _etqConfigEmpresa();

  document.getElementById('etqBaixaTitle').textContent = e.item_nome;
  document.getElementById('etqBaixaBody').innerHTML = `
    <div style="padding:16px 20px">
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:12px">
        <span style="font-size:var(--text-xs);font-weight:700;padding:3px 10px;border-radius:var(--radius-field);background:${sv.bg};color:${sv.cor}">${sv.label}</span>
        <span style="font-size:var(--text-xs);color:var(--muted)">${e.metodo_nome}${e.metodo_status ? ' · ' + e.metodo_status : ''}</span>
      </div>
      <div style="background:var(--bg-elevated);border:1px solid var(--border);border-radius:var(--radius-field);padding:10px;font-variant-numeric:tabular-nums;font-size:var(--text-2xs);color:#000;margin-bottom:14px">
        <div style="font-size:var(--text-2xs);font-weight:bold;border-bottom:1px solid #ccc;padding-bottom:2px;margin-bottom:2px">${e.item_nome.toUpperCase()}</div>
        <div><strong>MANIPULAÇÃO:</strong> ${_etqFmtDT(e.dt_manipulacao)}</div>
        <div><strong>VALIDADE:</strong>    ${_etqFmtDT(e.dt_validade)}</div>
        <div style="margin-top:4px"><strong>RESP.:</strong> ${(e.responsavel_nome||'').toUpperCase()}</div>
        <div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px;border-top:1px solid #eee;padding-top:4px">
          <span style="font-size:var(--text-2xs);font-weight:bold">${e.qr_hash}</span>
          <img id="etqBaixaQRImg" width="50" height="50" alt="QR" style="border-radius:var(--radius-xs)">
        </div>
      </div>
      ${e.status !== 'valida' ? `
        <div style="background:var(--surface2);border:1px solid var(--border);border-radius:var(--radius-field);padding:10px;font-size:var(--text-xs);color:var(--muted);text-align:center">
          ${lc('info',13,'currentColor')} Esta etiqueta já tem status: <strong>${e.status}</strong>
        </div>` : ''}
    </div>`;

  setTimeout(() => _etqRenderQR('etqBaixaQRImg', e.qr_hash, 50), 30);

  const foot = document.getElementById('etqBaixaFoot');
  if (e.status === 'valida') {
    foot.innerHTML = `
      <button class="btn d-btn btn-outline" onclick="closeModal('etqBaixaOverlay');_etqOpenScanner()">${lc('scan-line',14,'currentColor')} Escanear outro</button>
      <button class="btn d-btn btn-ghost d-btn-ghost" onclick="_etqDarBaixa('${e.id}','nao_encontrada')" style="color:var(--muted)">${lc('help-circle',13,'currentColor')} Não encontrada</button>
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="_etqDarBaixa('${e.id}','descartada')" style="color:var(--warning-fg)">${lc('trash-2',13,'currentColor')} Descartada</button>
      <button class="btn d-btn btn-primary d-btn-primary" onclick="_etqDarBaixa('${e.id}','consumida')">${lc('check-circle',14,'#fff')} Consumida</button>`;
  } else {
    foot.innerHTML = `
      <button class="btn d-btn btn-outline" onclick="closeModal('etqBaixaOverlay');_etqOpenScanner()">${lc('scan-line',14,'currentColor')} Escanear outro</button>
      <button class="btn d-btn btn-primary d-btn-primary" onclick="closeModal('etqBaixaOverlay')">Fechar</button>`;
  }
  document.getElementById('etqBaixaOverlay').classList.add('open');
}

function _etqExcluirBatch() {
  _etqDarBaixaSelecao('excluida');
}

// ── Baixa Manual — busca por nome, sem QR ─────────────────────

function _etqAbrirBaixaManual() {
  const ovId = 'etqBaixaManualOverlay';
  let ov = document.getElementById(ovId);
  if (!ov) {
    ov = document.createElement('div');
    ov.id = ovId;
    ov.className = 'overlay';
    document.body.appendChild(ov);
  }

  ov.innerHTML = `
    <div class="mbox" style="max-width:460px">
      <div class="mh">
        <div class="mt">${lc('search',16,'var(--brand-purple)')} Baixa Manual</div>
        <button class="mc" onclick="closeModal('${ovId}')"></button>
      </div>
      <div class="mb" style="display:flex;flex-direction:column;gap:12px">
        <input class="inp d-input" id="etqBaixaManualBusca" placeholder="Buscar por nome do produto..."
          oninput="_etqBaixaManualAtualizarLista()" autofocus>
        <div id="etqBaixaManualLista" style="display:flex;flex-direction:column;gap:6px;max-height:400px;overflow-y:auto"></div>
      </div>
    </div>`;

  ov.classList.add('open');
  _etqBaixaManualAtualizarLista();
  setTimeout(() => document.getElementById('etqBaixaManualBusca')?.focus(), 50);
}

function _etqBaixaManualAtualizarLista() {
  const el = document.getElementById('etqBaixaManualLista');
  if (!el) return;
  const busca = (document.getElementById('etqBaixaManualBusca')?.value || '').trim().toLowerCase();

  const validas = _etiquetas
    .filter(e => e.status === 'valida')
    .filter(e => !busca || e.item_nome.toLowerCase().includes(busca))
    .sort((a, b) => new Date(a.dt_validade) - new Date(b.dt_validade));

  if (validas.length === 0) {
    el.innerHTML = `<div style="text-align:center;padding:30px 0;color:var(--muted);font-size:var(--text-sm)">
      ${busca ? 'Nenhuma etiqueta encontrada' : 'Nenhuma etiqueta válida no momento'}
    </div>`;
    return;
  }

  el.innerHTML = validas.slice(0, 50).map(e => {
    const sv = _etqStatusValidade(e.dt_validade);
    const metLabel = e.metodo_status ? `${e.metodo_nome} · ${e.metodo_status}` : e.metodo_nome;
    return `
      <button onclick="closeModal('etqBaixaManualOverlay');_etqAbrirDetalheEtq('${e.id}')"
        style="display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--radius-field);
          border:1px solid var(--border);background:var(--surface);cursor:pointer;text-align:left;
          font-family:Inter,sans-serif;width:100%">
        <div style="flex:1;min-width:0">
          <div style="font-size:var(--text-sm);font-weight:700;color:var(--text)">${e.item_nome}</div>
          <div style="font-size:var(--text-2xs);color:var(--muted)">${metLabel} · Resp.: ${e.responsavel_nome || '—'}</div>
        </div>
        <span style="font-size:var(--text-2xs);font-weight:700;background:${sv.cor}22;color:${sv.cor};border-radius:var(--radius-xs);padding:2px 7px;flex-shrink:0">${sv.label}</span>
      </button>`;
  }).join('') + (validas.length > 50 ? `<div style="text-align:center;padding:8px;color:var(--muted);font-size:var(--text-2xs)">+${validas.length - 50} outras — refine a busca</div>` : '');
}

// ═══════════════════════════════════════════════════════════════
// ABA: PRODUÇÃO
// ═══════════════════════════════════════════════════════════════

// Mesmo padrão de estado/cálculo do filtro de período do Dashboard
// (js/dashboard.js: _dashSetRange/_dashToggleCustomRange/_dashAplicarCustomRange/_perfGetRange).
function _etqProdSetRange(dias) {
  _etqProdFiltro = dias;
  _etqProdCustomAberto = false;
  _etqRenderProducao(document.getElementById('etqTabContent'));
}
function _etqProdToggleCustomRange() {
  _etqProdCustomAberto = !_etqProdCustomAberto;
  _etqRenderProducao(document.getElementById('etqTabContent'));
}
function _etqProdAplicarCustomRange() {
  const i = document.getElementById('etqProdCustomInicio')?.value;
  const f = document.getElementById('etqProdCustomFim')?.value;
  if (!i || !f) { toast('Selecione as duas datas', 'err'); return; }
  if (i > f) { toast('Data inicial deve ser antes da final', 'err'); return; }
  _etqProdCustomInicio = i;
  _etqProdCustomFim    = f;
  _etqProdFiltro       = 'custom';
  _etqProdCustomAberto = false;
  _etqRenderProducao(document.getElementById('etqTabContent'));
}
// Produção usa o filtro padrão de período (Hoje · Ontem · Ciclo · Mês · Personalizado); abre em "Hoje", como antes
function _etqProdPerMudou() { _etqRenderProducao(document.getElementById('etqTabContent')); }
function _etqProdGetRange() {
  _perIniciar('etqprod', null, null, 'hoje');
  const s = _per('etqprod'); _perRange('etqprod');
  return { inicio: s.de, fim: s.ate };
}
function _etqPeriodoFiltroHtml(opts) {
  const { RANGES, filtroAtual, customAberto, customInicio, customFim, fnSet, fnToggle, fnAplicar, idInicio, idFim } = opts;
  const isCustom = filtroAtual === 'custom';
  const customLabel = isCustom
    ? `${customInicio?.split('-').reverse().join('/')} – ${customFim?.split('-').reverse().join('/')}`
    : 'Personalizado';
  return `
    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;position:relative">
      <div role="tablist" class="d-tabs d-tabs-box d-tabs-sm ds-per-tabs">
        ${RANGES.map(([d,l]) => `
          <button type="button" role="tab" onclick="${fnSet}(${d})" class="d-tab${filtroAtual===d?' d-tab-active':''}">${l}</button>
        `).join('')}
        <button type="button" role="tab" onclick="${fnToggle}()" class="d-tab${isCustom?' d-tab-active':''}">
          ${lc('calendar',11,'currentColor')} ${customLabel}
        </button>
      </div>
      ${customAberto ? `
        <div style="position:absolute;top:calc(100% + 6px);left:0;z-index:20;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-field);padding:12px;box-shadow:var(--shadow-md);display:flex;align-items:end;gap:8px;flex-wrap:wrap">
          <div>
            <label style="font-size:var(--text-2xs);color:var(--muted);display:block;margin-bottom:3px">De</label>
            <input type="date" id="${idInicio}" value="${customInicio||''}" style="font-size:var(--text-xs);padding:5px 8px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--surface2);color:var(--text)">
          </div>
          <div>
            <label style="font-size:var(--text-2xs);color:var(--muted);display:block;margin-bottom:3px">Até</label>
            <input type="date" id="${idFim}" value="${customFim||''}" style="font-size:var(--text-xs);padding:5px 8px;border-radius:var(--radius-sm);border:1px solid var(--border);background:var(--surface2);color:var(--text)">
          </div>
          <button class="btn d-btn btn-primary d-btn-primary btn-xs d-btn-xs" onclick="${fnAplicar}()">Aplicar</button>
        </div>` : ''}
    </div>`;
}

function _etqRenderProducao(el) {
  const { inicio, fim } = _etqProdGetRange();

  let etqs = _etiquetas.filter(e => e.status !== 'excluida');
  etqs = etqs.filter(e => {
    const d = new Date(e.dt_manipulacao);
    return d >= inicio && d <= fim;
  });

  // Ordena por mais recente
  etqs.sort((a, b) => new Date(b.dt_manipulacao) - new Date(a.dt_manipulacao));

  const filtroHtml = _perRenderBar('etqprod', '_etqProdPerMudou');

  el.innerHTML = `
    <div style="padding:16px 24px">
      <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:16px;flex-wrap:wrap">
        ${filtroHtml}
        <span style="font-size:var(--text-xs);color:var(--muted)">${etqs.length} registro${etqs.length !== 1 ? 's' : ''}</span>
      </div>

      ${etqs.length === 0 ? `
        <div style="text-align:center;padding:60px 24px;color:var(--muted)">
          ${lc('list', 28, 'var(--border)')}
          <div style="font-size:var(--text-sm);margin-top:10px">Nenhuma etiqueta no período selecionado</div>
        </div>
      ` : `
        <div style="overflow-x:auto;border-radius:var(--radius-field);border:1px solid var(--border)">
          <table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-xs);min-width:600px">
            <thead>
              <tr style="border-bottom:2px solid var(--border);background:var(--surface2)">
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Manipulação</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Produto</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Categoria</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Conservação</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Medida</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Nº no lote</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Responsável</th>
                <th style="padding:10px 14px;text-align:left;font-weight:700;color:var(--muted);font-size:var(--text-2xs);">Status</th>
              </tr>
            </thead>
            <tbody>
              ${etqs.map((e, i) => {
                const sv = _etqStatusInfo(e); // disposição (baixa) tem prioridade sobre urgência de validade
                const metLabel = e.metodo_status ? `${e.metodo_nome} · ${e.metodo_status}` : e.metodo_nome;
                const medidaStr = e.medida ? `${e.medida} ${e.unidade || ''}` : '—';
                return `
                  <tr style="border-bottom:1px solid var(--border);background:${i%2===0?'var(--surface)':'var(--surface2)'}">
                    <td style="padding:10px 14px;color:var(--muted);white-space:nowrap">${_etqFmtDT(e.dt_manipulacao)}</td>
                    <td style="padding:10px 14px;font-weight:600;color:var(--text)">${e.item_nome}</td>
                    <td style="padding:10px 14px;color:var(--muted)">${e.item_cat || '—'}</td>
                    <td style="padding:10px 14px;color:var(--muted)">${metLabel}</td>
                    <td style="padding:10px 14px;color:var(--muted);font-variant-numeric:tabular-nums;">${medidaStr}</td>
                    <td style="padding:10px 14px;font-weight:700;text-align:center;font-variant-numeric:tabular-nums;">${e.lote_posicao || 1}/${e.quantidade}</td>
                    <td style="padding:10px 14px;color:var(--muted)">${e.responsavel_nome || '—'}</td>
                    <td style="padding:10px 14px">
                      <span style="font-size:var(--text-2xs);font-weight:700;background:${sv.cor}22;color:${sv.cor};border-radius:var(--radius-xs);padding:2px 7px">${sv.label}</span>
                    </td>
                  </tr>
                `;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </div>
  `;
}

// ═══════════════════════════════════════════════════════════════
// ABA: CADASTROS
// ═══════════════════════════════════════════════════════════════

function _etqRenderCadastros(el) {
  el.innerHTML = `
    <div style="padding:16px 24px">
      <div style="display:flex;gap:8px;margin-bottom:20px">
        <button onclick="_etqCadTab='metodos';_etqRenderCadastros(document.getElementById('etqTabContent'))"
          class="btn d-btn btn-sm d-btn-sm ${_etqCadTab==='metodos'?'btn-primary d-btn-primary':'btn-ghost d-btn-ghost'}">Métodos de Conservação</button>
        <button onclick="_etqCadTab='validades';_etqRenderCadastros(document.getElementById('etqTabContent'))"
          class="btn d-btn btn-sm d-btn-sm ${_etqCadTab==='validades'?'btn-primary d-btn-primary':'btn-ghost d-btn-ghost'}">Validades por Produto</button>
      </div>
      <div id="etqCadContent"></div>
    </div>
  `;
  const cadEl = document.getElementById('etqCadContent');
  if (_etqCadTab === 'metodos') _etqCadMetodos(cadEl);
  else _etqCadValidades(cadEl);
}

// ── Métodos ───────────────────────────────────────────────────

function _etqCadMetodos(el) {
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px;flex-wrap:wrap;gap:8px">
      <div style="font-size:var(--text-sm);font-weight:700;color:var(--text)">Métodos de conservação e sub-status</div>
      <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_etqOpenMetodoModal(null)">
        ${lc('plus', 13, '#fff')} Novo método
      </button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:10px;max-width:900px">
      ${_etqMetodos.map(m => {
        const label = m.status ? `${m.nome} · ${m.status}` : m.nome;
        const vCount = _etqValidades.filter(v => v.metodo_id === m.id).length;
        return `
          <div style="padding:14px;border-radius:var(--radius-field);border:1px solid var(--border);background:var(--surface);display:flex;align-items:center;gap:12px">
            <div style="width:36px;height:36px;border-radius:50%;background:${m.cor}22;display:flex;align-items:center;justify-content:center;flex-shrink:0">
              ${lc(m.icone || 'thermometer', 18, m.cor)}
            </div>
            <div style="flex:1;min-width:0">
              <div style="font-size:var(--text-sm);font-weight:700;color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${label}</div>
              <div style="font-size:var(--text-2xs);color:var(--muted)">${vCount} produto${vCount !== 1 ? 's' : ''} configurado${vCount !== 1 ? 's' : ''}</div>
            </div>
            <button onclick="_etqOpenMetodoModal('${m.id}')"
              style="background:none;border:none;cursor:pointer;color:var(--muted);padding:4px;border-radius:var(--radius-xs);flex-shrink:0">
              ${lc('edit-2', 14, 'currentColor')}
            </button>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

function _etqOpenMetodoModal(id) {
  if (!_etqMetodos || !_etqValidades) _etqInit();
  const m = id ? _etqMetodos.find(x => x.id === id) : null;
  document.getElementById('etqMetodoId').value     = id || '';
  document.getElementById('etqMetodoNome').value   = m?.nome   || '';
  document.getElementById('etqMetodoStatus').value = m?.status || '';
  document.getElementById('etqMetodoIcone').value  = m?.icone  || 'wind';
  document.getElementById('etqMetodoCor').value    = m?.cor    || '#0EA5E9';
  document.getElementById('etqMetodoTitle').textContent = id ? 'Editar Método' : 'Novo Método';
  document.getElementById('etqMetodoDelBtn').style.display = id ? 'inline-flex' : 'none';
  document.getElementById('etqMetodoOverlay').classList.add('open');
}

function _etqSaveMetodo() {
  const id    = document.getElementById('etqMetodoId').value;
  const nome  = document.getElementById('etqMetodoNome').value.trim();
  const status = document.getElementById('etqMetodoStatus').value.trim() || null;
  const icone = document.getElementById('etqMetodoIcone').value;
  const cor   = document.getElementById('etqMetodoCor').value;

  if (!nome) { toast('Nome é obrigatório', 'err'); return; }

  if (id) {
    const idx = _etqMetodos.findIndex(m => m.id === id);
    if (idx >= 0) { _etqMetodos[idx] = { ..._etqMetodos[idx], nome, status, icone, cor }; }
  } else {
    _etqMetodos.push({ id: _etqGenId(), nome, status, icone, cor });
  }
  _saveEtqMetodos();
  closeModal('etqMetodoOverlay');
  toast('Método salvo', 'ok');
  _etqRefreshCadastros();
}

function _etqDeleteMetodo() {
  const id = document.getElementById('etqMetodoId').value;
  if (!id) return;
  vtpConfirm({
    title: 'Excluir método',
    message: 'As validades configuradas para este método também serão removidas.',
    confirmLabel: 'Excluir',
    danger: true,
    onConfirm: () => {
      _etqMetodos = _etqMetodos.filter(m => m.id !== id);
      _etqValidades = _etqValidades.filter(v => v.metodo_id !== id);
      _saveEtqMetodos();
      _saveEtqValidades();
      closeModal('etqMetodoOverlay');
      toast('Método excluído', 'ok');
      _etqRefreshCadastros();
    },
  });
}

// ── Validades por produto ─────────────────────────────────────

function _etqCadValidades(el) {
  const allItems = typeof items !== 'undefined' ? items : [];
  const busca    = _etqWizardState._buscaCadVal || '';

  const filtrados = allItems.filter(i => i.name.toLowerCase().includes(busca.toLowerCase()));

  el.innerHTML = `
    <div style="display:flex;gap:10px;align-items:center;margin-bottom:14px;flex-wrap:wrap">
      <div style="font-size:var(--text-sm);font-weight:700;color:var(--text)">Configure quantos dias cada produto dura por método de conservação</div>
    </div>
    <div style="margin-bottom:14px">
      <input class="inp d-input" placeholder="Buscar produto..." value="${busca}"
        oninput="_etqWizardState._buscaCadVal=this.value;_etqCadValidades(document.getElementById('etqCadContent'))"
        style="max-width:360px">
    </div>

    <div style="display:flex;flex-direction:column;gap:12px;max-width:900px">
      ${filtrados.map(item => {
        const validsItem = _etqValidades.filter(v => v.item_id == item.id);
        return `
          <div style="border:1px solid var(--border);border-radius:var(--radius-field);background:var(--surface);overflow:hidden">
            <div style="padding:12px 14px;background:var(--surface2);border-bottom:1px solid var(--border);display:flex;align-items:center;gap:10px">
              <div style="flex:1">
                <div style="font-size:var(--text-sm);font-weight:700;color:var(--text)">${item.name}</div>
                <div style="font-size:var(--text-2xs);color:var(--muted)">${item.cat || '—'} · ${item.isProd ? 'Processado' : 'Insumo'}</div>
              </div>
              <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_etqOpenValidadeModal('${item.id}', null)">
                ${lc('plus', 11, 'currentColor')} Adicionar
              </button>
            </div>
            ${validsItem.length > 0 ? `
              <div style="display:flex;flex-wrap:wrap;gap:8px;padding:10px 14px">
                ${validsItem.map(v => {
                  const met = _etqMetodos.find(m => m.id === v.metodo_id);
                  if (!met) return '';
                  const label = met.status ? `${met.nome} · ${met.status}` : met.nome;
                  return `
                    <button onclick="_etqOpenValidadeModal('${item.id}','${v.metodo_id}')"
                      style="display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:var(--radius-selector);
                        border:1px solid ${met.cor}44;background:${met.cor}11;
                        cursor:pointer;font-family:Inter,sans-serif;font-size:var(--text-xs);font-weight:600;color:var(--text)">
                      ${lc(met.icone || 'thermometer', 11, met.cor)}
                      ${label}
                      <span style="font-weight:800;color:${met.cor}">${v.validade_dias}d</span>
                    </button>
                  `;
                }).join('')}
              </div>
            ` : `<div style="padding:10px 14px;font-size:var(--text-xs);color:var(--muted)">Nenhuma conservação configurada — clique em Adicionar</div>`}
          </div>
        `;
      }).join('')}
      ${filtrados.length === 0 ? `<div style="text-align:center;padding:40px 0;color:var(--muted);font-size:var(--text-sm)">Nenhum produto encontrado</div>` : ''}
    </div>
  `;
}

function _etqOpenValidadeModal(itemId, metodoId) {
  if (!_etqMetodos || !_etqValidades) _etqInit();
  const item = (typeof items !== 'undefined' ? items : []).find(i => i.id == itemId);
  const existing = metodoId ? _etqValidades.find(v => v.item_id == itemId && v.metodo_id === metodoId) : null;

  document.getElementById('etqValidadeItemId').value   = itemId;
  document.getElementById('etqValidadeMetodoId').value = metodoId || '';
  document.getElementById('etqValidadeDias').value     = existing?.validade_dias || '';
  document.getElementById('etqValidadeTitle').textContent = existing ? 'Editar Validade' : 'Nova Validade';
  document.getElementById('etqValidadeDelBtn').style.display = existing ? 'inline-flex' : 'none';

  const infoEl = document.getElementById('etqValidadeInfo');
  if (existing) {
    const met = _etqMetodos.find(m => m.id === metodoId);
    const metLabel = met ? (met.status ? `${met.nome} · ${met.status}` : met.nome) : '—';
    infoEl.innerHTML = `<strong>${item?.name || ''}</strong> &nbsp;·&nbsp; ${metLabel}`;
  } else {
    // Mostra selector de método
    const usedMetIds = _etqValidades.filter(v => v.item_id == itemId).map(v => v.metodo_id);
    const available  = _etqMetodos.filter(m => !usedMetIds.includes(m.id));
    if (available.length === 0) {
      infoEl.innerHTML = `<strong>${item?.name || ''}</strong> — Todos os métodos já estão configurados.`;
      document.getElementById('etqValidadeMetodoId').value = '';
    } else {
      infoEl.innerHTML = `
        <strong style="display:block;margin-bottom:6px">${item?.name || ''}</strong>
        <label style="font-size:var(--text-xs);display:block;margin-bottom:4px">Método de conservação *</label>
        <select class="inp d-select" id="etqValidadeMetodoSel" style="font-size:var(--text-sm);padding:6px 10px">
          <option value="">Selecione...</option>
          ${available.map(m => {
            const label = m.status ? `${m.nome} · ${m.status}` : m.nome;
            return `<option value="${m.id}">${label}</option>`;
          }).join('')}
        </select>
      `;
    }
  }

  document.getElementById('etqValidadeOverlay').classList.add('open');
}

function _etqSaveValidade() {
  if (!_etqMetodos || !_etqValidades) _etqInit();
  const itemId   = parseInt(document.getElementById('etqValidadeItemId').value) || document.getElementById('etqValidadeItemId').value;
  let metodoId   = document.getElementById('etqValidadeMetodoId').value;
  const dias     = parseInt(document.getElementById('etqValidadeDias').value);

  // Se novo, pega do select
  if (!metodoId) {
    const sel = document.getElementById('etqValidadeMetodoSel');
    if (sel) metodoId = sel.value;
  }

  if (!metodoId) { toast('Selecione um método', 'err'); return; }
  if (!dias || dias < 1) { toast('Validade deve ser pelo menos 1 dia', 'err'); return; }

  const idx = _etqValidades.findIndex(v => v.item_id == itemId && v.metodo_id === metodoId);
  if (idx >= 0) {
    _etqValidades[idx].validade_dias = dias;
  } else {
    // Salva item_id sempre como número para consistência com items array
    const itemIdNum = parseInt(itemId) || itemId;
    _etqValidades.push({ id: _etqGenId(), item_id: itemIdNum, metodo_id: metodoId, validade_dias: dias });
  }
  _saveEtqValidades();
  closeModal('etqValidadeOverlay');
  toast('Validade salva', 'ok');
  _etqRefreshCadastros();
}

function _etqDeleteValidade() {
  if (!_etqValidades) _etqInit();
  const itemId   = document.getElementById('etqValidadeItemId').value;
  const metodoId = document.getElementById('etqValidadeMetodoId').value;
  _etqValidades = _etqValidades.filter(v => !(v.item_id == itemId && v.metodo_id === metodoId));
  _saveEtqValidades();
  closeModal('etqValidadeOverlay');
  toast('Validade removida', 'ok');
  _etqRefreshCadastros();
}

// ═══════════════════════════════════════════════════════════════
// INTEGRAÇÃO — DASHBOARD BADGE
// ═══════════════════════════════════════════════════════════════

function _etqUpdateBadge() {
  const hoje = new Date();
  hoje.setHours(0,0,0,0);
  const amanha = new Date(hoje.getTime() + 864e5);

  const urgentes = _etiquetas.filter(e =>
    e.status === 'valida' &&
    new Date(e.dt_validade) >= hoje &&
    new Date(e.dt_validade) < amanha
  ).length;

  const badge = document.getElementById('badge-etiquetagem');
  if (badge) {
    if (urgentes > 0) {
      badge.style.display = 'flex';
      badge.textContent   = urgentes > 9 ? '9+' : urgentes;
    } else {
      badge.style.display = 'none';
    }
  }
}

// ═══════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════

function _etqFmtDT(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()} - ${pad(d.getHours())}H${pad(d.getMinutes())}`;
}

function _etqFmtDate(d) {
  if (!d) return '—';
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth()+1)}/${d.getFullYear()}`;
}

let _etqQRCounter = 0;
function _etqQRHash() {
  _etqQRCounter++;
  const rand = Math.random().toString(16).substr(2, 6).toUpperCase();
  return '#' + rand;
}

function _etqGenId() {
  return 'etq_' + Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

function _etqGetResponsaveis() {
  const result = [];
  const usrs = typeof users !== 'undefined' ? users : [];
  usrs.filter(u => {
    if (u.active === false) return false;
    // Só quem tiver a permissão 'Etiquetagem' configurada no perfil
    const perms = typeof getUserPerms === 'function'
      ? getUserPerms(u)
      : (typeof PERMS !== 'undefined' ? (PERMS[u.role]?.perms || []) : []);
    return perms.includes('Etiquetagem');
  }).forEach(u => {
    result.push({ id: 'u_' + u.id, nome: u.name, cargo: u.role });
  });
  return result;
}

function _etqConfigEmpresa() {
  const cfg = db._get('vtp_config', {}) || {};
  return {
    nome:     cfg.empresa    || 'Vai Ter Pizza!',
    cnpj:     cfg.cnpj      || '',
    endereco: cfg.endereco  || '',
    cep:      cfg.cep       || '',
    resp:     cfg.responsavel || '',
  };
}

// Classifica por DIA DO CALENDÁRIO (igual ao resto do módulo — cards Ontem/
// Hoje/Amanhã, agrupamento do drill-down), não por "quantas horas faltam".
// Antes usava uma janela rolante (≤24h = "Hoje", ≤48h = "Amanhã"), que dava
// rótulo errado dependendo da hora do dia (ex: algo vencendo daqui a 2 dias
// de calendário podia cair na janela de 48h e aparecer como "Amanhã").
function _etqStatusValidade(dtIso) {
  const agora = new Date();
  const val   = new Date(dtIso);
  if (val < agora) return { label: 'Vencida', cor: 'var(--red)', bg: 'var(--danger-bg,#FEE2E2)' };

  const hoje    = new Date(); hoje.setHours(0,0,0,0);
  const amanha  = new Date(hoje.getTime() + 864e5);

  if (_sameDay(val, hoje)) {
    const diffH = (val - agora) / 3600000;
    if (diffH <= 8) return { label: 'Crítico', cor: '#DC2626', bg: '#FEE2E2' };
    return { label: 'Hoje', cor: '#D97706', bg: '#FEF3C7' };
  }
  if (_sameDay(val, amanha)) return { label: 'Amanhã', cor: 'var(--success-fg,#059669)', bg: 'var(--success-bg,#D1FAE5)' };
  // --surface2 é quase idêntico ao fundo da página (--bg) — usado como
  // "preenchimento sutil" em outros lugares, mas aqui fazia o card sumir
  // visualmente. --surface é o branco de verdade, usado por cards no resto
  // do app.
  return { label: _etqFmtDate(val), cor: 'var(--muted)', bg: 'var(--surface)' };
}

// O que aconteceu com a etiqueta (baixa) importa mais que "quando vence"
// quando ela já foi resolvida — senão uma etiqueta já Consumida continua
// mostrando "Vencida"/"Hoje" como se ainda estivesse pendente. Só cai pra
// urgência de validade (_etqStatusValidade) quando ainda está 'valida'.
const ETQ_DISPOSICAO = {
  consumida:       { label: 'Consumida',       cor: 'var(--green)',      bg: 'var(--green-light)' },
  descartada:      { label: 'Descartada',      cor: 'var(--orange-dark)', bg: 'var(--orange-light)' },
  nao_encontrada:  { label: 'Não encontrada',  cor: 'var(--red)',        bg: 'var(--danger-bg,#FEE2E2)' },
  excluida:        { label: 'Excluída',        cor: 'var(--muted)',      bg: 'var(--surface2)' },
};
function _etqStatusInfo(etq) {
  if (ETQ_DISPOSICAO[etq.status]) return ETQ_DISPOSICAO[etq.status];
  if (etq.status === 'vencida') return { label: 'Vencida', cor: 'var(--red)', bg: 'var(--danger-bg,#FEE2E2)' };
  return _etqStatusValidade(etq.dt_validade); // status 'valida' — mostra urgência
}

function _sameDay(a, b) {
  return a.getFullYear() === b.getFullYear() &&
         a.getMonth()    === b.getMonth()    &&
         a.getDate()     === b.getDate();
}

// ── Re-render helper após salvar/excluir nos modais ──────────

function _etqRefreshCadastros() {
  // Se está na seção Etiquetagem do Configurações
  const cfgEl = document.getElementById('cfgEtqContent');
  if (cfgEl) {
    if (_cfgEtqTab === 'metodos')   _cfgEtqMetodos(cfgEl);
    else if (_cfgEtqTab === 'validades') _cfgEtqValidades(cfgEl);
    return;
  }
  // Fallback: re-renderiza seção inteira de Configurações
  const cfgSec = document.getElementById('cfgSectionContent');
  if (cfgSec && typeof _renderCfgSecEtiquetagem === 'function') {
    _renderCfgSecEtiquetagem(cfgSec);
  }
}

// Inicializa badge ao carregar o módulo
_etqInit();
_etqUpdateBadge();
