/**
 * VTP Compras — Vai Ter Pizza!
 * desperdicio.js — Módulo Desperdício
 *
 * Registrar — aberto a todo o time. É a "Saída" do Estoque sem as opções de
 *             consumo e sem valores: o que foi, quanto, motivo. Antes de gravar
 *             confere se o mesmo item já foi lançado no turno (KDS, Etiquetagem
 *             ou outra pessoa) e pergunta se é o mesmo.
 * Análise   — permissão própria. Toda saída sem venda do período, com
 *             desperdício e consumo interno sempre separados (tipoSaidaClasse,
 *             data.js). Ajuste manual não entra: é correção de saldo do Estoque.
 *
 * Os dados são as baixas de est_movimentacoes. ref_tipo dos lançamentos daqui:
 *   desp_manual — registro comum
 *   desp_outro  — a pessoa viu o parecido e confirmou que é outro
 *   desp_visto  — o gestor marcou como diferentes na Análise
 */

// Espelho antigo das baixas (kv vtp_desperdicios): Relatórios ainda leem daqui;
// quem grava é _estEspelharBaixa, em estoque-mov.js.
let desperdicios = db._get('vtp_desperdicios', []);
const saveD = () => db._set('vtp_desperdicios', desperdicios);

const _DSP_ABAS = [
  { id: 'registrar', icon: 'plus-circle', label: 'Registrar' },
  { id: 'analise',   icon: 'bar-chart-2', label: 'Análise'   },
];
const _dspAbas = () => abasPermitidas(_DSP_ABAS, { registrar: 'Desperdício', analise: 'Desperdício: Análise' });
let _dspAba = 'registrar';
window._vtpGetTab_desperdicio = () => _dspAba;
window._vtpSetTab_desperdicio = v => { if (_DSP_ABAS.some(a => a.id === v)) _dspAba = v; };

const _dspPodeExcluir = () => temPerm('Desperdício: Excluir lançamentos');

function renderDesperdicio() {
  const el = document.getElementById('page-desperdicio');
  if (!el) return;
  const abas = _dspAbas();
  if (!abas.some(a => a.id === _dspAba)) _dspAba = abas[0]?.id || 'registrar';
  if (!abas.length) { el.innerHTML = '<div class="empty">Seu acesso não inclui o módulo Desperdício.</div>'; return; }
  // Atualização em segundo plano não pode apagar o que a pessoa está digitando
  const quem = getCurrentUser()?.id + '|' + abas.map(a => a.id).join();
  if (_dspAba === 'registrar' && el.dataset.quem === quem && document.getElementById('dspForm')) { _dspCarregarHoje(); return; }
  if (el.dataset.quem !== quem) _dspLimpar();
  el.dataset.quem = quem;
  el.innerHTML = `<div class="dsp">
    ${abas.length > 1 ? `<div class="d-tabs ds-tabbar" style="margin-bottom:16px">${abas.map(a =>
      `<button onclick="_dspSetAba('${a.id}')" class="d-tab${_dspAba === a.id ? ' active' : ''}">${lc(a.icon, 15, 'currentColor')} ${a.label}</button>`).join('')}</div>` : ''}
    <div id="dspCorpo"></div></div>`;
  if (_dspAba === 'analise') { dspRenderAnalise(); return; }
  document.getElementById('dspCorpo').innerHTML = `<div class="dsp-reg">
    <div class="card d-card ds-card dsp-form" id="dspForm" style="margin-bottom:0"></div>
    <div class="card d-card ds-card" style="margin-bottom:0"><div class="dsp-tit">Registros de hoje</div><div id="dspHoje"><div class="dsp-vazio">Carregando…</div></div></div>
  </div>`;
  _dspRenderForm();
  _dspCarregarHoje();
}

function _dspSetAba(id) {
  if (!_dspAbas().some(a => a.id === id)) return toast('Acesso não permitido para seu perfil', 'err');
  _dspAba = id;
  document.getElementById('page-desperdicio').innerHTML = '';
  if (typeof _vtpPushRoute === 'function') _vtpPushRoute('desperdicio');
  renderDesperdicio();
}

// ══════════════════════════════════════════════════════════════
// LANÇAMENTOS (baixas agrupadas: pizza = várias linhas, 1 lançamento)
// ══════════════════════════════════════════════════════════════

async function _dspBuscar(desdeISO, ateISO = null) {
  const movs = await _estSelectTodos(() => {
    let q = _estSb().from('est_movimentacoes').select('*').eq('tipo', 'baixa').is('excluido_em', null).gte('data_mov', desdeISO);
    if (ateISO) q = q.lte('data_mov', ateISO);
    return q.order('data_mov', { ascending: false }).order('id');   // desempate: a pizza grava todas as linhas no mesmo instante
  });
  return _dspAgrupar(movs).filter(e => e.classe !== 'ajuste');
}

