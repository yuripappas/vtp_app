/**
 * VTP Compras — Vai Ter Pizza!
 * data.js — Estado global, dados e persistência
 */

// ══════════════════════════════════════════════════════════════
// ITENS DE ESTOQUE
// ══════════════════════════════════════════════════════════════
let items = db._get('vtp_items', null) || [
  { id:1,  name:'Mussarela em Barra',     cat:'Laticínios',       unit:'kg', qty:4,    min:20,  ideal:55,  cost:33.92, supId:null, brands:['Polenghi','Scala','Tirolez'], code:'169713', isProd:false },
  { id:2,  name:'Farinha de Trigo',        cat:'Massas',           unit:'kg', qty:18,   min:20,  ideal:85,  cost:4.43,  supId:null, brands:['Anaconda','Venturelli'],       code:'167714', isProd:false },
  { id:3,  name:'Calabresa',               cat:'Carnes e Frios',   unit:'kg', qty:6,    min:8,   ideal:15,  cost:24.80, supId:null, brands:['Sadia','Seara'],               code:'157637', isProd:false },
  { id:4,  name:'Pepperoni',               cat:'Carnes e Frios',   unit:'kg', qty:2,    min:5,   ideal:10,  cost:48,    supId:null, brands:['Sadia'],                        code:'157640', isProd:false },
  { id:5,  name:'Requeijão',               cat:'Laticínios',       unit:'kg', qty:9,    min:7.5, ideal:16,  cost:48,    supId:null, brands:[],                              code:'157631', isProd:false },
  { id:6,  name:'Caixa Pizza Grande',      cat:'Embalagens',       unit:'un', qty:40,   min:400, ideal:482, cost:3.30,  supId:null, brands:[],                              code:'159735', isProd:false },
  { id:7,  name:'Molho de Tomate',         cat:'Molhos',           unit:'kg', qty:12,   min:2,   ideal:24,  cost:8.39,  supId:null, brands:['Oderich','Fugini'],            code:'157677', isProd:false },
  { id:8,  name:'Cream Cheese',            cat:'Laticínios',       unit:'kg', qty:3.9,  min:5,   ideal:12,  cost:35,    supId:null, brands:[],                              code:'157636', isProd:false },
  { id:9,  name:'Bacon em Cubos',          cat:'Carnes e Frios',   unit:'kg', qty:2,    min:3,   ideal:12,  cost:32.61, supId:null, brands:['Sadia','Seara'],               code:'157640', isProd:false },
  { id:10, name:'Caixa Pizza Pequena',     cat:'Embalagens',       unit:'un', qty:40,   min:400, ideal:393, cost:2.60,  supId:null, brands:[],                              code:'160000', isProd:false },
  { id:11, name:'Frango Desfiado',         cat:'PREPARADOS', unit:'kg', qty:8,    min:1,   ideal:18,  cost:57.01, supId:null, brands:[],                              code:'157638', isProd:true,  medPorcao:0.090 },
  { id:12, name:'Carne de Sol Desfiada',   cat:'PREPARADOS', unit:'kg', qty:12,   min:2,   ideal:20,  cost:70,    supId:null, brands:[],                              code:'157645', isProd:true,  medPorcao:0.080 },
  { id:13, name:'Mussarela Triturada',     cat:'PREPARADOS', unit:'kg', qty:16.8, min:3,   ideal:30,  cost:34,    supId:null, brands:[],                              code:'157629', isProd:true,  medPorcao:0.090 },
  { id:14, name:'Brigadeiro de Chocolate', cat:'PREPARADOS', unit:'kg', qty:16.9, min:0.5, ideal:20,  cost:24.58, supId:null, brands:[],                              code:'163291', isProd:true,  medPorcao:0.175 },
  { id:15, name:'Creme de Gorgonzola',     cat:'PREPARADOS', unit:'kg', qty:8.4,  min:0.3, ideal:12,  cost:61.83, supId:null, brands:[],                              code:'157633', isProd:true,  medPorcao:0.080 },
  { id:16, name:'Costela Bovina Desfiada', cat:'PREPARADOS', unit:'kg', qty:7.1,  min:3,   ideal:15,  cost:75.81, supId:null, brands:[],                              code:'157646', isProd:true,  medPorcao:0.075 },
];

// Tipo × categoria: o tipo (insumo/processado) é o isProd; a categoria é
// onde o item pesa no custo (Laticínios, Proteínas…). Até out/2026 os
// processados ficavam todos na categoria "PREPARADOS" — esta migração dá a
// eles a categoria real (a mesma que o usuário usa no Pinch) e, se o nome não
// estiver no mapa, a categoria do ingrediente de maior peso na ficha.
// Idempotente: só mexe em item que ainda esteja em "PREPARADOS" (ou variações).
(function _migrarCatProcessados() {
  const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const VARIANTES = new Set(['PREPARADOS', 'PREPARADO', 'PRODUCAO INTERNA']);
  const MAPA = {
    'FRANGO DESFIADO': 'PROTEÍNAS', 'CARNE DE SOL DESFIADA': 'PROTEÍNAS',
    'COSTELA BOVINA DESFIADA': 'PROTEÍNAS', 'COSTELINHA BOVINA DESFIADA': 'PROTEÍNAS',
    'PRESUNTO TRITURADO': 'PROTEÍNAS', 'PONTA DE ALCATRA CUBO': 'PROTEÍNAS', 'PONTA DE ALCATRA EM CUBO': 'PROTEÍNAS',
    'MUSSARELA TRITURADA': 'LATICÍNIOS',
    'BRIGADEIRO DE CHOCOLATE': 'DOCES', 'BRIGADEIRO DE NINHO': 'DOCES', 'FAROFA DE BISCOITO': 'DOCES',
    'CREME DE MARSHMALLOW': 'DOCES', 'GELEIA DE MORANGO': 'DOCES',
    'CEBOLA FATIADA': 'HORTI-FRUTI', 'PIMENTAO VERDE FATIADO': 'HORTI-FRUTI', 'TOMATE FATIADO': 'HORTI-FRUTI',
    'MASSA DE PIZZA': 'MASSAS E SEUS COMPLEMENTOS',
    'BARBECUE DE GOIABADA': 'MOLHOS E BASES', 'CREME DE ALHO': 'MOLHOS E BASES', 'CREME DE GORGONZOLA': 'MOLHOS E BASES',
  };
  const catPrincipal = it => {
    const ing = (it.fichaTecnica?.ingredientes || [])
      .map(g => ({ x: items.find(i => i.id === g.item_id), p: g.peso_g || 0 }))
      .filter(g => g.x && !VARIANTES.has(norm(g.x.cat)))
      .sort((a, b) => b.p - a.p)[0];
    return ing?.x.cat || 'Outros';
  };
  let changed = false;
  items.forEach(i => {
    if (!VARIANTES.has(norm(i.cat))) return;
    i.isProd = true;
    i.cat = MAPA[norm(i.name)] || catPrincipal(i);
    changed = true;
  });
  if (changed) db._set('vtp_items', items);
})();


let suppliers    = db._get('vtp_suppliers', []);
let users        = db._get('vtp_users', null) || [
  { id:1, name:'Yuri Pappas',   email:'gerente@vaiterpizza.com',      role:'gerente',     active:true },
  { id:2, name:'Ana Silva',     email:'supervisor@vaiterpizza.com',   role:'supervisor',  active:true },
  { id:3, name:'Carlos Lima',   email:'comprador@vaiterpizza.com',    role:'comprador',   active:true },
  { id:4, name:'João Pizzaiolo',email:'joao@vaiterpizza.com',         role:'funcionario', active:true, funcao:'pizzaiolo' },
  { id:5, name:'Maria Atend.',  email:'maria@vaiterpizza.com',        role:'funcionario', active:true, funcao:'atendimento' },
];
let ordens       = db._get('vtp_ordens', []);

// ══════════════════════════════════════════════════════════════
// LISTAS DE COMPRAS (substitui "ciclos")
// ══════════════════════════════════════════════════════════════

// Migração v3 — fluxo de 6 etapas: descarta listas do fluxo antigo
if (db._get('vtp_v', '') !== '3.0') {
  db._remove('vtp_listas');
  db._set('vtp_v', '3.0');
}

let listas       = db._get('vtp_listas',        []);
let cycleHistory = db._get('vtp_cycle_history', []);
let priceHistory = db._get('vtp_price_history', []);
let responses    = {};   // cotações respondidas por fornecedor (em memória)
let cycle        = null; // ciclo ativo atual (legado)

