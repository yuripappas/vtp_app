/**
 * VTP Compras — Vai Ter Pizza!
 * vendas-ui.js — UI do módulo Vendas. Consome o motor js/vendas.js.
 *
 * Módulo Vendas: abas no topo Geral · Por canal · Repasses (vendas-canais.js) · Curva ABC.
 * CMV projetado, Consumo de insumos e Precificação moraram aqui e foram
 * para o módulo CMV (js/cmv.js), que reaproveita as funções deste arquivo
 * desenhando no mesmo #vendasTabContent.
 * Nenhuma lógica de interpretação aqui — tudo vem do motor (vendas.js).
 */

let _vdTab     = 'geral';   // 'geral' | 'canal' | 'repasses' | 'paridade' | 'produtos'
const _VD_ABAS = [
  { id: 'geral',    icon: 'bar-chart-2', label: 'Geral'      },
  { id: 'canal',    icon: 'link',        label: 'Por canal'  },
  { id: 'repasses', icon: 'calendar',    label: 'Repasses'   },
  { id: 'paridade', icon: 'trending-up', label: 'Paridade com o site' },
  { id: 'produtos', icon: 'pie-chart',   label: 'Curva ABC'  },
];
const _VD_ABA_PERM = { geral: 'Vendas', canal: 'Vendas: Por canal', repasses: 'Vendas: Repasses', paridade: 'Vendas: Paridade com o site', produtos: 'Vendas: Curva ABC' };
const _vdAbas = () => abasPermitidas(_VD_ABAS, _VD_ABA_PERM);
window._vtpGetTab_vendas = () => _vdTab;
window._vtpSetTab_vendas = v => { if (_VD_ABAS.some(a => a.id === v)) _vdTab = v; };
let _vdCanal   = '';   // '' = todos
let _vdMetaCMV = 30;   // % meta de CMV
let _vdCatOpen = null; // categoria expandida no drill-down (aba Por Insumo)
let _vdDrillExpand = false; // "mostrar todos os sabores" na categoria aberta
const _VD_DRILL_LIMITE = 8; // sabores visíveis antes do "mostrar mais"

// Sub-abas do CMV: "Geral" (categoria → produto) e "Por Insumo" (categoria →
// sabor/bebida — o drill-down que já existia, inalterado).
let _vdCmvSubTab = 'geral'; // 'geral' | 'insumo'
let _vdProdOpen  = null;    // categoria expandida na aba Geral

function renderVendas() {
  const el = document.getElementById('vendasContent');
  if (!el) return;
  const cm = document.getElementById('cmvContent'); if (cm) cm.innerHTML = ''; // evita #vendasTabContent duplicado
  const abas = _vdAbas();
  if (!abas.some(a => a.id === _vdTab)) _vdTab = abas[0]?.id || 'geral';
  _setPageTitle('Vendas');
  if (!abas.length) { el.innerHTML = '<div class="empty">Seu acesso não inclui nenhuma aba de Vendas.</div>'; return; }
  el.innerHTML = `<div class="d-tabs ds-tabbar" style="margin-bottom:16px">
      ${abas.map(a => { const on = _vdTab === a.id; return `<button onclick="_vdSetAba('${a.id}')"
        class="d-tab${on ? ' active' : ''}">${lc(a.icon, 15, 'currentColor')} ${a.label}</button>`; }).join('')}
    </div>
    <div id="vendasTabContent"></div>`;
  _vdRerender();
}

function _vdSetAba(id) {
  if (!_vdAbas().some(a => a.id === id)) return toast('Acesso não permitido para seu perfil', 'err');
  _vdTab = id;
  if (typeof _vtpPushRoute === 'function') _vtpPushRoute('vendas');
  renderVendas();
}

// Re-renderiza o filho atual (usado pelos filtros compartilhados)
function _vdRerender() {
  if (_vdTab === 'produtos')      renderVendasProdutos();
  else if (_vdTab === 'canal')    renderVendasPorCanal();
  else if (_vdTab === 'repasses') renderVendasRepasses();
  else if (_vdTab === 'paridade') renderVendasParidade();
  else                            renderVendasGeral();
}

// ══════════════════════════════════════════════════════════════
// Componente de PERÍODO compartilhado — dropdown de atalhos (Hoje,
// Ontem, Esta semana, Semana passada, Este mês, Mês passado, os 3
// meses anteriores por nome, Últimos 2/3/6 meses) + calendário duplo
// pra período personalizado. Vira o padrão de TODAS as páginas de
// Vendas (CMV, Produtos, Consumo de Insumos, Vendas/Canais) a partir
// de 2026-07-23 — substituiu 4 implementações quase idênticas de
// Hoje/7/30/60+popover. Cada página tem seu próprio namespace (ns) de
// estado, mas todas usam o mesmo HTML/lógica.
// ══════════════════════════════════════════════════════════════

const _perState = {}; // ns → { aberto, modo, de, ate, calEsq, calDir, pendente }
function _per(ns) {
  return _perState[ns] || (_perState[ns] = { aberto: false, modo: 'hoje', de: null, ate: null, calEsq: null, calDir: null, pendente: null });
}
const _PER_MESES = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];

function _perIni(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function _perFim(d) { const x = new Date(d); x.setHours(23, 59, 59, 999); return x; }
function _perFmtDataHora(d) { return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }
// Data LOCAL em "yyyy-mm-dd" — nunca usar .toISOString() aqui: converte pra
// UTC e, em fusos negativos (Brasil, UTC-3), 23:59:59 local vira o dia
// SEGUINTE em UTC, destacando 2 dias no calendário em vez de 1.
function _perIsoLocal(d) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }

// Padrão do app (decisão de 08/11/2026): Hoje, Ontem, Ciclo, Mês e Personalizado.
// Ciclo VTP = segunda a domingo da semana atual. Mês = mês corrente.
function _perPresets() {
  const hoje = _perIni(new Date());
  const fimHoje = _perFim(new Date());
  const ontem = new Date(hoje); ontem.setDate(ontem.getDate() - 1);
  const segCiclo = new Date(hoje); segCiclo.setDate(hoje.getDate() - (hoje.getDay() === 0 ? 6 : hoje.getDay() - 1));
  const primEsteMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  return [
    { id: 'hoje', label: 'Hoje', de: hoje, ate: fimHoje },
    { id: 'ontem', label: 'Ontem', de: _perIni(ontem), ate: _perFim(ontem) },
    { id: 'ciclo', label: 'Ciclo', de: segCiclo, ate: fimHoje },
    { id: 'mes', label: 'Mês', de: primEsteMes, ate: fimHoje },
  ];
}

// Adaptador para telas que guardam o período no próprio formato ('yyyy-mm-dd').
// _perIniciar: na 1ª vez, abre o filtro no período que a tela já usava (preset, se
// houver um igual; senão "Personalizado" com as mesmas datas).
function _perIniciar(ns, de, ate, presetId) {
  const s = _per(ns);
  if (s.de) return;
  const p = presetId && _perPresets().find(x => x.id === presetId);
  if (p) { s.modo = p.id; s.de = p.de; s.ate = p.ate; return; }
  s.modo = 'custom'; s.de = _perIni(new Date(de + 'T00:00:00')); s.ate = _perFim(new Date(ate + 'T00:00:00'));
}
// Período atual em dias locais 'yyyy-mm-dd'.
function _perDias(ns) {
  const s = _per(ns); _perRange(ns);
  return { de: _perIsoLocal(s.de), ate: _perIsoLocal(s.ate), modo: s.modo };
}

// Intervalo atual do namespace, em ISO — default "Hoje" se nunca escolhido.
function _perRange(ns) {
  const s = _per(ns);
  if (!s.de || !s.ate) {
    const p = _perPresets().find(x => x.id === 'hoje');
    s.de = p.de; s.ate = p.ate;
  }
  return { inicioISO: s.de.toISOString(), fimISO: s.ate.toISOString() };
}

// Rótulo legível do intervalo atual (pra frases tipo "Interpretado de X").
function _perLabel(ns) {
  const s = _per(ns);
  if (s.modo !== 'custom') return (_perPresets().find(p => p.id === s.modo) || {}).label || 'Hoje';
  return s.de && s.ate ? `${s.de.toLocaleDateString('pt-BR')} – ${s.ate.toLocaleDateString('pt-BR')}` : 'período personalizado';
}

function _perToggle(ns, renderFn) {
  const s = _per(ns);
  s.aberto = !s.aberto;
  if (s.aberto) {
    const base = s.de || new Date();
    s.calDir = new Date(base.getFullYear(), base.getMonth(), 1);
    s.calEsq = new Date(base.getFullYear(), base.getMonth() - 1, 1);
    s.pendente = null;
  }
  _perAtualizarBar(ns, renderFn);
}
function _perSetPreset(ns, id, renderFn) {
  const s = _per(ns);
  const p = _perPresets().find(x => x.id === id); if (!p) return;
  s.modo = id; s.de = p.de; s.ate = p.ate; s.pendente = null; s.aberto = false;
  window[renderFn]();
}
function _perCalNav(ns, lado, delta, renderFn) {
  const s = _per(ns);
  const ref = lado === 'esq' ? s.calEsq : s.calDir;
  ref.setMonth(ref.getMonth() + delta);
  _perAtualizarBar(ns, renderFn);
}
function _perCalClickDia(ns, iso, renderFn) {
  const s = _per(ns);
  const d = new Date(iso + 'T00:00:00');
  if (!s.pendente) { s.pendente = d; s.de = _perIni(d); s.ate = _perFim(d); }
  else {
    if (d < s.pendente) { s.de = _perIni(d); s.ate = _perFim(s.pendente); }
    else { s.de = _perIni(s.pendente); s.ate = _perFim(d); }
    s.pendente = null;
  }
  s.modo = 'custom';
  _perAtualizarBar(ns, renderFn);
}
function _perAplicarCustom(ns, renderFn) {
  _per(ns).aberto = false;
  window[renderFn]();
}

