/**
 * VTP Compras — Vai Ter Pizza!
 * kds.js — KDS (Kitchen Display): núcleo + KDS Pizzaiolo
 *   (KDS Finalização em kds-finalizacao.js; KDS Pedido e Desempenho em kds-pedido.js)
 *
 * O CW controla o PEDIDO; o KDS controla cada PIZZA (ver migration
 * 20261028120000_kds_base.sql). Fluxo do pizzaiolo:
 *   Aguardando → (▶ + confirma) Em preparo → (Finalizar montagem) Finalização
 * Quem confirmar primeiro fica com a pizza, e cada pizzaiolo monta uma por
 * vez — as duas regras são garantidas no banco (kds_iniciar).
 *
 * As pizzas de cada pedido saem do mesmo motor do CMV (vendas.js →
 * _vInterpretarItem): pizza grande = 2 meias, pequena = 1 meia; bebida e
 * combo não aparecem na cozinha. O primeiro tablet que vê o pedido grava as
 * pizzas (kds_gerar_pizzas, idempotente).
 *
 * Só entra quem tem login na plataforma: o operador é o usuário logado no
 * app (kds_entrar_usuario abre a jornada). Cada tablet guarda no
 * localStorage a tela escolhida e a jornada aberta. Atualiza por realtime (kds_pizzas, kds_pedidos,
 * cw_pedidos), com uma recarga a cada 20 s de rede de segurança.
 */

// Status do CW em que o pedido ainda está na cozinha (aceite automático:
// waiting_confirmation dura segundos, mas já entra na fila).
// Só pedido PAGO vai para a cozinha. Pix/cartão online fica em "aguardando
// pagamento" até cair; se expirar, o CW cancela e o pedido nunca entra no KDS.
const KDS_CW_ATIVOS = ['waiting_confirmation', 'confirmed', 'scheduled_confirmed'];
const KDS_CW_PAGAMENTO = ['pending_payment', 'pending_online_payment'];
const KDS_CW_CAMPOS = 'id,display_id,status,order_type,order_timing,sales_channel,external_display_id,customer_id,customer_name,items,observation,schedule,cw_created_at,total,status_timestamps,estimated_time,delivered_by,customer_phone,delivery_address,payments,delivery_fee,service_fee,additional_fee,discounts';
const KDS_JANELA_H  = 14; // pedidos criados nas últimas X horas (um turno com folga)

// Foto de cada sabor (assets/sabores/*.webp) pelo id da Opção cadastrada.
// Sabor sem foto mostra um disco com o nome.
const KDS_FOTOS = {
  1: 'mussarela', 2: 'milho', 3: 'marguerita', 4: 'mista', 5: 'calabresa', 6: 'frango-caipira',
  7: 'lombinho', 8: 'americana', 9: 'catupirella', 10: 'frango-com-requeijao', 11: '4-queijos',
  12: 'lombinho-com-requeijao', 13: 'portuguesa', 14: 'frango-bacon', 15: 'carne-de-sol-na-nata',
  16: 'file-gorgonzola', 17: 'nordestina', 19: 'file-ao-alho', 21: 'costelinha-bbq', 24: 'cartola',
  25: 'ninho-com-nutella', 26: 'romeu-e-julieta', 27: 'brigadeiro-chocolate', 29: 'nutella',
  30: 'banana-nevada', 32: 'cheesecake-morango',
};

// Ícones cheios, como no mockup (os do icons.js são de traço)
const KDS_SVG = {
  home:    '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M12 2.6 1.8 11.4a1 1 0 0 0 1.3 1.5L4 12.1V21a1 1 0 0 0 1 1h5v-6h4v6h5a1 1 0 0 0 1-1v-8.9l.9.8a1 1 0 0 0 1.3-1.5Z"/></svg>',
  gear:    '<svg viewBox="0 0 24 24" width="26" height="26" fill="currentColor"><path d="M19.4 13a7.6 7.6 0 0 0 0-2l2.1-1.6-2-3.5-2.5 1a7.4 7.4 0 0 0-1.7-1l-.4-2.6h-4l-.4 2.7a7.4 7.4 0 0 0-1.7 1l-2.5-1-2 3.4L4.6 11a7.6 7.6 0 0 0 0 2l-2.1 1.6 2 3.5 2.5-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.7c.6-.2 1.2-.6 1.7-1l2.5 1 2-3.4ZM12 15.5a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Z"/></svg>',
  user:    '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><circle cx="12" cy="7.5" r="4.5"/><path d="M3 21c0-4.4 4-7 9-7s9 2.6 9 7Z"/></svg>',
  capacete:'<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path fill-rule="evenodd" d="M4.9 20C3.8 20 3 19.1 3 18v-5.4C3 7.4 7.2 3.2 12.4 3.2 17.2 3.2 21 7 21 11.8v2.9c0 .5-.1 1-.4 1.4l-1.9 2.9c-.4.6-1.1 1-1.8 1Zm7.9-11.3h7.5c.4 1 .7 2 .7 3.1v1.6h-8.2a2.35 2.35 0 0 1 0-4.7ZM6.3 8.6a7.7 7.7 0 0 1 4.6-3.3l.3 1a6.7 6.7 0 0 0-4 2.9Z"/></svg>',
  correndo:'<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><circle cx="14.5" cy="3.8" r="2.1"/><path d="m10.4 7.2 3.6-.7c.7-.1 1.3.2 1.6.8l1.2 2.4 2.4.8a1 1 0 0 1-.6 1.9l-2.8-.9a1 1 0 0 1-.6-.5l-.6-1.2-1.3 3.4 2.4 2.1c.2.2.3.4.3.7l.4 4.6a1 1 0 0 1-2 .2l-.4-4.2-2.6-2.2-1.5 3.5a1 1 0 0 1-.7.6l-4.1 1a1 1 0 0 1-.5-1.9l3.6-.9 2.6-6.2-1.6.3-1.5 2.4a1 1 0 0 1-1.7-1l1.8-2.8c.2-.3.5-.5.7-.5Z"/></svg>',
  mesa:    '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3 6h18v3H3zM5 9h2v11H5zm12 0h2v11h-2z"/></svg>',
  play:    '<svg viewBox="0 0 24 24" width="30" height="30" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.9l10.4-6.5a1 1 0 0 0 0-1.8L9.5 4.6A1 1 0 0 0 8 5.5Z"/></svg>',
  relogio: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 6.5V12l4 4"/></svg>',
  check:   '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  pizza:   '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#F5A800" stroke-width="1.8" stroke-linejoin="round"><path d="M12 21 3.2 6.6a14 14 0 0 1 17.6 0Z"/><path d="M4.7 9a11 11 0 0 1 14.6 0"/><circle cx="10" cy="11.5" r="1.2" fill="#F5A800"/><circle cx="13.5" cy="14.5" r="1.1" fill="#F5A800"/></svg>',
  cronometro:'<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#F5A800" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="13.5" r="7.5"/><path d="M12 9.5v4l2.5 2M10 2.5h4M18.5 6l1.5-1.5"/></svg>',
  chapeu:  '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="#F5A800" stroke-width="1.8" stroke-linejoin="round"><path d="M7 14.5v5h10v-5M7 14.5A4.5 4.5 0 1 1 8.5 6a4.5 4.5 0 0 1 7 0 4.5 4.5 0 1 1 1.5 8.5Z"/></svg>',
  x:       '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  casa:    '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3 9.5h18v3.5H3zM4.5 13h15v8h-15z"/><path fill="#fff" d="M11 9.5h2V21h-2z"/><path d="M12 9.5C10.5 5.5 6.5 5 6.5 7.3S10 9.5 12 9.5c2 0 5.5-.2 5.5-2.2S13.5 5.5 12 9.5Z"/></svg>',
  copo:    '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><path d="M6 3h12l-1.6 17.2a2 2 0 0 1-2 1.8H9.6a2 2 0 0 1-2-1.8Zm2.2 5 .3 3h7l.3-3Z"/></svg>',
  filtro:  '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M3 4h18l-7 8.5V20l-4-2v-5.5Z"/></svg>',
  borracha:'<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="m14.5 3.5 6 6-9 9H6l-3-3Zm-8 12 2 2h2l1.2-1.2-4-4L5.5 14Z"/><path d="M11 20h10v1.5H11z"/></svg>',
  seta:    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="m6 15 6-6 6 6"/></svg>',
  estrela: '<svg viewBox="0 0 24 24" width="12" height="12" fill="currentColor"><path d="m12 2.5 2.9 6 6.6.8-4.9 4.5 1.3 6.6L12 17l-5.9 3.4 1.3-6.6-4.9-4.5 6.6-.8Z"/></svg>',
};

let _kdsSb = null;
function _kdsDb() { return _kdsSb || (_kdsSb = window._vtpSb || supabase.createClient(VTP_SUPABASE_URL, VTP_SUPABASE_KEY)); }

const _kds = {
  tela: null,          // 'pizzaiolo' | 'finalizacao' | 'pedido' | 'desempenho'
  sessao: null,        // { usuario_id, operador_id, nome, jornada_id, posto }
  operadores: [],
  cw: new Map(),       // cw_pedidos.id → pedido
  pedidos: new Map(),  // kds_pedidos.id → pedido do KDS
  pizzas: new Map(),   // kds_pizzas.id → pizza
  novos: new Set(),    // cw_pedidos.id de cliente no 1º pedido
  perf: null,          // { feitas, mediaSeg, totalSeg }
  modal: null,         // { tipo, pizzaId, meia, ... }
  carregou: false, carregando: false, recarregar: false,
  canal: null, tick: null, poll: null, debounce: null,
};

// ── Utilidades ─────────────────────────────────────────────────