function _dspOrigem(m) {
  const mot = m.motivo || '';
  if (m.ref_tipo === 'kds_pizza') return /^Pedido interno/i.test(mot) ? 'KDS · pedido interno' : /refazer/i.test(mot) ? 'KDS · pizza refeita' : 'KDS · pedido cancelado';
  if (m.ref_tipo === 'etiqueta') return 'Etiquetagem';
  if (/^desp_/.test(m.ref_tipo || '')) return 'Registro manual';
  return 'Estoque';
}

// "Pizza Grande · 1/2 Frango + 1/2 Calabresa" → "Pizza Grande · Calabresa + Frango":
// a ordem das metades não muda a pizza, então não pode separar a soma
function _dspNome(nome) {
  const i = nome.indexOf(' · ');
  if (i < 0) return nome;
  return nome.slice(0, i + 3) + nome.slice(i + 3).split(' + ').map(s => s.replace(/^\s*1\/2\s*/, '').trim()).sort((a, b) => a.localeCompare(b)).join(' + ');
}

function _dspAgrupar(movs) {
  const grupos = new Map();
  for (const m of movs) {
    const k = m.grupo_id || m.id;
    (grupos.get(k) || grupos.set(k, []).get(k)).push(m);
  }
  return [...grupos.entries()].map(([id, ms]) => {
    const m = ms[0], produto = !!m.produto_nome;
    const mult = produto && /^(\d+(?:[.,]\d+)?)×\s*/.exec(m.produto_nome);   // "2× Pizza Grande · Calabresa"
    return {
      id, movs: ms, ts: m.data_mov, produto, itemId: produto ? null : m.item_id,
      nome: produto ? _dspNome(m.produto_nome.slice(mult ? mult[0].length : 0)) : m.item_nome,
      qtd: produto ? (mult ? parseFloat(mult[1].replace(',', '.')) : 1) : Number(m.qtd) || 0,
      unid: produto ? 'un' : m.unidade || '',
      tipo: m.tipo_baixa, classe: tipoSaidaClasse(m.tipo_baixa), quem: m.criado_por || '—',
      obs: (m.motivo || '').replace(/^KDS · /, ''), origem: _dspOrigem(m), ref: m.ref_tipo || '',
      valor: ms.reduce((s, x) => s + (Number(x.qtd) || 0) * (Number(x.custo_unit) || 0), 0),
    };
  }).sort((a, b) => _estMs(b.ts) - _estMs(a.ts));
}

const _dspMotivo = id => tipoSaidaCurto(_estTipoBaixaLabel(id)) || 'Sem motivo';
const _dspHora   = ts => new Date(ts).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const _dspQtd    = e => `${_estQ(e.qtd)} ${e.unid}`.trim();

// Dia da operação: vira às 6h, como o turno do KDS
function _dspDiaOp(ts = Date.now()) {
  const d = new Date(ts); if (d.getHours() < 6) d.setDate(d.getDate() - 1);
  d.setHours(6, 0, 0, 0); return d;
}

// ── É o mesmo item? ────────────────────────────────────────────
// Insumo/processado: o mesmo cadastro. Pizza: mesmo tamanho e pelo menos um
// sabor em comum — quem lança de memória pode errar uma das metades, e
// perguntar custa menos que contar duas vezes.
function _dspPizza(nome) {
  const i = nome.indexOf(' · ');
  const base = _estNorm(i < 0 ? nome : nome.slice(0, i));
  return {
    base: /grand/.test(base) ? 'grande' : /pequen/.test(base) ? 'pequena' : base,
    sabores: i < 0 ? [] : nome.slice(i + 3).split(' + ').map(s => _estNorm(s).replace(/^\s*1\/2\s*/, '').trim()).filter(Boolean),
  };
}
function _dspMesmo(a, b) {
  if (a.produto !== b.produto) return false;
  if (!a.produto) return a.itemId === b.itemId;
  const x = _dspPizza(a.nome), y = _dspPizza(b.nome);
  if (x.base !== y.base) return false;
  return (!x.sabores.length && !y.sabores.length) || x.sabores.some(s => y.sabores.includes(s));
}

// ══════════════════════════════════════════════════════════════
// ABA REGISTRAR
// ══════════════════════════════════════════════════════════════

let _dsp;
function _dspLimpar(origem = 'produto') {
  _dsp = { origem, baseId: null, produtoId: null, outro: false, s1: null, s2: null, itemId: null, qtd: origem === 'produto' ? '1' : '', sub: false, tipo: '', obs: '', fora: new Set() };
}
_dspLimpar();

