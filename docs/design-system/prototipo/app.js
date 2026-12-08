/* ============================================================
   Protótipo VTP × daisyUI — shell, navegação e validação
   Rotas: #modulo  ou  #modulo/aba   (ex.: #estoque/contagens)
   Cada página se registra com App.page(id, { tabs, render, mount }).
   ============================================================ */

const ic = (name, size = 16) => (typeof lc === 'function' ? lc(name, size) : '');
const brl = v => 'R$ ' + Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const brl0 = v => 'R$ ' + Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const nf = (v, d = 0) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: d, maximumFractionDigits: d });

/* ── Navegação — mesma ordem e agrupamento do app real ── */
const NAV = [
  { id: 'dashboard',   label: 'Dashboards',   icon: 'layout-dashboard' },
  { id: 'omnichannel', label: 'Omnichannel',  icon: 'message-circle', badge: 3, children: [
    { id: 'inbox', label: 'Inbox', icon: 'inbox' },
    { id: 'respostas', label: 'Respostas', icon: 'zap' },
    { id: 'estatisticas', label: 'Estatísticas', icon: 'bar-chart-2' },
    { id: 'integracoes', label: 'Integrações', icon: 'link' },
    { id: 'configuracoes', label: 'Configurações', icon: 'settings' },
  ] },
  { id: 'vendas',      label: 'Vendas',       icon: 'dollar-sign' },
  { id: 'cmv',         label: 'CMV',          icon: 'pie-chart' },
  { id: 'estoque',     label: 'Estoque',      icon: 'package', badge: 5, badgeTone: 'warning' },
  { id: 'compras',     label: 'Compras',      icon: 'shopping-cart' },
  { id: 'etiquetagem', label: 'Etiquetagem',  icon: 'tag' },
  { id: 'kds',         label: 'KDS',          icon: 'monitor' },
  { id: 'checklist',   label: 'Checklist',    icon: 'check-square' },
  { id: 'rh',          label: 'RH',           icon: 'users' },
  { id: 'marketing',   label: 'Marketing',    icon: 'send', children: [
    { section: 'Relacionamento · Contatos' },
    { id: 'rel-clientes', label: 'Clientes', icon: 'users' },
    { id: 'rel-base', label: 'Base de clientes', icon: 'pie-chart' },
  ] },
  { id: 'operacao',    label: 'Operação',     icon: 'activity', children: [
    { id: 'preproducao', label: 'Pré-produção', icon: 'chef-hat', route: 'preproducao' },
    { id: 'previsao', label: 'Previsão', icon: 'trending-up', route: 'previsao' },
    { id: 'manutencao', label: 'Manutenção', icon: 'wrench', route: 'manutencao' },
    { id: 'inventario', label: 'Inventário', icon: 'layers', route: 'inventario' },
  ] },
  { id: 'gestao',      label: 'Gestão',       icon: 'clipboard-check' },
  { id: 'relatorios',  label: 'Relatórios',   icon: 'bar-chart-2' },
  { id: 'configuracoes', label: 'Configurações', icon: 'settings', children: [
    { id: 'empresa', label: 'Empresa', icon: 'building-2' },
    { id: 'usuarios', label: 'Usuários', icon: 'shield' },
    { id: 'insumos', label: 'Insumos', icon: 'package' },
    { id: 'fornecedores', label: 'Fornecedores', icon: 'truck' },
    { id: 'preparo', label: 'Processados', icon: 'chef-hat' },
    { id: 'produtos', label: 'Produtos', icon: 'pizza' },
    { id: 'servicos', label: 'Serviços', icon: 'wrench' },
    { id: 'modulos', label: 'Personalização', icon: 'sliders' },
    { id: 'integracoes', label: 'Integrações', icon: 'zap' },
    { id: 'etiquetagem', label: 'Etiquetagem', icon: 'tag' },
  ] },
];

/* ── Inventário de páginas: abas e funcionalidades que o app real tem.
   Páginas sem render() mostram esta lista como "a construir". ── */