function _perCalendarioHtml(ns, mesDate, lado, renderFn) {
  const s = _per(ns);
  const ano = mesDate.getFullYear(), mes = mesDate.getMonth();
  const primeiroDiaSemana = new Date(ano, mes, 1).getDay();
  const diasNoMes = new Date(ano, mes + 1, 0).getDate();
  const diasMesAnterior = new Date(ano, mes, 0).getDate();
  const hojeIso = _perIsoLocal(new Date());
  const deIso = s.de ? _perIsoLocal(s.de) : null;
  const ateIso = s.ate ? _perIsoLocal(s.ate) : null;

  const celulas = [];
  for (let i = primeiroDiaSemana - 1; i >= 0; i--) celulas.push({ dia: diasMesAnterior - i, fora: true });
  for (let d = 1; d <= diasNoMes; d++) celulas.push({ dia: d, fora: false, iso: `${ano}-${String(mes + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}` });
  while (celulas.length % 7 !== 0) celulas.push({ dia: '', fora: true });
  const semanas = [];
  for (let i = 0; i < celulas.length; i += 7) semanas.push(celulas.slice(i, i + 7));

  return `<div style="width:220px">
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
      <button onclick="_perCalNav('${ns}','${lado}',-1,'${renderFn}')" style="border:none;background:none;cursor:pointer;color:var(--muted);padding:2px;display:flex">${lc('chevron-left', 14, 'currentColor')}</button>
      <span style="font-size:var(--text-sm);font-weight:700">${_PER_MESES[mes].toLowerCase()}, ${ano}</span>
      <button onclick="_perCalNav('${ns}','${lado}',1,'${renderFn}')" style="border:none;background:none;cursor:pointer;color:var(--muted);padding:2px;display:flex">${lc('chevron-right', 14, 'currentColor')}</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;font-size:var(--text-2xs);color:var(--muted);text-align:center;margin-bottom:4px">
      ${['Do', 'Se', 'Te', 'Qu', 'Qu', 'Se', 'Sá'].map(d => `<div>${d}</div>`).join('')}
    </div>
    ${semanas.map(sem => `<div style="display:grid;grid-template-columns:repeat(7,1fr);gap:2px;margin-bottom:2px">
      ${sem.map(c => {
        if (c.fora) return `<div style="aspect-ratio:1"></div>`;
        const noRange = deIso && ateIso && c.iso >= deIso && c.iso <= ateIso;
        const isPonta = c.iso === deIso || c.iso === ateIso;
        const isHoje = c.iso === hojeIso;
        const bg = isPonta ? 'var(--purple)' : noRange ? 'var(--purple-xlight,#EFE7FE)' : 'transparent';
        const cor = isPonta ? '#fff' : 'var(--text)';
        return `<div onclick="_perCalClickDia('${ns}','${c.iso}','${renderFn}')" style="aspect-ratio:1;display:flex;align-items:center;justify-content:center;font-size:var(--text-xs);cursor:pointer;border-radius:var(--radius-sm);background:${bg};color:${cor};${isHoje && !isPonta ? 'box-shadow:inset 0 0 0 1px var(--purple)' : ''}">${c.dia}</div>`;
      }).join('')}
    </div>`).join('')}
  </div>`;
}

function _perRenderBar(ns, renderFn) {
  const s = _per(ns);
  const presets = _perPresets();
  const custom = s.modo === 'custom';
  const labelCustom = custom && s.de && s.ate
    ? `${s.de.toLocaleDateString('pt-BR')} – ${s.ate.toLocaleDateString('pt-BR')}` : 'Personalizado';

  const calendario = s.aberto ? `<div id="perDropdown_${ns}" class="ds-per-pop" onclick="event.stopPropagation()">
    <div class="ds-per-pop-head">${s.de && s.ate ? `${_perFmtDataHora(s.de)} ~ ${_perFmtDataHora(s.ate)}` : 'Selecione o período'}</div>
    <div class="ds-per-cals">
      ${_perCalendarioHtml(ns, s.calEsq, 'esq', renderFn)}
      ${_perCalendarioHtml(ns, s.calDir, 'dir', renderFn)}
    </div>
    <div class="ds-per-pop-foot">
      <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_perAplicarCustom('${ns}','${renderFn}')">OK</button>
    </div>
  </div>` : '';

  return `<div id="perBar_${ns}" class="ds-per">
    <div role="tablist" class="d-tabs d-tabs-box d-tabs-sm ds-per-tabs">
      ${presets.map(p => `<button type="button" role="tab" class="d-tab${s.modo === p.id ? ' d-tab-active' : ''}" onclick="_perSetPreset('${ns}','${p.id}','${renderFn}')">${p.label}</button>`).join('')}
      <button type="button" role="tab" class="d-tab${custom || s.aberto ? ' d-tab-active' : ''}" onclick="_perToggle('${ns}','${renderFn}')">${lc('calendar', 14, 'currentColor')} ${labelCustom}</button>
    </div>
    ${calendario}
  </div>`;
}
function _perAtualizarBar(ns, renderFn) {
  const el = document.getElementById('perBar_' + ns);
  if (el) el.outerHTML = _perRenderBar(ns, renderFn);
}

const _VD_CAT_ICON = {
  'Promo do Dia':'tag', 'Vai Ter Combo':'layers', 'Monte seu Sabor':'pizza',
  'Pizza Salgada':'pizza', 'Pizza Doce':'pizza', 'Bebidas':'coffee',
};

// Recarrega o período atual do CMV (limpa só o cache daquele intervalo)
function _cmvReload() {
  const r = _perRange('cmv');
  delete _vCache[r.inicioISO + '|' + r.fimISO];
  renderVendasCMV();
}

