/* CMV — ciclo (real), projetado (ficha × vendas), consumo de insumos e precificação */
(() => {
  const TABS = [
    { id: 'ciclo', label: 'CMV do ciclo', icon: 'bar-chart-2' }, { id: 'projetado', label: 'CMV projetado', icon: 'trending-up' },
    { id: 'consumo', label: 'Consumo de insumos', icon: 'package' }, { id: 'precos', label: 'Precificação', icon: 'tag' },
  ];
  const META = 30;
  const v = { ciclo: 'atual', consModo: 'ciclo', consCat: '', consAlerta: false, tam: 'G', s1: 'Calabresa', s2: 'Portuguesa' };
  const CICLOS = [['18/09', 31.8], ['25/09', 30.2], ['02/10', 32.9], ['09/10', 29.4], ['16/10', 31.1], ['23/10', 30.6]];
  const C = { ini: 18420, compras: 29880, fim: 17240, fat: 95850, vendasFicha: 27960, perdas: 820, baixas: 410 };
  const real = C.ini + C.compras - C.fim;
  const CONS = [
    ['Mussarela', 'Laticínios', 'kg', 412, 388, 38.9], ['Calabresa fatiada', 'Carnes', 'kg', 118, 116, 32.5], ['Farinha 00', 'Secos', 'kg', 640, 612, 6.2],
    ['Molho de tomate pelado', 'Secos', 'kg', 210, 201, 14.8], ['Catupiry', 'Laticínios', 'kg', 41, 33, 52], ['Peito de frango', 'Carnes', 'kg', 58, 57, 21.9],
    ['Chocolate ao leite', 'Doces', 'kg', 22, 21.5, 44], ['Caixa pizza G', 'Embalagem', 'un', 612, 598, 1.85], ['Orégano', 'Temperos', 'g', 2900, 2400, .09],
  ];
  const PRODS = [['Calabresa G', 'Grande Salgada', 188, 84.9, 23.1], ['Portuguesa G', 'Grande Salgada', 121, 89.9, 26.4], ['Frango c/ Catupiry G', 'Grande Salgada', 104, 89.9, 25.8], ['Quatro Queijos G', 'Grande Salgada', 77, 98.9, 34.6], ['Marguerita G', 'Grande Salgada', 62, 84.9, 21.4], ['Brigadeiro P', 'Pizza Doce', 72, 52.9, 12.9], ['Combo Família', 'Vai Ter Combo', 96, 148, 49.2], ['Coca-Cola 2L', 'Bebidas', 214, 16, 7.9]];
  const MEIA = { 'Calabresa': 11.2, 'Portuguesa': 13.6, 'Marguerita': 10.7, 'Frango c/ Catupiry': 12.9, 'Quatro Queijos': 17.3, 'Pepperoni': 14.8, 'Brigadeiro': 12.1 };
  const PLATS = [['Site / loja própria', 0, 2.49, 84.9], ['iFood', 12, 3.2, 99.9], ['99Food', 11, 3, 97.9]];
  const pct = (a, b) => b ? a / b * 100 : 0;
  const tone = p => p > META + 2 ? 'error' : p > META ? 'warning' : 'success';

  /* ═════════ CMV DO CICLO ═════════ */
  function tabCiclo() {
    const cmv = pct(real, C.fat), gap = real - C.vendasFicha - C.perdas - C.baixas;
    const max = Math.max(...CICLOS.map(c => c[1]), cmv);
    return `
      <div class="p-row"><select class="select select-sm" style="width:auto" id="cmvCiclo"><option value="atual">Ciclo atual (tempo real) · 23/10 a 30/10</option><option value="16">Ciclo fechado · 16/10 a 22/10</option><option value="09">Ciclo fechado · 09/10 a 15/10</option></select>
        ${v.ciclo === 'atual' ? `<div role="alert" class="alert alert-info alert-soft" style="padding:6px 12px">${ic('info', 15)}<span class="p-sm">Ciclo em aberto: o estoque final usa o saldo atual. Fecha com a contagem de CMV.</span><a class="btn btn-xs" href="#estoque/contagens">Ir para Contagem</a></div>` : ''}</div>
      <div class="p-grid p-g-2-1">
        <div class="card p-card"><div class="card-body">
          <h3 class="p-card-title">${ic('scale', 18)} Como o CMV foi calculado</h3>
          <div class="p-grid p-g4" style="gap:8px;align-items:center">
            ${[['Estoque inicial', C.ini, ''], ['+ Compras', C.compras, 'p-text-primary'], ['− Estoque final', C.fim, ''], ['= Consumo real', real, 'p-text-error']].map(([l, x, cl]) => `<div class="p-card" style="padding:12px;background:var(--color-base-200)"><span class="p-xs p-muted">${l}</span><div class="p-lg p-xb p-num ${cl}">${brl0(x)}</div></div>`).join('')}
          </div>
          <div class="p-row p-between" style="margin-top:6px"><span class="p-sm">Faturamento do ciclo <b class="p-num">${brl0(C.fat)}</b></span><span class="p-xs p-muted">Processados entram convertidos nos insumos pela ficha técnica</span></div>
        </div></div>
        <div class="card p-card"><div class="card-body" style="align-items:center;text-align:center">
          <span class="p-caps">CMV real</span>
          <div class="radial-progress" style="--value:${cmv / 50 * 100};--size:8rem;--thickness:10px;color:var(--color-${tone(cmv)})" role="progressbar"><b style="font-size:28px;color:var(--color-base-content)" class="p-num">${nf(cmv, 1)}%</b></div>
          <span class="badge badge-${tone(cmv)} badge-soft">meta ${META}% · ${cmv > META ? '+' : ''}${nf(cmv - META, 1)} p.p.</span>
        </div></div>
      </div>
      <div class="p-grid p-g2">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('activity', 18)} Linha do tempo do CMV</h3>
          <div class="p-bars" style="height:160px">${CICLOS.map(([d, x]) => `<div class="p-bar" style="height:${x / max * 100}%;background:var(--color-${tone(x)})" title="${d}: ${x}%"><span class="p-bar-tag">${nf(x, 1)}%</span></div>`).join('')}<div class="p-bar now" style="height:${cmv / max * 100}%"><span class="p-bar-tag p-text-primary">${nf(cmv, 1)}%</span></div></div>
          <div class="p-bars-x">${CICLOS.map(c => `<span>${c[0]}</span>`).join('')}<span class="p-b">atual</span></div>
          <span class="p-xs p-muted">linha da meta: ${META}%</span></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('alert-triangle', 18)} Onde está o GAP</h3>
          ${[['Vendas (ficha)', C.vendasFicha, 'primary'], ['Perdas registradas', C.perdas, 'warning'], ['Baixas (consumo interno, cortesia)', C.baixas, 'info'], ['Sem explicação', gap, 'error']].map(([l, x, t]) => `
            <div><div class="p-row p-between p-sm"><span>${l}</span><b class="p-num">${brl0(x)} <span class="p-xs p-muted">${nf(pct(x, real), 1)}%</span></b></div><progress class="progress progress-${t}" value="${pct(x, real)}" max="100"></progress></div>`).join('')}
          <p class="p-xs p-muted">O que não é explicado por venda, perda ou baixa costuma ser porcionamento acima da ficha ou erro de contagem.</p></div></div>
      </div>
      <div class="p-grid p-g3">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">Top 5 itens consumidos</h3>
          <ul class="list">${CONS.slice().sort((a, b) => b[3] * b[5] - a[3] * a[5]).slice(0, 5).map((x, i) => `<li class="list-row" style="padding:6px 0"><span class="badge badge-sm">${i + 1}</span><span class="p-grow p-sm">${x[0]}</span><b class="p-num p-sm">${brl0(x[3] * x[5])}</b></li>`).join('')}</ul></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title p-text-error">${ic('trending-up', 16)} Maiores aumentos de custo</h3>
          <table class="table table-xs"><thead><tr><th>Produto</th><th class="p-right">Anterior</th><th class="p-right">Atual</th></tr></thead><tbody>${[['Mussarela', 36.4, 38.9], ['Catupiry', 48, 52], ['Calabresa fatiada', 31.2, 32.5]].map(([n, a, b]) => `<tr><td>${n}</td><td class="p-right p-num">${brl(a)}</td><td class="p-right p-num p-text-error">${brl(b)} <span class="p-xs">+${nf(pct(b - a, a), 1)}%</span></td></tr>`).join('')}</tbody></table></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title p-text-success">${ic('trending-down', 16)} Maiores reduções de custo</h3>
          <table class="table table-xs"><thead><tr><th>Produto</th><th class="p-right">Anterior</th><th class="p-right">Atual</th></tr></thead><tbody>${[['Farinha 00', 6.6, 6.2], ['Peito de frango', 22.8, 21.9]].map(([n, a, b]) => `<tr><td>${n}</td><td class="p-right p-num">${brl(a)}</td><td class="p-right p-num p-text-success">${brl(b)} <span class="p-xs">${nf(pct(b - a, a), 1)}%</span></td></tr>`).join('')}</tbody></table></div></div>
      </div>`;
  }

  /* ═════════ CMV PROJETADO ═════════ */
  function tabProjetado() {
    const fat = PRODS.reduce((s, p) => s + p[2] * p[3], 0), cus = PRODS.reduce((s, p) => s + p[2] * p[4], 0);
    return `
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Faturamento', brl0(fat), 'produtos com ficha', 'dollar-sign')}
        ${UI.stat('Custo pela ficha', brl0(cus), 'ficha técnica × vendas', 'package', 'secondary')}
        ${UI.stat('CMV projetado', nf(pct(cus, fat), 1) + '%', `real do ciclo: ${nf(pct(real, C.fat), 1)}%`, 'pie-chart', tone(pct(cus, fat)))}
        ${UI.stat('Lucro bruto', brl0(fat - cus), 'antes de taxas e logística', 'trending-up', 'success')}
      </div>
      <div role="alert" class="alert alert-warning alert-soft">${ic('alert-triangle', 16)}<span class="p-sm"><b>3 produtos sem ficha técnica</b> ficam fora do projetado. Cadastre a ficha em Configurações → Produtos.</span><a class="btn btn-xs" href="#configuracoes/produtos">Abrir</a></div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table table-sm">
        <thead><tr><th>Categoria / Produto</th><th class="p-right">Qtde vendida</th><th class="p-right">Preço médio</th><th class="p-right">Custo unit.</th><th class="p-right">Receita</th><th class="p-right">Custo total</th><th class="p-right">CMV</th><th class="p-right">Lucro</th></tr></thead>
        <tbody>${[...new Set(PRODS.map(p => p[1]))].map(cat => {
          const ps = PRODS.filter(p => p[1] === cat), r = ps.reduce((s, p) => s + p[2] * p[3], 0), c = ps.reduce((s, p) => s + p[2] * p[4], 0);
          return `<tr style="background:var(--color-base-200)"><td class="p-b">${cat}</td><td></td><td></td><td></td><td class="p-right p-num p-b">${brl0(r)}</td><td class="p-right p-num p-b">${brl0(c)}</td><td class="p-right"><span class="badge badge-sm badge-${tone(pct(c, r))} badge-soft">${nf(pct(c, r), 1)}%</span></td><td class="p-right p-num p-b">${brl0(r - c)}</td></tr>`
            + ps.map(p => `<tr><td style="padding-left:28px">${p[0]}</td><td class="p-right p-num">${p[2]}</td><td class="p-right p-num">${brl(p[3])}</td><td class="p-right p-num">${brl(p[4])}</td><td class="p-right p-num">${brl0(p[2] * p[3])}</td><td class="p-right p-num">${brl0(p[2] * p[4])}</td><td class="p-right p-num p-text-${tone(pct(p[4], p[3]))}">${nf(pct(p[4], p[3]), 1)}%</td><td class="p-right p-num">${brl0(p[2] * (p[3] - p[4]))}</td></tr>`).join('');
        }).join('')}</tbody>
      </table></div></div>`;
  }

  /* ═════════ CONSUMO DE INSUMOS ═════════ */
  function tabConsumo() {
    const lin = CONS.filter(x => (!v.consCat || x[1] === v.consCat) && (!v.consAlerta || Math.abs(pct(x[3] - x[4], x[4])) > 5));
    const alerta = CONS.filter(x => Math.abs(pct(x[3] - x[4], x[4])) > 5).length;
    return `
      <div class="p-row">${UI.chips('modo', [{ id: 'ciclo', label: 'Por ciclo' }, { id: 'periodo', label: 'Por período' }], v.consModo)}
        <select class="select select-sm" style="width:auto" id="cCat"><option value="">Todas as categorias</option>${[...new Set(CONS.map(x => x[1]))].map(c => `<option ${v.consCat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
        <label class="p-row nowrap p-sm"><input type="checkbox" class="toggle toggle-sm toggle-error" id="cAlerta" ${v.consAlerta ? 'checked' : ''}> Só itens em alerta <span class="badge badge-sm badge-error">${alerta}</span></label></div>
      <p class="p-xs p-muted">Consumo real = contagem. Consumo digital = vendas pela ficha + saídas registradas. Diferença acima de 5% entra em alerta.</p>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Insumo</th><th class="p-right">Consumo real</th><th class="p-right">Digital</th><th class="p-right">Diferença</th><th class="p-right">Dif. %</th><th class="p-right">Valor da dif.</th><th class="p-right">Custo un.</th></tr></thead>
        <tbody>${lin.map((x, k) => { const d = x[3] - x[4], dp = pct(d, x[4]); return `<tr class="p-clickable" data-ins="${CONS.indexOf(x)}">
          <td><b>${x[0]}</b><div class="p-xs p-muted">${x[1]}</div></td><td class="p-right p-num">${nf(x[3], x[2] === 'kg' ? 1 : 0)} ${x[2]}</td><td class="p-right p-num p-muted">${nf(x[4], x[2] === 'kg' ? 1 : 0)} ${x[2]}</td>
          <td class="p-right p-num">${d > 0 ? '+' : ''}${nf(d, x[2] === 'kg' ? 1 : 0)} ${x[2]}</td>
          <td class="p-right">${Math.abs(dp) > 5 ? `<span class="badge badge-error badge-sm">${nf(dp, 1)}%</span>` : `<span class="p-num p-sm">${nf(dp, 1)}%</span>`}</td>
          <td class="p-right p-num ${d * x[5] > 100 ? 'p-text-error p-b' : ''}">${brl(d * x[5])}</td><td class="p-right p-num p-muted">${brl(x[5])}</td></tr>`; }).join('') || `<tr><td colspan="7">${UI.empty('package', 'Nenhum consumo no período com esses filtros', '')}</td></tr>`}</tbody>
      </table></div></div>`;
  }
  function modalInsumo(x) {
    const dias = [12, 18, 31, 34, 22, 9, 11, 14, 19, 35, 38, 25, 10, 13].map(n => n * x[3] / 280);
    const max = Math.max(...dias);
    App.modal(`<div class="p-row p-between"><div><span class="p-caps">${x[1]}</span><h3 class="p-lg p-xb">${x[0]}</h3></div><span class="badge badge-${Math.abs(pct(x[3] - x[4], x[4])) > 5 ? 'error' : 'success'} badge-soft">${nf(pct(x[3] - x[4], x[4]), 1)}% real × digital</span></div>
      <div class="p-grid p-g4" style="gap:8px;margin:12px 0">${[['Média por dia', nf(x[3] / 14, 1) + ' ' + x[2]], ['Dia de maior consumo', 'Sáb 25/10'], ['Menor preço (12 meses)', brl(x[5] * .86)], ['Maior preço (12 meses)', brl(x[5] * 1.04)]].map(([l, t]) => `<div class="p-card" style="padding:10px"><span class="p-xs p-muted">${l}</span><div class="p-b p-sm">${t}</div></div>`).join('')}</div>
      <h4 class="p-caps">Consumo digital, dia a dia</h4>
      <div class="p-bars" style="height:140px">${dias.map(d => `<div class="p-bar ${d === max ? 'peak' : ''}" style="height:${d / max * 100}%"></div>`).join('')}</div>
      <div class="p-bars-x">${dias.map((_, i) => `<span>${17 + i}</span>`).join('')}</div>
      <div class="modal-action"><button class="btn" onclick="App.closeModal()">Fechar</button></div>`, { wide: true });
  }

  /* ═════════ PRECIFICAÇÃO ═════════ */
  function tabPrecos() {
    const meias = v.tam === 'P' ? [v.s1] : [v.s1, v.s2 || v.s1];
    const custo = meias.reduce((s, m) => s + MEIA[m], 0) * (v.tam === 'P' ? .55 : 1) + 2.6;
    const opt = (sel, vazio) => `${vazio ? `<option value="">${vazio}</option>` : ''}${Object.keys(MEIA).map(s => `<option ${s === sel ? 'selected' : ''}>${s}</option>`).join('')}`;
    return `
      <div class="p-grid p-g-1-2">
        <div class="card p-card"><div class="card-body">
          <h3 class="p-card-title">${ic('pizza', 18)} Sabor por porção</h3>
          <fieldset class="fieldset"><legend class="fieldset-legend">Tamanho</legend><div class="join">${[['G', 'Pizza Grande'], ['P', 'Pizza Pequena']].map(([id, l]) => `<button class="btn btn-sm join-item ${v.tam === id ? 'btn-primary' : ''}" data-tam="${id}">${l}</button>`).join('')}</div></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Sabor 1</legend><select class="select p-w-full" id="pS1">${opt(v.s1)}</select></fieldset>
          ${v.tam === 'G' ? `<fieldset class="fieldset"><legend class="fieldset-legend">Sabor 2</legend><select class="select p-w-full" id="pS2">${opt(v.s2, 'Nenhum — pizza inteira')}</select></fieldset>` : ''}
          <div class="p-col" style="gap:4px;margin-top:6px">${meias.map(m => `<div class="p-ficha-row"><span>½ ${m}</span><b class="p-num">${brl(MEIA[m] * (v.tam === 'P' ? .55 : 1))}</b></div>`).join('')}
            <div class="p-ficha-row"><span>Massa + caixa</span><b class="p-num">${brl(2.6)}</b></div></div>
          <div class="p-row p-between" style="margin-top:6px"><b>Custo pela ficha</b><b class="p-lg p-num">${brl(custo)}</b></div>
        </div></div>
        <div class="card p-card"><div class="card-body">
          <div class="p-row p-between"><h3 class="p-card-title">${ic('link', 18)} Margem por plataforma</h3><button class="btn btn-sm btn-ghost" id="pNova">${ic('plus', 14)} Nova plataforma</button></div>
          <table class="table"><thead><tr><th>Plataforma</th><th class="p-right">Taxas</th><th style="width:130px">Preço</th><th class="p-right">Líquido</th><th class="p-right">CMV</th><th class="p-right">Margem</th></tr></thead>
          <tbody>${PLATS.map(([n, com, pag, preco], k) => { const liq = preco * (1 - (com + pag) / 100); const cmv = pct(custo, preco); const mg = pct(liq - custo, preco); return `<tr>
            <td class="p-b">${n}</td><td class="p-right p-xs p-muted">${com + pag}%</td>
            <td><label class="input input-sm"><span class="p-muted">R$</span><input type="number" step="0.1" value="${preco}" data-preco="${k}"></label></td>
            <td class="p-right p-num">${brl(liq)}</td><td class="p-right"><span class="badge badge-sm badge-${tone(cmv)} badge-soft">${nf(cmv, 1)}%</span></td>
            <td class="p-right p-num p-b ${mg < 40 ? 'p-text-warning' : 'p-text-success'}">${nf(mg, 1)}%</td></tr>`; }).join('')}</tbody></table>
          <div class="p-row p-sm p-muted">${ic('info', 14)} Preço sugerido para CMV ${META}%: <b class="p-num" style="color:var(--color-base-content)">${brl(custo / (META / 100))}</b> no site</div>
        </div></div>
      </div>`;
  }

  function render(tab) {
    const body = { projetado: tabProjetado, consumo: tabConsumo, precos: tabPrecos }[tab] || tabCiclo;
    return `${UI.head('CMV', 'CMV do ciclo · CMV projetado · Consumo de insumos · Precificação', `<span class="badge badge-ghost">${ic('scale', 13)} Meta de CMV: ${META}%</span>`)}${UI.tabs('cmv', TABS, tab)}${body()}`;
  }
  function mount(tab, host) {
    const on = (id, ev, fn) => { const el = host.querySelector('#' + id); if (el) el[ev] = fn; };
    on('cmvCiclo', 'onchange', e => { v.ciclo = e.target.value; App.go(); });
    host.querySelectorAll('[data-chip="modo"]').forEach(b => b.onclick = () => { v.consModo = b.dataset.v; App.go(); });
    on('cCat', 'onchange', e => { v.consCat = e.target.value; App.go(); });
    on('cAlerta', 'onchange', e => { v.consAlerta = e.target.checked; App.go(); });
    host.querySelectorAll('[data-ins]').forEach(tr => tr.onclick = () => modalInsumo(CONS[tr.dataset.ins]));
    host.querySelectorAll('[data-tam]').forEach(b => b.onclick = () => { v.tam = b.dataset.tam; App.go(); });
    on('pS1', 'onchange', e => { v.s1 = e.target.value; App.go(); });
    on('pS2', 'onchange', e => { v.s2 = e.target.value; App.go(); });
    host.querySelectorAll('[data-preco]').forEach(i => i.onchange = () => { PLATS[i.dataset.preco][3] = +i.value; App.go(); });
    on('pNova', 'onclick', () => {
      const box = App.modal(`<h3 class="p-lg p-xb">Nova plataforma</h3><div class="p-grid p-g2">
        <fieldset class="fieldset"><legend class="fieldset-legend">Nome *</legend><input class="input" id="npN" placeholder="Ex.: Rappi"></fieldset>
        <fieldset class="fieldset"><legend class="fieldset-legend">Comissão (%)</legend><input type="number" class="input" id="npC" value="12"></fieldset></div>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="npOk">Adicionar</button></div>`);
      box.querySelector('#npOk').onclick = () => { const n = box.querySelector('#npN').value.trim(); if (!n) { App.toast('Dê um nome', 'warning'); return; } PLATS.push([n, +box.querySelector('#npC').value, 3, 99.9]); App.closeModal(); App.go(); };
    });
  }
  App.page('cmv', { tabs: TABS, render, mount });
})();
