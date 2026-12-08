/**
 * VTP Compras — Vai Ter Pizza!
 * cp-por-insumo.js — Novo pedido "por insumo"
 *
 * Alternativa ao "por fornecedor": a tela mostra todos os insumos com estoque,
 * mín/ideal, sugerido e processados (mesmos filtros). O usuário adiciona (+) o que
 * quer comprar e escolhe o fornecedor na própria linha (já vem o da última compra
 * ou o único habilitado). Ao concluir, os itens viram um rascunho por fornecedor
 * (entram no rascunho que já existir no ciclo — um pedido por fornecedor).
 *
 * Regras:
 *  - Insumo que já está em algum pedido aberto do ciclo é sinalizado (pode adicionar).
 *  - Fornecedor com pedido já em cotação/aprovação/aprovado fica travado (não recebe itens).
 *  - "Adicionar sugeridos" pede confirmação mostrando o que entra por fornecedor;
 *    pula insumos já em pedido e os sem fornecedor livre.
 *  - Fornecedor fora dos habilitados do insumo: habilita ao concluir (como o "Habilitar").
 */

let _piAtual = null;
const _PI_TRAVA = ['cotacao', 'devolvido', 'aprovacao', 'aprovado'];

// ── Escolha do modo no "Novo pedido" ──
function _pdNovoModo(m) {
  document.querySelectorAll('#ovPdNovo .pdModo').forEach(b => {
    const on = b.dataset.m === m;
    b.style.borderColor = on ? 'var(--purple)' : 'var(--border)';
    b.style.background = on ? 'var(--purple-xlight)' : 'var(--card-bg)';
  });
  document.getElementById('pdNovoForn').style.display = m === 'forn' ? '' : 'none';
  const s = document.getElementById('ovPdNovo-salvar');
  s.textContent = m === 'forn' ? 'Montar pedido' : 'Abrir lista de insumos';
  s.setAttribute('onclick', m === 'forn' ? '_pdCriar()' : "document.getElementById('ovPdNovo')?.remove();_piAbrir()");
}

// ── Editor ──
function _piTravados() {
  const s = new Map();
  for (const p of (_pdDados?.pedidos || [])) if (_PI_TRAVA.includes(p.status)) s.set(p.fornecedor_id, PD_STATUS[p.status]?.label || p.status);
  return s;
}
function _piFornPadrao(it, trav) {
  const hab = _clFornsDoItem(it).filter(f => cpFornecedor(f) && !trav.has(f));
  if (it.supIdExclusivo && hab.includes(it.supIdExclusivo)) return it.supIdExclusivo;
  const ult = estUltimoPreco(it.id)?.fornecedorId;
  if (ult && hab.includes(ult)) return ult;
  return hab.length === 1 ? hab[0] : (hab[0] || null);
}

async function _piAbrir() {
  document.getElementById('ovPiEd')?.remove();
  const ov = document.createElement('div'); ov.className = 'overlay open'; ov.id = 'ovPiEd';
  ov.innerHTML = `<div class="modal" style="width:1200px;max-width:calc(100vw - 24px);height:calc(100vh - 32px);display:flex;flex-direction:column;padding:0" onclick="event.stopPropagation()">
    <div style="padding:18px 22px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;gap:12px;align-items:flex-start">
      <div><div style="font-size:var(--text-xs);color:var(--muted);font-weight:700">Novo pedido · por insumo</div>
        <div style="font-size:var(--text-xl);font-weight:800">Escolha os insumos</div>
        <div style="font-size:var(--text-sm);color:var(--muted);margin-top:2px">Adicione com + e confira o fornecedor. Ao concluir, vira um rascunho por fornecedor.</div></div>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" onclick="_piFechar()">${lc('x', 16, 'currentColor')}</button>
    </div>
    <div id="piBody" style="flex:1;overflow-y:auto;padding:14px 22px"><div style="padding:60px;text-align:center;color:var(--muted)">${lc('refresh-cw', 16, 'currentColor')} Calculando estoque…</div></div>
    <div id="piFoot" style="padding:12px 22px;border-top:1px solid var(--border)"></div>
  </div>`;
  document.body.appendChild(ov);
  try { if (!_pdDados) await _pdCarregar(); } catch (e) { console.warn('[por insumo] pedidos:', e.message); }
  let saldos = null;
  try { saldos = await estSaldos(); } catch (e) { console.warn('[por insumo] saldo:', e.message); }
  cpProcPreparar(saldos);
  const trav = _piTravados();
  const linhas = new Map();
  for (const it of items.filter(i => i.active !== false && !i.isProd)) {
    const saldo = saldos?.porItem.get(it.id)?.total ?? (Number(it.qty) || 0);
    const terceiro = Math.max(0, saldos?.porItem.get(it.id)?.terceiro || 0);
    const outros = _pdEmOutros(it.id, null);
    const jaPedido = outros.reduce((s, o) => s + o.qtd, 0);
    const sugerida = Math.max(0, _estRound(_clSugestao(it, saldo) - jaPedido));
    const forn = _piFornPadrao(it, trav);
    linhas.set(it.id, { item: it, saldo, terceiro, outros, sugerida, forn, ap: cpApPadrao(it), n: null, add: false, preco: forn ? _pdPrecoEst(it, forn) : 0 });
  }
  _piAtual = { linhas, trav, q: '', filtro: 'sugestao', cats: new Set(), forn: null };
  _piRender();
}