function _cmvFiltros() {
  const canais = ['ifood', '99food', 'site', 'outro'];
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:18px">
    ${_perRenderBar('cmv', 'renderVendasCMV')}
    <select class="inp d-select" style="max-width:170px;font-size:var(--text-sm);padding:6px 10px" onchange="_vdCanal=this.value;renderVendasCMV()">
      <option value="">Todos os canais</option>
      ${canais.map(c => `<option value="${c}"${c===_vdCanal?' selected':''}>${c}</option>`).join('')}
    </select>
    <div style="margin-left:auto;display:flex;align-items:center;gap:6px;font-size:var(--text-sm);color:var(--muted)">Meta de CMV
      <input type="number" class="inp d-input" value="${_vdMetaCMV}" min="0" max="100" onchange="_vdMetaCMV=parseFloat(this.value)||30;renderVendasCMV()" style="width:62px;text-align:right;font-size:var(--text-sm);padding:6px 8px">%
    </div>
    <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_cmvReload()">${lc('refresh-cw',12,'currentColor')} Atualizar</button>
  </div>`;
}

// ── Filho CMV ──────────────────────────────────────────────────
async function renderVendasCMV() {
  const el = document.getElementById('vendasTabContent');
  if (!el) return;
  el.innerHTML = _cmvFiltros() + `<div style="padding:40px;text-align:center;color:var(--muted)">${lc('refresh-cw',18,'currentColor')} Interpretando os pedidos do Cardápio Web...</div>`;

  const range = _perRange('cmv');
  let linhas;
  try { linhas = await vendasCarregarPeriodo(range.inicioISO, range.fimISO); }
  catch (e) { el.innerHTML = _cmvFiltros() + `<div style="padding:40px;text-align:center;color:var(--red)">Não consegui ler os pedidos: ${e.message}</div>`; return; }
  if (_vdCanal) linhas = linhas.filter(l => l.canal === _vdCanal);

  const cat  = vendasPorCategoria(linhas);
  const prod = _vdCmvSubTab === 'insumo' ? vendasProdutosPorCategoria(linhas) : null;
  const prodGeral = _vdCmvSubTab === 'geral' ? vendasPorProduto(linhas) : null;
  const pend = vendasPendencias(linhas);

  const tot = { vendas: 0, receita: 0, custo: 0 };
  for (const c of VENDAS_CATEGORIAS) { tot.vendas += cat[c].vendas; tot.receita += cat[c].receita; tot.custo += cat[c].custo; }
  const cmvGeral = tot.receita > 0 ? tot.custo / tot.receita * 100 : 0;
  const margem   = tot.receita - tot.custo;
  const corMeta  = pc => pc <= 0 ? 'var(--muted)' : pc > _vdMetaCMV ? 'var(--red)' : 'var(--green)';

  const kpi = (lbl, val, cor) => `<div class="ds-kpi">
    <div class="ds-kpi-l">${lbl}</div>
    <div class="ds-kpi-v" style="${cor ? 'color:' + cor : ''}">${val}</div></div>`;

  const nPend = pend.sabPend.length + pend.bebPend.length;
  const banner = nPend ? `<div class="card d-card ds-card" style="padding:12px 16px;margin-bottom:16px;border-color:var(--warning-fg,#D97706);background:var(--warning-bg,#FEF3C7)">
      <div style="font-size:var(--text-sm);font-weight:700;color:var(--warning-fg,#B45309)">${lc('alert-triangle',14,'currentColor')} CMV parcial — ${nPend} item(ns) vendidos sem ficha técnica</div>
      <div style="font-size:var(--text-xs);color:var(--warning-fg,#92400E);margin-top:3px">${[...pend.sabPend,...pend.bebPend].slice(0,6).map(s=>_cwTitulo(s.nome)+' ('+s.vendas+')').join(' · ')}${nPend>6?' …':''}</div>
      <div style="font-size:var(--text-xs);color:var(--muted);margin-top:5px">Cadastre a ficha em <b>Configurações → Produtos</b> para o custo entrar no cálculo.</div>
    </div>` : '';

  const linhaCat = (nome) => {
    const d = cat[nome]; if (!d || !d.vendas) return '';
    const pc = d.receita > 0 ? d.custo / d.receita * 100 : 0;
    const aberta = _vdCatOpen === nome;
    // Cabeçalho tingido na cor da meta de CMV — dá pra escanear a lista de
    // categorias de cima a baixo e ver quais estouraram a meta sem ler
    // nenhum número (mesma cor já usada no valor de CMV%).
    return `<div class="card d-card ds-card" style="padding:0;margin-bottom:8px;overflow:hidden">
      <div style="overflow-x:auto;-webkit-overflow-scrolling:touch">
        <div style="min-width:560px">
          <div onclick="_vdCatOpen='${aberta ? '' : nome}';_vdDrillExpand=false;renderVendasCMV()" style="display:grid;grid-template-columns:22px 1.4fr 1fr 1fr 90px 1fr;gap:12px;align-items:center;padding:13px 16px;cursor:pointer;background:color-mix(in oklab, ${corMeta(pc)} 10%, var(--color-base-100))">
            <span style="color:var(--muted);display:inline-flex;transform:rotate(${aberta?90:0}deg);transition:transform .15s">${lc('chevron-right',16,'currentColor')}</span>
            <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:var(--text-md)">${lc(_VD_CAT_ICON[nome]||'pizza',16,'var(--purple)')} ${nome}</div>
            <div style="text-align:right"><div style="font-size:var(--text-2xs);color:var(--muted)">RECEITA</div><div style="font-weight:700">R$ ${fmt(d.receita)}</div></div>
            <div style="text-align:right"><div style="font-size:var(--text-2xs);color:var(--muted)">CUSTO</div><div style="font-weight:700">R$ ${fmt(d.custo)}</div></div>
            <div style="text-align:right"><div style="font-size:var(--text-2xs);color:var(--muted)">CMV</div><div style="font-weight:800;color:${corMeta(pc)}">${d.custo>0?fmt(pc)+'%':'—'}</div></div>
            <div style="text-align:right"><div style="font-size:var(--text-2xs);color:var(--muted)">MARGEM</div><div style="font-weight:700">R$ ${fmt(d.receita-d.custo)}</div></div>
          </div>
          ${aberta ? _vdDrillCategoria(prod[nome]) : ''}
        </div>
      </div>
    </div>`;
  };

  const subTabBtn = (id, lbl) => `<button onclick="_vdCmvSubTab='${id}';renderVendasCMV()" style="padding:8px 18px;font-size:var(--text-sm);font-weight:700;border:none;cursor:pointer;background:${id===_vdCmvSubTab?'var(--purple)':'transparent'};color:${id===_vdCmvSubTab?'#fff':'var(--muted)'};border-radius:var(--radius-field)">${lbl}</button>`;
  const subTabs = `<div style="display:inline-flex;gap:3px;background:var(--surface2);border-radius:var(--radius-field);padding:3px;margin-bottom:16px">
    ${subTabBtn('geral','Geral')}${subTabBtn('insumo','Por Insumo')}
  </div>`;

  const corpo = _vdCmvSubTab === 'geral'
    ? _vdRenderGeral(prodGeral)
    : `<div style="font-size:var(--text-xs);font-weight:700;color:var(--muted);margin-bottom:10px">Por categoria <span style="font-weight:400;text-transform:none">— clique para ver o detalhe</span></div>
       ${VENDAS_CATEGORIAS.map(linhaCat).join('')}`;

  el.innerHTML = _cmvFiltros() + `
    <div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:14px">Interpretado de <b>${_perLabel('cmv')}</b>${_vdCanal?` · canal <b>${_vdCanal}</b>`:''} · ${tot.vendas} linhas de venda</div>
    <div class="ds-stats" style="margin-bottom:20px">
      ${kpi('Receita', 'R$ ' + fmt(tot.receita))}
      ${kpi('Custo (CMV)', 'R$ ' + fmt(tot.custo))}
      ${kpi('CMV', tot.custo>0?fmt(cmvGeral)+'%':'—', corMeta(cmvGeral))}
      ${kpi('Margem', 'R$ ' + fmt(margem))}
    </div>
    ${banner}
    ${subTabs}
    ${corpo}`;
}

// Aba "Geral" — categoria → produto (o que o catálogo do CW realmente vende
// em cada categoria; ver comentário de vendasPorProduto em vendas.js).
function _vdRenderGeral(prodPorCategoria) {
  const catsComVenda = VENDAS_CATEGORIAS.filter(c => prodPorCategoria[c]?.produtos?.length);
  if (!catsComVenda.length) return '<div class="ft-empty-list">Sem vendas no período</div>';

  const fmtQ = n => Math.round(n).toLocaleString('pt-BR');
  const corMeta = pc => pc <= 0 ? 'var(--muted)' : pc > _vdMetaCMV ? 'var(--red)' : 'var(--green)';
  const GRID = '22px 1.6fr 1fr 1.2fr 1fr 1fr 1fr 80px 1fr';

  const linhaProd = (p) => {
    const pc = p.receita > 0 ? p.custo / p.receita * 100 : 0;
    return `<div style="display:grid;grid-template-columns:${GRID};gap:12px;align-items:center;padding:8px 16px 8px 38px;font-size:var(--text-sm);border-top:1px solid var(--border)">
      <div></div>
      <div>${p.nome}</div>
      <div style="text-align:right">${fmtQ(p.qtd)}</div>
      <div style="text-align:right">R$ ${fmt(p.receita)}</div>
      <div style="text-align:right;color:var(--muted)">R$ ${fmt(p.precoMedio)}</div>
      <div style="text-align:right;color:var(--muted)">R$ ${fmt(p.custoMedio)}</div>
      <div style="text-align:right;color:var(--muted)">R$ ${fmt(p.custo)}</div>
      <div style="text-align:right;font-weight:700;color:${corMeta(pc)}">${p.custo>0?fmt(pc)+'%':'—'}</div>
      <div style="text-align:right;font-weight:700;color:${p.lucro<0?'var(--red)':'var(--green)'}">R$ ${fmt(p.lucro)}</div>
    </div>`;
  };

  const linhaCat = (nome) => {
    const d = prodPorCategoria[nome]; if (!d || !d.produtos.length) return '';
    const aberta = _vdProdOpen === nome;
    const lucro = d.receita - d.custo;
    const pc = d.receita > 0 ? d.custo / d.receita * 100 : 0;
    return `<div class="card d-card ds-card" style="padding:0;margin-bottom:8px;overflow:hidden">
      <div style="overflow-x:auto;-webkit-overflow-scrolling:touch">
        <div style="min-width:820px">
          <div onclick="_vdProdOpen='${aberta ? '' : nome}';renderVendasCMV()" style="display:grid;grid-template-columns:${GRID};gap:12px;align-items:center;padding:13px 16px;cursor:pointer;background:var(--surface2)">
            <span style="color:var(--muted);display:inline-flex;transform:rotate(${aberta?90:0}deg);transition:transform .15s">${lc('chevron-right',16,'currentColor')}</span>
            <div style="display:flex;align-items:center;gap:8px;font-weight:700;font-size:var(--text-md)">${lc(_VD_CAT_ICON[nome]||'pizza',16,'var(--purple)')} ${nome}</div>
            <div style="text-align:right;font-weight:700">${fmtQ(d.vendas)}</div>
            <div style="text-align:right;font-weight:700">R$ ${fmt(d.receita)}</div>
            <div style="text-align:right;color:var(--muted)">R$ ${fmt(d.vendas>0?d.receita/d.vendas:0)}</div>
            <div style="text-align:right;color:var(--muted)">R$ ${fmt(d.vendas>0?d.custo/d.vendas:0)}</div>
            <div style="text-align:right;color:var(--muted)">R$ ${fmt(d.custo)}</div>
            <div style="text-align:right;font-weight:800;color:${corMeta(pc)}">${d.custo>0?fmt(pc)+'%':'—'}</div>
            <div style="text-align:right;font-weight:800;color:${lucro<0?'var(--red)':'var(--green)'}">R$ ${fmt(lucro)}</div>
          </div>
          ${aberta ? d.produtos.map(linhaProd).join('') : ''}
        </div>
      </div>
    </div>`;
  };

  return `<div style="font-size:var(--text-xs);font-weight:700;color:var(--muted);margin-bottom:10px">Por categoria e produto <span style="font-weight:400;text-transform:none">— clique para expandir</span></div>
    <div style="display:grid;grid-template-columns:${GRID};gap:12px;padding:0 16px 6px;font-size:var(--text-2xs);font-weight:700;color:var(--muted);">
      <div></div><div>Categoria / Produto</div><div style="text-align:right">Qtde vendida</div><div style="text-align:right">Faturamento</div><div style="text-align:right">Preço médio</div><div style="text-align:right">Custo médio</div><div style="text-align:right">Custo total</div><div style="text-align:right">CMV</div><div style="text-align:right">Lucro</div>
    </div>
    ${catsComVenda.map(linhaCat).join('')}`;
}

// Drill-down: opções/bebidas vendidas na categoria, com custo de ficha.
// Pizza Grande/Pequena entram como linhas próprias (custo da massa, caixa,
// embalagem — separado do recheio) sempre no topo; sabores e bebidas ficam
// em seções separadas (com ícone por tipo), e sabores de cauda longa (venda
// baixa) ficam recolhidos atrás de "+ N outros sabores".
function _vdDrillCategoria(dados) {
  if (!dados) return '';
  const base = [];
  if (dados.pizzasGrande) {
    const custoUn = vendasCustoBase('grande');
    base.push({ nome: 'Pizza Grande — massa, caixa e embalagem', qtdHtml: `${dados.pizzasGrande} un`, custoUn, custoTot: custoUn * dados.pizzasGrande, temFicha: custoUn > 0, destaque: true });
  }
  if (dados.pizzasPequena) {
    const custoUn = vendasCustoBase('pequena');
    base.push({ nome: 'Pizza Pequena — massa, caixa e embalagem', qtdHtml: `${dados.pizzasPequena} un`, custoUn, custoTot: custoUn * dados.pizzasPequena, temFicha: custoUn > 0, destaque: true });
  }

  const sabores = [];
  for (const [k, m] of Object.entries(dados.sabores || {})) {
    const opc = vendasOpcaoDeSabor(k);
    const custoUn = vendasCustoOpcao(k);
    const qtdHtml = `${m.total} meias<div style="font-size:var(--text-2xs);color:var(--muted);font-weight:400">${m.grande} grande · ${m.pequena} pequena</div>`;
    sabores.push({ nome: opc ? opc.nome : _cwTitulo(k), qtdHtml, custoUn, custoTot: custoUn * m.total, temFicha: opc?.fichaTecnica?.ingredientes?.length > 0, icone: 'pizza' });
  }
  sabores.sort((a, b) => b.custoTot - a.custoTot);

  const bebidas = [];
  for (const [k, q] of Object.entries(dados.bebidas || {})) {
    const c = _cwRank(k, _cwPoolBebidas(), 'nome', 1)[0];
    const alvo = (c && c.s >= 0.6) ? c.x : null;
    const item = alvo ? (alvo.tipo === 'produto' ? produtos.find(p => p.id === alvo.id) : items.find(i => i.id === alvo.id)) : null;
    const custoUn = item?.fichaTecnica ? _calcCustoFicha(item.fichaTecnica) : (item?.cost || 0);
    bebidas.push({ nome: item ? (item.name || item.nome) : _cwTitulo(k), qtdHtml: `${q} un`, custoUn, custoTot: custoUn * q, temFicha: !!item, icone: 'coffee' });
  }
  bebidas.sort((a, b) => b.custoTot - a.custoTot);

  if (!base.length && !sabores.length && !bebidas.length) return '';

  const linha = (x) => `<div style="display:grid;grid-template-columns:22px 1.4fr 1fr 1fr 90px 1fr;gap:12px;align-items:center;padding:8px 16px;font-size:var(--text-sm);${x.destaque?'background:var(--surface);font-weight:600':''}">
      <span style="color:var(--muted);display:inline-flex">${x.icone ? lc(x.icone, 13, 'currentColor') : ''}</span>
      <div>${x.nome} ${x.temFicha?'':`<span style="font-size:var(--text-2xs);background:var(--yellow-light);color:var(--warning-fg,#B45309);padding:1px 6px;border-radius:var(--radius-sm);margin-left:4px">sem ficha</span>`}</div>
      <div style="text-align:right;color:var(--muted)">${x.qtdHtml}</div>
      <div style="text-align:right;color:var(--muted)">R$ ${fmt(x.custoUn)}</div>
      <div></div>
      <div style="text-align:right;font-weight:600">R$ ${fmt(x.custoTot)}</div>
    </div>`;

  const secao = (label) => `<div style="padding:7px 16px 5px;font-size:var(--text-2xs);font-weight:700;color:var(--muted);">${label}</div>`;

  const saboresVisiveis = _vdDrillExpand ? sabores : sabores.slice(0, _VD_DRILL_LIMITE);
  const restantes = sabores.length - saboresVisiveis.length;
  const btnMais = restantes > 0 ? `<div style="padding:8px 16px">
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_vdDrillExpand=true;renderVendasCMV()">+ ${restantes} outro${restantes>1?'s':''} sabor${restantes>1?'es':''}</button>
    </div>` : '';

  return `<div style="border-top:1px solid var(--border);background:var(--surface2)">
    ${base.map(linha).join('')}
    ${sabores.length ? secao('Sabores') + saboresVisiveis.map(linha).join('') + btnMais : ''}
    ${bebidas.length ? secao('Bebidas') + bebidas.map(linha).join('') : ''}
  </div>`;
}


// ══════════════════════════════════════════════════════════════
// Filho CONSUMO DE INSUMOS — quanto de cada INSUMO CRU saiu por período.
// Preparados (ex.: Mussarela Triturada) não aparecem — o consumo deles
// cascateia pra ficha técnica própria até virar insumo cru (Mussarela em
// Barra), que é o que interessa pra comprar/repor estoque. Lista TODO o
// cadastro de insumos — quem não vendeu no período aparece com consumo
// zero. % é por CUSTO (unidades diferentes não somam em quantidade).
// Filtro de categoria aceita múltipla seleção.
// ══════════════════════════════════════════════════════════════

let _inBusca        = '';
let _inCats         = [];     // categorias selecionadas — [] = todas
let _inCatAberto    = false;

function _inToggleCatPopover() {
  _inCatAberto = !_inCatAberto;
  renderVendasInsumos();
}

function _inToggleCat(cat) {
  const i = _inCats.indexOf(cat);
  if (i >= 0) _inCats.splice(i, 1); else _inCats.push(cat);
  renderVendasInsumos();
}

function _inLimparCats() {
  _inCats = [];
  renderVendasInsumos();
}

function _inMarcarTodasCats() {
  _inCats = [...(typeof CATEGORIAS_INSUMO !== 'undefined' ? CATEGORIAS_INSUMO : [])];
  renderVendasInsumos();
}

function _inFiltroCategoria() {
  const cats = (typeof CATEGORIAS_INSUMO !== 'undefined' ? CATEGORIAS_INSUMO : []);
  const label = _inCats.length === 0 ? 'Todas categorias' : _inCats.length === 1 ? _inCats[0] : `${_inCats.length} categorias`;
  return `<div style="position:relative">
    <button onclick="_inToggleCatPopover()" style="font-size:var(--text-xs);padding:6px 12px;border-radius:var(--radius-field);border:1px solid var(--border);cursor:pointer;display:flex;align-items:center;gap:6px;font-weight:${_inCats.length?'700':'500'};background:${_inCats.length?'var(--purple-xlight)':'var(--bg)'};color:${_inCats.length?'var(--purple)':'var(--text2)'}">
      ${lc('filter',11,'currentColor')} ${label}
    </button>
    ${_inCatAberto ? `
      <div style="position:absolute;top:calc(100% + 6px);left:0;z-index:20;background:var(--bg);border:1px solid var(--border);border-radius:var(--radius-field);padding:10px;box-shadow:var(--shadow-md);min-width:200px;max-height:280px;overflow-y:auto">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;padding-bottom:6px;border-bottom:1px solid var(--border)">
          <span style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);">Categorias</span>
          <span style="display:flex;gap:8px">
            <button onclick="_inMarcarTodasCats()" style="font-size:var(--text-2xs);color:var(--purple);background:none;border:none;cursor:pointer;font-weight:600;padding:0">Marcar todas</button>
            <button onclick="_inLimparCats()" style="font-size:var(--text-2xs);color:var(--purple);background:none;border:none;cursor:pointer;font-weight:600;padding:0">Limpar</button>
          </span>
        </div>
        ${cats.map(c => `
          <label style="display:flex;align-items:center;gap:6px;font-size:var(--text-sm);padding:4px 2px;cursor:pointer;white-space:nowrap">
            <input type="checkbox" ${_inCats.includes(c)?'checked':''} onchange="_inToggleCat('${c.replace(/'/g,"\\'")}')" style="accent-color:var(--purple)">
            ${c}
          </label>`).join('') || '<div style="font-size:var(--text-xs);color:var(--muted)">Nenhuma categoria cadastrada</div>'}
      </div>` : ''}
  </div>`;
}

function _inFiltros() {
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:16px">
    ${_perRenderBar('insumos', 'renderVendasInsumos')}
    ${_inFiltroCategoria()}
    <div style="position:relative;margin-left:auto">
      <input class="inp d-input" id="inBusca" placeholder="Buscar insumo..." value="${_inBusca.replace(/"/g,'&quot;')}" oninput="_inBusca=this.value;_inRenderTabela()" style="width:220px;font-size:var(--text-sm);padding:6px 10px 6px 30px">
      <span style="position:absolute;left:9px;top:50%;transform:translateY(-50%);color:var(--muted);pointer-events:none">${lc('search',14,'currentColor')}</span>
    </div>
    <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_inReload()">${lc('refresh-cw',12,'currentColor')} Atualizar</button>
  </div>`;
}