function _kdsLs(chave, valor) {
  try {
    if (valor === undefined) return JSON.parse(localStorage.getItem(chave) || 'null');
    if (valor === null) localStorage.removeItem(chave); else localStorage.setItem(chave, JSON.stringify(valor));
  } catch (_) { return null; }
}
function _kdsEsc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function _kdsCfg() { return { metaPreparo: 20, metaEntrega: 40, metaFila: 5, metaMontagem: 3, metaEspera: 5, ...((typeof getConfig === 'function' && getConfig().kds) || {}) }; }
// Sub-permissões do KDS (Configurações › Usuários › KDS)
const _KDS_PERM_TELA = { pizzaiolo: 'KDS: Pizzaiolo', finalizacao: 'KDS: Finalização', pedido: 'KDS: Pedido', desempenho: 'KDS: Desempenho' };
const _kdsPode     = perm => typeof temPerm === 'function' && temPerm('KDS: ' + perm);
const _kdsPodeTela = t => typeof temPerm === 'function' && temPerm(_KDS_PERM_TELA[t]);
function _kdsDispositivo() {
  let id = _kdsLs('vtp_kds_dispositivo');
  if (!id) { id = 'tab-' + Math.random().toString(36).slice(2, 8); _kdsLs('vtp_kds_dispositivo', id); }
  return id;
}
function _kdsPad(n) { return String(n).padStart(2, '0'); }
function _kdsMmSs(seg) {
  seg = Math.max(0, Math.floor(seg));
  const h = Math.floor(seg / 3600), m = Math.floor(seg % 3600 / 60), s = seg % 60;
  return h ? `${h}:${_kdsPad(m)}:${_kdsPad(s)}` : `${_kdsPad(m)}:${_kdsPad(s)}`;
}
function _kdsSeg(de, ate) { return de ? ((ate ? new Date(ate) : new Date()) - new Date(de)) / 1000 : 0; }
// Início do turno de hoje: a loja vira a meia-noite, então "hoje" começa às 6h.
function _kdsInicioTurno() {
  const d = new Date(); if (d.getHours() < 6) d.setDate(d.getDate() - 1);
  d.setHours(6, 0, 0, 0); return d;
}
function _kdsNomeSabor(nome) {
  return String(nome || '').replace(/^\s*1\/2\s*/i, '').split('|')[0].trim()
    .replace(/^./, c => c.toUpperCase());
}
function _kdsFrase(s) { const t = String(s || '').toLowerCase(); return t.charAt(0).toUpperCase() + t.slice(1); }
function _kdsAviso(msg, tipo = 'ok') { typeof toast === 'function' ? toast(msg, tipo) : alert(msg); }

const KDS_MODAIS = {};  // tipo → (modal, pizza, pedido) => html — preenchido pelas outras telas
const KDS_TITULOS = { pizzaiolo: 'KDS Pizzaiolo', finalizacao: 'KDS Finalização', pedido: 'KDS Pedido', desempenho: 'Desempenho' };

function _kdsCancelado(cw) { return ['canceled', 'canceling'].includes(cw?.status); }
// Ainda esperando o pagamento, ou cancelado sem nunca ter sido pago (ex.: Pix
// expirou): a cozinha nunca viu esse pedido — fica fora de tudo no KDS.
function _kdsSemPagamento(cw) {
  if (!cw || cw.interno) return false;
  if (KDS_CW_PAGAMENTO.includes(cw.status)) return true;
  return _kdsCancelado(cw) && _kdsInicio(cw) === null;
}
// Quando o pedido passou a valer para a cozinha: a hora em que o pagamento
// caiu (saiu de "aguardando pagamento"). Pedido que não passou por pagamento
// online conta da criação. Todo tempo e performance do time parte daqui.
// null = passou por "aguardando pagamento" e nunca foi pago.
const KDS_CW_POS_PAGO = ['waiting_confirmation', 'confirmed', 'scheduled_confirmed', 'ready', 'waiting_to_catch', 'released', 'delivered', 'closed'];
function _kdsInicio(cw) {
  if (!cw) return null;
  const ts = cw.status_timestamps || {};
  if (cw.interno || !KDS_CW_PAGAMENTO.some(s => ts[s])) return cw.cw_created_at;
  const pagos = KDS_CW_POS_PAGO.map(s => ts[s]).filter(Boolean).map(t => new Date(t).getTime());
  if (pagos.length) return new Date(Math.min(...pagos)).toISOString();
  return KDS_CW_PAGAMENTO.includes(cw.status) || _kdsCancelado(cw) ? null : cw.cw_created_at;
}
// ── Mudança de status manual no CW ────────────────────────────
// O CW tira o pedido da cozinha (motoboy deu baixa na Gami, atendente
// despachou/fechou) com pizza que a equipe ainda não concluiu. O VTP só manda
// "pronto" ao CW depois da última pizza finalizada — então isso é sempre
// mudança feita por fora. O pedido continua no KDS até a equipe concluir as
// pizzas de verdade, com o alerta. A janela de horas evita ressuscitar pedido
// antigo que foi feito sem passar pelo KDS.
const KDS_CW_FORA = ['ready', 'released', 'waiting_to_catch', 'delivered', 'closed'];
const KDS_CW_FORA_LABEL = { ready: 'Pronto', released: 'Saiu para entrega', waiting_to_catch: 'Aguardando retirada', delivered: 'Entregue', closed: 'Concluído' };
const KDS_MANUAL_H = 4;
function _kdsPizzasAbertas(ped) {
  return ped ? _kdsPizzasDoPedido(ped.id).filter(z => ['aguardando', 'em_preparo', 'finalizacao'].includes(z.status)) : [];
}
function _kdsStatusManual(cw, ped) {
  if (!cw || cw.interno || !ped || !KDS_CW_FORA.includes(cw.status)) return false;
  if (Date.now() - new Date(_kdsInicio(cw) || cw.cw_created_at).getTime() > KDS_MANUAL_H * 3600e3) return false;
  return _kdsPizzasAbertas(ped).length > 0;
}
// Ainda é trabalho da cozinha: ativo no CW, ou o CW mudou por fora antes da hora.
function _kdsNaCozinha(cw, ped) { return !!cw && (KDS_CW_ATIVOS.includes(cw.status) || _kdsStatusManual(cw, ped)); }
function _kdsManuais() {
  const out = [];
  for (const ped of _kds.pedidos.values()) {
    const cw = _kdsCwDe(ped);
    if (_kdsStatusManual(cw, ped)) out.push({ ped, cw, faltam: _kdsPizzasAbertas(ped) });
  }
  return out.sort((a, b) => a.ped.prioridade - b.ped.prioridade);
}
const KDS_TXT_MANUAL = 'MUDANÇA DE STATUS MANUAL NO CARDÁPIO WEB';
function _kdsTagManual(cw, ped) {
  return _kdsStatusManual(cw, ped) ? `<div class="kds-manual-msg">${lc('alert-triangle', 16, 'currentColor')} ${KDS_TXT_MANUAL} · ${_kdsEsc(KDS_CW_FORA_LABEL[cw.status])} sem estar pronto — conclua as pizzas</div>` : '';
}
function _kdsHtmlAlertaManual() {
  const l = _kdsManuais();
  if (!l.length) return '';
  return `<div class="kds-manual" role="alert">
    <div class="kds-manual-tit">${lc('alert-triangle', 20, 'currentColor')} ${KDS_TXT_MANUAL}</div>
    ${l.map(({ cw, faltam }) => `<div class="kds-manual-item">Pedido <b>#${_kdsEsc(cw.display_id)}</b> marcado como <b>${_kdsEsc(KDS_CW_FORA_LABEL[cw.status])}</b> sem estar pronto · falta${faltam.length > 1 ? 'm' : ''} <b>${faltam.length} pizza${faltam.length > 1 ? 's' : ''}</b> · fica no KDS até a equipe concluir</div>`).join('')}
  </div>`;
}
// Toque de alarme + voz, uma vez por pedido em cada aparelho
function _kdsAvisarManuais() {
  const l = _kdsManuais();
  const vistos = new Set(_kdsLs('vtp_kds_manual_avisados') || []);
  const novos = l.filter(x => !vistos.has(x.ped.id));
  if (!novos.length) return;
  novos.forEach(x => vistos.add(x.ped.id));
  _kdsLs('vtp_kds_manual_avisados', [...vistos].slice(-200));
  if (!_kdsSomLigado() || !_kdsAtivo()) return;
  _kdsDestravarSom();
  if (_kdsAudio) [0, .45, .9].forEach(d => { _kdsBip(587, d, .2); _kdsBip(440, d + .2, .2); });
  if (typeof _vtpFalar === 'function' && (typeof _vtpVozLigada !== 'function' || _vtpVozLigada()) && window.speechSynthesis) {
    const x = novos[0];
    const txt = `Atenção. Mudança de status manual no Cardápio Web. Pedido ${x.cw.display_id} foi marcado como ${KDS_CW_FORA_LABEL[x.cw.status].toLowerCase()} sem estar pronto.`
      + (novos.length > 1 ? ` E mais ${novos.length - 1}.` : '');
    setTimeout(() => _vtpFalar(txt), 1500);
  }
}

function _kdsMotivoLabel(id) { return (typeof TIPOS_DESPERDICIO !== 'undefined' ? TIPOS_DESPERDICIO.find(t => t.id === id)?.label : null) || id || 'Interno'; }

// O pedido do CW, ou — no pedido interno — um "pedido" com os mesmos campos,
// para as telas tratarem os dois do mesmo jeito.
function _kdsCwDe(ped) {
  if (!ped) return null;
  if (ped.origem !== 'interno') return _kds.cw.get(ped.cw_pedido_id) || _kdsCwFaltando(ped);
  return {
    id: 'int-' + ped.id, interno: true, display_id: ped.numero, order_type: 'interno', sales_channel: 'interno',
    status: ped.cancelado_em ? 'canceled' : ped.concluido_em ? 'closed' : 'confirmed',
    customer_name: ped.descricao || _kdsMotivoLabel(ped.motivo), observation: ped.observacao,
    cw_created_at: ped.created_at, items: [], total: null, motivo: ped.motivo,
  };
}

// Pedido do CW que não está mais em cw_pedidos (antigo/apagado): um mínimo para
// a pizza aberta continuar aparecendo e poder ser encerrada.
function _kdsCwFaltando(ped) {
  return { id: ped.cw_pedido_id, display_id: ped.numero, order_type: 'delivery', status: 'closed',
    customer_name: 'Pedido #' + (ped.numero || ''), items: [], cw_created_at: ped.created_at, total: null };
}

// ── Pedido CW → pizzas ─────────────────────────────────────────

function _kdsMontarPizza(pz, obs) {
  const meias = [];
  for (const [key, n] of Object.entries(pz.meias || {})) {
    const opc = typeof vendasOpcaoDeSabor === 'function' ? vendasOpcaoDeSabor(key) : null;
    const nome = _kdsNomeSabor(opc?.nome || (typeof _vNomeDe === 'object' && _vNomeDe[key]) || key);
    for (let i = 0; i < n; i++) meias.push({ opcao_id: opc?.id ?? null, nome, categoria: opc?.categoria || null });
  }
  const max = pz.tamanho === 'grande' ? 2 : 1;
  const usadas = meias.slice(0, max);
  if (pz.tamanho === 'grande' && usadas.length === 1) usadas.push({ ...usadas[0] }); // inteira de 1 sabor
  const cats = new Set(usadas.map(m => m.categoria).filter(Boolean));
  return {
    tamanho: pz.tamanho,
    meias: usadas.map(({ opcao_id, nome }) => ({ opcao_id, nome })),
    tipo: cats.size > 1 ? 'mista' : ([...cats][0] || null),
    observacao: obs || null,
  };
}

function _kdsExtrairPizzas(p) {
  if (typeof _vInterpretarItem !== 'function') return [];
  const out = [];
  for (const it of (p.items || [])) {
    if (it.status === 'canceled') continue;
    const subs = it.items?.length ? it.items.filter(s => s.status !== 'canceled') : [it];
    for (const sub of subs) {
      const { pizzas } = _vInterpretarItem(sub);
      if (!pizzas.length) continue;
      const obs = [it.observation, sub !== it ? sub.observation : null].map(s => (s || '').trim()).filter(Boolean).join(' · ');
      const qtd = (it.quantity || 1) * (sub !== it ? (sub.quantity || 1) : 1);
      for (let k = 0; k < qtd; k++) for (const pz of pizzas) out.push(_kdsMontarPizza(pz, obs));
    }
  }
  return out.map((pz, i) => ({ seq: i + 1, ...pz }));
}

// Agendado entra na fila a tempo de ficar pronto (e chegar) no horário.
function _kdsEntraFila(p) {
  const criado = new Date(_kdsInicio(p) || p.cw_created_at);
  const ini = p.order_timing === 'scheduled' && p.schedule?.scheduled_date_time_start;
  if (!ini) return criado;
  const cfg = _kdsCfg();
  const antes = (cfg.metaPreparo + (p.order_type === 'delivery' ? cfg.metaEntrega : 0)) * 60e3;
  return new Date(Math.max(criado.getTime(), new Date(ini).getTime() - antes));
}

// ── Aviso sonoro de pedido novo (todas as telas do KDS) ─────────
// O navegador só libera som depois de um toque na tela: o primeiro toque destrava.
let _kdsAudio = null;
function _kdsSomLigado() { return _kdsLs('vtp_kds_som') !== false; }
function _kdsDestravarSom() {
  try { _kdsAudio = _kdsAudio || new (window.AudioContext || window.webkitAudioContext)(); if (_kdsAudio.state === 'suspended') _kdsAudio.resume(); } catch (_) {}
}
document.addEventListener('pointerdown', _kdsDestravarSom, { passive: true });
// Saída comum de todos os avisos: compressor puxa o volume para cima e um
// limitador no fim segura o pico — fica bem mais alto sem estourar/distorcer.
function _kdsSaida() {
  if (!_kdsAudio) return null;
  if (!_kdsAudio._vtpSaida) {
    const a = _kdsAudio;
    const comp = a.createDynamicsCompressor();
    comp.threshold.value = -30; comp.knee.value = 6; comp.ratio.value = 12; comp.attack.value = 0.002; comp.release.value = 0.15;
    const ganho = a.createGain(); ganho.gain.value = 3;
    const lim = a.createDynamicsCompressor();
    lim.threshold.value = -1; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.05;
    comp.connect(ganho).connect(lim).connect(a.destination);
    a._vtpSaida = comp;
  }
  return _kdsAudio._vtpSaida;
}
// Um bipe: onda quadrada (corta o barulho da cozinha) misturada com seno,
// passando por um filtro que tira o chiado agudo.
function _kdsBip(f, d, dur, pico = 0.9) {
  const a = _kdsAudio, saida = _kdsSaida();
  if (!a || !saida) return;
  const t = a.currentTime + d;
  const g = a.createGain(), filtro = a.createBiquadFilter();
  filtro.type = 'lowpass'; filtro.frequency.value = 3500;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(pico, t + 0.015);
  g.gain.setValueAtTime(pico, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  [['square', 0.5], ['sine', 1]].forEach(([tipo, v]) => {
    const o = a.createOscillator(), m = a.createGain();
    o.type = tipo; o.frequency.value = f; m.gain.value = v;
    o.connect(m).connect(filtro); o.start(t); o.stop(t + dur + 0.02);
  });
  filtro.connect(g).connect(saida);
}
function _kdsTocar() {
  if (!_kdsSomLigado()) return;
  _kdsDestravarSom();
  if (!_kdsAudio) return;
  [[880, 0], [1320, .2], [880, .4], [1320, .6]].forEach(([f, d]) => _kdsBip(f, d, .18));
}
function _kdsAvisarNovos(cw) {
  const ativos = cw.filter(p => KDS_CW_ATIVOS.includes(p.status));
  if (!_kds.vistos) { _kds.vistos = new Set(ativos.map(p => p.id)); return; }   // 1ª carga: sem som
  const novos = ativos.filter(p => !_kds.vistos.has(p.id) && _kdsSeg(_kdsInicio(p)) < 1800);
  ativos.forEach(p => _kds.vistos.add(p.id));
  if (!novos.length || !_kdsAtivo()) return;
  _kdsTocar();
  _kdsAviso(novos.length === 1 ? `Novo pedido #${novos[0].display_id}` : `${novos.length} pedidos novos`);
}
function _kdsAlternarSom() {
  _kdsLs('vtp_kds_som', !_kdsSomLigado());
  if (_kdsSomLigado()) _kdsTocar();
  _kdsRender();
}