const PI_FILTROS = {
  sugestao:   { label: 'Precisa comprar',  teste: x => x.sugerida > 0 },
  zerado:     { label: 'Zerados',          teste: x => x.saldo <= 0.0005 },
  minimo:     { label: 'Abaixo do mínimo', teste: x => x.item.min > 0 && x.saldo < x.item.min },
  adicionados:{ label: 'Adicionados',      teste: x => x.add },
  todos:      { label: 'Todos',            teste: () => true },
};

function _piVisiveis() {
  const a = _piAtual, q = a.q.toLowerCase();
  return [...a.linhas.values()]
    .filter(x => !a.cats.size || a.cats.has(x.item.cat || 'Outros'))
    .filter(x => !a.forn || x.forn === a.forn)
    .filter(x => PI_FILTROS[a.filtro].teste(x))
    .filter(x => !q || x.item.name.toLowerCase().includes(q) || (x.item.cat || '').toLowerCase().includes(q));
}

function _piRender() {
  const a = _piAtual; if (!a) return;
  const todas = [...a.linhas.values()];
  const naCat = x => (!a.cats.size || a.cats.has(x.item.cat || 'Outros')) && (!a.forn || x.forn === a.forn);
  const conta = f => todas.filter(naCat).filter(PI_FILTROS[f].teste).length;
  const vis = _piVisiveis();
  const porCat = {};
  vis.forEach(x => { (porCat[x.item.cat || 'Outros'] ||= []).push(x); });
  const th = (t, al = 'right', w = '') => `<th style="padding:8px 10px;text-align:${al};font-size:var(--text-xs);font-weight:700;color:var(--muted);white-space:nowrap;${w ? `width:${w}` : ''}">${t}</th>`;
  const chip = (on, txt, fn, n) => `<button onclick="${fn}" style="display:inline-flex;align-items:center;gap:6px;padding:5px 11px;border-radius:var(--radius-selector);font-size:var(--text-sm);font-weight:600;font-family:inherit;cursor:pointer;
    border:1px solid ${on ? 'var(--purple)' : 'var(--border)'};background:${on ? 'var(--purple-xlight)' : 'var(--card-bg)'};color:${on ? 'var(--purple)' : 'var(--text2)'}">${on && n === undefined ? lc('check', 12, 'currentColor') : ''}${txt}${n !== undefined ? ` <span style="opacity:.75">${n}</span>` : ''}</button>`;
  const catsLista = [...new Set(todas.map(x => x.item.cat || 'Outros'))].sort();
  const nSug = vis.filter(x => !x.add && x.sugerida > 0 && x.forn && !x.outros.length && !(x.terceiro > 0)).length;
  const fornsLista = [...new Set(todas.map(x => x.forn).filter(Boolean))].map(f => cpFornecedor(f)).filter(Boolean).sort((p, q) => p.name.localeCompare(q.name));
  document.getElementById('piBody').innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
      <input class="inp d-input" id="piBusca" placeholder="Buscar insumo…" value="${_estEsc(a.q)}" style="flex:1;min-width:200px;max-width:360px;font-size:var(--text-md)"
        oninput="_piAtual.q=this.value;clearTimeout(window._piQT);window._piQT=setTimeout(()=>{_piRender();const b=document.getElementById('piBusca');b.focus();b.setSelectionRange(b.value.length,b.value.length)},200)">
      <select class="inp d-select" style="width:auto;max-width:220px;font-size:var(--text-sm)" onchange="_piAtual.forn=+this.value||null;_piRender()">
        <option value="">Todos os fornecedores</option>${fornsLista.map(s => `<option value="${s.id}"${s.id === a.forn ? ' selected' : ''}>${_estEsc(s.name)}</option>`).join('')}</select>
      <button class="btn d-btn btn-outline btn-sm d-btn-sm" style="margin-left:auto;white-space:nowrap" onclick="_piSugeridosConfirmar()" title="Mostra o que vai entrar antes de adicionar">${lc('check-square', 14, 'currentColor')} Adicionar sugeridos (${nSug})</button>
    </div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:8px">
      ${Object.entries(PI_FILTROS).map(([id, f]) => chip(a.filtro === id, f.label, `_piAtual.filtro='${id}';_piRender()`, conta(id))).join('')}
    </div>
    ${catsLista.length > 1 ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;margin-bottom:12px">
      <span style="font-size:var(--text-xs);font-weight:700;color:var(--muted);margin-right:2px">Categorias</span>
      ${chip(!a.cats.size, 'Todas', '_piAtual.cats.clear();_piRender()')}
      ${catsLista.map(c => chip(a.cats.has(c), _estEsc(c.charAt(0) + c.slice(1).toLowerCase()), `_piToggleCat(${JSON.stringify(c).replace(/"/g, '&quot;')})`)).join('')}
    </div>` : ''}
    ${vis.length ? `<div style="border:1px solid var(--border);border-radius:var(--radius-field);overflow-x:auto">
        <table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-md)">
          <thead style="background:var(--surface2)"><tr>${th('Insumo', 'left')}${th('Estoque', 'right', '100px')}${th('Mín / ideal', 'right', '100px')}${th('Sugerido', 'right', '110px')}${th('Fornecedor', 'left', '190px')}${th('Comprar', 'right', '230px')}</tr></thead>
          <tbody>${Object.keys(porCat).sort().map(cat => `<tr><td colspan="6" style="padding:6px 10px;background:var(--surface2);border-top:1px solid var(--border);font-size:var(--text-xs);font-weight:800;color:var(--text2);">${_estEsc(cat)} <span style="font-weight:600;color:var(--muted)">· ${porCat[cat].length}</span></td></tr>
            ${porCat[cat].sort((x, y) => x.item.name.localeCompare(y.item.name)).map(_piLinhaHtml).join('')}`).join('')}</tbody>
        </table></div>`
      : `<div style="padding:40px;text-align:center;color:var(--muted)">Nenhum insumo com esses filtros.</div>`}`;
  _piRodape();
}