let _inDados = null; // { insumos, custoTotal } do período atual

function _inReload() {
  const r = _perRange('insumos');
  delete _vCache[r.inicioISO + '|' + r.fimISO];
  renderVendasInsumos();
}

async function renderVendasInsumos() {
  const el = document.getElementById('vendasTabContent');
  if (!el) return;
  const r = _perRange('insumos');
  el.innerHTML = _inFiltros() + `<div style="padding:40px;text-align:center;color:var(--muted)">${lc('refresh-cw',18,'currentColor')} Somando os insumos vendidos...</div>`;

  let linhas;
  try { linhas = await vendasCarregarPeriodo(r.inicioISO, r.fimISO); }
  catch (e) { el.innerHTML = _inFiltros() + `<div style="padding:40px;text-align:center;color:var(--red)">Erro: ${e.message}</div>`; return; }
  if (_vdCanal) linhas = linhas.filter(l => l.canal === _vdCanal);

  _inDados = vendasInsumosConsumidos(linhas);
  const { insumos, custoTotal, naoRastreado } = _inDados;

  const kpi = (lbl, val, sub, bg, fg) => `<div class="ds-kpi">
    <div class="ds-kpi-l">${lbl}</div>
    <div class="ds-kpi-v" style="color:${fg}">${val}</div>
    ${sub?`<div class="ds-kpi-sub" style="color:var(--muted);font-weight:500">${sub}</div>`:''}</div>`;

  const nf = n => (Math.round(n * 100) / 100).toLocaleString('pt-BR');
  const banner = naoRastreado.length ? `<div class="card d-card ds-card" style="padding:12px 16px;margin-bottom:16px;border-color:var(--warning-fg,#D97706);background:var(--warning-bg,#FEF3C7)">
      <div style="font-size:var(--text-sm);font-weight:700;color:var(--warning-fg,#B45309)">${lc('alert-triangle',14,'currentColor')} Consumo parcial — ${naoRastreado.length} processado(s) sem ficha técnica</div>
      <div style="font-size:var(--text-xs);color:var(--warning-fg,#92400E);margin-top:3px">${naoRastreado.slice(0,6).map(x=>`${x.nome} (${nf(x.qtd)} ${x.unidade})`).join(' · ')}${naoRastreado.length>6?' …':''}</div>
      <div style="font-size:var(--text-xs);color:var(--muted);margin-top:5px">Cadastre a ficha em <a href="#" onclick="event.preventDefault();setCadTab('preparo');goModule('cadastros')" style="color:var(--purple);font-weight:600;text-decoration:none">Cadastros → Pré-preparo</a> para o consumo entrar no cálculo.</div>
    </div>` : '';

  el.innerHTML = _inFiltros() + `
    <div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:14px">Todos os insumos cadastrados, com o consumo nas pizzas vendidas em <b>${_perLabel('insumos')}</b>${_vdCanal?` · canal <b>${_vdCanal}</b>`:''}${_inCats.length?` · ${_inCats.length===1?_inCats[0]:_inCats.length+' categorias'}`:''} — processados cascateiam pro insumo cru que consomem.</div>
    <div class="ds-stats" style="margin-bottom:22px">
      ${kpi('Insumos cadastrados', insumos.length, 'no cadastro', 'var(--purple-xlight)', 'var(--purple)')}
      <div style="background:var(--green-light);border-radius:var(--radius-box);padding:16px 18px">
        <div style="font-size:var(--text-xs);font-weight:700;color:var(--success-fg);opacity:.85">Custo total</div>
        <div id="inKpiCusto" style="font-size:var(--text-4xl);font-weight:800;color:var(--success-fg);line-height:1.15;margin-top:4px">R$ ${fmt(custoTotal)}</div>
        <div style="font-size:var(--text-xs);color:var(--success-fg);opacity:.8;margin-top:2px">valor consumido no período${_inCats.length||_inBusca?' · da seleção atual':''}</div>
      </div>
    </div>
    ${banner}
    <div id="inTabelaWrap"></div>`;

  _inRenderTabela();
}

function _inRenderTabela() {
  const wrap = document.getElementById('inTabelaWrap');
  if (!wrap || !_inDados) return;
  const q = _cwNorm(_inBusca);
  const lista = _inDados.insumos.filter(x => (!q || _cwNorm(x.nome).includes(q)) && (!_inCats.length || _inCats.includes(x.cat)));
  const custoSelecao = lista.reduce((s, x) => s + x.custo, 0);
  const custoKpi = document.getElementById('inKpiCusto');
  if (custoKpi) custoKpi.textContent = 'R$ ' + fmt(custoSelecao);
  if (!lista.length) { wrap.innerHTML = `<div class="ft-empty-list">${_inDados.insumos.length ? 'Nenhum insumo com esses filtros' : 'Nenhum insumo cadastrado ainda'}</div>`; return; }
  const nf = n => (Math.round(n * 100) / 100).toLocaleString('pt-BR');
  wrap.innerHTML = `<div class="card d-card ds-card" style="padding:0;overflow:hidden">
    <div style="display:grid;grid-template-columns:1.4fr .9fr 1fr 100px 110px 80px;gap:12px;padding:10px 16px;background:var(--surface2);font-size:var(--text-2xs);font-weight:700;color:var(--muted);">
      <div>Insumo</div><div>Categoria</div><div style="text-align:right">Kg/Qtd</div><div style="text-align:right">Custo Unit.</div><div style="text-align:right">Custo Total</div><div style="text-align:right">% do total</div>
    </div>
    ${lista.map(x => `<div style="display:grid;grid-template-columns:1.4fr .9fr 1fr 100px 110px 80px;gap:12px;padding:9px 16px;border-bottom:1px solid var(--border);align-items:center;font-size:var(--text-sm)">
      <div style="font-weight:600">${x.nome}</div>
      <div style="color:var(--muted)">${x.cat || '—'}</div>
      <div style="text-align:right;font-weight:700">${nf(x.total)} <span style="font-size:var(--text-2xs);color:var(--muted)">${x.unidade}</span></div>
      <div style="text-align:right;color:var(--muted)">R$ ${fmt(x.custoUn)}</div>
      <div style="text-align:right;font-weight:700">R$ ${fmt(x.custo)}</div>
      <div style="text-align:right;font-weight:700;color:var(--purple)">${fmt(custoSelecao > 0 ? x.custo / custoSelecao * 100 : 0)}%</div>
    </div>`).join('')}
  </div>`;
}

// ══════════════════════════════════════════════════════════════
// Filho PRODUTOS / CURVA ABC — campeões de venda e comportamento
// ══════════════════════════════════════════════════════════════

function _prReload() {
  const r = _perRange('produtos');
  delete _vCache[r.inicioISO + '|' + r.fimISO];
  renderVendasProdutos();
}

function _prFiltros() {
  const canais = ['ifood', '99food', 'site', 'outro'];
  return `<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:18px">
    ${_perRenderBar('produtos', 'renderVendasProdutos')}
    <select class="inp d-select" style="max-width:170px;font-size:var(--text-sm);padding:6px 10px" onchange="_vdCanal=this.value;renderVendasProdutos()">
      <option value="">Todos os canais</option>
      ${canais.map(c => `<option value="${c}"${c===_vdCanal?' selected':''}>${c}</option>`).join('')}
    </select>
    <div style="margin-left:auto"></div>
    <button class="btn d-btn btn-outline btn-xs d-btn-xs" id="prBaixar" ${_prLinhas ? '' : 'disabled'} onclick="vendasBaixarCurvaABC()">${lc('download',12,'currentColor')} Baixar planilha</button>
    <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_prReload()">${lc('refresh-cw',12,'currentColor')} Atualizar</button>
  </div>`;
}

// Linhas do período carregado (todos os canais) — base da planilha
let _prLinhas = null;

