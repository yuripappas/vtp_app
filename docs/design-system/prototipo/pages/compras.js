/* Compras — ciclo semanal: Lista → Cotação → Pedido solicitado → Recebimento */
(() => {
  const TABS = [
    { id: 'compras', label: 'Compras', icon: 'shopping-bag' },
    { id: 'listas', label: 'Lista de compra', icon: 'clipboard-list', count: 1 },
    { id: 'cotacao', label: 'Cotação', icon: 'tag' },
    { id: 'recebimento', label: 'Recebimento', icon: 'truck', count: 2 },
  ];
  const FORN = {
    1: { nome: 'Atacadão Distribuidora', vend: 'Marcos', min: 300 },
    2: { nome: 'Laticínios Serra Azul', vend: 'Paula', min: 200 },
    3: { nome: 'Hortifruti Bom Preço', vend: '', min: 0 },
    4: { nome: 'Frigorífico Real', vend: 'Sérgio', min: 250 },
  };
  const ORIGEM = { manual: ['Manual', 'ghost'], nfe: ['NF-e (XML)', 'info'], ia: ['Nota (IA)', 'accent'], pedido: ['Pedido', 'primary'] };
  const LST = { rascunho: ['Rascunho', 'ghost'], devolvida: ['Devolvida', 'warning'], aguardando: ['Aguardando', 'primary'], aprovada: ['Aprovada', 'success'] };
  const OC = { rascunho: ['Rascunho', 'ghost'], solicitado: ['Pedido solicitado', 'info'], parcial: ['Recebido parcial', 'warning'], recebido: ['Recebido', 'success'], cancelado: ['Cancelado', 'error'] };
  const it = id => DADOS.itens.find(i => i.id === id);
  const saldo = i => Object.values(i.locais).reduce((s, v) => s + v, 0);
  const ideal = i => +(i.min * 1.5).toFixed(i.un === 'un' || i.un === 'g' ? 0 : 1);
  const sugerido = i => Math.max(0, +(ideal(i) - saldo(i)).toFixed(i.un === 'un' || i.un === 'g' ? 0 : 1));
  const tag = ([l, t]) => `<span class="badge badge-sm badge-soft badge-${t}">${l}</span>`;
  const q = (v, un) => `${nf(v, un === 'un' || un === 'g' ? 0 : 1)} ${un}`;

  let semana = 0;
  const compras = [
    { id: 'c1', data: '29/10', forn: 'Laticínios Serra Azul', nota: '482.119', anexo: true, origem: 'pedido', itens: 3, total: 1842.5, por: 'Yuri Pappas' },
    { id: 'c2', data: '28/10', forn: 'Mercado Central', nota: '—', anexo: true, origem: 'ia', itens: 6, total: 214.3, por: 'Ana Ferreira' },
    { id: 'c3', data: '27/10', forn: 'Atacadão Distribuidora', nota: '1.093.554', anexo: true, origem: 'nfe', itens: 9, total: 2310.9, por: 'Yuri Pappas' },
    { id: 'c4', data: '27/10', forn: 'Hortifruti Bom Preço', nota: '—', anexo: false, origem: 'manual', itens: 4, total: 168, por: 'Pedro Lima' },
    { id: 'c5', data: '26/10', forn: 'Frigorífico Real', nota: '77.810', anexo: true, origem: 'pedido', itens: 2, total: 960.4, por: 'Yuri Pappas' },
  ];
  const listas = [
    { id: 'l1', nome: 'Reposição laticínios', status: 'rascunho', por: 'Ana Ferreira', itens: { 1: 12, 5: 6 } },
    { id: 'l2', nome: 'Embalagens e limpeza', status: 'devolvida', por: 'Pedro Lima', coment: 'Caixa G está alta — compramos 300 semana passada. Reduzir para 120.', itens: { 9: 300, 10: 6 } },
    { id: 'l3', nome: 'Secos da semana', status: 'aguardando', por: 'Ana Ferreira', itens: { 3: 40, 4: 12, 7: 500 } },
    { id: 'l4', nome: 'Carnes e frios', status: 'aprovada', por: 'Ana Ferreira', aprov: 'Yuri Pappas', itens: { 2: 6, 6: 4 }, cotados: 2 },
    { id: 'l5', nome: 'Bebidas', status: 'aprovada', por: 'Pedro Lima', aprov: 'Yuri Pappas', itens: { 14: 24, 15: 24 }, cotados: 0 },
  ];
  const lotes = [
    { id: 'lt1', nome: 'Lote semana 44', status: 'em_cotacao', vista: 'planilha', forns: [1, 2, 4], frete: { 1: 0, 2: 25, 4: 0 }, itens: [
      { id: 2, qtd: 6, precos: { 1: 33.9, 4: 31.2 }, sel: 4, ult: [32.5, '22/10', 'Frigorífico Real'] },
      { id: 6, qtd: 4, precos: { 1: 22.4, 4: 20.9 }, sel: null, ult: [21.9, '23/10', 'Atacadão Distribuidora'] },
      { id: 1, qtd: 12, precos: { 1: 41.5, 2: 38.2 }, sel: 2, ult: [38.9, '24/10', 'Laticínios Serra Azul'] },
      { id: 5, qtd: 6, precos: { 2: 51 }, sel: 2, ult: [52, '10/10', 'Laticínios Serra Azul'], exc: 2 },
      { id: 4, qtd: 12, precos: { 1: 14.2 }, sel: null, ult: [14.8, '18/10', 'Atacadão Distribuidora'] },
    ] },
  ];
  const pedidos = [
    { id: 'o1', n: 'OC-0233', forn: 4, status: 'rascunho', prev: '31/10', itens: [{ id: 2, qtd: 6, preco: 31.2, rec: 0 }] },
    { id: 'o2', n: 'OC-0232', forn: 2, status: 'solicitado', prev: '30/10', itens: [{ id: 1, qtd: 12, preco: 38.2, rec: 0 }, { id: 5, qtd: 6, preco: 51, rec: 0 }] },
    { id: 'o3', n: 'OC-0230', forn: 1, status: 'parcial', prev: '28/10', atraso: true, itens: [{ id: 3, qtd: 50, preco: 6.1, rec: 25 }, { id: 9, qtd: 200, preco: 1.8, rec: 200 }, { id: 4, qtd: 10, preco: 14.2, rec: 0 }] },
    { id: 'o4', n: 'OC-0229', forn: 2, status: 'recebido', prev: '27/10', itens: [{ id: 1, qtd: 15, preco: 38.9, rec: 15 }, { id: 5, qtd: 4, preco: 52, rec: 4 }] },
    { id: 'o5', n: 'OC-0227', forn: 3, status: 'cancelado', prev: '25/10', motivo: 'Fornecedor sem estoque', itens: [{ id: 13, qtd: 5, preco: 7, rec: 0 }] },
  ];
  const valorLista = l => Object.entries(l.itens).reduce((s, [id, qt]) => s + it(+id).custo * qt, 0);
  const totalOC = o => o.itens.reduce((s, x) => s + x.qtd * x.preco, 0);

  /* ═════════ ABA COMPRAS ═════════ */
  function tabCompras() {
    const total = compras.reduce((s, c) => s + c.total, 0);
    const avulsas = compras.filter(c => c.origem !== 'pedido').length;
    const etapa = (icon, t, val, sub, href) => `<a href="${href}" class="p-pipe-step p-clickable" style="--pc:var(--color-primary)"><span class="p-row nowrap p-caps">${ic(icon, 13)} ${t}</span><b>${val}</b><span class="p-xs p-muted">${sub}</span></a>`;
    const nL = s => listas.filter(l => l.status === s).length, nP = s => pedidos.filter(o => s.includes(o.status)).length;
    const de = semana === 0 ? '26/10' : '19/10', ate = semana === 0 ? '01/11' : '25/10';
    return `
      <div class="p-row">
        <div class="join"><button class="btn btn-sm join-item" data-sem="-1">${ic('chevron-left', 14)}</button><button class="btn btn-sm join-item" style="pointer-events:none">${de} até ${ate}</button><button class="btn btn-sm join-item" data-sem="1">${ic('chevron-right', 14)}</button></div>
        ${semana === 0 ? '<span class="badge badge-primary badge-soft">Semana atual</span>' : '<button class="btn btn-sm btn-link" data-sem="0">Voltar para a semana atual</button>'}
        <span class="p-grow"></span>
        <button class="btn btn-sm" data-nova="ia">${ic('upload', 14)} Importar nota (XML, foto ou PDF)</button>
        <button class="btn btn-sm btn-primary" data-nova="manual">${ic('plus', 14)} Nova compra</button>
      </div>
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Total no período', brl(total), `${de} a ${ate}`, 'dollar-sign')}
        ${UI.stat('Compras registradas', compras.length, `${avulsas} avulsa(s) · ${compras.length - avulsas} de pedido`, 'shopping-bag', 'secondary')}
        ${UI.stat('Ticket médio', brl(total / compras.length), 'por compra', 'tag', 'accent')}
      </div>
      <div class="card p-card"><div class="card-body">
        <h3 class="p-card-title">${ic('git-branch', 18)} Status do ciclo de compras</h3>
        <div class="p-pipe" style="grid-template-columns:repeat(4,minmax(0,1fr))">
          ${etapa('clipboard-list', 'Listas', `${nL('aprovada')}/${listas.length}`, `aprovadas · ${nL('aguardando')} aguardando`, '#compras/listas')}
          ${etapa('tag', 'Cotação', nP(['rascunho']), 'pedidos em rascunho', '#compras/cotacao')}
          ${etapa('send', 'Pedido solicitado', nP(['solicitado', 'parcial']), 'aguardando entrega', '#compras/recebimento')}
          ${etapa('check-circle', 'Recebidos', nP(['recebido']), brl(compras.filter(c => c.origem === 'pedido').reduce((s, c) => s + c.total, 0)), '#compras/recebimento')}
        </div>
      </div></div>
      <div class="card p-card"><div class="card-body" style="padding-bottom:8px"><h3 class="p-card-title">Últimas compras</h3></div>
        <div class="p-scroll-x"><table class="table">
          <thead><tr><th>Data</th><th>Fornecedor</th><th>Nota</th><th>Origem</th><th class="p-right">Itens</th><th class="p-right">Total</th><th></th></tr></thead>
          <tbody>${compras.map(c => `<tr class="p-clickable" data-compra="${c.id}">
            <td class="p-num">${c.data}</td><td class="p-b">${c.forn}</td><td class="p-muted">${c.nota} ${c.anexo ? ic('paperclip', 12) : ''}</td>
            <td>${tag(ORIGEM[c.origem])}</td><td class="p-right p-num">${c.itens}</td><td class="p-right p-num p-b">${brl(c.total)}</td><td class="p-muted">${ic('chevron-right', 14)}</td></tr>`).join('')}</tbody>
        </table></div></div>`;
  }
  function modalCompra(c) {
    const box = App.modal(`
      <div class="p-row p-between"><div><span class="p-caps">Detalhes da compra</span><h3 class="p-lg p-xb">${c.forn}</h3></div>${tag(ORIGEM[c.origem])}</div>
      <div class="p-grid p-g3" style="margin:14px 0;gap:8px">${[['Data', c.data + '/2026'], ['Nota', c.nota], ['Lançada por', c.por]].map(([l, x]) => `<div class="p-card" style="padding:10px 12px"><span class="p-xs p-muted">${l}</span><div class="p-b p-sm">${x}</div></div>`).join('')}</div>
      <table class="table table-sm"><thead><tr><th>Item</th><th class="p-right">Qtd</th><th class="p-right">Preço</th><th class="p-right">Total</th></tr></thead>
        <tbody>${[1, 5, 3].slice(0, Math.min(3, c.itens)).map((id, k) => { const i = it(id), qt = [12, 6, 20][k]; return `<tr><td>${i.nome}</td><td class="p-right p-num">${q(qt, i.un)}</td><td class="p-right p-num">${brl(i.custo)}</td><td class="p-right p-num">${brl(qt * i.custo)}</td></tr>`; }).join('')}</tbody></table>
      ${c.anexo ? `<div class="p-row" style="margin-top:10px"><span class="badge badge-ghost">${ic('paperclip', 12)} Anexo: nota.pdf</span><span class="badge badge-ghost">${ic('camera', 12)} 2 fotos do recebimento</span></div>` : ''}
      <div class="p-row p-between" style="margin-top:12px"><b>Total da compra</b><b class="p-lg p-num">${brl(c.total)}</b></div>
      <div class="modal-action"><button class="btn btn-ghost p-text-error" id="mExc">${ic('trash-2', 15)} Excluir compra</button><span class="p-grow"></span><button class="btn" onclick="App.closeModal()">Fechar</button></div>`);
    box.querySelector('#mExc').onclick = () => {
      App.modal(`<h3 class="p-lg p-xb">Excluir esta compra?</h3><p class="p-sm p-muted" style="margin-top:6px">A entrada no estoque é estornada. Fica registrado no histórico de auditoria.</p>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-error" id="mOk">Excluir</button></div>`)
        .querySelector('#mOk').onclick = () => { compras.splice(compras.indexOf(c), 1); App.closeModal(); App.toast('Compra excluída'); App.go(); };
    };
  }

  /* Nova compra: Origem → Dados gerais → Itens → Revisão */
  function novaCompra(origem) {
    const st = { passo: 0, origem, forn: '', data: '2026-10-30', nota: '', obs: '', linhas: [] };
    const lidos = () => [{ id: 3, qtd: 50, preco: 6.1 }, { id: 4, qtd: 12, preco: 14.2 }, { id: 9, qtd: 200, preco: 1.8 }];
    const PASSOS = ['Origem', 'Dados gerais', 'Itens', 'Revisão'];
    const totalL = () => st.linhas.reduce((s, l) => s + (+l.qtd || 0) * (+l.preco || 0), 0);
    const draw = () => {
      const box = document.getElementById('modalBox');
      let corpo = '';
      if (st.passo === 0) corpo = `<div class="p-grid p-g3">${[['manual', 'edit-3', 'Manual', 'Digite os itens à mão.'], ['nfe', 'file-text', 'XML da NF-e', 'Arquivo .xml que o fornecedor manda. Leitura exata.'], ['ia', 'camera', 'Foto ou PDF', 'DANFE, cupom ou recibo. A IA lê os itens.']].map(([id, icn, t, d]) =>
        `<button class="card p-card p-clickable" data-org="${id}" style="text-align:left;${st.origem === id ? 'border-color:var(--color-primary);box-shadow:0 0 0 2px var(--color-primary)' : ''}"><div class="card-body" style="gap:6px">${ic(icn, 24)}<b>${t}</b><span class="p-xs p-muted">${d}</span></div></button>`).join('')}</div>
        ${st.origem !== 'manual' ? `<input type="file" class="file-input p-w-full" style="margin-top:12px" accept="${st.origem === 'nfe' ? '.xml' : 'image/*,.pdf'}">` : ''}`;
      if (st.passo === 1) corpo = `<div class="p-grid p-g2">
        <fieldset class="fieldset"><legend class="fieldset-legend">Fornecedor</legend><select class="select p-w-full" data-f="forn"><option value="">Escolha o fornecedor ou digite onde comprou</option>${Object.values(FORN).map(f => `<option ${st.forn === f.nome ? 'selected' : ''}>${f.nome}</option>`).join('')}<option ${st.forn === 'Outro' ? 'selected' : ''}>Outro (compra presencial, mercado…)</option></select></fieldset>
        <fieldset class="fieldset"><legend class="fieldset-legend">Data da compra *</legend><input type="date" class="input p-w-full" data-f="data" value="${st.data}"></fieldset>
        <fieldset class="fieldset"><legend class="fieldset-legend">Número da nota</legend><input class="input p-w-full" data-f="nota" value="${st.nota}"></fieldset>
        <fieldset class="fieldset"><legend class="fieldset-legend">Anexar nota (opcional)</legend><input type="file" class="file-input p-w-full"></fieldset>
        <fieldset class="fieldset" style="grid-column:1/-1"><legend class="fieldset-legend">Observações</legend><textarea class="textarea p-w-full" data-f="obs" rows="2">${st.obs}</textarea></fieldset></div>`;
      if (st.passo === 2) corpo = `
        ${st.origem !== 'manual' ? `<div role="alert" class="alert alert-info alert-soft" style="margin-bottom:10px">${ic('sparkles', 18)}<span>${st.origem === 'nfe' ? 'Itens lidos do XML.' : 'A IA leu 3 itens da foto — confira antes de salvar.'} Na nota: <b>${brl(1020.8)}</b> · Soma dos itens: <b>${brl(totalL())}</b></span></div>` : ''}
        <table class="table table-sm"><thead><tr><th>Insumo</th><th style="width:110px">Qtd</th><th style="width:120px">Preço unit.</th><th class="p-right">Total</th><th></th></tr></thead>
        <tbody>${st.linhas.map((l, k) => `<tr><td><select class="select select-sm p-w-full" data-l="${k}" data-c="id"><option value="">Escolha…</option>${DADOS.itens.filter(i => i.tipo !== 'processado').map(i => `<option value="${i.id}" ${+l.id === i.id ? 'selected' : ''}>${i.nome} (${i.un})</option>`).join('')}</select></td>
          <td><input type="number" class="input input-sm" data-l="${k}" data-c="qtd" value="${l.qtd}"></td><td><input type="number" step="0.01" class="input input-sm" data-l="${k}" data-c="preco" value="${l.preco}"></td>
          <td class="p-right p-num">${brl((+l.qtd || 0) * (+l.preco || 0))}</td><td><button class="btn btn-ghost btn-xs btn-square" data-rm="${k}">${ic('x', 14)}</button></td></tr>`).join('')}</tbody></table>
        <button class="btn btn-sm btn-ghost" id="ncAdd">${ic('plus', 14)} Adicionar item</button>`;
      if (st.passo === 3) corpo = `<div class="p-grid p-g3" style="gap:8px;margin-bottom:12px">${[['Fornecedor', st.forn || '—'], ['Data', st.data.split('-').reverse().join('/')], ['Origem', ORIGEM[st.origem][0]]].map(([l, x]) => `<div class="p-card" style="padding:10px 12px"><span class="p-xs p-muted">${l}</span><div class="p-b p-sm">${x}</div></div>`).join('')}</div>
        <ul class="list p-card">${st.linhas.map(l => { const i = it(+l.id); return `<li class="list-row"><span class="p-grow">${i ? i.nome : '—'}</span><span class="p-num">${i ? q(+l.qtd, i.un) : ''}</span><b class="p-num">${brl(l.qtd * l.preco)}</b></li>`; }).join('')}</ul>
        <div class="p-row p-between" style="margin-top:10px"><b>Total</b><b class="p-lg p-num">${brl(totalL())}</b></div>
        <p class="p-xs p-muted" style="margin-top:6px">Ao salvar, cada item entra no estoque do local padrão e o custo médio é recalculado.</p>`;
      box.innerHTML = `<h3 class="p-lg p-xb">${st.origem === 'manual' ? 'Nova compra' : 'Importar nota fiscal'}</h3>
        <ul class="steps p-w-full" style="margin:12px 0 18px">${PASSOS.map((p, k) => `<li class="step ${k <= st.passo ? 'step-primary' : ''}">${p}</li>`).join('')}</ul>
        ${corpo}
        <div class="modal-action">${st.passo ? '<button class="btn btn-ghost" id="ncVolta">Voltar</button>' : '<button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button>'}
          ${st.passo < 3 ? '<button class="btn btn-primary" id="ncProx">Próximo</button>' : `<button class="btn btn-primary" id="ncSalvar">${ic('check', 15)} Salvar compra e dar entrada no estoque</button>`}</div>`;
      box.querySelectorAll('[data-org]').forEach(b => b.onclick = () => { st.origem = b.dataset.org; draw(); });
      box.querySelectorAll('[data-f]').forEach(el => el.onchange = () => { st[el.dataset.f] = el.value; });
      box.querySelectorAll('[data-l]').forEach(el => el.onchange = () => { st.linhas[el.dataset.l][el.dataset.c] = el.value; draw(); });
      box.querySelectorAll('[data-rm]').forEach(b => b.onclick = () => { st.linhas.splice(+b.dataset.rm, 1); draw(); });
      const on = (id, fn) => { const b = box.querySelector('#' + id); if (b) b.onclick = fn; };
      on('ncAdd', () => { st.linhas.push({ id: '', qtd: '', preco: '' }); draw(); });
      on('ncVolta', () => { st.passo--; draw(); });
      on('ncProx', () => {
        if (st.passo === 1 && !st.data) { App.toast('Informe a data', 'warning'); return; }
        if (st.passo === 2 && !st.linhas.some(l => l.id && +l.qtd > 0)) { App.toast('Adicione pelo menos um item com insumo e quantidade', 'warning'); return; }
        if (st.passo === 0 && !st.linhas.length) st.linhas = st.origem === 'manual' ? [{ id: '', qtd: '', preco: '' }] : lidos();
        if (st.passo === 0 && st.origem !== 'manual') { st.forn = 'Atacadão Distribuidora'; st.nota = '1.094.002'; }
        st.passo++; draw();
      });
      on('ncSalvar', () => {
        compras.unshift({ id: 'c' + Date.now(), data: st.data.split('-').reverse().slice(0, 2).join('/'), forn: st.forn || 'Outro', nota: st.nota || '—', anexo: st.origem !== 'manual', origem: st.origem, itens: st.linhas.length, total: totalL(), por: 'Yuri Pappas' });
        App.closeModal(); App.toast('Compra salva — entrada no estoque feita'); App.go();
      });
    };
    App.modal('', { wide: true });
    draw();
  }

  /* ═════════ ABA LISTA DE COMPRA ═════════ */
  function tabListas() {
    const card = l => {
      const n = Object.keys(l.itens).length;
      const quem = l.status === 'aprovada' ? `aprovada por ${l.aprov}` : l.status === 'aguardando' ? `enviada por ${l.por}` : `por ${l.por}`;
      return `<div class="p-kcard" data-lista="${l.id}">
        <div class="p-row p-between nowrap" style="align-items:flex-start"><b class="p-sm">${l.nome}</b>${tag(LST[l.status])}</div>
        ${l.status === 'devolvida' ? `<div class="p-xs p-text-warning">“${l.coment}”</div>` : ''}
        <div class="p-row p-between p-sm"><span class="p-muted">${n} ${n === 1 ? 'item' : 'itens'}${l.status === 'aprovada' ? ` · ${l.cotados}/${n} em cotação` : ''}</span><b class="p-num">${brl(valorLista(l))}</b></div>
        <span class="p-xs p-muted">semana de 26/10 · ${quem}</span>
      </div>`;
    };
    const coluna = (t, icn, ls, vazio) => `<div class="p-kanban-col"><div class="p-row nowrap p-sm p-b">${ic(icn, 15)} ${t}<span class="p-grow"></span><span class="badge badge-sm">${ls.length}</span></div>
      ${ls.length ? ls.map(card).join('') : `<div class="p-xs p-muted p-center" style="padding:24px 8px">${vazio}</div>`}</div>`;
    const col = s => listas.filter(l => s.includes(l.status));
    return `
      <div class="p-row"><button class="btn btn-primary" id="lNova">${ic('plus', 15)} Nova lista</button><span class="p-sm p-muted">Semana de compras: 26/10 a 01/11</span>
        <span class="p-grow"></span><button class="btn btn-sm" id="lArq">${ic('box', 14)} Arquivadas</button></div>
      <div class="p-kanban">
        ${coluna('Rascunho', 'edit-3', col(['rascunho', 'devolvida']), 'Clique em Nova lista para começar')}
        ${coluna('Aguardando aprovação', 'clock', col(['aguardando']), 'Nenhuma lista esperando o gerente')}
        ${coluna('Aprovadas', 'check-circle', col(['aprovada']), 'As aprovadas vão para a Cotação')}
      </div>`;
  }
  function novaLista() {
    const box = App.modal(`<h3 class="p-lg p-xb">Nova lista de compra</h3>
      <fieldset class="fieldset"><legend class="fieldset-legend">Nome da lista *</legend><input class="input p-w-full" id="nlNome" placeholder="Ex.: Reposição da semana"></fieldset>
      <fieldset class="fieldset"><legend class="fieldset-legend">Montar lista com</legend>
        ${[['precisa', 'Precisa comprar', 'Abaixo do ideal (tem sugestão de compra)'], ['zerados', 'Zerados', 'Saldo zero ou negativo'], ['minimo', 'Abaixo do mínimo', 'Saldo menor que o estoque mínimo'], ['todos', 'Todos', 'Todos os insumos, para escolher à mão']].map(([v, l, d], k) =>
          `<label class="p-row nowrap p-clickable" style="padding:6px 0"><input type="radio" name="nlModo" class="radio radio-primary radio-sm" value="${v}" ${k ? '' : 'checked'}><span><b class="p-sm">${l}</b><span class="p-xs p-muted" style="display:block">${d}</span></span></label>`).join('')}</fieldset>
      <fieldset class="fieldset"><legend class="fieldset-legend">Categorias</legend><select class="select p-w-full"><option>Todas as categorias</option>${[...new Set(DADOS.itens.map(i => i.cat))].map(c => `<option>${c}</option>`).join('')}</select></fieldset>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="nlOk">Montar lista</button></div>`);
    box.querySelector('#nlOk').onclick = () => {
      const nome = box.querySelector('#nlNome').value.trim();
      if (!nome) { App.toast('Dê um nome para a lista', 'warning'); return; }
      const modo = box.querySelector('[name=nlModo]:checked').value;
      const l = { id: 'l' + Date.now(), nome, status: 'rascunho', por: 'Yuri Pappas', itens: {}, modo };
      listas.unshift(l); editorLista(l);
    };
  }
  function editorLista(l) {
    const st = { filtro: l.modo || 'precisa', marc: { ...l.itens } };
    if (!l.modo && !Object.keys(st.marc).length) st.filtro = 'todos';
    const gestorAprova = l.status === 'aguardando';
    const editavel = ['rascunho', 'devolvida'].includes(l.status);
    const situ = i => { const s = saldo(i); return s <= 0 ? 'zerados' : s < i.min ? 'minimo' : s < ideal(i) ? 'precisa' : 'ok'; };
    const draw = () => {
      const box = document.getElementById('modalBox');
      const insumos = DADOS.itens.filter(i => i.tipo !== 'processado');
      const cnt = f => insumos.filter(i => f === 'na' ? st.marc[i.id] != null : f === 'todos' ? true : f === 'precisa' ? situ(i) !== 'ok' : situ(i) === f).length;
      const vis = insumos.filter(i => st.filtro === 'todos' || (st.filtro === 'na' ? st.marc[i.id] != null : st.filtro === 'precisa' ? situ(i) !== 'ok' : situ(i) === st.filtro));
      const tot = Object.entries(st.marc).reduce((s, [id, qt]) => s + it(+id).custo * (+qt || 0), 0);
      box.innerHTML = `
        <div class="p-row p-between"><div><span class="p-caps">Lista de compra</span><h3 class="p-lg p-xb">${l.nome}</h3></div>${tag(LST[l.status])}</div>
        ${l.status === 'devolvida' ? `<div role="alert" class="alert alert-warning alert-soft" style="margin-top:10px">${ic('message-circle', 18)}<span><b>Corrigir lista devolvida:</b> ${l.coment}</span></div>` : ''}
        ${gestorAprova ? `<div role="alert" class="alert alert-info alert-soft" style="margin-top:10px">${ic('clock', 18)}<span>Aguardando aprovação de gerente ou supervisor. Ajuste as quantidades se precisar. Zero corta o item.</span></div>` : ''}
        <div class="p-row" style="margin:12px 0">
          ${UI.chips('lf', [{ id: 'precisa', label: 'Precisa comprar', count: cnt('precisa') }, { id: 'zerados', label: 'Zerados', count: cnt('zerados'), tone: 'error' }, { id: 'minimo', label: 'Abaixo do mínimo', count: cnt('minimo'), tone: 'warning' }, { id: 'na', label: 'Na lista', count: cnt('na'), tone: 'secondary' }, { id: 'todos', label: 'Todos' }], st.filtro)}
          ${editavel ? `<span class="p-grow"></span><button class="btn btn-xs btn-ghost" id="lMarcar">Marcar visíveis</button><button class="btn btn-xs btn-ghost" id="lDesm">Desmarcar visíveis</button>` : ''}
        </div>
        <div class="p-scroll-x" style="max-height:46vh;overflow-y:auto"><table class="table table-sm table-pin-rows">
          <thead><tr><th></th><th>Item</th><th class="p-right">Saldo</th><th class="p-right">Mín / ideal</th><th class="p-right">Sugerido</th><th style="width:110px">Comprar</th><th class="p-right">Estimado</th></tr></thead>
          <tbody>${vis.map(i => { const on = st.marc[i.id] != null; const s = situ(i); return `<tr>
            <td><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" data-ck="${i.id}" ${on ? 'checked' : ''} ${editavel ? '' : 'disabled'}></td>
            <td><b class="p-sm">${i.nome}</b><div class="p-xs p-muted">${i.cat}</div></td>
            <td class="p-right p-num ${s === 'zerados' ? 'p-text-error p-b' : s === 'minimo' ? 'p-text-warning p-b' : ''}">${q(saldo(i), i.un)}</td>
            <td class="p-right p-num p-muted">${nf(i.min, 0)} / ${nf(ideal(i), 0)}</td>
            <td class="p-right p-num">${sugerido(i) ? q(sugerido(i), i.un) : '—'}</td>
            <td><input type="number" class="input input-sm" data-qt="${i.id}" value="${on ? st.marc[i.id] : ''}" ${on && (editavel || gestorAprova) ? '' : 'disabled'}></td>
            <td class="p-right p-num">${on ? brl(i.custo * (+st.marc[i.id] || 0)) : ''}</td></tr>`; }).join('') || `<tr><td colspan="7">${UI.empty('check-circle', 'Nenhum item', 'Nada nesse filtro.')}</td></tr>`}</tbody>
        </table></div>
        <div class="p-row p-between" style="margin-top:10px"><span class="p-sm p-muted">${Object.keys(st.marc).length} itens na lista</span><span>Estimado <b class="p-lg p-num">${brl(tot)}</b></span></div>
        <div class="modal-action">
          ${editavel ? `<button class="btn btn-ghost p-text-error" id="lExc">Excluir lista</button><span class="p-grow"></span><button class="btn" id="lRasc">Salvar rascunho</button><button class="btn btn-primary" id="lEnviar">${ic('send', 15)} Enviar para aprovação</button>` : ''}
          ${gestorAprova ? `<button class="btn btn-ghost" id="lRetirar">Retirar para editar</button><span class="p-grow"></span><button class="btn btn-warning btn-soft" id="lDevolver">Devolver</button><button class="btn btn-success" id="lAprovar">${ic('check', 15)} Aprovar lista</button>` : ''}
          ${l.status === 'aprovada' ? `<span class="p-sm p-muted p-grow">Aprovada por ${l.aprov} — ${l.cotados}/${Object.keys(l.itens).length} itens já em cotação</span><a class="btn btn-primary" href="#compras/cotacao" onclick="App.closeModal()">Ir para a Cotação</a>` : ''}
          <button class="btn btn-ghost" onclick="App.closeModal()">Fechar</button>
        </div>`;
      box.querySelectorAll('[data-chip]').forEach(b => b.onclick = () => { st.filtro = b.dataset.v; draw(); });
      box.querySelectorAll('[data-ck]').forEach(c => c.onchange = () => { const i = it(+c.dataset.ck); if (c.checked) st.marc[i.id] = sugerido(i) || i.min; else delete st.marc[i.id]; draw(); });
      box.querySelectorAll('[data-qt]').forEach(c => c.onchange = () => { st.marc[c.dataset.qt] = +c.value; draw(); });
      const on = (id, fn) => { const b = box.querySelector('#' + id); if (b) b.onclick = fn; };
      on('lMarcar', () => { vis.forEach(i => { if (st.marc[i.id] == null) st.marc[i.id] = sugerido(i) || i.min; }); draw(); });
      on('lDesm', () => { vis.forEach(i => delete st.marc[i.id]); draw(); });
      const salvar = status => {
        if (!Object.keys(st.marc).length) { App.toast('Marque pelo menos um item', 'warning'); return false; }
        if (Object.values(st.marc).some(v => !(+v > 0))) { App.toast('Todo item marcado precisa de quantidade', 'warning'); return false; }
        l.itens = { ...st.marc }; l.status = status; delete l.modo; return true;
      };
      on('lRasc', () => { if (salvar('rascunho')) { App.closeModal(); App.toast('Rascunho salvo'); App.go(); } });
      on('lEnviar', () => { if (salvar('aguardando')) { App.closeModal(); App.toast('Lista enviada para aprovação'); App.go(); } });
      on('lRetirar', () => { l.status = 'rascunho'; App.closeModal(); App.go(); });
      on('lExc', () => { listas.splice(listas.indexOf(l), 1); App.closeModal(); App.toast('Lista excluída — fica no histórico com o seu nome'); App.go(); });
      on('lAprovar', () => { l.itens = Object.fromEntries(Object.entries(st.marc).filter(([, v]) => +v > 0)); l.status = 'aprovada'; l.aprov = 'Yuri Pappas'; l.cotados = 0; App.closeModal(); App.toast('Lista aprovada — já pode ir para a Cotação'); App.go(); });
      on('lDevolver', () => {
        const b2 = App.modal(`<h3 class="p-lg p-xb">Devolver ao comprador</h3><fieldset class="fieldset"><legend class="fieldset-legend">O que precisa mudar?</legend><textarea class="textarea p-w-full" id="dvTxt" rows="3"></textarea></fieldset>
          <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-warning" id="dvOk">Devolver</button></div>`);
        b2.querySelector('#dvOk').onclick = () => { const t = b2.querySelector('#dvTxt').value.trim(); if (!t) { App.toast('Escreva o que precisa mudar antes de devolver', 'warning'); return; } l.status = 'devolvida'; l.coment = t; App.closeModal(); App.toast('Lista devolvida ao comprador'); App.go(); };
      });
    };
    App.modal('', { wide: true });
    draw();
  }

  /* ═════════ ABA COTAÇÃO ═════════ */
  function tabCotacao() {
    const aberto = lotes.find(x => x.aberto);
    if (aberto) return planilha(aberto);
    const disp = listas.filter(l => l.status === 'aprovada').reduce((s, l) => s + Object.keys(l.itens).length - l.cotados, 0);
    return `
      <div class="p-row"><button class="btn btn-primary" id="ctNovo">${ic('plus', 15)} Novo lote de cotação</button><span class="p-sm p-muted">${disp} itens aprovados esperando cotação</span></div>
      <div class="p-grid p-g3">${lotes.map(lt => {
        const dec = lt.itens.filter(i => i.sel).length, tot = lt.itens.reduce((s, i) => s + (i.sel ? i.precos[i.sel] * i.qtd : 0), 0);
        return `<div class="card p-card p-clickable" data-lote="${lt.id}"><div class="card-body">
          <div class="p-row p-between"><b>${lt.nome}</b>${tag(lt.status === 'em_cotacao' ? ['Em cotação', 'primary'] : lt.status === 'concluido' ? ['Pedidos gerados', 'success'] : ['Cancelado', 'error'])}</div>
          <div class="p-row p-sm p-muted">${lt.itens.length} itens · ${lt.forns.length} fornecedores</div>
          <progress class="progress progress-primary" value="${dec}" max="${lt.itens.length}"></progress>
          <div class="p-row p-between p-sm"><span>${dec}/${lt.itens.length} com fornecedor</span><b class="p-num">${brl(tot)}</b></div>
        </div></div>`;
      }).join('') || `<div class="card p-card">${UI.empty('tag', 'Nenhum lote aberto.', 'Aprove listas para cotar.')}</div>`}</div>`;
  }
  function totaisLote(lt) {
    const t = {};
    lt.forns.forEach(f => { const tot = lt.itens.filter(i => i.sel === f).reduce((s, i) => s + i.precos[f] * i.qtd, 0); t[f] = { total: tot, frete: lt.frete[f] || 0, n: lt.itens.filter(i => i.sel === f).length }; });
    return t;
  }
  function planilha(lt) {
    const tot = totaisLote(lt);
    const valor = Object.values(tot).reduce((s, x) => s + (x.total ? x.total + x.frete : 0), 0);
    const dec = lt.itens.filter(i => i.sel).length;
    const ed = lt.status === 'em_cotacao';
    const outros = Object.keys(FORN).map(Number).filter(f => !lt.forns.includes(f));
    const head = lt.forns.map(f => `<th class="p-center" style="min-width:170px;border-left:1px solid var(--color-base-300)">
      <div class="p-row nowrap" style="justify-content:center"><div class="avatar avatar-placeholder"><div style="width:30px;border-radius:999px;background:color-mix(in oklab,var(--color-primary) 15%,transparent);color:var(--color-primary)"><span class="p-xs p-b">${FORN[f].nome.split(' ').map(w => w[0]).slice(0, 2).join('')}</span></div></div>
        ${ed ? `<button class="btn btn-ghost btn-xs btn-square" data-copy="${f}" title="Copiar pedido de cotação">${ic('copy', 13)}</button><button class="btn btn-ghost btn-xs btn-square p-text-error" data-rmf="${f}" title="Tirar da planilha">${ic('x', 13)}</button>` : ''}</div>
      <div class="p-xs p-b" style="text-transform:none;margin-top:4px">${FORN[f].nome}</div>${FORN[f].vend ? `<div class="p-xs p-muted" style="text-transform:none">${FORN[f].vend}</div>` : ''}</th>`).join('');
    const linhas = lt.itens.map((li, k) => {
      const i = it(li.id);
      const ps = Object.values(li.precos), melhor = ps.length > 1 ? Math.min(...ps) : null;
      return `<tr><td class="sticky" style="min-width:200px"><b>${i.nome}</b><div class="p-xs p-muted">${q(li.qtd, i.un)}</div>${ed ? `<button class="btn btn-link btn-xs" style="padding:0;color:var(--color-base-content);opacity:.5" data-rmi="${k}">tirar do lote</button>` : ''}</td>
        <td class="p-sm" style="white-space:nowrap">${brl(li.ult[0])}<div class="p-xs p-muted">${li.ult[1]} · ${li.ult[2]}</div></td>
        ${lt.forns.map(f => {
          const p = li.precos[f], sel = li.sel === f, blk = li.exc && li.exc !== f;
          return `<td class="p-center ${sel ? 'sel' : blk ? 'blk' : ''}" style="border-left:1px solid var(--color-base-300)">${blk ? '<span class="p-xs p-muted">exclusivo de outro</span>' : `
            <div class="p-row nowrap" style="justify-content:center"><input type="radio" class="radio radio-primary radio-sm" name="ct${k}" data-sel="${k}:${f}" ${sel ? 'checked' : ''} ${ed && p != null ? '' : 'disabled'}>
            <input type="number" step="0.01" class="input input-sm p-price p-num ${sel ? 'p-b' : ''}" placeholder="R$" data-pr="${k}:${f}" value="${p ?? ''}" ${ed ? '' : 'disabled'}></div>
            ${p != null && p === melhor ? '<span class="badge badge-xs badge-primary" style="margin-top:4px">★ Melhor preço</span>' : ''}${li.exc === f ? '<div class="p-xs p-text-secondary p-b">exclusivo</div>' : ''}`}</td>`;
        }).join('')}</tr>`;
    }).join('');
    const foot = lt.forns.map(f => {
      const t = tot[f], min = FORN[f].min, abaixo = min && t.total > 0 && t.total < min;
      return `<td style="border-left:1px solid var(--color-base-300);vertical-align:top">
        <label class="p-xs p-b">Entrega (R$)</label><input type="number" class="input input-sm p-w-full p-right" data-fr="${f}" value="${lt.frete[f] || ''}" placeholder="0,00" ${ed ? '' : 'disabled'} style="margin:3px 0 6px">
        <div class="alert ${t.total ? (abaixo ? 'alert-error' : 'alert-success') : ''} alert-soft" style="padding:8px 10px;display:block"><div class="p-xs p-b">Itens selecionados</div><b class="p-num">${brl(t.total)}</b>${t.total && t.frete ? `<div class="p-xs">com entrega ${brl(t.total + t.frete)}</div>` : ''}</div>
        ${min ? `<div class="p-xs ${abaixo ? 'p-text-error p-b' : 'p-muted'}" style="margin-top:4px">Pedido mínimo ${brl(min)}${abaixo ? ' — abaixo' : ''}</div>` : ''}</td>`;
    }).join('');
    const resumo = lt.forns.filter(f => tot[f].n).map(f => {
      const its = lt.itens.filter(i => i.sel === f);
      const msg = `Olá${FORN[f].vend ? ', ' + FORN[f].vend : ''}! Aqui é da Vai Ter Pizza. Segue o pedido:\n${its.map(i => `• ${q(i.qtd, it(i.id).un)} ${it(i.id).nome} — ${brl(i.precos[f])}`).join('\n')}\nTotal: ${brl(tot[f].total + tot[f].frete)}`;
      return `<div class="card p-card"><div class="card-body">
        <div class="p-row p-between"><b>${FORN[f].nome}</b><b class="p-num">${brl(tot[f].total + tot[f].frete)}</b></div>
        <pre class="p-sm" style="white-space:pre-wrap;background:var(--color-base-200);padding:12px;border-radius:var(--radius-field);font-family:inherit;margin:0">${msg}</pre>
        <button class="btn btn-sm" data-msg="${encodeURIComponent(msg)}" style="justify-self:start">${ic('message-circle', 14)} Copiar mensagem para o WhatsApp</button>
      </div></div>`;
    }).join('');
    return `
      <div class="card p-card"><div class="card-body" style="gap:10px">
        <div class="p-row p-between" style="align-items:flex-start">
          <div><span class="p-caps">Lote de cotação${ed ? '' : ' · pedidos gerados'}</span><h2 class="p-lg p-xb" style="font-size:22px">${lt.nome}</h2></div>
          <div class="p-row"><div class="p-right"><div class="p-xs p-muted">${dec}/${lt.itens.length} com fornecedor</div><b class="p-num" style="font-size:22px">${brl(valor)}</b></div><button class="btn btn-ghost btn-sm btn-square" id="ctFechar">${ic('x', 16)}</button></div>
        </div>
        <div role="tablist" class="tabs tabs-border"><a role="tab" class="tab ${lt.vista === 'planilha' ? 'tab-active' : ''}" data-vista="planilha">Planilha de cotação</a><a role="tab" class="tab ${lt.vista === 'resumo' ? 'tab-active' : ''}" data-vista="resumo">Resumo por fornecedor (${Object.values(tot).filter(t => t.n).length})</a></div>
        ${lt.vista === 'resumo' ? `<div class="p-grid p-g2">${resumo || UI.empty('tag', 'Nenhum fornecedor escolhido', 'Marque o círculo do fornecedor em cada item.')}</div>` : `
        ${ed ? `<div class="p-row"><button class="btn btn-sm" id="ctMelhores">${ic('star', 14)} Selecionar os melhores preços</button>
          ${outros.length ? `<select class="select select-sm select-primary" style="width:auto" id="ctAddF"><option value="">+ Adicionar fornecedor</option>${outros.map(f => `<option value="${f}">${FORN[f].nome}</option>`).join('')}</select>` : ''}
          <span class="p-xs p-muted">Preço por unidade do insumo (kg, un…). Marque o círculo do fornecedor escolhido.</span></div>` : ''}
        <div class="p-scroll-x" style="border:1px solid var(--color-base-300);border-radius:var(--radius-field)"><table class="table table-sm p-sheet">
          <thead><tr><th class="sticky">Produto</th><th>Última compra</th>${head}</tr></thead>
          <tbody>${linhas}</tbody>
          <tfoot><tr><td class="sticky p-b" style="color:var(--color-base-content)">Totais selecionados</td><td></td>${foot}</tr></tfoot>
        </table></div>`}
        ${ed ? `<div class="p-row" style="border-top:1px solid var(--color-base-300);padding-top:12px"><button class="btn btn-ghost p-text-error" id="ctCancelar">Cancelar lote</button><span class="p-grow"></span>
          ${lt.vista === 'planilha' ? '<button class="btn" data-vista="resumo">Ver resumo por fornecedor →</button>' : '<button class="btn" data-vista="planilha">← Voltar à planilha</button>'}
          <button class="btn btn-primary" id="ctConcluir">${ic('check', 15)} Concluir lote e gerar pedidos</button></div>` : ''}
      </div></div>`;
  }
  function mountCotacao(host) {
    const lt = lotes.find(x => x.aberto);
    host.querySelectorAll('[data-lote]').forEach(c => c.onclick = () => { lotes.forEach(x => x.aberto = false); lotes.find(x => x.id === c.dataset.lote).aberto = true; App.go(); });
    const on = (id, fn, ev = 'onclick') => { const b = host.querySelector('#' + id); if (b) b[ev] = fn; };
    on('ctNovo', () => {
      const box = App.modal(`<h3 class="p-lg p-xb">Novo lote de cotação</h3>
        <fieldset class="fieldset"><legend class="fieldset-legend">Nome do lote *</legend><input class="input p-w-full" id="nlt" value="Lote semana 44 — bebidas"></fieldset>
        <fieldset class="fieldset"><legend class="fieldset-legend">Itens aprovados</legend>${listas.filter(l => l.status === 'aprovada').flatMap(l => Object.entries(l.itens).map(([id, qt]) => `<label class="p-row nowrap" style="padding:4px 0"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" checked><span class="p-grow p-sm">${it(+id).nome}</span><span class="p-xs p-muted">${q(qt, it(+id).un)} · ${l.nome}</span></label>`)).join('')}</fieldset>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="nltOk">Criar lote</button></div>`);
      box.querySelector('#nltOk').onclick = () => {
        const nome = box.querySelector('#nlt').value.trim(); if (!nome) { App.toast('Dê um nome para o lote', 'warning'); return; }
        lotes.forEach(x => x.aberto = false);
        lotes.unshift({ id: 'lt' + Date.now(), nome, status: 'em_cotacao', vista: 'planilha', aberto: true, forns: [1, 2], frete: {}, itens: [{ id: 14, qtd: 24, precos: {}, sel: null, ult: [7.9, '21/10', 'Atacadão Distribuidora'] }, { id: 15, qtd: 24, precos: {}, sel: null, ult: [1.6, '02/10', 'Atacadão Distribuidora'] }] });
        App.closeModal(); App.toast('Lote criado'); App.go();
      };
    });
    if (!lt) return;
    on('ctFechar', () => { lt.aberto = false; App.go(); });
    host.querySelectorAll('[data-vista]').forEach(b => b.onclick = () => { lt.vista = b.dataset.vista; App.go(); });
    host.querySelectorAll('[data-sel]').forEach(r => r.onchange = () => { const [k, f] = r.dataset.sel.split(':').map(Number); lt.itens[k].sel = f; App.go(); });
    host.querySelectorAll('[data-pr]').forEach(inp => inp.onchange = () => { const [k, f] = inp.dataset.pr.split(':').map(Number); if (inp.value === '') delete lt.itens[k].precos[f]; else lt.itens[k].precos[f] = +inp.value; App.go(); });
    host.querySelectorAll('[data-fr]').forEach(inp => inp.onchange = () => { lt.frete[inp.dataset.fr] = +inp.value || 0; App.go(); });
    host.querySelectorAll('[data-rmi]').forEach(b => b.onclick = () => { lt.itens.splice(+b.dataset.rmi, 1); App.toast('Item voltou para a lista aprovada'); App.go(); });
    host.querySelectorAll('[data-rmf]').forEach(b => b.onclick = () => { const f = +b.dataset.rmf; lt.forns = lt.forns.filter(x => x !== f); lt.itens.forEach(i => { if (i.sel === f) i.sel = null; }); App.toast('Os preços digitados ficam guardados se ele voltar.', 'info'); App.go(); });
    host.querySelectorAll('[data-copy]').forEach(b => b.onclick = () => { navigator.clipboard?.writeText('Cotação Vai Ter Pizza…').catch(() => {}); App.toast('Mensagem copiada — cole no WhatsApp do fornecedor'); });
    host.querySelectorAll('[data-msg]').forEach(b => b.onclick = () => { navigator.clipboard?.writeText(decodeURIComponent(b.dataset.msg)).catch(() => {}); App.toast('Mensagem copiada'); });
    on('ctAddF', e => { const f = +e.target.value; if (f) { lt.forns.push(f); App.go(); } }, 'onchange');
    on('ctMelhores', () => {
      let mud = 0;
      lt.itens.forEach(i => { const ent = Object.entries(i.precos).filter(([f]) => lt.forns.includes(+f) && (!i.exc || i.exc === +f)); if (!ent.length) return; const best = +ent.sort((a, b) => a[1] - b[1])[0][0]; if (i.sel !== best) { i.sel = best; mud++; } });
      App.toast(mud ? `${mud} itens no melhor preço` : 'Já estava tudo no melhor preço'); App.go();
    });
    on('ctCancelar', () => { App.modal(`<h3 class="p-lg p-xb">Cancelar este lote?</h3><p class="p-sm p-muted" style="margin-top:6px">Os itens voltam para as listas aprovadas.</p><div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Voltar</button><button class="btn btn-error" id="mOk">Cancelar lote</button></div>`)
      .querySelector('#mOk').onclick = () => { lt.status = 'cancelado'; lt.aberto = false; App.closeModal(); App.toast('Lote cancelado', 'warning'); App.go(); }; });
    on('ctConcluir', () => {
      if (!lt.itens.some(i => i.sel)) { App.toast('Escolha o fornecedor de pelo menos um item', 'warning'); return; }
      const tot = totaisLote(lt), fs = lt.forns.filter(f => tot[f].n);
      App.modal(`<h3 class="p-lg p-xb">Concluir lote e gerar pedidos?</h3><p class="p-sm p-muted" style="margin:6px 0 10px">Um pedido por fornecedor. Itens sem fornecedor voltam para a lista.</p>
        <ul class="list p-card">${fs.map(f => `<li class="list-row"><span class="p-grow">${FORN[f].nome}</span><span class="p-muted p-sm">${tot[f].n} itens</span><b class="p-num">${brl(tot[f].total + tot[f].frete)}</b></li>`).join('')}</ul>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Voltar</button><button class="btn btn-primary" id="mOk">Gerar pedidos</button></div>`)
        .querySelector('#mOk').onclick = () => {
          fs.forEach((f, k) => pedidos.unshift({ id: 'o' + Date.now() + k, n: 'OC-0' + (234 + k), forn: f, status: 'rascunho', prev: '02/11', itens: lt.itens.filter(i => i.sel === f).map(i => ({ id: i.id, qtd: i.qtd, preco: i.precos[f], rec: 0 })) }));
          lt.status = 'concluido'; lt.aberto = false; App.closeModal(); App.toast('Pedidos gerados — acompanhe em Recebimento'); location.hash = 'compras/recebimento';
        };
    });
  }

  /* ═════════ ABA RECEBIMENTO ═════════ */
  let rcFiltro = 'abertos';
  function tabRecebimento() {
    const abertos = ['rascunho', 'solicitado', 'parcial'];
    const lista = pedidos.filter(o => rcFiltro === 'todos' || (rcFiltro === 'abertos' ? abertos.includes(o.status) : o.status === rcFiltro));
    const cnt = s => pedidos.filter(o => s === 'abertos' ? abertos.includes(o.status) : o.status === s).length;
    return `
      ${UI.chips('rc', [{ id: 'abertos', label: 'Em aberto', count: cnt('abertos') }, { id: 'recebido', label: 'Recebidos', count: cnt('recebido'), tone: 'success' }, { id: 'cancelado', label: 'Cancelados', count: cnt('cancelado'), tone: 'error' }, { id: 'todos', label: 'Todos' }], rcFiltro)}
      <div class="p-col">${lista.map(o => {
        const rec = o.itens.filter(i => i.rec >= i.qtd).length;
        return `<div class="card p-card"><div class="card-body" style="padding:16px 18px;gap:8px">
          <div class="p-row p-between">
            <div class="p-row"><b class="p-lg">${o.n}</b>${tag(OC[o.status])}${o.atraso ? `<span class="badge badge-sm badge-error">${ic('alert-triangle', 11)} Previsão passou</span>` : ''}</div>
            <b class="p-num p-lg">${brl(totalOC(o))}</b>
          </div>
          <div class="p-row p-sm p-muted"><span class="p-row nowrap" style="gap:4px">${ic("truck", 14)} ${FORN[o.forn].nome}</span><span>· Previsão ${o.prev}</span><span>· ${o.itens.length} itens${o.status === 'parcial' ? ` · ${rec}/${o.itens.length} completos` : ''}</span>${o.motivo ? `<span class="p-text-error">· ${o.motivo}</span>` : ''}</div>
          ${o.status === 'parcial' ? `<progress class="progress progress-warning" value="${rec}" max="${o.itens.length}"></progress>` : ''}
          <div class="p-row">
            ${o.status === 'rascunho' ? `<button class="btn btn-sm" data-oc="msg:${o.id}">${ic('message-circle', 14)} Copiar mensagem</button><button class="btn btn-sm btn-primary" data-oc="enviar:${o.id}">${ic('send', 14)} Marcar como solicitado</button>` : ''}
            ${['solicitado', 'parcial'].includes(o.status) ? `<button class="btn btn-sm btn-primary" data-oc="conferir:${o.id}">${ic('clipboard-check', 14)} Conferir</button>` : ''}
            <button class="btn btn-sm btn-ghost" data-oc="imprimir:${o.id}">${ic('printer', 14)} Imprimir</button>
            ${['rascunho', 'solicitado'].includes(o.status) ? `<span class="p-grow"></span><button class="btn btn-sm btn-ghost p-text-error" data-oc="cancelar:${o.id}">Cancelar pedido</button>` : ''}
          </div>
        </div></div>`;
      }).join('') || `<div class="card p-card">${UI.empty('truck', 'Nada por aqui', 'Nenhum pedido com esse filtro.')}</div>`}</div>`;
  }
  function conferir(o) {
    const st = { data: '2026-10-30', nota: '', anexo: false, linhas: o.itens.map(i => ({ ...i, agora: Math.max(0, i.qtd - i.rec), cobrado: i.preco })) };
    const draw = () => {
      const box = document.getElementById('modalBox');
      const tot = st.linhas.reduce((s, l) => s + l.agora * l.cobrado, 0);
      box.innerHTML = `
        <div class="p-row p-between"><div><span class="p-caps">Conferência · ${FORN[o.forn].nome}</span><h3 class="p-lg p-xb">${o.n}</h3></div>${tag(OC[o.status])}</div>
        <div class="p-grid p-g3" style="margin:12px 0">
          <fieldset class="fieldset"><legend class="fieldset-legend">Data do recebimento</legend><input type="date" class="input p-w-full" value="${st.data}"></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Nº da nota</legend><input class="input p-w-full" id="rcNota" value="${st.nota}"></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Nota</legend>${st.anexo ? `<span class="badge badge-success badge-lg">${ic('check', 13)} Nota anexada</span>` : `<button class="btn" id="rcAnexo">${ic('paperclip', 14)} Anexar nota (XML, foto ou PDF)</button>`}</fieldset>
        </div>
        <div class="p-scroll-x"><table class="table table-sm">
          <thead><tr><th>Produto</th><th class="p-right">Qtd pedida</th><th class="p-right">Já recebido</th><th style="width:110px">Recebido agora</th><th class="p-right">Preço combinado</th><th style="width:120px">Preço cobrado</th><th class="p-right">Subtotal</th></tr></thead>
          <tbody>${st.linhas.map((l, k) => { const i = it(l.id), dif = l.cobrado !== l.preco; return `<tr>
            <td><b class="p-sm">${i.nome}</b></td><td class="p-right p-num">${q(l.qtd, i.un)}</td><td class="p-right p-num p-muted">${l.rec ? q(l.rec, i.un) : '—'}</td>
            <td><input type="number" class="input input-sm" data-r="${k}:agora" value="${l.agora}"></td>
            <td class="p-right p-num">${brl(l.preco)}</td>
            <td><input type="number" step="0.01" class="input input-sm ${dif ? 'input-warning' : ''}" data-r="${k}:cobrado" value="${l.cobrado}"></td>
            <td class="p-right p-num">${brl(l.agora * l.cobrado)}${dif ? `<div class="p-xs p-text-warning">${l.cobrado > l.preco ? '+' : ''}${brl((l.cobrado - l.preco) * l.agora)}</div>` : ''}</td></tr>`; }).join('')}</tbody>
        </table></div>
        <div class="p-row p-between" style="margin-top:10px"><span class="p-sm p-muted">${st.linhas.some(l => l.rec + l.agora < l.qtd) ? `${ic('info', 13)} Faltou item → fica como Recebido parcial` : ''}</span><span>Total desta entrega <b class="p-lg p-num">${brl(tot)}</b></span></div>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="rcOk">${ic('check', 15)} Confirmar recebimento e dar entrada no estoque</button></div>`;
      box.querySelectorAll('[data-r]').forEach(inp => inp.onchange = () => { const [k, c] = inp.dataset.r.split(':'); st.linhas[k][c] = +inp.value || 0; draw(); });
      const a = box.querySelector('#rcAnexo'); if (a) a.onclick = () => { st.anexo = true; st.nota = box.querySelector('#rcNota').value; draw(); };
      box.querySelector('#rcOk').onclick = () => {
        if (!st.linhas.some(l => l.agora > 0)) { App.toast('Nada recebido — informe as quantidades que chegaram', 'warning'); return; }
        st.linhas.forEach((l, k) => { o.itens[k].rec += l.agora; });
        o.status = o.itens.every(i => i.rec >= i.qtd) ? 'recebido' : 'parcial'; o.atraso = false;
        compras.unshift({ id: 'c' + Date.now(), data: '30/10', forn: FORN[o.forn].nome, nota: st.nota || '—', anexo: st.anexo, origem: 'pedido', itens: st.linhas.filter(l => l.agora).length, total: st.linhas.reduce((s, l) => s + l.agora * l.cobrado, 0), por: 'Yuri Pappas' });
        App.closeModal(); App.toast(o.status === 'recebido' ? 'Pedido recebido' : 'Recebimento parcial registrado'); App.go();
      };
    };
    App.modal('', { wide: true });
    draw();
  }
  function acaoOC(acao, o) {
    if (acao === 'msg') { App.toast('Mensagem copiada — cole no WhatsApp do fornecedor'); return; }
    if (acao === 'enviar') { o.status = 'solicitado'; App.toast('Pedido marcado como solicitado ao fornecedor'); App.go(); return; }
    if (acao === 'conferir') return conferir(o);
    if (acao === 'imprimir') { App.toast('Abre o pedido de compra em página de impressão', 'info'); return; }
    const box = App.modal(`<h3 class="p-lg p-xb">Cancelar ${o.n}?</h3><p class="p-sm p-muted" style="margin-top:6px">Os itens voltam para a Cotação.</p>
      <fieldset class="fieldset"><legend class="fieldset-legend">Motivo *</legend><input class="input p-w-full" id="cMot"></fieldset>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Voltar</button><button class="btn btn-error" id="cOk">Cancelar pedido</button></div>`);
    box.querySelector('#cOk').onclick = () => { const m = box.querySelector('#cMot').value.trim(); if (!m) { App.toast('Informe o motivo', 'warning'); return; } o.status = 'cancelado'; o.motivo = m; App.closeModal(); App.toast('Pedido cancelado — itens voltaram para a Cotação', 'warning'); App.go(); };
  }

  /* ═════════ Página ═════════ */
  function render(tab) {
    TABS[1].count = listas.filter(l => l.status === 'aguardando').length || null;
    TABS[3].count = pedidos.filter(o => ['solicitado', 'parcial'].includes(o.status)).length || null;
    const body = tab === 'listas' ? tabListas() : tab === 'cotacao' ? tabCotacao() : tab === 'recebimento' ? tabRecebimento() : tabCompras();
    return `${UI.head('Compras', 'Lista · Cotação · Aprovação · Pedido · Recebimento')}${UI.tabs('compras', TABS, tab)}${body}`;
  }
  function mount(tab, host) {
    host.querySelectorAll('[data-sem]').forEach(b => b.onclick = () => { semana = b.dataset.sem === '0' ? 0 : Math.min(0, semana + +b.dataset.sem); App.go(); });
    host.querySelectorAll('[data-nova]').forEach(b => b.onclick = () => novaCompra(b.dataset.nova));
    host.querySelectorAll('[data-compra]').forEach(tr => tr.onclick = () => modalCompra(compras.find(c => c.id === tr.dataset.compra)));
    host.querySelectorAll('[data-lista]').forEach(c => c.onclick = () => editorLista(listas.find(l => l.id === c.dataset.lista)));
    const nl = host.querySelector('#lNova'); if (nl) nl.onclick = novaLista;
    const ar = host.querySelector('#lArq'); if (ar) ar.onclick = () => App.modal(`<h3 class="p-lg p-xb">Listas arquivadas</h3><p class="p-sm p-muted" style="margin:6px 0 12px">Listas aprovadas de semanas anteriores vão para cá sozinhas.</p>
      <ul class="list p-card">${[['Reposição semana 43', '19/10', 1840.2], ['Secos semana 43', '19/10', 920], ['Reposição semana 42', '12/10', 2210.5]].map(([n, d, v]) => `<li class="list-row"><span class="p-grow"><b class="p-sm">${n}</b><div class="p-xs p-muted">semana de ${d}</div></span>${tag(LST.aprovada)}<b class="p-num">${brl(v)}</b></li>`).join('')}</ul>
      <div class="modal-action"><button class="btn" onclick="App.closeModal()">Fechar</button></div>`);
    host.querySelectorAll('[data-chip="rc"]').forEach(b => b.onclick = () => { rcFiltro = b.dataset.v; App.go(); });
    host.querySelectorAll('[data-oc]').forEach(b => b.onclick = () => { const [a, id] = b.dataset.oc.split(':'); acaoOC(a, pedidos.find(o => o.id === id)); });
    if (tab === 'cotacao') mountCotacao(host);
  }

  App.page('compras', { tabs: TABS, render, mount });
})();