// ── Carga e realtime ───────────────────────────────────────────

async function _kdsCarregar() {
  if (_kds.carregando) { _kds.recarregar = true; return; }
  _kds.carregando = true;
  try {
    const sb = _kdsDb();
    const desde = new Date(Date.now() - KDS_JANELA_H * 3600e3).toISOString();
    const campos = KDS_CW_CAMPOS;
    const [cwRes, opsRes] = await Promise.all([
      sb.from('cw_pedidos').select(campos).or(`cw_created_at.gte.${desde},status.in.(confirmed,scheduled_confirmed)`).order('cw_created_at').limit(400),
      sb.from('kds_operadores').select('id,nome,usuario_id').order('nome'),
    ]);
    if (cwRes.error) throw cwRes.error;
    const cw = cwRes.data || [];
    _kds.operadores = opsRes.data || [];
    _kds.cw = new Map(cw.map(p => [p.id, p]));
    _kdsAvisarNovos(cw);

    const lerPedidos = async () => {
      const ids = cw.map(p => p.id);
      const [porCw, internos] = await Promise.all([
        ids.length ? sb.from('kds_pedidos').select('*').in('cw_pedido_id', ids) : { data: [] },
        // internos do turno, mais os que ainda estão abertos
        sb.from('kds_pedidos').select('*').eq('origem', 'interno')
          .or(`created_at.gte.${desde},and(cancelado_em.is.null,concluido_em.is.null)`).limit(200),
      ]);
      if (porCw.error) throw porCw.error;
      if (internos.error) throw internos.error;
      return [...(porCw.data || []), ...(internos.data || [])];
    };
    let peds = await lerPedidos();

    // Pizza que já começou (play) ou está no forno nunca some da tela: entra
    // aqui mesmo que o pedido seja antigo ou já tenha saído da cozinha no CW.
    const abertas = await sb.from('kds_pizzas').select('pedido_id').in('status', ['em_preparo', 'finalizacao']).limit(200);
    if (abertas.error) throw abertas.error;
    const faltam = [...new Set((abertas.data || []).map(z => z.pedido_id))].filter(id => !peds.some(x => x.id === id));
    if (faltam.length) {
      const { data: extra, error: eEx } = await sb.from('kds_pedidos').select('*').in('id', faltam);
      if (eEx) throw eEx;
      const cwFaltam = (extra || []).map(x => x.cw_pedido_id).filter(id => id && !_kds.cw.has(id));
      if (cwFaltam.length) {
        const { data: cwEx } = await sb.from('cw_pedidos').select(campos).in('id', cwFaltam);
        (cwEx || []).forEach(p => _kds.cw.set(p.id, p));
      }
      _kds.extras = extra || [];
    } else _kds.extras = [];

    // Pedido ativo que ainda não entrou na cozinha → grava as pizzas
    const jaTem = new Set(peds.map(x => x.cw_pedido_id).filter(Boolean));
    let gerou = false;
    for (const p of cw) {
      if (jaTem.has(p.id) || !KDS_CW_ATIVOS.includes(p.status)) continue;
      const pizzas = _kdsExtrairPizzas(p);
      if (!pizzas.length) continue;
      const { error } = await sb.rpc('kds_gerar_pizzas', {
        p_cw_pedido_id: p.id, p_numero: String(p.display_id ?? ''), p_entra_fila_em: _kdsEntraFila(p).toISOString(), p_pizzas: pizzas,
      });
      if (error) console.warn('[kds] gerar pizzas', p.id, error.message); else gerou = true;
    }
    if (gerou) peds = await lerPedidos();
    peds = [...peds, ..._kds.extras.filter(x => !peds.some(y => y.id === x.id))];
    _kds.pedidos = new Map(peds.map(x => [x.id, x]));

    const pedIds = peds.map(x => x.id);
    const { data: pzs, error: e3 } = pedIds.length ? await sb.from('kds_pizzas').select('*').in('pedido_id', pedIds) : { data: [] };
    if (e3) throw e3;
    _kds.pizzas = new Map((pzs || []).map(z => [z.id, z]));

    // "Novo ★": cliente sem pedido anterior a este
    const clientes = [...new Set(cw.filter(p => p.customer_id).map(p => p.customer_id))];
    if (clientes.length) {
      const { data: crm } = await sb.from('crm_clientes').select('id,primeiro_pedido').in('id', clientes);
      const prim = new Map((crm || []).map(c => [c.id, c.primeiro_pedido]));
      _kds.novos = new Set(cw.filter(p => {
        if (!p.customer_id) return false;
        const pp = prim.get(p.customer_id);
        return !pp || new Date(pp).getTime() >= new Date(p.cw_created_at).getTime() - 60e3;
      }).map(p => p.id));
    }

    _kdsAvisarManuais();
    if (typeof _kdsCarregarExtra === 'function') await _kdsCarregarExtra(sb);
    if (_kds.sessao && _kds.tela === 'pizzaiolo') {
      const { data: minhas } = await sb.from('kds_pizzas').select('iniciado_em,montagem_fim_em')
        .eq('iniciado_por', _kds.sessao.operador_id).gte('iniciado_em', _kdsInicioTurno().toISOString())
        .not('montagem_fim_em', 'is', null);
      const durs = (minhas || []).map(z => _kdsSeg(z.iniciado_em, z.montagem_fim_em));
      const total = durs.reduce((s, d) => s + d, 0);
      _kds.perf = { feitas: durs.length, mediaSeg: durs.length ? total / durs.length : 0, totalSeg: total };
    }
    _kds.carregou = true;
    _kdsCwConferirProntos();
  } catch (e) {
    console.warn('[kds] carregar', e);
    if (!_kds.carregou) _kdsAviso('Não foi possível carregar os pedidos do KDS', 'err');
  } finally {
    _kds.carregando = false;
    if (_kdsAtivo()) _kdsRender();
    if (_kds.recarregar) { _kds.recarregar = false; _kdsCarregar(); }
  }
}