async function renderVendasProdutos() {
  const el = document.getElementById('vendasTabContent');
  if (!el) return;
  _prLinhas = null;   // planilha só libera quando o período novo terminar de carregar
  el.innerHTML = _prFiltros() + `<div style="padding:40px;text-align:center;color:var(--muted)">${lc('refresh-cw',18,'currentColor')} Interpretando os pedidos...</div>`;

  const range = _perRange('produtos');
  let linhas;
  try { linhas = await vendasCarregarPeriodo(range.inicioISO, range.fimISO); }
  catch (e) { _prLinhas = null; el.innerHTML = _prFiltros() + `<div style="padding:40px;text-align:center;color:var(--red)">Erro: ${e.message}</div>`; return; }
  _prLinhas = linhas;
  if (_vdCanal) linhas = linhas.filter(l => l.canal === _vdCanal);

  const abc = vendasABCsabores(linhas);

  // Contagem por classe
  const nCl = { A: 0, B: 0, C: 0 };
  abc.itens.forEach(x => nCl[x.classe]++);
  const corCl = c => c === 'A' ? 'var(--green)' : c === 'B' ? 'var(--orange-dark)' : 'var(--red)';
  const bgCl  = c => c === 'A' ? 'var(--green-light)' : c === 'B' ? 'var(--orange-light)' : 'var(--red-light)';

  const kpi = (lbl, v, sub, bg, fg) => `<div class="ds-kpi">
    <div class="ds-kpi-l">${lbl}</div>
    <div class="ds-kpi-v" style="color:${fg}">${v}</div>
    ${sub?`<div class="ds-kpi-sub" style="color:var(--muted);font-weight:500">${sub}</div>`:''}</div>`;

  el.innerHTML = _prFiltros() + `
    <div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:16px">Curva ABC de sabores em <b>${_perLabel('produtos')}</b>${_vdCanal?` · canal <b>${_vdCanal}</b>`:''} · <span style="font-style:italic">receita de combos rateada por porção</span></div>
    <div class="ds-stats" style="margin-bottom:20px">
      ${kpi('Sabores', abc.itens.length, 'no período', 'var(--purple-xlight)', 'var(--purple)')}
      ${kpi('Classe A', nCl.A, '80% do volume', bgCl('A'), corCl('A'))}
      ${kpi('Classe B', nCl.B, 'próximos 15%', bgCl('B'), corCl('B'))}
      ${kpi('Classe C', nCl.C, 'cauda — 5%', bgCl('C'), corCl('C'))}
    </div>

    <div class="card d-card ds-card" style="padding:0;overflow:hidden;margin-bottom:24px">
      <div style="display:grid;grid-template-columns:40px 1.6fr 1fr 1fr 90px 100px 70px;gap:12px;padding:10px 16px;background:var(--surface2);font-size:var(--text-2xs);font-weight:700;color:var(--muted);">
        <div>ABC</div><div>Sabor por Porção</div><div style="text-align:right">Pizza Grande</div><div style="text-align:right">Pizza Pequena</div><div style="text-align:right">Quantidade</div><div style="text-align:right">Receita</div><div style="text-align:right">%</div>
      </div>
      ${abc.itens.map(x => `<div style="display:grid;grid-template-columns:40px 1.6fr 1fr 1fr 90px 100px 70px;gap:12px;padding:9px 16px;border-bottom:1px solid var(--border);align-items:center;font-size:var(--text-sm)">
        <div><span style="display:inline-block;width:22px;text-align:center;font-weight:800;font-size:var(--text-xs);color:${corCl(x.classe)};background:${bgCl(x.classe)};border-radius:var(--radius-sm);padding:2px 0">${x.classe}</span></div>
        <div style="font-weight:600">${x.nome}</div>
        <div style="text-align:right;color:var(--muted)">${x.grande}</div>
        <div style="text-align:right;color:var(--muted)">${x.pequena}</div>
        <div style="text-align:right;font-weight:700">${fmt(x.qtd)}</div>
        <div style="text-align:right;color:var(--muted)">R$ ${fmt(x.receita)}</div>
        <div style="text-align:right;color:var(--muted)">${fmt(x.pct)}%</div>
      </div>`).join('') || '<div class="ft-empty-list" style="padding:14px">Sem dados no período</div>'}
    </div>`;
}

// ══════════════════════════════════════════════════════════════
// Filho PRECIFICAÇÃO — simulador de preço ideal
// Monta um produto (base + sabores), calcula o custo pela ficha, e
// sugere o preço pra bater a meta de CMV. Mostra a margem líquida por
// canal (comissão descontada) e simula "e se" com preço manual.
// ══════════════════════════════════════════════════════════════

// Custo sempre vem do cadastro (ficha técnica); o preço de cada canal é
// derivado da meta de CMV que o Yuri aponta — não é mais simulação avulsa,
// os produtos ficam salvos (kv_store) pra acompanhar/ajustar mês a mês.
// Confirmado com o Yuri (2026-07-20): "o cadastro de produto vai dar o
// custo, a gente vai entender a precificação correta apontando o CMV que
// queremos" — e o preço de cada plataforma é o preço do site "inflado"
// pelo Total% dela, pra a comissão ser paga pelo cliente da plataforma e
// não corroer a margem (preço plataforma = preço site ÷ (1 − total%)).

function _pcConfig() {
  return db._get('vtp_precificacao_config', {
    metaCmvSite: 30,
    plataformas: [
      { id: 'ifood',  nome: 'iFood',  total: 32.3 },
      { id: '99food', nome: '99Food', total: 27 },
    ],
  });
}
function _pcSalvarConfig(cfg) { db._set('vtp_precificacao_config', cfg); }
// Config antiga guardava 5 campos (entrega própria, retirado, pagto. online,
// promoções, antecipação) e o total era a soma deles — agora é 1 campo
// direto. Mantém compatibilidade com o que já tinha sido salvo: se não tem
// "total", soma os campos antigos (sem migrar o storage, só na leitura).
function _pcTotalPlataforma(p) {
  if (p.total != null) return p.total;
  return (p.entregaPropria || 0) + (p.retirado || 0) + (p.pagtoOnline || 0) + (p.promocoes || 0) + (p.antecipacao || 0);
}

// Preço do site não é mais calculado a partir da Meta de CMV (que virou só
// indicador de referência) — é sempre um valor manual por produto. Migração
// (2026-07-23): produto salvo sem precoManual.site ainda não tinha um valor
// próprio — congela o que a fórmula antiga geraria (custo/meta) como ponto
// de partida, uma única vez, pra não sumir o preço de produtos já cadastrados.
function _pcProdutosSalvos() {
  const arr = db._get('vtp_precificacao_produtos', []);
  const cfg = _pcConfig();
  let mudou = false;
  for (const p of arr) {
    p.precoManual = p.precoManual || {};
    if (p.precoManual.site == null) {
      const custo = _pcCustoProduto(p);
      p.precoManual.site = cfg.metaCmvSite > 0 ? +(custo / (cfg.metaCmvSite / 100)).toFixed(2) : 0;
      mudou = true;
    }
  }
  if (mudou) _pcSalvarProdutos(arr);
  return arr;
}
function _pcSalvarProdutos(arr) { db._set('vtp_precificacao_produtos', arr); }
function _pcProdutoVigente(p) {
  if (p.tipo === 'produto') return produtos.some(x => x.id === p.produtoId) || items.some(x => x.id === p.produtoId);
  return opcaoVigente(p.sabor1Id) && (!p.sabor2Id || opcaoVigente(p.sabor2Id));
}

// A Opção já é cadastrada com o prefixo "1/2 " embutido no nome (reflete o
// texto bruto do CW, ex.: "1/2 Calabresa") — remove pra exibir uma pizza
// inteira sem "meia" nenhuma; o meio a meio usa o nome como já vem, sem
// duplicar o prefixo.
function _pcSaborNomeBase(o) { return o ? o.nome.replace(/^1\/2\s+/i, '') : '(sabor removido)'; }

// Nome customizado (opcional) tem prioridade sobre o gerado automaticamente
// — dá pra descrever o produto do seu jeito (ex.: "Pizza da Casa") em vez
// de ficar preso ao nome montado a partir dos componentes.
function _pcNomeProduto(p) {
  if (p.nome) return p.nome;
  if (p.tipo === 'produto') {
    const item = produtos.find(x => x.id === p.produtoId) || items.find(x => x.id === p.produtoId);
    return item ? (item.name || item.nome) : '(produto removido)';
  }
  const tam = p.tamanho === 'grande' ? 'Grande' : 'Pequena';
  const o1 = opcoes.find(o => o.id === p.sabor1Id);
  const o2 = p.sabor2Id ? opcoes.find(o => o.id === p.sabor2Id) : null;
  if (o2) return `Pizza ${tam} — 1/2 ${_pcSaborNomeBase(o1)} + 1/2 ${_pcSaborNomeBase(o2)}`;
  return `Pizza ${tam} — ${_pcSaborNomeBase(o1)}`;
}

// Meio a meio = 1 unidade de cada sabor (grande soma 2 no total); sabor
// único (sem sabor 2) vale _vUnidadesInteira(tamanho) — 2 se grande, 1 se
// pequena — mesma regra central usada na interpretação de vendas.
function _pcCustoProduto(p) {
  if (p.tipo === 'produto') {
    const item = produtos.find(x => x.id === p.produtoId) || items.find(x => x.id === p.produtoId);
    return item?.fichaTecnica ? _calcCustoFicha(item.fichaTecnica) : (item?.cost || 0);
  }
  const base = vendasCustoBase(p.tamanho);
  const o1 = opcoes.find(o => o.id === p.sabor1Id);
  const o2 = p.sabor2Id ? opcoes.find(o => o.id === p.sabor2Id) : null;
  const c1 = o1 ? _calcCustoFicha(o1.fichaTecnica) : 0;
  if (o2) return base + c1 + _calcCustoFicha(o2.fichaTecnica);
  return base + c1 * _vUnidadesInteira(p.tamanho);
}

// Preço do site: sempre manual (nunca calculado — a Meta de CMV vira só
// referência pra colorir o CMV% exibido, não gera mais o preço sozinha).
// Preço de cada plataforma: continua calculado automaticamente inflando o
// preço do site pelo Total% dela, mas pode ser ajustado manualmente — nesse
// caso "diferenca" mostra o quanto o preço praticado se afasta do que a
// fórmula sugeriria (negativo = cobrando menos que o necessário pra igualar
// a margem do site).
function _pcPrecos(p, cfg) {
  const custo = _pcCustoProduto(p);
  const precoSite = p.precoManual?.site ?? 0;
  const out = { custo, site: { preco: precoSite, cmv: precoSite > 0 ? custo / precoSite * 100 : 0 } };
  for (const plat of cfg.plataformas) {
    const total = _pcTotalPlataforma(plat);
    const calc = total < 100 ? precoSite / (1 - total / 100) : 0;
    const manual = p.precoManual?.[plat.id];
    const preco = manual != null ? manual : calc;
    out[plat.id] = { preco, manual: manual != null, diferenca: preco - calc, total };
  }
  return out;
}

function _pcSetPrecoManual(id, canalId, valor) {
  const arr = _pcProdutosSalvos();
  const p = arr.find(x => x.id === id); if (!p) return;
  p.precoManual = p.precoManual || {};
  const v = parseFloat((valor + '').replace(',', '.'));
  if (!valor || isNaN(v)) delete p.precoManual[canalId]; else p.precoManual[canalId] = v;
  _pcSalvarProdutos(arr);
  renderVendasPrecos();
}

function _pcRemoverProduto(id) {
  if (!confirm('Remover este produto da tabela de precificação?')) return;
  _pcSalvarProdutos(_pcProdutosSalvos().filter(x => x.id !== id));
  renderVendasPrecos();
}

// ── Config de plataformas (cabeçalho) ──────────────────────────