const INVENTARIO = {
  dashboard: { title: 'Dashboard', sub: 'Visão geral da operação em tempo real' },
  omnichannel: { title: 'Omnichannel', sub: 'Central de atendimento e canais de venda', features: {
    inbox: ['Lista de conversas com avatar, canal (WhatsApp/Instagram/iFood) e não lidas', 'Filtro por status e por canal', 'Selo de aguardando com atraso (pulsa quando passa do tempo)', 'Chat com bolhas, separador de data, anexos e emojis', 'Painel do cliente: pedidos do Cardápio Web e status', 'Presença de atendentes online', 'Transferir / concluir conversa'],
    respostas: ['Respostas rápidas por categoria', 'Atalhos com /', 'Criar, editar e excluir resposta'],
    estatisticas: ['Volume de conversas por canal e por hora', 'Tempo médio de primeira resposta', 'Ranking de atendentes'],
    integracoes: ['Conectar WhatsApp, Instagram e iFood', 'Status do token e renovação automática'],
    configuracoes: ['Horário de atendimento', 'Mensagens automáticas (boas-vindas, ausência)', 'Distribuição entre atendentes'],
  } },
  vendas: { title: 'Vendas', sub: 'Vendas por canal · Curva ABC — interpretado dos pedidos', tabs: [
    { id: 'geral', label: 'Geral', icon: 'bar-chart-2' }, { id: 'canal', label: 'Por canal', icon: 'link' }, { id: 'repasses', label: 'Repasses', icon: 'calendar' }, { id: 'paridade', label: 'Paridade com o site', icon: 'trending-up' }, { id: 'produtos', label: 'Curva ABC', icon: 'pie-chart' } ],
    features: { _: ['Filtro de período: Hoje, Ontem, Ciclo atual, 7/30 dias, personalizado', 'KPIs de faturamento, pedidos, ticket médio, descontos e taxas', 'Comparativo com período anterior', 'Extratos importados (iFood e outros) e conciliação de repasses', 'Paridade de preços entre canais e o site', 'Curva ABC de produtos com classificação A/B/C'] } },
  cmv: { title: 'CMV', sub: 'CMV do ciclo · CMV projetado · Consumo de insumos · Precificação', tabs: [
    { id: 'ciclo', label: 'CMV do ciclo', icon: 'bar-chart-2' }, { id: 'projetado', label: 'CMV projetado', icon: 'trending-up' }, { id: 'consumo', label: 'Consumo de insumos', icon: 'package' }, { id: 'precos', label: 'Precificação', icon: 'tag' } ],
    features: { _: ['CMV real do ciclo: estoque inicial + compras − estoque final', 'Processados convertidos nos insumos pela ficha técnica', 'CMV projetado pela ficha técnica × vendas', 'Consumo por insumo com variação real × teórico', 'Precificação: custo da ficha, margem e preço sugerido por canal'] } },
  estoque: { title: 'Estoque', sub: 'Contagem e movimentações' },
  compras: { title: 'Compras', sub: 'Lista · Cotação · Aprovação · OC · Recebimento · Fornecedores', tabs: [
    { id: 'compras', label: 'Compras', icon: 'shopping-bag' }, { id: 'listas', label: 'Lista de compra', icon: 'clipboard-list' }, { id: 'cotacao', label: 'Cotação', icon: 'tag' }, { id: 'recebimento', label: 'Recebimento', icon: 'truck' } ],
    features: { _: ['Status: Rascunho, Aguardando, Aprovada, Devolvida, Pedido solicitado, Recebido parcial, Recebido, Cancelado', 'Lista sugerida: Precisa comprar, Zerados, Abaixo do mínimo, Na lista', 'Cotação entre fornecedores com melhor preço destacado', 'Aprovação do gestor', 'Recebimento manual, por NF-e (XML) ou nota lida por IA', 'Envio do pedido ao fornecedor por WhatsApp'] } },
  etiquetagem: { title: 'Etiquetagem', sub: 'Impressão · Validades · Produção · Cadastros', tabs: [
    { id: 'imprimir', label: 'Imprimir', icon: 'printer' }, { id: 'validades', label: 'Validades', icon: 'clock' }, { id: 'producao', label: 'Produção', icon: 'list' } ],
    features: { _: ['Escolher produto, método (Resfriado, Congelado, Temp. ambiente) e quantidade', 'Pré-visualização da etiqueta e envio à impressora Zebra', 'Validades: Vencida, Crítico, Hoje, Amanhã; marcar Consumida / Descartada / Não encontrada', 'Produção de insumos com responsável e lote'] } },
  kds: { title: 'KDS', sub: 'Pizzaiolo · Finalização · Pedido · Desempenho', tabs: [
    { id: 'pizzaiolo', label: 'Pizzaiolo', icon: 'chef-hat' }, { id: 'finalizacao', label: 'Finalização', icon: 'check-check' }, { id: 'pedido', label: 'Pedido', icon: 'clipboard-list' }, { id: 'desempenho', label: 'Desempenho', icon: 'activity' } ],
    features: { _: ['Tela cheia sem sidebar (modo tablet)', 'Card por pizza: grande = 2 meias, pequena = 1 meia, com foto dos sabores', 'Cores por etapa: aguardando, em preparo, finalização, pronto, entrega/retirada, concluído, cancelado', 'Cronômetro a partir do início do pizzaiolo; alerta vermelho ao passar do tempo', 'Toque no sabor abre a ficha técnica (por meia porção)', 'Refazer (erro de montagem) e cancelamento com aproveitamento ou desperdício', 'Pedido interno (só gestor) com motivo de desperdício', 'Selo “Novo ★” no 1º pedido do cliente; ícones de entrega/retirada', 'Desempenho por pessoa e por sabor: hoje, ontem, 7d, 30d', 'Capacidade dos 2 fornos (60 pizzas/h cada)'] } },
  checklist: { title: 'Checklist', sub: 'Tarefas diárias · Controle de equipe', tabs: [
    { id: 'meu', label: 'Meu checklist', icon: 'check-square' }, { id: 'equipe', label: 'Equipe', icon: 'users' }, { id: 'dashboard', label: 'Dashboard', icon: 'bar-chart-2' }, { id: 'templates', label: 'Templates', icon: 'layers' } ],
    features: { _: ['Turnos: Abertura, Produção, Operação, Fechamento, Diário', 'Modo guiado (uma tarefa por vez, Feito / Pular)', 'Foto obrigatória em tarefas', 'Status: Concluído, Não concluído, Em andamento, Não iniciado', 'Tarefas atrasadas em destaque', 'Templates por setor (Cozinha, Atendimento, Delivery…) e cargo'] } },
  rh: { title: 'RH', sub: 'Escala · Presença · Horas Extras · Materiais · Indicadores', tabs: [
    { id: 'escala', label: 'Escala', icon: 'calendar' }, { id: 'geral', label: 'Diaristas', icon: 'users' }, { id: 'indicadores', label: 'Indicadores', icon: 'bar-chart-2' } ],
    features: { _: ['Escala semanal por pessoa e dia (seg–dom), limpar semana', 'Diaristas: presença, pagamento', 'Férias / Licença, Horas Extras, Materiais (EPI e uniformes)', 'Avaliações: pontualidade, qualidade, agilidade, organização, comunicação, comportamento', 'Indicadores por período (7 dias, 30 dias, 3 meses)'] } },
  marketing: { title: 'Marketing', sub: 'Relacionamento · Contatos', features: {
    'rel-clientes': ['Lista de clientes com busca e filtros', 'Histórico de pedidos e ticket por cliente', 'Segmentação RFV'],
    'rel-base': ['Composição da base: novos, recorrentes, inativos', 'Evolução da base por mês'],
  } },
  preproducao: { title: 'Pré-produção', sub: 'Ordens de produção interna', group: 'operacao', features: { _: ['Ordens Pendentes e Produzidos', 'Processados gerados a partir da ficha', 'Baixa dos insumos e entrada do processado no estoque', 'Badge de pendentes no menu'] } },
  previsao: { title: 'Previsão de Demanda', sub: 'Planejamento do dia · Massas · Fermento · Motoboys', group: 'operacao', features: { _: ['Previsão de pedidos por hora do dia', 'Quantidade de massas a abrir', 'Cálculo de fermento por temperatura', 'Motoboys necessários por faixa', 'Influência do clima (chuva, calor)'] } },
  manutencao: { title: 'Manutenção', sub: 'Equipamentos · Preventiva · Documentos · Histórico', group: 'operacao', tabs: [
    { id: 'visao', label: 'Visão geral', icon: 'layout-dashboard' }, { id: 'preventivas', label: 'Preventivas', icon: 'calendar' }, { id: 'licencas', label: 'Licenças e Alvarás', icon: 'file-badge' }, { id: 'corretivas', label: 'Corretivas', icon: 'wrench' }, { id: 'historico', label: 'Histórico', icon: 'history' } ],
    features: { _: ['Equipamentos com plano de preventiva', 'Chamados corretivos: Abertas / Resolvidas', 'Licenças e alvarás com vencimento', 'Histórico com custos'] } },
  inventario: { title: 'Inventário', sub: 'Ativos · Utensílios · Contagem mensal', group: 'operacao', tabs: [
    { id: 'ativos', label: 'Ativos', icon: 'box' }, { id: 'contagem', label: 'Contagem', icon: 'clipboard-list' }, { id: 'historico', label: 'Histórico', icon: 'history' } ],
    features: { _: ['Cadastro de ativos e utensílios por local', 'Contagem mensal com divergências', 'Histórico de contagens'] } },
  gestao: { title: 'Gestão', sub: 'Plano de Ação · Raio X · Processos', tabs: [
    { id: 'plano', label: 'Plano de Ação', icon: 'clipboard-check' }, { id: 'balanco', label: 'Raio X', icon: 'activity' }, { id: 'processos', label: 'Processos', icon: 'layers' } ] },
  relatorios: { title: 'Relatórios', sub: 'Histórico, análises e inteligência', tabs: [
    { id: 'visao', label: 'Visão geral' }, { id: 'compras', label: 'Compras' }, { id: 'estoque', label: 'Estoque' }, { id: 'desperdicio', label: 'Desperdício' }, { id: 'producao', label: 'Produção' }, { id: 'manutencao', label: 'Manutenção' }, { id: 'operacional', label: 'Operacional' }, { id: 'precos', label: 'Variação de preços' }, { id: 'auditoria', label: 'Auditoria' } ],
    features: { _: ['Período: Hoje, 7, 30, 90 dias, Este mês, Mês anterior, personalizado', 'Impressão com cabeçalho da empresa', 'Auditoria: log de ações por usuário'] } },
  configuracoes: { title: 'Configurações', sub: 'Cadastros e preferências do sistema', features: {
    empresa: ['Dados da empresa, logo e endereço', 'WhatsApp da empresa'],
    usuarios: ['Usuários, cargos (Gerente, Supervisor, Comprador, Funcionário…) e permissões por módulo'],
    insumos: ['Cadastro de insumos com unidade, categoria, local, mínimo e custo'],
    fornecedores: ['Fornecedores com contato e itens fornecidos'],
    preparo: ['Processados (pré-preparo) com ficha técnica'],
    produtos: ['Produtos e fichas técnicas por meia porção, etapa montagem/finalização'],
    servicos: ['Serviços de manutenção e prestadores'],
    modulos: ['Personalização: módulos ativos, locais de estoque, setores e turnos'],
    integracoes: ['Cardápio Web, iFood, WhatsApp, Instagram'],
    etiquetagem: ['Produtos, grupos e métodos de conservação', 'Impressoras'],
  } },
  validacao: { title: 'Validação do protótipo', sub: 'Status de cada tela avaliada' },
};

