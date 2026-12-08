/* Dados fictícios do protótipo — nada aqui vem do banco real. */
const DADOS = {
  locais: ['Câmara fria', 'Estoque seco', 'Freezer', 'Estoque cozinha'],

  // tipo: insumo | processado | produto
  itens: [
    { id: 1,  nome: 'Mussarela',              tipo: 'insumo',     cat: 'Laticínios',  un: 'kg', locais: { 'Câmara fria': 4.2 }, min: 10, custo: 38.90, cmv: true, ultCompra: '24/10', auto: true },
    { id: 2,  nome: 'Calabresa fatiada',      tipo: 'insumo',     cat: 'Carnes',      un: 'kg', locais: { 'Câmara fria': 6.5, 'Freezer': 4 }, min: 6, custo: 32.50, cmv: true, ultCompra: '22/10', auto: true },
    { id: 3,  nome: 'Farinha 00',             tipo: 'insumo',     cat: 'Secos',       un: 'kg', locais: { 'Estoque seco': 75 }, min: 50, custo: 6.20, cmv: true, ultCompra: '20/10', auto: true },
    { id: 4,  nome: 'Molho de tomate pelado', tipo: 'insumo',     cat: 'Secos',       un: 'kg', locais: { 'Estoque seco': 18 }, min: 20, custo: 14.80, cmv: true, ultCompra: '18/10', auto: true },
    { id: 5,  nome: 'Catupiry',               tipo: 'insumo',     cat: 'Laticínios',  un: 'kg', locais: { 'Câmara fria': 0 }, min: 4, custo: 52.00, cmv: true, ultCompra: '10/10', auto: true },
    { id: 6,  nome: 'Peito de frango',        tipo: 'insumo',     cat: 'Carnes',      un: 'kg', locais: { 'Freezer': 12 }, min: 8, custo: 21.90, cmv: true, ultCompra: '23/10', auto: false },
    { id: 7,  nome: 'Orégano',                tipo: 'insumo',     cat: 'Temperos',    un: 'g',  locais: { 'Estoque cozinha': 850 }, min: 500, custo: 0.09, cmv: true, ultCompra: '05/10', auto: true },
    { id: 8,  nome: 'Chocolate ao leite',     tipo: 'insumo',     cat: 'Doces',       un: 'kg', locais: { 'Estoque seco': 3.4 }, min: 3, custo: 44.00, cmv: true, ultCompra: '15/10', auto: true },
    { id: 9,  nome: 'Caixa pizza G',          tipo: 'insumo',     cat: 'Embalagem',   un: 'un', locais: { 'Estoque seco': 180 }, min: 200, custo: 1.85, cmv: true, ultCompra: '12/10', auto: true },
    { id: 10, nome: 'Detergente',             tipo: 'insumo',     cat: 'Limpeza',     un: 'un', locais: { 'Estoque seco': 6 }, min: 4, custo: 3.40, cmv: false, ultCompra: '01/10', auto: false },
    { id: 11, nome: 'Massa G boleada',        tipo: 'processado', cat: 'Massas',      un: 'un', locais: { 'Câmara fria': 64 }, min: 80, custo: 2.35, cmv: true, ultCompra: '—', auto: true },
    { id: 12, nome: 'Massa P boleada',        tipo: 'processado', cat: 'Massas',      un: 'un', locais: { 'Câmara fria': 38 }, min: 30, custo: 1.20, cmv: true, ultCompra: '—', auto: true },
    { id: 13, nome: 'Cebola fatiada',         tipo: 'processado', cat: 'Pré-preparo', un: 'kg', locais: { 'Câmara fria': -0.6 }, min: 2, custo: 7.10, cmv: true, ultCompra: '—', auto: true },
    { id: 14, nome: 'Refrigerante 2L',        tipo: 'produto',    cat: 'Bebidas',     un: 'un', locais: { 'Câmara fria': 22, 'Estoque seco': 36 }, min: 24, custo: 7.90, cmv: true, ultCompra: '21/10', auto: true },
    { id: 15, nome: 'Água 500ml',             tipo: 'produto',    cat: 'Bebidas',     un: 'un', locais: { 'Câmara fria': 0 }, min: 12, custo: 1.60, cmv: true, ultCompra: '02/10', auto: true },
  ],

  contagens: [
    { id: 'c1', nome: 'Contagem de CMV — semana 44', tipo: 'cmv', status: 'andamento', data: '30/10/2026', locais: ['Câmara fria', 'Estoque seco'], itens: 42, contados: 27, por: 'Ana Ferreira' },
    { id: 'c2', nome: 'Embalagens', tipo: 'outras', status: 'pendente', data: '30/10/2026', locais: ['Estoque seco'], itens: 8, contados: 0, por: 'Pedro Lima' },
    { id: 'c3', nome: 'Contagem de CMV — Freezer', tipo: 'cmv', status: 'revisao', data: '29/10/2026', locais: ['Freezer'], itens: 12, contados: 12, por: 'Ana Ferreira' },
    { id: 'c4', nome: 'Contagem de CMV — semana 43', tipo: 'cmv', status: 'concluida', data: '23/10/2026', locais: ['Câmara fria', 'Estoque seco', 'Freezer'], itens: 54, contados: 54, por: 'Yuri Pappas' },
    { id: 'c5', nome: 'Limpeza', tipo: 'outras', status: 'concluida', data: '20/10/2026', locais: ['Estoque seco'], itens: 6, contados: 6, por: 'Pedro Lima' },
  ],

  movs: [
    { data: '30/10 19:42', tipo: 'venda',         item: 'Mussarela',         qtd: -1.84, un: 'kg', de: 'Câmara fria', para: '',            valor: -71.58, por: 'Sistema', origem: 'Automático' },
    { data: '30/10 18:10', tipo: 'saida',         item: 'Cebola fatiada',    qtd: -0.8,  un: 'kg', de: 'Câmara fria', para: '',            valor: -5.68,  por: 'Ana Ferreira', origem: 'Manual', motivo: 'Vencimento/validade' },
    { data: '30/10 17:05', tipo: 'producao',      item: 'Massa G boleada',   qtd: 40,    un: 'un', de: '',            para: 'Câmara fria', valor: 94.00,  por: 'Rafael Alves', origem: 'Pré-produção' },
    { data: '30/10 16:40', tipo: 'transferencia', item: 'Refrigerante 2L',   qtd: 12,    un: 'un', de: 'Estoque seco', para: 'Câmara fria', valor: 0,     por: 'Pedro Lima', origem: 'Manual' },
    { data: '30/10 14:22', tipo: 'entrada',       item: 'Peito de frango',   qtd: 10,    un: 'kg', de: '',            para: 'Freezer',     valor: 219.00, por: 'Yuri Pappas', origem: 'Recebimento' },
    { data: '29/10 23:15', tipo: 'ajuste',        item: 'Calabresa fatiada', qtd: -0.35, un: 'kg', de: 'Câmara fria', para: '',            valor: -11.38, por: 'Ana Ferreira', origem: 'Contagem' },
    { data: '29/10 22:50', tipo: 'saida',         item: 'Chocolate ao leite', qtd: -0.2, un: 'kg', de: 'Estoque seco', para: '',           valor: -8.80,  por: 'Juliana Souza', origem: 'Manual', motivo: 'Consumo interno' },
    { data: '29/10 15:30', tipo: 'entrada',       item: 'Farinha 00',        qtd: 50,    un: 'kg', de: '',            para: 'Estoque seco', valor: 310.00, por: 'Yuri Pappas', origem: 'Compra avulsa' },
  ],

  pedidosHora: [ // 17h → 23h, em blocos de 30 min
    { h: '17:00', n: 3 }, { h: '17:30', n: 5 }, { h: '18:00', n: 7 }, { h: '18:30', n: 9 }, { h: '19:00', n: 11 },
    { h: '19:30', n: 7, now: true }, { h: '20:00', n: 14, future: true, peak: true }, { h: '20:30', n: 12, future: true }, { h: '21:00', n: 9, future: true },
    { h: '21:30', n: 6, future: true }, { h: '22:00', n: 4, future: true }, { h: '22:30', n: 2, future: true },
  ],

  pedidosAbertos: [
    { n: 1844, cli: 'Carla Mendes', canal: 'Site', tipo: 'Entrega', status: 'Aguardando', min: 3, valor: 142.00 },
    { n: 1843, cli: 'Bruno Rocha', canal: 'WhatsApp', tipo: 'Retirada', status: 'Em preparo', min: 6, valor: 76.90 },
    { n: 1842, cli: 'Mariana Costa', canal: 'Site', tipo: 'Entrega', status: 'Em preparo', min: 14, valor: 128.00 },
    { n: 1841, cli: 'Rafael Alves', canal: 'iFood', tipo: 'Entrega', status: 'Pronto', min: 19, valor: 94.50 },
    { n: 1839, cli: 'Pedro Lima', canal: 'Site', tipo: 'Entrega', status: 'Em rota', min: 32, valor: 156.90, atrasado: true },
  ],
};
