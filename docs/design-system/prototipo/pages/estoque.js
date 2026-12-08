/* Estoque — abas Estoque e Contagem: código do app real.
   Aba Movimentações: layout do protótipo, mas com os lançamentos reais (est_movimentacoes)
   e os pop-ups reais de Entrada, Saída, Produção, Transferência, Edição, Exclusão e Histórico
   (js/estoque-mov.js), com a lógica de insumo, processado e produto. */
(() => {
  const TABS = [
    { id: 'estoque', label: 'Estoque', icon: 'package' },
    { id: 'contagens', label: 'Contagem', icon: 'clipboard-list' },
    { id: 'movimentacoes', label: 'Movimentações', icon: 'repeat' },
  ];
  const MOV = {
    entrada: { l: 'Entrada', t: 'success', i: 'arrow-down-circle' }, saida: { l: 'Saída', t: 'error', i: 'minus-circle' },
    transferencia: { l: 'Transferência', t: 'info', i: 'repeat' }, producao: { l: 'Produção', t: 'accent', i: 'chef-hat' },
    ajuste: { l: 'Ajuste contagem', t: 'warning', i: 'scale' }, venda: { l: 'Venda', t: 'primary', i: 'shopping-bag' },
  };
  // tipo da tabela est_movimentacoes → grupo da tela
  const GRUPO = { recebimento: 'entrada', compra_avulsa: 'entrada', entrada_manual: 'entrada', producao: 'producao', baixa: 'saida', transferencia: 'transferencia', ajuste_contagem: 'ajuste' };
  const ORIGEM = m => ({ recebimento: 'Recebimento', compra_avulsa: 'Compra avulsa', producao: 'Produção', ajuste_contagem: 'Contagem' }[m.tipo])
    || (m.ref_tipo === 'kds_pizza' ? 'KDS' : 'Manual');
  const EDITAVEL = m => ['entrada_manual', 'producao', 'baixa', 'transferencia'].includes(m.tipo) && m.ref_tipo !== 'kds_pizza';

  const f = { movTipo: 'todos' };
  const abertos = new Set();   // vendas e grupos expandidos
  const dh = iso => new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const qtdFmt = (q, un) => `${_estQ(q)} ${un}`;   // mesmo formato do app (até 3 casas, sem zeros à direita)
  const nw = 'style="white-space:nowrap"';
  const chev = aberto => `<span class="p-muted" style="display:inline-flex;transition:transform .15s;transform:rotate(${aberto ? 90 : 0}deg)">${ic('chevron-right', 13)}</span>`;
  const selo = g => `<span class="badge badge-sm badge-soft badge-${MOV[g].t}" ${nw}>${ic(MOV[g].i, 12)} ${MOV[g].l}</span>`;
  const usuario = u => u === 'Sistema' ? `<span class="badge badge-sm badge-ghost">${ic('cpu', 12)} Sistema</span>` : u;

  /* ── Vendas: um registro por pedido com os itens que ele debitou (motor real: estDebitosPorPedido) ── */
  function vendasRecentes() {
    return estDebitosPorPedido(VENDAS_PROTO.slice(-30)).slice(0, 8).map(p => {
      const itens = Object.entries(p.itens).map(([id, q]) => {
        const it = items.find(i => i.id === Number(id));
        return it ? { it, q, valor: q * (it.cost || 0) } : null;
      }).filter(Boolean).sort((a, b) => b.valor - a.valor);
      return { kind: 'venda', id: p.pedidoId, ts: p.ts, p, num: String(p.pedidoId).replace('cw-', ''), itens, valor: itens.reduce((t, x) => t + x.valor, 0) };
    });
  }

  /* ── Lançamentos reais; a saída de produto (grupo_id + produto_nome) vira um grupo com os insumos da ficha ── */
  function lancamentos() {
    const ms = (SBMock.tabelas.est_movimentacoes || []).filter(m => !m.excluido_em).sort((a, b) => Date.parse(b.data_mov) - Date.parse(a.data_mov));
    // edição, exclusão e histórico reais procuram a movimentação aqui
    _estMovDados = { chave: 'prototipo', movs: ms, debitos: [], nums: {}, em: Date.now() };
    const out = [], grupos = new Map();
    for (const m of ms) {
      if (m.grupo_id && m.produto_nome) {
        if (!grupos.has(m.grupo_id)) { const g = { kind: 'grupo', id: m.grupo_id, ts: m.data_mov, m0: m, movs: [] }; grupos.set(m.grupo_id, g); out.push(g); }
        grupos.get(m.grupo_id).movs.push(m);
      } else out.push({ kind: 'mov', id: m.id, ts: m.data_mov, m });
    }
    return out;
  }
  const grupoDe = e => e.kind === 'venda' ? 'venda' : GRUPO[(e.m || e.m0).tipo] || 'ajuste';
  const sinal = m => m.tipo === 'transferencia' ? 0 : Number(m.sinal) || 0;
  const localTxt = m => m.tipo === 'transferencia' ? `${estLocalLabel(m.local_origem)} ${ic('arrow-right', 12)} ${estLocalLabel(m.local_destino)}` : estLocalLabel(m.local_destino || m.local_origem);
  const detalhe = m => [m.tipo === 'baixa' && m.tipo_baixa ? _estTipoBaixaLabel(m.tipo_baixa) : '', m.motivo || ''].filter(Boolean).join(' · ');

  function linhaVenda(e) {
    const aberto = abertos.has(e.id);
    const head = `<tr class="p-clickable" data-abrir="${e.id}">
      <td class="p-sm p-num p-muted" ${nw}>${dh(e.ts)}</td><td>${selo('venda')}</td>
      <td><div class="p-row nowrap">${chev(aberto)}<b class="p-sm">Pedido #${e.num}</b></div>
        <div class="p-xs p-muted" style="margin-left:21px">${(e.p.desc && e.p.desc.length ? e.p.desc : e.p.produtos).join(' · ')}</div></td>
      <td class="p-right p-sm" ${nw}>${e.itens.length} itens</td><td class="p-sm p-muted">saída de cada item</td>
      <td class="p-right p-num p-sm p-text-error" ${nw}>−${brl(e.valor)}</td><td class="p-sm">${usuario('Sistema')}</td>
      <td class="p-sm p-muted">Venda${e.p.canal ? ' · ' + e.p.canal : ''}</td></tr>`;
    return head + (aberto ? e.itens.map(x => sub(x.it, `−${qtdFmt(x.q, x.it.unit)}`, estLocalLabel(x.it.localSaida || x.it.localEntrada), x.valor)).join('') : '');
  }
  function linhaGrupo(e) {
    const aberto = abertos.has(e.id), m0 = e.m0;
    const valor = e.movs.reduce((t, m) => t + (Number(m.qtd) || 0) * (Number(m.custo_unit) || 0), 0);
    const head = `<tr class="p-clickable" data-abrir="${e.id}">
      <td class="p-sm p-num p-muted" ${nw}>${dh(e.ts)}</td><td>${selo('saida')}</td>
      <td><div class="p-row nowrap">${chev(aberto)}<b class="p-sm">${m0.produto_nome}</b></div>
        <div class="p-xs p-muted" style="margin-left:21px">Produto · ${e.movs.length} insumo(s)/processado(s)${detalhe(m0) ? ' · ' + detalhe(m0) : ''}</div></td>
      <td class="p-right p-sm" ${nw}>${e.movs.length} itens</td><td class="p-sm p-muted">saída de cada item</td>
      <td class="p-right p-num p-sm p-text-error" ${nw}>−${brl(valor)}</td><td class="p-sm">${usuario(m0.criado_por)}</td>
      <td class="p-sm p-muted">${ORIGEM(m0)}</td></tr>`;
    return head + (aberto ? e.movs.map(m => sub(items.find(i => i.id === m.item_id) || { name: m.item_nome, unit: m.unidade, cost: m.custo_unit },
      `−${qtdFmt(Number(m.qtd), m.unidade)}`, estLocalLabel(m.local_origem), Number(m.qtd) * (Number(m.custo_unit) || 0), m.id)).join('') : '');
  }
  function sub(it, qtd, local, valor, movId) {
    return `<tr style="background:var(--color-base-200)" ${movId ? `class="p-clickable" data-mov="${movId}"` : ''}>
      <td></td><td></td>
      <td class="p-sm"><span style="margin-left:21px">${it.name}</span>${it.isProd ? ' <span class="badge badge-xs badge-soft badge-accent">Processado</span>' : ''}</td>
      <td class="p-right p-num p-sm p-b p-text-error" ${nw}>${qtd}</td><td class="p-sm">${local}</td>
      <td class="p-right p-num p-sm" ${nw}>−${brl(valor)}</td><td class="p-xs p-muted" ${nw}>${brl(it.cost || 0)}/${it.unit}</td><td></td></tr>`;
  }
  function linhaMov(e) {
    const m = e.m, s = sinal(m), q = Number(m.qtd) || 0, valor = q * (Number(m.custo_unit) || 0);
    return `<tr class="p-clickable" data-mov="${m.id}">
      <td class="p-sm p-num p-muted" ${nw}>${dh(m.data_mov)}</td><td>${selo(grupoDe(e))}</td>
      <td><b class="p-sm">${m.item_nome}</b>${m.item_tipo === 'preparado' ? ' <span class="badge badge-xs badge-soft badge-accent">Processado</span>' : ''}${detalhe(m) ? `<div class="p-xs p-muted">${detalhe(m)}</div>` : ''}</td>
      <td class="p-right p-num p-b ${s < 0 ? 'p-text-error' : s > 0 ? 'p-text-success' : ''}" ${nw}>${s > 0 ? '+' : s < 0 ? '−' : ''}${qtdFmt(q, m.unidade)}</td>
      <td class="p-sm">${localTxt(m)}</td>
      <td class="p-right p-num p-sm" ${nw}>${s && valor ? (s < 0 ? '−' : '') + brl(valor) : '—'}</td>
      <td class="p-sm">${usuario(m.criado_por)}</td><td class="p-sm p-muted">${ORIGEM(m)}</td></tr>`;
  }

  function tabMovs() {
    const todas = [...vendasRecentes(), ...lancamentos()].sort((a, b) => Date.parse(b.ts) - Date.parse(a.ts));
    const n = g => todas.filter(e => grupoDe(e) === g).length;
    const lista = todas.filter(e => f.movTipo === 'todos' || grupoDe(e) === f.movTipo).slice(0, 60);
    const cartoes = [
      ['entrada', 'Registrar entrada', 'arrow-down-circle', 'success', 'insumo ou processado · fora da compra'],
      ['saida', 'Registrar saída', 'minus-circle', 'error', 'insumo, processado ou produto'],
      ['producao', 'Produção', 'chef-hat', 'accent', 'entrada de processado'],
      ['transferencia', 'Transferir entre locais', 'repeat', 'info', 'pelo item, na aba Estoque'],
    ];
    return `
      <div class="p-grid p-g4">
        ${cartoes.map(([a, l, i, t, d]) => `
          <button class="p-card p-row nowrap p-clickable" style="padding:16px;text-align:left" data-act="${a}">
            <span style="width:40px;height:40px;border-radius:var(--radius-field);display:grid;place-items:center;background:color-mix(in oklab,var(--color-${t}) 14%,transparent);color:var(--color-${t})">${ic(i, 20)}</span>
            <span><b class="p-sm">${l}</b><div class="p-xs p-muted">${d}</div></span>
          </button>`).join('')}
      </div>
      <div class="card p-card"><div class="card-body">
        <div class="p-row p-between">
          ${UI.chips('mov', [{ id: 'todos', label: 'Todas' }, ...Object.entries(MOV).map(([k, v]) => ({ id: k, label: v.l + 's'.repeat(k !== 'ajuste' && k !== 'producao' ? 1 : 0), count: n(k), tone: v.t }))], f.movTipo)}
          <span class="p-xs p-muted">Últimos lançamentos</span>
        </div>
        <div class="p-scroll-x"><table class="table">
          <thead><tr><th>Data</th><th>Tipo</th><th>Item</th><th class="p-right">Qtd</th><th>Local</th><th class="p-right">Valor</th><th>Usuário</th><th>Origem</th></tr></thead>
          <tbody>${lista.map(e => e.kind === 'venda' ? linhaVenda(e) : e.kind === 'grupo' ? linhaGrupo(e) : linhaMov(e)).join('')
            || `<tr><td colspan="8">${UI.empty('repeat', 'Nada com esse filtro', '')}</td></tr>`}</tbody>
        </table></div>
      </div></div>`;
  }

  // Detalhe de um lançamento: as ações abrem os pop-ups reais (editar, excluir, histórico)
  function detalheMov(m, grupo = null) {
    const id = grupo || m.id;
    const box = App.modal(`
      <div class="p-row p-between"><h3 class="p-lg p-xb">${grupo ? m.produto_nome : m.item_nome}</h3>${selo(GRUPO[m.tipo] || 'ajuste')}</div>
      <p class="p-sm p-muted">${dh(m.data_mov)} · ${m.criado_por} · ${ORIGEM(m)}${detalhe(m) ? ' · ' + detalhe(m) : ''}</p>
      ${EDITAVEL(m) && estPodeEditarMov() ? '' : `<div role="alert" class="alert alert-soft" style="margin-top:12px">${ic('info', 16)}<span class="p-sm">${EDITAVEL(m) ? 'Só gerente ou supervisor edita lançamentos.' : 'Lançamentos automáticos (compra, contagem, KDS) não são editados aqui.'}</span></div>`}
      <div class="modal-action">
        <button class="btn btn-ghost" id="mHist">${ic('history', 15)} Histórico</button>
        ${EDITAVEL(m) && estPodeEditarMov() ? `<button class="btn btn-ghost p-text-error" id="mExc">${ic('trash-2', 15)} Excluir</button><button class="btn" id="mEd">${ic('edit-2', 15)} Editar</button>` : ''}
        <button class="btn btn-primary" onclick="App.closeModal()">Fechar</button>
      </div>`);
    const on = (i, fn) => { const b = box.querySelector('#' + i); if (b) b.onclick = () => { App.closeModal(); fn(); }; };
    on('mHist', () => estHistoricoMov(id, !!grupo));
    on('mEd', () => grupo ? estEditarGrupoModal(grupo) : estEditarMovModal(m.id));
    on('mExc', () => estExcluirMovConfirmar(id, !!grupo));
  }

  /* ═════════ Página ═════════ */
  // Estoque e Contagem: código do app real (js/estoque-aba.js, estoque-saldo.js,
  // estoque-contagem.js) sobre o backend simulado (sb-mock, catalogo-mock, estoque-mock).
  // A pele vem de legado-ds.css (classes e tokens antigos → tema daisyUI).
  const real = tab => tab !== 'movimentacoes';

  function render(tab) {
    const acts = real(tab) ? '' : `<button class="btn btn-sm" data-act="saida">${ic('minus-circle')} Saída</button><button class="btn btn-sm btn-primary" data-act="entrada">${ic('plus')} Entrada</button>`;
    TABS[1].count = typeof estCtgQtdAndamento === 'function' ? (estCtgQtdAndamento() || null) : null;
    // o código real atualiza o contador da aba Contagem pelo id #estCtgBadge
    const tabs = UI.tabs('estoque', TABS, tab).replace(/(href="#estoque\/contagens"[\s\S]*?)<span class="badge/, '$1<span id="estCtgBadge" class="badge');
    return `
      ${UI.head('Estoque', 'Contagem e movimentações · saldo por local', acts)}
      ${tabs}
      ${real(tab) ? '<div id="estAbaBody" class="legado"></div>' : tabMovs()}`;
  }

  function mount(tab, host) {
    // o app real redesenha a página e troca de aba por estas funções: aqui elas passam pela rota do protótipo
    _renderCpEstoque = () => App.go();
    _estSetAba = aba => { location.hash = 'estoque/' + aba; };
    estRenderAbaMov = () => App.go();
    _estCpAba = tab;
    if (real(tab)) {
      if (!_ctgDados && tab !== 'contagens') _ctgCarregar().then(() => { if (!document.getElementById('estCtgBadge') && estCtgQtdAndamento()) App.go(); }).catch(() => {});
      if (tab === 'contagens') estRenderAbaContagem(); else estRenderAbaEstoque();
      return;
    }
    // Os botões abrem os pop-ups reais: Entrada (insumo/processado), Saída (insumo/processado/produto), Produção
    const ACAO = { entrada: () => estAbrirEntrada('insumo'), saida: () => estAbrirBaixa('insumo'), producao: () => estAbrirProducao(),
      transferencia: () => { location.hash = 'estoque/estoque'; App.toast('A transferência abre pelo item: toque nele na aba Estoque', 'info'); } };
    host.querySelectorAll('[data-act]').forEach(b => b.onclick = () => ACAO[b.dataset.act]());
    host.querySelectorAll('[data-abrir]').forEach(tr => tr.onclick = () => { const k = tr.dataset.abrir; abertos.has(k) ? abertos.delete(k) : abertos.add(k); App.go(); });
    host.querySelectorAll('[data-chip="mov"]').forEach(b => b.onclick = () => { f.movTipo = b.dataset.v; App.go(); });
    host.querySelectorAll('[data-mov]').forEach(tr => tr.onclick = e => {
      e.stopPropagation();
      const m = _estMovDados.movs.find(x => x.id === tr.dataset.mov);
      if (m) detalheMov(m, m.grupo_id && m.produto_nome ? m.grupo_id : null);
    });
  }

  App.page('estoque', { tabs: TABS, render, mount });
})();