/* ── Notificações fictícias (sino) ── */
const NOTIFS = [
  { icon: 'alert-triangle', tone: 'warning', t: 'Mussarela abaixo do mínimo', s: '4,2 kg · mínimo 10 kg', at: 'há 5 min', href: '#estoque' },
  { icon: 'clock', tone: 'error', t: '2 pedidos atrasados no KDS', s: '#1839 e #1844 passaram de 20 min', at: 'há 8 min', href: '#kds' },
  { icon: 'clipboard-list', tone: 'info', t: 'Contagem enviada para revisão', s: 'Contagem de CMV · Câmara fria', at: 'há 1 h', href: '#estoque/contagens' },
  { icon: 'check-circle', tone: 'success', t: 'Checklist de abertura concluído', s: 'Por Ana · 16:52', at: 'há 2 h', href: '#checklist' },
];

const App = {
  pages: {},
  route: { mod: 'dashboard', tab: null },

  page(id, def) { this.pages[id] = def; },

  start() {
    document.querySelectorAll('[data-ic]').forEach(App.fillIcon);
    document.getElementById('menuBtn').innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>';
    this.renderNotifs();
    this.setupTheme();
    document.getElementById('valFab').onclick = () => Val.open();
    window.addEventListener('hashchange', () => this.go());
    this.go();
  },

  fillIcon(el) {
    const [name, size] = el.dataset.ic.split(':');
    el.classList.add('p-ic');
    el.innerHTML = ic(name, +(size || 16));
  },

  parse() {
    const [mod, tab] = location.hash.replace('#', '').split('/');
    return { mod: mod || 'dashboard', tab: tab || null };
  },

  go() {
    const r = this.parse();
    if (!INVENTARIO[r.mod]) r.mod = 'dashboard';
    const def = this.pages[r.mod] || {};
    const inv = INVENTARIO[r.mod];
    const tabs = def.tabs || inv.tabs;
    if (!r.tab && tabs) r.tab = tabs[0].id;
    if (!r.tab && inv.features && !inv.features._) r.tab = Object.keys(inv.features)[0];
    this.route = r;
    this.renderMenu();
    this.renderCrumbs();
    const host = document.getElementById('page');
    host.innerHTML = def.render ? def.render(r.tab) : this.todo(r.mod, r.tab);
    host.querySelectorAll('[data-ic]').forEach(App.fillIcon);
    if (def.mount) def.mount(r.tab, host);
    document.getElementById('navToggle').checked = false;
    window.scrollTo(0, 0);
    Val.refreshSide();
  },

  key() { return this.route.mod + (this.route.tab ? '/' + this.route.tab : ''); },

  label(mod, tab) {
    const inv = INVENTARIO[mod];
    const nav = NAV.find(n => n.id === mod) || NAV.find(n => (n.children || []).some(c => c.route === mod));
    const child = nav && (nav.children || []).find(c => c.id === tab);
    const t = (this.pages[mod]?.tabs || inv.tabs || []).find(x => x.id === tab);
    return { mod: inv.title, tab: child?.label || t?.label || null, group: inv.group ? INVENTARIO[inv.group]?.title || 'Operação' : null };
  },

  renderCrumbs() {
    const l = this.label(this.route.mod, this.route.tab);
    document.getElementById('crumbs').innerHTML = `<ul>${l.group ? `<li>${l.group}</li>` : ''}<li><a href="#${this.route.mod}">${l.mod}</a></li>${l.tab ? `<li>${l.tab}</li>` : ''}</ul>`;
  },

  renderMenu() {
    const { mod, tab } = this.route;
    const groupOf = INVENTARIO[mod]?.group;
    const badge = n => n.badge ? `<span class="badge badge-sm badge-${n.badgeTone || 'primary'}">${n.badge}</span>` : '';
    document.getElementById('sideMenu').innerHTML = NAV.map(n => {
      if (!n.children) {
        return `<li><a href="#${n.id}" class="${mod === n.id ? 'menu-active' : ''}">${ic(n.icon, 18)}<span class="p-grow">${n.label}</span>${badge(n)}</a></li>`;
      }
      const open = mod === n.id || groupOf === n.id;
      const items = n.children.map(c => {
        if (c.section) return `<li class="menu-title p-xs">${c.section}</li>`;
        const href = c.route ? `#${c.route}` : `#${n.id}/${c.id}`;
        const active = c.route ? mod === c.route : (mod === n.id && tab === c.id);
        return `<li><a href="${href}" class="${active ? 'menu-active' : ''}">${ic(c.icon, 16)} ${c.label}</a></li>`;
      }).join('');
      return `<li><details ${open ? 'open' : ''}><summary>${ic(n.icon, 18)}<span class="p-grow">${n.label}</span>${badge(n)}</summary><ul>${items}</ul></details></li>`;
    }).join('');
  },

  renderNotifs() {
    const tone = t => `color:var(--color-${t})`;
    document.getElementById('notifBox').innerHTML = `
      <div class="p-row p-between" style="padding:12px 16px;border-bottom:1px solid var(--color-base-300)"><b class="p-sm">Alertas</b><a class="link link-primary p-xs">Marcar como lidas</a></div>
      <ul class="menu" style="width:100%">${NOTIFS.map(n => `
        <li><a href="${n.href}" style="align-items:flex-start">
          <span style="${tone(n.tone)};margin-top:2px">${ic(n.icon, 18)}</span>
          <span class="p-grow"><b class="p-sm" style="display:block">${n.t}</b><span class="p-xs p-muted">${n.s} · ${n.at}</span></span>
        </a></li>`).join('')}</ul>`;
  },

  setupTheme() {
    const btn = document.getElementById('themeBtn');
    const apply = t => { document.documentElement.dataset.theme = t; btn.innerHTML = ic(t === 'vtp' ? 'moon' : 'sun', 18); };
    let t = 'vtp';
    try { t = localStorage.getItem('vtp-proto-theme') || 'vtp'; } catch (e) {}
    apply(t);
    btn.onclick = () => {
      t = document.documentElement.dataset.theme === 'vtp' ? 'vtp-dark' : 'vtp';
      apply(t);
      try { localStorage.setItem('vtp-proto-theme', t); } catch (e) {}
    };
  },

  /* ── Página ainda não construída ── */
  todo(mod, tab) {
    const inv = INVENTARIO[mod];
    const tabs = inv.tabs;
    const feats = (inv.features && (inv.features[tab] || inv.features._)) || [];
    return `
      ${UI.head(inv.title, inv.sub)}
      ${tabs ? UI.tabs(mod, tabs, tab) : ''}
      <div role="alert" class="alert alert-info alert-soft">
        ${ic('hammer', 20)}
        <div><b>Tela ainda não montada no protótipo</b><div class="p-sm">Abaixo está o que o app real tem nesta tela. Ela entra num dos próximos lotes. Se faltar algo na lista, anote em “Avaliar esta tela”.</div></div>
      </div>
      <div class="card p-card"><div class="card-body">
        <h3 class="p-card-title">${ic('list', 18)} Funcionalidades a reproduzir</h3>
        <ul class="p-todo-list">${feats.map(f => `<li>${f}</li>`).join('')}</ul>
      </div></div>`;
  },

  modal(html, { wide = false } = {}) {
    const box = document.getElementById('modalBox');
    box.style.maxWidth = wide ? '880px' : '';
    box.innerHTML = html;
    box.querySelectorAll('[data-ic]').forEach(App.fillIcon);
    document.getElementById('modal').showModal();
    return box;
  },
  closeModal() { document.getElementById('modal').close(); },

  toast(msg, tone = 'success') {
    const el = document.createElement('div');
    el.className = `alert alert-${tone}`;
    el.innerHTML = ic(tone === 'error' ? 'x-circle' : tone === 'warning' ? 'alert-triangle' : 'check-circle', 18) + `<span>${msg}</span>`;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3000);
  },
};