function _kdsAtivo() { return document.getElementById('page-kds')?.classList.contains('active'); }

function _kdsAgendarRecarga() {
  clearTimeout(_kds.debounce);
  _kds.debounce = setTimeout(() => { if (_kdsAtivo()) _kdsCarregar(); }, 400);
}

function _kdsLigar() {
  if (!_kds.canal) {
    const sb = _kdsDb();
    _kds.canal = sb.channel('kds-cozinha');
    for (const t of ['kds_pizzas', 'kds_pedidos', 'cw_pedidos']) {
      _kds.canal.on('postgres_changes', { event: '*', schema: 'public', table: t }, _kdsAgendarRecarga);
    }
    _kds.canal.subscribe();
  }
  if (!_kds.poll) _kds.poll = setInterval(() => { if (_kdsAtivo()) _kdsCarregar(); }, 20000);
  if (!_kds.tick) _kds.tick = setInterval(_kdsTick, 1000);
}

// Atualiza só os cronômetros, sem redesenhar a tela
function _kdsTick() {
  if (!_kdsAtivo()) return;
  const meta = _kdsCfg().metaPreparo * 60;
  document.querySelectorAll('#page-kds [data-kds-desde]').forEach(el => {
    const seg = _kdsSeg(el.dataset.kdsDesde);
    if (el.dataset.kdsFmt === 'pmin') {        // KDS Pedido: minutos, vermelho acima do limite da coluna
      el.querySelector('span').textContent = `${Math.max(0, Math.floor(seg / 60))} min`;
      el.classList.toggle('atraso', seg > Number(el.dataset.kdsLimite || 0) * 60);
    } else if (el.dataset.kdsFmt === 'min') {
      el.querySelector('span').textContent = `${Math.max(0, Math.floor(seg / 60))} min`;
      el.classList.toggle('atraso', seg > meta);
    } else {
      el.textContent = _kdsMmSs(seg);
    }
  });
}

// ── Seleção: o que aparece pro pizzaiolo ───────────────────────

function _kdsPizzasDoPedido(pedidoId) {
  return [..._kds.pizzas.values()].filter(z => z.pedido_id === pedidoId).sort((a, b) => a.seq - b.seq);
}

function _kdsFilaPizzaiolo() {
  const agora = Date.now();
  const ocultos = new Set(_kdsLs('vtp_kds_cancel_ocultos') || []);
  const fila = [];
  for (const ped of _kds.pedidos.values()) {
    const cw = _kdsCwDe(ped);
    let pizzas = _kdsPizzasDoPedido(ped.id).filter(z => z.status !== 'cancelada');
    const iniciada = pizzas.some(z => z.status === 'em_preparo');
    const cancelado = _kdsCancelado(cw);
    // pizza com play dado fica na tela até alguém terminar, não importa o status do pedido
    if (!iniciada) {
      if (new Date(ped.entra_fila_em).getTime() > agora) continue;
      if (!cancelado && !_kdsNaCozinha(cw, ped)) continue;    // já saiu da cozinha (e a equipe concluiu)
      if (cancelado && ocultos.has(ped.id)) continue;
      if (!pizzas.some(z => z.status === 'aguardando')) continue;
    } else if (!cancelado && !_kdsNaCozinha(cw, ped)) {
      pizzas = pizzas.filter(z => z.status === 'em_preparo');            // pedido já fechado no CW: só a que ficou aberta
    }
    fila.push({ ped, cw, pizzas, cancelado });
  }
  return fila.sort((a, b) => a.ped.prioridade - b.ped.prioridade);
}

// ── Render ─────────────────────────────────────────────────────

function renderKds() {
  _kds.tela    = _kdsLs('vtp_kds_tela');
  _kds.sessao  = _kdsLs('vtp_kds_sessao');
  // jornada aberta por outro usuário neste aparelho não vale para quem entrou agora
  if (_kds.sessao && _kds.sessao.usuario_id !== String(getCurrentUser()?.id)) _kds.sessao = null;
  _kds.erroEntrada = false;
  _kdsLigar();
  _kdsRender();
  _kdsCarregar();
}

// A lista e o modal têm containers separados: a recarga (realtime / 20 s)
// redesenha a lista, mas não mexe num modal com formulário (configuração) — senão apagaria o que a pessoa está digitando.
// Recarga a cada 20 s não pode jogar a lista de volta para o topo
function _kdsGuardarScroll() {
  const pos = [...document.querySelectorAll('#kdsMain [data-kds-scroll]')].map(el => [el.dataset.kdsScroll, el.scrollTop]);
  return () => pos.forEach(([k, y]) => { const el = document.querySelector(`#kdsMain [data-kds-scroll="${k}"]`); if (el) el.scrollTop = y; });
}

function _kdsRender() {
  const el = document.getElementById('page-kds');
  if (!el) return;
  if (!document.getElementById('kdsMain')) el.innerHTML = '<div id="kdsMain"></div><div id="kdsModal"></div>';
  let html;
  if (_kds.tela && !_kdsPodeTela(_kds.tela)) _kds.tela = null;
  if (!_kds.tela) html = _kdsHtmlTelas();
  else if (_kds.tela === 'desempenho') html = _kdsHtmlDesempenho();
  else if (!_kds.sessao || _kds.sessao.posto !== _kds.tela) {
    html = `<div class="kds">${_kdsHtmlTop(KDS_TITULOS[_kds.tela])}<div class="kds-vazio">${_kds.erroEntrada ? 'Não foi possível abrir sua jornada. <button class="kds-btn kds-btn-roxo" onclick="_kds.erroEntrada=false;_kdsRender()">Tentar de novo</button>' : 'Entrando…'}</div></div>`;
    if (!_kds.erroEntrada) _kdsEntrarUsuario();
  }
  else html = _kds.tela === 'finalizacao' ? _kdsHtmlFinalizacao() : _kds.tela === 'pedido' ? _kdsHtmlPedidoTela() : _kdsHtmlPizzaiolo();
  const voltar = _kdsGuardarScroll();
  document.getElementById('kdsMain').innerHTML = html;
  if (typeof _kdsAjustarAltura === 'function') _kdsAjustarAltura();
  voltar();
  if (typeof _vtpAtualizar === 'function') _vtpAtualizar();
  _kdsConferirModal();
  _kdsTick();
}

// Depois de uma recarga: o modal de pizza continua aberto enquanto a pizza
// estiver no mesmo estado; se mudou (outro pizzaiolo iniciou, pedido saiu da
// cozinha), fecha e avisa.
function _kdsConferirModal() {
  const m = _kds.modal;
  if (!m?.pizzaId) { if (!m) _kdsRefazerModal(); return; }
  const z = _kds.pizzas.get(m.pizzaId);
  const meu = z?.iniciado_por === _kds.sessao?.operador_id;
  // modais da Finalização: cada um vale enquanto a pizza estiver no estado em que foi aberto
  const fin = { 'fin-ok': ['finalizacao'], 'fin-refazer': ['finalizacao', 'pronto'], 'fin-destino': ['finalizacao', 'pronto'] }[m.tipo];
  const valido = fin ? fin.includes(z?.status) && !z?.destino
    : m.tipo === 'iniciar' ? z?.status === 'aguardando'
    : m.tipo === 'gestor-pizza' ? z?.status === 'em_preparo' && !meu
    : z?.status === 'em_preparo' && meu;
  if (valido) return;
  _kdsFecharModal();
  if (m.tipo === 'iniciar' && z?.status === 'em_preparo') {
    _kdsAviso(`${_kds.operadores.find(o => o.id === z.iniciado_por)?.nome || 'Outro pizzaiolo'} iniciou esta pizza primeiro`, 'err');
  }
}

// Telas do KDS (a do aparelho é escolhida na engrenagem). Desempenho só para gestor.
function _kdsTelasDisponiveis() {
  const t = [['pizzaiolo', 'Pizzaiolo', 'chef-hat'], ['finalizacao', 'Finalização', 'check-check'], ['pedido', 'Pedido', 'clipboard-list']];
  t.push(['desempenho', 'Desempenho', 'activity']);
  return t.filter(x => _kdsPodeTela(x[0]));
}
const _KDS_IC_TELA_CHEIA = {
  entrar: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3"/></svg>',
  sair:   '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M8 3v3a2 2 0 0 1-2 2H3M21 8h-3a2 2 0 0 1-2-2V3M3 16h3a2 2 0 0 1 2 2v3M16 21v-3a2 2 0 0 1 2-2h3"/></svg>',
};