// Quilo e litro também em g/ml: ninguém pesa sobra em 0,180 kg
const _dspSubUn = un => ({ kg: 'g', l: 'ml', lt: 'ml', litro: 'ml' }[String(un || '').trim().toLowerCase()] || null);

function _dspSet(campo, v) {
  const d = _dsp;
  if (campo === 'origem') { const { tipo, obs } = d; _dspLimpar(v); Object.assign(_dsp, { tipo, obs }); }
  else if (campo === 'base')    Object.assign(d, { baseId: +v, produtoId: null, outro: false, fora: new Set() });
  else if (campo === 'outro')   Object.assign(d, { baseId: null, outro: true, s1: null, s2: null, fora: new Set() });
  else if (campo === 'produto') Object.assign(d, { produtoId: +v || null, fora: new Set() });
  else if (campo === 's1' || campo === 's2') { d[campo] = +v || null; d.fora = new Set(); }
  else if (campo === 'passo')   d.qtd = String(Math.max(1, (parseInt(d.qtd) || 0) + v));
  else if (campo === 'item')    { d.itemId = +v || null; d.sub = false; }
  else d[campo] = v;
  _dspRenderForm();
}
function _dspFora(id) { _dsp.fora.has(id) ? _dsp.fora.delete(id) : _dsp.fora.add(id); }

function _dspPartes(qtd) {
  const d = _dsp;
  if (d.produtoId) return estExpandirProduto({ produtoId: d.produtoId, qtd });
  const base = produtosPizza.find(x => x.id === d.baseId);
  if (!base || !d.s1) return [];
  return estExpandirProduto({ baseId: base.id, saborIds: base.tamanho === 'grande' ? [d.s1, d.s2 || d.s1] : [d.s1], qtd });
}

