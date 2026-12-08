/* Omnichannel — inbox (conversas + chat + cliente), respostas rápidas, estatísticas, integrações e configurações */
(() => {
  const CANAL = { whatsapp: ['WhatsApp', '#25D366', 'message-circle'], instagram: ['Instagram', '#E1306C', 'camera'], ifood: ['iFood', '#EA1D2C', 'shopping-bag'] };
  const STC = { aguardando: ['Aguardando', 'warning'], atendendo: ['Atendendo', 'primary'], cliente: ['Aguardando cliente', 'info'], concluida: ['Concluída', 'success'] };
  const v = { sel: 'cv1', status: 'ativas', canal: '', busca: '', nota: false };
  const now = Date.now();
  const CONVS = [
    { id: 'cv1', nome: 'Mariana Souza', tel: '(11) 98812-4410', canal: 'whatsapp', st: 'aguardando', nao: 2, desde: now - 7 * 60000, tags: ['Cliente VIP'], pedidos: 23, ticket: 96.4, gasto: 2217.2, ped: { n: 1048, st: 'Em preparo' },
      msgs: [['c', 'Boa noite! Fiz o pedido 1048 faz uns 25 min', '19:42'], ['c', 'Consegue ver se já saiu? 🙏', '19:43']] },
    { id: 'cv2', nome: 'Carlos Lima', tel: '(11) 99121-0073', canal: 'whatsapp', st: 'atendendo', nao: 0, desde: now - 3 * 60000, at: 'Ana', tags: [], pedidos: 4, ticket: 88, gasto: 352, ped: { n: 1047, st: 'Pronto' },
      msgs: [['c', 'Vocês entregam no Jardim Paulista?', '19:31'], ['a', 'Boa noite, Carlos! Entregamos sim, taxa de R$ 6,90 🍕', '19:32', 'Ana'], ['c', 'Perfeito, vou pedir pelo site', '19:33'], ['n', 'Cliente perguntou de cupom antes — oferecer VOLTA10 se reclamar do frete', '19:34', 'Ana']] },
    { id: 'cv3', nome: '@juh.alves', canal: 'instagram', st: 'aguardando', nao: 1, desde: now - 22 * 60000, tags: [], pedidos: 0, story: true,
      msgs: [['c', 'Mencionou no story: “melhor pizza da região 🔥”', '19:20']] },
    { id: 'cv4', nome: 'Pedido iFood #8821', canal: 'ifood', st: 'cliente', nao: 0, desde: now - 41 * 60000, tags: ['Atraso'], pedidos: 1, ped: { n: 'iF-8821', st: 'Em rota' },
      msgs: [['c', 'Meu pedido ainda não chegou', '19:01'], ['a', 'Oi! Já está com o motoboy, chega em ~8 min 🛵', '19:03', 'IA'], ['s', 'Resposta automática enviada pela Pizzinha', '19:03']] },
    { id: 'cv5', nome: 'Roberto Dias', tel: '(11) 97733-1802', canal: 'whatsapp', st: 'concluida', nao: 0, desde: now - 95 * 60000, tags: [], pedidos: 11, ticket: 112, gasto: 1232,
      msgs: [['c', 'Obrigado, chegou certinho!', '18:10'], ['a', 'Nós que agradecemos! Bom apetite 😋', '18:11', 'Ana']] },
  ];
  const RESP = [
    { cat: 'Pedidos', at: '/atraso', t: 'Pedido atrasado', c: 'Oi {nome}! Seu pedido já está {status}. Pedimos desculpas pela demora, chega em até {min} minutos 🙏' },
    { cat: 'Pedidos', at: '/saiu', t: 'Saiu para entrega', c: 'Seu pedido saiu para entrega! 🛵 Em breve chega aí.' },
    { cat: 'Info da loja', at: '/horario', t: 'Horário', c: 'Funcionamos todos os dias das 17h às 23h 🍕' },
    { cat: 'Info da loja', at: '/area', t: 'Área de entrega', c: 'Entregamos em Vila Mariana, Moema, Saúde e Jardim Paulista.' },
    { cat: 'Cupons', at: '/volta10', t: 'Cupom de retorno', c: 'Use o cupom VOLTA10 e ganhe 10% no próximo pedido 💜' },
  ];
  const ATEND = [['Ana Ferreira', 'online', 3], ['Pedro Lima', 'online', 1], ['Yuri Pappas', 'ausente', 0]];
  const mins = t => Math.round((Date.now() - t) / 60000);

  /* ═════════ INBOX ═════════ */
  function inbox() {
    const lista = CONVS.filter(c => (v.status === 'ativas' ? c.st !== 'concluida' : c.st === 'concluida') && (!v.canal || c.canal === v.canal) && (!v.busca || c.nome.toLowerCase().includes(v.busca.toLowerCase())));
    const c = CONVS.find(x => x.id === v.sel);
    return `<div class="p-inbox card p-card">
      <aside class="p-inbox-list">
        <div style="padding:12px;display:grid;gap:8px;border-bottom:1px solid var(--color-base-300)">
          <label class="input input-sm p-w-full">${ic('search', 14)}<input id="oBusca" placeholder="Nome ou telefone" value="${v.busca}"></label>
          <div class="p-row nowrap">${UI.chips('ost', [{ id: 'ativas', label: 'Ativas', count: CONVS.filter(x => x.st !== 'concluida').length }, { id: 'concluidas', label: 'Concluídas' }], v.status)}</div>
          <div class="p-row nowrap">${[['', 'Todos'], ...Object.entries(CANAL).map(([k, x]) => [k, x[0]])].map(([k, l]) => `<button class="btn btn-xs ${v.canal === k ? 'btn-neutral' : 'btn-ghost'}" data-ocanal="${k}">${l}</button>`).join('')}</div>
        </div>
        <ul class="menu p-w-full" style="padding:6px">${lista.map(x => `
          <li><a class="${x.id === v.sel ? 'menu-active' : ''}" data-conv="${x.id}" style="align-items:flex-start;gap:10px">
            <div class="avatar avatar-placeholder indicator">${x.nao ? `<span class="indicator-item badge badge-xs badge-secondary">${x.nao}</span>` : ''}<div style="width:38px;border-radius:999px;background:${CANAL[x.canal][1]};color:#fff"><span class="p-xs p-b">${x.nome.replace('@', '').slice(0, 2).toUpperCase()}</span></div></div>
            <span class="p-grow" style="min-width:0"><span class="p-row nowrap p-between"><b class="p-sm" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.nome}</b><span class="p-xs p-muted">${x.msgs.at(-1)[2]}</span></span>
              <span class="p-xs p-muted" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${x.msgs.at(-1)[1]}</span>
              <span class="p-row nowrap" style="margin-top:3px;gap:4px"><span class="badge badge-xs badge-soft badge-${STC[x.st][1]} ${x.st === 'aguardando' && mins(x.desde) > 5 ? 'p-pulse' : ''}">${STC[x.st][0]}${x.st === 'aguardando' ? ' · ' + mins(x.desde) + ' min' : ''}</span>${x.tags.map(t => `<span class="badge badge-xs badge-ghost">${t}</span>`).join('')}</span></span>
          </a></li>`).join('') || `<li class="p-muted p-sm" style="padding:20px">Nenhuma conversa ${v.status === 'ativas' ? 'ativa' : 'concluída'}.</li>`}</ul>
        <div class="p-inbox-pres">${ATEND.map(([n, s, q]) => `<span class="p-row nowrap p-xs" title="${n} · ${q} conversas"><span class="status ${s === 'online' ? 'status-success' : 'status-warning'}"></span>${n.split(' ')[0]} <span class="p-muted">${q}</span></span>`).join('')}</div>
      </aside>
      ${c ? chat(c) : `<section class="p-inbox-chat" style="place-items:center;display:grid">${UI.empty('message-circle', 'Selecione uma conversa', '')}</section>`}
      ${c ? painel(c) : '<aside></aside>'}
    </div>`;
  }
  function chat(c) {
    return `<section class="p-inbox-chat">
      <header class="p-row" style="padding:10px 16px;border-bottom:1px solid var(--color-base-300)">
        <span style="color:${CANAL[c.canal][1]}">${ic(CANAL[c.canal][2], 18)}</span><b>${c.nome}</b><span class="badge badge-sm badge-soft badge-${STC[c.st][1]}">${STC[c.st][0]}</span>${c.at ? `<span class="p-xs p-muted">com ${c.at}</span>` : ''}
        <span class="p-grow"></span>
        <button class="btn btn-sm btn-ghost" id="oTransf">${ic('repeat', 14)} Transferir</button>
        ${c.st !== 'concluida' ? `<button class="btn btn-sm btn-success" id="oConcluir">${ic('check', 14)} Concluir</button>` : ''}
      </header>
      <div class="p-inbox-msgs" id="oMsgs">
        <div class="divider p-xs">Hoje</div>
        ${c.story ? `<div class="p-card p-sm" style="padding:10px;max-width:280px;justify-self:center;text-align:center">${ic('camera', 16)} Este contato citou o seu perfil em um story <a class="link link-primary p-xs" style="display:block">Ver story ↗</a></div>` : ''}
        ${c.msgs.map(([q, t, h, quem]) => q === 's' ? `<div class="p-xs p-muted p-center">${ic('sparkles', 12)} ${t}</div>`
          : q === 'n' ? `<div class="chat chat-end"><div class="chat-header p-xs">Nota interna · ${quem}</div><div class="chat-bubble chat-bubble-warning p-sm">${ic('lock', 12)} ${t}</div></div>`
          : `<div class="chat ${q === 'c' ? 'chat-start' : 'chat-end'}"><div class="chat-header p-xs p-muted">${q === 'c' ? c.nome : quem} <time>${h}</time></div><div class="chat-bubble p-sm ${q === 'a' ? (quem === 'IA' ? 'chat-bubble-accent' : 'chat-bubble-primary') : ''}">${t}</div></div>`).join('')}
      </div>
      <footer style="padding:10px 12px;border-top:1px solid var(--color-base-300);${v.nota ? 'background:color-mix(in oklab,var(--color-warning) 12%,transparent)' : ''}">
        <div class="p-row nowrap" style="margin-bottom:6px">
          <div class="join"><button class="btn btn-xs join-item ${!v.nota ? 'btn-active' : ''}" data-nota="0">Resposta</button><button class="btn btn-xs join-item ${v.nota ? 'btn-active' : ''}" data-nota="1">${ic('lock', 11)} Nota interna</button></div>
          <span class="p-grow"></span>
          <button class="btn btn-xs btn-ghost" id="oIA">${ic('sparkles', 12)} Gerar resposta com IA</button>
        </div>
        <div class="p-row nowrap">
          <button class="btn btn-ghost btn-sm btn-square" title="Anexo">${ic('paperclip', 16)}</button>
          <button class="btn btn-ghost btn-sm btn-square" title="Emoji">${ic('smile', 16)}</button>
          <div class="dropdown dropdown-top p-grow" id="oDrop"><textarea class="textarea p-w-full" rows="1" id="oTxt" placeholder="${v.nota ? 'Nota interna — não vai pro cliente...' : 'Digite sua resposta... (/ pra respostas rápidas)'}" style="min-height:40px;resize:none"></textarea>
            <ul class="dropdown-content menu p-card" id="oSug" style="width:100%;z-index:10;display:none"></ul></div>
          <button class="btn btn-primary btn-square" id="oEnviar">${ic('send', 16)}</button>
        </div>
      </footer>
    </section>`;
  }
  function painel(c) {
    return `<aside class="p-inbox-side">
      <div class="p-col p-center" style="justify-items:center;gap:4px;padding:16px 0">
        <div class="avatar avatar-placeholder"><div style="width:56px;border-radius:999px;background:${CANAL[c.canal][1]};color:#fff"><span class="p-b">${c.nome.replace('@', '').slice(0, 2).toUpperCase()}</span></div></div>
        <b>${c.nome}</b><span class="p-xs p-muted">${c.tel || 'Sem telefone cadastrado'}</span>
      </div>
      ${c.pedidos ? `<div class="p-grid p-g3 p-center" style="gap:4px">${[['Pedidos', c.pedidos], ['Ticket médio', c.ticket ? brl0(c.ticket) : '—'], ['Total gasto', c.gasto ? brl0(c.gasto) : '—']].map(([l, x]) => `<div><div class="p-b p-sm p-num">${x}</div><div class="p-xs p-muted">${l}</div></div>`).join('')}</div>` : '<p class="p-xs p-muted p-center">Contato sem pedidos vinculados</p>'}
      <div class="divider p-xs" style="margin:8px 0">Pedido vinculado</div>
      ${c.ped ? `<div class="p-card" style="padding:10px 12px"><div class="p-row p-between"><b>#${c.ped.n}</b><span class="badge badge-sm badge-primary badge-soft">${c.ped.st}</span></div><a class="link link-primary p-xs" href="#kds/pedido">Ver no KDS →</a></div>`
        : `<button class="btn btn-sm btn-ghost p-w-full">${ic('link', 14)} Vincular pedido</button>`}
      <div class="divider p-xs" style="margin:8px 0">Pedidos de hoje no Cardápio Web</div>
      <ul class="list">${[['#1048', '19:17', 'Em preparo', 94.9], ['#0981', 'ontem', 'Concluído', 88]].slice(0, c.pedidos ? 2 : 0).map(([n, h, s, x]) => `<li class="list-row" style="padding:6px 0"><b class="p-sm">${n}</b><span class="p-xs p-muted p-grow">${h} · ${s}</span><span class="p-num p-xs">${brl(x)}</span></li>`).join('') || '<li class="p-xs p-muted">Nenhum pedido encontrado.</li>'}</ul>
      <div class="divider p-xs" style="margin:8px 0">Tags</div>
      <div class="p-row">${c.tags.map(t => `<span class="badge badge-sm">${t} <span class="p-clickable">×</span></span>`).join('')}<button class="btn btn-xs btn-ghost">${ic('plus', 12)} Tag</button></div>
    </aside>`;
  }

  /* ═════════ RESPOSTAS RÁPIDAS ═════════ */
  function respostas() {
    const cats = [...new Set(RESP.map(r => r.cat))];
    return `<div class="p-row p-between"><p class="p-sm p-muted">No chat, digite <kbd class="kbd kbd-sm">/</kbd> + atalho para inserir. Variáveis: {nome}, {status}, {min}.</p><button class="btn btn-primary btn-sm" id="rNova">${ic('plus', 14)} Nova resposta rápida</button></div>
      ${cats.map(cat => `<div class="card p-card"><div class="card-body"><h3 class="p-card-title">${cat} <span class="badge badge-sm">${RESP.filter(r => r.cat === cat).length}</span></h3>
        <ul class="list">${RESP.filter(r => r.cat === cat).map(r => `<li class="list-row" style="align-items:center"><kbd class="kbd">${r.at}</kbd><div class="p-grow"><b class="p-sm">${r.t}</b><div class="p-xs p-muted">${r.c}</div></div>
          <button class="btn btn-ghost btn-xs btn-square" data-redit="${RESP.indexOf(r)}">${ic('edit-2', 14)}</button><button class="btn btn-ghost btn-xs btn-square p-text-error" data-rdel="${RESP.indexOf(r)}">${ic('trash-2', 14)}</button></li>`).join('')}</ul></div></div>`).join('')}`;
  }
  function modalResp(r) {
    const box = App.modal(`<h3 class="p-lg p-xb">${r ? 'Editar resposta' : 'Nova resposta rápida'}</h3>
      <div class="p-grid p-g2"><fieldset class="fieldset"><legend class="fieldset-legend">Título</legend><input class="input" id="rT" value="${r?.t || ''}"></fieldset>
        <fieldset class="fieldset"><legend class="fieldset-legend">Atalho</legend><label class="input"><span class="p-muted">/</span><input id="rA" value="${(r?.at || '').replace('/', '')}"></label></fieldset></div>
      <fieldset class="fieldset"><legend class="fieldset-legend">Categoria</legend><select class="select p-w-full" id="rCat">${[...new Set(RESP.map(x => x.cat))].map(c => `<option ${r?.cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select></fieldset>
      <fieldset class="fieldset"><legend class="fieldset-legend">Conteúdo da resposta</legend><textarea class="textarea p-w-full" rows="4" id="rC" maxlength="300">${r?.c || ''}</textarea><span class="label">até 300 caracteres</span></fieldset>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="rOk">Salvar</button></div>`);
    box.querySelector('#rOk').onclick = () => {
      const d = { t: box.querySelector('#rT').value, at: '/' + box.querySelector('#rA').value, cat: box.querySelector('#rCat').value, c: box.querySelector('#rC').value };
      if (!d.t || d.at === '/') { App.toast('Preencha título e atalho', 'warning'); return; }
      if (r) Object.assign(r, d); else RESP.push(d); App.closeModal(); App.toast('Resposta salva'); App.go();
    };
  }

  /* ═════════ ESTATÍSTICAS ═════════ */
  function estatisticas() {
    const horas = [4, 9, 18, 31, 42, 38, 27, 14, 6];
    const max = Math.max(...horas);
    return `<div class="p-row">${UI.chips('oper', [{ id: 'hoje', label: 'Hoje' }, { id: '7d', label: '7 dias' }, { id: '30d', label: '30 dias' }], '7d')}</div>
      <div class="stats p-card p-scroll-x" style="width:100%">
        ${UI.stat('Conversas', 412, '↗ 9% vs. semana anterior', 'message-circle')}
        ${UI.stat('1ª resposta', '2m 41s', 'meta 3 min', 'timer', 'success')}
        ${UI.stat('Respondidas pela IA', '38%', '157 conversas', 'sparkles', 'accent')}
        ${UI.stat('Não respondidas', 6, 'passaram de 15 min', 'alert-triangle', 'error')}
      </div>
      <div class="p-grid p-g-2-1">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('clock', 18)} Conversas por hora</h3>
          <div class="p-bars">${horas.map(h => `<div class="p-bar ${h === max ? 'peak' : ''}" style="height:${h / max * 100}%"></div>`).join('')}</div>
          <div class="p-bars-x">${horas.map((_, i) => `<span>${15 + i}h</span>`).join('')}</div></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('link', 18)} Por canal</h3>
          ${[['whatsapp', 288], ['ifood', 79], ['instagram', 45]].map(([k, n]) => `<div><div class="p-row p-between p-sm"><span>${CANAL[k][0]}</span><b>${n}</b></div><progress class="progress" style="color:${CANAL[k][1]}" value="${n}" max="412"></progress></div>`).join('')}</div></div>
      </div>
      <div class="p-grid p-g2">
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('trophy', 18)} Ranking de atendentes</h3>
          <table class="table table-sm"><thead><tr><th>Atendente</th><th class="p-right">Conversas</th><th class="p-right">1ª resposta</th><th class="p-right">Concluídas</th></tr></thead>
          <tbody>${[['Ana Ferreira', 162, '1m 58s', 158], ['Pedro Lima', 88, '3m 12s', 84], ['Pizzinha (IA)', 157, '4s', 121]].map(([n, c, t, k], i) => `<tr><td><span class="badge badge-sm ${i ? 'badge-ghost' : 'badge-secondary'}">${i + 1}</span> ${n}</td><td class="p-right p-num">${c}</td><td class="p-right p-num">${t}</td><td class="p-right p-num">${k}</td></tr>`).join('')}</tbody></table></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('star', 18)} Reputação</h3>
          ${[['iFood', 4.8, 312], ['Google Meu Negócio', 4.7, 1180]].map(([n, nota, q]) => `<div class="p-row p-between"><span class="p-sm">${n}</span><span class="p-row nowrap"><div class="rating rating-sm rating-half">${[1, 2, 3, 4, 5].map(s => `<div class="mask mask-star-2 bg-warning" style="background:var(--color-warning);${s > Math.round(nota) ? 'opacity:.25' : ''}"></div>`).join('')}</div><b>${nota}</b><span class="p-xs p-muted">${q} avaliações</span></span></div>`).join('')}
          <div class="divider p-xs" style="margin:6px 0">Sentimento das últimas avaliações</div>
          <div class="p-row"><span class="badge badge-success badge-soft">82% positivas</span><span class="badge badge-ghost">12% neutras</span><span class="badge badge-error badge-soft">6% negativas</span></div></div></div>
      </div>`;
  }

  /* ═════════ INTEGRAÇÕES ═════════ */
  function integracoes() {
    const it = [['whatsapp', 'Conectado', 'success', '(11) 4002-8922 · via QR Code', 'Reconectar / Trocar número'], ['instagram', 'Conectado', 'success', '@vaiterpizza · token renova sozinho em 41 dias', 'Gerenciar'], ['ifood', 'Não conectado', 'error', 'Credenciais iFood não configuradas.', 'Conectar']];
    return `<div class="p-grid p-g3">${it.map(([k, s, t, d, b]) => `<div class="card p-card"><div class="card-body">
      <div class="p-row p-between"><span class="p-row nowrap" style="color:${CANAL[k][1]}">${ic(CANAL[k][2], 22)}<b style="color:var(--color-base-content)">${CANAL[k][0]}</b></span><span class="badge badge-${t} badge-soft"><span class="status status-${t}"></span> ${s}</span></div>
      <p class="p-sm p-muted">${d}</p>
      <button class="btn btn-sm ${t === 'error' ? 'btn-primary' : ''}" data-integ="${k}">${b}</button></div></div>`).join('')}
      <div class="card p-card" style="opacity:.6"><div class="card-body"><div class="p-row p-between"><b>Google Meu Negócio</b><span class="badge badge-ghost">Em breve</span></div><p class="p-sm p-muted">Responder avaliações direto daqui.</p></div></div></div>`;
  }
  function modalIntegracao(k) {
    if (k === 'whatsapp') return App.modal(`<h3 class="p-lg p-xb">Conectar WhatsApp</h3><p class="p-sm p-muted">No celular da loja: WhatsApp → Aparelhos conectados → Conectar aparelho.</p>
      <div style="width:200px;height:200px;margin:16px auto;border-radius:var(--radius-box);background:repeating-conic-gradient(var(--color-base-content) 0 25%, var(--color-base-100) 0 50%) 0 0/20px 20px;opacity:.85"></div>
      <p class="p-xs p-muted p-center">QR Code fictício · expira em 60s</p><div class="modal-action"><button class="btn" onclick="App.closeModal()">Fechar</button></div>`);
    App.modal(`<h3 class="p-lg p-xb">${CANAL[k][0]}</h3>
      ${(k === 'ifood' ? ['IFOOD_CLIENT_ID', 'IFOOD_CLIENT_SECRET'] : ['Page ID (Facebook)', 'Instagram Business Account ID', 'Page Access Token']).map(l => `<fieldset class="fieldset"><legend class="fieldset-legend">${l}</legend><input class="input p-w-full" type="${l.includes('SECRET') || l.includes('Token') ? 'password' : 'text'}"></fieldset>`).join('')}
      <p class="p-xs p-muted">${k === 'ifood' ? 'Você pode obter essas credenciais no Portal de Desenvolvedores do iFood.' : 'Conta Instagram Business/Creator vinculada a uma Página do Facebook.'}</p>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="App.closeModal();App.toast('Credenciais salvas')">Salvar e testar</button></div>`);
  }

  /* ═════════ CONFIGURAÇÕES ═════════ */
  function configuracoes() {
    const sec = (t, d, body) => `<div class="collapse collapse-arrow p-card"><input type="checkbox"><div class="collapse-title"><b>${t}</b><div class="p-xs p-muted">${d}</div></div><div class="collapse-content p-col">${body}</div></div>`;
    const f = (l, inp) => `<fieldset class="fieldset"><legend class="fieldset-legend">${l}</legend>${inp}</fieldset>`;
    return `<div class="card p-card"><div class="card-body p-row p-between">
        <div><b>Respostas automáticas (Pizzinha · IA)</b><div class="p-xs p-muted">A IA usa todas as seções abaixo para responder no chat. Casos sensíveis pedem intervenção humana.</div></div>
        <input type="checkbox" class="toggle toggle-primary toggle-lg" checked id="oAuto"></div></div>
      ${sec('Personalidade', 'Como o assistente se apresenta e fala', `<div class="p-grid p-g2">${f('Nome da pizzaria', '<input class="input p-w-full" value="Vai Ter Pizza!">')}${f('Tom de voz', '<select class="select p-w-full"><option>Caloroso e descontraído</option><option>Formal e profissional</option><option>Divertido e jovem</option></select>')}</div>
        ${f('Como o assistente se apresenta?', '<input class="input p-w-full" value="Olá! Sou a Pizzinha, da Vai Ter Pizza! 🍕">')}${f('Emojis preferidos da marca (opcional)', '<input class="input p-w-full" value="🍕 💜 🔥">')}${f('Frases que NUNCA devem aparecer', '<textarea class="textarea p-w-full" rows="2">Infelizmente; Não é possível</textarea>')}`)}
      ${sec('Info da loja', 'Endereço, cardápio, área de entrega e contatos', `<div class="p-grid p-g2">${f('Endereço completo', '<input class="input p-w-full" value="Rua Domingos de Morais, 1200 — Vila Mariana">')}${f('Link do cardápio', '<input class="input p-w-full" value="vaiterpizza.com.br">')}${f('Horário — Seg a Sex', '<input class="input p-w-full" value="17h às 23h">')}${f('Horário — Sáb e Dom', '<input class="input p-w-full" value="17h às 23h30">')}</div>
        ${f('Bairros atendidos', '<input class="input p-w-full" placeholder="Centro, Vila Mariana, Moema..." value="Vila Mariana, Moema, Saúde, Jardim Paulista">')}${f('Formas de pagamento aceitas', `<div class="p-row">${['Pix', 'Cartão crédito', 'Cartão débito', 'Dinheiro', 'Vale-refeição'].map((p, i) => `<label class="p-row nowrap p-sm"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" ${i < 4 ? 'checked' : ''}>${p}</label>`).join('')}</div>`)}`)}
      ${sec('Políticas', 'Cancelamento, pagamento, troca e regras gerais', `<div class="p-grid p-g2">${f('Aceita cancelamento após o preparo iniciar?', '<select class="select p-w-full"><option>Não, nunca</option><option>Cancela se o motoboy ainda não saiu</option><option>Depende do caso</option></select>')}${f('Aceita devolução / troca?', '<select class="select p-w-full"><option>Depende do caso</option><option>Sim</option><option>Não</option></select>')}${f('Compensações', '<select class="select p-w-full"><option>Desconto na próxima compra</option><option>Cupom imediato</option><option>Nunca sem aprovação</option></select>')}${f('Avisar cliente após quantos min de atraso?', '<input type="number" class="input p-w-full" value="10">')}</div>
        ${f('Mensagem padrão para atraso', '<textarea class="textarea p-w-full" rows="2">Seu pedido está levando um pouco mais que o normal, mas já já chega! 🙏</textarea>')}`)}
      ${sec('Fora do horário', 'O que fazer quando a loja está fechada', f('Fora do horário, o assistente deve:', '<select class="select p-w-full"><option>Informar horário e encerrar</option><option>Capturar pedido para depois</option></select>'))}
      ${sec('Distribuição', 'Como as conversas são divididas entre atendentes', `${f('Modo', '<select class="select p-w-full"><option>Rodízio entre online</option><option>Quem pegar primeiro</option></select>')}<label class="p-row nowrap p-sm"><input type="checkbox" class="toggle toggle-sm" checked> Ocultar reações de story (emojis)</label>`)}
      <div class="p-row p-end"><button class="btn btn-primary" onclick="App.toast('Configuração salva')">Salvar configurações</button></div>`;
  }

  function render(tab) {
    const t = tab || 'inbox';
    const body = { respostas, estatisticas, integracoes, configuracoes }[t] || inbox;
    const lbl = { inbox: 'Inbox', respostas: 'Respostas rápidas', estatisticas: 'Estatísticas', integracoes: 'Integrações', configuracoes: 'Configurações' }[t];
    return `${UI.head('Omnichannel · ' + lbl, 'Central de atendimento e canais de venda')}${body()}`;
  }
  function mount(tab, host) {
    const on = (id, ev, fn) => { const el = host.querySelector('#' + id); if (el) el[ev] = fn; };
    host.querySelectorAll('[data-conv]').forEach(a => a.onclick = () => { v.sel = a.dataset.conv; const c = CONVS.find(x => x.id === v.sel); c.nao = 0; App.go(); });
    host.querySelectorAll('[data-chip="ost"]').forEach(b => b.onclick = () => { v.status = b.dataset.v; App.go(); });
    host.querySelectorAll('[data-ocanal]').forEach(b => b.onclick = () => { v.canal = b.dataset.ocanal; App.go(); });
    host.querySelectorAll('[data-nota]').forEach(b => b.onclick = () => { v.nota = b.dataset.nota === '1'; App.go(); });
    on('oBusca', 'oninput', e => { v.busca = e.target.value; App.go(); const n = document.getElementById('oBusca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); });
    const msgs = host.querySelector('#oMsgs'); if (msgs) msgs.scrollTop = msgs.scrollHeight;
    const c = CONVS.find(x => x.id === v.sel);
    const txt = host.querySelector('#oTxt'), sug = host.querySelector('#oSug');
    if (txt) {
      txt.oninput = () => {
        const m = txt.value.match(/^\/(\w*)$/);
        const rs = m ? RESP.filter(r => r.at.slice(1).startsWith(m[1])) : [];
        sug.style.display = rs.length ? 'block' : 'none';
        sug.innerHTML = rs.map(r => `<li><a data-ins="${RESP.indexOf(r)}"><kbd class="kbd kbd-xs">${r.at}</kbd> ${r.t}</a></li>`).join('');
        sug.querySelectorAll('[data-ins]').forEach(a => a.onclick = () => { txt.value = RESP[a.dataset.ins].c.replace('{nome}', c.nome.split(' ')[0]).replace('{status}', 'em preparo').replace('{min}', '15'); sug.style.display = 'none'; txt.focus(); });
      };
      txt.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); host.querySelector('#oEnviar').click(); } };
    }
    on('oEnviar', 'onclick', () => {
      if (!txt.value.trim()) return;
      c.msgs.push([v.nota ? 'n' : 'a', txt.value.trim(), new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), 'Yuri']);
      if (!v.nota && c.st === 'aguardando') { c.st = 'atendendo'; c.at = 'Yuri'; }
      App.go();
    });
    on('oIA', 'onclick', () => { txt.value = `Oi ${c.nome.split(' ')[0]}! Seu pedido #${c.ped?.n || ''} já está em preparo e sai em poucos minutos 🍕`; App.toast('Resposta gerada — revise antes de enviar', 'info'); });
    on('oConcluir', 'onclick', () => { c.st = 'concluida'; App.toast('Conversa concluída!'); App.go(); });
    on('oTransf', 'onclick', () => {
      const box = App.modal(`<h3 class="p-lg p-xb">Transferir conversa</h3><ul class="menu p-w-full">${ATEND.map(([n, s, q]) => `<li class="${s !== 'online' ? 'menu-disabled' : ''}"><a data-para="${n}"><span class="status ${s === 'online' ? 'status-success' : 'status-warning'}"></span>${n}<span class="p-xs p-muted">${q} conversas</span></a></li>`).join('')}</ul>`);
      box.querySelectorAll('[data-para]').forEach(a => a.onclick = () => { c.at = a.dataset.para.split(' ')[0]; c.st = 'atendendo'; App.closeModal(); App.toast('Transferida para ' + a.dataset.para); App.go(); });
    });
    on('rNova', 'onclick', () => modalResp(null));
    host.querySelectorAll('[data-redit]').forEach(b => b.onclick = () => modalResp(RESP[b.dataset.redit]));
    host.querySelectorAll('[data-rdel]').forEach(b => b.onclick = () => { RESP.splice(+b.dataset.rdel, 1); App.toast('Resposta excluída'); App.go(); });
    host.querySelectorAll('[data-integ]').forEach(b => b.onclick = () => modalIntegracao(b.dataset.integ));
  }
  App.page('omnichannel', { render, mount });
})();
