/**
 * VTP — Vai Ter Pizza!
 * fin.js — Módulo Financeiro: núcleo (estado, RPC, formatação, período, abas)
 *
 * Plano: replica/cardapioweb-financeiro/architecture.md
 * Banco: supabase/migrations/20261118200000_financeiro_base.sql
 * Tudo passa por RPC fin_* (SECURITY DEFINER). Quem é o usuário e o que pode
 * vem da sessão do Supabase Auth — o navegador não manda id de usuário.
 *
 * Arquivos do módulo: fin.js · fin-lanc.js · fin-import.js · fin-fluxo.js · fin-config.js
 * Este arquivo só define funções/constantes (é carregado antes do app).
 */

const _FIN_ABAS = [
  { id: 'lancamentos',   icon: 'list',      label: 'Lançamentos',    pode: 'lancamentos'   },
  { id: 'fluxo',         icon: 'bar-chart-2', label: 'Fluxo de caixa', pode: 'fluxo'         },
  { id: 'configuracoes', icon: 'settings',  label: 'Configurações',  pode: 'configuracoes' },
];

const FIN_TIPOS_CONTA = [
  ['corrente', 'Conta corrente'], ['poupanca', 'Conta poupança'], ['investimento', 'Conta de investimento'],
  ['dinheiro', 'Dinheiro'], ['outro', 'Outro'],
];
const FIN_FREQ = [
  ['diaria', 'Diária'], ['semanal', 'Semanal'], ['quinzenal', 'Quinzenal'], ['mensal', 'Mensal'],
  ['bimestral', 'Bimestral'], ['trimestral', 'Trimestral'], ['semestral', 'Semestral'], ['anual', 'Anual'],
];
const FIN_CORES = ['#B91C1C', '#DC2626', '#EF4444', '#F87171', '#C2410C', '#EA580C', '#F97316', '#FB923C',
  '#A16207', '#CA8A04', '#EAB308', '#BE185D', '#DB2777', '#EC4899', '#F472B6', '#9F1239', '#E11D48',
  '#16A34A', '#2563EB', '#7C3AED'];

const _fin = {
  aba: 'lancamentos',
  cfg: null,          // retorno de fin_config_listar
  erro: null,
  periodo: null,      // { de, ate, modo: 'mes'|'intervalo' }
  regime: 'caixa',
  contas: [],         // filtro de contas (vazio = todas)
};

window._vtpGetTab_financeiro = () => _fin.aba;
window._vtpSetTab_financeiro = v => { if (_FIN_ABAS.some(a => a.id === v)) _fin.aba = v; };

// ══════════════════════════════════════════════════════════════
// Backend
// ══════════════════════════════════════════════════════════════

async function finRpc(fn, params = {}) {
  // cliente único do app (js/config.js), já com o JWT da sessão do Supabase Auth
  const sb = typeof vtpSb === 'function' ? vtpSb() : window._vtpSb;
  if (!sb) throw new Error('Sem conexão com o servidor');
  const { data, error } = await sb.rpc(fn, params);
  if (error) {
    const m = error.message || 'Erro no servidor';
    if (/JWT|jwt|sess[aã]o expirada|not authenticated|permission denied for function/i.test(m))
      throw new Error('Sessão expirada ou sem acesso ao Financeiro — entre novamente');
    throw new Error(m);
  }
  return data;
}

async function finCarregarConfig(forcar = false) {
  if (_fin.cfg && !forcar) return _fin.cfg;
  _fin.cfg = await finRpc('fin_config_listar');
  return _fin.cfg;
}

// ══════════════════════════════════════════════════════════════
// Formatação e utilidades
// ══════════════════════════════════════════════════════════════

const finEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function finMoeda(v, sinal = false) {
  const n = Number(v) || 0;
  const t = Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!sinal) return (n < 0 ? '- ' : '') + 'R$ ' + t;
  return (n < 0 ? '- ' : '') + t;
}