function _dspRenderForm() {
  const el = document.getElementById('dspForm');
  if (!el) return;
  const d = _dsp;
  const usadosAberto = !!el.querySelector('.dsp-usados')?.open;
  const chip = (on, txt, fn) => `<button type="button" class="dsp-chip${on ? ' on' : ''}" aria-pressed="${!!on}" onclick="${fn}">${txt}</button>`;
  let alvo = '', qtd = '';

  if (d.origem === 'produto') {
    const bases = produtosPizza.filter(x => x.active !== false);
    const base = bases.find(x => x.id === d.baseId);
    const avulsos = produtos.filter(p => p.active !== false && p.fichaTecnica?.ingredientes?.length).sort((a, b) => a.name.localeCompare(b.name));
    const sabs = opcoes.filter(o => o.active !== false).sort((x, y) => x.nome.localeCompare(y.nome));
    const optSab = sel => ['salgada', 'doce', ''].map(c => {
      const l = sabs.filter(o => c ? o.categoria === c : !['salgada', 'doce'].includes(o.categoria));
      return l.length ? `<optgroup label="${{ salgada: 'Salgadas', doce: 'Doces' }[c] || 'Outros'}">${l.map(o => `<option value="${o.id}"${o.id === sel ? ' selected' : ''}>${_estEsc(o.nome.replace(/^\s*1\/2\s*/, ''))}</option>`).join('')}</optgroup>` : '';
    }).join('');
    const sabor = (campo, rot, vazio) => `<div><label class="dsp-lbl" for="dsp_${campo}">${rot}</label><select class="inp d-select" id="dsp_${campo}" onchange="_dspSet('${campo}',this.value)"><option value="">${vazio}</option>${optSab(d[campo])}</select></div>`;
    alvo = `<div><span class="dsp-lbl">Qual?</span><div class="dsp-chips">
        ${bases.map(b => chip(b.id === d.baseId, _estEsc(b.nome), `_dspSet('base',${b.id})`)).join('')}
        ${avulsos.length ? chip(d.outro, 'Outro produto', "_dspSet('outro')") : ''}</div></div>
      ${base ? (base.tamanho === 'grande'
        ? `<div class="dsp-2">${sabor('s1', '1ª metade', 'Escolher sabor')}${sabor('s2', '2ª metade', 'Mesmo sabor')}</div>`
        : sabor('s1', 'Sabor', 'Escolher sabor')) : ''}
      ${d.outro ? `<select class="inp d-select" aria-label="Produto" onchange="_dspSet('produto',this.value)"><option value="">Escolher produto</option>${avulsos.map(p => `<option value="${p.id}"${p.id === d.produtoId ? ' selected' : ''}>${_estEsc(p.name)}</option>`).join('')}</select>` : ''}`;
    const partes = _dspPartes(1);
    qtd = `<div><label class="dsp-lbl" for="dspQtd">Quantas?</label><div class="dsp-qtd">
        <button type="button" class="dsp-chip dsp-passo" aria-label="Menos" onclick="_dspSet('passo',-1)">−</button>
        <input class="inp d-input" id="dspQtd" inputmode="numeric" value="${_estEsc(d.qtd)}" oninput="_dsp.qtd=this.value">
        <button type="button" class="dsp-chip dsp-passo" aria-label="Mais" onclick="_dspSet('passo',1)">+</button></div></div>
      ${partes.length ? `<details class="dsp-usados"${usadosAberto ? ' open' : ''}><summary>Algum ingrediente não foi usado?</summary><div class="fm-lista">
        ${partes.sort((a, b) => a.item.name.localeCompare(b.item.name)).map(x => `<label class="fm-lista-l" style="cursor:pointer">
          <input type="checkbox" ${d.fora.has(x.item.id) ? '' : 'checked'} onchange="_dspFora(${x.item.id})" style="accent-color:var(--purple);width:18px;height:18px;flex-shrink:0"> ${_estEsc(x.item.name)}</label>`).join('')}</div></details>` : ''}`;
  } else {
    const item = items.find(i => i.id === d.itemId), sub = _dspSubUn(item?.unit);
    alvo = `<div><label class="dsp-lbl" for="dspItemQ">Qual?</label>${_estBuscaItemHtml('dspItem', _estFiltroOrigem(d.origem), d.itemId, "_dspSet('item',document.getElementById('dspItem').value)")}</div>`;
    qtd = `<div><label class="dsp-lbl" for="dspQtd">Quanto?</label><div class="dsp-qtd">
        <input class="inp d-input" id="dspQtd" inputmode="decimal" placeholder="0" value="${_estEsc(d.qtd)}" oninput="_dsp.qtd=this.value">
        ${sub ? chip(!d.sub, _estEsc(item.unit), "_dspSet('sub',false)") + chip(d.sub, sub, "_dspSet('sub',true)")
              : `<span style="font-weight:600;color:var(--fg-muted)">${_estEsc(item?.unit || '')}</span>`}</div></div>`;
  }

  const motivos = tiposSaidaDe('desperdicio');
  el.innerHTML = `
    <div><span class="dsp-lbl">O que foi desperdiçado?</span>
      ${_estOpcoes([{ id: 'produto', label: 'Pizza', icon: 'pizza' }, { id: 'insumo', label: 'Insumo', icon: 'package' }, { id: 'preparado', label: 'Processado', icon: 'chef-hat' }], d.origem, "_dspSet.bind(null,'origem')")}</div>
    ${alvo}${qtd}
    <div><span class="dsp-lbl">Por quê?</span><div class="dsp-chips">${motivos.length
      ? motivos.map((t, i) => chip(t.id === d.tipo, _estEsc(tipoSaidaCurto(t.label)), `_dspSet('tipo',tiposSaidaDe('desperdicio')[${i}].id)`)).join('')
      : '<span style="font-size:var(--text-sm);color:var(--fg-muted)">Nenhum motivo cadastrado em Configurações.</span>'}</div></div>
    <div><label class="dsp-lbl" for="dspObs">O que aconteceu? (opcional)</label>
      <input class="inp d-input" id="dspObs" value="${_estEsc(d.obs)}" oninput="_dsp.obs=this.value"></div>
    <button class="btn d-btn btn-primary d-btn-primary dsp-salvar" id="dspSalvar" onclick="_dspSalvar()">Registrar desperdício</button>`;
}

// Formulário → lançamento pronto para gravar (ou aviso do que falta)
function _dspLerForm() {
  const d = _dsp, falta = m => { toast(m, 'err'); return null; };
  const novo = { produto: d.origem === 'produto', tipo: d.tipo, obs: d.obs.trim() };
  if (novo.produto) {
    const base = produtosPizza.find(x => x.id === d.baseId);
    if (!base && !d.produtoId) return falta('Escolha qual produto foi');
    if (base && !d.s1) return falta('Escolha o sabor');
    novo.qtd = Number(String(d.qtd).replace(',', '.'));
    if (!(novo.qtd > 0) || !Number.isInteger(novo.qtd)) return falta('Informe quantas foram, em número inteiro');
    novo.partes = _dspPartes(novo.qtd);
    if (!novo.partes.length) return falta('Este produto está sem ficha técnica. Avise o gestor.');
    novo.partes = novo.partes.filter(x => !d.fora.has(x.item.id));
    if (!novo.partes.length) return falta('Deixe pelo menos um ingrediente marcado');
    novo.nome = base
      ? `${base.nome} · ${[...new Set([d.s1, base.tamanho === 'grande' ? d.s2 || d.s1 : d.s1])].map(id => opcoes.find(o => o.id === id)?.nome).join(' + ')}`
      : produtos.find(p => p.id === d.produtoId)?.name;
    novo.unid = 'un';
  } else {
    novo.item = _estItemDoSelect('dspItem');
    if (!novo.item) return falta('Escolha o item na lista');
    const sub = d.sub && _dspSubUn(novo.item.unit);
    novo.qtd = _estRound(_estNumBr(d.qtd, novo.item.unit) / (sub ? 1000 : 1));
    if (!(novo.qtd > 0)) return falta('Informe a quantidade');
    novo.itemId = novo.item.id; novo.nome = novo.item.name; novo.unid = novo.item.unit || '';
  }
  if (!tiposSaidaDe('desperdicio').some(t => t.id === novo.tipo)) return falta('Escolha o motivo');
  return novo;
}