function _pcSetMetaCmvSite(v) {
  const cfg = _pcConfig();
  cfg.metaCmvSite = parseFloat((v + '').replace(',', '.')) || 30;
  _pcSalvarConfig(cfg);
  renderVendasPrecos();
}
function _pcSetTotalPlataforma(id, v) {
  const cfg = _pcConfig();
  const p = cfg.plataformas.find(x => x.id === id); if (!p) return;
  p.total = parseFloat((v + '').replace(',', '.')) || 0;
  delete p.entregaPropria; delete p.retirado; delete p.pagtoOnline; delete p.promocoes; delete p.antecipacao;
  _pcSalvarConfig(cfg);
  renderVendasPrecos();
}
function _pcRemoverPlataforma(id) {
  if (!confirm('Remover esta plataforma? Os produtos deixam de mostrar o preço dela.')) return;
  const cfg = _pcConfig();
  cfg.plataformas = cfg.plataformas.filter(x => x.id !== id);
  _pcSalvarConfig(cfg);
  renderVendasPrecos();
  const m = document.getElementById('pcModalCfg'); if (m) m.innerHTML = _pcCfgHtml();
}
function _pcAbrirNovaPlataforma() {
  const ov = document.createElement('div'); ov.className = 'overlay open';
  ov.innerHTML = `<div class="modal" style="width:320px;padding:22px" onclick="event.stopPropagation()">
    <div style="font-size:var(--text-md);font-weight:700;margin-bottom:16px">Nova plataforma</div>
    <div class="field"><label class="slbl">Nome *</label><input id="npNome" class="inp d-input" placeholder="Ex.: Rappi"></div>
    <div style="display:flex;gap:8px;margin-top:16px">
      <button class="btn d-btn btn-ghost d-btn-ghost" style="flex:1" onclick="this.closest('.overlay').remove()">Cancelar</button>
      <button class="btn d-btn btn-primary d-btn-primary" style="flex:1" onclick="_pcSalvarNovaPlataforma(this)">Adicionar</button>
    </div>
  </div>`;
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
function _pcSalvarNovaPlataforma(btn) {
  const nome = document.getElementById('npNome')?.value.trim();
  if (!nome) { toast('Nome não pode ser vazio', 'err'); return; }
  const cfg = _pcConfig();
  cfg.plataformas.push({ id: 'plat_' + Date.now(), nome, total: 0 });
  _pcSalvarConfig(cfg);
  btn.closest('.overlay').remove();
  renderVendasPrecos();
  const m = document.getElementById('pcModalCfg'); if (m) m.innerHTML = _pcCfgHtml();
}

// ── Modal: adicionar produto à tabela ───────────────────────────

let _pcNovoTipo      = 'pizza'; // 'pizza' | 'produto'
let _pcNovoTamanho   = 'grande';
let _pcNovoSabor1    = null;
let _pcNovoSabor2    = null;
let _pcNovoProdutoId = null;
let _pcNovoNome      = '';   // nome customizado (opcional) — sobrepõe o gerado
let _pcEditandoId    = null; // id do produto em edição (null = criando novo)

function _pcSaborOptions(sel) {
  return `<option value="">Escolha o sabor...</option>` +
    opcoes.slice().sort((a, b) => a.nome.localeCompare(b.nome)).map(o => `<option value="${o.id}"${o.id === sel ? ' selected' : ''}>${o.nome}${o.fichaTecnica?.ingredientes?.length ? '' : ' (sem ficha)'}</option>`).join('');
}
function _pcProdutoOptions(sel) {
  return `<option value="">Escolha o produto...</option>` +
    produtos.slice().sort((a, b) => (a.name || a.nome).localeCompare(b.name || b.nome)).map(x => `<option value="${x.id}"${x.id === sel ? ' selected' : ''}>${x.name || x.nome}</option>`).join('');
}

// id != null → edita o produto existente (pré-carrega os campos); sem id →
// modal em branco pra criar um novo.
function _pcAbrirModalProduto(id) {
  const existente = id != null ? _pcProdutosSalvos().find(x => x.id === id) : null;
  _pcEditandoId    = existente ? existente.id : null;
  _pcNovoTipo      = existente ? existente.tipo : 'pizza';
  _pcNovoTamanho   = existente?.tamanho || 'grande';
  _pcNovoSabor1    = existente?.sabor1Id || null;
  _pcNovoSabor2    = existente?.sabor2Id || null;
  _pcNovoProdutoId = existente?.produtoId || null;
  _pcNovoNome      = existente?.nome || '';
  const ov = document.createElement('div'); ov.id = 'pcModalProduto'; ov.className = 'overlay open';
  ov.innerHTML = _pcModalProdutoHtml();
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
function _pcAtualizarModalProduto() {
  const ov = document.getElementById('pcModalProduto'); if (!ov) return;
  ov.innerHTML = _pcModalProdutoHtml();
}
function _pcModalSetTipo(t) { _pcNovoTipo = t; _pcAtualizarModalProduto(); }
function _pcModalSetTamanho(t) { _pcNovoTamanho = t; if (t === 'pequena') _pcNovoSabor2 = null; _pcAtualizarModalProduto(); }
function _pcModalSetSabor1(v) { _pcNovoSabor1 = parseInt(v) || null; _pcAtualizarModalProduto(); }
function _pcModalSetSabor2(v) { _pcNovoSabor2 = parseInt(v) || null; _pcAtualizarModalProduto(); }
function _pcModalSetProduto(v) { _pcNovoProdutoId = parseInt(v) || null; _pcAtualizarModalProduto(); }
function _pcModalSetNome(v) { _pcNovoNome = v; }

function _pcModalProdutoHtml() {
  const seg = (opts, val, fn) => `<div style="display:inline-flex;border:1px solid var(--border);border-radius:var(--radius-field);overflow:hidden">
    ${opts.map(([id, lbl]) => `<button onclick="${fn}('${id}')" style="padding:7px 16px;font-size:var(--text-sm);font-weight:600;border:none;cursor:pointer;background:${id === val ? 'var(--purple)' : 'transparent'};color:${id === val ? '#fff' : 'var(--muted)'}">${lbl}</button>`).join('')}
  </div>`;

  let autoNome = '';
  let preview = '';
  if (_pcNovoTipo === 'pizza' && _pcNovoSabor1) {
    const p = { tipo: 'pizza', tamanho: _pcNovoTamanho, sabor1Id: _pcNovoSabor1, sabor2Id: _pcNovoSabor2 };
    autoNome = _pcNomeProduto(p);
    const chips = [`Base Pizza ${_pcNovoTamanho === 'grande' ? 'Grande' : 'Pequena'}`];
    const o1 = opcoes.find(o => o.id === _pcNovoSabor1);
    if (o1) chips.push(_pcNovoSabor2 ? '1/2 ' + _pcSaborNomeBase(o1) : _pcSaborNomeBase(o1));
    if (_pcNovoSabor2) { const o2 = opcoes.find(o => o.id === _pcNovoSabor2); if (o2) chips.push('1/2 ' + _pcSaborNomeBase(o2)); }
    preview = `<div style="background:var(--surface2);border-radius:var(--radius-field);padding:10px 12px;margin-bottom:16px">
      ${chips.map(c => `<span class="badge d-badge d-badge-soft d-badge-sm" style="background:var(--purple-xlight,#EFE7FE);color:var(--purple);margin:2px 4px 2px 0">${c}</span>`).join('')}
      <div style="display:flex;justify-content:space-between;margin-top:10px;font-size:var(--text-md)"><span style="color:var(--muted)">Nome final</span><b>${_pcNovoNome || autoNome}</b></div>
      <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:var(--text-md)"><span style="color:var(--muted)">Custo pela ficha</span><b>R$ ${fmt(_pcCustoProduto(p))}</b></div>
    </div>`;
  } else if (_pcNovoTipo === 'produto' && _pcNovoProdutoId) {
    const p = { tipo: 'produto', produtoId: _pcNovoProdutoId };
    autoNome = _pcNomeProduto(p);
    preview = `<div style="background:var(--surface2);border-radius:var(--radius-field);padding:10px 12px;margin-bottom:16px">
      <div style="display:flex;justify-content:space-between;font-size:var(--text-md)"><span style="color:var(--muted)">Nome final</span><b>${_pcNovoNome || autoNome}</b></div>
      <div style="display:flex;justify-content:space-between;margin-top:4px;font-size:var(--text-md)"><span style="color:var(--muted)">Custo pela ficha</span><b>R$ ${fmt(_pcCustoProduto(p))}</b></div>
    </div>`;
  }

  const podeSalvar = (_pcNovoTipo === 'pizza' && _pcNovoSabor1) || (_pcNovoTipo === 'produto' && _pcNovoProdutoId);

  return `<div class="modal" style="width:460px;max-width:92vw;padding:22px" onclick="event.stopPropagation()">
    <div style="font-size:var(--text-md);font-weight:700;margin-bottom:16px">${_pcEditandoId != null ? 'Editar produto' : 'Adicionar produto'}</div>

    <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Tipo</div>
    <div style="margin-bottom:16px">${seg([['pizza', 'Pizza (montar)'], ['produto', 'Produto do cadastro']], _pcNovoTipo, '_pcModalSetTipo')}</div>

    ${_pcNovoTipo === 'pizza' ? `
      <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Tamanho</div>
      <div style="margin-bottom:16px">${seg([['grande', 'Grande'], ['pequena', 'Pequena']], _pcNovoTamanho, '_pcModalSetTamanho')}</div>

      <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Sabor 1</div>
      <select class="inp d-select" style="width:100%;margin-bottom:10px" onchange="_pcModalSetSabor1(this.value)">${_pcSaborOptions(_pcNovoSabor1)}</select>

      ${_pcNovoTamanho === 'grande' ? `
        <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Sabor 2 <span style="font-weight:400">(meio a meio — opcional, pode repetir o sabor 1)</span></div>
        <select class="inp d-select" style="width:100%;margin-bottom:14px" onchange="_pcModalSetSabor2(this.value)"><option value="">Nenhum — pizza inteira</option>${_pcSaborOptions(_pcNovoSabor2)}</select>
      ` : ''}
    ` : `
      <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Produto</div>
      <select class="inp d-select" style="width:100%;margin-bottom:14px" onchange="_pcModalSetProduto(this.value)">${_pcProdutoOptions(_pcNovoProdutoId)}</select>
    `}

    <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Nome do produto <span style="font-weight:400">(opcional — em branco usa o nome gerado automaticamente)</span></div>
    <input class="inp d-input" style="width:100%;margin-bottom:16px" placeholder="${autoNome || 'Ex.: Pizza da Casa'}" value="${_pcNovoNome.replace(/"/g, '&quot;')}" onchange="_pcModalSetNome(this.value)">

    ${preview}

    <div style="display:flex;justify-content:flex-end;gap:8px">
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="this.closest('.overlay').remove()">Cancelar</button>
      <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_pcSalvarNovoProduto(this)"${podeSalvar ? '' : ' disabled'}>${_pcEditandoId != null ? 'Salvar alterações' : 'Salvar produto'}</button>
    </div>
  </div>`;
}

function _pcSalvarNovoProduto(btn) {
  const nome = _pcNovoNome.trim() || null;
  const arr = _pcProdutosSalvos();

  if (_pcEditandoId != null) {
    const p = arr.find(x => x.id === _pcEditandoId); if (!p) return;
    p.tipo = _pcNovoTipo; p.nome = nome;
    if (_pcNovoTipo === 'pizza') { p.tamanho = _pcNovoTamanho; p.sabor1Id = _pcNovoSabor1; p.sabor2Id = _pcNovoSabor2; delete p.produtoId; }
    else { p.produtoId = _pcNovoProdutoId; delete p.tamanho; delete p.sabor1Id; delete p.sabor2Id; }
  } else {
    const p = _pcNovoTipo === 'pizza'
      ? { id: Date.now(), tipo: 'pizza', tamanho: _pcNovoTamanho, sabor1Id: _pcNovoSabor1, sabor2Id: _pcNovoSabor2, nome, precoManual: {} }
      : { id: Date.now(), tipo: 'produto', produtoId: _pcNovoProdutoId, nome, precoManual: {} };
    arr.push(p);
  }

  _pcSalvarProdutos(arr);
  btn.closest('.overlay').remove();
  renderVendasPrecos();
  toast(_pcEditandoId != null ? 'Produto atualizado' : 'Produto adicionado', 'ok');
}

// ── Render ───────────────────────────────────────────────────────

// ── Busca e filtros da tabela (sabor · tamanho · salgada/doce) ──
// Filtra as linhas já renderizadas (display), sem re-render — assim o campo
// de busca não perde o foco a cada tecla. Estado fica em memória da sessão.
let _pcBusca = '', _pcFiltroTam = 'todos', _pcFiltroCat = 'todos', _pcFiltroMeta = 'todos', _pcFiltroSim = 'todos';
const _pcNorm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function _pcCategoriaProduto(p) {
  if (p.tipo === 'produto') return 'outros';
  return opcoes.find(o => o.id === p.sabor1Id)?.categoria || 'outros';
}

function _pcAplicarFiltros() {
  const q = _pcNorm(_pcBusca).trim();
  const linhas = document.querySelectorAll('#pcTabela tbody tr[data-pc]');
  let vis = 0;
  linhas.forEach(tr => {
    const ok = (!q || tr.dataset.busca.includes(q))
      && (_pcFiltroTam === 'todos' || tr.dataset.tam === _pcFiltroTam)
      && (_pcFiltroCat === 'todos' || tr.dataset.cat === _pcFiltroCat)
      && (_pcFiltroMeta === 'todos' || tr.dataset.meta === _pcFiltroMeta)
      && (_pcFiltroSim === 'todos' || tr.dataset.sim === _pcFiltroSim);
    tr.style.display = ok ? '' : 'none';
    if (ok) vis++;
  });
  const vazio = document.getElementById('pcVazioFiltro');
  if (vazio) vazio.style.display = linhas.length && !vis ? '' : 'none';
  const cont = document.getElementById('pcContFiltro');
  if (cont) cont.textContent = vis === linhas.length ? `— ${linhas.length} cadastrado${linhas.length === 1 ? '' : 's'}` : `— mostrando ${vis} de ${linhas.length}`;
}

function _pcSetBusca(v) { _pcBusca = v; _pcAplicarFiltros(); }
function _pcSetFiltro(tipo, v) {
  if (tipo === 'tam') _pcFiltroTam = v; else if (tipo === 'meta') _pcFiltroMeta = v; else if (tipo === 'sim') _pcFiltroSim = v; else _pcFiltroCat = v;
  document.querySelectorAll(`[data-pc-filtro="${tipo}"]`).forEach(b => {
    const ativo = b.dataset.valor === v;
    b.classList.toggle('btn-primary', ativo);
    b.classList.toggle('btn-ghost', !ativo);
  });
  _pcAplicarFiltros();
}

function _pcFiltrosHtml() {
  const grupo = (tipo, atual, opts) => `<div style="display:flex;gap:4px;background:var(--surface2);border-radius:var(--radius-field);padding:3px">${opts.map(([v, l]) => {
    const ativo = atual === v;
    return `<button type="button" class="btn d-btn btn-xs d-btn-xs ${ativo ? 'btn-primary d-btn-primary' : 'btn-ghost d-btn-ghost'}" data-pc-filtro="${tipo}" data-valor="${v}" onclick="_pcSetFiltro('${tipo}','${v}')">${l}</button>`;
  }).join('')}</div>`;
  return `<div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
    <div style="position:relative;flex:1;min-width:200px;max-width:340px">
      <span style="position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--muted);display:flex;pointer-events:none">${lc('search', 14, 'currentColor')}</span>
      <input type="search" class="inp d-input" placeholder="Buscar sabor…" value="${_pcBusca.replace(/"/g, '&quot;')}" oninput="_pcSetBusca(this.value)" style="width:100%;padding:7px 10px 7px 32px;font-size:var(--text-sm)">
    </div>
    ${grupo('tam', _pcFiltroTam, [['todos', 'Todos'], ['grande', 'Grande'], ['pequena', 'Pequena']])}
    ${grupo('cat', _pcFiltroCat, [['todos', 'Todas'], ['salgada', 'Salgada'], ['doce', 'Doce']])}
    ${grupo('meta', _pcFiltroMeta, [['todos', 'Todos'], ['acima', 'Acima da meta']])}
    ${grupo('sim', _pcFiltroSim, [['todos', 'Todos'], ['sim', 'Só simulados']])}
  </div>`;
}

// ── Subabas da Precificação: Pizzas · Combos e promoções ─────────
// As duas usam o mesmo motor de custo (fichas do cadastro).
// Combos e promoções fica em js/precificacao-ofertas.js.
let _pcSub = 'pizzas';
const _PC_SUBS = [['pizzas', 'pizza', 'Pizzas'], ['ofertas', 'package', 'Combos e promoções']];
function _pcSetSub(id) { _pcSub = id; renderVendasPrecos(); }
function _pcTetoPromo(cfg) { return (cfg || _pcConfig()).tetoPromo ?? 35; }
function _pcEsc(s) { return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
// Pill de CMV: verde até a meta, amarelo até o teto (quando há), vermelho acima.
function _pcPillCmv(cmv, meta, teto) {
  if (!(cmv > 0)) return `<span style="color:var(--muted)">—</span>`;
  const cls = cmv <= meta ? 'b-green d-badge-success' : (teto && cmv <= teto) ? 'b-orange d-badge-warning' : 'b-red d-badge-error';
  return `<span class="badge d-badge d-badge-soft d-badge-sm ${cls}" style="font-variant-numeric:tabular-nums">${fmt(cmv)}%</span>`;
}
function _pcKpi(label, valor, cor) {
  return `<div class="ds-kpi">
    <div class="ds-kpi-l">${label}</div>
    <div class="ds-kpi-v" style="${cor ? 'color:' + cor : ''}">${valor}</div>
  </div>`;
}

function renderVendasPrecos() {
  const el = document.getElementById('vendasTabContent');
  if (!el) return;
  const cfg = _pcConfig();
  const plats = cfg.plataformas.map(p => `${_pcEsc(p.nome)} <b>${fmt(_pcTotalPlataforma(p))}%</b>`).join(' · ');
  el.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:16px">
      <div role="tablist" class="d-tabs d-tabs-box d-tabs-sm ds-per-tabs">
        ${_PC_SUBS.map(([id, ic, lbl]) => `<button type="button" role="tab" class="d-tab${_pcSub === id ? ' d-tab-active' : ''}" style="gap:6px" onclick="_pcSetSub('${id}')">${lc(ic, 14, 'currentColor')} ${lbl}</button>`).join('')}
      </div>
      <div style="display:flex;align-items:center;gap:10px;font-size:var(--text-xs);color:var(--muted);flex-wrap:wrap">
        <span>Meta CMV <b>${fmt(cfg.metaCmvSite)}%</b> · Teto promo <b>${fmt(_pcTetoPromo(cfg))}%</b>${plats ? ' · ' + plats : ''}</span>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcAbrirConfigCanais()">${lc('settings', 13, 'currentColor')} Canais e metas</button>
      </div>
    </div>
    <div id="pcSubBody"></div>`;
  const body = document.getElementById('pcSubBody');
  if (_pcSub === 'ofertas' && typeof pcRenderOfertas === 'function') pcRenderOfertas(body);
  else _pcRenderPizzas(body);
  _pcRefreshCfgModal();
}

// ── Modal: canais e metas (meta do site, teto de promo, taxas) ──
function _pcAbrirConfigCanais() {
  const ov = document.createElement('div'); ov.id = 'pcModalCfg'; ov.className = 'overlay open';
  ov.innerHTML = _pcCfgHtml();
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
function _pcRefreshCfgModal() {
  const ov = document.getElementById('pcModalCfg');
  if (ov && !ov.contains(document.activeElement)) ov.innerHTML = _pcCfgHtml();
}
function _pcSetTetoPromo(v) {
  const cfg = _pcConfig();
  cfg.tetoPromo = parseFloat((v + '').replace(',', '.')) || 35;
  _pcSalvarConfig(cfg);
  renderVendasPrecos();
}
function _pcCfgHtml() {
  const cfg = _pcConfig();
  const linha = (lbl, sub, input, acao = '') => `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border)">
    <div><div style="font-weight:600;font-size:var(--text-sm)">${lbl}</div>${sub ? `<div style="font-size:var(--text-2xs);color:var(--muted)">${sub}</div>` : ''}</div>
    <div style="display:flex;align-items:center;gap:6px">${input}%${acao}</div></div>`;
  const inp = (val, on) => `<input type="number" class="inp d-input" value="${val}" step="0.01" onchange="${on}" style="width:84px;text-align:right;font-weight:700;padding:6px 8px">`;
  return `<div class="modal" style="width:440px;max-width:92vw;padding:22px" onclick="event.stopPropagation()">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
      <div style="font-size:var(--text-md);font-weight:700">Canais e metas</div>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="this.closest('.overlay').remove()">${lc('x', 14, 'currentColor')}</button>
    </div>
    <div style="font-size:var(--text-xs);color:var(--muted);margin-bottom:6px">Valem para as três subabas.</div>
    ${linha('Meta de CMV do site', 'Colore o CMV de pizzas e combos', inp(cfg.metaCmvSite, '_pcSetMetaCmvSite(this.value)'))}
    ${linha('Teto de CMV em promoção', 'Acima disso a promoção estoura', inp(_pcTetoPromo(cfg), '_pcSetTetoPromo(this.value)'))}
    <div style="font-size:var(--text-xs);font-weight:700;color:var(--muted);margin:16px 0 0">Plataformas · percentual total</div>
    ${cfg.plataformas.map(p => linha(_pcEsc(p.nome), 'Preço = site ÷ (1 − total%)', inp(_pcTotalPlataforma(p), `_pcSetTotalPlataforma('${p.id}',this.value)`),
      `<button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcRemoverPlataforma('${p.id}')" title="Remover plataforma">${lc('trash-2', 12, 'currentColor')}</button>`)).join('')}
    <button class="btn d-btn btn-outline btn-sm d-btn-sm" style="margin-top:12px" onclick="_pcAbrirNovaPlataforma()">${lc('plus', 13, 'currentColor')} Nova plataforma</button>
  </div>`;
}

// ── Subaba Pizzas ─────────────────────────────────────────────────
function _pcRenderPizzas(el) {
  const cfg = _pcConfig();
  // Só o que segue em Configurações: pizza com sabor excluído some da lista
  // (o registro fica guardado; volta se o sabor for recadastrado com o mesmo id).
  const produtosSalvos = _pcProdutosSalvos().filter(_pcProdutoVigente);
  const meta = cfg.metaCmvSite;

  const calc = produtosSalvos.map(p => ({ p, precos: _pcPrecos(p, cfg) }));
  const comPreco = calc.filter(x => x.precos.site.preco > 0);
  const acima = comPreco.filter(x => x.precos.site.cmv > meta).length;
  const cmvMedio = comPreco.length ? comPreco.reduce((s, x) => s + x.precos.site.cmv, 0) / comPreco.length : 0;
  const abaixoPlat = calc.filter(x => cfg.plataformas.some(pl => x.precos[pl.id].manual && x.precos[pl.id].diferenca < -0.005)).length;

  const linhaProduto = ({ p, precos }) => {
    const celulaSite = (dado) => `<td style="text-align:right;padding:8px 12px;border-bottom:1px solid var(--border)">
      <div style="display:flex;align-items:center;justify-content:flex-end;gap:6px">
        <span style="font-size:var(--text-2xs);color:var(--muted)">R$</span>
        <input type="number" class="inp d-input" value="${dado.preco.toFixed(2)}" step="0.5"
          onchange="_pcSetPrecoManual(${p.id},'site',this.value)"
          style="width:78px;text-align:right;font-size:var(--text-sm);font-weight:700;padding:4px 6px">
        <span style="min-width:58px;text-align:left">${_pcPillCmv(dado.cmv, meta)}</span>
      </div>
      ${_pcLinhaNoAr(p, 'site', 'site', dado.preco, precos.custo)}
    </td>`;

    // Diferença só aparece quando o preço editado à mão deixa MENOS margem que
    // o site (alerta). Arredondar pra cima (,99) não gera nota — a borda roxa e
    // o botão de voltar ao calculado já indicam que foi editado.
    const celulaPlataforma = (plat, dado) => {
      const canalId = plat.id;
      const dif = dado.manual && Math.abs(dado.diferenca) >= 0.005;
      const nota = dif && dado.diferenca < 0
        ? `<div style="font-size:var(--text-2xs);color:var(--danger-fg);text-align:right;margin-top:2px">−R$ ${fmt(-dado.diferenca)} de margem vs. site</div>` : '';
      return `<td style="text-align:right;padding:8px 12px;border-bottom:1px solid var(--border)">
        <div style="display:flex;align-items:center;justify-content:flex-end;gap:4px">
          <span style="font-size:var(--text-2xs);color:var(--muted)">R$</span>
          <input type="number" class="inp d-input" value="${dado.preco.toFixed(2)}" step="0.5"
            onchange="_pcSetPrecoManual(${p.id},'${canalId}',this.value)" title="${dado.manual ? 'Preço editado à mão' : 'Calculado pelo preço do site'}"
            style="width:78px;text-align:right;font-size:var(--text-sm);font-weight:700;padding:4px 6px${dado.manual ? ';border-color:var(--purple)' : ''}">
          ${dado.manual ? `<button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcSetPrecoManual(${p.id},'${canalId}','')" title="Voltar ao calculado">${lc('refresh-cw', 11, 'currentColor')}</button>` : '<span style="display:inline-block;width:24px"></span>'}
        </div>
        ${nota}
        ${_pcLinhaNoAr(p, canalId, _pcCanalDaPlat(plat), dado.preco, precos.custo)}
      </td>`;
    };

    const nome = _pcNomeProduto(p);
    const acimaMeta = precos.site.preco > 0 && precos.site.cmv > meta;
    return `<tr data-pc="1" data-busca="${_pcNorm(nome).replace(/"/g, '')}" data-tam="${p.tipo === 'produto' ? 'outros' : p.tamanho}" data-cat="${_pcCategoriaProduto(p)}" data-meta="${acimaMeta ? 'acima' : 'ok'}" data-sim="${_pcProdutoSimulado(p, precos, cfg) ? 'sim' : 'nao'}">
      <td style="padding:10px 12px;border-bottom:1px solid var(--border)"><b>${_pcEsc(nome)}</b></td>
      <td style="text-align:right;padding:10px 12px;border-bottom:1px solid var(--border);color:var(--muted);white-space:nowrap">R$ ${fmt(precos.custo)}</td>
      ${celulaSite(precos.site)}
      ${cfg.plataformas.map(plat => celulaPlataforma(plat, precos[plat.id])).join('')}
      <td style="text-align:center;padding:10px 12px;border-bottom:1px solid var(--border);white-space:nowrap">
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcAbrirModalProduto(${p.id})" title="Editar">${lc('edit-2', 13, 'currentColor')}</button>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcRemoverProduto(${p.id})" title="Remover">${lc('trash-2', 13, 'currentColor')}</button>
      </td>
    </tr>`;
  };

  const th = (txt, sub, alin = 'right') => `<th style="text-align:${alin};font-size:var(--text-2xs);font-weight:700;color:var(--muted);padding:10px 12px">${txt}${sub ? `<span style="display:block;font-size:var(--text-2xs);font-weight:600;color:var(--purple);text-transform:none">${sub}</span>` : ''}</th>`;

  el.innerHTML = `
    <div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:14px">Preço inteiro de cada pizza pela ficha técnica, comparado nos canais de venda. Acompanhe mês a mês se algum precisa de ajuste.</div>

    <div class="ds-stats" style="margin-bottom:18px">
      ${_pcKpi('Produtos precificados', produtosSalvos.length)}
      ${_pcKpi(`Acima da meta de ${fmt(meta)}%`, acima, acima ? 'var(--danger-fg)' : 'var(--success-fg)')}
      ${_pcKpi('CMV médio no site', comPreco.length ? fmt(cmvMedio) + '%' : '—', cmvMedio > meta ? 'var(--danger-fg)' : '')}
      ${_pcKpi('Plataforma com margem menor que o site', abaixoPlat, abaixoPlat ? 'var(--danger-fg)' : '')}
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
      <div style="font-size:var(--text-xs);font-weight:700;color:var(--muted);">Produtos <span style="font-weight:400;text-transform:none"><span id="pcContFiltro"></span></span></div>
      <button class="btn d-btn btn-primary d-btn-primary btn-xs d-btn-xs" onclick="_pcAbrirModalProduto()">+ Adicionar produto</button>
    </div>

    ${_pcBarraNoAr(_pcContaSimulados(calc, cfg))}
    ${_pcFiltrosHtml()}

    <div class="card d-card ds-card" style="padding:0;overflow:hidden">
      <div style="overflow-x:auto">
        <table class="d-table" id="pcTabela" style="width:100%;border-collapse:collapse;font-size:var(--text-sm)">
          <thead><tr style="background:var(--surface2)">
            ${th('Produto', '', 'left')}
            ${th('Custo')}
            ${th('Preço site · CMV', `meta ${fmt(meta)}%`)}
            ${cfg.plataformas.map(p => th('Preço ' + _pcEsc(p.nome), `taxa total ${fmt(_pcTotalPlataforma(p))}%`)).join('')}
            <th style="padding:10px 12px"></th>
          </tr></thead>
          <tbody>
            ${calc.length ? calc.map(linhaProduto).join('') : `<tr><td colspan="${4 + cfg.plataformas.length}" style="padding:24px;text-align:center;color:var(--muted)">Nenhum produto cadastrado. Use "+ Adicionar produto" para começar.</td></tr>`}
            <tr id="pcVazioFiltro" style="display:none"><td colspan="${4 + cfg.plataformas.length}" style="padding:24px;text-align:center;color:var(--muted)">Nenhum produto com esse filtro.</td></tr>
          </tbody>
        </table>
      </div>
    </div>`;
  _pcAplicarFiltros();
}


// ── Planilha da Curva ABC ──────────────────────────────────────
// Período e canal que estão na tela. Com "Todos os canais": bloco Geral +
// um bloco por canal na MESMA linha do sabor (dá pra comparar lado a lado);
// a ordem é a do Geral. Com um canal escolhido: só aquele canal.
const _PR_CANAL_LABEL = { ifood: 'iFood', '99food': '99Food', site: 'Site', outro: 'Outros' };
function vendasBaixarCurvaABC() {
  if (!_prLinhas) return toast('Carregue o período antes de baixar', 'err');
  if (typeof XLSX === 'undefined') return toast('Biblioteca de planilha não carregou', 'err');
  const base = _vdCanal ? _prLinhas.filter(l => l.canal === _vdCanal) : _prLinhas;
  const geral = vendasABCsabores(base);
  if (!geral.itens.length) return toast('Sem vendas no período para exportar', 'err');
  const blocos = [{ titulo: _vdCanal ? (_PR_CANAL_LABEL[_vdCanal] || _vdCanal) : 'Geral (todos os canais)', abc: geral }];
  if (!_vdCanal) {
    const canais = [...new Set(_prLinhas.map(l => l.canal || 'outro'))]
      .map(c => ({ c, abc: vendasABCsabores(_prLinhas.filter(l => (l.canal || 'outro') === c)) }))
      .filter(x => x.abc.total > 0).sort((a, b) => b.abc.total - a.abc.total);
    canais.forEach(x => blocos.push({ titulo: _PR_CANAL_LABEL[x.c] || x.c, abc: x.abc }));
  }
  const r2 = n => Math.round((Number(n) || 0) * 100) / 100;
  const COLS = ['ABC', 'Pizza grande', 'Pizza pequena', 'Quantidade', 'Receita (R$)', '% do volume'];
  const porNome = blocos.map(b => new Map(b.abc.itens.map(x => [x.nome, x])));
  const periodo = _perLabel('produtos');
  const rg = _perRange('produtos'), dBr = iso => new Date(iso).toLocaleDateString('pt-BR');
  const datas = rg?.inicioISO ? `${dBr(rg.inicioISO)} a ${dBr(rg.fimISO || new Date().toISOString())}` : '';
  const aoa = [
    [`Curva ABC de sabores · ${periodo}${datas && datas !== periodo ? ` (${datas})` : ''}${_vdCanal ? ' · canal ' + (_PR_CANAL_LABEL[_vdCanal] || _vdCanal) : ''} · receita de combos rateada por porção · gerado em ${new Date().toLocaleString('pt-BR')}`],
    ['', ...blocos.flatMap(b => [b.titulo, ...Array(COLS.length - 1).fill('')])],
    ['Sabor', ...blocos.flatMap(() => COLS)],
  ];
  for (const x of geral.itens) {
    aoa.push([x.nome, ...porNome.flatMap(m => {
      const y = m.get(x.nome);
      return y ? [y.classe, y.grande, y.pequena, y.qtd, r2(y.receita), r2(y.pct)] : ['—', 0, 0, 0, 0, 0];
    })]);
  }
  aoa.push(['TOTAL', ...blocos.flatMap(b => {
    const it = b.abc.itens;
    return ['', it.reduce((s, x) => s + x.grande, 0), it.reduce((s, x) => s + x.pequena, 0), b.abc.total, r2(it.reduce((s, x) => s + x.receita, 0)), 100];
  })]);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: blocos.length * COLS.length } },
    ...blocos.map((_, i) => ({ s: { r: 1, c: 1 + i * COLS.length }, e: { r: 1, c: i * COLS.length + COLS.length } }))];
  ws['!cols'] = [{ wch: 40 }, ...blocos.flatMap(() => [{ wch: 5 }, { wch: 12 }, { wch: 13 }, { wch: 11 }, { wch: 13 }, { wch: 11 }])];
  ws['!freeze'] = { xSplit: 1, ySplit: 3 };
  ws['!views'] = [{ state: 'frozen', xSplit: 1, ySplit: 3 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Curva ABC');
  const slug = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  XLSX.writeFile(wb, `curva-abc-${slug(periodo)}${_vdCanal ? '-' + slug(_vdCanal) : ''}.xlsx`);
  toast('Planilha baixada', 'ok');
}
