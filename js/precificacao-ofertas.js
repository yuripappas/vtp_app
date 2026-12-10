/**
 * VTP Compras — Vai Ter Pizza!
 * precificacao-ofertas.js — CMV › Precificação › subaba Combos e promoções.
 *
 * Uma oferta é um CONJUNTO DE PRODUTOS. Não existe "tipo" de promoção: cada
 * produto tem os seus sabores e o seu preço (cheio · % off · valor · grátis).
 * Combo, pizza em oferta e "compre esta, ganhe aquela" são a mesma coisa.
 *   • fechado=false → o cliente paga a soma dos produtos;
 *   • fechado=true  → um preço só pelo conjunto, "a partir de" (Cardápio Web):
 *     vale com o sabor mais barato e cada sabor soma o adicional dele.
 *
 * Custo: mesmo motor da subaba Pizzas (fichas do cadastro). Grande = base +
 * 2 meias; pequena = base + 1 meia. CMV verde até a meta (30%), amarelo até o
 * teto de promoção (35%), vermelho acima. Cashback conta como desconto.
 *
 * Storage (kv_store): vtp_precificacao_ofertas. As chaves antigas
 * vtp_precificacao_combos / _promos só são lidas para a conversão inicial.
 */

const _PC_DIAS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

// ── Base de custo/preço por sabor ─────────────────────────────────
function _pcCustoPizzaSabor(tamanho, opcaoId) {
  const o = opcoes.find(x => x.id === opcaoId);
  const meia = o ? _calcCustoFicha(o.fichaTecnica) : 0;
  return vendasCustoBase(tamanho) + meia * _vUnidadesInteira(tamanho);
}
// Preço avulso no site: o que está na subaba Pizzas (pizza inteira, 1 sabor).
// Inteira pode estar salva sem sabor 2 ou com sabor 2 = sabor 1.
function _pcPrecoSitePizza(tamanho, opcaoId) {
  const p = _pcProdutosSalvos().find(x => x.tipo === 'pizza' && x.tamanho === tamanho && x.sabor1Id === opcaoId && (!x.sabor2Id || x.sabor2Id === opcaoId));
  const v = p?.precoManual?.site;
  return v > 0 ? v : null;
}
function _pcPrecoSiteProduto(produtoId) {
  const p = _pcProdutosSalvos().find(x => x.tipo === 'produto' && x.produtoId === produtoId);
  const v = p?.precoManual?.site;
  return v > 0 ? v : null;
}
function _pcNomeSabor(id) { return _pcSaborNomeBase(opcoes.find(o => o.id === id)); }
function _pcNum(v) { const n = parseFloat((v + '').replace(',', '.')); return isNaN(n) ? null : n; }
function _pcHoje() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function _pcDataBr(iso) { return iso ? iso.split('-').reverse().slice(0, 2).join('/') : ''; }
// ── Modal genérico: escolher sabores permitidos ────────────────────
// ctx: { tamanho, selecionados:[ids], info(o) → html à direita, onSave(ids) }
let _pcSabCtx = null;
function _pcAbrirSabores(ctx) {
  _pcSabCtx = { ...ctx, sel: new Set(ctx.selecionados || []) };
  const ov = document.createElement('div'); ov.id = 'pcModalSabores'; ov.className = 'overlay open';
  ov.innerHTML = _pcSaboresHtml();
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
function _pcSabToggle(id) { const s = _pcSabCtx.sel; s.has(id) ? s.delete(id) : s.add(id); _pcSabRefresh(); }
function _pcSabMarcar(cat) {
  const ids = opcoes.filter(o => o.active !== false && (cat === 'todas' || o.categoria === cat)).map(o => o.id);
  if (cat === 'nenhum') _pcSabCtx.sel.clear(); else ids.forEach(id => _pcSabCtx.sel.add(id));
  _pcSabRefresh();
}
function _pcSabRefresh() { const ov = document.getElementById('pcModalSabores'); if (ov) ov.innerHTML = _pcSaboresHtml(); }
function _pcSabSalvar(btn) {
  const ids = [..._pcSabCtx.sel];
  if (!ids.length) { toast('Escolha pelo menos um sabor', 'err'); return; }
  btn.closest('.overlay').remove();
  _pcSabCtx.onSave(ids);
}
function _pcSaboresHtml() {
  const c = _pcSabCtx;
  const lista = opcoes.filter(o => o.active !== false || c.sel.has(o.id))
    .map(o => ({ o, custo: _pcCustoPizzaSabor(c.tamanho, o.id) }))
    .sort((a, b) => b.custo - a.custo);
  const grupo = (cat, titulo) => {
    const itens = lista.filter(x => x.o.categoria === cat);
    if (!itens.length) return '';
    return `<div style="font-size:var(--text-2xs);font-weight:700;color:var(--muted);margin:12px 0 4px">${titulo} · do mais caro ao mais barato</div>
      ${itens.map(({ o, custo }) => `<label style="display:flex;align-items:center;gap:10px;padding:6px 4px;border-bottom:1px solid var(--border);cursor:pointer;font-size:var(--text-sm)">
        <input type="checkbox" ${c.sel.has(o.id) ? 'checked' : ''} onchange="_pcSabToggle(${o.id})">
        <span style="flex:1">${_pcEsc(_pcSaborNomeBase(o))}${o.fichaTecnica?.ingredientes?.length ? '' : ' <span style="color:var(--warning-fg);font-size:var(--text-2xs)">sem ficha</span>'}</span>
        <span style="color:var(--muted);font-size:var(--text-xs)">custo R$ ${fmt(custo)}</span>
        ${c.info ? `<span style="min-width:64px;text-align:right">${c.info(o)}</span>` : ''}
      </label>`).join('')}`;
  };
  return `<div class="modal" style="width:520px;max-width:94vw;max-height:86vh;display:flex;flex-direction:column;padding:22px" onclick="event.stopPropagation()">
    <div style="font-size:var(--text-md);font-weight:700">Sabores permitidos · pizza ${c.tamanho}</div>
    <div style="font-size:var(--text-xs);color:var(--muted);margin:4px 0 10px">Marque os sabores que o cliente pode pedir neste produto.</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap">
      <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcSabMarcar('salgada')">+ Todas salgadas</button>
      <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcSabMarcar('doce')">+ Todas doces</button>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcSabMarcar('nenhum')">Limpar</button>
      <span style="margin-left:auto;font-size:var(--text-xs);color:var(--muted);align-self:center">${c.sel.size} marcado${c.sel.size === 1 ? '' : 's'}</span>
    </div>
    <div style="overflow-y:auto;flex:1;margin-top:4px">${grupo('salgada', 'Salgadas')}${grupo('doce', 'Doces')}</div>
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px">
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="this.closest('.overlay').remove()">Cancelar</button>
      <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_pcSabSalvar(this)">Aplicar</button>
    </div>
  </div>`;
}

// ══════════════════════════════════════════════════════════════
// DADOS
// ══════════════════════════════════════════════════════════════
function _pcOfConverter(combos, promos) {
  const cheio = () => ({ modo: 'cheio', valor: 0 });
  const deCombos = combos.map(c => ({
    id: c.id, nome: c.nome, fechado: true, precoFechado: c.precoSite || 0, cashback: 0,
    itens: (c.itens || []).map(it => ({ ...it, preco: cheio() })),
    dias: [], inicio: '', fim: '', pausada: false, plataformas: true, precoManual: c.precoManual || {},
  }));
  const dePromos = promos.map(p => {
    const pz = (qtd, preco) => ({ tipo: 'pizza', tamanho: p.tamanho, sabores: [...(p.sabores || [])], qtd, preco });
    const itens = p.tipo === 'preco_fixo' ? [pz(1, { modo: 'valor', valor: p.valor || 0, adicional: true })]
      : p.tipo === 'desconto' ? [pz(1, { modo: 'desconto', valor: p.valor || 0 })]
      : p.tipo === 'leve_pague' ? [pz(p.pague || 1, cheio()), pz(Math.max(1, (p.leve || 2) - (p.pague || 1)), { modo: 'gratis', valor: 0 })]
      : [pz(1, cheio())];
    return {
      id: p.id, nome: p.nome, fechado: false, precoFechado: 0, cashback: p.tipo === 'cashback' ? p.valor || 0 : 0, itens,
      dias: p.dias || [], inicio: p.inicio || '', fim: p.fim || '', pausada: !!p.pausada, plataformas: false, precoManual: {},
    };
  });
  return [...deCombos, ...dePromos];
}
function _pcOfertas() {
  const v = db._get('vtp_precificacao_ofertas', null);
  return Array.isArray(v) ? v : _pcOfConverter(db._get('vtp_precificacao_combos', []), db._get('vtp_precificacao_promos', []));
}
function _pcSalvarOfertas(arr) { db._set('vtp_precificacao_ofertas', arr); }

// ══════════════════════════════════════════════════════════════
// CONTA
// ══════════════════════════════════════════════════════════════
// Um produto da oferta → lista de escolhas do cliente, cada uma com
// { nome, custo, cheio (preço no site), sai (o que paga na oferta) }.
// A primeira é a mais barata ("a partir de").
function _pcOfItem(it, fechado) {
  const qtd = Math.max(1, +it.qtd || 1);
  const pr = it.preco || { modo: 'cheio' }, v = +pr.valor || 0;
  let todos;
  if (it.tipo === 'produto') {
    const existe = it.produtoId && (produtos.some(x => x.id === it.produtoId) || items.some(x => x.id === it.produtoId));
    todos = existe ? [{ id: null, nome: _pcNomeProduto({ tipo: 'produto', produtoId: it.produtoId }), custo: _pcCustoProduto({ tipo: 'produto', produtoId: it.produtoId }), cheio: _pcPrecoSiteProduto(it.produtoId) }] : [];
  } else {
    todos = (it.sabores || []).filter(id => opcoes.some(o => o.id === id))
      .map(id => ({ id, nome: _pcNomeSabor(id), custo: _pcCustoPizzaSabor(it.tamanho, id), cheio: _pcPrecoSitePizza(it.tamanho, id) }));
  }
  const menor = todos.reduce((m, s) => s.cheio != null && (m == null || s.cheio < m) ? s.cheio : m, null);
  todos.forEach(s => {
    const adicional = s.cheio != null ? s.cheio - menor : null;
    if (fechado) s.sai = it.tipo === 'produto' ? 0 : adicional;
    else if (pr.modo === 'gratis') s.sai = 0;
    else if (pr.modo === 'valor') s.sai = !(v > 0) ? null : pr.adicional && it.tipo === 'pizza' ? (adicional == null ? null : v + adicional) : v;
    else if (pr.modo === 'desconto') s.sai = s.cheio != null ? s.cheio * (1 - Math.min(100, v) / 100) : null;
    else s.sai = s.cheio;
  });
  const esc = todos.filter(s => s.sai != null).sort((a, b) => a.sai - b.sai || (a.cheio ?? 1e9) - (b.cheio ?? 1e9) || a.custo - b.custo);
  return { tipo: it.tipo, qtd, escolhas: esc, base: esc[0] || null, semPreco: todos.filter(s => s.sai == null), total: todos.length };
}
// Maior/menor CMV possível escolhendo um sabor por produto (Dinkelbach).
function _pcOfExtremo(itens, P0, f, sinal) {
  let esc = itens.map(g => g.escolhas[0]);
  const ratio = e => itens.reduce((s, g, i) => s + g.qtd * e[i].custo, 0) / ((P0 + itens.reduce((s, g, i) => s + g.qtd * e[i].sai, 0)) * f);
  let lam = ratio(esc);
  if (!isFinite(lam)) return null;
  for (let k = 0; k < 40; k++) {
    esc = itens.map(g => g.escolhas.reduce((a, b) => sinal * (b.custo - lam * f * b.sai) > sinal * (a.custo - lam * f * a.sai) ? b : a));
    const n = ratio(esc);
    if (!isFinite(n)) return null;
    const fim = Math.abs(n - lam) < 1e-10; lam = n; if (fim) break;
  }
  return { cmv: lam * 100, sabores: esc.filter((s, i) => itens[i].escolhas.length > 1).map(s => s.nome) };
}
function _pcOfCalc(o, cfg) {
  const teto = _pcTetoPromo(cfg) / 100;
  const itens = (o.itens || []).map(it => _pcOfItem(it, o.fechado));
  const ok = itens.filter(x => x.base);
  const f = 1 - Math.min(99, Math.max(0, +o.cashback || 0)) / 100;
  const P0 = o.fechado ? +o.precoFechado || 0 : 0;
  const soma = (campo) => ok.reduce((s, x) => s + x.base[campo] * x.qtd, 0);
  const preco = o.fechado && !(P0 > 0) ? 0 : P0 + soma('sai');
  const precoMax = preco ? P0 + ok.reduce((s, x) => s + x.escolhas[x.escolhas.length - 1].sai * x.qtd, 0) : 0;
  const custo = soma('custo');
  const faltaCheio = ok.some(x => x.base.cheio == null);
  const avulso = ok.length && !faltaCheio ? soma('cheio') : null;
  const completo = itens.length > 0 && ok.length === itens.length;
  const r = { itens, completo, preco, precoMax, custo, avulso, f, max: null, min: null, plats: {} };
  if (ok.length && preco > 0) {
    r.max = _pcOfExtremo(ok, P0, f, 1); r.min = _pcOfExtremo(ok, P0, f, -1);
    r.mcMin = P0 * f + ok.reduce((s, x) => s + x.qtd * Math.min(...x.escolhas.map(e => e.sai * f - e.custo)), 0);
    r.mcMax = P0 * f + ok.reduce((s, x) => s + x.qtd * Math.max(...x.escolhas.map(e => e.sai * f - e.custo)), 0);
    // Quanto falta cobrar para a pior escolha caber no teto.
    r.falta = Math.max(0, (ok.reduce((s, x) => s + x.qtd * Math.max(...x.escolhas.map(e => e.custo / teto - e.sai * f)), 0) - P0 * f) / f);
  }
  for (const plat of cfg.plataformas) {
    const t = _pcTotalPlataforma(plat), calc = t < 100 ? preco / (1 - t / 100) : 0, manual = o.precoManual?.[plat.id];
    r.plats[plat.id] = { preco: manual != null ? manual : calc, manual: manual != null, diferenca: (manual != null ? manual : calc) - calc };
  }
  return r;
}
// A oferta com a escolha s no produto i (os demais no "a partir de").
function _pcOfCom(r, i, s) {
  const it = r.itens[i];
  if (!it.base || !r.preco) return null;
  const preco = r.preco + (s.sai - it.base.sai) * it.qtd, custo = r.custo + (s.custo - it.base.custo) * it.qtd;
  if (!(preco > 0)) return null;
  return { preco, cmv: custo / (preco * r.f) * 100, mc: preco * r.f - custo };
}
function _pcOfStatus(o) {
  const hoje = _pcHoje();
  if (o.pausada) return { id: 'pausada', label: 'Pausada', cls: 'd-badge-ghost' };
  if (o.fim && hoje > o.fim) return { id: 'encerrada', label: 'Encerrada', cls: 'd-badge-ghost' };
  if (o.inicio && hoje < o.inicio) return { id: 'agendada', label: 'Agendada', cls: 'b-blue d-badge-info' };
  return { id: 'ativa', label: 'Ativa', cls: 'b-green d-badge-success' };
}
function _pcOfQuando(o) {
  const dias = o.dias?.length ? o.dias.map(d => _PC_DIAS[d]).join(', ') : '';
  const per = o.fim ? `${o.inicio ? _pcDataBr(o.inicio) + ' ' : ''}até ${_pcDataBr(o.fim)}` : o.inicio ? `desde ${_pcDataBr(o.inicio)}` : '';
  return [dias, per].filter(Boolean).join(' · ');
}
function _pcOfNomeItem(it) {
  return it.tipo === 'pizza' ? `Pizza ${it.tamanho}` : it.produtoId ? _pcNomeProduto({ tipo: 'produto', produtoId: it.produtoId }) : 'Produto a escolher';
}
function _pcOfResumo(o) {
  return (o.itens || []).map(it => {
    const p = it.preco || {}, q = it.qtd || 1;
    const t = o.fechado || !p.modo || p.modo === 'cheio' ? '' : p.modo === 'gratis' ? ' grátis' : p.modo === 'desconto' ? ` −${+p.valor || 0}%` : p.valor ? ` por R$ ${fmt(+p.valor)}` : '';
    return `${q > 1 ? q + '× ' : ''}${_pcOfNomeItem(it)}${t}`;
  }).join(' + ');
}
function _pcOfFaixa(r, cfg) {
  if (!r.max || !r.min) return '<span style="color:var(--muted)">—</span>';
  const meta = cfg.metaCmvSite, teto = _pcTetoPromo(cfg), x = r.max.cmv;
  const cls = x <= meta ? 'b-green d-badge-success' : x <= teto ? 'b-orange d-badge-warning' : 'b-red d-badge-error';
  const txt = x - r.min.cmv < 0.05 ? `${fmt(x)}%` : `${fmt(r.min.cmv)}% a ${fmt(x)}%`;
  return `<span class="badge d-badge d-badge-soft d-badge-sm ${cls}" style="font-variant-numeric:tabular-nums;white-space:nowrap">${txt}</span>`;
}

// ══════════════════════════════════════════════════════════════
// AÇÕES
// ══════════════════════════════════════════════════════════════
let _pcOfSel = null;
const _pcOfExp = new Set();      // produtos com a lista de sabores aberta ("id:i")
const _pcOfAgenda = new Set();   // ofertas com o "dias e período" aberto

function _pcOfMut(id, fn) {
  const arr = _pcOfertas(), o = arr.find(x => x.id === id); if (!o) return;
  fn(o); _pcSalvarOfertas(arr); renderVendasPrecos();
}
function _pcOfNova() {
  const arr = _pcOfertas();
  const o = { id: Date.now(), nome: 'Nova oferta', itens: [], fechado: false, precoFechado: 0, cashback: 0, dias: [], inicio: '', fim: '', pausada: false, plataformas: false, precoManual: {} };
  arr.push(o); _pcSalvarOfertas(arr); _pcOfSel = o.id; renderVendasPrecos();
  const n = document.getElementById('pcOfNome'); if (n) { n.focus(); n.select(); }
}
function _pcOfSelecionar(id) { _pcOfSel = id; renderVendasPrecos(); }
function _pcOfDuplicar(id) {
  const arr = _pcOfertas(), o = arr.find(x => x.id === id); if (!o) return;
  const n = JSON.parse(JSON.stringify(o)); n.id = Date.now(); n.nome = o.nome + ' (cópia)'; n.pausada = true;
  arr.push(n); _pcSalvarOfertas(arr); _pcOfSel = n.id; renderVendasPrecos();
}
function _pcOfRemover(id) {
  if (!confirm('Excluir esta oferta?')) return;
  _pcSalvarOfertas(_pcOfertas().filter(x => x.id !== id)); if (_pcOfSel === id) _pcOfSel = null; renderVendasPrecos();
}
function _pcOfSet(id, campo, v) {
  _pcOfMut(id, o => {
    if (campo === 'nome') o.nome = v.trim() || 'Oferta sem nome';
    else if (campo === 'precoFechado') o.precoFechado = Math.max(0, _pcNum(v) || 0);
    else if (campo === 'cashback') o.cashback = Math.min(99, Math.max(0, _pcNum(v) || 0));
    else o[campo] = v;
  });
}
// Soma ↔ preço fechado. Ao fechar, parte do preço que a soma já dava.
function _pcOfModo(id, modo) {
  _pcOfMut(id, o => {
    const fechar = modo === 'fechado'; if (fechar === !!o.fechado) return;
    if (fechar && !(o.precoFechado > 0)) o.precoFechado = +_pcOfCalc(o, _pcConfig()).preco.toFixed(2);
    o.fechado = fechar;
  });
}
function _pcOfSetPlat(id, plat, v) {
  _pcOfMut(id, o => { o.precoManual = o.precoManual || {}; const n = _pcNum(v); if (v === '' || n == null) delete o.precoManual[plat]; else o.precoManual[plat] = n; });
}
function _pcOfDia(id, d) { _pcOfMut(id, o => { const s = new Set(o.dias || []); s.has(d) ? s.delete(d) : s.add(d); o.dias = [...s].sort(); }); }
function _pcOfSetAgenda(id, v) {
  if (v === 'dias') { _pcOfAgenda.add(id); renderVendasPrecos(); return; }
  _pcOfAgenda.delete(id); _pcOfMut(id, o => { o.dias = []; o.inicio = ''; o.fim = ''; });
}
function _pcOfAdd(id, tipo) {
  _pcOfMut(id, o => o.itens.push(tipo === 'produto'
    ? { tipo: 'produto', produtoId: null, qtd: 1, preco: { modo: 'cheio', valor: 0 } }
    : { tipo: 'pizza', tamanho: tipo, sabores: [], qtd: 1, preco: { modo: 'cheio', valor: 0 } }));
}
function _pcOfTirar(id, i) { _pcOfExp.clear(); _pcOfMut(id, o => o.itens.splice(i, 1)); }
function _pcOfCopiarItem(id, i) { _pcOfExp.clear(); _pcOfMut(id, o => o.itens.splice(i + 1, 0, JSON.parse(JSON.stringify(o.itens[i])))); }
function _pcOfSetItem(id, i, campo, v) {
  _pcOfMut(id, o => {
    const it = o.itens[i]; if (!it) return;
    it.preco = it.preco || { modo: 'cheio', valor: 0 };
    if (campo === 'qtd') it.qtd = Math.max(1, parseInt(v) || 1);
    else if (campo === 'produtoId') it.produtoId = parseInt(v) || null;
    else if (campo === 'tamanho') it.tamanho = v;
    else if (campo === 'valor') it.preco.valor = Math.max(0, _pcNum(v) || 0);
    else if (campo === 'adicional') it.preco.adicional = !!v;
    else if (campo === 'modo' && v !== it.preco.modo) {
      const base = _pcOfItem(it, false).base; // parte do preço atual em vez de campo vazio
      const cheio = base?.cheio;
      it.preco = v === 'valor' ? { modo: v, valor: cheio || 0, adicional: true } : { modo: v, valor: v === 'desconto' ? 20 : 0 };
    }
  });
}
function _pcOfAbrirItem(k) { _pcOfExp.has(k) ? _pcOfExp.delete(k) : _pcOfExp.add(k); renderVendasPrecos(); }
function _pcOfTirarSabor(id, i, sid) { _pcOfMut(id, o => { const it = o.itens[i]; it.sabores = it.sabores.filter(x => x !== sid); }); }
function _pcOfTirarEstouro(id, i) {
  const cfg = _pcConfig(), o = _pcOfertas().find(x => x.id === id); if (!o) return;
  const r = _pcOfCalc(o, cfg), teto = _pcTetoPromo(cfg);
  const fora = new Set(r.itens[i].escolhas.filter(s => (_pcOfCom(r, i, s)?.cmv || 0) > teto).map(s => s.id));
  _pcOfMut(id, x => { x.itens[i].sabores = x.itens[i].sabores.filter(s => !fora.has(s)); });
  toast(`${fora.size} sabor${fora.size === 1 ? '' : 'es'} fora da oferta`, 'ok');
}
function _pcOfSabores(id, i) {
  const cfg = _pcConfig(), o = _pcOfertas().find(x => x.id === id), it = o?.itens[i]; if (!it) return;
  _pcAbrirSabores({
    tamanho: it.tamanho, selecionados: it.sabores,
    info: s => { const p = _pcPrecoSitePizza(it.tamanho, s.id); return p == null ? '<span style="font-size:var(--text-2xs);color:var(--warning-fg)">sem preço</span>' : `<b style="font-size:var(--text-xs)">R$ ${fmt(p)}</b>`; },
    onSave: ids => _pcOfMut(id, x => { x.itens[i].sabores = ids; }),
  });
}

// ══════════════════════════════════════════════════════════════
// TELA
// ══════════════════════════════════════════════════════════════
function _pcOfTabela(o, r, i, cfg) {
  const info = r.itens[i], id = o.id, meta = cfg.metaCmvSite, teto = _pcTetoPromo(cfg), q = info.qtd;
  const th = (t, dir = 'right', tip = '') => `<th style="text-align:${dir};padding:6px 10px;font-weight:700"${tip ? ` title="${tip}"` : ''}>${t}</th>`;
  const td = (t, st = '') => `<td style="text-align:right;padding:6px 10px;${st}">${t}</td>`;
  const tirar = s => `<td style="padding:2px 6px;text-align:right"><button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfTirarSabor(${id},${i},${s.id})" aria-label="Tirar ${_pcEsc(s.nome)}" title="Tirar este sabor">${lc('x', 12, 'currentColor')}</button></td>`;
  return `<div style="margin-top:10px;border:1px solid var(--border);border-radius:var(--radius-field);overflow:auto;max-height:340px">
    <table style="width:100%;border-collapse:collapse;font-size:var(--text-xs);white-space:nowrap">
      <thead><tr style="background:var(--surface2);color:var(--muted)">${th('Sabor', 'left')}${th('No site')}${th(o.fechado ? 'Adicional' : 'Na oferta')}${th('Custo')}${th('Cliente paga', 'right', 'Total da oferta com este sabor, e os outros produtos no mais barato')}${th('CMV da oferta')}${th('Margem de contribuição', 'right', 'O que o cliente paga − cashback − custo de todos os produtos')}<th></th></tr></thead>
      <tbody>${info.escolhas.map(s => {
        const c = _pcOfCom(r, i, s);
        return `<tr style="border-top:1px solid var(--border)"><td style="padding:6px 10px">${_pcEsc(s.nome)}</td>
          ${td(s.cheio != null ? 'R$ ' + fmt(s.cheio) : '—', 'color:var(--muted)')}
          ${td(o.fechado ? (s.sai > 0 ? '+R$ ' + fmt(s.sai * q) : '—') : s.sai === 0 ? 'Grátis' : 'R$ ' + fmt(s.sai))}
          ${td('R$ ' + fmt(s.custo), 'color:var(--muted)')}
          ${td(c ? 'R$ ' + fmt(c.preco) : '—', 'font-weight:600')}
          ${td(c ? _pcPillCmv(c.cmv, meta, teto) : '—')}
          ${td(c ? `<b style="color:${c.mc < 0 ? 'var(--danger-fg)' : 'inherit'}">R$ ${fmt(c.mc)}</b>` : '—')}${tirar(s)}</tr>`;
      }).join('')}${info.semPreco.map(s => `<tr style="border-top:1px solid var(--border)"><td style="padding:6px 10px;color:var(--muted)">${_pcEsc(s.nome)}</td><td colspan="6" style="padding:6px 10px;text-align:right;color:var(--warning-fg)">sem preço na subaba Pizzas · fora da conta</td>${tirar(s)}</tr>`).join('')}</tbody>
    </table></div>`;
}

function _pcOfItemHtml(o, r, i, cfg) {
  const it = o.itens[i], info = r.itens[i], id = o.id, pz = it.tipo === 'pizza', p = it.preco || { modo: 'cheio' };
  const teto = _pcTetoPromo(cfg), k = `${id}:${i}`, aberto = _pcOfExp.has(k), q = info.qtd;
  const aviso = t => `<div style="font-size:var(--text-xs);color:var(--warning-fg);margin-top:6px">${t}</div>`;
  const faixa = campo => { const v = info.escolhas.map(s => s[campo]).filter(x => x != null); if (!v.length) return null; const a = Math.min(...v) * q, b = Math.max(...v) * q; return b - a < 0.005 ? `R$ ${fmt(a)}` : `R$ ${fmt(a)} a ${fmt(b)}`; };
  const cheio = faixa('cheio'), sai = faixa('sai');

  const oque = pz
    ? `<select class="inp d-select" aria-label="Tamanho da pizza" style="width:auto;padding:5px 28px 5px 10px;font-weight:700" onchange="_pcOfSetItem(${id},${i},'tamanho',this.value)">
         <option value="grande"${it.tamanho === 'grande' ? ' selected' : ''}>Pizza grande</option><option value="pequena"${it.tamanho === 'pequena' ? ' selected' : ''}>Pizza pequena</option></select>
       <button class="btn d-btn btn-sm d-btn-sm ${info.total ? 'btn-outline' : 'btn-primary d-btn-primary'}" onclick="_pcOfSabores(${id},${i})">${lc('list', 13, 'currentColor')} ${info.total ? `${info.total} sabor${info.total === 1 ? '' : 'es'}` : 'Escolher sabores'}</button>`
    : `<select class="inp d-select" aria-label="Produto" style="flex:1;min-width:180px;max-width:320px;padding:5px 28px 5px 10px;font-weight:700" onchange="_pcOfSetItem(${id},${i},'produtoId',this.value)">${_pcProdutoOptions(it.produtoId)}</select>`;

  const nomes = pz && info.escolhas.length ? (() => {
    const n = info.escolhas.map(s => s.nome);
    return `<div style="font-size:var(--text-xs);color:var(--muted);margin-top:6px">${_pcEsc(n.slice(0, 4).join(', '))}${n.length > 4 ? ` e mais ${n.length - 4}` : ''}</div>`;
  })() : '';

  const modo = p.modo || 'cheio';
  const campo = modo === 'desconto' || modo === 'valor'
    ? `<span style="display:inline-flex;align-items:center;gap:5px;font-size:var(--text-sm)">${modo === 'valor' ? 'R$' : ''}<input type="number" min="0" step="${modo === 'valor' ? '0.5' : '1'}" class="inp d-input" aria-label="${modo === 'valor' ? 'Preço na oferta' : 'Desconto em %'}" value="${p.valor ? (modo === 'valor' ? (+p.valor).toFixed(2) : p.valor) : ''}" onchange="_pcOfSetItem(${id},${i},'valor',this.value)" style="width:${modo === 'valor' ? 108 : 78}px;text-align:right;font-weight:700;padding:5px 8px">${modo === 'desconto' ? '%' : ''}</span>` : '';
  const adic = modo === 'valor' && pz && info.total > 1
    ? `<label style="display:inline-flex;align-items:center;gap:6px;font-size:var(--text-xs);cursor:pointer"><input type="checkbox" ${p.adicional ? 'checked' : ''} onchange="_pcOfSetItem(${id},${i},'adicional',this.checked)"> sabor mais caro paga a diferença</label>` : '';
  const precoHtml = o.fechado ? '' : `<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:10px">
      <span style="display:inline-flex;gap:3px;background:var(--surface2);border-radius:var(--radius-field);padding:3px;flex-wrap:wrap">${[['cheio', 'Preço cheio'], ['desconto', 'Desconto'], ['valor', 'Outro valor'], ['gratis', 'Grátis']].map(([m, t]) => `<button type="button" aria-pressed="${modo === m}" class="btn d-btn btn-xs d-btn-xs ${modo === m ? 'btn-primary d-btn-primary' : 'btn-ghost d-btn-ghost'}" onclick="_pcOfSetItem(${id},${i},'modo','${m}')">${t}</button>`).join('')}</span>${campo}${adic}</div>`;

  const riscado = cheio && cheio !== sai ? `<s style="color:var(--muted);font-weight:400;font-size:var(--text-xs)">${cheio}</s> ` : '';
  const valor = o.fechado ? (cheio ? `<span style="color:var(--muted);font-size:var(--text-xs)">avulso ${cheio}</span>` : '')
    : sai ? `${riscado}<b>${modo === 'gratis' ? '<span style="color:var(--success-fg)">Grátis</span>' : sai}</b>` : '';
  const custo = faixa('custo');

  const cmvs = info.escolhas.map(s => _pcOfCom(r, i, s)?.cmv).filter(x => x != null);
  const fora = cmvs.filter(x => x > teto).length;
  const rodape = pz && info.total ? `<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:8px">
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" aria-expanded="${aberto}" onclick="_pcOfAbrirItem('${k}')">${lc(aberto ? 'chevron-up' : 'chevron-down', 12, 'currentColor')} ${aberto ? 'Fechar' : 'Ver'} sabor a sabor</button>
      ${fora && fora < cmvs.length ? `<button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcOfTirarEstouro(${id},${i})">Tirar ${fora} que passa${fora === 1 ? '' : 'm'} de ${fmt(teto)}%</button>` : ''}
    </div>` : '';

  return `<div style="border:1px solid var(--border);border-radius:var(--radius-box,12px);padding:12px 14px">
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
      <span style="display:inline-flex;align-items:center;gap:4px"><input type="number" min="1" class="inp d-input" aria-label="Quantidade" value="${q}" onchange="_pcOfSetItem(${id},${i},'qtd',this.value)" style="width:54px;text-align:center;padding:5px"><span style="color:var(--muted)">×</span></span>
      ${oque}
      <span style="margin-left:auto;display:flex;align-items:center;gap:8px">
        <span style="text-align:right;font-size:var(--text-sm);line-height:1.4">${valor}${custo ? `<div style="font-size:var(--text-2xs);color:var(--muted)">custo ${custo}</div>` : ''}</span>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfCopiarItem(${id},${i})" aria-label="Repetir produto" title="Repetir este produto">${lc('copy', 13, 'currentColor')}</button>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfTirar(${id},${i})" aria-label="Tirar da oferta" title="Tirar da oferta">${lc('trash-2', 13, 'currentColor')}</button>
      </span>
    </div>
    ${nomes}${precoHtml}
    ${pz && !info.total ? aviso('Escolha os sabores que o cliente pode pedir.') : !pz && !info.total ? aviso('Escolha o produto.')
      : info.semPreco.length ? aviso(modo === 'valor' && !(p.valor > 0) && !o.fechado ? 'Preencha o valor deste produto.' : pz ? `${info.semPreco.length} sabor${info.semPreco.length === 1 ? '' : 'es'} sem preço na subaba Pizzas, fora da conta.` : 'Sem preço na subaba Pizzas. Use "Outro valor" ou cadastre o preço lá.') : ''}
    ${rodape}${aberto && pz && info.total ? _pcOfTabela(o, r, i, cfg) : ''}
  </div>`;
}

function _pcOfEditor(o, cfg) {
  const id = o.id, r = _pcOfCalc(o, cfg), teto = _pcTetoPromo(cfg), st = _pcOfStatus(o);
  const tit = t => `<div style="font-size:var(--text-sm);font-weight:700;margin:20px 0 8px">${t}</div>`;
  const seg = (atual, fn, opts) => `<span style="display:inline-flex;gap:3px;background:var(--surface2);border-radius:var(--radius-field);padding:3px;flex-wrap:wrap">${opts.map(([v, t]) => `<button type="button" aria-pressed="${atual === v}" class="btn d-btn btn-xs d-btn-xs ${atual === v ? 'btn-primary d-btn-primary' : 'btn-ghost d-btn-ghost'}" onclick="${fn}(${id},'${v}')">${t}</button>`).join('')}</span>`;
  const add = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
      ${[['grande', 'pizza', 'Pizza grande'], ['pequena', 'pizza', 'Pizza pequena'], ['produto', 'package', 'Bebida ou outro']].map(([t, ic, n]) => `<button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="_pcOfAdd(${id},'${t}')">${lc(ic, 13, 'currentColor')} + ${n}</button>`).join('')}</div>`;

  const topo = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
      <input id="pcOfNome" class="inp d-input" aria-label="Nome da oferta" value="${_pcEsc(o.nome)}" onchange="_pcOfSet(${id},'nome',this.value)" style="flex:1;min-width:180px;font-size:var(--text-md);font-weight:700;padding:6px 10px">
      <span class="badge d-badge d-badge-soft d-badge-sm ${st.cls}">${st.label}</span>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfSet(${id},'pausada',${!o.pausada})">${lc(o.pausada ? 'play-circle' : 'pause-circle', 13, 'currentColor')} ${o.pausada ? 'Ativar' : 'Pausar'}</button>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfDuplicar(${id})" aria-label="Duplicar oferta" title="Duplicar">${lc('copy', 13, 'currentColor')}</button>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfRemover(${id})" aria-label="Excluir oferta" title="Excluir">${lc('trash-2', 13, 'currentColor')}</button>
    </div>`;

  const produtosHtml = `${tit('O que vem na oferta')}
    ${o.itens.length ? `<div style="display:flex;flex-direction:column;gap:10px">${o.itens.map((_, i) => _pcOfItemHtml(o, r, i, cfg)).join('')}</div>`
      : `<div style="font-size:var(--text-sm);color:var(--muted)">Adicione o primeiro produto. Depois escolha os sabores e quanto o cliente paga por ele.</div>`}${add}`;
  if (!o.itens.length) return `<div class="card d-card ds-card" style="padding:16px 18px">${topo}${produtosHtml}</div>`;

  // ── Resultado ──
  const eco = r.avulso && r.preco && r.completo ? r.avulso - r.preco : null;
  const kpi = (l, v, s) => `<div style="flex:1;min-width:140px"><div style="font-size:var(--text-xs);color:var(--muted)">${l}</div><div style="font-size:var(--text-lg,18px);font-weight:700;margin:2px 0;font-variant-numeric:tabular-nums">${v}</div><div style="font-size:var(--text-xs);color:var(--muted)">${s}</div></div>`;
  const paga = o.fechado
    ? `<span style="display:inline-flex;align-items:center;gap:5px">R$ <input type="number" min="0" step="0.5" class="inp d-input" aria-label="Preço fechado da oferta" value="${o.precoFechado ? (+o.precoFechado).toFixed(2) : ''}" placeholder="0,00" onchange="_pcOfSet(${id},'precoFechado',this.value)" style="width:120px;text-align:right;font-weight:700;padding:5px 8px"></span>`
    : r.preco ? `R$ ${fmt(r.preco)}` : '—';
  const pagaSub = r.preco && r.precoMax - r.preco > 0.005 ? `até R$ ${fmt(r.precoMax)} com os sabores mais caros` : o.fechado ? 'preço do conjunto no site' : 'soma dos produtos';
  const mcTxt = r.max ? (r.mcMax - r.mcMin < 0.005 ? `R$ ${fmt(r.mcMin)}` : `R$ ${fmt(r.mcMin)} a ${fmt(r.mcMax)}`) : '—';
  const estoura = r.max && r.max.cmv > teto;
  const alerta = !r.completo ? `<div style="margin-top:12px;font-size:var(--text-sm);color:var(--warning-fg)">Conta parcial: falta completar ${r.itens.filter(x => !x.base).length === 1 ? 'um produto' : 'alguns produtos'} acima.</div>`
    : estoura ? `<div style="margin-top:12px;padding:10px 12px;border-radius:var(--radius-field);background:var(--danger-bg);font-size:var(--text-sm)">Passa do teto de ${fmt(teto)}%${r.max.sabores.length ? ` com <b>${_pcEsc(r.max.sabores.join(' + '))}</b>` : ''}. Para caber, cobre <b>R$ ${fmt(r.falta)}</b> a mais${r.itens.some(x => x.escolhas.length > 1) ? ' ou tire os sabores mais caros' : ''}.</div>` : '';
  const resultado = `${tit('Quanto o cliente paga')}
    <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-bottom:10px">${seg(o.fechado ? 'fechado' : 'soma', '_pcOfModo', [['soma', 'Soma dos produtos'], ['fechado', 'Preço fechado']])}
      ${o.fechado ? '<span style="font-size:var(--text-xs);color:var(--muted)">vale com o sabor mais barato; os outros somam a diferença</span>' : ''}
      <label style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:var(--text-xs);color:var(--muted)">Cashback <input type="number" min="0" step="0.5" class="inp d-input" value="${o.cashback || ''}" placeholder="0" onchange="_pcOfSet(${id},'cashback',this.value)" style="width:74px;text-align:right;padding:4px 8px"> %</label></div>
    <div style="display:flex;gap:16px;flex-wrap:wrap;padding:14px 16px;border-radius:var(--radius-field);background:var(--surface2)">
      ${kpi(r.precoMax - r.preco > 0.005 ? 'Cliente paga a partir de' : 'Cliente paga', paga, pagaSub)}
      ${kpi('Separado, no site', r.avulso && r.completo ? `R$ ${fmt(r.avulso)}` : '—', eco == null ? (r.completo ? 'falta preço avulso na subaba Pizzas' : 'complete os produtos') : eco > 0.005 ? `economiza R$ ${fmt(eco)} (${fmt(eco / r.avulso * 100)}%)` : eco < -0.005 ? `<span style="color:var(--danger-fg)">sai R$ ${fmt(-eco)} mais caro que separado</span>` : 'sem desconto')}
      ${kpi('CMV', _pcOfFaixa(r, cfg), `meta ${fmt(cfg.metaCmvSite)}% · teto ${fmt(teto)}%`)}
      ${kpi('Margem de contribuição', mcTxt, 'sobra por oferta vendida')}
    </div>${alerta}`;

  // ── Quando vale ──
  const temAgenda = _pcOfAgenda.has(id) || o.dias?.length || o.inicio || o.fim;
  const dt = (campo, l) => `<label style="display:inline-flex;align-items:center;gap:6px;font-size:var(--text-sm)">${l} <input type="date" class="inp d-input" value="${o[campo] || ''}" onchange="_pcOfSet(${id},'${campo}',this.value)" style="width:auto;padding:5px 8px"></label>`;
  const quando = `${tit('Quando vale')}${seg(temAgenda ? 'dias' : 'sempre', '_pcOfSetAgenda', [['sempre', 'Sempre'], ['dias', 'Dias e período']])}
    ${temAgenda ? `<div style="display:flex;gap:10px 16px;flex-wrap:wrap;align-items:center;margin-top:10px"><span style="display:inline-flex;gap:4px;flex-wrap:wrap">${_PC_DIAS.map((d, n) => { const on = (o.dias || []).includes(n); return `<button type="button" aria-pressed="${on}" onclick="_pcOfDia(${id},${n})" class="btn d-btn btn-xs d-btn-xs ${on ? 'btn-primary d-btn-primary' : 'btn-outline'}">${d}</button>`; }).join('')}</span>${dt('inicio', 'De')}${dt('fim', 'até')}</div>
    <div style="font-size:var(--text-xs);color:var(--muted);margin-top:6px">Nenhum dia marcado = todos os dias. Data em branco = sem limite.</div>` : ''}`;

  // ── Plataformas ──
  const plats = `${tit('Onde vende')}${seg(o.plataformas ? 'plat' : 'site', '_pcOfOnde', [['site', 'Só no site'], ['plat', 'Site e plataformas']])}
    ${o.plataformas ? `<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:10px">${cfg.plataformas.map(pl => {
      const d = r.plats[pl.id];
      const sub = !r.preco ? 'calculado pelo preço do site' : d.manual && d.diferenca < -0.005 ? `<span style="color:var(--danger-fg)">−R$ ${fmt(-d.diferenca)} de margem em relação ao site</span>` : `${d.manual ? 'editado à mão · ' : ''}taxa ${fmt(_pcTotalPlataforma(pl))}%`;
      return `<div style="flex:1;min-width:170px;padding:10px 14px;border-radius:var(--radius-field);background:var(--surface2)"><div style="font-size:var(--text-xs);font-weight:700;color:var(--muted)">${_pcEsc(pl.nome)}</div>
        <div style="display:flex;align-items:center;gap:5px;margin:4px 0;font-size:var(--text-sm)">R$ <input type="number" step="0.5" class="inp d-input" aria-label="Preço no ${_pcEsc(pl.nome)}" value="${d.preco ? d.preco.toFixed(2) : ''}" onchange="_pcOfSetPlat(${id},'${pl.id}',this.value)" style="width:118px;text-align:right;font-weight:700;padding:5px 8px${d.manual ? ';border-color:var(--purple)' : ''}">${d.manual ? `<button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcOfSetPlat(${id},'${pl.id}','')" aria-label="Voltar ao calculado" title="Voltar ao calculado">${lc('refresh-cw', 11, 'currentColor')}</button>` : ''}</div>
        <div style="font-size:var(--text-xs);color:var(--muted)">${sub}</div></div>`;
    }).join('')}</div>` : ''}`;

  return `<div class="card d-card ds-card" style="padding:16px 18px">${topo}${produtosHtml}${resultado}${quando}${plats}</div>`;
}
function _pcOfOnde(id, v) { _pcOfSet(id, 'plataformas', v === 'plat'); }

function pcRenderOfertas(el) {
  const cfg = _pcConfig(), ofertas = _pcOfertas();
  if (!ofertas.some(o => o.id === _pcOfSel)) _pcOfSel = ofertas[0]?.id ?? null;
  const sel = ofertas.find(o => o.id === _pcOfSel);
  if (!sel) {
    el.innerHTML = `<div class="card d-card ds-card" style="padding:32px;text-align:center">
      <div style="font-weight:700;font-size:var(--text-md)">Monte sua primeira oferta</div>
      <div style="font-size:var(--text-sm);color:var(--muted);margin:6px 0 14px">Junte os produtos, escolha os sabores de cada um e defina quanto o cliente paga.</div>
      <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_pcOfNova()">${lc('plus', 13, 'currentColor')} Nova oferta</button></div>`;
    return;
  }
  const linha = o => {
    const r = _pcOfCalc(o, cfg), st = _pcOfStatus(o), on = o.id === _pcOfSel, quando = _pcOfQuando(o);
    return `<button type="button" aria-current="${on}" onclick="_pcOfSelecionar(${o.id})" style="display:block;width:100%;text-align:left;padding:10px 12px;border:none;border-bottom:1px solid var(--border);cursor:pointer;background:${on ? 'var(--purple-xlight,#EFE7FE)' : 'transparent'};color:inherit;${st.id === 'pausada' || st.id === 'encerrada' ? 'opacity:.7' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="font-size:var(--text-sm)">${_pcEsc(o.nome)}</b>${_pcOfFaixa(r, cfg)}</div>
      <div style="font-size:var(--text-xs);color:var(--muted);margin-top:3px">${_pcEsc(_pcOfResumo(o)) || 'Sem produtos'}</div>
      <div style="font-size:var(--text-xs);color:var(--muted);margin-top:2px">${[r.preco ? `R$ ${fmt(r.preco)}` : '', quando, st.id !== 'ativa' ? st.label : ''].filter(Boolean).join(' · ')}</div>
    </button>`;
  };
  el.innerHTML = `<div style="display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start">
    <div class="card d-card ds-card" style="padding:0;overflow:hidden;flex:1 1 250px">
      <div style="padding:10px 12px;border-bottom:1px solid var(--border)"><button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" style="width:100%" onclick="_pcOfNova()">${lc('plus', 13, 'currentColor')} Nova oferta</button></div>
      ${ofertas.map(linha).join('')}
    </div>
    <div style="flex:999 1 min(100%,540px);min-width:0">${_pcOfEditor(sel, cfg)}</div>
  </div>`;
}