// "1.234,56" | "1234.56" | "-100,00" → número
function finNum(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v;
  let t = String(v).replace(/R\$|\s/g, '').trim();
  if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
  const n = parseFloat(t);
  return isFinite(n) ? n : 0;
}
const finNumInput = v => (Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Datas como 'YYYY-MM-DD' (sem fuso)
function finHoje() {
  const d = new Date();
  // fuso da loja (Maceió, UTC-3, sem horário de verão)
  const t = new Date(d.getTime() - 3 * 3600e3);
  return t.toISOString().slice(0, 10);
}
const finD = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const finIso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const finAddDias = (s, n) => { const d = finD(s); d.setDate(d.getDate() + n); return finIso(d); };
const finBr = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) + '/' + s.slice(0, 4) : '';
const finBrCurto = s => s ? s.slice(8, 10) + '/' + s.slice(5, 7) : '';
const _FIN_MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro'];

function finMesDe(s) {
  const d = finD(s);
  return { de: finIso(new Date(d.getFullYear(), d.getMonth(), 1)), ate: finIso(new Date(d.getFullYear(), d.getMonth() + 1, 0)) };
}

function finPeriodoPadrao() {
  if (!_fin.periodo) _fin.periodo = { ...finMesDe(finHoje()), modo: 'mes' };
  return _fin.periodo;
}

function finPeriodoRotulo(p = finPeriodoPadrao()) {
  if (p.modo === 'mes') { const d = finD(p.de); return `${_FIN_MESES[d.getMonth()]} de ${d.getFullYear()}`; }
  return `${finBr(p.de)} – ${finBr(p.ate)}`;
}

// ‹ › anda um mês (ou o tamanho do intervalo)
function finPeriodoAndar(dir, onChange) {
  const p = finPeriodoPadrao();
  if (p.modo === 'mes') {
    const d = finD(p.de); d.setMonth(d.getMonth() + dir);
    _fin.periodo = { ...finMesDe(finIso(d)), modo: 'mes' };
  } else {
    const n = Math.round((finD(p.ate) - finD(p.de)) / 864e5) + 1;
    _fin.periodo = { de: finAddDias(p.de, dir * n), ate: finAddDias(p.ate, dir * n), modo: 'intervalo' };
  }
  onChange?.();
}

// Atalhos de período (mesmos do original)
function finAtalhos() {
  const h = finHoje(), d = finD(h), dow = d.getDay();
  const ini = finAddDias(h, -dow);
  const mes = (o) => finMesDe(finIso(new Date(d.getFullYear(), d.getMonth() + o, 1)));
  const tri = (o) => { const q = Math.floor(d.getMonth() / 3) + o; const a = new Date(d.getFullYear(), q * 3, 1); return { de: finIso(a), ate: finIso(new Date(a.getFullYear(), a.getMonth() + 3, 0)) }; };
  return [
    ['Hoje', { de: h, ate: h }], ['Ontem', { de: finAddDias(h, -1), ate: finAddDias(h, -1) }], ['Amanhã', { de: finAddDias(h, 1), ate: finAddDias(h, 1) }],
    ['Esta semana', { de: ini, ate: finAddDias(ini, 6) }], ['Semana passada', { de: finAddDias(ini, -7), ate: finAddDias(ini, -1) }],
    ['Próxima semana', { de: finAddDias(ini, 7), ate: finAddDias(ini, 13) }],
    ['Este mês', { ...mes(0), modo: 'mes' }], ['Mês passado', { ...mes(-1), modo: 'mes' }], ['Próximo mês', { ...mes(1), modo: 'mes' }],
    ['Este trimestre', tri(0)], ['Trimestre passado', tri(-1)],
    [String(d.getFullYear()), { de: `${d.getFullYear()}-01-01`, ate: `${d.getFullYear()}-12-31` }],
  ];
}