let _dspNovo = null;   // lançamento à espera da resposta "é o mesmo ou é outro?"

function _dspOcupado(sim) {
  const b = document.getElementById('dspSalvar');
  if (b) { b.disabled = sim; b.textContent = sim ? 'Registrando…' : 'Registrar desperdício'; }
}

async function _dspSalvar() {
  const novo = _dspLerForm();
  if (!novo) return;
  _dspOcupado(true);
  try {
    // Sempre do banco: o lançamento do KDS pode ter entrado há poucos segundos
    const parecidos = (await _dspBuscar(_dspDiaOp().toISOString())).filter(e => _dspMesmo(e, novo));
    if (parecidos.length) { _dspNovo = novo; _dspPerguntar(novo, parecidos); _dspOcupado(false); return; }
    await _dspGravar(novo, 'desp_manual');
  } catch (e) {
    toast('Não consegui registrar: ' + e.message, 'err');
    _dspOcupado(false);
  }
}

async function _dspGravar(novo, refTipo) {
  const ref = { refTipo, refId: crypto.randomUUID(), obs: novo.obs };
  if (novo.produto) await estRegistrarBaixaProduto(novo.partes, { nome: (novo.qtd > 1 ? `${novo.qtd}× ` : '') + novo.nome, qtd: novo.qtd, tipo: novo.tipo, ...ref });
  else await estRegistrarBaixaItem(novo.item, novo.qtd, novo.tipo, ref);
  try { logAudit('desperdicio_registrado', `${_dspMotivo(novo.tipo)} — ${novo.nome} ${_dspQtd(novo)}`, 'desperdicio'); } catch (_) {}
  _dspConcluir('Desperdício registrado');
}

function _dspConcluir(msg) {
  _dspNovo = null; _dspDados = null;
  if (typeof _estMovDados !== 'undefined') _estMovDados = null;
  _dspLimpar(_dsp.origem);
  _dspRenderForm();
  _dspCarregarHoje();
  toast(msg, 'ok');
}

const _dspFrase = e => `<b>${_estEsc(e.quem)}</b> registrou <b>${_estEsc(_dspQtd(e))} · ${_estEsc(e.nome)}</b> às ${_dspHora(e.ts)}`;

function _dspPerguntar(novo, parecidos) {
  document.getElementById('ovDspDup')?.remove();
  const soma = parecidos.reduce((s, e) => s + e.qtd, 0);
  const ov = document.createElement('div'); ov.className = 'overlay open'; ov.id = 'ovDspDup';
  ov.innerHTML = `<div class="modal fm-modal" style="width:500px" role="dialog" aria-modal="true" aria-labelledby="dspDupT" onclick="event.stopPropagation()">
    <div class="fm-head"><div class="fm-title" id="dspDupT">Este item já foi registrado hoje</div>
      <button class="fm-close" title="Voltar ao registro" onclick="document.getElementById('ovDspDup').remove()">${lc('x', 18, 'currentColor')}</button></div>
    <div class="fm-body">
      <div class="fm-box fm-pilha">${parecidos.slice(0, 5).map(e => `<div style="font-size:var(--text-sm);line-height:1.5">${_dspFrase(e)}
        <div style="color:var(--fg-muted);font-size:var(--text-xs)">${_estEsc(e.origem)} · ${_estEsc(_dspMotivo(e.tipo))}${e.obs ? ' · ' + _estEsc(e.obs) : ''}</div></div>`).join('')}</div>
      <div style="font-size:var(--text-md);font-weight:600">O que você está registrando (${_estEsc(_dspQtd(novo))}) é o mesmo ou é outro?</div>
      ${novo.qtd > soma ? _estDica('Se só uma parte já foi registrada, feche e ajuste a quantidade.') : ''}
    </div>
    <div class="fm-foot">
      <button class="btn d-btn btn-outline" onclick="_dspResponder(false)">É o mesmo</button>
      <button class="btn d-btn btn-primary d-btn-primary" onclick="_dspResponder(true)">É outro, registrar</button>
    </div></div>`;
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}