function _kdsHtmlTop(titulo, contadores = '') {
  // Topo enxuto (tablet/celular): nome da tela, contadores e dois ícones — tela cheia e
  // engrenagem. A troca de tela e os tempos ficam na engrenagem; quem é gestor vem do login.
  const full = document.body.classList.contains('kds-full');
  const nome = (_kdsTelasDisponiveis().find(t => t[0] === _kds.tela) || [, titulo.replace(/^KDS\s*/, '') || 'KDS'])[1];
  const selos = contadores.replace(/<div class="kds-count (kds-count-ag|kds-count-in)"><b>(\d+)<\/b><span>([^<]+)<\/span><\/div>/g,
    (m, c, n, l) => `<span class="kds-count d-badge d-badge-soft d-badge-lg ${c === 'kds-count-in' ? 'd-badge-warning' : 'd-badge-primary'}"><b>${n}</b> <span>${l}</span></span>`);
  return `
    <header class="kds-top">
      <div class="kds-top-title">${_kdsEsc(nome)}</div>
      <div class="kds-top-dir">
        ${selos}
        <button class="d-btn d-btn-sm d-btn-square" onclick="_kdsAlternarSom()" title="${_kdsSomLigado() ? 'Som de pedido novo ligado' : 'Som desligado'}" aria-label="${_kdsSomLigado() ? 'Desligar som de pedido novo' : 'Ligar som de pedido novo'}">${lc(_kdsSomLigado() ? 'bell' : 'bell-off', 18, 'currentColor')}</button>
        <button class="d-btn d-btn-sm d-btn-square" onclick="_kdsTelaCheia(${!full});_kdsRender()" title="${full ? 'Sair da tela cheia' : 'Tela cheia'}" aria-label="${full ? 'Sair da tela cheia' : 'Tela cheia'}">${full ? _KDS_IC_TELA_CHEIA.sair : _KDS_IC_TELA_CHEIA.entrar}</button>
        <button class="d-btn d-btn-sm d-btn-square" onclick="_kdsMenu(this)" title="Opções do KDS" aria-label="Opções do KDS">${lc('settings', 18, 'currentColor')}</button>
      </div>
    </header>
    ${_kds.tela ? _kdsHtmlAlertaManual() : ''}`;
}

function _kdsHtmlTelas() {
  return `<div class="kds">
    ${_kdsHtmlTop('KDS')}
    <p style="text-align:center;color:var(--kds-lilas);margin:6px 0 18px">Qual tela este aparelho vai mostrar?</p>
    <div class="kds-telas">
      ${_kdsPodeTela('pizzaiolo') ? `<button class="kds-tela" onclick="_kdsEscolherTela('pizzaiolo')"><b>KDS Pizzaiolo</b><span>Fila de pizzas para montar, ficha técnica e performance de cada pizzaiolo.</span></button>` : ''}
      ${_kdsPodeTela('finalizacao') ? `<button class="kds-tela" onclick="_kdsEscolherTela('finalizacao')"><b>KDS Finalização</b><span>Pizzas saindo do forno: finalizar, cortar, embalar e liberar o pedido.</span></button>` : ''}
      ${_kdsPodeTela('pedido') ? `<button class="kds-tela" onclick="_kdsEscolherTela('pedido')"><b>KDS Pedido</b><span>Fila completa, reordenação, pedidos internos e capacidade da cozinha.</span></button>` : ''}
      ${_kdsPodeTela('desempenho') ? `<button class="kds-tela" onclick="_kdsEscolherTela('desempenho')"><b>Desempenho</b><span>Produção, tempos e erros de cada pessoa e de cada sabor.</span></button>` : ''}
    </div>
  </div>`;
}

function _kdsHtmlPizzaiolo() {
  const fila = _kdsFilaPizzaiolo();
  const ativas = fila.filter(f => !f.cancelado).flatMap(f => f.pizzas);
  const nAg = ativas.filter(z => z.status === 'aguardando').length;
  const nIn = [..._kds.pizzas.values()].filter(z => z.status === 'em_preparo').length;
  const perf = _kds.perf || { feitas: 0, mediaSeg: 0, totalSeg: 0 };
  const contadores = `<div class="kds-top-counts">
      <div class="kds-count kds-count-ag"><b>${nAg}</b><span>Aguardando</span></div>
      <div class="kds-count kds-count-in"><b>${nIn}</b><span>Iniciadas</span></div>
    </div>`;

  const lista = !_kds.carregou ? '<div class="kds-vazio">Carregando pedidos…</div>'
    : fila.length ? fila.map(_kdsHtmlPedido).join('')
    : `<div class="kds-vazio">${KDS_SVG.pizza.replace(/width="20" height="20"/, 'width="48" height="48"')}<b>Nenhuma pizza na fila</b>Os pedidos novos aparecem aqui sozinhos.</div>`;

  return `<div class="kds kds-pizzaiolo">
    ${_kdsHtmlTop('KDS Pizzaiolo', contadores)}
    <section class="kds-perf">
      <div><div class="kds-perf-nome"><span class="kds-nome-completo">${_kdsEsc(_kds.sessao.nome)}</span><span class="kds-nome-curto">${_kdsEsc(_kds.sessao.nome.split(' ')[0])}</span></div><div class="kds-perf-sub">Performance</div></div>
      <div class="kds-perf-kpis">
        <div class="kds-kpi" title="Pizzas feitas"><span>Pizzas feitas</span><b>${KDS_SVG.pizza} ${perf.feitas}</b></div>
        <div class="kds-kpi" title="Tempo médio"><span>Tempo médio</span><b>${KDS_SVG.cronometro} ${perf.feitas ? _kdsMmSs(perf.mediaSeg).replace(/^0/, '') : '—'}</b></div>
        <div class="kds-kpi" title="Tempo montagem"><span>Tempo montagem</span><b>${KDS_SVG.chapeu} ${_kdsMmSs(perf.totalSeg)}</b></div>
      </div>
    </section>
    <main class="kds-lista" data-kds-scroll="fila">${lista}</main>
  </div>`;
}

function _kdsIcoTipo(cw) {
  return cw.interno ? KDS_SVG.casa : cw.order_type === 'delivery' ? KDS_SVG.capacete : cw.order_type === 'takeout' ? KDS_SVG.correndo : KDS_SVG.mesa;
}

function _kdsHtmlCanal(cw) {
  const cod = _kdsEsc(cw.external_display_id || '');
  if (cw.interno) return `<span class="kds-canal kds-canal-interno">Interno · ${_kdsEsc(_kdsMotivoLabel(cw.motivo))}</span>`;
  if (cw.sales_channel === 'ifood')  return `<span class="kds-canal">Ifood ${cod}</span>`;
  if (cw.sales_channel === 'food99') return `<span class="kds-canal kds-canal-99food"><em>99food</em> ${cod}</span>`;
  if (/keeta/i.test(cw.sales_channel || '')) return `<span class="kds-canal kds-canal-keeta">Keeta ${cod}</span>`;
  return '';
}

function _kdsHtmlPedido({ ped, cw, pizzas, cancelado }) {
  const tipo = _kdsIcoTipo(cw);
  const obs = [(cw.observation || '').trim(), ...pizzas.filter(z => z.observacao).map(z => pizzas.length > 1 ? `${_kdsPad(z.seq)} · ${z.observacao}` : z.observacao)]
    .filter(Boolean);
  return `
    <article class="kds-ped${cancelado ? ' kds-ped-cancel' : ''}">
      <div class="kds-ped-head">
        <div class="kds-ped-l1">
          <span class="kds-ped-tipo">${tipo}</span>
          <span class="kds-ped-num">#${_kdsEsc(cw.display_id)}</span>
          ${cancelado ? '<span class="kds-ped-cancel-tag">Cancelado</span>' : ''}
          ${_kdsHtmlCanal(cw)}
        </div>
        <div class="kds-ped-l2">
          <span class="kds-ped-cli">${KDS_SVG.user}<span>${_kdsEsc(cw.customer_name || 'Cliente')}</span>
            ${_kds.novos.has(cw.id) ? `<span class="kds-novo">Novo ${KDS_SVG.estrela}</span>` : ''}</span>
          <span class="kds-ped-tempo" data-kds-desde="${ped.entra_fila_em}" data-kds-fmt="min"><i></i><span></span></span>
        </div>
        ${cancelado ? `<button class="kds-ped-fechar" onclick="_kdsOcultarCancelado('${ped.id}')" title="Fechar">${KDS_SVG.x}</button>` : ''}
      </div>
      ${cancelado ? '<div class="kds-ped-cancel-msg">Pedido cancelado — não monte as pizzas que faltam.</div>' : ''}
      ${_kdsTagManual(cw, ped)}
      <div class="kds-ped-body">
        ${pizzas.map(z => _kdsHtmlPizza(z, cw, cancelado)).join('')}
        ${obs.length ? `<div class="kds-obs">${obs.map(_kdsEsc).join('<br>')}</div>` : ''}
      </div>
    </article>`;
}

// Sabor que o motor não achou no cadastro (opcao_id vazio): a pizza aparece
// com o nome que veio do pedido e um aviso — sem foto e sem ficha técnica.
function _kdsSemCadastro(m) { return !!m && m.opcao_id == null; }
function _kdsChip(m) {
  const sem = _kdsSemCadastro(m);
  return `<span class="kds-chip${sem ? ' kds-chip-sem' : ''}"${sem ? ' title="Sabor sem cadastro no sistema: confira no pedido"' : ''}>${_kdsEsc(m.nome)}${sem ? '<span class="kds-chip-aviso">sem cadastro</span>' : ''}</span>`;
}

// Pizza grande é sempre 2 meias porções, mesmo de um sabor só (Calabresa |
// Calabresa): a ficha técnica é por 1/2 porção, então cada metade tem a sua.
function _kdsSabores(z) {
  const m = z.meias || [];
  return z.tamanho === 'grande' && m.length === 1 ? [m[0], m[0]] : m;
}