function _piToggleCat(c) { const s = _piAtual.cats; if (s.has(c)) s.delete(c); else s.add(c); _piRender(); }

// Texto abaixo da quantidade: conversão para a unidade base + estimado
function _piConvTxt(x) {
  const q = _pdQtd(x), u = x.item.unit || 'un';
  return [x.ap && q > 0 ? `= ${_estQ(q)} ${u}` : '', x.preco ? _estR(q * x.preco) : 'sem preço'].filter(Boolean).join(' · ');
}

function _piLinhaHtml(x) {
  const a = _piAtual, it = x.item, id = it.id, u = it.unit || 'un';
  const corSaldo = it.min > 0 && x.saldo < it.min ? 'var(--danger-fg)' : 'var(--text)';
  const sugN = _pdSugN(x);
  const unSug = x.ap ? x.ap.nome : u;
  const sug = x.sugerida > 0 ? `${x.ap ? sugN : _estQ(sugN)} ${_estEsc(unSug)}` : '—';
  const badge = (cls, txt, tit = '') => `<span class="badge d-badge d-badge-soft d-badge-sm ${cls}" style="font-size:var(--text-2xs)"${tit ? ` title="${_estEsc(tit)}"` : ''}>${txt}</span>`;
  const jaQtd = x.outros.reduce((s, o) => s + o.qtd, 0);
  const selos = [
    _clSituacao(x),
    x.outros.length ? badge('b-gray', `Já pedido ${_estQ(jaQtd)} ${_estEsc(u)}`, x.outros.map(o => `${o.forn}: ${_estQ(o.qtd)} ${u} · ${PD_STATUS[o.status]?.label || o.status}`).join('\n')) : '',
    x.terceiro > 0 ? badge('b-purple', `Na ${_estEsc(estTerceiroDoItem(it) ? estCentroLabel(estTerceiroDoItem(it)) : 'Gráfica')} ${_estQ(x.terceiro)} ${_estEsc(u)}`, 'Tem saldo guardado em terceiro: solicite entrega em vez de comprar') : '',
  ].filter(Boolean).join('');
  // Fornecedor: select discreto (sem borda); habilitados primeiro, travados desabilitados
  const hab = new Set(_clFornsDoItem(it).filter(f => cpFornecedor(f)));
  const todos = (typeof suppliers !== 'undefined' ? suppliers : []).filter(s => s.active !== false).sort((p, q) => p.name.localeCompare(q.name));
  const opt = s => { const t = a.trav.get(s.id); return `<option value="${s.id}"${s.id === x.forn ? ' selected' : ''}${t ? ' disabled' : ''}>${_estEsc(s.name)}${t ? ` — pedido ${_estEsc(t.toLowerCase())}` : ''}</option>`; };
  const falta = !x.forn;
  const selForn = `<select id="piForn${id}" title="Trocar fornecedor" onchange="_piSetForn(${id}, this.value)"
      style="width:100%;max-width:180px;border:1px solid ${falta && x.add ? 'var(--danger-fg)' : 'transparent'};background:transparent;border-radius:var(--radius-sm);padding:4px 2px;font-family:inherit;font-size:var(--text-sm);cursor:pointer;text-overflow:ellipsis;
      color:${falta ? 'var(--danger-fg)' : 'var(--text2)'};font-weight:${falta ? 700 : 500}" onmouseover="this.style.borderColor='var(--border)'" onmouseout="this.style.borderColor='${falta && x.add ? 'var(--danger-fg)' : 'transparent'}'">
      <option value=""${x.forn ? '' : ' selected'}>Escolher fornecedor</option>
      ${hab.size ? `<optgroup label="Habilitados">${todos.filter(s => hab.has(s.id)).map(opt).join('')}</optgroup>` : ''}
      <optgroup label="${hab.size ? 'Outros (habilita ao concluir)' : 'Fornecedores (habilita ao concluir)'}">${todos.filter(s => !hab.has(s.id)).map(opt).join('')}</optgroup></select>`;
  const ops = cpApOpcoes(it, x.ap);
  const sel = ops.findIndex(o => (o.nome || null) === (x.ap?.nome || null) && Math.abs(o.fator - _pdF(x)) < 1e-6);
  const nBtn = sugN > 0 ? `${x.ap ? sugN : _estQ(sugN)} ${_estEsc(unSug)}` : `1 ${_estEsc(unSug)}`;
  const comprar = x.add ? `<div style="display:flex;align-items:center;gap:6px;justify-content:flex-end">
      <input class="inp d-input" type="text" inputmode="decimal" value="${cpFmtNum(x.n)}" style="width:64px;text-align:right;font-weight:700;padding:5px 8px" oninput="_piSetN(${id}, this.value)">
      ${ops.length > 1 ? `<select class="inp d-select" style="width:auto;max-width:120px;font-size:var(--text-sm);padding:5px 6px" onchange="_piSetAp(${id}, this.value)">${ops.map((o, k) => `<option value="${k}"${k === sel ? ' selected' : ''}>${o.nome ? _estEsc(o.nome) : _estEsc(u)}</option>`).join('')}</select>` : `<span style="font-size:var(--text-sm);color:var(--text2)">${_estEsc(u)}</span>`}
      <button class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" title="Tirar do pedido" onclick="_piToggle(${id})" style="padding:4px;color:var(--muted)">${lc('x', 15, 'currentColor')}</button></div>
    <div id="piConv${id}" style="font-size:var(--text-2xs);color:var(--muted);margin-top:3px;padding-right:30px">${_piConvTxt(x)}</div>`
    : `<button class="btn d-btn btn-outline btn-xs d-btn-xs" title="Adicionar ao pedido" onclick="_piToggle(${id})" style="color:var(--purple);border-color:var(--purple);white-space:nowrap">${lc('plus', 13, 'currentColor')} ${nBtn}</button>`;
  return `<tr style="border-top:1px solid var(--border);${x.add ? 'background:var(--purple-xlight)' : ''}">
    <td style="padding:9px 10px"><div style="font-weight:600">${_estEsc(it.name)}</div>
      ${selos ? `<div style="display:flex;gap:4px;flex-wrap:wrap;margin-top:3px">${selos}</div>` : ''}${cpProcChip(id, 'pi' + id)}</td>
    <td style="padding:9px 10px;text-align:right;white-space:nowrap;color:${corSaldo}">${_estQ(x.saldo)} ${_estEsc(u)}</td>
    <td style="padding:9px 10px;text-align:right;white-space:nowrap;color:var(--text2)">${it.min ? _estQ(it.min) : '—'} / ${it.ideal ? _estQ(it.ideal) : '—'}</td>
    <td style="padding:9px 10px;text-align:right;white-space:nowrap;color:${x.sugerida > 0 ? 'var(--purple)' : 'var(--muted)'};font-weight:600">${sug}</td>
    <td style="padding:9px 6px">${selForn}</td>
    <td style="padding:9px 10px;text-align:right">${comprar}</td>
  </tr>${cpProcLinhas(id, 'pi' + id, false, 3)}`;
}