// Memória de condições por fornecedor
let fornMemoria = db._get('vtp_forn_memoria', {});
const saveFornMemoria = () => db._set('vtp_forn_memoria', fornMemoria);
function atualizarMemoriaForn(supId, cot) {
  if (!cot || !supId) return;
  fornMemoria[supId] = {
    formaPagamento:  cot.formaPagamento  || '',
    boletoDias:      cot.boletoDias      || null,
    parceladoVezes:  cot.parceladoVezes  || null,
    parceladoFreq:   cot.parceladoFreq   || '',
    obs:             cot.obs             || '',
  };
  saveFornMemoria();
}
function getMemoriaForn(supId) { return fornMemoria[supId] || null; }

// Contadores
let nextIid  = Math.max(...items.map(i => i.id), 0) + 1;
let nextSid  = Math.max(...(suppliers.length ? suppliers.map(s => s.id) : [0]), 0) + 1;
let nextUid  = Math.max(...users.map(u => u.id), 0) + 1;
let nextLid  = Math.max(...(listas.length ? listas.map(l => l.id) : [0]), 0) + 1;

// ── Estado de UI ──
let changedIds    = new Set();
let editItemId    = null;
let editSupId     = null;
let editUserId    = null;
let importData    = [];
let sidebarOpen   = true;
let _carrinho     = db._get('vtp_carrinho', []); // [{itemId, qty}]

// ══════════════════════════════════════════════════════════════
// PERSISTÊNCIA
// ══════════════════════════════════════════════════════════════
const saveI            = () => db._set('vtp_items',         items);
const saveS            = () => db._set('vtp_suppliers',     suppliers);
const saveU            = () => db._set('vtp_users',         users);
const saveO            = () => db._set('vtp_ordens',        ordens);
const saveListas       = () => db._set('vtp_listas',        listas);
const savePriceHistory = () => db._set('vtp_price_history', priceHistory);
const saveCarrinho     = () => db._set('vtp_carrinho',      _carrinho);

let prestadores = db._get('vtp_prestadores', []);
const savePrest = () => db._set('vtp_prestadores', prestadores);

// Terceirizados operacionais (motoboy, pizzaiolo diarista, aux. cozinha, etc.)
let terceirizados = db._get('vtp_terceirizados', []);
const saveTerceir = () => db._set('vtp_terceirizados', terceirizados);

const _TERCEIR_FUNCOES_DEFAULT = {
  motoboy:       { label:'Motoboy / Entregador', icon:'bike',          color:'var(--orange-dark)', bg:'var(--orange-light)'   },
  pizzaiolo:     { label:'Pizzaiolo',             icon:'chef-hat',      color:'var(--red)',         bg:'var(--red-light)'      },
  aux_cozinha:   { label:'Aux. de Cozinha',       icon:'utensils',      color:'var(--yellow)',      bg:'var(--yellow-light)'   },
  atendimento:   { label:'Atendimento',           icon:'headphones',    color:'var(--green)',       bg:'var(--green-light)'    },
  limpeza:       { label:'Limpeza / Diarista',    icon:'sparkles',      color:'var(--purple)',      bg:'var(--purple-xlight)' },
  caixa:         { label:'Caixa',                 icon:'dollar-sign',   color:'var(--green)',       bg:'var(--green-light)'    },
  seguranca:     { label:'Segurança',             icon:'shield',        color:'var(--muted)',       bg:'var(--surface2)'       },
  outros:        { label:'Outros',                icon:'user',          color:'var(--muted)',       bg:'var(--surface2)'       },
};
let TERCEIR_FUNCOES = db._get('vtp_emp_terceir', null) || {..._TERCEIR_FUNCOES_DEFAULT};
const saveTerceirFuncoes = () => db._set('vtp_emp_terceir', TERCEIR_FUNCOES);

// Funcionários internos (para módulos de RH)
let funcionarios = db._get('vtp_funcionarios', []);
const saveFuncs  = () => db._set('vtp_funcionarios', funcionarios);

const _FUNC_CARGOS_DEFAULT = {
  gerente:       { label:'Gerente',              icon:'crown',         color:'var(--purple)',      bg:'var(--purple-xlight)' },
  supervisor:    { label:'Supervisor',           icon:'key',           color:'var(--orange-dark)', bg:'var(--orange-light)'  },
  pizzaiolo:     { label:'Pizzaiolo',            icon:'chef-hat',      color:'var(--red)',         bg:'var(--red-light)'     },
  aux_cozinha:   { label:'Aux. de Cozinha',      icon:'utensils',      color:'var(--yellow)',      bg:'var(--yellow-light)'  },
  atendimento:   { label:'Atendimento',          icon:'headphones',    color:'var(--green)',       bg:'var(--green-light)'   },
  entregador:    { label:'Entregador',           icon:'bike',          color:'var(--orange-dark)', bg:'var(--orange-light)'  },
  caixa:         { label:'Caixa',                icon:'dollar-sign',   color:'var(--green)',       bg:'var(--green-light)'   },
  limpeza:       { label:'Limpeza',              icon:'sparkles',      color:'var(--purple)',      bg:'var(--purple-xlight)' },
};
let FUNC_CARGOS = db._get('vtp_emp_cargos', null) || {..._FUNC_CARGOS_DEFAULT};
const saveFuncCargos = () => db._set('vtp_emp_cargos', FUNC_CARGOS);

// ── Tipos configuráveis de Baixa (antigo "Tipos de Desperdício") ──
// Mesma chave vtp_emp_tipos_desp: os registros antigos de desperdício
// apontam para estes ids e continuam válidos depois da migração.
const _TIPOS_DESPERDICIO_DEFAULT = [
  { id:'preproducao', classe:'desperdicio', label:'Erro de pré-produção', color:'var(--red)',        bg:'var(--red-light)',    icon:'chef-hat' },
  { id:'montagem', classe:'desperdicio',    label:'Montagem incorreta',   color:'var(--orange-dark)',bg:'var(--orange-light)', icon:'tag' },
  { id:'entrega', classe:'desperdicio',     label:'Erro de entrega',      color:'var(--yellow)',     bg:'var(--yellow-light)', icon:'truck' },
  { id:'validade', classe:'desperdicio',    label:'Vencimento/validade',  color:'#7C3AED',           bg:'#EDE9FE',             icon:'calendar' },
  { id:'acidente', classe:'desperdicio',    label:'Acidente/queda',       color:'var(--muted)',      bg:'var(--surface2)',      icon:'alert-triangle' },
  { id:'alimentacao', classe:'consumo', label:'Alimentação',           color:'var(--green)',      bg:'var(--green-light)',   icon:'user' },
  { id:'consumo_interno', classe:'consumo', label:'Consumo interno',    color:'var(--green)',      bg:'var(--green-light)',   icon:'coffee' },
  { id:'cortesia', classe:'consumo',    label:'Cortesias',             color:'var(--purple)',     bg:'var(--purple-light)',  icon:'star' },
  { id:'marketing', classe:'consumo',   label:'Marketing',             color:'#0EA5E9',           bg:'#E0F2FE',             icon:'trending-up' },
  { id:'outro', classe:'desperdicio',       label:'Outro',                 color:'var(--text2)',      bg:'var(--surface2)',      icon:'package' },
];
let TIPOS_DESPERDICIO = db._get('vtp_emp_tipos_desp', null) || [..._TIPOS_DESPERDICIO_DEFAULT];
const saveTiposDesperdicio = () => db._set('vtp_emp_tipos_desp', TIPOS_DESPERDICIO);