// Barra: regime · ‹ período › · contas  — onChange() recarrega a aba
function finBarraPeriodo(onChange, { regime = true } = {}) {
  const p = finPeriodoPadrao();
  const contas = (_fin.cfg?.contas || []).filter(c => c.ativa);
  const selTxt = !_fin.contas.length ? 'Todas as contas'
    : _fin.contas.length === 1 ? (contas.find(c => c.id === _fin.contas[0])?.nome || '1 conta') : `${_fin.contas.length} contas`;
  window._finOnPeriodo = onChange;
  return `
    <div class="fin-barra">
      ${regime ? `<select class="d-select d-select-sm fin-w-auto" title="Regime" onchange="_fin.regime=this.value;window._finOnPeriodo()">
        <option value="caixa"${_fin.regime === 'caixa' ? ' selected' : ''}>Caixa</option>
        <option value="competencia"${_fin.regime === 'competencia' ? ' selected' : ''}>Competência</option>
      </select>` : ''}
      <div class="d-join">
        <button class="d-btn d-btn-sm d-join-item" title="Anterior" onclick="finPeriodoAndar(-1, window._finOnPeriodo)">${lc('chevron-left', 14)}</button>
        <div class="d-dropdown d-join-item">
          <button class="d-btn d-btn-sm fin-periodo-btn" tabindex="0">${finPeriodoRotulo(p)}</button>
          <div tabindex="0" class="d-dropdown-content fin-pop">
            <div class="fin-pop-atalhos">${finAtalhos().map(([n, v], i) =>
              `<button class="d-btn d-btn-ghost d-btn-xs" onclick="_finAplicarAtalho(${i})">${n}</button>`).join('')}</div>
            <div class="fin-pop-intervalo">
              <input type="date" class="d-input d-input-sm" id="finPerDe" value="${p.de}">
              <span>até</span>
              <input type="date" class="d-input d-input-sm" id="finPerAte" value="${p.ate}">
              <button class="d-btn d-btn-primary d-btn-sm" onclick="_finAplicarIntervalo()">OK</button>
            </div>
          </div>
        </div>
        <button class="d-btn d-btn-sm d-join-item" title="Próximo" onclick="finPeriodoAndar(1, window._finOnPeriodo)">${lc('chevron-right', 14)}</button>
      </div>
      <div class="d-dropdown">
        <button class="d-btn d-btn-sm fin-contas-btn" tabindex="0">${finEsc(selTxt)} ${lc('chevron-down', 13)}</button>
        <div tabindex="0" class="d-dropdown-content fin-pop fin-pop-contas">
          ${contas.map(c => `<label class="fin-chk"><input type="checkbox" class="d-checkbox d-checkbox-sm" value="${c.id}"
              ${_fin.contas.includes(c.id) ? 'checked' : ''} onchange="_finToggleConta(this)"> ${finEsc(c.nome)}</label>`).join('')}
          ${_fin.contas.length ? `<button class="d-btn d-btn-ghost d-btn-xs" onclick="_fin.contas=[];window._finOnPeriodo()">Todas as contas</button>` : ''}
        </div>
      </div>
    </div>`;
}

function _finAplicarAtalho(i) {
  const v = finAtalhos()[i][1];
  _fin.periodo = { de: v.de, ate: v.ate, modo: v.modo || 'intervalo' };
  document.activeElement?.blur();
  window._finOnPeriodo?.();
}
function _finAplicarIntervalo() {
  const de = document.getElementById('finPerDe')?.value, ate = document.getElementById('finPerAte')?.value;
  if (!de || !ate || ate < de) { toast('Período inválido', 'err'); return; }
  const m = finMesDe(de);
  _fin.periodo = { de, ate, modo: (m.de === de && m.ate === ate) ? 'mes' : 'intervalo' };
  document.activeElement?.blur();
  window._finOnPeriodo?.();
}
function _finToggleConta(el) {
  _fin.contas = el.checked ? [..._fin.contas, el.value] : _fin.contas.filter(x => x !== el.value);
  window._finOnPeriodo?.();
}