function _piToggle(id) {
  const x = _piAtual.linhas.get(id);
  x.add = !x.add;
  if (x.add && !(x.n > 0)) x.n = _pdSugN(x) || 1;
  _piRender();
  if (x.add && !x.forn) { toast('Escolha o fornecedor deste insumo', 'info'); document.getElementById('piForn' + id)?.focus(); }
}
function _piSetForn(id, v) {
  const x = _piAtual.linhas.get(id);
  x.forn = v ? +v : null;
  x.preco = x.forn ? _pdPrecoEst(x.item, x.forn) : 0;
  if (!x.add && x.forn) { x.add = true; if (!(x.n > 0)) x.n = _pdSugN(x) || 1; }
  _piRender();
}
function _piSetN(id, v) {
  const x = _piAtual.linhas.get(id);
  x.n = cpNum(v);
  const c = document.getElementById('piConv' + id); if (c) c.textContent = _piConvTxt(x);
  _piRodape();
}
function _piSetAp(id, v) {
  const x = _piAtual.linhas.get(id);
  const o = cpApOpcoes(x.item, x.ap)[+v] || { nome: null, fator: 1 };
  const q = _pdQtd(x);
  x.ap = o.nome ? { nome: o.nome, fator: o.fator } : null;
  x.n = q > 0 ? (x.ap ? Math.ceil(q / o.fator - 1e-9) : _estRound(q)) : x.n;
  _piRender();
}