async function _dspResponder(outro) {
  const novo = _dspNovo;
  if (!novo) return;
  _dspNovo = null;   // clique duplo não grava duas vezes
  document.getElementById('ovDspDup')?.remove();
  if (!outro) return _dspConcluir('Certo, já estava registrado. Nada foi lançado de novo.');
  _dspOcupado(true);
  try { await _dspGravar(novo, 'desp_outro'); }
  catch (e) { toast('Não consegui registrar: ' + e.message, 'err'); _dspOcupado(false); }
}

let _dspHoje = [];
async function _dspCarregarHoje() {
  let html;
  try {
    _dspHoje = (await _dspBuscar(_dspDiaOp().toISOString())).filter(e => e.classe === 'desperdicio');
    const x = _dspPodeExcluir();
    html = _dspHoje.length ? _dspHoje.map(e => `<div class="dsp-ln"><div class="dsp-ln-c"><b>${_estEsc(e.nome)}</b>
        <span>${_estEsc(_dspMotivo(e.tipo))}${e.origem === 'Registro manual' ? '' : ' · ' + _estEsc(e.origem)}</span><span>${_dspHora(e.ts)} · ${_estEsc(e.quem)}${e.obs ? ' · ' + _estEsc(e.obs) : ''}</span></div>
        <div class="dsp-ln-v">${_estEsc(_dspQtd(e))}</div>${x ? _dspBtnExcluir(e) : ''}</div>`).join('')
      : '<div class="dsp-vazio">Nenhum desperdício registrado hoje.</div>';
  } catch (e) {
    html = `<div class="dsp-vazio">Não consegui carregar: ${_estEsc(e.message)}<br><button class="btn d-btn btn-outline btn-sm d-btn-sm" style="margin-top:10px" onclick="_dspCarregarHoje()">Tentar de novo</button></div>`;
  }
  const el = document.getElementById('dspHoje');
  if (el) el.innerHTML = html;
}

// ── Excluir (permissão própria; fica no histórico do estoque) ──
const _dspBtnExcluir = e => `<button class="dsp-x" title="Excluir lançamento" aria-label="Excluir ${_estEsc(e.nome)}" onclick="_dspExcluir('${e.id}')">${lc('trash-2', 15, 'currentColor')}</button>`;

function _dspExcluir(id) {
  if (!_dspPodeExcluir()) return toast('Seu acesso não permite excluir desperdício', 'err');
  const e = [...(_dspDados?.entradas || []), ..._dspHoje].find(x => x.id === id);
  if (!e) return;
  vtpConfirm({
    title: 'Excluir lançamento?',
    message: `${_dspQtd(e)} · ${e.nome}, registrado por ${e.quem} às ${_dspHora(e.ts)}. A quantidade volta para o estoque.`,
    confirmLabel: 'Excluir',
    onConfirm: async () => {
      try { await estExcluirMovs(e.movs); } catch (err) { return toast('Não consegui excluir: ' + err.message, 'err'); }
      try { logAudit('desperdicio_excluido', `${e.nome} ${_dspQtd(e)} — de ${e.quem}`, 'desperdicio'); } catch (_) {}
      toast('Lançamento excluído', 'ok');
      _dspDados = null; if (typeof _estMovDados !== 'undefined') _estMovDados = null;
      _dspAba === 'analise' ? dspRenderAnalise() : _dspCarregarHoje();
    },
  });
}

// ══════════════════════════════════════════════════════════════
// ABA ANÁLISE
// ══════════════════════════════════════════════════════════════

let _dspDados = null;            // { chave, em, entradas, fat }
let _dspVista = 'desperdicio';   // desperdicio | consumo | tudo
let _dspTodos = false;

async function dspRenderAnalise(forcar = false) {
  const el = document.getElementById('dspCorpo');
  if (!el || _dspAba !== 'analise' || !temPerm('Desperdício: Análise')) return;
  if (!_per('desp').de) _perSetPresetSilencioso('desp', 'ciclo');
  const { inicioISO, fimISO } = _perRange('desp'), chave = inicioISO + '|' + fimISO;
  if (forcar === true || !_dspDados || _dspDados.chave !== chave || Date.now() - _dspDados.em > 60000) {
    el.innerHTML = `${_perRenderBar('desp', 'dspRenderAnalise')}<div class="dsp-vazio" style="border:0">Carregando…</div>`;
    try {
      const [entradas, fat] = await Promise.all([
        _dspBuscar(inicioISO, fimISO),
        _cmvFaturamento(inicioISO, fimISO).then(f => f.total).catch(() => null),   // sem faturamento só some o %
      ]);
      if (_perRange('desp').inicioISO + '|' + _perRange('desp').fimISO !== chave) return;   // trocou o período enquanto carregava
      _dspDados = { chave, em: Date.now(), entradas, fat };
      _dspTodos = false;
    } catch (e) {
      el.innerHTML = `${_perRenderBar('desp', 'dspRenderAnalise')}<div class="dsp-vazio" style="border:0">Não consegui carregar: ${_estEsc(e.message)}<br>
        <button class="btn d-btn btn-outline btn-sm d-btn-sm" style="margin-top:10px" onclick="dspRenderAnalise(true)">Tentar de novo</button></div>`;
      return;
    }
  }
  _dspPintarAnalise();
}