// Classe do tipo de saída — separa o que foi jogado fora do que a casa consumiu:
//   desperdicio — módulo Desperdício, KDS e Etiquetagem
//   consumo     — sócios, equipe, cortesia, permuta, marketing (Estoque e pedido interno do KDS)
//   ajuste      — "Ajuste manual": corrige saldo, só existe no Estoque
// Tipo salvo antes desta regra não tem `classe`: vale o nome (os ids foram
// reaproveitados com outros nomes, então nunca deduzir pelo id). Na dúvida é
// desperdício, para nada ficar escondido como consumo.
const CLASSES_SAIDA = { desperdicio: 'Desperdício', consumo: 'Consumo interno' };
function tipoSaidaClasse(t) {
  const tipo = typeof t === 'object' && t ? t : TIPOS_DESPERDICIO.find(x => x.id === t);
  if (!tipo) return 'desperdicio';
  if (tipo.classe) return tipo.classe;
  const n = String(tipo.label || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (n.startsWith('ajuste')) return 'ajuste';
  if (n.startsWith('desperdicio')) return 'desperdicio';
  return /^consumo|cortesia|alimentacao|marketing|permuta|socio|funcionario/.test(n) ? 'consumo' : 'desperdicio';
}
const tiposSaidaDe = (...classes) => TIPOS_DESPERDICIO.filter(t => classes.includes(tipoSaidaClasse(t)));
// "Desperdício - Erro de montagem" → "Erro de montagem" (onde a classe já está na tela)
const tipoSaidaCurto = label => {
  const c = String(label || '').replace(/^\s*(desperd[ií]cio|consumo)\s*[-–—:]\s*/i, '');
  return c.charAt(0).toUpperCase() + c.slice(1);
};

// ── Categorias de Insumo — sincronizadas com item.cat do CW ────
// A fonte da verdade são as categorias reais dos itens.
// CATEGORIAS_INSUMO é enriquecida automaticamente com novas
// categorias que vierem do Cardápio Web.
let CATEGORIAS_INSUMO = db._get('vtp_emp_cat_insumo', null) || [];

// Auto-sincroniza: adiciona ao array qualquer cat de item que não esteja ainda
(function _sincCatsInsumo() {
  const catsItens = [...new Set(items.map(i => i.cat).filter(Boolean))].sort();
  let changed = false;
  catsItens.forEach(cat => {
    if (!CATEGORIAS_INSUMO.includes(cat)) {
      CATEGORIAS_INSUMO.push(cat);
      changed = true;
    }
  });
  // "PREPARADOS" era categoria-tipo; processado agora tem categoria real
  const usadas = new Set(items.map(i => i.cat));
  const semPrep = CATEGORIAS_INSUMO.filter(c => !/^PREPARADOS?$/i.test(c) || usadas.has(c));
  if (semPrep.length !== CATEGORIAS_INSUMO.length) { CATEGORIAS_INSUMO.splice(0, CATEGORIAS_INSUMO.length, ...semPrep); changed = true; }
  // Garante ordenação alfabética
  CATEGORIAS_INSUMO.sort();
  if (changed || CATEGORIAS_INSUMO.length === 0) db._set('vtp_emp_cat_insumo', CATEGORIAS_INSUMO);
})();

const saveCategoriasInsumo = () => db._set('vtp_emp_cat_insumo', CATEGORIAS_INSUMO);

// ── Tipos de Ausência RH configuráveis ─────────────────────────
let TIPOS_AUSENCIA = db._get('vtp_emp_ausencias', null) || [
  { id:'ferias',              label:'Férias'                          },
  { id:'licenca_medica',      label:'Licença Médica'                  },
  { id:'licenca_maternidade', label:'Lic. Maternidade / Paternidade'  },
  { id:'afastamento_inss',    label:'Afastamento INSS'                },
  { id:'nao_remunerada',      label:'Licença não remunerada'          },
  { id:'suspensao',           label:'Suspensão disciplinar'           },
];
const saveTiposAusencia = () => db._set('vtp_emp_ausencias', TIPOS_AUSENCIA);

// ── RH ────────────────────────────────────────────────────────
let rhEscalas     = db._get('vtp_rh_escalas',     []);
let rhPresencas   = db._get('vtp_rh_presencas',   []);
let rhHorasExtras = db._get('vtp_rh_horasextras', []);
let rhMateriais   = db._get('vtp_rh_materiais',   []);
let rhPeriodos    = db._get('vtp_rh_periodos',    []);
let rhConfig      = db._get('vtp_rh_config',      null) || {
  abertura: '17:00',
  fechamento: '23:30',
  abreNoDomingo: true,
  folgasPorSemana: 1,
  times: {
    abertura:       { label: 'Time Abertura',    entrada: '17:00', saida: '20:30', intervalo: 20 },
    fechamento:     { label: 'Time Fechamento',  entrada: '19:30', saida: '23:30', intervalo: 30 },
    administrativo: { label: 'Administrativo',   entrada: '08:00', saida: '17:00', intervalo: 60 },
  },
  cargoParaTime: {
    gerente:     'administrativo',
    supervisor:  'abertura',
    pizzaiolo:   'abertura',
    aux_cozinha: 'abertura',
    atendimento: 'fechamento',
    entregador:  'fechamento',
    caixa:       'fechamento',
    limpeza:     'fechamento',
  },
};
// Migração: garante campos novos em configs salvas no formato antigo
if (!rhConfig.times) rhConfig.times = {
  abertura:       { label: 'Time Abertura',    entrada: '17:00', saida: '20:30', intervalo: 20 },
  fechamento:     { label: 'Time Fechamento',  entrada: '19:30', saida: '23:30', intervalo: 30 },
  administrativo: { label: 'Administrativo',   entrada: '08:00', saida: '17:00', intervalo: 60 },
};
if (!rhConfig.cargoParaTime) rhConfig.cargoParaTime = {
  gerente:'administrativo', supervisor:'abertura', pizzaiolo:'abertura',
  aux_cozinha:'abertura', atendimento:'fechamento', entregador:'fechamento',
  caixa:'fechamento', limpeza:'fechamento',
};
if (rhConfig.abreNoDomingo === undefined) rhConfig.abreNoDomingo = true;
if (!rhConfig.regrasEscala) rhConfig.regrasEscala = {
  diasPreferenciaFolga: [0,1,2,3],
  naoCoincidirFolgas:   true,
  garantirDomingo:      true,
};
if (!rhConfig.coberturaPico) rhConfig.coberturaPico = {
  diasPico: [5, 6],
  minimos:  { pizzaiolo: 2, aux_cozinha: 2, atendimento: 2 },
};
if (!rhConfig.especialidadesDiarista) rhConfig.especialidadesDiarista = [
  'Pizzaiolo','Auxiliar de cozinha','Atendimento','Entregador','Limpeza','Caixa',
];

const saveRhEscalas     = () => db._set('vtp_rh_escalas',     rhEscalas);
const saveRhPresencas   = () => db._set('vtp_rh_presencas',   rhPresencas);
const saveRhHorasExtras = () => db._set('vtp_rh_horasextras', rhHorasExtras);
const saveRhMateriais   = () => db._set('vtp_rh_materiais',   rhMateriais);
const saveRhPeriodos    = () => db._set('vtp_rh_periodos',    rhPeriodos);
const saveRhConfig      = () => db._set('vtp_rh_config',      rhConfig);

// Banco de diaristas / freelancers
let rhDiaristas = db._get('vtp_rh_diaristas', []);
const saveRhDiaristas = () => db._set('vtp_rh_diaristas', rhDiaristas);

// Avaliações semanais do supervisor por funcionário
let rhAvaliacoes = db._get('vtp_rh_avaliacoes', []);
const saveRhAvaliacoes = () => db._set('vtp_rh_avaliacoes', rhAvaliacoes);

const _RH_AVAL_TOPICOS = [
  { id:'pontualidade',  label:'Pontualidade'         },
  { id:'qualidade',     label:'Qualidade do trabalho' },
  { id:'agilidade',     label:'Agilidade'            },
  { id:'organizacao',   label:'Organização'          },
  { id:'comunicacao',   label:'Comunicação'          },
  { id:'comportamento', label:'Comportamento'        },
];

// Compatibilidade com código legado
const saveC  = saveListas;
const saveR  = () => {};
const saveAp = () => {};
const saveCH = () => {};

// ══════════════════════════════════════════════════════════════
// PIZZAS & SABORES (Desperdício)
// ══════════════════════════════════════════════════════════════
const PIZZA_TIPOS = [
  { id:'pq_sal', label:'Pizza Pequena Salgada', basePrice:34.90, grande:false },
  { id:'gr_sal', label:'Pizza Grande Salgada',  basePrice:50.90, grande:true  },
  { id:'pq_doc', label:'Pizza Pequena Doce',    basePrice:34.90, grande:false },
  { id:'gr_doc', label:'Pizza Grande Doce',     basePrice:49.90, grande:true  },
];

let sabores = db._get('vtp_sabores', null) || [
  { id:1,  tipo:'pq_sal', name:'Mussarela',                    acr:0.00,  active:true },
  { id:2,  tipo:'pq_sal', name:'Milho Verde',                  acr:0.00,  active:true },
  { id:3,  tipo:'pq_sal', name:'Marguerita',                   acr:1.00,  active:true },
  { id:4,  tipo:'pq_sal', name:'Queijo e Presunto',            acr:1.00,  active:true },
  { id:5,  tipo:'pq_sal', name:'Calabresa',                    acr:1.00,  active:true },
  { id:6,  tipo:'pq_sal', name:'Frango Caipira',               acr:5.00,  active:true },
  { id:7,  tipo:'pq_sal', name:'Lombinho',                     acr:5.00,  active:true },
  { id:8,  tipo:'pq_sal', name:'Americana',                    acr:6.00,  active:true },
  { id:9,  tipo:'pq_sal', name:'Catupirella',                  acr:7.00,  active:true },
  { id:10, tipo:'pq_sal', name:'Frango Catupiry',              acr:7.00,  active:true },
  { id:11, tipo:'pq_sal', name:'Quatro Queijos',               acr:7.00,  active:true },
  { id:12, tipo:'pq_sal', name:'Lombinho Cremoso',             acr:7.00,  active:true },
  { id:13, tipo:'pq_sal', name:'Portuguesa',                   acr:8.00,  active:true },
  { id:14, tipo:'pq_sal', name:'Frango com Bacon',             acr:8.00,  active:true },
  { id:15, tipo:'pq_sal', name:'Carne de Sol na Nata',         acr:14.00, active:true },
  { id:16, tipo:'pq_sal', name:'Filé ao Gorgonzola',          acr:14.00, active:true },
  { id:17, tipo:'pq_sal', name:'Carne de Sol Nordestina',      acr:15.00, active:true },
  { id:18, tipo:'pq_sal', name:'Filé, Cream Cheese e Barbecue de Goiabada', acr:15.00, active:true },
  { id:19, tipo:'pq_sal', name:'Filé ao Alho',                acr:17.00, active:true },
  { id:20, tipo:'pq_sal', name:'Costela Queijuda',             acr:19.00, active:true },
  { id:21, tipo:'pq_sal', name:'Costela, Cream Cheese e Barbecue de Goiabada', acr:20.00, active:true },
  { id:22, tipo:'gr_sal', name:'1/2 Mussarela',               acr:0.00,  active:true },
  { id:23, tipo:'gr_sal', name:'1/2 Milho Verde',             acr:0.00,  active:true },
  { id:24, tipo:'gr_sal', name:'1/2 Marguerita',              acr:0.00,  active:true },
  { id:25, tipo:'gr_sal', name:'1/2 Queijo e Presunto',       acr:0.00,  active:true },
  { id:26, tipo:'gr_sal', name:'1/2 Calabresa',               acr:0.00,  active:true },
  { id:27, tipo:'gr_sal', name:'1/2 Lombinho',                acr:3.50,  active:true },
  { id:28, tipo:'gr_sal', name:'1/2 Frango Caipira',          acr:4.00,  active:true },
  { id:29, tipo:'gr_sal', name:'1/2 Americana',               acr:4.00,  active:true },
  { id:30, tipo:'gr_sal', name:'1/2 Portuguesa',              acr:6.50,  active:true },
  { id:31, tipo:'gr_sal', name:'1/2 Frango com Bacon',        acr:6.50,  active:true },
  { id:32, tipo:'gr_sal', name:'1/2 Lombinho Cremoso',        acr:7.00,  active:true },
  { id:33, tipo:'gr_sal', name:'1/2 Frango Catupiry',         acr:7.50,  active:true },
  { id:34, tipo:'gr_sal', name:'1/2 Catupirella',             acr:7.50,  active:true },
  { id:35, tipo:'gr_sal', name:'1/2 Quatro Queijos',          acr:8.00,  active:true },
  { id:36, tipo:'gr_sal', name:'1/2 Carne de Sol na Nata',    acr:8.50,  active:true },
  { id:37, tipo:'gr_sal', name:'1/2 Filé ao Gorgonzola',     acr:8.50,  active:true },
  { id:38, tipo:'gr_sal', name:'1/2 Filé, Cream Cheese e Barbecue', acr:9.00, active:true },
  { id:39, tipo:'gr_sal', name:'1/2 Filé ao Alho',            acr:9.50,  active:true },
  { id:40, tipo:'gr_sal', name:'1/2 Costela, Cream Cheese e Barbecue', acr:12.50, active:true },
  { id:41, tipo:'gr_sal', name:'1/2 Carne de Sol Nordestina', acr:13.00, active:true },
  { id:42, tipo:'gr_sal', name:'1/2 Costela Queijuda',        acr:13.00, active:true },
  { id:43, tipo:'pq_doc', name:'Cartola',                     acr:0.00,  active:true },
  { id:44, tipo:'pq_doc', name:'Leite Ninho com Nutella',     acr:0.00,  active:true },
  { id:45, tipo:'pq_doc', name:'Romeu e Julieta',             acr:0.00,  active:true },
  { id:46, tipo:'pq_doc', name:'Brigadeiro',                  acr:0.00,  active:true },
  { id:47, tipo:'pq_doc', name:"M&M's",                      acr:4.00,  active:true },
  { id:48, tipo:'pq_doc', name:'Nutella',                     acr:4.00,  active:true },
  { id:49, tipo:'pq_doc', name:'Banana Nevada',               acr:4.00,  active:true },
  { id:50, tipo:'pq_doc', name:'Sonho de Valsa',              acr:4.00,  active:true },
  { id:51, tipo:'pq_doc', name:'Cheesecake de Morango',       acr:9.00,  active:true },
  { id:52, tipo:'gr_doc', name:'1/2 Cartola',                 acr:0.00,  active:true },
  { id:53, tipo:'gr_doc', name:'1/2 Romeu e Julieta',         acr:0.50,  active:true },
  { id:54, tipo:'gr_doc', name:'1/2 Brigadeiro',              acr:0.50,  active:true },
  { id:55, tipo:'gr_doc', name:'1/2 Leite Ninho com Nutella', acr:0.50,  active:true },
  { id:56, tipo:'gr_doc', name:"1/2 M&M's",                  acr:2.50,  active:true },
  { id:57, tipo:'gr_doc', name:'1/2 Banana Nevada',           acr:2.50,  active:true },
  { id:58, tipo:'gr_doc', name:'1/2 Sonho de Valsa',          acr:5.00,  active:true },
  { id:59, tipo:'gr_doc', name:'1/2 Nutella',                 acr:5.50,  active:true },
  { id:60, tipo:'gr_doc', name:'1/2 Cheesecake de Morango',   acr:8.00,  active:true },
];
let nextSabId = Math.max(...sabores.map(s => s.id), 0) + 1;

let produtos  = db._get('vtp_produtos', []);
let nextPid   = Math.max(...(produtos.length ? produtos.map(p => p.id) : [0]), 0) + 1;
const saveP   = () => db._set('vtp_produtos', produtos);
const saveSab = () => db._set('vtp_sabores',  sabores);

// ══════════════════════════════════════════════════════════════
// PRODUTO (base da pizza) & OPÇÃO (cobertura/sabor) — ficha técnica
// Produto = massa+molho+embalagem, indivisível, 1x por pizza sempre.
// Opção   = a "1/2 porção" de um sabor — mesma receita serve de
//           cobertura inteira da pequena (1x) ou metade da grande (1x/2x).
// ══════════════════════════════════════════════════════════════
let produtosPizza = db._get('vtp_produtos_pizza', null);
const saveProdPizza = () => db._set('vtp_produtos_pizza', produtosPizza);
if (!produtosPizza) {
  produtosPizza = PIZZA_TIPOS.map((t, i) => ({
    id:           i + 1,
    nome:         t.label,
    tamanho:      t.grande ? 'grande' : 'pequena',
    categoria:    t.id.endsWith('_doc') ? 'doce' : 'salgada',
    fichaTecnica: { ingredientes: [] },
    active:       true,
  }));
  saveProdPizza();
}
let nextProdPizzaId = Math.max(...(produtosPizza.length ? produtosPizza.map(p => p.id) : [0]), 0) + 1;

let opcoes = db._get('vtp_opcoes', null);
const saveOpcoes = () => db._set('vtp_opcoes', opcoes);
if (!opcoes) {
  // Migração: uma Opção por sabor único, casando "Calabresa" (pequena)
  // com "1/2 Calabresa" (grande) pelo nome — é a mesma cobertura física.
  const porChave = {};
  sabores.forEach(s => {
    const categoria = s.tipo.endsWith('_doc') ? 'doce' : 'salgada';
    const nome      = s.name.replace(/^1\/2\s+/i, '').trim();
    const chave     = categoria + '|' + nome.toLowerCase();
    if (!porChave[chave]) porChave[chave] = { nome, categoria };
  });
  opcoes = Object.values(porChave).map((o, i) => ({
    id:           i + 1,
    nome:         o.nome,
    categoria:    o.categoria,
    fichaTecnica: { ingredientes: [] },
    active:       true,
  }));
  sabores.forEach(s => {
    const categoria = s.tipo.endsWith('_doc') ? 'doce' : 'salgada';
    const nome      = s.name.replace(/^1\/2\s+/i, '').trim();
    const opc = opcoes.find(o => o.categoria === categoria && o.nome.toLowerCase() === nome.toLowerCase());
    s.opcaoId = opc ? opc.id : null;
  });
  saveOpcoes();
  saveSab();
}
let nextOpcaoId = Math.max(...(opcoes.length ? opcoes.map(o => o.id) : [0]), 0) + 1;

// ── Sabor vigente = o que está em Configurações ──────────────────
// Sabor excluído em Configurações some de toda tela de dados atuais
// (precificação, desperdício, previsão, listas). Histórico (vendas, CMV de
// ciclos passados, desperdícios já lançados) continua lendo o que foi gravado.
function opcaoVigente(id) { return id != null && opcoes.some(o => o.id === id && o.active !== false); }
// Sabor legado (vtp_sabores) vigente: ativo e com a Opção ainda cadastrada.
function saborVigente(s) { return !!s && s.active !== false && (s.opcaoId == null || opcaoVigente(s.opcaoId)); }
// Sabor do Cardápio Web mapeado a uma Opção que foi excluída em Configurações.
function cwSaborExcluido(saborKey) {
  const m = typeof _cwMapa === 'object' ? _cwMapa?.sabores?.[saborKey] : null;
  return !!(m && m.opcaoId != null && !opcoes.some(o => o.id === m.opcaoId));
}

// ══════════════════════════════════════════════════════════════
// PERMISSÕES
// ══════════════════════════════════════════════════════════════
// Catálogo único: módulo → sub-permissões. O modal de Configurações › Usuários
// desenha esta árvore e as telas checam os mesmos ids com temPerm(). Ids antigos
// ('Estoque', 'Vendas', 'Checklist Meu'...) foram mantidos para não mexer no que
// já está gravado; os novos seguem 'Módulo: Sub'.
const PERM_TREE = [
  { id: 'dashboard',     label: 'Dashboard',     icon: 'layout-dashboard', sub: [
    { id: 'Ver Dashboard', label: 'Ver dashboard' } ]},
  { id: 'omnichannel',   label: 'Omnichannel',   icon: 'message-circle', sub: [
    { id: 'Omnichannel', label: 'Acessar' } ]},
  { id: 'vendas',        label: 'Vendas',        icon: 'dollar-sign', sub: [
    { id: 'Vendas',                      label: 'Geral' },
    { id: 'Vendas: Por canal',           label: 'Por canal' },
    { id: 'Vendas: Repasses',            label: 'Repasses' },
    { id: 'Vendas: Paridade com o site', label: 'Paridade com o site' },
    { id: 'Vendas: Curva ABC',           label: 'Curva ABC' } ]},
  { id: 'cmv',           label: 'CMV',           icon: 'pie-chart', sub: [
    { id: 'CMV',                     label: 'CMV do ciclo' },
    { id: 'CMV: Projetado',          label: 'CMV projetado' },
    { id: 'CMV: Consumo de insumos', label: 'Consumo de insumos' },
    { id: 'CMV: Precificação',       label: 'Precificação' } ]},
  { id: 'estoque',       label: 'Estoque',       icon: 'package', sub: [
    { id: 'Estoque',                       label: 'Ver e editar o estoque' },
    { id: 'Estoque: Contagem Diária',      label: 'Contagem diária' },
    { id: 'Estoque: Contagem Semanal',     label: 'Contagem semanal' },
    { id: 'Estoque: Aprovar contagens',    label: 'Aprovar contagens' },
    { id: 'Estoque: Movimentações',        label: 'Registrar movimentações' },
    { id: 'Estoque: Editar movimentações', label: 'Editar e excluir movimentações' },
    { id: 'Estoque: Atender requisições',  label: 'Atender requisições' } ]},
  { id: 'compras',       label: 'Compras',       icon: 'shopping-cart', sub: [
    { id: 'Compras',              label: 'Compras' },
    { id: 'Compras: Cotação',     label: 'Cotação' },
    { id: 'Compras: Recebimento', label: 'Recebimento' },
    { id: 'Aprovação de compras', label: 'Aprovar e devolver compras' },
    { id: 'Fornecedores',         label: 'Cadastro de fornecedores' } ]},
  { id: 'preproducao',   label: 'Pré-produção',  icon: 'chef-hat', sub: [
    { id: 'Previsão',                         label: 'Previsão do dia' },
    { id: 'Pré-produção',                     label: 'Ordens e agenda' },
    { id: 'Pré-produção: Criar ordens',       label: 'Criar e cancelar ordens' } ]},
  { id: 'desperdicio',   label: 'Desperdício',   icon: 'trash-2', sub: [
    { id: 'Desperdício',                      label: 'Registrar desperdício' },
    { id: 'Desperdício: Análise',             label: 'Análise e valores' },
    { id: 'Desperdício: Excluir lançamentos', label: 'Excluir lançamentos' } ]},
  { id: 'etiquetagem',   label: 'Etiquetagem',   icon: 'tag', sub: [
    { id: 'Etiquetagem',            label: 'Imprimir e validades' },
    { id: 'Etiquetagem: Produção',  label: 'Produção' },
    { id: 'Etiquetagem: Cadastros', label: 'Cadastros' } ]},
  { id: 'kds',           label: 'KDS',           icon: 'monitor', sub: [
    { id: 'KDS: Pizzaiolo',             label: 'Pizzaiolo' },
    { id: 'KDS: Finalização',           label: 'Finalização' },
    { id: 'KDS: Pedido',                label: 'Pedido' },
    { id: 'KDS: Desempenho',            label: 'Desempenho' },
    { id: 'KDS: Configurar tempos',     label: 'Configurar tempos' },
    { id: 'KDS: Pedido interno',        label: 'Lançar pedido interno' },
    { id: 'KDS: Pizza de outra pessoa', label: 'Mexer na pizza de outra pessoa' } ]},
  { id: 'checklist',     label: 'Checklist',     icon: 'check-square', sub: [
    { id: 'Checklist Meu', label: 'Meu checklist' },
    { id: 'Checklist',     label: 'Equipe, modelos e painel' } ]},
  { id: 'rh',            label: 'RH',            icon: 'users', sub: [
    { id: 'RH: Escala',      label: 'Escala' },
    { id: 'RH: Diaristas',   label: 'Diaristas' },
    { id: 'RH: Indicadores', label: 'Indicadores' } ]},
  { id: 'marketing',     label: 'Marketing',     icon: 'trending-up', sub: [
    { id: 'Marketing', label: 'Acessar' } ]},
  { id: 'patrimonio',    label: 'Patrimônio',    icon: 'layers', sub: [
    { id: 'Inventário', label: 'Inventário' },
    { id: 'Manutenção', label: 'Manutenção' } ]},
  { id: 'gestao',        label: 'Gestão',        icon: 'target', sub: [
    { id: 'Gestão: Plano de Ação', label: 'Plano de Ação' },
    { id: 'Gestão: Raio X',        label: 'Raio X' },
    { id: 'Gestão: Processos',     label: 'Processos' } ]},
  { id: 'relatorios',    label: 'Relatórios',    icon: 'bar-chart-2', sub: [
    { id: 'Relatórios',            label: 'Relatórios' },
    { id: 'Relatórios: Auditoria', label: 'Auditoria' } ]},
  { id: 'alertas',       label: 'Alertas',       icon: 'bell', sub: [
    { id: 'Alertas', label: 'Acessar' } ]},
  { id: 'configuracoes', label: 'Configurações', icon: 'settings', sub: [
    { id: 'Configurações: Empresa',        label: 'Empresa' },
    { id: 'Gerenciar usuários',            label: 'Usuários e perfis' },
    { id: 'Configurações: Cadastros',      label: 'Insumos, processados, produtos e serviços' },
    { id: 'Configurações: Personalização', label: 'Personalização' },
    { id: 'Configurações: Integrações',    label: 'Integrações' },
    { id: 'Configurações: Etiquetagem',    label: 'Etiquetagem' } ]},
];
const PERM_IDS = PERM_TREE.flatMap(n => n.sub.map(s => s.id));
const _permDoModulo = id => (PERM_TREE.find(n => n.id === id)?.sub || []).map(s => s.id);

// Formato das listas: v 3 = lista explícita atual. v 2 = explícita de antes do
// módulo Desperdício (ver _permsLista). Listas
// antigas (sem v) são lidas por _permsLegado, que dá as permissões novas a
// quem já tinha o acesso equivalente — ninguém perde nada e não depende de
// migração no banco rodar antes do app.
const PERMS_V = 3;
const _PERM_ROLES_GESTOR = ['gerente', 'supervisor'];
const _PERM_ROLES_KDS    = ['gerente', 'supervisor', 'comprador', 'funcionario'];
function _permsLegado(lista, role) {
  const s   = new Set(lista || []);
  const ger = _PERM_ROLES_GESTOR.includes(role);
  const dar = (cond, ids) => { if (cond) ids.forEach(p => s.add(p)); };
  dar(s.has('Vendas'),     _permDoModulo('vendas'));
  dar(s.has('CMV'),        _permDoModulo('cmv'));
  dar(s.has('Compras'),    ['Compras: Cotação', 'Compras: Recebimento']);
  // a página de Auditoria (#auditoria) era aberta por gestor/supervisor mesmo sem Relatórios
  dar(s.has('Relatórios') || ger, ['Relatórios: Auditoria']);
  if (s.has('RH')) { s.delete('RH'); dar(true, _permDoModulo('rh')); }
  // Regras que antes eram só pelo perfil (gestor/supervisor)
  dar(ger, ['Estoque: Aprovar contagens', 'Desperdício: Excluir lançamentos']);
  dar(_PERM_ROLES_KDS.includes(role), ['KDS: Pizzaiolo', 'KDS: Finalização', 'KDS: Pedido']);
  dar(ger, ['KDS: Desempenho', 'KDS: Configurar tempos', 'KDS: Pedido interno', 'KDS: Pizza de outra pessoa']);
  // Interruptores que não valiam nada passam a refletir a regra antiga
  if (s.has('Checklist') && !ger) { s.delete('Checklist'); s.add('Checklist Meu'); }
  if (ger && (s.has('Checklist Meu') || s.has('Checklist'))) s.add('Checklist');
  if (ger) s.add('Aprovação de compras'); else s.delete('Aprovação de compras');
  // Configurações: um acesso só vira um por seção (Usuários e Fornecedores ficavam dentro dela)
  const cfg = s.has('Configurações');
  s.delete('Configurações');
  ['Gerenciar usuários', 'Fornecedores'].forEach(p => s.delete(p));
  dar(cfg, [..._permDoModulo('configuracoes'), 'Fornecedores']);
  return [...s];
}
// Lista salva → permissões efetivas. Desperdício (27/12/2026) é de todo o time;
// a Análise, com valores, nasce só para gestor e supervisor. Depois de salvo em
// Configurações (v 3), vale o que estiver marcado lá.
function _permsLista(lista, v, role) {
  if (v === PERMS_V) return lista;
  const s = new Set(v === 2 ? lista : _permsLegado(lista, role));
  s.add('Desperdício');
  if (_PERM_ROLES_GESTOR.includes(role)) s.add('Desperdício: Análise');
  return [...s];
}
const _PERMS_TODAS  = [...PERM_IDS];
const _PERMS_GESTOR_FORA = ['Gerenciar usuários', 'Configurações: Empresa', 'Configurações: Cadastros',
  'Configurações: Personalização', 'Configurações: Integrações', 'Configurações: Etiquetagem', 'Estoque: Atender requisições'];

let PERMS = {
  gerente: {
    label: 'Gestor', icon: 'crown', color: '#6B21D4', bg: '#EDE9FE', mutavel: false, v: PERMS_V,
    perms: [..._PERMS_TODAS],
  },
  supervisor: {
    label: 'Supervisor', icon: 'key', color: '#D97706', bg: '#FEF3C7', mutavel: true, v: PERMS_V,
    perms: _PERMS_TODAS.filter(p => !_PERMS_GESTOR_FORA.includes(p) && p !== 'Fornecedores'),
  },
  comprador: {
    label: 'Comprador', icon: 'shopping-cart', color: '#16A34A', bg: '#DCFCE7', mutavel: true, v: PERMS_V,
    perms: [
      'Ver Dashboard','Omnichannel',
      'Estoque','Estoque: Contagem Diária','Estoque: Contagem Semanal','Estoque: Movimentações',
      'Pré-produção','Previsão',
      'Desperdício',
      'Compras','Compras: Cotação','Compras: Recebimento',
      'Fornecedores',
      'Checklist Meu',
      'Inventário','Alertas',
      'Etiquetagem','Etiquetagem: Produção',
      'KDS: Pizzaiolo','KDS: Finalização','KDS: Pedido',
    ]
  },
  funcionario: {
    label: 'Funcionário', icon: 'user', color: '#3B82F6', bg: '#EFF6FF', mutavel: true, v: PERMS_V,
    perms: ['Ver Dashboard','Omnichannel','Desperdício','Checklist Meu','Etiquetagem','KDS: Pizzaiolo','KDS: Finalização','KDS: Pedido']
  },
};
(function() {
  const s = db._get('vtp_perms', null);
  if (!s) return;
  Object.keys(s).forEach(k => {
    if (PERMS[k]) {
      if (s[k].perms) { PERMS[k].perms = s[k].perms; PERMS[k].v = s[k].v; }
      if (PERMS[k].mutavel !== false && s[k].label) PERMS[k].label = s[k].label;
    } else if (s[k]?.label && s[k]?.perms) {
      PERMS[k] = {
        label:   s[k].label,
        icon:    s[k].icon  || 'user',
        color:   s[k].color || 'var(--muted)',
        bg:      s[k].bg    || 'var(--surface2)',
        mutavel: true,
        perms:   s[k].perms,
        v:       s[k].v,
      };
    }
  });
})();
// Módulo CMV (19/10/2026): quem já tinha Vendas ganha CMV uma vez — sem
// isso, os perfis salvos (que substituem o padrão) ficariam sem o módulo.
(function() {
  const cfg = db._get('vtp_config', {}) || {};
  if (cfg.permCmvMigrado) return;
  let mudou = false;
  Object.values(PERMS).forEach(p => { if (p.perms?.includes('Vendas') && !p.perms.includes('CMV')) { p.perms.push('CMV'); mudou = true; } });
  cfg.permCmvMigrado = true;
  db._set('vtp_config', cfg);
  if (mudou) setTimeout(() => typeof savePerms === 'function' && savePerms(), 0);
})();
// Módulo Gestão (05/11/2026): os perfis salvos substituem o padrão, então
// Gestor e Supervisor ganham 'Gestão' uma vez; gestores com permissões
// individuais também. Depois disso, quem tem acesso é decidido em Configurações.
(function() {
  const cfg = db._get('vtp_config', {}) || {};
  if (cfg.permGestaoMigrado) return;
  let mudouPerfis = false, mudouUsers = false;
  ['gerente', 'supervisor'].forEach(k => {
    const p = PERMS[k];
    if (p?.perms && !p.perms.includes('Gestão')) { p.perms.push('Gestão'); mudouPerfis = true; }
  });
  (users || []).forEach(u => {
    if (u.role === 'gerente' && Array.isArray(u.perms) && !u.perms.includes('Gestão')) { u.perms.push('Gestão'); mudouUsers = true; }
  });
  cfg.permGestaoMigrado = true;
  db._set('vtp_config', cfg);
  if (mudouPerfis) setTimeout(() => typeof savePerms === 'function' && savePerms(), 0);
  if (mudouUsers)  setTimeout(() => typeof saveU === 'function' && saveU(), 0);
})();
// Pré-produção / requisição (15/11/2026): os perfis salvos substituem o
// padrão, então ganham uma vez as permissões novas — atender requisição só o
// Gestor; criar ordens Gestor e Supervisor. Depois disso vale o que estiver em
// Configurações › Usuários › Perfis.
(function() {
  const cfg = db._get('vtp_config', {}) || {};
  if (cfg.permPreProdMigrado) return;
  let mudouPerfis = false, mudouUsers = false;
  const dar = (lista, perm) => { if (Array.isArray(lista) && !lista.includes(perm)) { lista.push(perm); return true; } return false; };
  if (dar(PERMS.gerente?.perms, 'Estoque: Atender requisições')) mudouPerfis = true;
  ['gerente', 'supervisor'].forEach(k => { if (PERMS[k]?.perms?.includes('Pré-produção') && dar(PERMS[k].perms, 'Pré-produção: Criar ordens')) mudouPerfis = true; });
  (users || []).forEach(u => {
    if (u.role !== 'gerente' || !Array.isArray(u.perms)) return;
    if (dar(u.perms, 'Estoque: Atender requisições')) mudouUsers = true;
    if (u.perms.includes('Pré-produção') && dar(u.perms, 'Pré-produção: Criar ordens')) mudouUsers = true;
  });
  cfg.permPreProdMigrado = true;
  db._set('vtp_config', cfg);
  if (mudouPerfis) setTimeout(() => typeof savePerms === 'function' && savePerms(), 0);
  if (mudouUsers)  setTimeout(() => typeof saveU === 'function' && saveU(), 0);
})();
// Gestão por aba (07/11/2026): a conversão de 'Gestão' para as três abas foi
// feita direto no banco (migration 20261107220000), não aqui no carregamento.
const savePerms = () => db._set('vtp_perms',
  Object.fromEntries(Object.entries(PERMS).map(([k, v]) => [k, {
    label: v.label, icon: v.icon, color: v.color, bg: v.bg, mutavel: v.mutavel, perms: v.perms, v: v.v,
  }]))
);

// Retorna permissões do usuário: usa override individual se existir, senão as do perfil
// (listas de formato antigo passam por _permsLista)
function getUserPerms(user) {
  if (user?.perms && Array.isArray(user.perms))
    return _permsLista(user.perms, user.permsV, user.role);
  return getPerfilPerms(user?.role);
}
function getPerfilPerms(role) {
  const p = PERMS[role];
  if (!p?.perms) return [];
  return _permsLista(p.perms, p.v, role);
}

// ══════════════════════════════════════════════════════════════
// HELPERS DE LISTA
// ══════════════════════════════════════════════════════════════
function novaLista(itemsCarrinho) {
  const user = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
  const id   = nextLid++;
  const lista = {
    id,
    codigo:        'LC' + String(id).padStart(4, '0'),
    dataCriacao:   new Date().toISOString(),
    criadoPor:     user?.name || 'Sistema',
    etapa:         1, // 1=Lista, 2=AprovPré, 3=Cotação, 4=AprovFinal, 5=OC, 6=Recebimento
    tipo:          'insumos',  // insumos|embalagens|limpeza|descart|uniformes|marketing|manutencao|equip|servicos|outros
    status:        'montagem', // montagem|cotacao|cotacao_encerrada|aguard_aprovacao|aprovada|reprovada|ordem_criada|recebimento|concluida
    valorEstimado: 0,
    valorAprovado: 0,
    valorFinal:    0,
    prazoCotacao:  null,
    observacoes:   '',
    dataConclusao: null,
    itens:         itemsCarrinho.map((ci, idx) => {
      const item = items.find(i => i.id === ci.itemId);
      return {
        id:                  idx + 1,
        itemId:              ci.itemId,
        nome:                item?.name || ci.nome || '',
        categoria:           item?.cat  || ci.cat  || '',
        unidade:             item?.unit || ci.unit || 'un',
        qtdSugerida:         ci.qtdSugerida || 0,
        qtdSelecionada:      ci.qty,
        qtdAprovada:         null,
        qtdComprada:         null,
        qtdRecebida:         null,
        estoqueAtual:        item?.qty || 0,
        estoqueMinimo:       item?.min || 0,
        estoqueIdeal:        item?.ideal || 0,
        origem:              ci.origem || 'estoque',
        tipoCompra:          'fornecedor', // fornecedor|supermercado
        fornecedorId:        item?.supId || null,
        localCompra:         '',
        diaCompra:           '',
        responsavelCompra:   '',
        precoUnitEstimado:   item?.cost || 0,
        precoUnitFinal:      null,
        valorTotal:          0,
        statusItem:          'pendente',
        observacoes:         ci.obs || '',
        aprovado:            null,
        comentarioAprovador: '',
        conferido:           false,
        divergencia:         false,
        comentarioConferencia: '',
      };
    }),
    cotacoes:      [],
    ordens:        [],
  };
  // Calcula estimativa inicial
  lista.valorEstimado = lista.itens.reduce((s, i) => s + i.qtdSelecionada * i.precoUnitEstimado, 0);
  listas.push(lista);
  saveListas();
  return lista;
}

function getLista(id) {
  return listas.find(l => l.id === id) || null;
}

function getListaAtiva() {
  return listas.filter(l => l.status !== 'concluida').sort((a,b) => b.id - a.id)[0] || null;
}

const TIPOS_LISTA = {
  insumos:    { label: 'Insumos de Produção',    icon: 'package',         color: 'var(--purple)',     bg: 'var(--purple-xlight)' },
  embalagens: { label: 'Embalagens',             icon: 'box',             color: 'var(--orange-dark)',bg: 'var(--orange-light)'  },
  limpeza:    { label: 'Limpeza e Higiene',       icon: 'sparkles',        color: 'var(--green)',      bg: 'var(--green-light)'   },
  descart:    { label: 'Descartáveis / Copa',     icon: 'coffee',          color: 'var(--muted)',      bg: 'var(--surface2)'      },
  uniformes:  { label: 'Uniformes e EPI',         icon: 'shirt',           color: 'var(--muted)',      bg: 'var(--surface2)'      },
  marketing:  { label: 'Marketing e Gráfico',     icon: 'printer',         color: 'var(--purple)',     bg: 'var(--purple-xlight)' },
  manutencao: { label: 'Manutenção e Serviços',   icon: 'wrench',          color: 'var(--red)',        bg: 'var(--red-light)'     },
  equip:      { label: 'Equipamentos',            icon: 'monitor-check',   color: 'var(--yellow)',     bg: 'var(--yellow-light)'  },
  servicos:   { label: 'Serviços Terceirizados',  icon: 'briefcase',       color: 'var(--muted)',      bg: 'var(--surface2)'      },
  outros:     { label: 'Outros',                  icon: 'more-horizontal', color: 'var(--muted)',      bg: 'var(--surface2)'      },
};
(function() {
  const s = db._get('vtp_tipos_lista', null);
  if (s) Object.keys(TIPOS_LISTA).forEach(k => { if (s[k]) Object.assign(TIPOS_LISTA[k], s[k]); });
})();
const saveTiposLista = () => db._set('vtp_tipos_lista', TIPOS_LISTA);

// ══════════════════════════════════════════════════════════════
// INVENTÁRIO — Localizações e Categorias de ativo
// ══════════════════════════════════════════════════════════════

let inventarioLocs = db._get('vtp_inv_locs', null) || [
  { id:'cozinha_fin',  label:'Cozinha Finalização' },
  { id:'cozinha_prod', label:'Cozinha Produção'    },
  { id:'escritorio',   label:'Escritório'           },
  { id:'atendimento',  label:'Atendimento'          },
  { id:'delivery',     label:'Delivery'             },
  { id:'estoque_coz',  label:'Estoque Cozinha'      },
  { id:'corredor',     label:'Corredor'             },
  { id:'quintal',      label:'Quintal'              },
];
const saveInventarioLocs = () => db._set('vtp_inv_locs', inventarioLocs);

// Locais servem ao Inventário (ativos) e ao Estoque (insumos). `estoque:false`
// tira o local da contagem de insumos (ex.: Escritório). Sem a flag = guarda
// insumos — cadastros antigos não precisam ser migrados.
const estLocalGuardaInsumos = l => l && l.estoque !== false;
const estLocaisEstoque = () => inventarioLocs.filter(estLocalGuardaInsumos);
const estLocalLabel = id => id === '_sem_local' ? 'Sem local' : id === 'loja' ? 'Vai Ter Pizza' : (inventarioLocs.find(l => l.id === id)?.label || id || '—');


let inventarioCats = db._get('vtp_inv_cats', null) || {
  equipamento: { label:'Equipamento', icon:'settings',   color:'var(--orange-dark)', bg:'var(--orange-light)',  _builtin:true },
  estrutura:   { label:'Estrutura',   icon:'building-2', color:'var(--yellow)',      bg:'var(--yellow-light)',  _builtin:true },
  mobiliario:  { label:'Mobiliário',  icon:'layers',     color:'var(--purple)',      bg:'var(--purple-xlight)', _builtin:true },
  eletronico:  { label:'Eletrônico',  icon:'monitor',    color:'var(--purple)',      bg:'var(--purple-xlight)', _builtin:true },
  utensilio:   { label:'Utensílio',   icon:'utensils',   color:'var(--green)',       bg:'var(--green-light)',   _builtin:true },
};
const saveInventarioCats = () => db._set('vtp_inv_cats', inventarioCats);

// ══════════════════════════════════════════════════════════════
// MANUTENÇÃO — Categorias e Grupos/Setores
// ══════════════════════════════════════════════════════════════

let manutCats = db._get('vtp_manut_cats_cfg', null) || {
  limpeza:      { label:'Limpeza',      icon:'sparkles',        color:'var(--green)',       bg:'var(--green-light)',   _builtin:true },
  eletrica:     { label:'Elétrica',     icon:'zap',             color:'var(--yellow)',      bg:'var(--yellow-light)',  _builtin:true },
  hidraulica:   { label:'Hidráulica',   icon:'droplets',        color:'var(--purple)',      bg:'var(--purple-xlight)', _builtin:true },
  refrigeracao: { label:'Refrigeração', icon:'thermometer',     color:'var(--purple)',      bg:'var(--purple-xlight)', _builtin:true },
  equipamento:  { label:'Equipamento',  icon:'wrench',          color:'var(--orange-dark)', bg:'var(--orange-light)',  _builtin:true },
  pragas:       { label:'Pragas',       icon:'shield',          color:'var(--red)',         bg:'var(--red-light)',     _builtin:true },
  documento:    { label:'Doc / Alvará', icon:'file-text',       color:'var(--muted)',       bg:'var(--surface2)',      _builtin:true },
  estrutura:    { label:'Estrutura',    icon:'hammer',          color:'var(--orange-dark)', bg:'var(--orange-light)',  _builtin:true },
  outros:       { label:'Outros',       icon:'more-horizontal', color:'var(--muted)',       bg:'var(--surface2)',      _builtin:true },
};
const saveManutCats = () => db._set('vtp_manut_cats_cfg', manutCats);

let manutGrupos = db._get('vtp_manut_grupos', null) || {
  producao_quente: { label:'Produção Quente',            icon:'flame',       color:'var(--red)',         bg:'var(--red-light)',     _builtin:true },
  refrigeracao:    { label:'Refrigeração e Conservação', icon:'thermometer', color:'var(--purple)',      bg:'var(--purple-xlight)', _builtin:true },
  climatizacao:    { label:'Climatização e Exaustão',    icon:'wind',        color:'var(--muted)',       bg:'var(--surface2)',      _builtin:true },
  preparacao:      { label:'Preparação e Processamento', icon:'settings',    color:'var(--orange-dark)', bg:'var(--orange-light)',  _builtin:true },
  utensilios:      { label:'Utensílios Operacionais',    icon:'utensils',    color:'var(--green)',       bg:'var(--green-light)',   _builtin:true },
  infraestrutura:  { label:'Infraestrutura / Instalações', icon:'building-2', color:'var(--yellow)',    bg:'var(--yellow-light)',  _builtin:true },
  tecnologia:      { label:'Tecnologia e Atendimento',   icon:'monitor',     color:'var(--purple)',      bg:'var(--purple-xlight)', _builtin:true },
  delivery:        { label:'Delivery e Logística',       icon:'truck',       color:'var(--orange-dark)', bg:'var(--orange-light)',  _builtin:true },
};
const saveManutGrupos = () => db._set('vtp_manut_grupos', manutGrupos);

// ══════════════════════════════════════════════════════════════
// CHECKLIST — Turnos
// ══════════════════════════════════════════════════════════════

let checklistTurnos = db._get('vtp_ck_turnos', null) || [
  { id:'abertura',   label:'Abertura'   },
  { id:'producao',   label:'Produção'   },
  { id:'operacao',   label:'Operação'   },
  { id:'fechamento', label:'Fechamento' },
  { id:'diario',     label:'Diário'     },
  { id:'turno',      label:'Turno'      },
];
const saveChecklistTurnos = () => db._set('vtp_ck_turnos', checklistTurnos);

// ══════════════════════════════════════════════════════════════
// AUDIT LOG
// ══════════════════════════════════════════════════════════════
let auditLog = db._get('vtp_auditlog', []);
const saveAuditLog = () => db._set('vtp_auditlog', auditLog);

function logAudit(acao, detalhe, modulo) {
  try {
    const u = typeof getCurrentUser === 'function' ? getCurrentUser() : null;
    auditLog.push({
      id: crypto.randomUUID(),
      user_id:   u ? u.id   : null,
      user_name: u ? u.name : 'Sistema',
      user_role: u ? u.role : '',
      acao:    acao    || '',
      modulo:  modulo  || '',
      detalhe: detalhe || '',
      created_at: new Date().toISOString(),
    });
    if (auditLog.length > 3000) auditLog = auditLog.slice(-3000);
    saveAuditLog();
  } catch(e) {}
}

const STATUS_ETAPA = {
  montagem:              { label: 'Em montagem',           color: 'var(--muted)',        bg: 'var(--surface2)'      },
  aguard_aprov_pre:      { label: 'Aguard. pré-aprovação', color: 'var(--yellow)',       bg: 'var(--yellow-light)'  },
  aprov_pre_reprovada:   { label: 'Pré-aprov. reprovada',  color: 'var(--red)',          bg: 'var(--red-light)'     },
  cotacao:               { label: 'Em cotação',            color: 'var(--purple)',       bg: 'var(--purple-xlight)' },
  cotacao_encerrada:     { label: 'Cotação encerrada',     color: 'var(--orange-dark)',  bg: 'var(--orange-light)'  },
  aguard_aprov_final:    { label: 'Aguard. aprov. final',  color: 'var(--yellow)',       bg: 'var(--yellow-light)'  },
  aprov_final_reprovada: { label: 'Aprov. final reprovada',color: 'var(--red)',          bg: 'var(--red-light)'     },
  ordem_criada:          { label: 'Ordem de compra',       color: 'var(--purple)',       bg: 'var(--purple-xlight)' },
  recebimento:           { label: 'Em recebimento',        color: 'var(--yellow)',       bg: 'var(--yellow-light)'  },
  concluida:             { label: 'Concluída',             color: 'var(--green)',        bg: 'var(--green-light)'   },
};

// ══════════════════════════════════════════════════════════════
// REALTIME — mapeia chave kv_store → variável global
// Chamado por db.js quando chega um UPDATE via Supabase Realtime.
// Funciona para vars de data.js e também de outros módulos (checklist,
// manutencao, inventario, desperdicio) — todas são let globais no
// mesmo escopo de página (classic scripts compartilham o escopo).
// ══════════════════════════════════════════════════════════════
window._vtpSetGlobal = function(key, val) {
  /* eslint-disable no-global-assign */
  switch (key) {
    // data.js
    case 'vtp_items':          items = val;              break;
    case 'vtp_suppliers':      suppliers = val;          break;
    case 'vtp_users':          users = val;              break;
    case 'vtp_ordens':         ordens = val;             break;
    case 'vtp_listas':         listas = val;             break;
    case 'vtp_cycle_history':  cycleHistory = val;       break;
    case 'vtp_price_history':  priceHistory = val;       break;
    case 'vtp_forn_memoria':   fornMemoria = val;        break;
    case 'vtp_carrinho':       _carrinho = val;          break;
    case 'vtp_prestadores':    prestadores = val;        break;
    case 'vtp_terceirizados':  terceirizados = val;      break;
    case 'vtp_emp_terceir':    TERCEIR_FUNCOES = val;   break;
    case 'vtp_funcionarios':   funcionarios = val;       break;
    case 'vtp_emp_cargos':     FUNC_CARGOS = val;       break;
    case 'vtp_emp_tipos_desp': TIPOS_DESPERDICIO = val; break;
    case 'vtp_emp_cat_insumo': CATEGORIAS_INSUMO = val; break;
    case 'vtp_emp_ausencias':  TIPOS_AUSENCIA = val;    break;
    case 'vtp_rh_escalas':     rhEscalas = val;         break;
    case 'vtp_rh_presencas':   rhPresencas = val;       break;
    case 'vtp_rh_horasextras': rhHorasExtras = val;     break;
    case 'vtp_rh_materiais':   rhMateriais = val;       break;
    case 'vtp_rh_periodos':    rhPeriodos = val;        break;
    case 'vtp_rh_config':      rhConfig = val;          break;
    case 'vtp_rh_diaristas':   rhDiaristas = val;       break;
    case 'vtp_rh_avaliacoes':  rhAvaliacoes = val;      break;
    case 'vtp_sabores':        sabores = val;           break;
    case 'vtp_produtos':       produtos = val;          break;
    case 'vtp_produtos_pizza': produtosPizza = val;     break;
    case 'vtp_opcoes':         opcoes = val;            break;
    case 'vtp_inv_locs':       inventarioLocs = val;    break;
    case 'vtp_inv_cats':       inventarioCats = val;    break;
    case 'vtp_manut_cats_cfg': manutCats = val;         break;
    case 'vtp_manut_grupos':   manutGrupos = val;       break;
    case 'vtp_ck_turnos':      checklistTurnos = val;   break;
    case 'vtp_auditlog':       auditLog = val;          break;
    // manutencao.js
    case 'vtp_manut_itens':    if (typeof manutItens   !== 'undefined') manutItens   = val; break;
    case 'vtp_manut_equip':    if (typeof manutEquip   !== 'undefined') manutEquip   = val; break;
    case 'vtp_manut_log':      if (typeof manutLog     !== 'undefined') manutLog     = val; break;
    // inventario.js
    case 'vtp_contagens_inv':  if (typeof contagensInv !== 'undefined') contagensInv = val; break;
    case 'vtp_inv_baixas':     if (typeof _invBaixas   !== 'undefined') _invBaixas   = val; break;
    // desperdicio.js
    case 'vtp_desperdicios':   if (typeof desperdicios !== 'undefined') desperdicios = val; break;
    // listas guardadas em variável no carregamento (sem isto ficavam velhas)
    case 'vtp_alertas':        if (typeof alertas !== 'undefined') alertas = val; break;
    case 'vtp_planejamentos':  if (typeof planejamentos !== 'undefined') planejamentos = val; break;
    case 'vtp_prev_exclusoes': if (typeof exclusoesPrev !== 'undefined') exclusoesPrev = val; break;
    case 'vtp_prev_ajustes':   if (typeof _ajustesPorData !== 'undefined') _ajustesPorData = val; break;
    case 'vtp_prev_fatores':   if (typeof _fatoresPorData !== 'undefined') _fatoresPorData = val; break;
    default: return false;     // a memória deste aparelho não foi atualizada (db.js não avança a base)
  }
  // Próximo número livre acompanha a lista atual (um aparelho com contador
  // velho dava a um cadastro novo o número de outro já existente)
  const _prox = (arr, atual) => Math.max(atual, ...(Array.isArray(arr) ? arr : []).map(x => (typeof x?.id === 'number' ? x.id : 0) + 1));
  if (key === 'vtp_items')     nextIid = _prox(items, nextIid);
  if (key === 'vtp_suppliers') nextSid = _prox(suppliers, nextSid);
  if (key === 'vtp_users')     nextUid = _prox(users, nextUid);
  if (key === 'vtp_listas')    nextLid = _prox(listas, nextLid);
  return true;
};