function _kdsHtmlPizza(z, cw, cancelado) {
  const meu = z.iniciado_por && z.iniciado_por === _kds.sessao?.operador_id;
  const feita = ['finalizacao', 'pronto'].includes(z.status);
  let cls = `kds-pz kds-pz-${z.status}`, ico, tempo, st;
  if (feita) {
    cls += ' kds-pz-feita'; ico = KDS_SVG.check;
    tempo = `<span class="kds-pz-tempo">${_kdsMmSs(_kdsSeg(z.iniciado_em, z.montagem_fim_em))}</span>`;
    st = 'Finalização';
  } else if (z.status === 'em_preparo') {
    if (!meu) cls += ' kds-pz-outro';
    ico = KDS_SVG.relogio;
    tempo = `<span class="kds-pz-tempo" data-kds-desde="${z.iniciado_em}"></span>`;
    const quem = _kds.operadores.find(o => o.id === z.iniciado_por)?.nome?.split(' ')[0];
    st = meu || !quem ? 'Em preparo' : `Em preparo<br>${_kdsEsc(quem)}`;
  } else {
    ico = KDS_SVG.play; tempo = '<span class="kds-pz-tempo">00:00</span>'; st = 'Aguardando';
    if (cancelado) cls += ' kds-pz-bloq';
  }
  const nome = (z.tamanho === 'grande' ? 'Pizza Grande' : 'Pizza Pequena') + (z.refeita_de ? ' <span class="kds-tag-refazer">Refazer</span>' : '');
  const chips = _kdsSabores(z).map(_kdsChip).join('');
  return `
    <button class="${cls}" onclick="_kdsTocarPizza('${z.id}')">
      <span class="kds-pz-num">${_kdsPad(z.seq)}</span>
      <span class="kds-pz-info"><span class="kds-pz-nome" style="display:block">${nome}</span><span class="kds-pz-sabores">${chips}</span></span>
      <span class="kds-pz-acao"><span class="kds-pz-ico">${ico}</span>${tempo}<span class="kds-pz-st">${st}</span></span>
    </button>`;
}

// ── Modais ─────────────────────────────────────────────────────

function _kdsAbrirModal(m) { _kds.modal = m; _kdsRefazerModal(); }
function _kdsFecharModal() { _kds.modal = null; _kdsRefazerModal(); }
function _kdsRefazerModal() {
  const box = document.getElementById('kdsModal');
  if (box) box.innerHTML = _kdsHtmlModal();
  _kdsTick();
}

function _kdsHtmlModal() {
  const m = _kds.modal;
  if (!m) return '';
  const fundo = conteudo => `<div class="kds-ov" onclick="if(event.target===this)_kdsFecharModal()">${conteudo}</div>`;
  const z = m.pizzaId ? _kds.pizzas.get(m.pizzaId) : null;
  const cw = z ? _kdsCwDe(_kds.pedidos.get(z.pedido_id)) : null;

  if ((m.tipo === 'iniciar' || m.tipo === 'finalizar') && z && cw) {
    const txt = m.tipo === 'iniciar' ? 'Confirma o início da preparação' : 'Confirma a finalização do preparo';
    return fundo(`<div class="kds-dlg kds-dlg-sm">
      <div class="kds-dlg-ico kds-bg-preparo">${KDS_SVG.relogio.replace(/width="30" height="30"/, 'width="58" height="58"')}</div>
      <p class="kds-dlg-txt">${txt} do item <b>${_kdsPad(z.seq)}</b> do pedido nº <b>${_kdsEsc(cw.display_id)}</b>?</p>
      <div class="kds-dlg-btns">
        <button class="kds-btn kds-btn-nao" onclick="${m.tipo === 'iniciar' ? '_kdsFecharModal()' : `_kdsAbrirModal({tipo:'montagem',pizzaId:'${z.id}'})`}">Não</button>
        <button class="kds-btn kds-btn-sim" id="kdsSim" onclick="${m.tipo === 'iniciar' ? '_kdsIniciar' : '_kdsFinalizarMontagem'}('${z.id}')">Sim</button>
      </div>
    </div>`);
  }
  if (m.tipo === 'montagem' && z && cw) return fundo(_kdsHtmlMontagem(z, cw));
  if (m.tipo === 'ficha' && z) return fundo(_kdsHtmlFicha(z, m.meia));
  if (m.tipo === 'config' && _kdsPode('Configurar tempos')) return fundo(_kdsHtmlConfig());
  // modais das outras telas (kds-finalizacao.js, kds-pedido.js)
  const html = KDS_MODAIS[m.tipo]?.(m, z, cw);
  return html ? fundo(html) : '';
}

function _kdsFotoMeia(meia, lado) {
  const arq = meia?.opcao_id != null ? KDS_FOTOS[meia.opcao_id] : null;
  const img = arq ? `<img src="assets/sabores/${arq}.webp" alt="${_kdsEsc(meia.nome)}">`
                  : `<span class="kds-foto-vazia">${_kdsEsc(meia?.nome || '')}${_kdsSemCadastro(meia) ? '<em>sem cadastro</em>' : ''}</span>`;
  return `<button class="kds-foto-meia kds-foto-${lado}" onclick="_kdsAbrirModal({tipo:'ficha',pizzaId:_kds.modal.pizzaId,meia:${lado === 'dir' ? 1 : 0}})">${img}</button>`;
}

function _kdsHtmlMontagem(z, cw) {
  const total = _kdsPizzasDoPedido(z.pedido_id).filter(x => x.status !== 'cancelada').length;
  const meias = _kdsSabores(z);
  const meio = meias.length === 2;
  const abas = meias;
  const obs = [z.observacao, (cw.observation || '').trim()].filter(Boolean);
  return `<div class="kds-dlg">
    <button class="kds-dlg-x" onclick="_kdsFecharModal()" title="Voltar para a lista">${KDS_SVG.x}</button>
    <div class="kds-mont-head"><h3>${z.tamanho === 'grande' ? 'Pizza Grande' : 'Pizza Pequena'}</h3><span>#${_kdsEsc(cw.display_id)} <small>${z.seq}/${total}</small></span></div>
    <div class="kds-mont-tabs${abas.length === 1 ? ' um' : ''}">
      ${abas.map((mm, i) => `<button class="kds-mont-tab" onclick="_kdsAbrirModal({tipo:'ficha',pizzaId:'${z.id}',meia:${i}})">${_kdsEsc(mm.nome)}</button>`).join('')}
    </div>
    <div class="kds-foto${meio ? ' meio' : ''}">
      ${meio ? _kdsFotoMeia(meias[0], 'esq') + _kdsFotoMeia(meias[1], 'dir') : _kdsFotoMeia(meias[0], 'esq').replace('kds-foto-esq', 'kds-foto-inteira')}
    </div>
    ${meias.some(_kdsSemCadastro) ? `<div class="kds-mont-aviso">${lc('alert-triangle', 18)}<span><b>Sabor sem cadastro no sistema.</b> Sem foto e sem ficha técnica: confira o pedido e monte pelo nome.</span></div>`
      : '<p class="kds-foto-dica">Toque no sabor para ver a ficha técnica</p>'}
    ${obs.length ? `<div class="kds-mont-obs"><span>Observação</span><b>${obs.map(_kdsEsc).join('<br>')}</b></div>` : ''}
    <button class="kds-btn-montagem" onclick="_kdsAbrirModal({tipo:'finalizar',pizzaId:'${z.id}'})">${KDS_SVG.check} Finalizar montagem</button>
    <div class="kds-mont-timer" data-kds-desde="${z.iniciado_em}"></div>
    <button class="kds-mont-devolver" onclick="_kdsDevolver('${z.id}')">Iniciei por engano — devolver para a fila</button>
  </div>`;
}

// Quantidade da ficha na unidade da cozinha: kg → g, L → ml ("45g", "01g")
function _kdsQtd(r, ins) {
  const v = Number(r.peso_g) || 0;
  const u = String(ins?.unit || '').toLowerCase();
  const num = n => { const k = Math.round(n * 10) / 10; return Number.isInteger(k) ? (k < 10 ? _kdsPad(k) : String(k)) : String(k).replace('.', ','); };
  if (u === 'kg') return num(v * 1000) + 'g';
  if (u === 'l')  return num(v * 1000) + 'ml';
  if (u === 'g' || u === 'ml') return num(v) + u;
  return num(v) + ' ' + (u || 'un');
}

function _kdsHtmlFicha(z, idx) {
  const meia = _kdsSabores(z)[idx || 0];
  const opc = meia?.opcao_id != null && typeof opcoes !== 'undefined' ? opcoes.find(o => o.id === meia.opcao_id) : null;
  const ings = opc?.fichaTecnica?.ingredientes?.filter(r => r.item_id) || [];
  const linhas = ings.map((r, i) => {
    const ins = typeof items !== 'undefined' ? items.find(x => x.id === r.item_id) : null;
    const fin = typeof fichaEtapaIngrediente === 'function' && fichaEtapaIngrediente(r) === 'finalizacao';
    return `<div class="kds-ficha-ln${fin ? ' fin' : ''}"><b>${_kdsPad(i + 1)}</b><span>${_kdsQtd(r, ins)} - ${_kdsEsc(_kdsFrase(ins?.name || 'Insumo'))}</span></div>`;
  }).join('');
  return `<div class="kds-dlg">
    <div class="kds-ficha-head">
      <h4>Ficha técnica</h4>
      <span class="kds-ficha-porcao">1/2 porção</span>
      <span class="kds-ficha-leg"><span><i style="background:var(--kds-preparo)"></i>Montagem</span><span><i style="background:var(--kds-laranja)"></i>Finalização</span></span>
    </div>
    <div class="kds-ficha-nome">${_kdsEsc(meia?.nome || '')}</div>
    <div class="kds-ficha-lista">${linhas || '<div class="kds-ficha-vazia">Ficha técnica não cadastrada para este sabor.</div>'}</div>
    <div style="text-align:center;margin-top:22px"><button class="kds-btn kds-btn-nao" style="min-width:60%" onclick="_kdsAbrirModal({tipo:'montagem',pizzaId:'${z.id}'})">Voltar</button></div>
  </div>`;
}

// ── Ações do pizzaiolo ─────────────────────────────────────────

function _kdsTocarPizza(id) {
  const z = _kds.pizzas.get(id);
  if (!z) return;
  const ped = _kds.pedidos.get(z.pedido_id);
  const cw = _kdsCwDe(ped);
  if (z.status === 'aguardando') {
    if (_kdsCancelado(cw)) { _kdsAviso('Pedido cancelado — não monte esta pizza', 'err'); return; }
    const minha = [..._kds.pizzas.values()].find(x => x.status === 'em_preparo' && x.iniciado_por === _kds.sessao?.operador_id);
    if (minha) { _kdsAviso('Finalize a pizza que você está montando antes de iniciar outra', 'err'); _kdsAbrirModal({ tipo: 'montagem', pizzaId: minha.id }); return; }
    _kdsAbrirModal({ tipo: 'iniciar', pizzaId: id });
  } else if (z.status === 'em_preparo') {
    if (z.iniciado_por === _kds.sessao?.operador_id) _kdsAbrirModal({ tipo: 'montagem', pizzaId: id });
    else if (_kdsPode('Pizza de outra pessoa')) _kdsAbrirModal({ tipo: 'gestor-pizza', pizzaId: id });
    else _kdsAviso(`Essa pizza já está com ${_kds.operadores.find(o => o.id === z.iniciado_por)?.nome || 'outro pizzaiolo'} — peça a um gestor para assumir`, 'err');
  }
}