// Mesmo item, mesmo dia, lançado por caminhos diferentes sem ninguém confirmar
// que são dois. KDS×KDS e etiqueta×etiqueta são pizzas/etiquetas distintas.
function _dspDuplicados(entradas) {
  const sis = e => ['kds_pizza', 'etiqueta'].includes(e.ref) ? e.ref : null;
  const ord = [...entradas].sort((a, b) => _estMs(a.ts) - _estMs(b.ts)), pares = [];
  ord.forEach((b, j) => {
    if (b.ref === 'desp_outro' || b.ref === 'desp_visto') return;
    const dia = +_dspDiaOp(b.ts);
    for (let i = j - 1; i >= 0 && _estMs(ord[i].ts) >= dia; i--) {
      const a = ord[i];
      if (a.ref === 'desp_visto' || (sis(a) && sis(a) === sis(b)) || !_dspMesmo(a, b)) continue;
      pares.push({ a, b, manual: sis(b) ? a : b });
      break;
    }
  });
  return pares;
}

async function _dspSaoDiferentes(id) {
  const e = _dspDados?.entradas.find(x => x.id === id);
  if (!e || !temPerm('Desperdício: Análise')) return;
  const { error } = await _estSb().from('est_movimentacoes')
    .update({ ref_tipo: 'desp_visto', ref_id: String(e.id) }).in('id', e.movs.map(m => m.id));
  if (error) return toast('Não consegui salvar: ' + error.message, 'err');
  e.ref = 'desp_visto';
  _dspPintarAnalise();
}