/* ── Blocos de UI reutilizáveis entre páginas ── */
const UI = {
  head(title, sub, actions = '') {
    return `<div class="p-page-head"><div><h1>${title}</h1>${sub ? `<p>${sub}</p>` : ''}</div><div class="p-row">${actions}</div></div>`;
  },
  tabs(mod, tabs, active) {
    return `<div role="tablist" class="tabs tabs-box p-scroll-x" style="flex-wrap:nowrap;width:fit-content;max-width:100%">${tabs.map(t =>
      `<a role="tab" href="#${mod}/${t.id}" class="tab ${t.id === active ? 'tab-active' : ''}" style="white-space:nowrap;gap:6px">${t.icon ? ic(t.icon, 15) : ''}${t.label}${t.count != null ? ` <span class="badge badge-xs ${t.id === active ? 'badge-primary' : 'badge-ghost'}">${t.count}</span>` : ''}</a>`).join('')}</div>`;
  },
  stat(title, value, desc = '', icon = '', tone = 'primary') {
    return `<div class="stat"><div class="stat-figure" style="color:var(--color-${tone})">${icon ? ic(icon, 26) : ''}</div><div class="stat-title">${title}</div><div class="stat-value p-num" style="font-size:28px">${value}</div><div class="stat-desc">${desc}</div></div>`;
  },
  empty(icon, title, text, action = '') {
    return `<div class="p-col p-center" style="justify-items:center;padding:40px 16px"><span class="p-muted">${ic(icon, 36)}</span><b>${title}</b><span class="p-sm p-muted" style="max-width:340px">${text}</span>${action}</div>`;
  },
  /* Chips de filtro: um ativo por grupo; data-chip="grupo" + data-v="valor" */
  chips(group, options, active) {
    return `<div class="p-row">${options.map(o => {
      const on = o.id === active;
      return `<button class="btn btn-sm ${on ? `btn-${o.tone || 'primary'}` : 'btn-ghost'}" data-chip="${group}" data-v="${o.id}" style="border-radius:999px">${o.label}${o.count != null ? ` <span class="badge badge-xs ${on ? '' : 'badge-ghost'}">${o.count}</span>` : ''}</button>`;
    }).join('')}</div>`;
  },
};