// ── Categorias: árvore e caminhos ──
function finCats(tipo) { return (_fin.cfg?.categorias || []).filter(c => !tipo || c.tipo === tipo); }
function finCatPorId(id) { return (_fin.cfg?.categorias || []).find(c => c.id === id); }
function finCatCor(c) {
  while (c && !c.cor && c.parent_id) c = finCatPorId(c.parent_id);
  return c?.cor || '#9CA3AF';
}
// lista achatada em ordem de árvore: [{cat, nivel}]
function finCatArvore(tipo, { soAtivas = false } = {}) {
  const todas = finCats(tipo).filter(c => !soAtivas || c.ativa);
  const filhos = id => todas.filter(c => (c.parent_id || null) === id)
    .sort((a, b) => (a.ordem - b.ordem) || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
  const out = [];
  const rec = (id, n) => filhos(id).forEach(c => { out.push({ cat: c, nivel: n }); rec(c.id, n + 1); });
  rec(null, 1);
  // órfãos (pai excluído/inativo filtrado) vão para a raiz
  todas.filter(c => !out.some(o => o.cat.id === c.id)).forEach(c => out.push({ cat: c, nivel: 1 }));
  return out;
}
function finCatDescendentes(id) {
  const todas = _fin.cfg?.categorias || [];
  const out = [id];
  for (let i = 0; i < out.length; i++) todas.filter(c => c.parent_id === out[i]).forEach(c => out.push(c.id));
  return out;
}
function finCatOptions(tipo, sel) {
  return `<option value="">Selecione</option>` + finCatArvore(tipo, { soAtivas: true }).map(({ cat, nivel }) =>
    `<option value="${cat.id}"${cat.id === sel ? ' selected' : ''}>${' '.repeat(nivel - 1)}${finEsc(cat.nome)}</option>`).join('');
}
function finContaOptions(sel) {
  const cs = (_fin.cfg?.contas || []).filter(c => c.ativa || c.id === sel);
  const padrao = cs.find(c => c.padrao)?.id;
  return cs.map(c => `<option value="${c.id}"${c.id === (sel || padrao) ? ' selected' : ''}>${finEsc(c.nome)}</option>`).join('');
}
function finCentroOptions(sel) {
  return `<option value="">Sem centro de custo</option>` + (_fin.cfg?.centros || []).filter(c => c.ativo || c.id === sel)
    .map(c => `<option value="${c.id}"${c.id === sel ? ' selected' : ''}>${finEsc(c.nome)}</option>`).join('');
}
function finFormaOptions(sel) {
  return `<option value="">—</option>` + (_fin.cfg?.formas || []).filter(f => f.ativa || f.id === sel)
    .map(f => `<option value="${f.id}"${f.id === sel ? ' selected' : ''}>${finEsc(f.nome)}</option>`).join('');
}

// ── Favorecidos: fornecedores e funcionários do app (fonte única) ──
function finFavorecidos() {
  const out = [];
  (typeof suppliers !== 'undefined' ? suppliers : []).forEach(s => out.push({ tipo: 'fornecedor', id: String(s.id), nome: s.name }));
  (typeof funcionarios !== 'undefined' ? funcionarios : []).filter(f => f.active !== false)
    .forEach(f => out.push({ tipo: 'funcionario', id: String(f.id), nome: f.nome }));
  return out;
}
const _finNorm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, ' ').trim().toLowerCase();
function finAcharFavorecido(nome) {
  const n = _finNorm(nome);
  if (!n) return null;
  return finFavorecidos().find(f => _finNorm(f.nome) === n) || null;
}
// cria fornecedor no cadastro único do app (Configurações › Fornecedores)
function finCriarFornecedor(nome) {
  if (typeof suppliers === 'undefined' || typeof saveS !== 'function') return null;
  const id = nextSid++;
  suppliers.push({ id, name: nome.trim(), seller: '', phone: '', email: '', cats: '', formasPagamento: [], origem: 'financeiro' });
  saveS();
  return { tipo: 'fornecedor', id: String(id), nome: nome.trim() };
}

