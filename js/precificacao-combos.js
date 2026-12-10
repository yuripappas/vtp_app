/**
 * VTP Compras — Vai Ter Pizza!
 * precificacao-combos.js — CMV › Precificação › subabas Combos e Promoções.
 *
 * Mesmo motor de custo da subaba Pizzas (fichas do cadastro, via
 * vendasCustoBase / _calcCustoFicha) — nenhuma lista própria de insumos.
 * Regra de montagem: grande = base grande + 2 meias; pequena = base + 1 meia.
 *
 *   • Combos — conjunto de itens (pizzas com lista de sabores permitidos +
 *     produtos do cadastro). Custo no PIOR caso (sabor mais caro permitido),
 *     preço do site manual, plataformas infladas pelo Total% (igual Pizzas),
 *     e desconto vs. os mesmos itens comprados avulsos no site.
 *     CMV colorido pela meta do site (cardápio cheio, 30%).
 *   • Promoções — só site. Preço fixo, % off, leve X pague Y ou cashback,
 *     com dias da semana e período. CMV no pior caso contra o teto de promo
 *     (35%); mostra sabor a sabor e permite tirar os que estouram.
 *
 * Storage (kv_store): vtp_precificacao_combos, vtp_precificacao_promos.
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
function _pcSeg(opts, val, fn) {
  return `<div style="display:inline-flex;border:1px solid var(--border);border-radius:var(--radius-field);overflow:hidden;flex-wrap:wrap">
    ${opts.map(([id, lbl]) => `<button type="button" onclick="${fn}('${id}')" style="padding:6px 12px;font-size:var(--text-sm);font-weight:600;border:none;cursor:pointer;background:${id === val ? 'var(--purple)' : 'transparent'};color:${id === val ? '#fff' : 'var(--muted)'}">${lbl}</button>`).join('')}
  </div>`;
}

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
    <div style="font-size:var(--text-xs);color:var(--muted);margin:4px 0 10px">O custo do item é calculado pelo sabor mais caro marcado (pior caso).</div>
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
// COMBOS
// ══════════════════════════════════════════════════════════════
function _pcCombos() { return db._get('vtp_precificacao_combos', []); }
function _pcSalvarCombos(arr) { db._set('vtp_precificacao_combos', arr); }
let _pcComboSel = null;

// ── Lógica "a partir de" (igual ao Cardápio Web) ──
// O preço do combo no site é o "a partir de": vale com o sabor MAIS BARATO de
// cada pizza. Escolher outro sabor soma o adicional = preço da pizza inteira
// desse sabor − preço da mais barata da lista (tudo pela subaba Pizzas).
// Assim o CMV do combo varia de X a Y conforme o sabor escolhido.
function _pcComboItem(it) {
  const qtd = Math.max(1, +it.qtd || 1);
  if (it.tipo === 'produto') {
    const custo = _pcCustoProduto({ tipo: 'produto', produtoId: it.produtoId });
    return { tipo: 'produto', qtd, custoBase: custo, precoAvulso: _pcPrecoSiteProduto(it.produtoId), opcoes: [], semPreco: [] };
  }
  const ids = (it.sabores || []).filter(id => opcoes.some(o => o.id === id));
  const todos = ids.map(id => ({ id, nome: _pcNomeSabor(id), custo: _pcCustoPizzaSabor(it.tamanho, id), preco: _pcPrecoSitePizza(it.tamanho, id) }));
  const comPreco = todos.filter(s => s.preco != null).sort((a, b) => a.preco - b.preco || a.custo - b.custo);
  const base = comPreco[0] || null;
  comPreco.forEach(s => { s.adicional = s.preco - base.preco; });
  return {
    tipo: 'pizza', qtd, base, opcoes: comPreco, semPreco: todos.filter(s => s.preco == null),
    custoBase: base ? base.custo : 0, precoAvulso: base ? base.preco : null, nSabores: ids.length,
  };
}
// Máximo/mínimo de (custo total)/(preço a partir de + adicionais) escolhendo
// um sabor por item (Dinkelbach — todas as unidades de um item ficam com o
// mesmo sabor no extremo). sinal = +1 → máximo, −1 → mínimo.
function _pcComboExtremo(itens, P, sinal) {
  const grupos = itens.filter(x => x.tipo === 'pizza' && x.opcoes.length);
  const fixo = itens.filter(x => x.tipo === 'produto').reduce((s, x) => s + x.custoBase * x.qtd, 0);
  if (!(P > 0)) return null;
  let esc = grupos.map(g => g.opcoes[0]);
  const ratio = e => (fixo + grupos.reduce((s, g, i) => s + g.qtd * e[i].custo, 0)) / (P + grupos.reduce((s, g, i) => s + g.qtd * e[i].adicional, 0));
  let lam = ratio(esc);
  for (let k = 0; k < 40; k++) {
    esc = grupos.map(g => g.opcoes.reduce((a, b) => sinal * (b.custo - lam * b.adicional) > sinal * (a.custo - lam * a.adicional) ? b : a));
    const n = ratio(esc);
    if (Math.abs(n - lam) < 1e-10) { lam = n; break; }
    lam = n;
  }
  return { cmv: lam * 100, sabores: esc.map(s => s.nome) };
}
function _pcComboCalc(c, cfg) {
  const itens = (c.itens || []).map(_pcComboItem);
  const site = c.precoSite > 0 ? c.precoSite : 0;
  const custoBase = itens.reduce((s, x) => s + x.custoBase * x.qtd, 0);
  const faltaAvulso = itens.some(x => x.precoAvulso == null);
  const avulso = itens.reduce((s, x) => s + (x.precoAvulso || 0) * x.qtd, 0);
  const max = _pcComboExtremo(itens, site, 1), min = _pcComboExtremo(itens, site, -1);
  const out = { itens, site, custoBase, avulso, faltaAvulso, cmv: site ? custoBase / site * 100 : 0, max, min, plats: {} };
  for (const plat of cfg.plataformas) {
    const total = _pcTotalPlataforma(plat);
    const calc = total < 100 ? site / (1 - total / 100) : 0;
    const manual = c.precoManual?.[plat.id];
    out.plats[plat.id] = { preco: manual != null ? manual : calc, manual: manual != null, diferenca: (manual != null ? manual : calc) - calc };
  }
  return out;
}
// CMV do combo quando TODAS as unidades do item i usam o sabor s (os demais
// itens no sabor "a partir de").
function _pcComboCmvCom(r, i, s) {
  if (!r.site) return 0;
  const it = r.itens[i];
  const custo = r.custoBase - it.custoBase * it.qtd + s.custo * it.qtd;
  return custo / (r.site + s.adicional * it.qtd) * 100;
}
// Margem de contribuição do combo no site com o sabor s (preço − custo dos itens).
function _pcComboMcCom(r, i, s) {
  if (!r.site) return null;
  const it = r.itens[i];
  const preco = r.site + s.adicional * it.qtd;
  const mc = preco - (r.custoBase - it.custoBase * it.qtd + s.custo * it.qtd);
  return { rs: mc, pct: mc / preco * 100 };
}
const _pcComboExp = new Set();
function _pcComboToggleExp(k) { _pcComboExp.has(k) ? _pcComboExp.delete(k) : _pcComboExp.add(k); renderVendasPrecos(); }
function _pcFaixaCmv(r, meta) {
  if (!r.site || !r.max) return `<span style="color:var(--muted)">—</span>`;
  const cls = r.max.cmv <= meta ? 'b-green d-badge-success' : r.min.cmv <= meta ? 'b-orange d-badge-warning' : 'b-red d-badge-error';
  const txt = Math.abs(r.max.cmv - r.min.cmv) < 0.005 ? `${fmt(r.min.cmv)}%` : `${fmt(r.min.cmv)}% a ${fmt(r.max.cmv)}%`;
  return `<span class="badge d-badge d-badge-soft d-badge-sm ${cls}" style="font-variant-numeric:tabular-nums;white-space:nowrap">${txt}</span>`;
}

function _pcComboMut(id, fn) {
  const arr = _pcCombos();
  const c = arr.find(x => x.id === id); if (!c) return;
  fn(c);
  _pcSalvarCombos(arr);
  renderVendasPrecos();
}
function _pcNovoCombo() {
  const arr = _pcCombos();
  const c = { id: Date.now(), nome: 'Novo combo', itens: [{ tipo: 'pizza', tamanho: 'grande', sabores: [], qtd: 1 }], precoSite: 0, precoManual: {} };
  arr.push(c); _pcSalvarCombos(arr);
  _pcComboSel = c.id;
  renderVendasPrecos();
}
function _pcSelCombo(id) { _pcComboSel = id; renderVendasPrecos(); }
function _pcDuplicarCombo(id) {
  const arr = _pcCombos();
  const c = arr.find(x => x.id === id); if (!c) return;
  const novo = JSON.parse(JSON.stringify(c)); novo.id = Date.now(); novo.nome = c.nome + ' (cópia)';
  arr.push(novo); _pcSalvarCombos(arr); _pcComboSel = novo.id;
  renderVendasPrecos();
}
function _pcRemoverCombo(id) {
  if (!confirm('Remover este combo?')) return;
  _pcSalvarCombos(_pcCombos().filter(x => x.id !== id));
  if (_pcComboSel === id) _pcComboSel = null;
  renderVendasPrecos();
}
function _pcComboSetNome(id, v) { _pcComboMut(id, c => { c.nome = v.trim() || 'Combo sem nome'; }); }
function _pcComboSetPreco(id, v) { _pcComboMut(id, c => { c.precoSite = _pcNum(v) || 0; }); }
function _pcComboSetPlat(id, platId, v) {
  _pcComboMut(id, c => { c.precoManual = c.precoManual || {}; const n = _pcNum(v); if (v === '' || n == null) delete c.precoManual[platId]; else c.precoManual[platId] = n; });
}
function _pcComboAddItem(id, tipo) {
  _pcComboMut(id, c => c.itens.push(tipo === 'pizza' ? { tipo: 'pizza', tamanho: 'grande', sabores: [], qtd: 1 } : { tipo: 'produto', produtoId: null, qtd: 1 }));
}
function _pcComboRemItem(id, i) { _pcComboMut(id, c => c.itens.splice(i, 1)); }
function _pcComboSetItem(id, i, campo, v) {
  _pcComboMut(id, c => {
    const it = c.itens[i]; if (!it) return;
    if (campo === 'qtd') it.qtd = Math.max(1, parseInt(v) || 1);
    else if (campo === 'produtoId') it.produtoId = parseInt(v) || null;
    else if (campo === 'tamanho') it.tamanho = v;
  });
}
function _pcComboSabores(id, i) {
  const c = _pcCombos().find(x => x.id === id); const it = c?.itens[i]; if (!it) return;
  _pcAbrirSabores({ tamanho: it.tamanho, selecionados: it.sabores, onSave: ids => _pcComboMut(id, cc => { cc.itens[i].sabores = ids; }) });
}

function pcRenderCombos(el) {
  const cfg = _pcConfig();
  const meta = cfg.metaCmvSite;
  const combos = _pcCombos();
  if (_pcComboSel == null || !combos.some(c => c.id === _pcComboSel)) _pcComboSel = combos[0]?.id ?? null;
  const sel = combos.find(c => c.id === _pcComboSel);

  const itemLista = c => {
    const r = _pcComboCalc(c, cfg);
    const on = c.id === _pcComboSel;
    const resumo = (c.itens || []).map(it => `${it.qtd || 1}× ${it.tipo === 'pizza' ? (it.tamanho === 'grande' ? 'grande' : 'pequena') : (it.produtoId ? _pcNomeProduto({ tipo: 'produto', produtoId: it.produtoId }) : 'produto a escolher')}`).join(' + ');
    return `<button type="button" onclick="_pcSelCombo(${c.id})" style="display:block;width:100%;text-align:left;padding:10px 12px;border:none;border-bottom:1px solid var(--border);cursor:pointer;background:${on ? 'var(--purple-xlight,#EFE7FE)' : 'transparent'};color:inherit">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <b style="font-size:var(--text-sm)">${_pcEsc(c.nome)}</b>${_pcFaixaCmv(r, meta)}
      </div>
      <div style="font-size:var(--text-2xs);color:var(--muted);margin-top:2px">${_pcEsc(resumo) || 'Sem itens'}${r.site ? ` · a partir de R$ ${fmt(r.site)}` : ''}</div>
    </button>`;
  };

  const lista = `<div class="card d-card ds-card" style="padding:0;overflow:hidden;align-self:start">
    <div style="padding:10px 12px;font-size:var(--text-xs);font-weight:700;color:var(--muted);border-bottom:1px solid var(--border)">Seus combos · ${combos.length}</div>
    ${combos.map(itemLista).join('')}
    <div style="padding:10px 12px"><button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" style="width:100%" onclick="_pcNovoCombo()">${lc('plus', 13, 'currentColor')} Novo combo</button></div>
  </div>`;

  if (!sel) {
    el.innerHTML = `<div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:14px">Monte combos com pizzas e produtos do cadastro e compare o preço nos canais. O preço do site é o "a partir de" (sabor mais barato); cada sabor soma o adicional da subaba Pizzas, e o CMV varia conforme a escolha.</div>
      <div class="card d-card ds-card" style="padding:32px;text-align:center">
        <div style="font-weight:700;font-size:var(--text-md)">Monte seu primeiro combo</div>
        <div style="font-size:var(--text-sm);color:var(--muted);margin:6px 0 14px">Junte pizzas e bebidas, defina o preço do site e veja o CMV e o preço em cada plataforma.</div>
        <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_pcNovoCombo()">${lc('plus', 13, 'currentColor')} Novo combo</button>
      </div>`;
    return;
  }

  const r = _pcComboCalc(sel, cfg);
  const linhaItem = (it, i) => {
    const info = r.itens[i];
    const qtd = `<input type="number" min="1" class="inp d-input" value="${it.qtd || 1}" onchange="_pcComboSetItem(${sel.id},${i},'qtd',this.value)" style="width:56px;text-align:center;padding:5px">`;
    const rem = `<button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcComboRemItem(${sel.id},${i})" title="Tirar do combo">${lc('trash-2', 12, 'currentColor')}</button>`;
    let corpo;
    if (it.tipo === 'pizza') {
      const nSab = info.nSabores; // só os que seguem em Configurações
      const k = `${sel.id}:${i}`, aberto = _pcComboExp.has(k);
      const ult = info.opcoes[info.opcoes.length - 1];
      const resumo = !nSab ? '<span style="color:var(--warning-fg)">Escolha os sabores que o cliente pode pedir</span>'
        : !info.base ? '<span style="color:var(--warning-fg)">Nenhum sabor marcado tem preço na subaba Pizzas</span>'
        : `A partir de: <b>${_pcEsc(info.base.nome)}</b> (R$ ${fmt(info.base.preco)})${ult && ult.adicional > 0 ? ` · adicional até +R$ ${fmt(ult.adicional)}${info.qtd > 1 ? ' por pizza' : ''}` : ''}${info.semPreco.length ? ` · <span style="color:var(--warning-fg)">${info.semPreco.length} sem preço na subaba Pizzas (fora da conta)</span>` : ''}`;
      const cmvs = info.opcoes.map(o => _pcComboCmvCom(r, i, o));
      const tabela = !aberto || !info.opcoes.length ? '' : `<div style="margin-top:8px;border:1px solid var(--border);border-radius:var(--radius-field);overflow-x:auto">
          <table style="width:100%;border-collapse:collapse;font-size:var(--text-xs);white-space:nowrap">
            <thead><tr style="background:var(--surface2);color:var(--muted)">
              <th style="text-align:left;padding:6px 10px;font-weight:700">Sabor</th>
              <th style="text-align:right;padding:6px 10px;font-weight:700">Pizza no site</th>
              <th style="text-align:right;padding:6px 10px;font-weight:700">Adicional${info.qtd > 1 ? ` ×${info.qtd}` : ''}</th>
              <th style="text-align:right;padding:6px 10px;font-weight:700">Combo sai por</th>
              <th style="text-align:right;padding:6px 10px;font-weight:700">Custo do sabor</th>
              <th style="text-align:right;padding:6px 10px;font-weight:700">CMV do combo</th>
              <th style="text-align:right;padding:6px 10px;font-weight:700" title="Preço do combo no site − custo de todos os itens">Margem de contribuição</th>
            </tr></thead>
            <tbody>
              ${info.opcoes.map((o, j) => `<tr style="border-top:1px solid var(--border)">
                <td style="padding:6px 10px">${_pcEsc(o.nome)}${j === 0 ? ' <span class="badge d-badge d-badge-soft d-badge-xs" style="font-size:var(--text-2xs)">a partir de</span>' : ''}</td>
                <td style="text-align:right;padding:6px 10px;color:var(--muted)">R$ ${fmt(o.preco)}</td>
                <td style="text-align:right;padding:6px 10px">${o.adicional > 0 ? `+R$ ${fmt(o.adicional * info.qtd)}` : '—'}</td>
                <td style="text-align:right;padding:6px 10px;font-weight:600">${r.site ? 'R$ ' + fmt(r.site + o.adicional * info.qtd) : '—'}</td>
                <td style="text-align:right;padding:6px 10px;color:var(--muted)">R$ ${fmt(o.custo)}</td>
                <td style="text-align:right;padding:6px 10px">${_pcPillCmv(cmvs[j], meta)}</td>
                <td style="text-align:right;padding:6px 10px">${(mc => mc ? `<b style="color:${mc.rs < 0 ? 'var(--danger-fg)' : 'inherit'}">R$ ${fmt(mc.rs)}</b> <span style="color:var(--muted)">${fmt(mc.pct)}%</span>` : '—')(_pcComboMcCom(r, i, o))}</td>
              </tr>`).join('')}
              ${info.semPreco.map(o => `<tr style="border-top:1px solid var(--border);color:var(--muted)">
                <td style="padding:6px 10px">${_pcEsc(o.nome)}</td><td colspan="6" style="text-align:right;padding:6px 10px;color:var(--warning-fg)">sem preço na subaba Pizzas</td></tr>`).join('')}
            </tbody>
          </table>
        </div>`;
      const faixaItem = cmvs.length && r.site ? `${fmt(Math.min(...cmvs))}% a ${fmt(Math.max(...cmvs))}%` : '';
      corpo = `<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
          <select class="inp d-select" style="width:auto;padding:5px 8px" onchange="_pcComboSetItem(${sel.id},${i},'tamanho',this.value)">
            <option value="grande"${it.tamanho === 'grande' ? ' selected' : ''}>Pizza grande</option>
            <option value="pequena"${it.tamanho === 'pequena' ? ' selected' : ''}>Pizza pequena</option>
          </select>
          <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcComboSabores(${sel.id},${i})">${lc('list', 12, 'currentColor')} ${nSab ? `${nSab} sabor${nSab === 1 ? '' : 'es'}` : 'Escolher sabores'}</button>
          ${info.opcoes.length ? `<button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcComboToggleExp('${k}')">${lc(aberto ? 'chevron-up' : 'chevron-down', 12, 'currentColor')} ${aberto ? 'Esconder' : 'Ver'} CMV por sabor${faixaItem ? ` · ${faixaItem}` : ''}</button>` : ''}
        </div>
        <div style="font-size:var(--text-2xs);color:var(--muted);margin-top:4px">${resumo}</div>
        ${tabela}`;
    } else {
      corpo = `<select class="inp d-select" style="width:100%;max-width:320px;padding:5px 8px" onchange="_pcComboSetItem(${sel.id},${i},'produtoId',this.value)">${_pcProdutoOptions(it.produtoId)}</select>
        ${it.produtoId && info.precoAvulso == null ? `<div style="font-size:var(--text-2xs);color:var(--warning-fg);margin-top:4px">Sem preço avulso na subaba Pizzas</div>` : ''}`;
    }
    return `<div style="display:grid;grid-template-columns:auto minmax(0,1fr) auto auto;gap:10px;align-items:start;padding:10px 0;border-bottom:1px solid var(--border)">
      ${qtd}<div style="min-width:0">${corpo}</div>
      <div style="text-align:right;font-size:var(--text-sm);white-space:nowrap"><b>R$ ${fmt(info.custoBase * info.qtd)}</b><div style="font-size:var(--text-2xs);color:var(--muted)">custo${it.tipo === 'pizza' ? ' a partir de' : ''}</div></div>
      ${rem}
    </div>`;
  };

  // Sem preço avulso de algum item a comparação fica incompleta — não mostra %.
  const desc = r.site && r.avulso && !r.faltaAvulso ? (1 - r.site / r.avulso) * 100 : null;
  const faixaTxt = r.max && Math.abs(r.max.cmv - r.min.cmv) >= 0.005
    ? `<div style="margin-top:4px;color:var(--muted)">Varia de ${fmt(r.min.cmv)}% (${_pcEsc(r.min.sabores.join(' + '))}) a ${fmt(r.max.cmv)}% (${_pcEsc(r.max.sabores.join(' + '))}) conforme o sabor</div>` : '';
  const canal = (titulo, preco, sub, input) => `<div class="card d-card ds-card" style="padding:12px 14px;flex:1;min-width:170px;background:var(--surface2)">
    <div style="font-size:var(--text-xs);color:var(--muted);font-weight:700">${titulo}</div>
    <div style="margin-top:6px">${input}</div>
    <div style="font-size:var(--text-2xs);margin-top:6px">${sub}</div>
  </div>`;
  const inpPreco = (val, on, manual) => `<div style="display:flex;align-items:center;gap:4px"><span style="font-size:var(--text-2xs);color:var(--muted)">R$</span>
    <input type="number" step="0.5" class="inp d-input" value="${val ? val.toFixed(2) : ''}" placeholder="0,00" onchange="${on}" style="width:96px;text-align:right;font-weight:700;padding:5px 8px${manual ? ';border-color:var(--purple)' : ''}"></div>`;

  const canais = [
    canal('Site · a partir de', r.site, r.site
      ? `CMV ${_pcFaixaCmv(r, meta)} <span style="color:var(--muted)">· a partir de ${fmt(r.cmv)}%</span>${faixaTxt}`
      : `<span style="color:var(--muted)">Defina o preço do combo no site</span>`,
      inpPreco(r.site, `_pcComboSetPreco(${sel.id},this.value)`)),
    ...cfg.plataformas.map(pl => {
      const d = r.plats[pl.id];
      const sub = !r.site ? `<span style="color:var(--muted)">Calculado pelo preço do site</span>`
        : d.manual && d.diferenca < -0.005 ? `<span style="color:var(--danger-fg)">−R$ ${fmt(-d.diferenca)} de margem vs. site</span>`
        : `<span style="color:var(--muted)">${d.manual ? 'Editado à mão · ' : ''}taxa ${fmt(_pcTotalPlataforma(pl))}%</span>`;
      const volta = d.manual ? ` <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcComboSetPlat(${sel.id},'${pl.id}','')" title="Voltar ao calculado">${lc('refresh-cw', 11, 'currentColor')}</button>` : '';
      return canal(_pcEsc(pl.nome), d.preco, sub + volta, inpPreco(d.preco, `_pcComboSetPlat(${sel.id},'${pl.id}',this.value)`, d.manual));
    }),
  ].join('');

  const editor = `<div class="card d-card ds-card" style="padding:16px 18px">
    <div style="display:flex;gap:8px;align-items:center;margin-bottom:6px">
      <input class="inp d-input" value="${_pcEsc(sel.nome)}" onchange="_pcComboSetNome(${sel.id},this.value)" style="flex:1;font-size:var(--text-md);font-weight:700;padding:6px 10px">
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcDuplicarCombo(${sel.id})" title="Duplicar">${lc('copy', 13, 'currentColor')}</button>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcRemoverCombo(${sel.id})" title="Remover combo">${lc('trash-2', 13, 'currentColor')}</button>
    </div>

    <div style="font-size:var(--text-xs);font-weight:700;color:var(--muted);margin-top:12px">Itens</div>
    ${(sel.itens || []).map(linhaItem).join('') || `<div style="padding:12px 0;color:var(--muted);font-size:var(--text-sm)">Nenhum item ainda.</div>`}
    <div style="display:flex;gap:6px;margin-top:10px">
      <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcComboAddItem(${sel.id},'pizza')">${lc('pizza', 12, 'currentColor')} + Pizza</button>
      <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcComboAddItem(${sel.id},'produto')">${lc('package', 12, 'currentColor')} + Produto</button>
    </div>

    <div style="display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:16px;padding:10px 12px;border-radius:var(--radius-field);background:var(--surface2);font-size:var(--text-sm)">
      <span>Custo a partir de <b>R$ ${fmt(r.custoBase)}</b></span>
      <span>Avulso no site, a partir de <b>${r.avulso ? 'R$ ' + fmt(r.avulso) : '—'}</b>${r.faltaAvulso && r.avulso ? ' <span style="color:var(--warning-fg)">incompleto: falta preço de item na subaba Pizzas</span>' : ''}${desc != null ? ` · <b style="color:${desc >= 0 ? 'var(--success-fg)' : 'var(--danger-fg)'}">${desc >= 0 ? '−' : '+'}${fmt(Math.abs(desc))}%</b> vs. avulso` : ''}</span>
    </div>

    <div style="font-size:var(--text-xs);font-weight:700;color:var(--muted);margin:16px 0 8px">Preço por canal</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">${canais}</div>
  </div>`;

  el.innerHTML = `<div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:14px">Monte combos com pizzas e produtos do cadastro e compare o preço nos canais. O preço do site é o "a partir de" (sabor mais barato); cada sabor soma o adicional da subaba Pizzas, e o CMV varia conforme a escolha.</div>
    <div style="display:grid;grid-template-columns:minmax(220px,280px) minmax(0,1fr);gap:14px">${lista}${editor}</div>`;
}

// ══════════════════════════════════════════════════════════════
// PROMOÇÕES (só site)
// ══════════════════════════════════════════════════════════════
function _pcPromos() { return db._get('vtp_precificacao_promos', []); }
function _pcSalvarPromos(arr) { db._set('vtp_precificacao_promos', arr); }

const _PC_PROMO_TIPOS = [['preco_fixo', 'Preço fixo'], ['desconto', '% de desconto'], ['leve_pague', 'Leve X, pague Y'], ['cashback', 'Cashback']];

function _pcPromoStatus(pr) {
  const hoje = _pcHoje();
  if (pr.pausada) return { id: 'pausada', label: 'Pausada', cls: 'd-badge-ghost', ord: 2 };
  if (pr.inicio && hoje < pr.inicio) return { id: 'agendada', label: 'Agendada', cls: 'b-blue d-badge-info', ord: 1 };
  if (pr.fim && hoje > pr.fim) return { id: 'encerrada', label: 'Encerrada', cls: 'd-badge-ghost', ord: 3 };
  return { id: 'noar', label: 'No ar', cls: 'b-green d-badge-success', ord: 0 };
}
function _pcPromoRegra(pr) {
  const tam = pr.tamanho === 'grande' ? 'grande' : 'pequena';
  switch (pr.tipo) {
    case 'preco_fixo': return `Pizza ${tam} a partir de R$ ${fmt(pr.valor || 0)}`;
    case 'desconto':   return `${fmt(pr.valor || 0)}% off na pizza ${tam}`;
    case 'leve_pague': return `Leve ${pr.leve || 2}, pague ${pr.pague || 1} · pizza ${tam}`;
    case 'cashback':   return `${fmt(pr.valor || 0)}% de cashback · pizza ${tam}`;
  }
  return '';
}
// Preço fixo segue o "a partir de" do Cardápio Web: o valor vale para o sabor
// mais barato da lista (pelo preço da pizza inteira no site); os outros somam
// o adicional = preço cheio do sabor − preço cheio do sabor base.
function _pcPromoBase(pr) {
  let base = null;
  (pr.sabores || []).forEach(id => {
    if (!opcoes.some(o => o.id === id)) return;
    const p = _pcPrecoSitePizza(pr.tamanho, id); if (p == null) return;
    if (!base || p < base.preco) base = { id, preco: p };
  });
  return base;
}
// Quanto o sabor sai na promoção de preço fixo (null = sem preço no site).
function _pcPromoPrecoSabor(pr, sid, base) {
  const v = +pr.valor || 0, preco = _pcPrecoSitePizza(pr.tamanho, sid);
  if (!(v > 0) || preco == null) return null;
  if (base === undefined) base = _pcPromoBase(pr);
  const adicional = base ? Math.max(0, preco - base.preco) : 0;
  return { adicional, final: v + adicional };
}
// CMV de um sabor na promoção. null = falta preço do site para calcular.
function _pcPromoCmvSabor(pr, sid, base) {
  const custo = _pcCustoPizzaSabor(pr.tamanho, sid);
  const preco = _pcPrecoSitePizza(pr.tamanho, sid);
  const v = +pr.valor || 0;
  switch (pr.tipo) {
    case 'preco_fixo': { const x = _pcPromoPrecoSabor(pr, sid, base); return x ? custo / x.final * 100 : null; }
    case 'desconto':   return preco && v < 100 ? custo / (preco * (1 - v / 100)) * 100 : null;
    case 'leve_pague': return preco && (pr.pague || 0) > 0 ? custo * (pr.leve || 2) / (preco * pr.pague) * 100 : null;
    case 'cashback':   return preco && v < 100 ? custo / (preco * (1 - v / 100)) * 100 : null;
  }
  return null;
}
function _pcPromoCalc(pr) {
  const base = pr.tipo === 'preco_fixo' ? _pcPromoBase(pr) : null;
  const linhas = (pr.sabores || []).filter(id => opcoes.some(o => o.id === id))
    .map(id => {
      const x = pr.tipo === 'preco_fixo' ? _pcPromoPrecoSabor(pr, id, base) : null;
      return { id, cmv: _pcPromoCmvSabor(pr, id, base), adicional: x ? x.adicional : null, final: x ? x.final : null };
    });
  const com = linhas.filter(l => l.cmv != null);
  const pior = com.length ? com.reduce((a, b) => b.cmv > a.cmv ? b : a) : null;
  const melhor = com.length ? com.reduce((a, b) => b.cmv < a.cmv ? b : a) : null;
  return { linhas, pior, melhor, base, semPreco: linhas.length - com.length };
}
// "28,5%" ou "28,5% a 41,2%"
function _pcPromoFaixaTxt(r) {
  if (!r.pior) return '';
  return Math.abs(r.pior.cmv - r.melhor.cmv) < 0.05 ? `${fmt(r.pior.cmv)}%` : `${fmt(r.melhor.cmv)}% a ${fmt(r.pior.cmv)}%`;
}

// ── Editor (modal) ──
let _pcPromoEd = null;
function _pcAbrirPromo(id) {
  const pr = id != null ? _pcPromos().find(x => x.id === id) : null;
  _pcPromoEd = pr ? JSON.parse(JSON.stringify(pr)) : {
    id: null, nome: '', tipo: 'preco_fixo', tamanho: 'grande', sabores: [], valor: 0, leve: 2, pague: 1,
    pedidoMin: 0, dias: [], inicio: _pcHoje(), fim: '', pausada: false,
  };
  const ov = document.createElement('div'); ov.id = 'pcModalPromo'; ov.className = 'overlay open';
  ov.innerHTML = _pcPromoHtml();
  ov.onclick = e => { if (e.target === ov) ov.remove(); };
  document.body.appendChild(ov);
}
function _pcPromoRefresh() { const ov = document.getElementById('pcModalPromo'); if (ov) ov.innerHTML = _pcPromoHtml(); }
function _pcPromoSet(campo, v) {
  const e = _pcPromoEd;
  if (['valor', 'pedidoMin'].includes(campo)) e[campo] = _pcNum(v) || 0;
  else if (['leve', 'pague'].includes(campo)) e[campo] = Math.max(1, parseInt(v) || 1);
  else e[campo] = v;
  if (campo === 'nome') return; // texto livre: não redesenha (mantém o foco)
  _pcPromoRefresh();
}
function _pcPromoDia(d) { const s = new Set(_pcPromoEd.dias); s.has(d) ? s.delete(d) : s.add(d); _pcPromoEd.dias = [...s].sort(); _pcPromoRefresh(); }
function _pcPromoSabores() {
  const meta = _pcConfig().metaCmvSite, teto = _pcTetoPromo();
  _pcAbrirSabores({
    tamanho: _pcPromoEd.tamanho, selecionados: _pcPromoEd.sabores,
    info: o => { const c = _pcPromoCmvSabor(_pcPromoEd, o.id); return c == null ? '<span style="font-size:var(--text-2xs);color:var(--muted)">sem preço</span>' : _pcPillCmv(c, meta, teto); },
    onSave: ids => { _pcPromoEd.sabores = ids; _pcPromoRefresh(); },
  });
}
function _pcPromoTirarEstouro() {
  const teto = _pcTetoPromo();
  const antes = _pcPromoEd.sabores.length;
  _pcPromoEd.sabores = _pcPromoEd.sabores.filter(id => { const c = _pcPromoCmvSabor(_pcPromoEd, id); return c == null || c <= teto; });
  toast(`${antes - _pcPromoEd.sabores.length} sabor(es) tirado(s) da promoção`, 'ok');
  _pcPromoRefresh();
}
function _pcPromoSalvar(btn) {
  const e = _pcPromoEd;
  const nome = (document.getElementById('pcPromoNome')?.value || e.nome || '').trim();
  if (!nome) { toast('Dê um nome para a promoção', 'err'); return; }
  e.sabores = e.sabores.filter(id => opcoes.some(o => o.id === id)); // sabor excluído em Configurações sai ao salvar
  if (!e.sabores.length) { toast('Escolha os sabores da promoção', 'err'); return; }
  if (e.tipo !== 'leve_pague' && !(e.valor > 0)) { toast('Preencha o valor da promoção', 'err'); return; }
  if (e.tipo === 'leve_pague' && e.pague >= e.leve) { toast('"Pague" precisa ser menor que "leve"', 'err'); return; }
  if (e.inicio && e.fim && e.fim < e.inicio) { toast('O fim vem antes do início', 'err'); return; }
  e.nome = nome;
  const arr = _pcPromos();
  if (e.id == null) { e.id = Date.now(); arr.push(e); } else { const i = arr.findIndex(x => x.id === e.id); if (i >= 0) arr[i] = e; else arr.push(e); }
  _pcSalvarPromos(arr);
  btn.closest('.overlay').remove();
  renderVendasPrecos();
  toast('Promoção salva', 'ok');
}
function _pcPromoHtml() {
  const e = _pcPromoEd;
  const cfg = _pcConfig(), meta = cfg.metaCmvSite, teto = _pcTetoPromo(cfg);
  const r = _pcPromoCalc(e);
  const estouram = r.linhas.filter(l => l.cmv != null && l.cmv > teto).length;
  const lbl = t => `<div style="font-size:var(--text-xs);color:var(--muted);margin:14px 0 6px">${t}</div>`;
  const num = (campo, val, w = 96, step = '0.5') => `<input type="number" step="${step}" class="inp d-input" value="${val || ''}" onchange="_pcPromoSet('${campo}',this.value)" style="width:${w}px;text-align:right;font-weight:700;padding:6px 8px">`;

  const valorCampo = {
    preco_fixo: `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">A partir de R$ ${num('valor', e.valor)} <span style="font-size:var(--text-2xs);color:var(--muted)">vale para o sabor mais barato; os outros somam o adicional (preço cheio − preço do mais barato)</span></div>`,
    desconto:   `<div style="display:flex;align-items:center;gap:6px">${num('valor', e.valor, 80, '1')} % de desconto sobre o preço do site</div>`,
    leve_pague: `<div style="display:flex;align-items:center;gap:6px">Leve ${num('leve', e.leve, 60, '1')} pague ${num('pague', e.pague, 60, '1')}</div>`,
    cashback:   `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">${num('valor', e.valor, 80, '1')} % de cashback · pedido mínimo R$ ${num('pedidoMin', e.pedidoMin, 90)}</div>`,
  }[e.tipo];

  const fixo = e.tipo === 'preco_fixo';
  const ordenadas = r.linhas.slice().sort(fixo
    ? (a, b) => (a.final ?? 1e9) - (b.final ?? 1e9) || (a.cmv ?? 0) - (b.cmv ?? 0)
    : (a, b) => (b.cmv ?? -1) - (a.cmv ?? -1));
  const tabela = r.linhas.length ? `<div style="max-height:240px;overflow-y:auto;border:1px solid var(--border);border-radius:var(--radius-field);margin-top:8px">
      ${fixo ? `<div style="display:flex;gap:10px;align-items:center;padding:5px 10px;border-bottom:1px solid var(--border);font-size:var(--text-2xs);color:var(--muted);background:var(--surface2)"><span style="flex:1">Sabor</span><span style="width:74px;text-align:right">Adicional</span><span style="width:78px;text-align:right">Sai por</span><span style="width:64px;text-align:right">CMV</span></div>` : ''}
      ${ordenadas.map(l => {
        const ehBase = fixo && l.final != null && l.adicional === 0; // empates no menor preço também são "a partir de"
        const cmvHtml = l.cmv == null ? '<span style="font-size:var(--text-2xs);color:var(--warning-fg);white-space:nowrap">sem preço no site</span>' : _pcPillCmv(l.cmv, meta, teto);
        return `<div style="display:flex;gap:10px;align-items:center;padding:6px 10px;border-bottom:1px solid var(--border);font-size:var(--text-sm)">
        <span style="flex:1;min-width:0">${_pcEsc(_pcNomeSabor(l.id))}${ehBase ? ' <span class="badge d-badge d-badge-soft d-badge-sm b-blue d-badge-info">a partir de</span>' : ''}</span>
        ${fixo ? `<span style="width:74px;text-align:right;color:var(--muted);white-space:nowrap">${l.final == null ? '—' : l.adicional > 0 ? '+R$ ' + fmt(l.adicional) : '—'}</span>
        <span style="width:78px;text-align:right;font-weight:600;white-space:nowrap">${l.final == null ? '—' : 'R$ ' + fmt(l.final)}</span>
        <span style="width:64px;text-align:right">${cmvHtml}</span>` : cmvHtml}
      </div>`; }).join('')}
    </div>` : '';

  const resumo = r.pior ? `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-top:12px;padding:10px 12px;border-radius:var(--radius-field);background:${r.pior.cmv > teto ? 'var(--danger-bg)' : 'var(--surface2)'}">
      <span style="font-size:var(--text-sm)">CMV ${r.melhor && r.pior.id !== r.melhor.id ? `de ${_pcPillCmv(r.melhor.cmv, meta, teto)} <span style="color:var(--muted)">${_pcEsc(_pcNomeSabor(r.melhor.id))}</span> a ` : ''}${_pcPillCmv(r.pior.cmv, meta, teto)} <span style="color:var(--muted)">${_pcEsc(_pcNomeSabor(r.pior.id))} · teto ${fmt(teto)}%</span></span>
      ${estouram ? `<button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcPromoTirarEstouro()">Tirar ${estouram} que estoura${estouram === 1 ? '' : 'm'} o teto</button>` : ''}
    </div>` : '';

  return `<div class="modal" style="width:560px;max-width:94vw;max-height:90vh;overflow-y:auto;padding:22px" onclick="event.stopPropagation()">
    <div style="font-size:var(--text-md);font-weight:700">${e.id != null ? 'Editar promoção' : 'Nova promoção'} <span style="font-weight:400;font-size:var(--text-xs);color:var(--muted)">· exclusiva do site</span></div>
    ${lbl('Nome')}
    <input id="pcPromoNome" class="inp d-input" style="width:100%" placeholder="Terça da grande" value="${_pcEsc(e.nome)}" onchange="_pcPromoSet('nome',this.value)">
    ${lbl('Tipo')}
    ${_pcSeg(_PC_PROMO_TIPOS, e.tipo, '_pcPromoSetTipo')}
    ${lbl('Tamanho')}
    ${_pcSeg([['grande', 'Grande'], ['pequena', 'Pequena']], e.tamanho, '_pcPromoSetTam')}
    ${lbl('Regra')}
    ${valorCampo}
    ${lbl('Quando')}
    <div style="display:flex;gap:4px;flex-wrap:wrap">${_PC_DIAS.map((d, i) => { const on = e.dias.includes(i); return `<button type="button" onclick="_pcPromoDia(${i})" class="btn d-btn btn-xs d-btn-xs ${on ? 'btn-primary d-btn-primary' : 'btn-outline'}">${d}</button>`; }).join('')}
      <span style="font-size:var(--text-2xs);color:var(--muted);align-self:center;margin-left:4px">${e.dias.length ? '' : 'nenhum marcado = todos os dias'}</span></div>
    <div style="display:flex;gap:10px;align-items:center;margin-top:10px;font-size:var(--text-sm);flex-wrap:wrap">
      De <input type="date" class="inp d-input" value="${e.inicio || ''}" onchange="_pcPromoSet('inicio',this.value)" style="width:auto;padding:5px 8px">
      até <input type="date" class="inp d-input" value="${e.fim || ''}" onchange="_pcPromoSet('fim',this.value)" style="width:auto;padding:5px 8px">
      <span style="font-size:var(--text-2xs);color:var(--muted)">fim em branco = sem data para acabar</span>
    </div>
    ${lbl('Sabores na promoção')}
    <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcPromoSabores()">${lc('list', 12, 'currentColor')} ${r.linhas.length ? `${r.linhas.length} sabor${r.linhas.length === 1 ? '' : 'es'} · editar` : 'Escolher sabores'}</button>
    ${r.semPreco ? `<span style="font-size:var(--text-2xs);color:var(--warning-fg);margin-left:6px">${r.semPreco} sem preço na subaba Pizzas</span>` : ''}
    ${resumo}
    ${tabela}
    <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:18px">
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" onclick="this.closest('.overlay').remove()">Cancelar</button>
      <button class="btn d-btn btn-primary d-btn-primary btn-sm d-btn-sm" onclick="_pcPromoSalvar(this)">Salvar promoção</button>
    </div>
  </div>`;
}
function _pcPromoSetTipo(t) { _pcPromoGuardarNome(); _pcPromoEd.tipo = t; _pcPromoEd.valor = 0; _pcPromoRefresh(); }
function _pcPromoSetTam(t) { _pcPromoGuardarNome(); _pcPromoEd.tamanho = t; _pcPromoRefresh(); }
function _pcPromoGuardarNome() { const v = document.getElementById('pcPromoNome')?.value; if (v != null) _pcPromoEd.nome = v; }

function _pcPromoMut(id, fn) {
  const arr = _pcPromos(); const pr = arr.find(x => x.id === id); if (!pr) return;
  fn(pr); _pcSalvarPromos(arr); renderVendasPrecos();
}
function _pcPromoPausar(id) { _pcPromoMut(id, pr => { pr.pausada = !pr.pausada; }); }
function _pcPromoDuplicar(id) {
  const arr = _pcPromos(); const pr = arr.find(x => x.id === id); if (!pr) return;
  const n = JSON.parse(JSON.stringify(pr)); n.id = Date.now(); n.nome = pr.nome + ' (cópia)'; n.pausada = true;
  arr.push(n); _pcSalvarPromos(arr); renderVendasPrecos();
}
function _pcPromoRemover(id) {
  if (!confirm('Remover esta promoção?')) return;
  _pcSalvarPromos(_pcPromos().filter(x => x.id !== id)); renderVendasPrecos();
}

let _pcPromoFiltro = 'ativas'; // 'ativas' (no ar + agendadas + pausadas) | 'todas'
function _pcSetPromoFiltro(v) { _pcPromoFiltro = v; renderVendasPrecos(); }

function pcRenderPromos(el) {
  const cfg = _pcConfig(), meta = cfg.metaCmvSite, teto = _pcTetoPromo(cfg);
  const todas = _pcPromos().map(pr => ({ pr, st: _pcPromoStatus(pr), r: _pcPromoCalc(pr) }))
    .sort((a, b) => a.st.ord - b.st.ord || (a.pr.inicio || '').localeCompare(b.pr.inicio || ''));
  const encerradas = todas.filter(x => x.st.id === 'encerrada').length;
  const lista = _pcPromoFiltro === 'todas' ? todas : todas.filter(x => x.st.id !== 'encerrada');
  const noAr = todas.filter(x => x.st.id === 'noar');
  const estourando = todas.filter(x => x.st.id !== 'encerrada' && x.r.pior && x.r.pior.cmv > teto).length;

  const card = ({ pr, st, r }) => {
    const cmv = r.pior?.cmv || 0;
    const corBarra = !cmv ? 'var(--border)' : cmv <= meta ? 'var(--success-fg)' : cmv <= teto ? 'var(--warning-fg)' : 'var(--danger-fg)';
    const dias = pr.dias?.length ? pr.dias.map(d => _PC_DIAS[d]).join(', ') : 'Todos os dias';
    const periodo = pr.fim ? `${_pcDataBr(pr.inicio)} a ${_pcDataBr(pr.fim)}` : pr.inicio ? `desde ${_pcDataBr(pr.inicio)}` : 'sem data';
    return `<div class="card d-card ds-card" style="padding:14px 16px;display:flex;flex-direction:column;gap:6px;${st.id === 'encerrada' || st.id === 'pausada' ? 'opacity:.75' : ''}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <span class="badge d-badge d-badge-soft d-badge-sm ${st.cls}">${st.label}</span>
        <span style="font-size:var(--text-2xs);color:var(--muted)">${dias}</span>
      </div>
      <div style="font-weight:700;font-size:var(--text-md);margin-top:2px">${_pcEsc(pr.nome)}</div>
      <div style="font-size:var(--text-sm)">${_pcPromoRegra(pr)}</div>
      <div style="font-size:var(--text-2xs);color:var(--muted)">${r.linhas.length} sabores · ${periodo}${pr.tipo === 'cashback' && pr.pedidoMin ? ` · pedido mín. R$ ${fmt(pr.pedidoMin)}` : ''}</div>
      <div style="height:6px;background:var(--surface2);border-radius:3px;margin-top:6px;overflow:hidden">
        <div style="width:${Math.min(100, cmv / teto * 100)}%;height:6px;background:${corBarra}"></div>
      </div>
      <div style="font-size:var(--text-xs);color:${corBarra === 'var(--border)' ? 'var(--muted)' : corBarra}">
        ${r.pior ? `CMV ${_pcPromoFaixaTxt(r)} · teto ${fmt(teto)}%${cmv > teto ? ' · estoura' : ''}` : 'Sem preço no site para calcular'}
        ${r.semPreco ? `<span style="color:var(--warning-fg)"> · ${r.semPreco} sem preço</span>` : ''}
      </div>
      <div style="display:flex;gap:2px;justify-content:flex-end;margin-top:4px">
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcPromoPausar(${pr.id})" title="${pr.pausada ? 'Retomar' : 'Pausar'}">${lc(pr.pausada ? 'play-circle' : 'pause-circle', 13, 'currentColor')}</button>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcAbrirPromo(${pr.id})" title="Editar">${lc('edit-2', 13, 'currentColor')}</button>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcPromoDuplicar(${pr.id})" title="Duplicar (fica pausada)">${lc('copy', 13, 'currentColor')}</button>
        <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" onclick="_pcPromoRemover(${pr.id})" title="Remover">${lc('trash-2', 13, 'currentColor')}</button>
      </div>
    </div>`;
  };

  const nova = `<button type="button" class="card d-card ds-card" onclick="_pcAbrirPromo()" style="padding:14px 16px;border:1.5px dashed var(--border);background:transparent;cursor:pointer;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-height:180px;color:var(--muted)">
    ${lc('plus', 18, 'currentColor')}
    <span style="font-size:var(--text-sm);font-weight:600">Nova promoção</span>
    <span style="font-size:var(--text-2xs)">preço fixo · % off · leve X pague Y · cashback</span>
  </button>`;

  el.innerHTML = `<div style="font-size:var(--text-sm);color:var(--muted);margin-bottom:14px">Promoções exclusivas do site. O CMV aparece como faixa (de um sabor a outro) e o teto de ${fmt(teto)}% é conferido no sabor de CMV mais alto. No preço fixo, o valor é o "a partir de" e os outros sabores somam o adicional.</div>
    <div style="display:flex;gap:10px;flex-wrap:wrap;margin-bottom:16px">
      ${_pcKpi('No ar agora', noAr.length)}
      ${_pcKpi(`Estourando o teto de ${fmt(teto)}%`, estourando, estourando ? 'var(--danger-fg)' : 'var(--success-fg)')}
      ${_pcKpi('Agendadas', todas.filter(x => x.st.id === 'agendada').length)}
    </div>
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;gap:8px;flex-wrap:wrap">
      <div role="tablist" class="d-tabs d-tabs-box d-tabs-xs">
        <button type="button" role="tab" class="d-tab${_pcPromoFiltro === 'ativas' ? ' d-tab-active' : ''}" onclick="_pcSetPromoFiltro('ativas')">Ativas</button>
        <button type="button" role="tab" class="d-tab${_pcPromoFiltro === 'todas' ? ' d-tab-active' : ''}" onclick="_pcSetPromoFiltro('todas')">Todas${encerradas ? ` (${encerradas} encerrada${encerradas === 1 ? '' : 's'})` : ''}</button>
      </div>
      <button class="btn d-btn btn-primary d-btn-primary btn-xs d-btn-xs" onclick="_pcAbrirPromo()">+ Nova promoção</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:12px">
      ${lista.map(card).join('')}${nova}
    </div>`;
}
