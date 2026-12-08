/* Marketing › Relacionamento — clientes (RFV) e base de clientes */
(() => {
  const GRUPOS = {
    campeoes: ['Campeões', 'success', 'Compram muito, sempre e recentemente'], fieis: ['Fiéis', 'primary', 'Frequência alta'],
    promissores: ['Promissores', 'info', 'Novos com bom ticket'], atencao: ['Precisam de atenção', 'warning', 'Frequência caindo'],
    risco: ['Em risco', 'error', 'Bons clientes sumindo'], perdidos: ['Perdidos', 'neutral', 'Mais de 90 dias sem pedir'],
  };
  const NOMES = ['Mariana Souza', 'Carlos Lima', 'Ana Paula Reis', 'Roberto Dias', 'Fernanda Rocha', 'Lucas Martins', 'Juliana Alves', 'Pedro Henrique', 'Beatriz Costa', 'Marcos Vinícius', 'Camila Duarte', 'Thiago Ramos', 'Larissa Prado', 'Gustavo Nery', 'Patrícia Moura', 'Rafael Antunes'];
  const G = Object.keys(GRUPOS);
  const CLI = NOMES.map((n, i) => ({ id: i, nome: n, tel: `(11) 9${8800 + i * 37}-${1000 + i * 211}`, grupo: G[i % 6], rec: [3, 6, 12, 25, 41, 96][i % 6] + i, ped: [31, 18, 4, 9, 7, 3][i % 6], ticket: 72 + (i * 7) % 60, canal: ['Site', 'iFood', 'WhatsApp'][i % 3], aniv: i % 5 === 0 ? `${3 + i}/11` : null, bloq: i === 13, cadastro: `${(i % 12) + 1}/2025` }));
  const v = { busca: '', grupo: '', recMax: '', aniv: false, canal: '', pg: 1 };

  function clientes() {
    const l = CLI.filter(c => (!v.busca || (c.nome + c.tel).toLowerCase().includes(v.busca.toLowerCase())) && (!v.grupo || c.grupo === v.grupo) && (!v.canal || c.canal === v.canal) && (!v.aniv || c.aniv) && (!v.recMax || c.rec <= +v.recMax));
    const med = arr => arr.reduce((s, x) => s + x, 0) / (arr.length || 1);
    return `
      <div class="p-grid p-g3" style="grid-template-columns:repeat(6,minmax(0,1fr))">${G.map(g => { const n = CLI.filter(c => c.grupo === g).length; return `<button class="card p-card p-clickable" data-grp="${g}" style="text-align:left;${v.grupo === g ? 'border-color:var(--color-primary);box-shadow:0 0 0 2px var(--color-primary)' : ''}"><div class="card-body" style="padding:12px;gap:2px">
        <span class="badge badge-sm badge-${GRUPOS[g][1]} badge-soft">${GRUPOS[g][0]}</span><b class="p-lg p-num">${n * 74}</b><span class="p-xs p-muted">${GRUPOS[g][2]}</span></div></button>`; }).join('')}</div>
      <div class="card p-card"><div class="card-body" style="padding:14px 16px">
        <div class="p-row">
          <label class="input input-sm" style="width:240px">${ic('search', 14)}<input id="mBusca" placeholder="Nome ou telefone" value="${v.busca}"></label>
          <select class="select select-sm" style="width:auto" id="mCanal"><option value="">Todos os canais</option>${['Site', 'iFood', 'WhatsApp'].map(c => `<option ${v.canal === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <label class="input input-sm" style="width:200px"><span class="p-muted p-xs">Pediu nos últimos</span><input type="number" id="mRec" value="${v.recMax}" placeholder="—"><span class="p-xs p-muted">dias</span></label>
          <label class="p-row nowrap p-sm"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" id="mAniv" ${v.aniv ? 'checked' : ''}> Aniversário nos próximos 30 dias</label>
          <span class="p-grow"></span>
          ${v.grupo || v.busca || v.canal || v.aniv || v.recMax ? '<button class="btn btn-xs btn-link" id="mLimpar">Limpar</button>' : ''}
          <button class="btn btn-sm">${ic('download', 14)} Exportar</button><button class="btn btn-sm btn-primary">${ic('send', 14)} Criar campanha</button>
        </div>
      </div></div>
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Qtd de clientes', nf(l.length * 74, 0), `de ${nf(CLI.length * 74, 0)} na base`, 'users')}
        ${UI.stat('Média de dias entre pedidos', '12,4', 'mediana 9 · mín 2 · máx 61', 'calendar', 'secondary')}
        ${UI.stat('Frequência média', nf(med(l.map(c => c.ped)), 1) + ' pedidos', 'no período', 'repeat', 'accent')}
        ${UI.stat('Ticket médio', brl(med(l.map(c => c.ticket))), 'por pedido', 'tag', 'info')}
      </div>
      <div class="card p-card"><div class="p-scroll-x"><table class="table">
        <thead><tr><th>Cliente</th><th>Grupo</th><th class="p-right">Recência</th><th class="p-right">Pedidos</th><th class="p-right">Ticket médio</th><th>Canal</th><th>Aniversário</th><th></th></tr></thead>
        <tbody>${l.map(c => `<tr class="p-clickable" data-cli="${c.id}">
          <td><div class="p-row nowrap"><div class="avatar avatar-placeholder"><div style="width:32px;border-radius:999px;background:var(--color-base-300)"><span class="p-xs p-b">${c.nome.split(' ').map(x => x[0]).join('')}</span></div></div><div><b class="p-sm">${c.nome}</b><div class="p-xs p-muted">${c.tel}</div></div></div></td>
          <td><span class="badge badge-sm badge-${GRUPOS[c.grupo][1]} badge-soft">${GRUPOS[c.grupo][0]}</span>${c.bloq ? ' <span class="badge badge-sm badge-error">Bloqueado no CW</span>' : ''}</td>
          <td class="p-right p-num ${c.rec > 60 ? 'p-text-error' : ''}">${c.rec} dias</td><td class="p-right p-num">${c.ped}</td><td class="p-right p-num">${brl(c.ticket)}</td>
          <td><span class="badge badge-ghost badge-sm">${c.canal}</span></td><td class="p-sm">${c.aniv ? ic('gift', 13) + ' ' + c.aniv : '<span class="p-muted">Não informada</span>'}</td><td class="p-muted">${ic('chevron-right', 14)}</td></tr>`).join('') || `<tr><td colspan="8">${UI.empty('users', 'Nenhum cliente com esses filtros', '')}</td></tr>`}</tbody>
      </table></div>
      <div class="p-row p-between" style="padding:12px 16px"><span class="p-xs p-muted">Mostrando ${l.length} de ${nf(l.length * 74, 0)}</span><div class="join"><button class="join-item btn btn-sm">«</button><button class="join-item btn btn-sm btn-active">1</button><button class="join-item btn btn-sm">2</button><button class="join-item btn btn-sm">3</button><button class="join-item btn btn-sm">»</button></div></div></div>`;
  }
  function modalCliente(c) {
    const box = App.modal(`<div class="p-row p-between"><div class="p-row nowrap"><div class="avatar avatar-placeholder"><div style="width:48px;border-radius:999px;background:var(--color-primary);color:var(--color-primary-content)"><span class="p-b">${c.nome.split(' ').map(x => x[0]).join('')}</span></div></div><div><h3 class="p-lg p-xb">${c.nome}</h3><span class="p-sm p-muted">${c.tel} · cliente desde ${c.cadastro}</span></div></div><span class="badge badge-${GRUPOS[c.grupo][1]}">${GRUPOS[c.grupo][0]}</span></div>
      <div class="p-grid p-g4" style="gap:8px;margin:14px 0">${[['Recência', c.rec + ' dias'], ['Pedidos', c.ped], ['Ticket médio', brl(c.ticket)], ['Total gasto', brl0(c.ped * c.ticket)]].map(([l, x]) => `<div class="p-card" style="padding:10px 12px"><span class="p-xs p-muted">${l}</span><div class="p-b">${x}</div></div>`).join('')}</div>
      <div role="tablist" class="tabs tabs-border"><a role="tab" class="tab tab-active">Histórico de pedidos</a><a role="tab" class="tab">Comunicação e fidelidade</a></div>
      <table class="table table-sm"><thead><tr><th>Data</th><th>Pedido</th><th>Canal</th><th>Status</th><th class="p-right">Total</th></tr></thead>
        <tbody>${[0, 1, 2, 3, 4].map(i => `<tr><td class="p-num">${28 - i * 6}/10</td><td>#${1048 - i * 97}</td><td>${c.canal}</td><td><span class="badge badge-sm badge-soft ${i === 2 ? 'badge-error' : 'badge-success'}">${i === 2 ? 'Cancelado' : 'Concluído'}</span></td><td class="p-right p-num">${brl(c.ticket + i * 4)}</td></tr>`).join('')}</tbody></table>
      <div class="modal-action"><a class="btn btn-ghost" href="#omnichannel/inbox" onclick="App.closeModal()">${ic('message-circle', 14)} Abrir conversa</a><button class="btn" onclick="App.closeModal()">Fechar</button></div>`, { wide: true });
    box.querySelectorAll('.tab').forEach((t, i) => t.onclick = () => { box.querySelectorAll('.tab').forEach(x => x.classList.remove('tab-active')); t.classList.add('tab-active'); if (i) box.querySelector('table').innerHTML = `<tbody><tr><td>Opt-in WhatsApp</td><td><span class="badge badge-success badge-sm">Sim</span></td></tr><tr><td>Última campanha</td><td>“Volta pra gente” · 12/10 · abriu</td></tr><tr><td>Cupons usados</td><td>VOLTA10 (2×)</td></tr></tbody>`; });
  }

  function base() {
    const meses = [['mai', 820, 3100, 610], ['jun', 910, 3240, 640], ['jul', 760, 3390, 700], ['ago', 1040, 3510, 690], ['set', 980, 3680, 720], ['out', 1120, 3820, 760]];
    const max = Math.max(...meses.map(m => m[1] + m[2] + m[3]));
    return `
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Total de clientes', '5.700', 'com ao menos 1 pedido', 'users')}
        ${UI.stat('Novos no mês', '1.120', '↗ 14% vs. setembro', 'user-plus', 'success')}
        ${UI.stat('Recorrentes', '3.820', '67% da base ativa', 'repeat', 'primary')}
        ${UI.stat('Inativos (90d+)', '760', 'candidatos a reativação', 'user', 'error')}
      </div>
      <div class="p-grid p-g-2-1">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('bar-chart-2', 18)} Evolução da base por mês</h3>
          <div class="p-bars" style="height:200px">${meses.map(([, n, r, i]) => `<div style="display:grid;align-content:end;height:100%;gap:2px">${[[i, 'var(--color-error)'], [r, 'var(--color-primary)'], [n, 'var(--color-success)']].map(([x, c]) => `<div style="height:${x / max * 180}px;background:${c};border-radius:4px"></div>`).join('')}</div>`).join('')}</div>
          <div class="p-bars-x">${meses.map(m => `<span>${m[0]}</span>`).join('')}</div>
          <div class="p-row p-xs">${[['Novos', 'success'], ['Recorrentes', 'primary'], ['Inativos', 'error']].map(([l, t]) => `<span class="p-row nowrap"><span class="p-val-dot" style="background:var(--color-${t})"></span>${l}</span>`).join('')}</div></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('pie-chart', 18)} Composição (RFV)</h3>
          ${G.map((g, i) => { const n = [410, 1280, 690, 980, 520, 1820][i]; return `<div><div class="p-row p-between p-sm"><span class="badge badge-sm badge-${GRUPOS[g][1]} badge-soft">${GRUPOS[g][0]}</span><b class="p-num">${nf(n, 0)}</b></div><progress class="progress progress-${GRUPOS[g][1]}" value="${n}" max="1820"></progress></div>`; }).join('')}
          <a class="btn btn-sm btn-ghost" href="#marketing/rel-clientes">Ver clientes ${ic('arrow-right', 14)}</a></div></div>
      </div>`;
  }

  function render(tab) {
    return tab === 'rel-base' ? `${UI.head('Base de clientes', 'Relacionamento · composição e evolução')}${base()}` : `${UI.head('Clientes', 'Relacionamento · segmentação RFV e histórico')}${clientes()}`;
  }
  function mount(tab, host) {
    const on = (id, ev, fn) => { const el = host.querySelector('#' + id); if (el) el[ev] = fn; };
    host.querySelectorAll('[data-grp]').forEach(b => b.onclick = () => { v.grupo = v.grupo === b.dataset.grp ? '' : b.dataset.grp; App.go(); });
    on('mBusca', 'oninput', e => { v.busca = e.target.value; App.go(); const n = document.getElementById('mBusca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
    on('mCanal', 'onchange', e => { v.canal = e.target.value; App.go(); });
    on('mRec', 'onchange', e => { v.recMax = e.target.value; App.go(); });
    on('mAniv', 'onchange', e => { v.aniv = e.target.checked; App.go(); });
    on('mLimpar', 'onclick', () => { Object.assign(v, { busca: '', grupo: '', recMax: '', aniv: false, canal: '' }); App.go(); });
    host.querySelectorAll('[data-cli]').forEach(tr => tr.onclick = () => modalCliente(CLI[tr.dataset.cli]));
  }
  App.page('marketing', { render, mount });
})();