async function _kdsIniciar(id) {
  const btn = document.getElementById('kdsSim'); if (btn) btn.disabled = true;
  const s = _kds.sessao;
  const { data, error } = await _kdsDb().rpc('kds_iniciar', { p_pizza: id, p_operador: s.operador_id, p_jornada: s.jornada_id });
  if (error || !data?.ok) {
    const msg = error ? 'Não foi possível iniciar — verifique a internet'
      : data.motivo === 'ocupada' ? `${data.por} iniciou esta pizza primeiro`
      : data.motivo === 'ja_montando' ? 'Finalize a pizza que você está montando antes de iniciar outra'
      : 'Esta pizza não está mais aguardando';
    _kdsFecharModal(); _kdsAviso(msg, 'err'); _kdsCarregar(); return;
  }
  const z = _kds.pizzas.get(id);
  Object.assign(z, { status: 'em_preparo', iniciado_por: s.operador_id, iniciado_em: new Date().toISOString() });
  _kdsAbrirModal({ tipo: 'montagem', pizzaId: id });
  _kdsRender();

  // Agendado no CW sai de "agendado" e vai para "em preparo" junto com a 1ª pizza
  const cw = _kdsCwDe(_kds.pedidos.get(z.pedido_id));
  if (!cw?.interno && cw?.status === 'scheduled_confirmed') {
    _kdsDb().functions.invoke('cw-status', { body: { order_id: cw.id, acao: 'start_preparation' } })
      .then(({ data: r }) => { if (r && !r.ok) console.warn('[kds] CW start_preparation', r); })
      .catch(e => console.warn('[kds] CW start_preparation', e));
  }
}

async function _kdsFinalizarMontagem(id) {
  const btn = document.getElementById('kdsSim'); if (btn) btn.disabled = true;
  const { data, error } = await _kdsDb().rpc('kds_finalizar_montagem', { p_pizza: id, p_operador: _kds.sessao.operador_id });
  _kdsFecharModal();
  if (error || !data) { _kdsAviso('Não foi possível finalizar — tente de novo', 'err'); _kdsCarregar(); return; }
  _kdsAviso('Pizza no forno — enviada para a finalização');
  _kdsCarregar();
}

async function _kdsDevolver(id) {
  const { data, error } = await _kdsDb().rpc('kds_devolver_fila', { p_pizza: id, p_operador: _kds.sessao.operador_id });
  _kdsFecharModal();
  if (error || !data) _kdsAviso('Não foi possível devolver a pizza', 'err');
  _kdsCarregar();
}

// Gestor resolve pizza que ficou aberta com outra pessoa: assume (e finaliza a
// montagem) ou devolve para a fila. Nada pode ficar em aberto na operação.
KDS_MODAIS['gestor-pizza'] = (m, z, cw) => {
  if (!z || !cw) return '';
  const quem = _kds.operadores.find(o => o.id === z.iniciado_por)?.nome || 'outra pessoa';
  const fechado = !cw.interno && !_kdsCancelado(cw) && !_kdsNaCozinha(cw, _kds.pedidos.get(z.pedido_id));
  return `<div class="kds-dlg kds-dlg-sm">
    <button class="kds-dlg-x" onclick="_kdsFecharModal()">${KDS_SVG.x}</button>
    <div class="kds-dlg-ico kds-bg-preparo">${KDS_SVG.relogio.replace(/width="30" height="30"/, 'width="58" height="58"')}</div>
    <p class="kds-dlg-txt">O item <b>${_kdsPad(z.seq)}</b> do pedido nº <b>${_kdsEsc(cw.display_id)}</b> está em montagem com <b>${_kdsEsc(quem)}</b> há <b>${_kdsDuracao(_kdsSeg(z.iniciado_em))}</b>.</p>
    ${fechado ? '<p class="kds-dlg-nota">Este pedido já saiu da cozinha no Cardápio Web.</p>' : ''}
    <div class="kds-dlg-btns" style="flex-direction:column">
      <button class="kds-btn kds-btn-sim kds-btn-bloco" id="kdsSim" onclick="_kdsGestorPizza('${z.id}','assumir')">Assumir e finalizar a montagem</button>
      <button class="kds-btn kds-btn-nao kds-btn-bloco" onclick="_kdsGestorPizza('${z.id}','devolver')">Devolver para a fila</button>
    </div>
  </div>`;
};

function _kdsDuracao(seg) {
  const min = Math.floor(seg / 60), h = Math.floor(min / 60), d = Math.floor(h / 24);
  return d ? `${d} dia${d > 1 ? 's' : ''}` : h ? `${h}h${String(min % 60).padStart(2, '0')}` : `${min} min`;
}

async function _kdsGestorPizza(id, acao) {
  if (!_kdsPode('Pizza de outra pessoa')) return _kdsAviso('Seu acesso não permite mexer na pizza de outra pessoa', 'err');
  const z = _kds.pizzas.get(id);
  const de = _kds.operadores.find(o => o.id === z?.iniciado_por)?.nome || '?';
  const { data, error } = await _kdsDb().rpc('kds_gestor_pizza', { p_pizza: id, p_operador: _kds.sessao.operador_id, p_acao: acao });
  if (error || !data?.ok) {
    _kdsFecharModal();
    _kdsAviso(data?.motivo === 'ja_montando' ? 'Finalize a pizza que você está montando antes de assumir outra'
      : error ? 'Não foi possível — verifique a internet' : 'Esta pizza não está mais em montagem', 'err');
    _kdsCarregar(); return;
  }
  try { logAudit('kds_gestor_pizza', `${acao === 'assumir' ? 'Assumiu' : 'Devolveu à fila'} pizza ${_kdsPad(z?.seq)} do pedido #${_kds.pedidos.get(z?.pedido_id)?.numero || ''} (estava com ${de})`, 'kds'); } catch (e) {}
  if (acao === 'assumir') {
    Object.assign(z, { iniciado_por: _kds.sessao.operador_id });
    if (_kds.tela === 'pizzaiolo') _kdsAbrirModal({ tipo: 'montagem', pizzaId: id });
    else { _kdsFecharModal(); _kdsAviso('Pizza assumida — finalize a montagem na tela do Pizzaiolo'); }
  } else {
    _kdsFecharModal(); _kdsAviso('Pizza devolvida para a fila');
  }
  _kdsCarregar();
}

function _kdsOcultarCancelado(pedidoId) {
  const ocultos = _kdsLs('vtp_kds_cancel_ocultos') || [];
  ocultos.push(pedidoId);
  _kdsLs('vtp_kds_cancel_ocultos', ocultos.slice(-200));
  _kdsRender();
}

// ── Tela, sessão e menu ────────────────────────────────────────

function _kdsEscolherTela(t) {
  if (!_kdsPodeTela(t)) return _kdsAviso('Seu acesso não permite esta tela', 'err');
  _kds.tela = t; _kdsLs('vtp_kds_tela', t); _kdsRender(); _kdsCarregar(); }

function _kdsHome() {
  if (document.body.classList.contains('kds-full')) { _kdsTelaCheia(false); return; }
  goModule('dashboard');
}

function _kdsTelaCheia(ligar) {
  document.body.classList.toggle('kds-full', ligar);
  try {
    if (ligar && !document.fullscreenElement) document.documentElement.requestFullscreen?.();
    if (!ligar && document.fullscreenElement) document.exitFullscreen?.();
  } catch (_) {}
}

function _kdsMenu(btn) {
  document.querySelector('.kds-menu')?.remove();
  const r = btn.getBoundingClientRect();
  const menu = document.createElement('div');
  menu.className = 'kds-menu';
  const fechar = "document.querySelector('.kds-menu')?.remove();";
  menu.innerHTML = `<div class="kds-menu-sec">Tela deste aparelho</div>`
    + _kdsTelasDisponiveis().map(([id, l, ic]) => {
        const on = _kds.tela === id;
        return `<button class="${on ? 'on' : ''}" onclick="${fechar}${on ? '' : `_kdsEscolherTela('${id}')`}">${lc(ic, 18, 'currentColor')}<span>${l}</span>${on ? lc('check', 16, 'currentColor') : ''}</button>`;
      }).join('')
    + (_kdsPode('Configurar tempos') ? `<div class="kds-menu-div"></div><button onclick="${fechar}_kdsAbrirModal({tipo:'config'})">${lc('clock', 18, 'currentColor')}<span>Configurar tempos</span></button>` : '');
  menu.style.top = (r.bottom + 6) + 'px';
  menu.style.right = Math.max(8, window.innerWidth - r.right) + 'px';
  document.body.appendChild(menu);
  setTimeout(() => document.addEventListener('click', function fora(e) {
    if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', fora); }
  }), 0);
}

async function _kdsSair() {
  const s = _kds.sessao;
  if (s?.jornada_id) await _kdsDb().rpc('kds_sair', { p_jornada: s.jornada_id });
  _kds.sessao = null; _kds.perf = null; _kdsLs('vtp_kds_sessao', null);
  // trocar de pessoa = sair da plataforma; quem entrar depois abre a própria jornada
  _kdsTelaCheia(false);
  doLogout();
}

// ── Entrada: o operador é o usuário logado na plataforma ──────

async function _kdsEntrarUsuario() {
  const u = getCurrentUser();
  if (!u || _kds.entrando) return;
  _kds.entrando = true;
  const { data, error } = await _kdsDb().rpc('kds_entrar_usuario', { p_usuario_id: String(u.id), p_nome: u.name, p_posto: _kds.tela, p_dispositivo: _kdsDispositivo() });
  _kds.entrando = false;
  if (error || !data) { _kdsAviso('Não foi possível abrir sua jornada no KDS', 'err'); _kds.erroEntrada = true; _kdsRender(); return; }
  _kds.sessao = { usuario_id: String(u.id), operador_id: data.operador_id, nome: u.name, jornada_id: data.jornada_id, posto: _kds.tela };
  _kdsLs('vtp_kds_sessao', _kds.sessao);
  _kdsRender(); _kdsCarregar();
}

