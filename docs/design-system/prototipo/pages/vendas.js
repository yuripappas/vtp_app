/* Vendas — geral, resultado por canal, repasses, paridade de preços e curva ABC */
(() => {
  const TABS = [
    { id: 'geral', label: 'Geral', icon: 'bar-chart-2' }, { id: 'canal', label: 'Por canal', icon: 'link' },
    { id: 'repasses', label: 'Repasses', icon: 'calendar' }, { id: 'paridade', label: 'Paridade com o site', icon: 'trending-up' },
    { id: 'produtos', label: 'Curva ABC', icon: 'pie-chart' },
  ];
  const v = { per: 'ciclo', canal: '', abc: 'produto' };
  const CANAIS = [
    { id: 'site', nome: 'Site', cor: 'var(--color-primary)', fat: 48210, ped: 296, desc: 1820, com: 0, pag: 1180, log: 3950, imp: 2890, cfg: { com: 0, pag: 2.49, ant: 0, mens: 189 } },
    { id: 'ifood', nome: 'iFood', cor: '#EA1D2C', fat: 31480, ped: 201, desc: 2410, com: 3780, pag: 1010, log: 1260, imp: 1890, cfg: { com: 12, pag: 3.2, ant: 0, mens: 130 } },
    { id: '99', nome: '99Food', cor: '#FFB800', fat: 9820, ped: 68, desc: 610, com: 1080, pag: 290, log: 0, imp: 590, cfg: { com: 11, pag: 3, ant: 0, mens: 0 } },
    { id: 'balcao', nome: 'Balcão / WhatsApp', cor: 'var(--color-secondary)', fat: 6340, ped: 51, desc: 120, com: 0, pag: 95, log: 410, imp: 380, cfg: { com: 0, pag: 1.5, ant: 0, mens: 0 } },
  ];
  const DIAS = [['16/10', 3020], ['17/10', 5410], ['18/10', 6120], ['19/10', 4380], ['20/10', 1980], ['21/10', 2210], ['22/10', 2650], ['23/10', 3190], ['24/10', 5880], ['25/10', 6640], ['26/10', 4720], ['27/10', 2140], ['28/10', 2390], ['29/10', 2810], ['30/10', 3420]];
  const CATS = [['Grande Salgada', 512, 49880], ['Pizza Doce', 141, 8930], ['Vai Ter Combo', 96, 14210], ['Pequena', 118, 6140], ['Bebidas', 402, 6480], ['Promo do Dia', 88, 5320], ['Monte seu Sabor', 34, 2870]];
  const PRODS = [['Calabresa', 'Grande Salgada', 188, 15980, 29.2], ['Portuguesa', 'Grande Salgada', 121, 10890, 31.5], ['Combo Família', 'Vai Ter Combo', 96, 14210, 33.1], ['Frango c/ Catupiry', 'Grande Salgada', 104, 9360, 30.4], ['Quatro Queijos', 'Grande Salgada', 77, 7620, 35.8], ['Coca-Cola 2L', 'Bebidas', 214, 3424, 42.1], ['Brigadeiro', 'Pizza Doce', 72, 4680, 24.9], ['Marguerita', 'Grande Salgada', 62, 5270, 27.3], ['Pepperoni', 'Grande Salgada', 40, 4160, 34.2], ['Romeu e Julieta', 'Pizza Doce', 41, 2460, 26.1], ['Guaraná 2L', 'Bebidas', 118, 1652, 40.3], ['Calabresa P', 'Pequena', 58, 3016, 30.8]];
  const PARIDADE = [['Calabresa G', 84.9, 99.9, 97.9], ['Portuguesa G', 89.9, 104.9, 102.9], ['Frango c/ Catupiry G', 89.9, 99.9, 104.9], ['Quatro Queijos G', 98.9, 116.9, 112.9], ['Brigadeiro P', 52.9, 59.9, 62.9], ['Combo Família', 148, 169.9, 159.9], ['Coca-Cola 2L', 16, 18.9, 18.9]];
  const liq = c => c.fat - c.desc - c.com - c.pag - c.log - c.imp;
  const pct = (a, b) => b ? (a / b * 100) : 0;
  const PERS = [{ id: 'hoje', label: 'Hoje' }, { id: 'ontem', label: 'Ontem' }, { id: 'ciclo', label: 'Ciclo atual' }, { id: '7d', label: '7 dias' }, { id: '30d', label: '30 dias' }, { id: 'pers', label: 'Personalizado' }];

  function filtros() {
    return `<div class="p-row">${UI.chips('per', PERS, v.per)}<span class="p-grow"></span>
      ${v.per === 'pers' ? '<input type="date" class="input input-sm" value="2026-10-01" style="width:auto"><span class="p-muted">até</span><input type="date" class="input input-sm" value="2026-10-30" style="width:auto">' : ''}
      <select class="select select-sm" style="width:auto" id="vCanal"><option value="">Todos os canais</option>${CANAIS.map(c => `<option value="${c.id}" ${v.canal === c.id ? 'selected' : ''}>${c.nome}</option>`).join('')}</select></div>`;
  }

  /* ═════════ GERAL ═════════ */
  function tabGeral() {
    const cs = CANAIS.filter(c => !v.canal || c.id === v.canal);
    const fat = cs.reduce((s, c) => s + c.fat, 0), ped = cs.reduce((s, c) => s + c.ped, 0);
    const desc = cs.reduce((s, c) => s + c.desc, 0), tx = cs.reduce((s, c) => s + c.com + c.pag, 0);
    const max = Math.max(...DIAS.map(d => d[1]));
    const totCat = CATS.reduce((s, c) => s + c[2], 0);
    return `${filtros()}
      <div role="alert" class="alert alert-soft">${ic('info', 16)}<span class="p-sm">Interpretado dos pedidos do Cardápio Web · ciclo 16/10 a 30/10 · comparado com o ciclo anterior</span></div>
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Faturamento', brl0(fat), '<span class="p-text-success">↗ 8,4% vs. ciclo anterior</span>', 'dollar-sign')}
        ${UI.stat('Pedidos', nf(ped, 0), '<span class="p-text-success">↗ 31 pedidos</span>', 'shopping-bag', 'secondary')}
        ${UI.stat('Ticket médio', brl(fat / ped), '<span class="p-text-error">↘ 1,2%</span>', 'tag', 'accent')}
        ${UI.stat('Descontos', brl0(desc), `${nf(pct(desc, fat), 1)}% do faturamento`, 'gift', 'warning')}
        ${UI.stat('Taxas', brl0(tx), 'comissão + pagamento', 'credit-card', 'error')}
      </div>
      <div class="card p-card"><div class="card-body">
        <div class="p-row p-between"><h3 class="p-card-title">${ic('bar-chart-2', 18)} Faturamento por dia</h3><span class="p-xs p-muted">sexta e sábado são os picos</span></div>
        <div class="p-bars" style="height:200px">${DIAS.map(([d, x]) => `<div class="p-bar ${x === max ? 'peak' : ''}" style="height:${x / max * 100}%" title="${d}: ${brl0(x)}"></div>`).join('')}</div>
        <div class="p-bars-x">${DIAS.map(d => `<span>${d[0].slice(0, 2)}</span>`).join('')}</div>
      </div></div>
      <div class="p-grid p-g2">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('layers', 18)} Por categoria</h3>
          <table class="table table-sm"><thead><tr><th>Categoria</th><th class="p-right">Qtde</th><th class="p-right">Faturamento</th><th style="width:30%">%</th></tr></thead>
          <tbody>${CATS.map(([n, q, f]) => `<tr><td>${n}</td><td class="p-right p-num">${q}</td><td class="p-right p-num">${brl0(f)}</td><td><progress class="progress progress-primary" value="${pct(f, totCat)}" max="100"></progress></td></tr>`).join('')}</tbody></table></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('link', 18)} Canais</h3>
          <div class="p-col">${CANAIS.map(c => `<div><div class="p-row p-between p-sm"><span class="p-row nowrap"><span class="p-val-dot" style="background:${c.cor}"></span>${c.nome}<span class="p-xs p-muted">${c.ped} ped.</span></span><b class="p-num">${brl0(c.fat)}</b></div>
            <progress class="progress" style="color:${c.cor}" value="${pct(c.fat, CANAIS.reduce((s, x) => s + x.fat, 0))}" max="100"></progress></div>`).join('')}</div></div></div>
      </div>`;
  }

  /* ═════════ POR CANAL ═════════ */
  function tabCanal() {
    return `${filtros()}
      <p class="p-sm p-muted">Para onde vai cada real faturado, por canal</p>
      <div class="p-grid p-g2">${CANAIS.filter(c => !v.canal || c.id === v.canal).map(c => {
        const l = liq(c);
        const linhas = [['Faturamento', c.fat, ''], ['Promoções e descontos da loja', -c.desc, 'warning'], ['Comissão', -c.com, 'error'], ['Pagamento online', -c.pag, 'error'], ['Logística (motoboy / entrega)', -c.log, 'info'], ['Impostos', -c.imp, 'neutral']];
        return `<div class="card p-card"><div class="card-body">
          <div class="p-row p-between"><h3 class="p-card-title"><span class="p-val-dot" style="background:${c.cor};width:12px;height:12px"></span>${c.nome}</h3>
            <div class="p-row"><span class="badge badge-ghost">${c.ped} pedidos</span><button class="btn btn-xs btn-ghost" data-cfg="${c.id}">${ic('settings', 13)} Regras</button></div></div>
          <div class="p-col" style="gap:6px">${linhas.map(([n, x, t]) => `<div class="p-row nowrap p-sm"><span class="p-grow">${n}</span>
            ${x < 0 ? `<progress class="progress progress-${t}" style="width:90px" value="${pct(-x, c.fat)}" max="25"></progress>` : ''}
            <span class="p-num p-right" style="width:96px">${x < 0 ? '− ' + brl0(-x) : brl0(x)}</span><span class="p-xs p-muted p-num p-right" style="width:46px">${x < 0 ? nf(pct(-x, c.fat), 1) + '%' : ''}</span></div>`).join('')}</div>
          <div class="divider" style="margin:4px 0"></div>
          <div class="p-row p-between"><b>Resultado do canal (líquido)</b><span><b class="p-lg p-num">${brl0(l)}</b> <span class="badge ${pct(l, c.fat) > 75 ? 'badge-success' : 'badge-warning'} badge-soft">${nf(pct(l, c.fat), 1)}%</span></span></div>
        </div></div>`;
      }).join('')}</div>
      <div class="p-grid p-g2">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('bike', 18)} Produto × logística</h3>
          <table class="table table-sm"><thead><tr><th>Produto</th><th class="p-right">Própria</th><th class="p-right">Plataforma</th><th class="p-right">Retirada</th></tr></thead>
          <tbody>${PRODS.slice(0, 6).map(([n, , q]) => `<tr><td>${n}</td><td class="p-right p-num">${Math.round(q * .52)}</td><td class="p-right p-num">${Math.round(q * .31)}</td><td class="p-right p-num">${Math.round(q * .17)}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('credit-card', 18)} Formas de pagamento</h3>
          <table class="table table-sm"><thead><tr><th>Forma</th><th>Recebimento</th><th class="p-right">Pedidos</th><th class="p-right">Valor recebido</th></tr></thead>
          <tbody>${[['Pix automático', 'Na hora', 214, 32480], ['Cartão de crédito online', 'Na hora (Mercado Pago)', 92, 14310], ['Repasse app', 'No repasse semanal', 269, 41300], ['Crédito (maquininha)', 'Na hora', 21, 3380], ['Dinheiro', 'Recebido direto', 18, 2110], ['Fiado / conta', 'Quando o cliente pagar', 2, 230]].map(([f, r, p, x]) => `<tr><td>${f}</td><td class="p-xs p-muted">${r}</td><td class="p-right p-num">${p}</td><td class="p-right p-num">${brl0(x)}</td></tr>`).join('')}</tbody></table></div></div>
      </div>`;
  }
  function modalRegras(c) {
    const campo = (l, val, suf = '%') => `<fieldset class="fieldset"><legend class="fieldset-legend">${l}</legend><label class="input p-w-full"><input type="number" step="0.01" value="${val}"><span class="p-muted">${suf}</span></label></fieldset>`;
    App.modal(`<h3 class="p-lg p-xb">Regras do canal · ${c.nome}</h3><p class="p-sm p-muted">Usadas para calcular o resultado e o repasse estimado.</p>
      <div class="p-grid p-g2" style="margin-top:10px">
        ${campo('Comissão (%)', c.cfg.com)}${campo('Pagamento online (%)', c.cfg.pag)}
        ${campo('Comissão entrega parceira (%)', c.id === 'ifood' ? 23 : 0)}${campo('Antecipação (%)', c.cfg.ant)}
        ${campo('Mensalidade', c.cfg.mens, 'R$')}${campo('Impostos (%)', 6)}
      </div>
      <label class="p-row nowrap" style="margin-top:10px"><input type="checkbox" class="toggle toggle-primary toggle-sm" checked><span class="p-sm">Descontar o motoboy das entregas próprias</span></label>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="App.closeModal();App.toast('Configuração do canal salva')">Salvar</button></div>`);
  }

  /* ═════════ REPASSES ═════════ */
  const REP = [
    { canal: 'iFood', sem: '20/10 a 26/10', est: 12840.2, ext: 12790.6, pago: 12790.6, anexo: true },
    { canal: 'iFood', sem: '13/10 a 19/10', est: 13410.8, ext: 13410.8, pago: 13410.8, anexo: true },
    { canal: '99Food', sem: '20/10 a 26/10', est: 4120.5, ext: null, pago: null, anexo: false },
    { canal: '99Food', sem: '13/10 a 19/10', est: 3880.1, ext: 3702.4, pago: 3702.4, anexo: true },
    { canal: 'iFood', sem: '27/10 a 02/11', est: 6210.3, ext: null, pago: null, anexo: false, aberto: true },
  ];
  function tabRepasses() {
    return `${filtros()}
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Repasse estimado', brl0(REP.reduce((s, r) => s + r.est, 0)), 'calculado pelas regras do app', 'dollar-sign')}
        ${UI.stat('Caiu na conta', brl0(REP.reduce((s, r) => s + (r.pago || 0), 0)), 'conforme extratos', 'check-circle', 'success')}
        ${UI.stat('Diferença', brl(REP.reduce((s, r) => s + (r.ext != null ? r.ext - r.est : 0), 0)), '2 semanas com diferença', 'alert-triangle', 'error')}
        ${UI.stat('Sem extrato', REP.filter(r => !r.anexo && !r.aberto).length, 'anexe para conferir', 'paperclip', 'warning')}
      </div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Canal</th><th>Semana</th><th class="p-right">Repasse estimado</th><th class="p-right">Extrato oficial</th><th class="p-right">Diferença</th><th>Extrato</th><th></th></tr></thead>
        <tbody>${REP.map((r, k) => { const d = r.ext != null ? r.ext - r.est : null; return `<tr>
          <td class="p-b">${r.canal}</td><td>${r.sem}${r.aberto ? ' <span class="badge badge-xs badge-info">ciclo em aberto</span>' : ''}</td>
          <td class="p-right p-num">${brl(r.est)}</td><td class="p-right p-num">${r.ext != null ? brl(r.ext) : '<span class="p-muted">—</span>'}</td>
          <td class="p-right p-num">${d == null ? '—' : Math.abs(d) < 1 ? '<span class="badge badge-success badge-soft badge-sm">bate</span>' : `<span class="p-text-error p-b">${brl(d)}</span>`}</td>
          <td>${r.anexo ? `<span class="badge badge-ghost badge-sm">${ic('paperclip', 11)} Anexado</span>` : r.aberto ? '' : `<button class="btn btn-xs btn-primary" data-anexar="${k}">${ic('upload', 12)} Anexar extrato</button>`}</td>
          <td>${r.anexo ? `<button class="btn btn-xs" data-conf="${k}">Conferência</button>` : ''}</td></tr>`; }).join('')}</tbody>
      </table></div></div>`;
  }
  function modalConferencia(r) {
    App.modal(`<div class="p-row p-between"><div><span class="p-caps">Conferência do extrato</span><h3 class="p-lg p-xb">${r.canal} · ${r.sem}</h3></div><span class="badge ${Math.abs(r.ext - r.est) < 1 ? 'badge-success' : 'badge-error'}">${brl(r.ext - r.est)}</span></div>
      <div class="p-grid p-g3" style="margin:12px 0;gap:8px">${[['Pedidos que batem', 182, 'success'], ['Com diferença', 4, 'warning'], ['Pedido não está no extrato', 1, 'error']].map(([l, n, t]) => `<div class="p-card" style="padding:10px 12px;border-left:4px solid var(--color-${t})"><span class="p-xs p-muted">${l}</span><div class="p-lg p-xb">${n}</div></div>`).join('')}</div>
      <table class="table table-sm"><thead><tr><th></th><th class="p-right">Calculado pelo app</th><th class="p-right">Oficial do extrato</th></tr></thead><tbody>
        ${[['Itens (preço cheio)', 15210.4, 15210.4], ['Promoções pagas pela loja', -820.3, -820.3], ['Comissão', -1825.2, -1838.9], ['Processamento de pagamento', -486.7, -486.7], ['Cancelados / reembolsados', 0, -36.8], ['Mensalidade', -130, -130]].map(([n, a, b]) => `<tr><td>${n}</td><td class="p-right p-num">${brl(a)}</td><td class="p-right p-num ${a !== b ? 'p-text-error p-b' : ''}">${brl(b)}</td></tr>`).join('')}
      </tbody><tfoot><tr><th>Total do ciclo</th><th class="p-right p-num">${brl(r.est)}</th><th class="p-right p-num">${brl(r.ext)}</th></tr></tfoot></table>
      <div class="modal-action"><button class="btn" onclick="App.closeModal()">Fechar</button></div>`, { wide: true });
  }

  /* ═════════ PARIDADE ═════════ */
  function tabParidade() {
    return `<p class="p-sm p-muted">Preço de cada produto nas plataformas comparado com o site. A meta é cobrir comissão + taxa sem passar de 20% acima do site.</p>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Produto</th><th class="p-right">Preço site</th><th class="p-right">iFood</th><th class="p-right">99Food</th><th class="p-right">Preço mínimo (iFood)</th><th>Situação</th></tr></thead>
        <tbody>${PARIDADE.map(([n, s, i, n9]) => { const min = s / (1 - .152); const dif = x => `<span class="p-xs ${pct(x - s, s) > 20 ? 'p-text-error' : 'p-muted'}">+${nf(pct(x - s, s), 0)}%</span>`; return `<tr>
          <td class="p-b">${n}</td><td class="p-right p-num">${brl(s)}</td><td class="p-right p-num">${brl(i)} ${dif(i)}</td><td class="p-right p-num">${brl(n9)} ${dif(n9)}</td><td class="p-right p-num p-muted">${brl(min)}</td>
          <td>${i < min ? '<span class="badge badge-error badge-soft">Abaixo do mínimo</span>' : pct(i - s, s) > 20 ? '<span class="badge badge-warning badge-soft">Muito acima</span>' : '<span class="badge badge-success badge-soft">Ok</span>'}</td></tr>`; }).join('')}</tbody>
      </table></div></div>`;
  }

  /* ═════════ CURVA ABC ═════════ */
  function tabABC() {
    const tot = PRODS.reduce((s, p) => s + p[3], 0);
    let acc = 0;
    const lin = [...PRODS].sort((a, b) => b[3] - a[3]).map(p => { acc += p[3]; const ac = pct(acc, tot); return [...p, ac, ac <= 80 ? 'A' : ac <= 95 ? 'B' : 'C']; });
    const cls = { A: 'success', B: 'warning', C: 'error' };
    const cnt = c => lin.filter(x => x[6] === c);
    return `${filtros()}
      <div class="p-row">${UI.chips('abc', [{ id: 'produto', label: 'Por categoria e produto' }, { id: 'sabor', label: 'Sabores em meias' }], v.abc)}</div>
      <div class="p-grid p-g3">${['A', 'B', 'C'].map(c => `<div class="card p-card" style="border-left:5px solid var(--color-${cls[c]})"><div class="card-body" style="gap:4px">
        <div class="p-row p-between"><b class="p-lg">Classe ${c}</b><span class="badge badge-${cls[c]}">${cnt(c).length} produtos</span></div>
        <span class="p-sm p-muted">${c === 'A' ? 'até 80% do faturamento — nunca pode faltar' : c === 'B' ? '80% a 95% — atenção' : 'cauda — candidatos a sair do cardápio'}</span>
        <b class="p-num">${brl0(cnt(c).reduce((s, x) => s + x[3], 0))}</b></div></div>`).join('')}</div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table table-sm">
        <thead><tr><th>Classe</th><th>Produto</th><th>Categoria</th><th class="p-right">Qtde vendida</th><th class="p-right">Faturamento</th><th class="p-right">% acumulado</th><th class="p-right">CMV</th></tr></thead>
        <tbody>${lin.map(p => `<tr><td><span class="badge badge-${cls[p[6]]} badge-sm">${p[6]}</span></td><td class="p-b">${v.abc === 'sabor' ? '½ ' : ''}${p[0]}</td><td class="p-muted p-sm">${p[1]}</td><td class="p-right p-num">${v.abc === 'sabor' ? p[2] * 2 : p[2]}</td><td class="p-right p-num">${brl0(p[3])}</td>
          <td class="p-right"><div class="p-row nowrap" style="justify-content:flex-end"><progress class="progress progress-primary" style="width:70px" value="${p[5]}" max="100"></progress><span class="p-num p-xs" style="width:36px">${nf(p[5], 0)}%</span></div></td>
          <td class="p-right p-num ${p[4] > 33 ? 'p-text-error' : ''}">${nf(p[4], 1)}%</td></tr>`).join('')}</tbody>
      </table></div></div>`;
  }

  function render(tab) {
    const body = { canal: tabCanal, repasses: tabRepasses, paridade: tabParidade, produtos: tabABC }[tab] || tabGeral;
    return `${UI.head('Vendas', 'Vendas por canal · Curva ABC — interpretado dos pedidos', '<button class="btn btn-sm">' + ic('download', 14) + ' Exportar</button>')}${UI.tabs('vendas', TABS, tab)}${body()}`;
  }
  function mount(tab, host) {
    host.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => { if (b.dataset.chip === 'per') v.per = b.dataset.v; else v.abc = b.dataset.v; App.go(); });
    const c = host.querySelector('#vCanal'); if (c) c.onchange = () => { v.canal = c.value; App.go(); };
    host.querySelectorAll('[data-cfg]').forEach(b => b.onclick = () => modalRegras(CANAIS.find(x => x.id === b.dataset.cfg)));
    host.querySelectorAll('[data-conf]').forEach(b => b.onclick = () => modalConferencia(REP[b.dataset.conf]));
    host.querySelectorAll('[data-anexar]').forEach(b => b.onclick = () => { const r = REP[b.dataset.anexar]; r.anexo = true; r.ext = r.est - 41.3; r.pago = r.ext; App.toast('Extrato anexado e conferido'); App.go(); });
  }
  App.page('vendas', { tabs: TABS, render, mount });
})();