// ── Modal (mesmo padrão visual dos outros módulos) ──
function finModal(id, titulo, corpo, botoes, largura = 640) {
  document.getElementById(id)?.remove();
  const ov = document.createElement('div'); ov.className = 'overlay open'; ov.id = id;
  ov.innerHTML = `<div class="modal fm-modal fin-modal" style="width:${largura}px" onclick="event.stopPropagation()">
    <div class="fm-head">
      <div class="fm-title">${titulo}</div>
      <button class="fm-close" title="Fechar" onclick="this.closest('.overlay').remove()">${lc('x', 18, 'currentColor')}</button>
    </div>
    <div class="fm-body">${corpo}</div>
    <div class="fm-foot">${botoes ?? `<button class="d-btn" onclick="this.closest('.overlay').remove()">Fechar</button>`}</div>
  </div>`;
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
  return ov;
}
const finFecharModal = id => document.getElementById(id)?.remove();

// botão com estado de carregamento enquanto a promessa roda
async function finAcao(btn, fn) {
  if (btn?.disabled) return;
  const html = btn?.innerHTML;
  if (btn) { btn.disabled = true; btn.innerHTML = '<span class="d-loading d-loading-spinner d-loading-xs"></span>'; }
  try { return await fn(); }
  catch (e) { toast(finEsc(e.message || e), 'err'); }
  finally { if (btn && document.body.contains(btn)) { btn.disabled = false; btn.innerHTML = html; } }
}

// ══════════════════════════════════════════════════════════════
// Página
// ══════════════════════════════════════════════════════════════

async function renderFinanceiro() {
  const el = document.getElementById('page-financeiro');
  if (!el) return;
  _setPageTitle('Financeiro');
  if (!_fin.cfg) {
    el.innerHTML = '<div class="fin"><div class="fin-vazio"><span class="d-loading d-loading-spinner"></span></div></div>';
    try { await finCarregarConfig(); _fin.erro = null; }
    catch (e) { _fin.erro = e.message; }
  }
  if (_fin.erro) {
    el.innerHTML = `<div class="fin"><div class="fin-vazio"><div class="fin-vazio-tit">Não foi possível abrir o Financeiro</div>
      <div class="fin-vazio-txt">${finEsc(_fin.erro)}</div>
      <button class="d-btn d-btn-outline d-btn-sm" onclick="_fin.cfg=null;renderFinanceiro()">Tentar de novo</button></div></div>`;
    return;
  }
  const abas = _FIN_ABAS.filter(a => _fin.cfg.pode?.[a.pode]);
  if (!abas.length) {
    el.innerHTML = `<div class="fin"><div class="fin-vazio"><div class="fin-vazio-tit">Sem acesso ao Financeiro</div>
      <div class="fin-vazio-txt">Peça a um gerente para liberar as abas do Financeiro no seu perfil de acesso.</div></div></div>`;
    return;
  }
  if (!abas.some(a => a.id === _fin.aba)) _fin.aba = abas[0].id;

  el.innerHTML = `
    <div class="fin">
      <div class="d-tabs d-tabs-border fin-tabs" role="tablist">
        ${abas.map(a => `<button role="tab" class="d-tab ${_fin.aba === a.id ? 'd-tab-active' : ''}" onclick="finSetAba('${a.id}')">
          ${lc(a.icon, 15)} ${a.label}</button>`).join('')}
      </div>
      <div class="fin-body" id="finBody"></div>
    </div>`;
  finRenderAba();
}

function finSetAba(id) {
  _fin.aba = id;
  if (typeof _vtpPushRoute === 'function') { try { _vtpPushRoute('financeiro'); } catch (_) {} }
  renderFinanceiro();
}

function finRenderAba() {
  if (_fin.aba === 'lancamentos') finLancRender();
  else if (_fin.aba === 'fluxo') finFluxoRender();
  else if (_fin.aba === 'configuracoes') finCfgRender();
}