// ── Configuração (gestor): tempos ──────────────────────────────

const KDS_METAS = [
  ['metaFila', 'Aguardando na fila', 0], ['metaMontagem', 'Montagem', 1], ['metaPreparo', 'Pronto para despacho', 1],
  ['metaEspera', 'Espera do motoboy', 0], ['metaEntrega', 'Entrega (rota)', 0],
];
function _kdsHtmlConfig() {
  const c = _kdsCfg();
  return `<div class="kds-dlg" style="max-width:560px">
    <button class="kds-dlg-x" onclick="_kdsFecharModal()">${KDS_SVG.x}</button>
    <h3 style="margin:0 40px 14px 0;font-size:1.3rem">Metas de tempo (min)</h3>
    <div class="kds-form">
      <div class="kds-form-2">
        ${KDS_METAS.map(([k, nome, min]) => `<label>${nome}<input class="kds-input" id="kdsCfg_${k}" type="number" min="${min}" value="${c[k]}"></label>`).join('')}
      </div>
      <button class="kds-btn kds-btn-roxo kds-btn-bloco" onclick="_kdsSalvarTempos()">Salvar</button>
    </div>
  </div>`;
}

function _kdsSalvarTempos() {
  const novo = {};
  for (const [k, , min] of KDS_METAS) {
    const v = parseInt(document.getElementById('kdsCfg_' + k).value, 10);
    if (!(v >= min)) { _kdsAviso('Informe tempos válidos', 'err'); return; }
    novo[k] = v;
  }
  const cfg = getConfig();
  cfg.kds = { ...(cfg.kds || {}), ...novo };
  db._set('vtp_config', cfg);
  _kdsAviso('Metas salvas');
  _kdsFecharModal(); _kdsRender();
}

// ── Status do pedido (Finalização › histórico e KDS Pedido) ─────

const KDS_ST = {
  agendado:    { label: 'Agendado',      cor: 'var(--kds-lilas)',    col: 'cozinha' },
  aguardando:  { label: 'Aguardando',    cor: 'var(--kds-lilas)',    col: 'cozinha' },
  em_preparo:  { label: 'Em preparação', cor: 'var(--kds-preparo)',  col: 'cozinha' },
  finalizacao: { label: 'Finalização',   cor: 'var(--kds-final)',    col: 'cozinha' },
  pronto:      { label: 'Pronto',        cor: 'var(--kds-roxo-kds)', col: 'prontos' },
  entrega:     { label: 'Entrega',       cor: 'var(--kds-laranja)',  col: 'rota' },
  retirada:    { label: 'Retirada',      cor: 'var(--kds-laranja)',  col: 'rota' },
  concluido:   { label: 'Concluído',     cor: 'var(--kds-verde)',    col: 'rota' },
  cancelado:   { label: 'Cancelado',     cor: 'var(--kds-vermelho)', col: 'rota' },
};

// Onde o pedido está: o CW manda depois que sai da cozinha (pronto, rota,
// concluído, cancelado); dentro da cozinha manda o estado das pizzas.
function _kdsStatusPedido(cw, ped, pizzas) {
  if (_kdsCancelado(cw)) return 'cancelado';
  if (!_kdsStatusManual(cw, ped)) {   // mudança manual no CW: vale o estado da cozinha
    if (['closed', 'delivered'].includes(cw.status)) return 'concluido';
    if (cw.status === 'released') return 'entrega';
    if (cw.status === 'waiting_to_catch') return 'retirada';
    if (cw.status === 'ready') return 'pronto';
  }
  if (ped && new Date(ped.entra_fila_em).getTime() > Date.now()) return 'agendado';
  const vivas = (pizzas || []).filter(z => z.status !== 'cancelada');
  if (!vivas.length || vivas.every(z => z.status === 'pronto')) return 'pronto';
  if (vivas.every(z => ['finalizacao', 'pronto'].includes(z.status))) return 'finalizacao';
  if (vivas.some(z => z.status !== 'aguardando')) return 'em_preparo';
  return 'aguardando';
}

function _kdsBadgeSt(st) { return `<span class="kds-st" style="background:${KDS_ST[st].cor}">${KDS_ST[st].label}</span>`; }

// Ingredientes que entram na finalização (orégano, manjericão, Nutella…),
// pela etapa marcada na ficha técnica de cada sabor.
function _kdsIngredFinalizacao(z) {
  if (typeof opcoes === 'undefined' || typeof fichaEtapaIngrediente !== 'function') return [];
  const nomes = new Set();
  for (const m of z.meias || []) {
    const opc = m.opcao_id != null ? opcoes.find(o => o.id === m.opcao_id) : null;
    for (const r of opc?.fichaTecnica?.ingredientes || []) {
      if (!r.item_id || fichaEtapaIngrediente(r) !== 'finalizacao') continue;
      const ins = typeof items !== 'undefined' ? items.find(x => x.id === r.item_id) : null;
      if (ins) nomes.add(_kdsFrase(ins.name));
    }
  }
  return [...nomes];
}

// Baixa no estoque de uma pizza inteira (base + sabores pela ficha), com o
// tipo de saída — pedido interno pronto, refazer e desperdício.
async function _kdsBaixaEstoque(z, tipo, obs) {
  if (typeof estExpandirProduto !== 'function' || typeof estInserirMovs !== 'function' || typeof produtosPizza === 'undefined') return;
  try {
    const cat = z.tipo === 'doce' ? 'doce' : 'salgada';
    const base = produtosPizza.find(b => b.tamanho === z.tamanho && b.categoria === cat && b.active !== false)
      || produtosPizza.find(b => b.tamanho === z.tamanho);
    const ids = (z.meias || []).map(m => m.opcao_id).filter(v => v != null);
    if (!base || !ids.length) return;
    const partes = estExpandirProduto({ baseId: base.id, saborIds: ids, qtd: 1 });
    if (!partes.length) return;
    const nome = `${base.nome} · ${[...new Set(z.meias.map(m => m.nome))].join(' + ')}`;
    const grupoId = crypto.randomUUID();
    await estInserirMovs(partes.map(x => _estMovRow(x.item, {
      tipo: 'baixa', sinal: -1, qtd: _estRound(x.qtd), tipo_baixa: tipo,
      local_origem: estLocalSaida(x.item) || EST_SEM_LOCAL, motivo: obs || null,
      grupo_id: grupoId, produto_nome: nome, ref_tipo: 'kds_pizza', ref_id: z.id,
    })));
    const custo = partes.reduce((s, x) => s + x.qtd * (x.item.cost || 0), 0);
    _estEspelharBaixa({ grupoId, origem: 'produto', itemId: null, nome, unidade: 'un', qtd: 1, tipo, custo, obs });
  } catch (e) {
    console.warn('[kds] baixa de estoque', e);
    _kdsAviso('Pizza registrada, mas a baixa no estoque falhou: ' + (e.message || e), 'err');
  }
}

// Avisa o CW que o pedido ficou pronto. Não confia no status guardado (pode
// estar atrasado, ex.: ainda "waiting_confirmation" no aceite automático):
// tenta "prepared" e, se o CW recusar, passa por "em preparo" e tenta de novo.
// Nunca falha calado — a Finalização sempre vê se o CW recebeu ou não.
async function _kdsCwPronto(cwId, { silencioso = false } = {}) {
  const cw = _kds.cw.get(cwId);
  if (cw && !KDS_CW_ATIVOS.includes(cw.status)) return true;   // já saiu da cozinha no CW
  _kds.cwAvisado = _kds.cwAvisado || new Map();
  _kds.cwAvisado.set(cwId, Date.now());
  const num = cw?.display_id ?? '';
  const chamar = acao => _kdsDb().functions.invoke('cw-status', { body: { order_id: cwId, acao } })
    .then(({ data, error }) => { if (error) throw error; return data || {}; });
  try {
    let r = await chamar('prepared');
    if (!r.ok) {
      const ini = await chamar('start_preparation');
      r = await chamar('prepared');
      if (!r.ok) throw new Error(r.erro || ini.erro || 'CW recusou');
    }
    if (cw) cw.status = 'ready';
    _kdsAviso(`Pedido #${num} pronto — avisado no Cardápio Web`);
    return true;
  } catch (e) {
    console.warn('[kds] CW prepared', cwId, e);
    if (!silencioso) _kdsAviso(`Pedido #${num} pronto, mas o Cardápio Web não aceitou — marque como pronto lá`, 'err');
    return false;
  }
}

// Rede de segurança (só a tela de Finalização): pedido com todas as pizzas
// prontas no KDS e ainda ativo no CW há mais de 20 s é avisado de novo, no
// máximo 1 vez por minuto — cobre internet que caiu ou tablet fechado na hora.
function _kdsCwConferirProntos() {
  if (_kds.tela !== 'finalizacao' || !_kds.sessao) return;
  _kds.cwAvisado = _kds.cwAvisado || new Map();
  const porPed = new Map();
  for (const z of _kds.pizzas.values()) (porPed.get(z.pedido_id) || porPed.set(z.pedido_id, []).get(z.pedido_id)).push(z);
  for (const [pid, zs] of porPed) {
    const ped = _kds.pedidos.get(pid);
    const cw = ped?.cw_pedido_id && _kds.cw.get(ped.cw_pedido_id);
    if (!cw || ped.cancelado_em || !['confirmed', 'scheduled_confirmed', 'waiting_confirmation'].includes(cw.status)) continue;
    if (!zs.some(z => z.status === 'pronto') || zs.some(z => ['aguardando', 'em_preparo', 'finalizacao'].includes(z.status))) continue;
    const ult = Math.max(...zs.map(z => new Date(z.finalizado_em || 0).getTime()));
    if (Date.now() - ult < 20e3 || Date.now() - (_kds.cwAvisado.get(cw.id) || 0) < 60e3) continue;
    _kdsCwPronto(cw.id, { silencioso: true });
  }
}
