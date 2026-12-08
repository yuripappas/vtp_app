/* Configurações — empresa, usuários/permissões, cadastros (insumos, fornecedores, processados, produtos, serviços), personalização, integrações e etiquetagem */
(() => {
  const v = { busca: '', cat: '', prod: 'Calabresa' };
  const f = (l, inp, full) => `<fieldset class="fieldset" ${full ? 'style="grid-column:1/-1"' : ''}><legend class="fieldset-legend">${l}</legend>${inp}</fieldset>`;
  const inp = (val = '', t = 'text') => `<input type="${t}" class="input p-w-full" value="${val}">`;
  const sel = (opts, s) => `<select class="select p-w-full">${opts.map(o => `<option ${o === s ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
  const modalForm = (titulo, campos, ok = 'Salvo!', wide) => App.modal(`<h3 class="p-lg p-xb">${titulo}</h3><div class="p-grid p-g2" style="margin-top:8px">${campos.join('')}</div>
    <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn btn-primary" onclick="App.closeModal();App.toast('${ok}')">Salvar</button></div>`, { wide });
  const toolbar = (ph, btn, extra = '') => `<div class="p-row"><label class="input input-sm" style="width:260px">${ic('search', 14)}<input id="cfBusca" placeholder="${ph}" value="${v.busca}"></label>${extra}<span class="p-grow"></span><button class="btn btn-sm btn-primary" data-novo>${ic('plus', 14)} ${btn}</button></div>`;
  const filt = (rows, i = 0) => rows.filter(r => !v.busca || String(r[i]).toLowerCase().includes(v.busca.toLowerCase()));

  const S = {
    empresa: {
      t: 'Empresa', s: 'Dados da empresa, logo e endereço',
      r: () => `<div class="card p-card"><div class="card-body"><div class="p-row nowrap" style="gap:20px;align-items:flex-start">
        <div class="p-col p-center" style="justify-items:center"><span class="p-brand-logo" style="width:96px;height:96px">${ic('pizza', 44)}</span><button class="btn btn-xs">${ic('upload', 12)} Trocar logo</button></div>
        <div class="p-grid p-g2 p-grow">${f('Nome fantasia', inp('Vai Ter Pizza!'))}${f('Razão social', inp('VTP Alimentos Ltda'))}${f('CNPJ', inp('12.345.678/0001-90'))}${f('WhatsApp da empresa', inp('(11) 4002-8922'))}${f('Endereço', inp('Rua Domingos de Morais, 1200 — Vila Mariana, São Paulo/SP'), 1)}${f('E-mail', inp('contato@vaiterpizza.com.br'))}${f('Horário de operação', inp('17h às 23h'))}</div></div>
        <div class="p-row p-end"><button class="btn btn-primary" onclick="App.toast('Configurações salvas!')">Salvar</button></div></div></div>`,
    },
    usuarios: {
      t: 'Usuários', s: 'Usuários, cargos e permissões por módulo',
      r: () => {
        const U = [['Yuri Pappas', 'yuri@vaiterpizza.com.br', 'Gerente', 'Ativo'], ['Ana Ferreira', 'ana@vaiterpizza.com.br', 'Comprador', 'Ativo'], ['Pedro Lima', 'pedro@vaiterpizza.com.br', 'Supervisor', 'Afastado'], ['Diego Santos', 'diego@vaiterpizza.com.br', 'Funcionário', 'Ativo'], ['Rafaela Nunes', 'rafaela@vaiterpizza.com.br', 'Funcionário', 'Ativo']];
        const MODS = ['Dashboard', 'Estoque', 'Compras', 'KDS', 'Checklist', 'RH', 'Relatórios', 'Configurações'];
        const PERM = { Gerente: [1, 1, 1, 1, 1, 1, 1, 1], Supervisor: [1, 1, 1, 1, 1, 1, 1, 0], Comprador: [1, 1, 1, 0, 1, 0, 1, 0], 'Funcionário': [0, 1, 0, 1, 1, 0, 0, 0] };
        return `${toolbar('Buscar usuário', 'Novo usuário')}
          <div class="card p-card"><table class="table"><thead><tr><th>Usuário</th><th>Cargo</th><th>Status</th><th></th></tr></thead><tbody>${filt(U).map(([n, e, c, s]) => `<tr><td><div class="p-row nowrap"><div class="avatar avatar-placeholder"><div style="width:32px;border-radius:999px;background:var(--color-primary);color:var(--color-primary-content)"><span class="p-xs">${n.split(' ').map(x => x[0]).join('')}</span></div></div><div><b class="p-sm">${n}</b><div class="p-xs p-muted">${e}</div></div></div></td><td><span class="badge badge-sm">${c}</span></td><td><span class="badge badge-sm badge-soft ${s === 'Ativo' ? 'badge-success' : 'badge-warning'}">${s}</span></td><td><button class="btn btn-ghost btn-xs" data-edit>${ic('edit-2', 13)}</button></td></tr>`).join('')}</tbody></table></div>
          <div class="card p-card"><div class="card-body"><div class="p-row p-between"><h3 class="p-card-title">${ic('shield-check', 18)} Permissões por cargo</h3><button class="btn btn-sm btn-ghost">${ic('plus', 14)} Criar perfil</button></div>
            <div class="p-scroll-x"><table class="table table-sm"><thead><tr><th>Cargo</th>${MODS.map(m => `<th class="p-center">${m}</th>`).join('')}</tr></thead>
            <tbody>${Object.entries(PERM).map(([c, ps]) => `<tr><td class="p-b">${c}</td>${ps.map(p => `<td class="p-center"><input type="checkbox" class="checkbox checkbox-sm checkbox-primary" ${p ? 'checked' : ''} ${c === 'Gerente' ? 'disabled' : ''}></td>`).join('')}</tr>`).join('')}</tbody></table></div>
            <div class="p-row p-sm"><label class="p-row nowrap"><input type="checkbox" class="toggle toggle-sm toggle-primary" checked> Supervisor aprova compras</label><label class="p-row nowrap"><input type="checkbox" class="toggle toggle-sm toggle-primary"> Comprador edita e exclui movimentações</label></div></div></div>`;
      },
      novo: () => modalForm('Novo usuário', [f('Nome completo *', inp(), 1), f('E-mail *', inp('', 'email')), f('Cargo', sel(['Gerente', 'Supervisor', 'Comprador', 'Funcionário'], 'Funcionário')), f('Senha *', inp('', 'password')), f('Confirmar senha', inp('', 'password'))], 'Usuário criado'),
    },
    insumos: {
      t: 'Insumos', s: 'Unidade, categoria, local, mínimo e custo',
      r: () => {
        const cats = [...new Set(DADOS.itens.map(i => i.cat))];
        const l = DADOS.itens.filter(i => i.tipo !== 'processado' && (!v.cat || i.cat === v.cat) && (!v.busca || i.nome.toLowerCase().includes(v.busca.toLowerCase())));
        return `${toolbar('Buscar insumo', 'Novo insumo', `<select class="select select-sm" style="width:auto" id="cfCat"><option value="">Todas as categorias</option>${cats.map(c => `<option ${v.cat === c ? 'selected' : ''}>${c}</option>`).join('')}</select><button class="btn btn-sm">${ic('upload', 14)} Importar CSV</button><button class="btn btn-sm">${ic('download', 14)} Importar do Cardápio Web</button>`)}
          <div class="card p-card"><table class="table table-sm"><thead><tr><th>Insumo</th><th>Categoria</th><th>Un.</th><th>Local padrão</th><th class="p-right">Mínimo</th><th class="p-right">Custo</th><th>CMV</th><th>Débito auto.</th><th></th></tr></thead>
          <tbody>${l.map(i => `<tr><td class="p-b">${i.nome}</td><td class="p-sm">${i.cat}</td><td>${i.un}</td><td class="p-sm">${Object.keys(i.locais)[0]}</td><td class="p-right p-num">${i.min}</td><td class="p-right p-num">${brl(i.custo)}</td><td>${i.cmv ? '<span class="badge badge-xs badge-success badge-soft">Entra</span>' : '<span class="badge badge-xs badge-ghost">Fora</span>'}</td><td>${i.auto ? ic('check', 14) : '—'}</td><td><button class="btn btn-ghost btn-xs" data-edit>${ic('edit-2', 13)}</button></td></tr>`).join('')}</tbody></table></div>`;
      },
      novo: () => modalForm('Novo insumo', [f('Nome *', inp(), 1), f('Categoria', sel(['Laticínios', 'Carnes', 'Secos', 'Temperos', 'Embalagem', 'Bebidas'])), f('Unidade', sel(['kg', 'g', 'L', 'un'])), f('Local padrão', sel(DADOS.locais)), f('Estoque mínimo', inp('', 'number')), f('Custo (R$)', inp('', 'number')), f('Fornecedor exclusivo', sel(['Nenhum', 'Laticínios Serra Azul', 'Atacadão'])), `<label class="p-row nowrap p-sm" style="grid-column:1/-1"><input type="checkbox" class="toggle toggle-sm toggle-primary" checked> Entra no CMV</label><label class="p-row nowrap p-sm" style="grid-column:1/-1"><input type="checkbox" class="toggle toggle-sm toggle-primary" checked> Débito automático pelas vendas (ficha técnica)</label>`], 'Insumo salvo'),
    },
    fornecedores: {
      t: 'Fornecedores', s: 'Contato e itens fornecidos',
      r: () => `${toolbar('Buscar fornecedor', 'Novo fornecedor')}<div class="p-grid p-g3">${filt([['Atacadão Distribuidora', 'Marcos', '(11) 3311-2200', 12, 300, 'Seg e Qui'], ['Laticínios Serra Azul', 'Paula', '(11) 98877-1100', 5, 200, 'Ter e Sex'], ['Frigorífico Real', 'Sérgio', '(11) 97766-5500', 4, 250, 'Qua'], ['Hortifruti Bom Preço', '', '(11) 3344-8899', 7, 0, 'Diário']]).map(([n, vend, tel, its, min, ent]) => `<div class="card p-card"><div class="card-body"><b>${n}</b><span class="p-sm p-muted">${vend ? vend + ' · ' : ''}${tel}</span>
        <div class="p-row"><span class="badge badge-ghost badge-sm">${its} itens</span>${min ? `<span class="badge badge-ghost badge-sm">mín. ${brl0(min)}</span>` : ''}<span class="badge badge-ghost badge-sm">${ic('truck', 11)} ${ent}</span></div>
        <div class="p-row"><button class="btn btn-xs" data-edit>${ic('edit-2', 12)} Editar</button><button class="btn btn-xs btn-ghost">${ic('message-circle', 12)} WhatsApp</button></div></div></div>`).join('')}</div>`,
      novo: () => modalForm('Novo fornecedor', [f('Nome *', inp(), 1), f('CNPJ', inp()), f('Vendedor', inp()), f('Telefone / WhatsApp', inp()), f('Pedido mínimo (R$)', inp('', 'number')), f('Dias de entrega', `<div class="join">${['S', 'T', 'Q', 'Q', 'S', 'S'].map(d => `<input class="join-item btn btn-sm" type="checkbox" aria-label="${d}">`).join('')}</div>`, 1)], 'Fornecedor salvo'),
    },
    preparo: {
      t: 'Processados', s: 'Pré-preparo com ficha técnica',
      r: () => `${toolbar('Buscar processado', 'Novo processado')}<div class="card p-card"><table class="table"><thead><tr><th>Processado</th><th>Rendimento</th><th>Ingredientes</th><th class="p-right">Custo produção</th><th>Validade</th><th></th></tr></thead>
        <tbody>${filt([['Molho de tomate', '8 kg', 4, 13.9, 'Resfriado 5d'], ['Massa G boleada', '120 un', 4, 2.35, 'Resfriado 2d'], ['Cebola fatiada', '2,5 kg', 1, 7.1, 'Resfriado 2d'], ['Frango desfiado', '4 kg', 2, 28.4, 'Resfriado 3d'], ['Brigadeiro de chocolate', '3 kg', 3, 31.2, 'Resfriado 5d']]).map(([n, r, i, c, val]) => `<tr><td class="p-b">${n}</td><td>${r}</td><td><span class="badge badge-ghost badge-sm">${i} itens</span></td><td class="p-right p-num">${brl(c)}/un</td><td class="p-sm">${val}</td><td><button class="btn btn-ghost btn-xs" data-edit>${ic('edit-2', 13)}</button></td></tr>`).join('')}</tbody></table></div>`,
      novo: () => modalForm('Novo processado', [f('Nome *', inp(), 1), f('Rendimento', `<label class="input p-w-full"><input type="number"><span>kg</span></label>`), f('Local de entrada', sel(DADOS.locais)), f('Ficha técnica', `<table class="table table-sm"><thead><tr><th>Ingrediente</th><th>Qtd</th></tr></thead><tbody><tr><td>${sel(['Tomate pelado', 'Azeite', 'Sal'])}</td><td><input class="input input-sm" type="number"></td></tr></tbody></table><button class="btn btn-xs btn-ghost" style="justify-self:start">${ic('plus', 12)} Ingrediente</button>`, 1)], 'Processado salvo', true),
    },
    produtos: {
      t: 'Produtos', s: 'Fichas técnicas por meia porção · etapa montagem/finalização',
      r: () => {
        const SAB = { Calabresa: [['Molho de tomate', 60, 'Montagem'], ['Mussarela', 100, 'Montagem'], ['Calabresa fatiada', 70, 'Montagem'], ['Cebola', 20, 'Montagem'], ['Orégano', 1, 'Finalização']], Marguerita: [['Molho de tomate', 60, 'Montagem'], ['Mussarela', 100, 'Montagem'], ['Tomate', 40, 'Montagem'], ['Manjericão', 3, 'Finalização']], Brigadeiro: [['Mussarela', 40, 'Montagem'], ['Brigadeiro de chocolate', 90, 'Finalização'], ['Granulado', 10, 'Finalização']], Portuguesa: [['Molho de tomate', 60, 'Montagem'], ['Mussarela', 90, 'Montagem'], ['Presunto', 50, 'Montagem'], ['Orégano', 1, 'Finalização']] };
        const ficha = SAB[v.prod];
        return `<div class="p-grid p-g-1-2">
          <div class="card p-card"><div class="card-body" style="padding:12px"><div class="p-row p-between"><b>Sabores</b><button class="btn btn-xs btn-primary" data-novo>${ic('plus', 12)} Novo</button></div>
            <ul class="menu p-w-full" style="padding:0">${Object.keys(SAB).map(s => `<li><a class="${v.prod === s ? 'menu-active' : ''}" data-sab="${s}">${s}<span class="badge badge-xs badge-ghost">${SAB[s].length}</span></a></li>`).join('')}</ul>
            <div class="divider p-xs" style="margin:4px 0">Base do produto</div><ul class="menu p-w-full" style="padding:0"><li><a>Pizza Grande · massa + caixa</a></li><li><a>Pizza Pequena · massa + caixa</a></li></ul></div></div>
          <div class="card p-card"><div class="card-body">
            <div class="p-row p-between"><h3 class="p-card-title">${ic('book-open', 18)} Ficha técnica · ${v.prod}</h3><span class="badge badge-info badge-soft">por meia porção</span></div>
            <p class="p-xs p-muted">Grande = 2 meias (sabor inteiro = 2 meias iguais). Pequena = 1 meia × fator 0,55. A etapa define em qual tela do KDS o ingrediente aparece.</p>
            <table class="table table-sm"><thead><tr><th>Ingrediente</th><th style="width:110px">Peso (g)</th><th style="width:150px">Etapa</th><th class="p-right">Custo</th><th></th></tr></thead>
            <tbody>${ficha.map(([i, g, e]) => `<tr><td>${i}</td><td><input type="number" class="input input-sm" value="${g}"></td><td><select class="select select-sm"><option ${e === 'Montagem' ? 'selected' : ''}>Montagem</option><option ${e === 'Finalização' ? 'selected' : ''}>Finalização</option></select></td><td class="p-right p-num">${brl(g * .03)}</td><td><button class="btn btn-ghost btn-xs btn-square">${ic('x', 13)}</button></td></tr>`).join('')}</tbody></table>
            <div class="p-row"><button class="btn btn-sm btn-ghost">${ic('plus', 14)} Ingrediente</button><span class="p-grow"></span><span class="p-sm">Custo por meia <b class="p-num">${brl(ficha.reduce((s, x) => s + x[1] * .03, 0))}</b></span><button class="btn btn-sm btn-primary" onclick="App.toast('Produto atualizado!')">Salvar ficha</button></div>
          </div></div></div>`;
      },
      novo: () => modalForm('Novo sabor', [f('Nome *', inp(), 1), f('Tipo', sel(['Salgada', 'Doce'])), f('Mapear no Cardápio Web', sel(['Calabresa (CW #812)', 'Nova opção…']))], 'Produto cadastrado!'),
    },
    servicos: {
      t: 'Serviços', s: 'Prestadores de manutenção e terceirizados',
      r: () => `${toolbar('Buscar prestador', 'Novo prestador')}<div class="card p-card"><table class="table"><thead><tr><th>Prestador</th><th>Especialidade</th><th>Contato</th><th>Avaliação</th><th></th></tr></thead>
        <tbody>${filt([['Gastromaq Assistência', 'Fornos e Gás', '(11) 3030-1010', 5], ['Refrigeração Polar', 'Climatização', '(11) 98888-2020', 4], ['Clima Frio', 'Climatização', '(11) 97777-3030', 4], ['Dedetiza SP', 'Infraestrutura', '(11) 96666-4040', 3]]).map(([n, e, t, a]) => `<tr><td class="p-b">${n}</td><td><span class="badge badge-ghost badge-sm">${e}</span></td><td class="p-sm">${t}</td><td>${'★'.repeat(a)}<span class="p-muted">${'★'.repeat(5 - a)}</span></td><td><button class="btn btn-ghost btn-xs" data-edit>${ic('edit-2', 13)}</button></td></tr>`).join('')}</tbody></table></div>`,
      novo: () => modalForm('Novo prestador', [f('Nome *', inp(), 1), f('Especialidade', sel(['Fornos e Gás', 'Climatização', 'Elétrica', 'Hidráulica', 'Infraestrutura'])), f('Telefone', inp())], 'Prestador salvo'),
    },
    modulos: {
      t: 'Personalização', s: 'Módulos ativos, locais de estoque, setores, turnos e listas do sistema',
      r: () => {
        const sec = (t, d, items, open) => `<div class="collapse collapse-arrow p-card"><input type="checkbox" ${open ? 'checked' : ''}><div class="collapse-title"><b>${t}</b><div class="p-xs p-muted">${d}</div></div><div class="collapse-content"><div class="p-row">${items.map(i => `<span class="badge badge-lg">${i} <span class="p-clickable p-muted">×</span></span>`).join('')}<button class="btn btn-xs btn-ghost">${ic('plus', 12)} Adicionar</button></div></div></div>`;
        return `<div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('layout-dashboard', 18)} Módulos ativos</h3>
          <div class="p-grid p-g4">${['Dashboard', 'Omnichannel', 'Vendas', 'CMV', 'Estoque', 'Compras', 'Etiquetagem', 'KDS', 'Checklist', 'RH', 'Marketing', 'Operação', 'Relatórios'].map((m, i) => `<label class="p-row nowrap p-sm p-card" style="padding:8px 12px"><input type="checkbox" class="toggle toggle-sm toggle-primary" ${i !== 10 ? 'checked' : ''}>${m}</label>`).join('')}</div></div></div>
          ${sec('Locais de estoque', 'Onde os itens ficam guardados', DADOS.locais, true)}
          ${sec('Categorias de insumo', '', ['Laticínios', 'Carnes', 'Secos', 'Temperos', 'Embalagem', 'Bebidas', 'Limpeza'])}
          ${sec('Tipos de desperdício', 'Usados no KDS, na etiquetagem e nas saídas', ['Montagem incorreta', 'Erro de entrega', 'Vencimento/validade', 'Acidente/queda', 'Alimentação', 'Consumo-Cortesia', 'Marketing'])}
          ${sec('Setores / grupos', '', ['Cozinha Produção', 'Cozinha Finalização', 'Atendimento', 'Delivery e Logística', 'Escritório'])}
          ${sec('Turnos', '', ['Abertura', 'Produção', 'Operação', 'Fechamento', 'Diário'])}
          ${sec('Cargos dos funcionários', '', ['Pizzaiolo', 'Auxiliar de Cozinha', 'Atendente', 'Motoboy', 'Comprador', 'Supervisor'])}
          ${sec('Tipos de ausência', '', ['Férias', 'Licença', 'Atestado', 'Falta'])}
          ${sec('Categorias de manutenção', '', ['Fornos e Gás', 'Climatização e Exaustão', 'Elétrica', 'Hidráulica', 'Doc / Alvará'])}
          <div class="card p-card"><div class="card-body p-row p-between"><div><b>Backup</b><div class="p-xs p-muted">Exportar todos os dados em JSON</div></div><button class="btn btn-sm">${ic('download', 14)} Baixar backup</button></div></div>`;
      },
    },
    integracoes: {
      t: 'Integrações', s: 'Cardápio Web, iFood, WhatsApp, Instagram',
      r: () => `<div class="p-grid p-g2">${[['Cardápio Web', 'store', 'success', 'Conectado · sincroniza pedidos das 17h às 23h', 'Última sincronização há 2 min'], ['iFood', 'shopping-bag', 'error', 'Não conectado', 'Credenciais não configuradas'], ['WhatsApp', 'message-circle', 'success', 'Conectado · (11) 4002-8922', 'Omnichannel'], ['Instagram', 'camera', 'success', 'Conectado · @vaiterpizza', 'Token renova em 41 dias'], ['Zebra ZD220 (Raspberry Pi)', 'printer', 'success', 'Online', 'Agente de impressão v1.4'], ['Mercado Pago', 'credit-card', 'ghost', 'Em breve', '']].map(([n, icn, t, s, d]) => `<div class="card p-card"><div class="card-body"><div class="p-row p-between"><span class="p-row nowrap">${ic(icn, 20)}<b>${n}</b></span><span class="badge badge-soft badge-${t}">${t === 'ghost' ? '' : `<span class="status status-${t}"></span>`} ${s.split(' · ')[0]}</span></div><span class="p-sm p-muted">${s.split(' · ')[1] || ''} ${d ? '· ' + d : ''}</span>${t !== 'ghost' ? `<div class="p-row"><button class="btn btn-xs">${t === 'error' ? 'Conectar' : 'Gerenciar'}</button>${t === 'success' ? '<button class="btn btn-xs btn-ghost">Testar conexão</button>' : ''}</div>` : ''}</div></div>`).join('')}</div>`,
    },
    etiquetagem: {
      t: 'Etiquetagem', s: 'Produtos, grupos, métodos de conservação e impressoras',
      r: () => `<div class="p-grid p-g2">
        <div class="card p-card"><div class="card-body"><div class="p-row p-between"><h3 class="p-card-title">${ic('thermometer', 18)} Métodos de conservação</h3><button class="btn btn-xs btn-primary" data-novo>${ic('plus', 12)} Novo método</button></div>
          <table class="table table-sm"><thead><tr><th>Método</th><th>Sub-status</th><th></th></tr></thead><tbody>${[['Resfriado', '0 a 5 °C'], ['Congelado', '−18 °C'], ['Temp. ambiente', 'até 25 °C'], ['Descongelando', 'em refrigeração']].map(([m, s]) => `<tr><td class="p-b">${m}</td><td class="p-sm p-muted">${s}</td><td><button class="btn btn-ghost btn-xs">${ic('edit-2', 13)}</button></td></tr>`).join('')}</tbody></table></div></div>
        <div class="card p-card"><div class="card-body"><h3 class="p-card-title">${ic('printer', 18)} Impressoras</h3>
          <div class="p-card p-row p-between" style="padding:12px"><div><b class="p-sm">Zebra ZD220 — Cozinha</b><div class="p-xs p-muted">60×60mm · 203 dpi · via Raspberry Pi</div></div><span class="badge badge-success badge-soft"><span class="status status-success"></span> Online</span></div>
          <button class="btn btn-sm" style="justify-self:start">${ic('printer', 14)} Imprimir teste</button></div></div>
        <div class="card p-card" style="grid-column:1/-1"><div class="card-body"><h3 class="p-card-title">${ic('clock', 18)} Validades por Produto</h3>
          <table class="table table-sm"><thead><tr><th>Produto</th><th>Grupo</th><th class="p-center">Resfriado</th><th class="p-center">Congelado</th><th class="p-center">Temp. ambiente</th></tr></thead>
          <tbody>${[['Molho de tomate', 'Molhos e Temperos', 5, 60, ''], ['Calabresa fatiada', 'Carnes e Frios', 3, 30, ''], ['Massa G boleada', 'Massas e Farinhas', 2, 45, ''], ['Brigadeiro de chocolate', 'Doces', 5, '', 1]].map(([p, g, a, b, c]) => `<tr><td class="p-b">${p}</td><td class="p-sm">${g}</td>${[a, b, c].map(x => `<td class="p-center"><label class="input input-xs" style="width:80px"><input type="number" value="${x}"><span class="p-muted">d</span></label></td>`).join('')}</tr>`).join('')}</tbody></table>
          <div class="p-row p-sm"><b>Categorias visíveis na Etiquetagem:</b>${['Molhos e Temperos', 'Carnes e Frios', 'Massas e Farinhas', 'Laticínios', 'Doces', 'Hortifruti'].map(c => `<label class="p-row nowrap"><input type="checkbox" class="checkbox checkbox-xs checkbox-primary" checked>${c}</label>`).join('')}</div></div></div></div>`,
      novo: () => modalForm('Novo método', [f('Nome *', inp(), 1), f('Sub-status', inp())], 'Método salvo'),
    },
  };

  function render(tab) {
    const s = S[tab] || S.empresa;
    return `${UI.head(s.t, s.s)}${s.r()}`;
  }
  function mount(tab, host) {
    const s = S[tab] || S.empresa;
    const b = host.querySelector('#cfBusca'); if (b) b.oninput = () => { v.busca = b.value; App.go(); const n = document.getElementById('cfBusca'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); };
    const c = host.querySelector('#cfCat'); if (c) c.onchange = () => { v.cat = c.value; App.go(); };
    host.querySelectorAll('[data-novo]').forEach(x => x.onclick = () => s.novo && s.novo());
    host.querySelectorAll('[data-edit]').forEach(x => x.onclick = () => s.novo && s.novo());
    host.querySelectorAll('[data-sab]').forEach(x => x.onclick = () => { v.prod = x.dataset.sab; App.go(); });
  }
  window.addEventListener('hashchange', () => { v.busca = ''; v.cat = ''; });
  App.page('configuracoes', { render, mount });
})();
