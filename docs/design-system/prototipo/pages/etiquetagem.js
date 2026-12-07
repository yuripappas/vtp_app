/* Etiquetagem — imprimir etiqueta, validades (baixa) e produção interna */
(() => {
  const TABS = [{ id: 'imprimir', label: 'Imprimir', icon: 'printer' }, { id: 'validades', label: 'Validades', icon: 'clock', count: 4 }, { id: 'producao', label: 'Produção', icon: 'list' }];
  const MET = { resfriado: ['Resfriado', 'info', 'thermometer'], congelado: ['Congelado', 'primary', 'droplets'], ambiente: ['Temp. ambiente', 'warning', 'sun'], descong: ['Descongelando', 'accent', 'droplets'] };
  const PROD = [
    { id: 1, n: 'Molho de tomate', cat: 'Molhos e Temperos', tipo: 'Processado', val: { resfriado: 5, congelado: 60 } },
    { id: 2, n: 'Mussarela ralada', cat: 'Laticínios', tipo: 'Insumo', val: { resfriado: 4 } },
    { id: 3, n: 'Calabresa fatiada', cat: 'Carnes e Frios', tipo: 'Processado', val: { resfriado: 3, congelado: 30 } },
    { id: 4, n: 'Frango desfiado', cat: 'Carnes e Frios', tipo: 'Processado', val: { resfriado: 3, congelado: 30, descong: 1 } },
    { id: 5, n: 'Cebola fatiada', cat: 'Hortifruti', tipo: 'Processado', val: { resfriado: 2 } },
    { id: 6, n: 'Massa G boleada', cat: 'Massas e Farinhas', tipo: 'Processado', val: { resfriado: 2, congelado: 45 } },
    { id: 7, n: 'Brigadeiro de chocolate', cat: 'Doces', tipo: 'Processado', val: { resfriado: 5, ambiente: 1 } },
    { id: 8, n: 'Orégano', cat: 'Molhos e Temperos', tipo: 'Insumo', val: { ambiente: 90 } },
    { id: 9, n: 'Catupiry (aberto)', cat: 'Laticínios', tipo: 'Insumo', val: { resfriado: 5 } },
  ];
  const RESP = ['Diego Santos', 'Ana Ferreira', 'Rafaela Nunes', 'Yuri Pappas'];
  const v = { cat: '', busca: '', sel: null, met: '', resp: '', qtd: 1, lote: '', obs: '', vst: 'todas', marc: new Set(), prodPer: '7d' };
  const now = new Date('2026-10-30T18:30:00');
  const addD = d => new Date(now.getTime() + d * 864e5);
  const fmt = d => d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' }) + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  let seq = 4820;
  const ETQ = [
    [3, 'resfriado', -0.3, 'Diego Santos'], [9, 'resfriado', 0.1, 'Ana Ferreira'], [5, 'resfriado', 0.2, 'Rafaela Nunes'], [4, 'descong', 0.4, 'Diego Santos'],
    [1, 'resfriado', 1, 'Ana Ferreira'], [6, 'resfriado', 1.2, 'Diego Santos'], [7, 'resfriado', 2, 'Rafaela Nunes'], [2, 'resfriado', 3, 'Ana Ferreira'], [1, 'congelado', 41, 'Diego Santos'],
  ].map(([p, m, d, r]) => ({ cod: 'VTP-' + (++seq), p, m, val: addD(d), resp: r, feita: addD(d - (PROD.find(x => x.id === p).val[m] || 1)), st: 'valida' }));
  const situ = e => { const h = (e.val - now) / 36e5; return h < 0 ? 'vencida' : h < 6 ? 'critico' : h < 24 ? 'hoje' : h < 48 ? 'amanha' : h < 72 ? 'depois' : 'ok'; };
  const SIT = { vencida: ['Vencida', 'error'], critico: ['Crítico', 'error'], hoje: ['Hoje', 'warning'], amanha: ['Amanhã', 'info'], depois: ['Depois de amanhã', 'ghost'], ok: ['Válida', 'success'] };

  /* ═════════ IMPRIMIR ═════════ */
  function tabImprimir() {
    const cats = [...new Set(PROD.map(p => p.cat))];
    const lista = PROD.filter(p => (!v.cat || p.cat === v.cat) && (!v.busca || p.n.toLowerCase().includes(v.busca.toLowerCase())));
    const p = PROD.find(x => x.id === v.sel);
    const met = p && (v.met && p.val[v.met] != null ? v.met : Object.keys(p.val)[0]);
    const venc = p && addD(p.val[met]);
    return `<div class="p-grid p-g-2-1">
      <div class="p-col">
        <div class="p-row"><label class="input" style="width:260px">${ic('search', 15)}<input id="eBusca" placeholder="Buscar produto" value="${v.busca}"></label>
          <button class="btn btn-sm" id="eQR">${ic('scan-line', 15)} Ler etiqueta (QR)</button></div>
        <div class="p-row">${[['', 'Todos'], ...cats.map(c => [c, c])].map(([id, l]) => `<button class="btn btn-xs ${v.cat === id ? 'btn-primary' : 'btn-ghost'}" style="border-radius:999px" data-ecat="${id}">${l}</button>`).join('')}</div>
        <div class="p-grid p-g3">${lista.map(x => `<button class="card p-card p-clickable" data-eprod="${x.id}" style="text-align:left;${v.sel === x.id ? 'border-color:var(--color-primary);box-shadow:0 0 0 2px var(--color-primary)' : ''}"><div class="card-body" style="padding:14px;gap:6px">
          <b class="p-sm">${x.n}</b><span class="p-xs p-muted">${x.cat} · ${x.tipo}</span>
          <div class="p-row" style="gap:4px">${Object.entries(x.val).map(([m, d]) => `<span class="badge badge-xs badge-soft badge-${MET[m][1]}">${MET[m][0]} · ${d}d</span>`).join('')}</div></div></button>`).join('') || UI.empty('search', 'Nenhum produto encontrado', '')}</div>
      </div>
      <div class="card p-card" style="align-self:start;position:sticky;top:76px"><div class="card-body">
        ${!p ? UI.empty('printer', 'Escolha um produto', 'Toque em um produto à esquerda para montar a etiqueta.') : `
        <h3 class="p-card-title">${ic('tag', 18)} ${p.n}</h3>
        <fieldset class="fieldset"><legend class="fieldset-legend">Método de conservação *</legend>
          <div class="join p-w-full">${Object.keys(p.val).map(m => `<button class="btn btn-sm join-item p-grow ${met === m ? 'btn-primary' : ''}" data-emet="${m}">${MET[m][0]}</button>`).join('')}</div></fieldset>
        <div class="p-grid p-g2" style="gap:8px">
          <fieldset class="fieldset"><legend class="fieldset-legend">Responsável *</legend><select class="select select-sm" id="eResp"><option value="">Selecione...</option>${RESP.map(r => `<option ${v.resp === r ? 'selected' : ''}>${r}</option>`).join('')}</select></fieldset>
          <fieldset class="fieldset"><legend class="fieldset-legend">Quantidade de etiquetas</legend><div class="join"><button class="btn btn-sm join-item" data-eq="-1">−</button><input class="input input-sm join-item p-center" style="width:56px" value="${v.qtd}" id="eQtd"><button class="btn btn-sm join-item" data-eq="1">+</button></div></fieldset>
        </div>
        <div class="collapse collapse-arrow" style="border:1px solid var(--color-base-300)"><input type="checkbox"><div class="collapse-title p-sm p-b">Campos opcionais</div><div class="collapse-content p-col" style="gap:6px">
          <input class="input input-sm p-w-full" placeholder="Lote" id="eLote" value="${v.lote}"><input class="input input-sm p-w-full" placeholder="Observação" id="eObs" value="${v.obs}"></div></div>
        <span class="p-caps">Preview 60×60mm</span>
        <div class="p-label">
          <div class="p-row p-between nowrap"><b style="font-size:13px">VAI TER PIZZA!</b><span style="font-size:10px">${MET[met][0].toUpperCase()}</span></div>
          <b style="font-size:16px;line-height:1.1">${p.n.toUpperCase()}</b>
          <div style="font-size:10px;display:grid;grid-template-columns:auto 1fr;gap:0 6px"><span>Manipulação:</span><b>${fmt(now)}</b><span>Validade:</span><b style="font-size:12px">${fmt(venc)}</b><span>Resp.:</span><b>${v.resp || '—'}</b>${v.lote ? `<span>Lote:</span><b>${v.lote}</b>` : ''}</div>
          <div class="p-row p-between nowrap"><span style="font-size:9px">VTP-${seq + 1}</span><span class="p-qr"></span></div>
        </div>
        <button class="btn btn-primary btn-lg" id="eImprimir">${ic('printer', 18)} Imprimir ${v.qtd} etiqueta${v.qtd > 1 ? 's' : ''}</button>`}
      </div></div>
    </div>`;
  }

  /* ═════════ VALIDADES ═════════ */
  function tabValidades() {
    const vivas = ETQ.filter(e => e.st === 'valida');
    const cnt = s => vivas.filter(e => situ(e) === s).length;
    const lista = vivas.filter(e => v.vst === 'todas' || situ(e) === v.vst).sort((a, b) => a.val - b.val);
    return `
      <div class="p-grid p-g5">${['vencida', 'critico', 'hoje', 'amanha', 'depois'].map(s => `<button class="card p-card p-clickable" data-vst="${s}" style="border-left:5px solid var(--color-${SIT[s][1] === 'ghost' ? 'base-300' : SIT[s][1]});text-align:left;${v.vst === s ? 'box-shadow:0 0 0 2px var(--color-primary)' : ''}"><div class="card-body" style="padding:12px;gap:0"><span class="p-xs p-muted">${SIT[s][0]}</span><b class="p-num" style="font-size:26px">${cnt(s)}</b></div></button>`).join('')}</div>
      <div class="p-row">${v.vst !== 'todas' ? '<button class="btn btn-xs btn-link" data-vst="todas">Ver todas</button>' : ''}<span class="p-grow"></span>
        <span class="p-sm p-muted">${v.marc.size} selecionada(s)</span><button class="btn btn-sm btn-primary" id="eBaixa" ${v.marc.size ? '' : 'disabled'}>${ic('check', 14)} Dar baixa</button></div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th><input type="checkbox" class="checkbox checkbox-sm" id="eAll"></th><th>Produto</th><th>Conservação</th><th>Validade</th><th>Situação</th><th>Responsável</th><th>Código</th><th></th></tr></thead>
        <tbody>${lista.map(e => { const p = PROD.find(x => x.id === e.p), s = situ(e); return `<tr>
          <td><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" data-emarc="${e.cod}" ${v.marc.has(e.cod) ? 'checked' : ''}></td>
          <td><b class="p-sm">${p.n}</b><div class="p-xs p-muted">feita ${fmt(e.feita)}</div></td>
          <td><span class="badge badge-sm badge-soft badge-${MET[e.m][1]}">${MET[e.m][0]}</span></td>
          <td class="p-num p-sm">${fmt(e.val)}</td><td><span class="badge badge-sm badge-${SIT[s][1]} ${s === 'vencida' ? '' : 'badge-soft'}">${SIT[s][0]}</span></td>
          <td class="p-sm">${e.resp}</td><td class="p-xs p-muted p-num">${e.cod}</td>
          <td><button class="btn btn-ghost btn-xs" data-eedit="${e.cod}">${ic('edit-2', 13)}</button></td></tr>`; }).join('') || `<tr><td colspan="8">${UI.empty('clock', 'Nenhuma etiqueta vencendo neste dia', '')}</td></tr>`}</tbody>
      </table></div></div>`;
  }
  function modalBaixa(cods) {
    const box = App.modal(`<h3 class="p-lg p-xb">Dar baixa em ${cods.length} etiqueta(s)</h3>
      <div class="p-col" style="margin-top:12px">${[['consumida', 'Consumida / Utilizada', 'check-circle', 'success'], ['descartada', 'Descartada', 'trash-2', 'error'], ['nao', 'Não encontrada', 'help-circle', 'warning']].map(([id, l, icn, t], i) => `
        <label class="p-card p-row nowrap p-clickable" style="padding:12px"><input type="radio" name="bx" value="${id}" class="radio radio-${t}" ${i ? '' : 'checked'}><span style="color:var(--color-${t})">${ic(icn, 18)}</span><b class="p-sm">${l}</b></label>`).join('')}</div>
      <fieldset class="fieldset" id="bxTipo" style="display:none"><legend class="fieldset-legend">Tipo de desperdício *</legend><select class="select p-w-full" id="bxSel"><option value="">Selecione o tipo de desperdício</option>${['Vencimento/validade', 'Acidente/queda', 'Erro de pré-produção', 'Outro'].map(t => `<option>${t}</option>`).join('')}</select></fieldset>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="bxOk">Confirmar baixa</button></div>`);
    box.querySelectorAll('[name=bx]').forEach(r => r.onchange = () => { box.querySelector('#bxTipo').style.display = r.value === 'descartada' ? '' : 'none'; });
    box.querySelector('#bxOk').onclick = () => {
      const t = box.querySelector('[name=bx]:checked').value;
      if (t === 'descartada' && !box.querySelector('#bxSel').value) { App.toast('Selecione o tipo de desperdício', 'warning'); return; }
      ETQ.filter(e => cods.includes(e.cod)).forEach(e => e.st = t);
      v.marc.clear(); App.closeModal(); App.toast(t === 'descartada' ? 'Descarte registrado — baixa no estoque' : 'Baixa registrada'); App.go();
    };
  }

  /* ═════════ PRODUÇÃO ═════════ */
  function tabProducao() {
    const lin = [['30/10 16:40', 'Molho de tomate', '8 kg', 'Ana Ferreira', 'L-1030A', 8], ['30/10 16:10', 'Massa G boleada', '120 un', 'Diego Santos', 'L-1030B', 12], ['30/10 15:55', 'Calabresa fatiada', '6 kg', 'Diego Santos', '—', 6], ['29/10 16:30', 'Frango desfiado', '4 kg', 'Rafaela Nunes', 'L-1029A', 4], ['29/10 16:05', 'Brigadeiro de chocolate', '3 kg', 'Rafaela Nunes', '—', 6], ['28/10 16:20', 'Cebola fatiada', '2,5 kg', 'Ana Ferreira', '—', 3]];
    return `<div class="p-row">${UI.chips('eper', [{ id: 'hoje', label: 'Hoje' }, { id: 'ontem', label: 'Ontem' }, { id: '7d', label: '7 dias' }, { id: 'pers', label: 'Personalizado' }], v.prodPer)}<span class="p-grow"></span><a class="btn btn-sm" href="#preproducao">${ic('chef-hat', 14)} Ordens de pré-produção</a></div>
      <div class="stats p-card p-scroll-x" style="width:100%">${UI.stat('Produções', lin.length, 'no período', 'chef-hat')}${UI.stat('Etiquetas impressas', 39, '4 reimpressões', 'printer', 'secondary')}${UI.stat('Descartadas', 2, 'R$ 38,40 em perdas', 'trash-2', 'error')}</div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Data</th><th>Produto</th><th class="p-right">Quantidade</th><th>Responsável</th><th>Lote</th><th class="p-right">Etiquetas</th></tr></thead>
        <tbody>${lin.map(([d, p, q, r, l, n]) => `<tr><td class="p-num p-sm">${d}</td><td class="p-b">${p}</td><td class="p-right p-num">${q}</td><td>${r}</td><td class="p-muted">${l}</td><td class="p-right"><span class="badge badge-ghost">${ic('tag', 11)} ${n}</span></td></tr>`).join('')}</tbody>
      </table></div></div>`;
  }

  function render(tab) {
    TABS[1].count = ETQ.filter(e => e.st === 'valida' && ['vencida', 'critico', 'hoje'].includes(situ(e))).length;
    const body = tab === 'validades' ? tabValidades() : tab === 'producao' ? tabProducao() : tabImprimir();
    return `${UI.head('Etiquetagem', 'Impressão · Validades · Produção', `<span class="badge badge-success badge-soft"><span class="status status-success"></span> Zebra ZD220 online</span><a class="btn btn-sm btn-ghost" href="#configuracoes/etiquetagem">${ic('settings', 14)} Cadastros</a>`)}${UI.tabs('etiquetagem', TABS, tab)}${body}`;
  }
  function mount(tab, host) {
    const on = (id, ev, fn) => { const el = host.querySelector('#' + id); if (el) el[ev] = fn; };
    host.querySelectorAll('[data-ecat]').forEach(b => b.onclick = () => { v.cat = b.dataset.ecat; App.go(); });
    host.querySelectorAll('[data-eprod]').forEach(b => b.onclick = () => { v.sel = +b.dataset.eprod; v.met = ''; App.go(); });
    host.querySelectorAll('[data-emet]').forEach(b => b.onclick = () => { v.met = b.dataset.emet; App.go(); });
    host.querySelectorAll('[data-eq]').forEach(b => b.onclick = () => { v.qtd = Math.max(1, v.qtd + +b.dataset.eq); App.go(); });
    on('eQtd', 'onchange', e => { v.qtd = Math.max(1, +e.target.value || 1); App.go(); });
    on('eResp', 'onchange', e => { v.resp = e.target.value; App.go(); });
    on('eLote', 'onchange', e => { v.lote = e.target.value; App.go(); });
    on('eObs', 'onchange', e => { v.obs = e.target.value; });
    on('eBusca', 'oninput', e => { v.busca = e.target.value; App.go(); const n = document.getElementById('eBusca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
    on('eImprimir', 'onclick', () => {
      if (!v.resp) { App.toast('Informe o responsável', 'warning'); return; }
      const p = PROD.find(x => x.id === v.sel), m = v.met || Object.keys(p.val)[0];
      for (let i = 0; i < v.qtd; i++) ETQ.push({ cod: 'VTP-' + (++seq), p: p.id, m, val: addD(p.val[m]), feita: now, resp: v.resp, st: 'valida' });
      App.toast(`${v.qtd} etiqueta(s) enviada(s) para a Zebra`); v.qtd = 1; App.go();
    });
    on('eQR', 'onclick', () => {
      const box = App.modal(`<h3 class="p-lg p-xb">Ler etiqueta</h3><p class="p-sm p-muted">Aponte para o QR Code da etiqueta ou digite o código.</p>
        <div style="height:180px;margin:12px 0;border-radius:var(--radius-box);background:var(--color-neutral);display:grid;place-items:center;color:var(--color-neutral-content)">${ic('scan-line', 48)}</div>
        <label class="input p-w-full">${ic('hash', 15)}<input id="qrCod" placeholder="Digite o código da etiqueta" value="${ETQ[0].cod}"></label>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Fechar</button><button class="btn btn-primary" id="qrOk">Dar baixa nesta etiqueta</button></div>`);
      box.querySelector('#qrOk').onclick = () => { const e = ETQ.find(x => x.cod === box.querySelector('#qrCod').value.trim() && x.st === 'valida'); if (!e) { App.toast('Nenhuma etiqueta encontrada', 'warning'); return; } modalBaixa([e.cod]); };
    });
    host.querySelectorAll('[data-vst]').forEach(b => b.onclick = () => { v.vst = v.vst === b.dataset.vst ? 'todas' : b.dataset.vst; App.go(); });
    host.querySelectorAll('[data-emarc]').forEach(c => c.onchange = () => { c.checked ? v.marc.add(c.dataset.emarc) : v.marc.delete(c.dataset.emarc); App.go(); });
    on('eAll', 'onchange', e => { host.querySelectorAll('[data-emarc]').forEach(c => e.target.checked ? v.marc.add(c.dataset.emarc) : v.marc.delete(c.dataset.emarc)); App.go(); });
    on('eBaixa', 'onclick', () => modalBaixa([...v.marc]));
    host.querySelectorAll('[data-eedit]').forEach(b => b.onclick = () => {
      const e = ETQ.find(x => x.cod === b.dataset.eedit);
      const box = App.modal(`<h3 class="p-lg p-xb">Editar validade</h3><p class="p-sm p-muted">${PROD.find(x => x.id === e.p).n} · ${e.cod} · Val. original ${fmt(e.val)}</p>
        <fieldset class="fieldset"><legend class="fieldset-legend">Nova validade</legend><input type="datetime-local" class="input p-w-full" id="nv" value="2026-11-01T18:00"></fieldset>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="nvOk">Salvar</button></div>`);
      box.querySelector('#nvOk').onclick = () => { e.val = new Date(box.querySelector('#nv').value); App.closeModal(); App.toast('Validade salva'); App.go(); };
    });
    host.querySelectorAll('[data-chip="eper"]').forEach(b => b.onclick = () => { v.prodPer = b.dataset.v; App.go(); });
  }
  App.page('etiquetagem', { tabs: TABS, render, mount });
})();