/* ── Validação: cada tela recebe Aprovado / Ajustar / Problema + nota.
   Fica só no navegador de quem avalia (localStorage). ── */
const Val = {
  KEY: 'vtp-proto-validacao',
  load() { try { return JSON.parse(localStorage.getItem(this.KEY)) || {}; } catch (e) { return {}; } },
  save(d) { try { localStorage.setItem(this.KEY, JSON.stringify(d)); } catch (e) {} },

  allScreens() {
    const out = [];
    for (const [mod, inv] of Object.entries(INVENTARIO)) {
      if (mod === 'validacao') continue;
      const tabs = App.pages[mod]?.tabs || inv.tabs;
      if (tabs) tabs.forEach(t => out.push({ key: `${mod}/${t.id}`, mod, label: `${inv.title} › ${t.label}` }));
      else if (inv.features && !inv.features._) Object.keys(inv.features).forEach(k => out.push({ key: `${mod}/${k}`, mod, label: `${inv.title} › ${App.label(mod, k).tab || k}` }));
      else out.push({ key: mod, mod, label: inv.title });
    }
    return out;
  },

  open() {
    const key = App.key();
    if (App.route.mod === 'validacao') return;
    const cur = this.load()[key] || {};
    const l = App.label(App.route.mod, App.route.tab);
    const opt = (v, lbl, tone) => `<label class="p-row nowrap"><input type="radio" name="vst" value="${v}" class="radio radio-${tone}" ${cur.status === v ? 'checked' : ''}> ${lbl}</label>`;
    App.modal(`
      <h3 class="p-lg p-xb">Avaliar tela</h3>
      <p class="p-sm p-muted">${l.mod}${l.tab ? ' › ' + l.tab : ''}</p>
      <div class="p-col" style="margin-top:16px">
        ${opt('ok', 'Aprovado — pode seguir assim', 'success')}
        ${opt('ajuste', 'Precisa de ajuste', 'warning')}
        ${opt('problema', 'Não funciona bem neste design system', 'error')}
        <fieldset class="fieldset"><legend class="fieldset-legend">O que ajustar ou o que está faltando</legend>
          <textarea id="vNote" class="textarea p-w-full" rows="4" placeholder="Ex.: falta o filtro por fornecedor; o botão de salvar deveria ficar fixo no rodapé…">${cur.note || ''}</textarea>
        </fieldset>
      </div>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" id="vSave">${ic('save')} Salvar avaliação</button></div>`);
    document.getElementById('vSave').onclick = () => {
      const status = document.querySelector('input[name=vst]:checked')?.value;
      if (!status) { App.toast('Escolha um status', 'warning'); return; }
      const d = this.load();
      d[key] = { status, note: document.getElementById('vNote').value.trim(), at: new Date().toISOString() };
      this.save(d);
      App.closeModal();
      App.toast('Avaliação salva');
      this.refreshSide();
    };
  },

  refreshSide() {
    const all = this.allScreens(), d = this.load();
    const done = all.filter(s => d[s.key]).length;
    document.getElementById('valProgress').textContent = `${done}/${all.length}`;
    document.getElementById('valBar').value = all.length ? Math.round(done / all.length * 100) : 0;
    document.getElementById('valFab').classList.toggle('p-hide', App.route.mod === 'validacao');
  },
};

