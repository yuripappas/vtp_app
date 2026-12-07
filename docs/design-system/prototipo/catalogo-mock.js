/* ============================================================
   Cadastros e globais do app real, simulados para o protótipo.
   Os módulos reais (KDS, Estoque) leem daqui o que no app vem de
   data.js, cadastros.js, vendas.js, utils.js e do login:
   insumos (items), locais, sabores (opcoes) com ficha técnica por
   meia porção, bases de pizza, bebidas, usuário, configuração, toast.
   Fictício — nada vem do banco real.
   ============================================================ */
(() => {
  const L = { camara: 'camara', freezer: 'freezer', estCoz: 'estoque_coz', prod: 'cozinha_prod', fin: 'cozinha_fin', atend: 'atendimento' };
  window.inventarioLocs = [
    { id: 'camara', label: 'Câmara fria' }, { id: 'freezer', label: 'Freezer' }, { id: 'estoque_coz', label: 'Estoque Cozinha' },
    { id: 'cozinha_prod', label: 'Cozinha Produção' }, { id: 'cozinha_fin', label: 'Cozinha Finalização' },
    { id: 'atendimento', label: 'Atendimento' }, { id: 'escritorio', label: 'Escritório', estoque: false },
  ];
  window.estLocalGuardaInsumos = l => l && l.estoque !== false;
  window.estLocaisEstoque = () => inventarioLocs.filter(estLocalGuardaInsumos);
  window.estLocalLabel = id => id === '_sem_local' ? 'Sem local' : (inventarioLocs.find(l => l.id === id)?.label || id || '—');

  // [id, nome, un, categoria, custo, mínimo, saldo legado, processado?, entrada, saída, embalagem de compra, qtd na embalagem]
  const I = [
    [1, 'MUSSARELA EM BARRA', 'kg', 'LATICÍNIOS', 36.4, 8, 12, 0, L.camara, L.camara, 'Peça 4kg', 4],
    [2, 'MUSSARELA TRITURADA', 'kg', 'PREPARADOS', 38.9, 6, 5, 1, L.prod, L.prod],
    [3, 'MOLHO DE TOMATE', 'kg', 'PREPARADOS', 14.8, 6, 8, 1, L.prod, L.prod],
    [4, 'TOMATE PELADO', 'kg', 'MOLHOS E CONSERVAS', 12.5, 10, 20, 0, L.estCoz, L.estCoz, 'Lata 2,5kg', 2.5],
    [5, 'CALABRESA FATIADA', 'kg', 'PREPARADOS', 32.5, 3, 4, 1, L.prod, L.prod],
    [6, 'CALABRESA', 'kg', 'CARNES E FRIOS', 29.8, 5, 9, 0, L.camara, L.camara, 'Pacote 2,5kg', 2.5],
    [7, 'PRESUNTO', 'kg', 'CARNES E FRIOS', 29, 3, 4, 0, L.camara, L.prod],
    [8, 'FRANGO DESFIADO', 'kg', 'PREPARADOS', 28.4, 3, 3, 1, L.prod, L.prod],
    [9, 'PEITO DE FRANGO', 'kg', 'CARNES E FRIOS', 21.9, 8, 15, 0, L.freezer, L.freezer, 'Pacote 5kg', 5],
    [10, 'CATUPIRY', 'kg', 'LATICÍNIOS', 52, 3, -0.4, 0, L.camara, L.prod, 'Bisnaga 1,5kg', 1.5],
    [11, 'CEBOLA', 'kg', 'HORTIFRUTI', 6, 4, 6, 0, L.estCoz, L.prod],
    [12, 'ORÉGANO', 'kg', 'TEMPEROS', 90, 0.5, 0.9, 0, L.estCoz, L.fin],
    [13, 'MANJERICÃO', 'kg', 'HORTIFRUTI', 60, 0.2, 0.3, 0, L.camara, L.fin],
    [14, 'AZEITONA', 'kg', 'MOLHOS E CONSERVAS', 24, 1, 2, 0, L.estCoz, L.prod, 'Balde 2kg', 2],
    [15, 'OVO', 'un', 'HORTIFRUTI', 0.8, 30, 60, 0, L.camara, L.prod, 'Bandeja 30', 30],
    [16, 'BACON', 'kg', 'CARNES E FRIOS', 42, 2, 3, 0, L.camara, L.prod],
    [17, 'PROVOLONE', 'kg', 'LATICÍNIOS', 62, 1, 1.6, 0, L.camara, L.prod],
    [18, 'GORGONZOLA', 'kg', 'LATICÍNIOS', 89, 1, 1.2, 0, L.camara, L.prod],
    [19, 'PARMESÃO', 'kg', 'LATICÍNIOS', 79, 1, 1.4, 0, L.camara, L.prod],
    [20, 'BRIGADEIRO DE CHOCOLATE', 'kg', 'PREPARADOS', 31.2, 2, 2.5, 1, L.fin, L.fin],
    [21, 'GOIABADA', 'kg', 'DOCES', 18, 1, 2, 0, L.estCoz, L.fin],
    [22, 'NUTELLA', 'kg', 'DOCES', 95, 1, 2.6, 0, L.estCoz, L.fin, 'Pote 3kg', 3],
    [23, 'GRANULADO', 'kg', 'DOCES', 25, 0.5, 0.8, 0, L.estCoz, L.fin],
    [24, 'MASSA PIZZA GRANDE', 'un', 'PREPARADOS', 2.35, 60, 70, 1, L.prod, L.prod],
    [25, 'MASSA PIZZA PEQUENA', 'un', 'PREPARADOS', 1.2, 25, 30, 1, L.prod, L.prod],
    [26, 'FARINHA 00', 'kg', 'MASSAS E FARINHAS', 6.2, 50, 75, 0, L.estCoz, L.estCoz, 'Saco 25kg', 25],
    [27, 'CAIXA PIZZA GRANDE', 'un', 'EMBALAGENS', 1.85, 200, 260, 0, L.estCoz, L.fin, 'Fardo 50', 50],
    [28, 'CAIXA PIZZA PEQUENA', 'un', 'EMBALAGENS', 1.3, 80, 120, 0, L.estCoz, L.fin, 'Fardo 50', 50],
    [29, 'COCA-COLA 2L', 'un', 'BEBIDAS', 7.9, 24, 40, 0, L.camara, L.atend, 'Fardo 6', 6],
    [30, 'GUARANÁ 2L', 'un', 'BEBIDAS', 6.9, 12, 22, 0, L.camara, L.atend, 'Fardo 6', 6],
    [31, 'ÁGUA 500ML', 'un', 'BEBIDAS', 1.6, 12, 0, 0, L.camara, L.atend, 'Fardo 12', 12],
    [32, 'TOMATE', 'kg', 'HORTIFRUTI', 8, 2, 3, 0, L.camara, L.prod],
    [33, 'DETERGENTE', 'un', 'HIGIENE E LIMPEZA', 3.4, 4, 6, 0, L.estCoz, L.estCoz],
    [34, 'SACO DE LIXO 100L', 'un', 'HIGIENE E LIMPEZA', 0.6, 50, 80, 0, L.estCoz, L.estCoz, 'Pacote 100', 100],
    [35, 'PAPEL TOALHA', 'un', 'DESCARTÁVEIS', 9.9, 4, 3, 0, L.estCoz, L.estCoz, 'Fardo 12', 12],
    [36, 'GUARDANAPO', 'un', 'DESCARTÁVEIS', 0.02, 1000, 2400, 0, L.atend, L.atend, 'Pacote 500', 500],
    [37, 'BOBINA DE IMPRESSORA', 'un', 'MATERIAL DE ESCRITÓRIO', 3.9, 4, 7, 0, L.atend, L.atend],
  ];
  window.items = I.map(([id, name, unit, cat, cost, min, qty, isProd, localEntrada, localSaida, unidCompra, qtdEmb]) =>
    ({ id, name, unit, cat, cost, min, qty, isProd: !!isProd, localEntrada, localSaida, locais: [], unidCompra: unidCompra || null, qtdEmb: qtdEmb || null, active: true }));
  window.saveI = () => {};
  window.priceHistory = items.flatMap(i => [
    { itemId: i.id, precoUnit: +(i.cost * 0.96).toFixed(2), data: '2026-10-12T15:00:00Z', fornecedorNome: 'Atacadão Distribuidora' },
    { itemId: i.id, precoUnit: i.cost, data: '2026-10-27T15:00:00Z', fornecedorNome: i.cat === 'LATICÍNIOS' ? 'Laticínios Serra Azul' : 'Atacadão Distribuidora' },
  ]);

  // Sabores: ficha por MEIA porção, peso na unidade do item (kg), etapa montagem/finalização
  const ft = linhas => ({ ingredientes: linhas.map(([item_id, peso_g, etapa = 'montagem']) => ({ item_id, peso_g, etapa })) });
  const F = 'finalizacao';
  window.opcoes = [
    { id: 5, nome: 'Calabresa', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .1], [5, .07], [11, .02], [12, .001, F]]) },
    { id: 13, nome: 'Portuguesa', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .09], [7, .05], [15, 1], [11, .015], [14, .01], [12, .001, F]]) },
    { id: 3, nome: 'Marguerita', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .1], [32, .04], [13, .003, F]]) },
    { id: 10, nome: 'Frango com catupiry', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .08], [8, .08], [10, .04], [12, .001, F]]) },
    { id: 11, nome: '4 Queijos', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .06], [17, .03], [18, .025], [19, .015], [12, .001, F]]) },
    { id: 14, nome: 'Frango bacon', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .08], [8, .07], [16, .03], [12, .001, F]]) },
    { id: 1, nome: 'Mussarela', categoria: 'salgada', fichaTecnica: ft([[3, .06], [2, .12], [12, .001, F]]) },
    { id: 27, nome: 'Brigadeiro', categoria: 'doce', fichaTecnica: ft([[2, .04], [20, .09, F], [23, .01, F]]) },
    { id: 26, nome: 'Romeu e Julieta', categoria: 'doce', fichaTecnica: ft([[2, .07], [21, .06, F]]) },
    { id: 29, nome: 'Nutella', categoria: 'doce', fichaTecnica: ft([[2, .03], [22, .08, F]]) },
  ].map(o => ({ ...o, active: true }));
  window.fichaEtapaIngrediente = r => r?.etapa || 'montagem';
  // Base da pizza: massa + caixa (o que toda pizza baixa, além dos sabores)
  window.produtosPizza = [
    { id: 1, nome: 'Pizza Grande', tamanho: 'grande', categoria: 'salgada', active: true, fichaTecnica: ft([[24, 1], [27, 1]]) },
    { id: 2, nome: 'Pizza Pequena', tamanho: 'pequena', categoria: 'salgada', active: true, fichaTecnica: ft([[25, 1], [28, 1]]) },
  ];
  // Produtos avulsos vendidos (saem pela ficha na Saída de "Produto")
  window.produtos = [
    { id: 501, name: 'Borda recheada de catupiry', active: true, fichaTecnica: ft([[10, .08], [2, .02]]) },
    { id: 502, name: 'Pão de alho (porção)', active: true, fichaTecnica: ft([[24, 1], [2, .05], [12, .001]]) },
  ];
  // Espelho das baixas que os Relatórios leem (estoque-mov.js mantém atualizado)
  window.desperdicios = [];
  window.saveD = () => {};
  // Bebidas do CW mapeadas como insumo (baixam o próprio item)
  const BEB = [{ nome: 'Coca-Cola 2L', tipo: 'insumo', id: 29 }, { nome: 'Guaraná 2L', tipo: 'insumo', id: 30 }, { nome: 'Água 500ml', tipo: 'insumo', id: 31 }];
  window._cwMapa = { bebidas: Object.fromEntries(BEB.map(b => [b.nome.toLowerCase(), b])) };
  window._cwPoolBebidas = () => BEB;
  window._cwRank = (nome, pool) => { const x = pool.find(b => b.nome.toLowerCase() === String(nome).toLowerCase()); return x ? [{ x, s: 1 }] : []; };
  const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/^\s*1\/2\s*/, '').trim();
  window.vendasOpcaoDeSabor = k => opcoes.find(o => norm(o.nome) === norm(k)) || null;

  // ── Vendas do CW interpretadas (o que vendas.js entrega ao estoque) ──
  // Pedidos todo dia das 17h às 23h, com o mix real (grande salgada, meio a meio, doces, bebidas)
  const SAB = ['calabresa', 'calabresa', 'portuguesa', 'marguerita', 'frango com catupiry', '4 queijos', 'frango bacon', 'mussarela', 'brigadeiro', 'romeu e julieta', 'nutella'];
  const CANAIS = ['Site', 'Site', 'iFood', 'iFood', 'WhatsApp', '99Food'];
  let s = 11;
  const rnd = () => (s = (s * 9301 + 49297) % 233280) / 233280;
  const pick = a => a[Math.floor(rnd() * a.length)];
  const VENDAS = [];
  const inicio = new Date('2026-10-12T00:00:00-03:00').getTime();
  let num = 812;
  for (let d = inicio; d < Date.now(); d += 864e5) {
    const nPed = 18 + Math.floor(rnd() * 14);
    for (let k = 0; k < nPed; k++) {
      const ts = d + (17 * 60 + Math.floor(rnd() * 360)) * 60e3;
      if (ts > Date.now()) continue;
      const pedidoId = 'cw-' + (++num);
      const canal = pick(CANAIS);
      const nPz = rnd() < .7 ? 1 : 2;
      for (let p = 0; p < nPz; p++) {
        const grande = rnd() < .8;
        const a = pick(SAB), b = grande && rnd() < .45 ? pick(SAB) : a;
        const meias = grande ? (a === b ? { [a]: 2 } : { ['1/2 ' + a]: 1, ['1/2 ' + b]: 1 }) : { [a]: 1 };
        VENDAS.push({ pedidoId, ts: new Date(ts).toISOString(), canal, nome: grande ? 'Pizza Grande' : 'Pizza Pequena', qtd: 1,
          pizzas: [{ tamanho: grande ? 'grande' : 'pequena', meias }], bebidas: [] });
      }
      if (rnd() < .45) VENDAS.push({ pedidoId, ts: new Date(ts).toISOString(), canal, nome: pick(['Coca-Cola 2L', 'Coca-Cola 2L', 'Guaraná 2L', 'Água 500ml']), qtd: 1, pizzas: [], bebidas: [] });
    }
  }
  VENDAS.forEach(v => { if (!v.pizzas.length) v.bebidas = [{ nome: v.nome, qtd: v.qtd }]; });
  window.VENDAS_PROTO = VENDAS;
  window._vFetchPeriodo = async (desde, ate) => {
    const a = Date.parse(desde), b = ate ? Date.parse(ate) : Infinity;
    return VENDAS.filter(v => { const t = Date.parse(v.ts); return t >= a && t <= b; }).map(v => JSON.parse(JSON.stringify(v)));
  };
  // Números dos pedidos (Movimentações mostra "Pedido #nnn")
  SBMock.tabelas.cw_pedidos = SBMock.tabelas.cw_pedidos || [];
  window.TIPOS_DESPERDICIO = [
    { id: 'montagem', label: 'Montagem incorreta' }, { id: 'entrega', label: 'Erro de entrega' }, { id: 'validade', label: 'Vencimento/validade' },
    { id: 'acidente', label: 'Acidente/queda' }, { id: 'alimentacao', label: 'Alimentação' }, { id: 'outro', label: 'Consumo-Cortesia' }, { id: 'marketing', label: 'Marketing' },
  ];

  // ── Usuário, configuração, utilidades do app ──
  const perfil = { role: 'gerente' };
  window.getCurrentUser = () => ({ id: 1, name: 'Yuri Pappas', role: perfil.role });
  // Equipe (Configurações › Usuários) e permissões por perfil — a Gestão libera cada aba por permissão
  window.users = [
    { id: 1, name: 'Yuri Pappas', role: 'gerente', active: true }, { id: 2, name: 'Diego Santos', role: 'funcionario', active: true },
    { id: 3, name: 'Rafaela Nunes', role: 'funcionario', active: true }, { id: 4, name: 'Ana Ferreira', role: 'comprador', active: true },
    { id: 5, name: 'Pedro Lima', role: 'supervisor', active: true }, { id: 6, name: 'Thiago Ramos', role: 'funcionario', active: true },
    { id: 7, name: 'Lucas Sorgato', role: 'supervisor', active: true },
  ];
  window.getUserPerms = u => ['gerente', 'supervisor'].includes(u?.role) ? ['Gestão: Plano de Ação', 'Gestão: Raio X', 'Gestão: Processos'] : [];
  window.kdsProtoPerfil = r => { perfil.role = r; };
  const cfg = { kds: { metaPreparo: 20, metaEntrega: 40 }, catsForaCMV: ['MATERIAL DE ESCRITÓRIO', 'HIGIENE E LIMPEZA', 'DESCARTÁVEIS'] };
  window.getConfig = () => cfg;
  window.db = { _set() {}, _get: (_k, padrao) => padrao };
  window.toast = (msg, tipo) => App.toast(String(msg).replace(/<[^>]+>/g, ''), tipo === 'err' ? 'error' : tipo === 'info' ? 'info' : tipo === 'warn' ? 'warning' : 'success');
  window.goModule = m => { location.hash = m; };
  window.doLogout = () => App.toast('No app real: sai da plataforma para outra pessoa entrar', 'info');
  window._setPageTitle = () => {};
  const noApp = o => () => App.toast(`No app real: abre ${o}`, 'info');
  window.openEditItem = noApp('o cadastro do insumo');
  window.openEditPreparo = noApp('o cadastro do processado');
  window.setCfgTab = noApp('Configurações');
  // Confirmação do app (utils.js vtpConfirm) com o modal do design system
  window.vtpConfirm = ({ title, message, confirmLabel = 'Confirmar', onConfirm, danger = true } = {}) => {
    const box = App.modal(`<h3 class="p-lg p-xb">${title || 'Confirmar ação'}</h3><p class="p-sm p-muted" style="margin-top:6px">${message || ''}</p>
      <div class="modal-action"><button class="btn btn-ghost" onclick="App.closeModal()">Cancelar</button><button class="btn ${danger ? 'btn-error' : 'btn-primary'}" id="vtpConfOk">${confirmLabel}</button></div>`);
    box.querySelector('#vtpConfOk').onclick = () => { App.closeModal(); onConfirm && onConfirm(); };
  };
})();