function _dspPintarAnalise() {
  const el = document.getElementById('dspCorpo');
  if (!el || !_dspDados) return;
  const { entradas, fat } = _dspDados;
  const de = c => entradas.filter(e => e.classe === c), soma = l => l.reduce((s, e) => s + e.valor, 0);
  const desp = de('desperdicio'), cons = de('consumo');
  const lista = { desperdicio: desp, consumo: cons, tudo: entradas }[_dspVista];
  const total = soma(lista);
  const pct = v => fat > 0 ? (v / fat * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '% do faturamento' : '';
  const n = l => `${l.length} ${l.length === 1 ? 'lançamento' : 'lançamentos'}`;
  const kpi = (id, rot, l, cor) => `<button class="ds-kpi ds-kpi-btn${_dspVista === id ? ' dsp-kpi-on' : ''}" aria-pressed="${_dspVista === id}" onclick="_dspVista='${id}';_dspTodos=false;_dspPintarAnalise()">
    <div class="ds-kpi-l">${rot}</div><div class="ds-kpi-v" style="color:${cor}">${_estR(soma(l))}</div>
    <div class="ds-kpi-sub" style="color:var(--fg-muted)">${[pct(soma(l)), n(l)].filter(Boolean).join(' · ')}</div></button>`;

  const somarPor = chave => {
    const m = new Map();
    for (const e of lista) { const k = chave(e), r = m.get(k) || m.set(k, { k, v: 0, n: 0, q: 0, un: e.unid }).get(k); r.v += e.valor; r.n++; r.q += e.qtd; }
    return [...m.values()].sort((a, b) => b.v - a.v);
  };
  const barras = (tit, l, det = r => n({ length: r.n })) => `<div class="card d-card ds-card" style="margin-bottom:0"><div class="dsp-tit">${tit}</div><div style="padding-bottom:10px">
    ${l.map(r => `<div class="dsp-bar"><span>${_estEsc(r.k)} <small>${_estEsc(det(r))}</small></span><b>${_estR(r.v)}</b><i><em style="width:${l[0].v > 0 ? r.v / l[0].v * 100 : 0}%"></em></i></div>`).join('')}</div></div>`;

  const s = _per('desp'), dias = [];
  for (const d = _perIni(s.de); d <= s.ate; d.setDate(d.getDate() + 1)) dias.push(_perIsoLocal(d));
  const porDia = Object.fromEntries(dias.map(d => [d, 0]));
  lista.forEach(e => { const k = _perIsoLocal(new Date(e.ts)); if (k in porDia) porDia[k] += e.valor; });
  const maxDia = Math.max(...Object.values(porDia), 0.01);

  const dups = _dspDuplicados(entradas), x = _dspPodeExcluir(), linhas = _dspTodos ? lista : lista.slice(0, 50);
  const mot = e => (_dspVista === 'tudo' ? `${CLASSES_SAIDA[e.classe]} · ` : '') + _dspMotivo(e.tipo);

  el.innerHTML = `
    <div style="margin-bottom:16px">${_perRenderBar('desp', 'dspRenderAnalise')}</div>
    <div class="ds-stats dsp-kpis" style="margin-bottom:16px">
      ${kpi('desperdicio', 'Desperdício', desp, 'var(--danger-fg)')}
      ${kpi('consumo', 'Consumo interno', cons, 'var(--purple)')}
      ${kpi('tudo', 'Total de saídas sem venda', entradas, 'var(--text)')}
    </div>
    ${dups.length ? `<div class="dsp-dup"><div class="dsp-dup-t">${lc('alert-triangle', 16, 'currentColor')} ${dups.length === 1 ? '1 possível duplicado' : dups.length + ' possíveis duplicados'}</div>
      ${dups.map(p => `<div class="dsp-dup-ln"><div>${new Date(p.a.ts).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}: ${_dspFrase(p.a)} (${_estEsc(p.a.origem)})<br>${_dspFrase(p.b)} (${_estEsc(p.b.origem)})</div>
        <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="_dspSaoDiferentes('${p.manual.id}')">São diferentes</button>
        ${x ? `<button class="btn d-btn btn-outline btn-sm d-btn-sm" style="color:var(--danger-fg)" onclick="_dspExcluir('${p.manual.id}')">É o mesmo, excluir um</button>` : ''}</div>`).join('')}</div>` : ''}
    ${lista.length ? `
    <div class="dsp-an" style="--dsp-cor:${_dspVista === 'desperdicio' ? 'var(--danger-fg)' : 'var(--purple)'}">
      ${barras('Por motivo', somarPor(mot), r => total > 0 ? Math.round(r.v / total * 100) + '%' : '')}
      ${barras('Itens que mais pesam', somarPor(e => e.nome).slice(0, 8), r => `${_estQ(r.q)} ${r.un}`)}
      ${barras('De onde veio', somarPor(e => e.origem))}
      ${barras('Quem registrou', somarPor(e => e.quem))}
      ${dias.length > 1 ? `<div class="card d-card ds-card dsp-largo" style="margin-bottom:0"><div class="dsp-tit">Por dia</div><div class="dsp-dias">
        ${dias.map(d => `<div class="dsp-dia" title="${_estR(porDia[d])}"><b>${porDia[d] > 0 ? Math.round(porDia[d]).toLocaleString('pt-BR') : ''}</b><em style="height:${porDia[d] / maxDia * 72}%"></em>${new Date(d + 'T12:00:00').toLocaleDateString('pt-BR', dias.length <= 7 ? { weekday: 'short', day: '2-digit' } : { day: '2-digit', month: '2-digit' })}</div>`).join('')}</div></div>` : ''}
    </div>
    <div class="card d-card ds-card" style="margin-bottom:0"><div class="dsp-tit">Lançamentos</div><div style="overflow-x:auto"><table class="dsp-tab">
      <thead><tr><th>Quando</th><th>Item</th><th>Motivo</th><th>De onde veio</th><th>Quem</th><th class="n">Qtd.</th><th class="n">Custo</th>${x ? '<th></th>' : ''}</tr></thead>
      <tbody>${linhas.map(e => `<tr><td style="white-space:nowrap">${_estDH(e.ts)}</td><td><b>${_estEsc(e.nome)}</b>${e.obs ? `<small>${_estEsc(e.obs)}</small>` : ''}</td>
        <td>${_estEsc(mot(e))}</td><td>${_estEsc(e.origem)}</td><td>${_estEsc(e.quem)}</td><td class="n">${_estEsc(_dspQtd(e))}</td><td class="n"><b>${_estR(e.valor)}</b></td>${x ? `<td>${_dspBtnExcluir(e)}</td>` : ''}</tr>`).join('')}</tbody></table></div>
      ${lista.length > linhas.length ? `<div style="padding:12px;text-align:center;border-top:1px solid var(--border)"><button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" onclick="_dspTodos=true;_dspPintarAnalise()">Ver os ${lista.length} lançamentos</button></div>` : ''}</div>`
    : `<div class="card d-card ds-card"><div class="dsp-vazio" style="border:0">Nenhum lançamento neste período.</div></div>`}`;
}
