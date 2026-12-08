/* Dashboard — saudação, KPIs, pipeline, pedidos por hora, canais, tempos e pedidos em aberto */
(() => {
  let periodo = 'hoje';
  let timer = null;

  const STATUS_TONE = { 'Aguardando': 'ghost', 'Em preparo': 'primary', 'Pronto': 'accent', 'Em rota': 'warning', 'Entregue': 'success' };
  const CANAIS = [
    { nome: 'Site', n: 21, v: 3420, cor: 'var(--color-primary)' },
    { nome: 'iFood', n: 12, v: 1890, cor: '#EA1D2C' },
    { nome: 'WhatsApp', n: 6, v: 1012, cor: '#25D366' },
    { nome: 'Balcão', n: 3, v: 520, cor: 'var(--color-secondary)' },
  ];

  function render() {
    const max = Math.max(...DADOS.pedidosHora.map(x => x.n));
    const totCanal = CANAIS.reduce((s, c) => s + c.v, 0);
    return `
      <div class="p-hero">
        <div class="p-row p-between" style="align-items:flex-end">
          <div class="p-col" style="gap:6px">
            <div class="p-row"><span class="badge badge-secondary">${ic('store', 12)} Loja aberta · 17h–23h</span><span class="badge" style="background:rgba(255,255,255,.18);border:0;color:inherit" id="dashCountdown">Atualiza em 60s</span></div>
            <h1 style="font-size:28px;font-weight:800;letter-spacing:-.02em">Boa noite, Yuri</h1>
            <p style="opacity:.85">Sexta-feira, 30 de outubro · pico previsto às 20h</p>
          </div>
          <div role="tablist" class="tabs tabs-box tabs-sm" style="background:rgba(255,255,255,.15)">
            ${[['hoje', 'Hoje'], ['ontem', 'Ontem'], ['7d', '7 dias'], ['ciclo', 'Ciclo']].map(([id, l]) =>
              `<a role="tab" class="tab ${periodo === id ? 'tab-active' : ''}" data-per="${id}" style="${periodo === id ? 'color:var(--color-primary)' : 'color:#fff'}">${l}</a>`).join('')}
          </div>
        </div>
      </div>

      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Faturamento', 'R$ 6.842', '<span class="p-text-success">↗ 12% vs. sexta passada</span>', 'dollar-sign')}
        ${UI.stat('Pedidos', '42', '<span class="p-text-success">↗ 5 pedidos</span>', 'shopping-bag', 'secondary')}
        ${UI.stat('Ticket médio', 'R$ 162,90', '<span class="p-text-error">↘ 2,1%</span>', 'tag', 'accent')}
        ${UI.stat('Pizzas vendidas', '71', '1,7 por pedido', 'pizza', 'primary')}
        ${UI.stat('Clientes', '42', '<b>9 novos</b> · 33 recorrentes', 'users', 'info')}
      </div>

      <div class="card p-card"><div class="card-body">
        <div class="p-row p-between"><h3 class="p-card-title">${ic('git-branch', 18)} Pipeline de pedidos</h3><span class="p-xs p-muted">agora</span></div>
        <div class="p-pipe">
          ${[['Aguardando', 2, '#BFB3F4'], ['Em preparo', 5, '#B854F8'], ['Pronto', 1, '#7518CD'], ['Em rota', 3, '#FFA500'], ['Entregues', 31, '#7AC943']].map(([l, n, c]) =>
            `<div class="p-pipe-step" style="--pc:${c}"><span class="p-xs p-muted">${l}</span><b>${n}</b></div>`).join('')}
        </div>
      </div></div>

      <div class="p-grid p-g-2-1">
        <div class="card p-card"><div class="card-body">
          <div class="p-row p-between"><h3 class="p-card-title">${ic('bar-chart-2', 18)} Pedidos por hora</h3>
            <div class="p-row p-xs p-muted"><span class="p-row nowrap"><span class="p-val-dot" style="background:var(--color-primary)"></span>Real</span><span class="p-row nowrap"><span class="p-val-dot" style="background:var(--color-base-300)"></span>Estimativa</span></div></div>
          <div>
            <div class="p-bars">${DADOS.pedidosHora.map(x => `
              <div class="p-bar ${x.now ? 'now' : ''} ${x.peak ? 'peak' : ''} ${x.future && !x.peak ? 'future' : ''}" style="height:${Math.round(x.n / max * 100)}%" title="${x.h}: ${x.n} pedidos">
                ${x.now ? '<span class="p-bar-tag p-text-primary">AGORA</span>' : ''}${x.peak ? '<span class="p-bar-tag p-text-secondary">PICO</span>' : ''}
              </div>`).join('')}</div>
            <div class="p-bars-x">${DADOS.pedidosHora.map(x => `<span>${x.h.replace(':00', 'h').replace(':30', '')}</span>`).join('')}</div>
          </div>
        </div></div>

        <div class="card p-card"><div class="card-body">
          <h3 class="p-card-title">${ic('link', 18)} Canais</h3>
          <div class="p-col">${CANAIS.map(c => `
            <div>
              <div class="p-row p-between p-sm"><span class="p-row nowrap"><span class="p-val-dot" style="background:${c.cor}"></span>${c.nome} <span class="p-muted p-xs">${c.n} ped.</span></span><b class="p-num">${brl0(c.v)}</b></div>
              <progress class="progress" value="${Math.round(c.v / totCanal * 100)}" max="100" style="color:${c.cor}"></progress>
            </div>`).join('')}
          </div>
        </div></div>
      </div>

      <div class="p-grid p-g-1-2">
        <div class="card p-card"><div class="card-body">
          <h3 class="p-card-title">${ic('timer', 18)} Tempos médios</h3>
          <div class="p-grid p-g3" style="gap:8px">
            ${[['Preparo', 18, 20, 'primary'], ['Entrega', 24, 30, 'warning'], ['Total', 42, 50, 'success']].map(([l, v, meta, t]) => `
              <div class="p-col p-center" style="justify-items:center;gap:6px">
                <div class="radial-progress" style="--value:${Math.round(v / meta * 100)};--size:4.6rem;--thickness:6px;color:var(--color-${t})" role="progressbar"><b class="p-num" style="color:var(--color-base-content)">${v}′</b></div>
                <span class="p-sm p-b">${l}</span><span class="p-xs p-muted">meta ${meta} min</span>
              </div>`).join('')}
          </div>
        </div></div>

        <div class="card p-card"><div class="card-body">
          <div class="p-row p-between"><h3 class="p-card-title">${ic('clock', 18)} Pedidos em aberto <span class="badge badge-sm">${DADOS.pedidosAbertos.length}</span></h3><a class="btn btn-ghost btn-xs" href="#kds/pedido">Abrir KDS ${ic('arrow-right', 14)}</a></div>
          <div class="p-scroll-x"><table class="table table-sm">
            <thead><tr><th>#</th><th>Cliente</th><th>Canal</th><th>Tipo</th><th>Status</th><th>Tempo</th><th class="p-right">Valor</th></tr></thead>
            <tbody>${DADOS.pedidosAbertos.map(p => `
              <tr class="p-clickable" data-ped="${p.n}">
                <td class="p-num p-b">${p.n}</td><td>${p.cli}</td>
                <td><span class="badge badge-sm badge-ghost">${p.canal}</span></td>
                <td class="p-sm">${ic(p.tipo === 'Entrega' ? 'bike' : 'user', 14)} ${p.tipo}</td>
                <td><span class="badge badge-sm badge-soft badge-${STATUS_TONE[p.status]}">${p.status}</span></td>
                <td>${p.atrasado ? `<span class="badge badge-sm badge-error">${p.min} min</span>` : `<span class="p-num p-sm">${p.min} min</span>`}</td>
                <td class="p-right p-num">${brl(p.valor)}</td>
              </tr>`).join('')}</tbody>
          </table></div>
        </div></div>
      </div>`;
  }

  function mount(_tab, host) {
    host.querySelectorAll('[data-per]').forEach(a => a.onclick = () => { periodo = a.dataset.per; App.go(); });
    host.querySelectorAll('[data-ped]').forEach(tr => tr.onclick = () => {
      const p = DADOS.pedidosAbertos.find(x => x.n == tr.dataset.ped);
      App.modal(`
        <div class="p-row p-between"><h3 class="p-lg p-xb">Pedido #${p.n}</h3><span class="badge badge-soft badge-${STATUS_TONE[p.status]}">${p.status}</span></div>
        <p class="p-sm p-muted">${p.cli} · ${p.canal} · ${p.tipo} · há ${p.min} min</p>
        <ul class="list" style="margin-top:12px">
          <li class="list-row"><span class="badge badge-neutral badge-sm">G</span><span class="p-grow">Calabresa + Portuguesa</span><span class="p-num">R$ 79,90</span></li>
          <li class="list-row"><span class="badge badge-neutral badge-sm">B</span><span class="p-grow">Refrigerante 2L</span><span class="p-num">R$ 14,00</span></li>
        </ul>
        <div class="p-row p-between" style="margin-top:8px"><b>Total</b><b class="p-num">${brl(p.valor)}</b></div>
        <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Fechar</button><a class="btn btn-primary" href="#kds/pedido" onclick="App.closeModal()">Ver no KDS</a></div>`);
    });
    clearInterval(timer);
    let s = 60;
    timer = setInterval(() => {
      const el = document.getElementById('dashCountdown');
      if (!el) { clearInterval(timer); return; }
      s = s <= 1 ? 60 : s - 1;
      el.textContent = `Atualiza em ${s}s`;
    }, 1000);
  }

  App.page('dashboard', { render, mount });
})();