// Carrinho: um grupo por fornecedor
function _piGrupos() {
  const g = new Map();
  for (const x of _piAtual.linhas.values()) {
    if (!x.add) continue;
    const k = x.forn || 0;
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(x);
  }
  return g;
}
function _piRodape() {
  const g = _piGrupos();
  const semForn = g.get(0)?.length || 0;
  const pills = [...g.entries()].filter(([f]) => f).map(([f, ls]) => {
    const s = cpFornecedor(f), tot = ls.reduce((t, x) => t + _pdQtd(x) * x.preco, 0);
    const rasc = (_pdDados?.pedidos || []).some(p => p.fornecedor_id === f && p.status === 'montagem');
    const abaixo = s?.pedidoMinimo > 0 && tot < s.pedidoMinimo;
    return `<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:var(--radius-selector);font-size:var(--text-xs);border:1px solid ${abaixo ? 'var(--orange)' : 'var(--border)'};background:var(--card-bg)">
      <strong>${_estEsc(s?.name || 'Fornecedor')}</strong> ${ls.length} ${ls.length === 1 ? 'item' : 'itens'} · ${_estR(tot)}
      ${rasc ? '<span class="badge d-badge d-badge-soft d-badge-sm b-gray d-badge-neutral" style="font-size:var(--text-2xs)">soma ao rascunho</span>' : ''}
      ${abaixo ? `<span style="color:var(--orange-dark);font-weight:700">${lc('alert-triangle', 11, 'currentColor')} mín. ${_estR(s.pedidoMinimo)}</span>` : ''}</span>`;
  }).join('');
  const n = [...g.values()].reduce((t, l) => t + l.length, 0);
  const nForn = [...g.keys()].filter(Boolean).length;
  document.getElementById('piFoot').innerHTML = `
    ${n ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;max-height:84px;overflow-y:auto">${pills}
      ${semForn ? `<span style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border-radius:var(--radius-selector);font-size:var(--text-xs);border:1px solid var(--danger-fg);color:var(--danger-fg);font-weight:700;cursor:pointer" onclick="_piAtual.filtro='adicionados';_piRender()">${lc('alert-circle', 11, 'currentColor')} ${semForn} sem fornecedor</span>` : ''}</div>` : ''}
    <div style="display:flex;gap:8px;justify-content:flex-end;align-items:center">
      <span style="margin-right:auto;font-size:var(--text-sm);color:var(--muted)">${n ? `${n} ${n === 1 ? 'insumo' : 'insumos'} · ${nForn} ${nForn === 1 ? 'fornecedor' : 'fornecedores'}` : 'Nenhum insumo adicionado'}</span>
      <button class="btn d-btn btn-outline" onclick="_piFechar()">Cancelar</button>
      <button class="btn d-btn btn-primary d-btn-primary" ${n ? '' : 'disabled'} onclick="_piConcluir()">${lc('check', 14, '#fff')} Criar rascunhos${nForn ? ` (${nForn})` : ''}</button>
    </div>`;
}

// ── Adicionar sugeridos (com confirmação) ──
function _piSugeridosConfirmar() {
  const cand = _piVisiveis().filter(x => !x.add && x.sugerida > 0);
  const naGrafica = cand.filter(x => x.terceiro > 0).length;
  const resto = cand.filter(x => !(x.terceiro > 0));
  const ok = resto.filter(x => x.forn && !x.outros.length);
  const jaPedido = resto.filter(x => x.outros.length).length;
  const semForn = resto.filter(x => !x.forn && !x.outros.length).length;
  if (!ok.length) return toast('Nenhum sugerido para adicionar (já pedidos, sem fornecedor livre ou com saldo na Gráfica)', 'info');
  const g = new Map();
  ok.forEach(x => { if (!g.has(x.forn)) g.set(x.forn, []); g.get(x.forn).push(x); });
  window._piSugIds = ok.map(x => x.item.id);
  _estModal('ovPiSug', `Adicionar ${ok.length} ${ok.length === 1 ? 'insumo' : 'insumos'} sugeridos?`, `
    <div style="font-size:var(--text-sm);color:var(--text2);margin-bottom:10px">Entram com a quantidade sugerida, no fornecedor que aparece na linha. Confira antes:</div>
    <div style="display:flex;flex-direction:column;gap:8px;max-height:46vh;overflow-y:auto">
      ${[...g.entries()].map(([f, ls]) => `<div style="border:1px solid var(--border);border-radius:var(--radius-field);padding:8px 10px">
        <div style="font-weight:700;font-size:var(--text-sm);margin-bottom:4px">${_estEsc(cpFornecedor(f)?.name || 'Fornecedor')} · ${ls.length}</div>
        <div style="font-size:var(--text-xs);color:var(--text2);line-height:1.6">${ls.map(x => `${_estEsc(x.item.name)} — ${x.ap ? `${_pdSugN(x)} ${_estEsc(x.ap.nome)}` : `${_estQ(_pdSugN(x))} ${_estEsc(x.item.unit || 'un')}`}`).join('<br>')}</div></div>`).join('')}
    </div>
    ${jaPedido || semForn || naGrafica ? `<div style="margin-top:10px;font-size:var(--text-xs);color:var(--orange-dark);line-height:1.5">Ficam de fora: ${[jaPedido && `${jaPedido} já em pedido deste ciclo`, semForn && `${semForn} sem fornecedor livre`, naGrafica && `${naGrafica} com saldo na Gráfica (solicite entrega)`].filter(Boolean).join(' · ')}. Adicione à mão se precisar.</div>` : ''}`,
    '_piSugeridosAplicar()', `Adicionar ${ok.length}`, 560);
}
function _piSugeridosAplicar() {
  document.getElementById('ovPiSug')?.remove();
  for (const id of (window._piSugIds || [])) {
    const x = _piAtual.linhas.get(id);
    if (!x || x.add) continue;
    x.add = true; x.n = _pdSugN(x) || 1;
  }
  toast(`${(window._piSugIds || []).length} insumos adicionados`, 'ok');
  window._piSugIds = null;
  _piRender();
}

// ── Concluir: um rascunho por fornecedor ──
async function _piConcluir() {
  const g = _piGrupos();
  if (g.get(0)?.length) { _piAtual.filtro = 'adicionados'; _piRender(); return toast('Escolha o fornecedor dos insumos marcados em vermelho', 'err'); }
  const adds = [...g.values()].flat();
  if (adds.some(x => !(x.n > 0))) return toast('Todo insumo adicionado precisa de quantidade', 'err');
  const trav = [...g.keys()].filter(f => _piAtual.trav.has(f));
  if (trav.length) return toast(`${cpFornecedor(trav[0])?.name || 'Fornecedor'} já tem pedido ${(_piAtual.trav.get(trav[0]) || '').toLowerCase()}: troque o fornecedor`, 'err');
  const btn = document.querySelector('#piFoot .btn-primary'); if (btn) { btn.disabled = true; btn.textContent = 'Salvando…'; }
  const user = estUsuario();
  let criados = 0, somados = 0, habilitou = false;
  try {
    await _pdCarregar();   // estado atual do quadro (evita duplicar rascunho)
    for (const [f, ls] of g) {
      const s = cpFornecedor(f);
      let p = _pdDados.pedidos.find(x => x.fornecedor_id === f && x.status === 'montagem');
      if (_pdDados.pedidos.some(x => x.fornecedor_id === f && _PI_TRAVA.includes(x.status))) throw new Error(`${s?.name || 'Fornecedor'} já tem pedido em andamento`);
      const existentes = p ? (_pdDados.porPedido.get(p.id) || []) : [];
      if (p) somados++; else { [p] = await cpInsert('cp_pedidos', { fornecedor_id: f, fornecedor_nome: s?.name || `Fornecedor ${f}`, status: 'montagem', criado_por: user }); criados++; }
      const novos = [];
      for (const x of ls) {
        const it = x.item;
        if (!_clFornsDoItem(it).includes(f)) {   // habilita o fornecedor no insumo
          it.supIds = [...new Set([...(it.supIds?.length ? it.supIds : it.supId ? [it.supId] : []), f])];
          if (it.supIdExclusivo && it.supIdExclusivo !== f) it.supIdExclusivo = null;
          habilitou = true;
        }
        const campos = { qtd_pedida: _estRound(_pdQtd(x)), apresentacao: x.ap || null, preco_combinado: x.preco || null, preco_referencia: x.preco || null };
        const ja = existentes.find(e => e.item_id === it.id);
        if (ja) await cpUpdate('cp_pedido_itens', ja.id, campos);
        else novos.push({ pedido_id: p.id, item_id: it.id, item_nome: it.name, unidade: it.unit || null, ...campos, criado_por: user });
      }
      if (novos.length) await cpInsert('cp_pedido_itens', novos);
      const subst = new Set(ls.map(x => x.item.id));
      const total = existentes.filter(e => !subst.has(e.item_id)).reduce((t, e) => t + (+e.qtd_pedida || 0) * (+e.preco_combinado || 0), 0)
        + ls.reduce((t, x) => t + _pdQtd(x) * x.preco, 0);
      await cpUpdate('cp_pedidos', p.id, { total_previsto: Math.round(total * 100) / 100 });
    }
    if (habilitou && typeof saveI === 'function') saveI();
    toast(`${criados ? `${criados} rascunho(s) criado(s)` : ''}${criados && somados ? ' · ' : ''}${somados ? `${somados} rascunho(s) atualizado(s)` : ''}`, 'ok');
    document.getElementById('ovPiEd')?.remove(); _piAtual = null;
    if (_cpAba === 'cotacao') await cpRenderAbaPedidos(true); else await _pdCarregar();
  } catch (e) {
    toast('Não consegui salvar: ' + e.message, 'err');
    if (btn) { btn.disabled = false; btn.textContent = 'Criar rascunhos'; }
    if (_cpAba === 'cotacao') cpRenderAbaPedidos(true);
  }
}

function _piFechar() {
  const n = _piAtual ? [..._piAtual.linhas.values()].filter(x => x.add).length : 0;
  const sair = () => { document.getElementById('ovPiEd')?.remove(); _piAtual = null; };
  if (!n) return sair();
  vtpConfirm({ title: 'Descartar os insumos adicionados?', message: `${n} insumo(s) adicionados não serão salvos.`, confirmLabel: 'Descartar', onConfirm: sair });
}