/* ── Página de validação ── */
App.page('validacao', {
  render() {
    const all = Val.allScreens(), d = Val.load();
    const count = s => all.filter(x => (d[x.key]?.status || 'pendente') === s).length;
    const built = s => !!App.pages[s.mod]?.render;
    const label = { ok: 'Aprovado', ajuste: 'Ajustar', problema: 'Problema', pendente: 'Pendente' };
    return `
      ${UI.head('Validação do protótipo', 'Status de cada tela · fica salvo neste navegador', `<button class="btn btn-sm" id="vExport">${ic('copy')} Copiar resumo</button>`)}
      <div class="stats p-card p-scroll-x">
        ${UI.stat('Aprovadas', count('ok'), 'podem ir para o app', 'check-circle', 'success')}
        ${UI.stat('A ajustar', count('ajuste'), 'voltam para revisão', 'edit-2', 'warning')}
        ${UI.stat('Com problema', count('problema'), 'não encaixam no DS', 'alert-octagon', 'error')}
        ${UI.stat('Pendentes', count('pendente'), `${all.filter(built).length} de ${all.length} telas montadas`, 'hourglass', 'neutral')}
      </div>
      <div class="card p-card"><div class="card-body p-scroll-x">
        <table class="table">
          <thead><tr><th>Tela</th><th>Montada</th><th>Status</th><th>Nota</th><th></th></tr></thead>
          <tbody>${all.map(s => { const v = d[s.key]; const st = v?.status || 'pendente'; return `
            <tr>
              <td class="p-b">${s.label}</td>
              <td>${built(s) ? '<span class="badge badge-sm badge-soft badge-success">Sim</span>' : '<span class="badge badge-sm badge-ghost">Lista</span>'}</td>
              <td><span class="p-row nowrap"><span class="p-val-dot p-val-${st}"></span>${label[st]}</span></td>
              <td class="p-sm" style="max-width:420px;white-space:pre-wrap">${v?.note || '<span class="p-muted">—</span>'}</td>
              <td><a class="btn btn-ghost btn-xs" href="#${s.key}">Abrir</a></td>
            </tr>`; }).join('')}</tbody>
        </table>
      </div></div>`;
  },
  mount() {
    document.getElementById('vExport').onclick = () => {
      const d = Val.load();
      const txt = Val.allScreens().filter(s => d[s.key]).map(s => `- [${d[s.key].status}] ${s.label}${d[s.key].note ? ': ' + d[s.key].note.replace(/\n/g, ' ') : ''}`).join('\n');
      navigator.clipboard?.writeText(txt || 'Nenhuma tela avaliada ainda.');
      App.toast('Resumo copiado — cole aqui no chat');
    };
  },
});
