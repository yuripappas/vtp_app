/**
 * VTP Compras — Vai Ter Pizza!
 * kds-pedido.js — KDS Pedido (atendente) e Desempenho (gestor)
 *
 * KDS Pedido: todos os pedidos do turno em 2 colunas — Cozinha (aguardando
 * até pronto) e Logística (entrega, retirada, concluído, cancelado) — e o
 * pedido tocado aberto na terceira coluna. Daqui se reordena a fila da cozinha (a mesma ordem
 * que o pizzaiolo vê) e o gestor lança pedido interno (sócios, marketing,
 * cortesia…): vai só para a cozinha, nunca para o CW nem para vendas; a baixa
 * de estoque sai quando cada pizza fica pronta, com o motivo escolhido.
 *
 * Operação: os indicadores do topo são SÓ dos pedidos que chegaram no dia e
 * zeram na virada do turno (6h). Dias anteriores só servem de partida para a
 * previsão, até haver 3 pedidos de hoje na etapa. A previsão de pronto
 * segue o ritmo da cozinha ao vivo (montadores, montagem e forno do turno);
 * a meta só serve de ponto de partida. Pedido que deve passar do prazo ganha
 * a aura vermelha.
 *
 * Desempenho: produção, tempos e erros por pessoa e por sabor.
 */

// Base da previsão: últimos 10 pedidos de hoje em cada etapa; com menos de 3
// hoje, os 10 últimos de qualquer dia (essa base nunca vai para a tela)
const KDS_OP_N = 10;

// Dados extras de cada tela, buscados junto com a recarga do KDS
async function _kdsCarregarExtra(sb) {
  if (_kds.tela !== 'pedido') return;
  const [fechados, pzs, jor] = await Promise.all([
    sb.from('cw_pedidos').select('id,order_type,sales_channel,cw_created_at,status_timestamps,estimated_time')
      .in('status', ['closed', 'delivered', 'released', 'ready', 'waiting_to_catch'])
      .order('cw_created_at', { ascending: false }).limit(80),
    sb.from('kds_pizzas').select('pedido_id,tamanho,iniciado_em,iniciado_por,montagem_fim_em,finalizado_em').not('iniciado_em', 'is', null)
      .order('iniciado_em', { ascending: false }).limit(120),
    // quem está com a jornada aberta na montagem agora
    sb.from('kds_jornadas').select('operador_id').eq('posto', 'pizzaiolo').is('fim', null)
      .gte('inicio', _kdsInicioTurno().toISOString()),
  ]);
  const pizzas = pzs.data || [];
  const faltam = [...new Set(pizzas.map(z => z.pedido_id))].filter(id => !_kds.pedidos.has(id));
  const filaDe = new Map([..._kds.pedidos.values()].map(p => [p.id, p.entra_fila_em]));
  if (faltam.length) {
    const { data } = await sb.from('kds_pedidos').select('id,entra_fila_em').in('id', faltam);
    (data || []).forEach(p => filaDe.set(p.id, p.entra_fila_em));
  }
  const montadores = new Set((jor.data || []).map(j => j.operador_id)).size;
  _kds.opBase = { fechados: fechados.data || [], pizzas, filaDe, montadores };
}

function _kdsMedia(arr) { return arr.length ? arr.reduce((s, v) => s + v, 0) / arr.length : null; }
// O canal promete uma janela (ex.: 19:41–19:51); atraso é passar do fim dela
const KDS_JANELA_MIN = 10;
function _kdsPrometidoMin(cw) {
  if (cw.estimated_time) return cw.estimated_time + KDS_JANELA_MIN;
  const c = _kdsCfg();
  return c.metaPreparo + (cw.order_type === 'delivery' ? c.metaEntrega : 0);
}

// Retirada (e mesa): o relógio da operação para quando o pedido fica pronto —
// o tempo que o cliente leva para buscar não é nosso e não conta como atraso.
// Devolve a hora em que ficou pronto, ou null se ainda não ficou.
function _kdsProntoMs(cw, pizzas) {
  if (cw.interno || cw.order_type === 'delivery') return null;
  const ts = cw.status_timestamps || {};
  const cwMs = [ts.ready, ts.waiting_to_catch].filter(Boolean).map(t => new Date(t).getTime());
  if (cwMs.length) return Math.min(...cwMs);
  const vivas = (pizzas || []).filter(z => z.status !== 'cancelada');
  return vivas.length && vivas.every(z => z.finalizado_em) ? Math.max(...vivas.map(z => new Date(z.finalizado_em).getTime())) : null;
}

// Motor da previsão e dos alertas; `dia` leva os indicadores do topo, só de hoje
function _kdsOperacao(turnoPed = _kdsPedidosTurno()) {
  const b = _kds.opBase || { fechados: [], pizzas: [], filaDe: new Map() };
  const cfg = _kdsCfg();
  const entre = (a, z, min, max) => { const s = a && z ? _kdsSeg(a, z) : -1; return s >= min && s <= max ? s : null; };
  const ts = cw => cw.status_timestamps || {};
  const turno = _kdsInicioTurno().getTime();
  const base = l => { const v = l.filter(x => x.s != null), h = v.filter(x => x.hoje); return _kdsMedia((h.length >= 3 ? h : v).slice(0, KDS_OP_N).map(x => x.s)); };

  // Fila: chegada na fila → primeira pizza iniciada, por pedido
  const inicio = new Map();
  for (const z of b.pizzas) { const t = inicio.get(z.pedido_id); if (!t || z.iniciado_em < t) inicio.set(z.pedido_id, z.iniciado_em); }
  const filas = [...inicio.entries()].sort((x, y) => y[1].localeCompare(x[1]))
    .map(([id, ini]) => ({ s: entre(b.filaDe.get(id), ini, 0, 3 * 3600), hoje: new Date(ini).getTime() >= turno })).filter(x => x.s != null);
  const fila = base(filas);
  // Fila crescendo: compara só pedidos de hoje entre si
  const filasHoje = filas.filter(x => x.hoje).map(x => x.s);
  const filaHoje = _kdsMedia(filasHoje.slice(0, KDS_OP_N)), filaAntes = _kdsMedia(filasHoje.slice(KDS_OP_N, KDS_OP_N * 2));
  const mont = base(b.pizzas.map(z => ({ s: entre(z.iniciado_em, z.montagem_fim_em, 20, 1800), hoje: new Date(z.iniciado_em).getTime() >= turno })));

  // Pedidos que já passaram pelas etapas (CW): o mais recente primeiro
  const todos = new Map(b.fechados.map(c => [c.id, c]));
  for (const c of _kds.cw.values()) todos.set(c.id, c);
  const lista = [...todos.values()].sort((x, y) => y.cw_created_at.localeCompare(x.cw_created_at));
  const ultimos = fn => base(lista.filter(c => _kdsInicio(c)).map(c => ({ s: fn(c), hoje: new Date(c.cw_created_at).getTime() >= turno })));
  const pronto = ultimos(c => entre(_kdsInicio(c), ts(c).ready, 60, 7200));
  const deliv = c => c.order_type === 'delivery';
  const espera = ultimos(c => deliv(c) ? entre(ts(c).ready, ts(c).released, 0, 7200) : null);
  const rota = ultimos(c => deliv(c) ? entre(ts(c).released, ts(c).delivered || ts(c).closed, 60, 7200) : null);

  // Fila de agora: o pedido que espera há mais tempo para começar
  const agora = Date.now();
  const filaAgora = Math.max(0, ...[..._kds.pedidos.values()].map(p => {
    const pz = _kdsPizzasDoPedido(p.id).filter(z => z.status !== 'cancelada');
    const cw = _kdsCwDe(p);
    if (!pz.length || !pz.every(z => z.status === 'aguardando') || !_kdsNaCozinha(cw, p)) return 0;
    const t = new Date(p.entra_fila_em).getTime();
    return t <= agora ? (agora - t) / 1000 : 0;
  }));
  const gargalo = filaAgora >= 600 || (filaHoje != null && filaAntes != null && filaHoje - filaAntes >= 180);

  // Prazo configurado em cada canal: o do pedido mais recente × o real de hoje
  // (só sugere mudar depois de 3 entregas no dia)
  const dia = _kdsOperacaoDia(turnoPed.filter(o => !o.antigo && !o.cw.interno));
  dia.gargalo = gargalo;
  const real = dia.entrega?.n >= 3 ? dia.entrega.seg : 0;
  const prazos = {};
  for (const id of ['catalog', 'portal', 'ifood', 'food99']) {
    const cfgMin = lista.find(c => c.sales_channel === id && deliv(c) && c.estimated_time)?.estimated_time || null;
    prazos[id] = { cfgMin, sugestao: cfgMin && real / 60 > cfgMin + KDS_JANELA_MIN + 2 ? Math.ceil((real / 60 - KDS_JANELA_MIN) / 5) * 5 : null };
  }
  const op = { fila, filaAgora, gargalo, mont, pronto, espera, rota, prazos, cfg, dia };
  op.ritmo = _kdsRitmo(b, op, turno);
  op.proj = op.ritmo.montadores ? _kdsProjetarCozinha(op.ritmo) : null;
  return op;
}

function _kdsQuantil(a, q) { const b = [...a].sort((x, y) => x - y); return b[Math.min(b.length - 1, Math.floor(b.length * q))]; }
function _kdsMediana(a) { return a.length ? _kdsQuantil(a, .5) : null; }

// Ritmo da cozinha ao vivo: tempo de montagem por tamanho e de forno medidos
// neste turno (sem dado suficiente, os últimos dias; sem eles, a meta) e
// quantos estão montando agora. A meta só serve de ponto de partida.
function _kdsRitmo(b, op, turno) {
  const cfg = op.cfg, agora = Date.now();
  const seg = (a, z, min, max) => { const s = a && z ? _kdsSeg(a, z) : -1; return s >= min && s <= max ? s : null; };
  const hoje = b.pizzas.filter(z => new Date(z.iniciado_em).getTime() >= turno);
  const medir = (lista, fn) => lista.map(fn).filter(s => s != null);
  const tMont = {}; let fonte = 'meta';
  for (const t of ['grande', 'pequena']) {
    const h = medir(hoje.filter(z => z.tamanho === t), z => seg(z.iniciado_em, z.montagem_fim_em, 20, 1800));
    const r = medir(b.pizzas.filter(z => z.tamanho === t), z => seg(z.iniciado_em, z.montagem_fim_em, 20, 1800));
    if (h.length >= 3) { tMont[t] = _kdsMediana(h); fonte = 'hoje'; }
    else if (r.length >= 3) { tMont[t] = _kdsMediana(r); if (fonte === 'meta') fonte = 'recente'; }
    else tMont[t] = cfg.metaMontagem * 60 * (t === 'pequena' ? .8 : 1);
  }
  const fh = medir(hoje, z => seg(z.montagem_fim_em, z.finalizado_em, 60, 1800));
  const fr = medir(b.pizzas, z => seg(z.montagem_fim_em, z.finalizado_em, 60, 1800));
  const forno = fh.length >= 3 ? _kdsMediana(fh) : fr.length >= 3 ? _kdsMediana(fr)
    : Math.max(300, (op.pronto ?? cfg.metaPreparo * 60) - (op.fila ?? 0) - (op.mont ?? tMont.grande));
  // montando agora: jornadas abertas na montagem, quem começou pizza nos últimos 20 min ou está com uma na mão
  const recentes = new Set(hoje.filter(z => z.iniciado_por && agora - new Date(z.iniciado_em).getTime() < 20 * 60e3).map(z => z.iniciado_por));
  const naMao = [..._kds.pizzas.values()].filter(z => z.status === 'em_preparo').length;
  const montadores = Math.max(b.montadores || 0, recentes.size, naMao);
  return { tMont, forno, montadores, fonte };
}

// Quando cada pedido da fila fica pronto, no ritmo de agora: as pizzas vão para
// o primeiro montador livre, na ordem da fila, e depois o forno.
function _kdsProjetarCozinha(r) {
  const agora = Date.now();
  const dur = z => r.tMont[z.tamanho] || r.tMont.grande;
  const falta = z => Math.max(30, dur(z) - _kdsSeg(z.iniciado_em));
  const livre = [..._kds.pizzas.values()].filter(z => z.status === 'em_preparo').map(z => agora + falta(z) * 1000);
  while (livre.length < r.montadores) livre.push(agora);
  const fim = new Map();
  for (const { ped, pizzas, cancelado } of _kdsFilaPizzaiolo()) {
    if (cancelado) continue;
    let pronto = 0;
    for (const z of pizzas) {
      if (z.status === 'em_preparo') { pronto = Math.max(pronto, agora + falta(z) * 1000); continue; }
      if (z.status !== 'aguardando') { if (z.montagem_fim_em) pronto = Math.max(pronto, new Date(z.montagem_fim_em).getTime()); continue; }
      livre.sort((x, y) => x - y);
      const ini = Math.max(livre[0], agora, new Date(ped.entra_fila_em).getTime());
      livre[0] = ini + dur(z) * 1000;
      pronto = Math.max(pronto, livre[0]);
    }
    fim.set(ped.id, pronto + r.forno * 1000);
  }
  return fim;
}

// Previsão de entrega de um pedido em aberto, pelas médias de agora
function _kdsPrevisao(o, op) {
  const { cw, ped, st } = o;
  if (cw.interno || ['cancelado', 'agendado'].includes(st)) return {};
  const cfg = _kdsCfg();
  const prometido = new Date(_kdsInicio(cw)).getTime() + _kdsPrometidoMin(cw) * 60e3;
  const ts = cw.status_timestamps || {};
  const retPronto = _kdsProntoMs(cw, o.pizzas);
  if (retPronto && st === 'concluido') return { prometido, atrasado: retPronto > prometido };
  // Pronto esperando o cliente: nada mais a prever nem a alertar
  if (retPronto && ['pronto', 'retirada'].includes(st)) return { prometido };
  if (st === 'concluido') {
    const fim = ts.delivered || ts.closed;
    return { prometido, atrasado: !!fim && new Date(fim).getTime() > prometido };
  }
  const agora = Date.now();
  const fila = op.fila ?? 300, mont = op.mont ?? 240;
  const forno = Math.max(300, (op.pronto ?? cfg.metaPreparo * 60) - fila - mont);
  const espera = op.espera ?? 300, rota = op.rota ?? cfg.metaEntrega * 60;
  // Pronto: pela fila projetada no ritmo de agora; sem ritmo medido, pelas médias
  const r = op.ritmo;
  let prontoEm = null;
  if (ped && op.proj?.has(ped.id)) prontoEm = op.proj.get(ped.id);
  else if (st === 'finalizacao' && r) {
    const fimMont = Math.max(0, ..._kdsPizzasDoPedido(ped?.id).map(z => z.montagem_fim_em ? new Date(z.montagem_fim_em).getTime() : 0));
    prontoEm = Math.max(agora + 60e3, (fimMont || agora) + r.forno * 1000);
  } else if (['aguardando', 'em_preparo', 'finalizacao'].includes(st)) {
    let resto = 0;
    if (st === 'aguardando') resto = Math.max(60, fila - _kdsSeg(ped?.entra_fila_em || _kdsInicio(cw))) + mont + forno;
    else if (st === 'em_preparo') resto = mont / 2 + forno;
    else resto = forno / 2;
    prontoEm = agora + resto * 1000;
  }
  // O preparo cadastrado no app é o prazo para ficar pronto
  const prazoPronto = new Date(_kdsInicio(cw)).getTime() + cfg.metaPreparo * 60e3;
  let previsto = prontoEm ?? agora;
  if (cw.order_type === 'delivery') {
    if (st === 'entrega') previsto = agora + Math.max(120, rota - _kdsSeg(ts.released)) * 1000;
    else previsto += (espera + rota) * 1000;
  }
  const atrasado = agora > prometido;
  return { prometido, previsto, atrasado, risco: !atrasado && previsto > prometido,
    prontoEm, prazoPronto, riscoPronto: prontoEm != null && agora <= prazoPronto && prontoEm > prazoPronto };
}

const KDS_CANAIS = [['catalog', 'Site'], ['portal', 'Portal'], ['ifood', 'iFood'], ['food99', '99Food']];
function _kdsCanalNome(cw) {
  if (cw.interno) return 'Interno';
  return (KDS_CANAIS.find(([id]) => id === cw.sales_channel) || [])[1] || (/keeta/i.test(cw.sales_channel || '') ? 'Keeta' : 'Site');
}

// Indicadores de um dia, na ordem em que o pedido anda: média e, embaixo, a meta
function _kdsHtmlOperacao(op, emRisco) {
  const c = op.cfg;
  const cel = (lbl, dica, seg, meta, extra = '', metaTxt = 'meta') => {
    const min = seg == null ? null : Math.round(seg / 60);
    return `<div class="kds-op-cel${min > meta ? ' alto' : ''}${extra}" title="${dica}"><span>${lbl}</span><b>${min == null ? '—' : `${min} min`}</b><small>${metaTxt} ${meta}</small></div>`;
  };
  return `<section class="kds-op" aria-label="Indicadores do dia">
    <div class="kds-op-grupo kds-op-tempos"><h4>${lc('clock', 15)}<span>Tempo médio</span><small>${op.titulo || 'hoje'}</small></h4>
      ${cel(`${op.gargalo ? '<i class="kds-sonar"></i>' : ''}Na fila`, 'Da chegada na cozinha até começar a montar', op.fila, c.metaFila, op.gargalo ? ' gargalo' : '')}
      ${cel('Montagem', 'Tempo para montar cada pizza', op.mont, c.metaMontagem)}
      ${cel('Pedido pronto', 'Da chegada do pedido até ficar pronto', op.pronto, c.metaPreparo)}
      ${cel('Espera motoboy', 'Do pedido pronto até sair para entrega', op.espera, c.metaEspera)}
      ${cel('Entrega total', 'Da chegada do pedido até o cliente receber', op.entrega?.seg, op.entrega?.prazo ?? c.metaPreparo + c.metaEntrega, ' destaque', 'prazo')}</div>
    <div class="kds-op-grupo kds-op-result"><h4>${lc('check-circle', 15)}<span>Concluídos</span><small>${op.titulo || 'hoje'}</small></h4>
      <div class="kds-op-cel${op.noPrazo ? ' ok' : ''}"><span>No prazo</span><b>${op.noPrazo}</b></div>
      <div class="kds-op-cel${op.atrasado ? ' alto' : ''}"><span>Atrasados</span><b>${op.atrasado}</b></div>
      ${emRisco ? `<div class="kds-op-cel alto risco"><span><i class="kds-sonar"></i>Em risco</span><b>${emRisco}</b></div>` : ''}</div>
  </section>`;
}

function _kdsFiltrarPed(f) { _kds.filtroPed = _kds.filtroPed === f ? null : f; _kdsRender(); }
function _kdsHtmlResumo(turno, op) {
  const ext = turno.filter(o => !o.cw.interno && !o.antigo);
  const validos = ext.filter(o => o.st !== 'cancelado');
  const canc = ext.length - validos.length;
  const f = _kds.filtroPed || null;
  const chip = (id, nome, n, extra = '', cls = '') => `<button class="kds-res-chip${cls}${f === id ? ' on' : ''}" onclick="_kdsFiltrarPed(${id ? `'${id}'` : 'null'})"><b>${nome}</b> ${n}${extra}</button>`;
  const prazo = pz => pz?.cfgMin ? `<small${pz.sugestao ? ` title="O tempo real de hoje pede ${pz.sugestao} min"` : ''}>prazo ${pz.cfgMin}</small>` : '';
  return `<div class="kds-res">
    ${chip(null, 'Pedidos', validos.length, '', ' kds-res-tot')}
    ${KDS_CANAIS.map(([id, nome]) => chip(id, nome, validos.filter(o => o.cw.sales_channel === id).length, prazo(op?.prazos?.[id]), op?.prazos?.[id]?.sugestao ? ' alto' : '')).join('')}
    ${chip('cancelados', 'Cancelados', canc, '', canc ? ' canc' : '')}
  </div>`;
}

// ── Pedidos do turno com status e coluna ───────────────────────
// O dia do pedido é o da CHEGADA (turno das 6h às 6h), nunca o da finalização.
// Pedido de outro dia só aparece hoje se ainda estiver ativo no CW (agendado,
// por exemplo): vem com a data no card e fora da contagem. Pizza esquecida de
// pedido já encerrado continua na Finalização, para ser concluída lá.

function _kdsPedidosTurno() {
  const ini = _kdsInicioTurno().getTime();
  const porCw = new Map([..._kds.pedidos.values()].filter(p => p.cw_pedido_id).map(p => [p.cw_pedido_id, p]));
  const out = [];
  for (const cw of _kds.cw.values()) {
    if (_kdsSemPagamento(cw)) continue;                     // cozinha ainda não viu (ou nunca viu)
    const ped = porCw.get(cw.id) || null;
    const antigo = new Date(cw.cw_created_at).getTime() < ini;
    if (antigo && !_kdsNaCozinha(cw, ped)) continue;
    const pizzas = ped ? _kdsPizzasDoPedido(ped.id) : [];
    out.push({ ped, cw, pizzas, antigo, st: _kdsStatusPedido(cw, ped, pizzas) });
  }
  for (const ped of _kds.pedidos.values()) {
    if (ped.origem !== 'interno') continue;
    const antigo = new Date(ped.created_at).getTime() < ini;
    if (antigo && (ped.cancelado_em || ped.concluido_em)) continue;
    const cw = _kdsCwDe(ped);
    const pizzas = _kdsPizzasDoPedido(ped.id);
    out.push({ ped, cw, pizzas, antigo, st: _kdsStatusPedido(cw, ped, pizzas) });
  }
  return out;
}

// ── Histórico: os pedidos de um dia anterior, pela chegada ─────
// A operação de hoje segue viva por baixo (som, VTP, recarga). Sem toque na
// tela por 5 min o aparelho volta sozinho para hoje.

const KDS_DIA_VOLTA_MS = 5 * 60e3;
function _kdsDiaIso(d) { return `${d.getFullYear()}-${_kdsPad(d.getMonth() + 1)}-${_kdsPad(d.getDate())}`; }
function _kdsHojeIso() { return _kdsDiaIso(_kdsInicioTurno()); }
function _kdsDiaData(iso) { const [a, m, d] = iso.split('-').map(Number); return new Date(a, m - 1, d, 6); }
function _kdsDiaNome(iso) {
  return _kdsDiaData(iso).toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: '2-digit' }).replace('.', '').replace(/^./, c => c.toUpperCase());
}
function _kdsDiaPassar(n) {
  const d = _kdsDiaData(_kds.dia || _kdsHojeIso()); d.setDate(d.getDate() + n);
  _kdsVerDia(_kdsDiaIso(d));
}

async function _kdsVerDia(iso) {
  const hoje = _kdsHojeIso();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || '') || iso >= hoje) iso = null;
  if (iso === (_kds.dia || null)) return;
  _kds.dia = iso; _kds.diaPed = null; _kds.diaOp = null; _kds.diaErro = false;
  _kds.pedSel = null; _kds.filtroPed = null;
  if (iso && typeof _vtp === 'object') _vtp.aberto = false;   // só volta a abrir se surgir aviso novo
  _kdsDiaToque();
  _kdsRender();
  if (!iso) return;
  try {
    const ini = _kdsDiaData(iso), fim = new Date(ini); fim.setDate(fim.getDate() + 1);
    const sb = _kdsDb(), de = ini.toISOString(), ate = fim.toISOString();
    const [cwR, intR] = await Promise.all([
      sb.from('cw_pedidos').select(KDS_CW_CAMPOS).gte('cw_created_at', de).lt('cw_created_at', ate).order('cw_created_at').limit(1000),
      sb.from('kds_pedidos').select('*').eq('origem', 'interno').gte('created_at', de).lt('created_at', ate),
    ]);
    if (cwR.error || intR.error) throw cwR.error || intR.error;
    const cws = cwR.data || [];
    const pedR = cws.length ? await sb.from('kds_pedidos').select('*').in('cw_pedido_id', cws.map(c => c.id)) : { data: [] };
    if (pedR.error) throw pedR.error;
    const peds = [...(pedR.data || []), ...(intR.data || [])];
    const pzR = peds.length ? await sb.from('kds_pizzas').select('*').in('pedido_id', peds.map(p => p.id)).order('seq').limit(1000) : { data: [] };
    if (pzR.error) throw pzR.error;
    if (_kds.dia !== iso) return;   // trocou de dia enquanto carregava
    const pzDe = id => (pzR.data || []).filter(z => z.pedido_id === id);
    const monta = (cw, ped) => {
      const pizzas = ped ? pzDe(ped.id) : [];
      return { ped, cw, pizzas, st: _kdsStatusPedido(cw, ped, pizzas) };
    };
    _kds.diaPed = [
      ...cws.map(cw => monta(cw, peds.find(p => p.cw_pedido_id === cw.id) || null)),
      ...(intR.data || []).map(p => monta(_kdsCwDe(p), p)),
    ];
    _kds.diaOp = _kdsOperacaoDia(_kds.diaPed);
    _kds.diaPed.forEach(o => { o.prev = _kdsPrevisao(o, _kds.diaOp); });
  } catch (e) {
    console.warn('[kds] dia', e);
    if (_kds.dia !== iso) return;
    _kds.diaErro = true;
  }
  if (_kdsAtivo() && _kds.tela === 'pedido') _kdsRender();
}

// Volta para hoje: aparelho esquecido num dia antigo esconderia os pedidos novos
function _kdsDiaToque() {
  clearTimeout(_kds.diaTimer);
  if (_kds.dia) _kds.diaTimer = setTimeout(() => _kdsVerDia(null), KDS_DIA_VOLTA_MS);
}
['pointerdown', 'keydown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { if (_kds.dia) _kdsDiaToque(); }, { passive: true }));

// Médias do dia escolhido, nas mesmas etapas da operação ao vivo
function _kdsOperacaoDia(lista) {
  const cfg = _kdsCfg();
  const ent = (a, z, min, max) => { const s = a && z ? _kdsSeg(a, z) : -1; return s >= min && s <= max ? s : null; };
  const med = fn => _kdsMedia(lista.filter(o => o.st !== 'cancelado').map(fn).filter(s => s != null));
  const ts = o => o.cw.status_timestamps || {}, deliv = o => o.cw.order_type === 'delivery';
  const iniciou = o => o.pizzas.map(z => z.iniciado_em).filter(Boolean).sort()[0];
  // iFood e 99Food não gravam "entregue", só "concluído": vale o mesmo horário do card
  const fim = o => ts(o).delivered || ts(o).closed;
  const entregues = lista.filter(o => deliv(o) && o.st === 'concluido')
    .map(o => ({ s: ent(_kdsInicio(o.cw), fim(o), 300, 3 * 3600), prazo: _kdsPrometidoMin(o.cw) })).filter(x => x.s != null);
  // mesma régua das duas listas: todo pedido concluído, pelo horário que o card mostra
  const fechados = lista.filter(o => _kdsResultado(o));
  const atrasado = fechados.filter(o => _kdsResultado(o)?.atraso).length;
  return {
    cfg, gargalo: false, atrasado, noPrazo: fechados.length - atrasado,
    fila: med(o => ent(o.ped?.entra_fila_em, iniciou(o), 0, 3 * 3600)),
    mont: _kdsMedia(lista.flatMap(o => o.pizzas).map(z => ent(z.iniciado_em, z.montagem_fim_em, 20, 1800)).filter(s => s != null)),
    pronto: med(o => ent(_kdsInicio(o.cw), ts(o).ready, 60, 7200)),
    espera: med(o => deliv(o) ? ent(ts(o).ready, ts(o).released, 0, 7200) : null),
    entrega: entregues.length ? { n: entregues.length, seg: _kdsMedia(entregues.map(x => x.s)), prazo: Math.round(_kdsMedia(entregues.map(x => x.prazo))) } : null,
  };
}

function _kdsHtmlDia() {
  const hoje = _kdsHojeIso(), dia = _kds.dia || hoje;
  return `<div class="kds-dia${_kds.dia ? ' passado' : ''}" role="group" aria-label="Dia dos pedidos">
    <button class="kds-dia-seta" onclick="_kdsDiaPassar(-1)" aria-label="Dia anterior" title="Dia anterior">${lc('chevron-left', 18)}</button>
    <label class="kds-dia-data" title="Escolher o dia">${lc('calendar', 16)}<span>${_kds.dia ? _kdsDiaNome(dia) : 'Hoje'}</span>
      <input type="date" value="${dia}" max="${hoje}" aria-label="Escolher o dia" onclick="try{this.showPicker()}catch(_){}" onchange="if(this.value)_kdsVerDia(this.value)"></label>
    <button class="kds-dia-seta" onclick="_kdsDiaPassar(1)" ${_kds.dia ? '' : 'disabled'} aria-label="Próximo dia" title="Próximo dia">${lc('chevron-right', 18)}</button>
    ${_kds.dia ? '<button class="d-btn d-btn-sm d-btn-primary kds-dia-hoje" onclick="_kdsVerDia(null)">Voltar para hoje</button>' : ''}
  </div>`;
}

function _kdsBebidas(cw) {
  const out = [];
  for (const it of cw.items || []) {
    if (it.status === 'canceled') continue;
    const subs = it.items?.length ? it.items.filter(s => s.status !== 'canceled') : [it];
    for (const sub of subs) {
      const r = typeof _vInterpretarItem === 'function' ? _vInterpretarItem(sub) : { pizzas: [], bebidas: [] };
      const q = (it.quantity || 1) * (sub !== it ? (sub.quantity || 1) : 1);
      (r.bebidas || []).forEach(b => out.push({ nome: b.nome, qtd: (b.qtd || 1) * (b.nome === sub.name ? (sub !== it ? (it.quantity || 1) : 1) : q) }));
      if (!r.pizzas?.length && !(r.bebidas || []).length) out.push({ nome: sub.name, qtd: q });
    }
  }
  return out;
}

function _kdsMinutos(o) {
  const retPronto = o.st === 'cancelado' ? null : ['concluido', 'pronto', 'retirada'].includes(o.st) ? _kdsProntoMs(o.cw, o.pizzas) : null;
  const fim = retPronto ? new Date(retPronto).toISOString() : ['concluido', 'cancelado'].includes(o.st)
    ? (o.cw.status_timestamps?.[o.cw.status] || o.ped?.concluido_em || o.ped?.cancelado_em) : null;
  const de = o.st === 'agendado' || o.ped?.origem === 'interno' ? (o.ped?.entra_fila_em || _kdsInicio(o.cw)) : _kdsInicio(o.cw);
  return { de, fim };
}

const KDS_LOGISTICA = ['entrega', 'retirada', 'concluido', 'cancelado'];
function _kdsColPed(st) { return KDS_LOGISTICA.includes(st) ? 'logistica' : 'cozinha'; }
function _kdsLargo() { return window.matchMedia('(min-width: 900px)').matches; }

// ── Rota sugerida: dois deliverys que podem sair juntos ─────────
// Só sugestão — nada muda no Cardápio Web. Regras (Yuri, 25/12):
//  · entrega própria (iFood/99 com entregador deles ficam de fora)
//  · no máximo 2 pedidos por rota e 5 pizzas somadas
//  · até 1 km entre os dois endereços (linha reta)
//  · nenhum dos dois atrasa mais de 8 min por ir junto: a espera pelo outro
//    ficar pronto + o desvio de quem é entregue em segundo lugar
const KDS_LOJA = [-9.6559966, -35.7212154];   // Av. Dona Constança de Góes Monteiro, 208 — Poço (pino do Google Maps, em frente à loja)
const KDS_ROTA_KM = 1, KDS_ROTA_PIZZAS = 5, KDS_ROTA_ATRASO_MIN = 8;
const KDS_ROTA_MIN_KM = 3;                // ~ minutos de moto por km em linha reta
const KDS_ROTA_ST = ['aguardando', 'em_preparo', 'finalizacao', 'pronto'];

function _kdsKm(a, b) {
  const r = Math.PI / 180, dLa = (b[0] - a[0]) * r, dLo = (b[1] - a[1]) * r;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLo / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}
function _kdsCoord(cw) {
  const a = cw.delivery_address || {};
  const c = [parseFloat(a.latitude), parseFloat(a.longitude)];
  // alguns endereços chegam sem posição real (-10/-36): fora de 20 km da loja é ignorado
  return c.every(Number.isFinite) && _kdsKm(KDS_LOJA, c) <= 20 ? c : null;
}
function _kdsNPizzas(o) {
  return o.pizzas.length ? o.pizzas.filter(z => z.status !== 'cancelada').length : _kdsExtrairPizzas(o.cw).length;
}
// Quando fica (ou ficou) pronto: real se já está, senão a previsão da cozinha
function _kdsRotaProntoMs(o) {
  if (o.st === 'pronto') {
    const ts = o.cw.status_timestamps || {};
    if (ts.ready) return new Date(ts.ready).getTime();
    const fim = o.pizzas.filter(z => z.finalizado_em).map(z => new Date(z.finalizado_em).getTime());
    return fim.length ? Math.max(...fim) : Date.now();
  }
  return o.prev?.prontoEm ?? null;
}
// Melhor ordem de entrega para o par e o atraso que cada um sofre (min)
function _kdsRotaPar(a, b) {
  const km = _kdsKm(a.c, b.c);
  if (km > KDS_ROTA_KM || a.nPz + b.nPz > KDS_ROTA_PIZZAS) return null;
  const sai = Math.max(a.pronto, b.pronto);
  let melhor = null;
  for (const [p, s] of [[a, b], [b, a]]) {
    const espP = (sai - p.pronto) / 60e3, espS = (sai - s.pronto) / 60e3;
    const desvio = Math.max(0, (_kdsKm(KDS_LOJA, p.c) + km - _kdsKm(KDS_LOJA, s.c)) * KDS_ROTA_MIN_KM);
    const pior = Math.max(espP, espS + desvio);
    if (!melhor || pior < melhor.pior) melhor = { primeiro: p, segundo: s, pior, km, espera: Math.max(espP, espS) };
  }
  return melhor.pior <= KDS_ROTA_ATRASO_MIN ? melhor : null;
}
function _kdsCalcularRotas(turno) {
  const cand = turno.filter(o => !o.cw.interno && o.cw.order_type === 'delivery' && o.cw.delivered_by === 'merchant'
      && KDS_ROTA_ST.includes(o.st)).map(o => ({ o, id: o.cw.id, c: _kdsCoord(o.cw), nPz: _kdsNPizzas(o), pronto: _kdsRotaProntoMs(o) }))
    .filter(x => x.c && x.pronto && x.nPz <= KDS_ROTA_PIZZAS);
  const porId = new Map(cand.map(x => [x.id, x]));
  const ant = _kds.rotas || new Map(), usados = new Set(), novas = new Map();
  const fixar = r => {
    usados.add(r.primeiro.id); usados.add(r.segundo.id);
    for (const [eu, outro] of [[r.primeiro, r.segundo], [r.segundo, r.primeiro]])
      novas.set(eu.id, { com: outro.id, num: outro.o.cw.display_id, bairro: outro.o.cw.delivery_address?.neighborhood || '',
        km: r.km, primeiro: r.primeiro.o.cw.display_id, espera: Math.round(r.espera), pior: Math.round(r.pior) });
  };
  // a sugestão que já estava na tela continua enquanto valer (não fica trocando)
  for (const [id, r] of ant) {
    const a = porId.get(id), b = porId.get(r.com);
    if (!a || !b || usados.has(id) || usados.has(r.com)) continue;
    const par = _kdsRotaPar(a, b);
    if (par) fixar(par);
  }
  const pares = [];
  for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
    if (usados.has(cand[i].id) || usados.has(cand[j].id)) continue;
    const par = _kdsRotaPar(cand[i], cand[j]);
    if (par) pares.push(par);
  }
  pares.sort((x, y) => x.pior - y.pior || x.km - y.km);
  for (const r of pares) if (!usados.has(r.primeiro.id) && !usados.has(r.segundo.id)) fixar(r);
  _kds.rotas = novas;
}
function _kdsDistTxt(km) { return km < 1 ? `${Math.max(50, Math.round(km * 1000 / 50) * 50)} m` : `${km.toFixed(1).replace('.', ',')} km`; }
function _kdsTagRota(cw) {
  const r = !_kds.dia && _kds.rotas?.get(cw.id);
  return r ? `<span class="kds-pc-rota">${lc('bike', 13)} Sai com #${_kdsEsc(r.num)} · ${_kdsDistTxt(r.km)}</span>` : '';
}
function _kdsSecRota(cw) {
  const r = !_kds.dia && _kds.rotas?.get(cw.id);
  if (!r) return '';
  return _kdsSecao('bike', 'Rota sugerida', `
    <div class="kds-det-rota">
      <b>Pode sair junto com o #${_kdsEsc(r.num)}</b>
      <span>${_kdsEsc(r.bairro)}${r.bairro ? ' · ' : ''}${_kdsDistTxt(r.km)} de distância</span>
      <span>Entregar primeiro o <b>#${_kdsEsc(r.primeiro)}</b>${r.espera ? ` · um espera o outro ~${r.espera} min` : ''}</span>
      <small>Sugestão: atraso máximo estimado de ${r.pior} min para um dos dois.</small>
    </div>`);
}

function _kdsHtmlPedidoTela() {
  const q = (_kds.busca || '').trim().toLowerCase();
  const turno = _kdsPedidosTurno();
  _kds.op = _kds.carregou ? _kdsOperacao(turno) : null;
  turno.forEach(o => { o.prev = _kds.op ? _kdsPrevisao(o, _kds.op) : {}; });
  if (_kds.carregou) _kdsCalcularRotas(turno);
  const emRisco = turno.filter(o => o.prev.risco).length;
  _kds.turnoPed = turno;   // o VTP lê daqui (sempre hoje, mesmo vendo outro dia)
  const passado = !!_kds.dia;
  const base = passado ? _kds.diaPed || [] : turno;
  const f = _kds.filtroPed;
  const todos = base.filter(o => !f
      || (f === 'cancelados' ? o.st === 'cancelado' : o.cw.sales_channel === f && o.st !== 'cancelado'))
    .filter(o => !q
    || String(o.cw.display_id ?? '').toLowerCase().includes(q.replace('#', ''))
    || String(o.cw.customer_name || '').toLowerCase().includes(q));
  const col = { cozinha: [], logistica: [] };
  // Dia anterior: o que deu errado de um lado, o que saiu no prazo do outro
  todos.forEach(o => col[passado ? (o.st === 'cancelado' || _kdsResultado(o)?.atraso ? 'cozinha' : 'logistica') : _kdsColPed(o.st)].push(o));
  const ordemCoz = st => st === 'pronto' ? 0 : st === 'agendado' ? 2 : 1;
  col.cozinha.sort((a, b) => ordemCoz(a.st) - ordemCoz(b.st)
    || (a.st === 'pronto' ? new Date(a.cw.cw_created_at) - new Date(b.cw.cw_created_at) : (a.ped?.prioridade ?? 9e12) - (b.ped?.prioridade ?? 9e12)));
  col.logistica.sort((a, b) => KDS_LOGISTICA.indexOf(a.st) - KDS_LOGISTICA.indexOf(b.st) || new Date(b.cw.cw_created_at) - new Date(a.cw.cw_created_at));
  if (passado) Object.values(col).forEach(l => l.sort((a, b) => (a.st === 'cancelado') - (b.st === 'cancelado') || new Date(b.cw.cw_created_at) - new Date(a.cw.cw_created_at)));
  // dia sem os horários gravados não afirma que foi no prazo
  const nomes = passado ? { cozinha: 'Atrasados e cancelados', logistica: col.logistica.every(_kdsResultado) ? 'No prazo' : 'Concluídos' } : { cozinha: 'Cozinha', logistica: 'Logística' };
  const pronto = passado ? !!_kds.diaPed : _kds.carregou;
  if (!['cozinha', 'logistica'].includes(_kds.colunaPed)) _kds.colunaPed = 'cozinha';

  const coluna = (id, titulo, lista) => `
    <section class="kds-pcol${_kds.colunaPed === id ? ' on' : ''}">
      <h3>${titulo} <span>${lista.length}</span></h3>
      <div class="kds-pcol-lista" data-kds-scroll="${id}">${lista.length ? lista.map(_kdsHtmlCardPed).join('') : '<div class="kds-ficha-vazia">Nenhum pedido.</div>'}</div>
    </section>`;

  return `<div class="kds kds-pedido${passado ? ' kds-passado' : ''}">
    ${_kdsHtmlTop('KDS Pedido')}
    <div class="kds-pbar">
      <div class="kds-pbar-busca">
        <input class="kds-input" placeholder="Buscar cliente ou pedido" value="${_kdsEsc(_kds.busca || '')}" oninput="_kds.busca=this.value;_kdsRefazerColunas()">
        ${_kdsHtmlDia()}
        ${!passado && _kdsPode('Pedido interno') ? `<button class="d-btn d-btn-primary" onclick="_kdsNovoInterno()">Novo pedido</button>` : ''}
      </div>
      ${pronto ? _kdsHtmlResumo(base, passado ? null : _kds.op) : ''}
    </div>
    ${passado ? (_kds.diaOp ? _kdsHtmlOperacao({ ..._kds.diaOp, titulo: _kdsDiaNome(_kds.dia) }, 0) : '') : _kds.op ? _kdsHtmlOperacao(_kds.op.dia, emRisco) : ''}
    <div class="kds-ptabs">
      ${[['cozinha', nomes.cozinha, col.cozinha], ['logistica', nomes.logistica, col.logistica]].map(([id, t, l]) =>
        `<button class="${_kds.colunaPed === id ? 'on' : ''}" onclick="_kds.colunaPed='${id}';_kdsRender()">${t} <span>${l.length}</span></button>`).join('')}
    </div>
    <div class="kds-pcols" id="kdsPcols">
      ${!pronto ? `<div class="kds-vazio" style="grid-column:1/-1">${passado && _kds.diaErro ? 'Não foi possível carregar este dia. Verifique a internet e escolha o dia de novo.' : 'Carregando pedidos…'}</div>`
        : coluna('cozinha', nomes.cozinha, col.cozinha) + coluna('logistica', nomes.logistica, col.logistica)
          + `<section class="kds-pcol kds-pcol-det"><h3 aria-hidden="true">&nbsp;</h3><div class="kds-pcol-lista kds-ped-painel" id="kdsPedPainel" data-kds-scroll="painel">${_kdsHtmlPainel()}</div></section>`}
    </div>
  </div>`;
}

function _kdsHtmlPainel() {
  const o = _kds.pedSel && _kdsAcharPedido(_kds.pedSel);
  if (!o) return `<div class="kds-ped-painel-vazio">${lc('clipboard-list', 28)}<span>Toque num pedido para ver aqui</span></div>`;
  return `<div class="kds-det">
    <button class="kds-dlg-x" onclick="_kdsFecharPainel()">${KDS_SVG.x}</button>
    ${_kdsHtmlDetalhe(o)}</div>`;
}
function _kdsAbrirPed(ref) {
  if (!_kdsLargo()) return _kdsAbrirModal({ tipo: 'ped-det', ref });
  _kds.pedSel = ref;
  document.querySelectorAll('.kds-pc[data-ref]').forEach(b => b.classList.toggle('kds-pc-sel', b.dataset.ref === ref));
  _kdsRefazerPainel(true);
}
function _kdsFecharPainel() {
  _kds.pedSel = null;
  document.querySelectorAll('.kds-pc-sel').forEach(b => b.classList.remove('kds-pc-sel'));
  _kdsRefazerPainel(true);
}
function _kdsRefazerPainel(topo) {
  const box = document.getElementById('kdsPedPainel');
  if (!box) return;
  const y = box.scrollTop;
  box.innerHTML = _kdsHtmlPainel();
  box.scrollTop = topo ? 0 : y;
}

// Altura fixa em tela larga: topo parado, cada coluna rola sozinha
// Tela fixa na altura da janela: só as listas de cards rolam (Pedido em tela
// larga; Pizzaiolo e Finalização a partir do tablet)
function _kdsAjustarAltura() {
  const el = document.querySelector('#page-kds .kds-pedido, #page-kds .kds-pizzaiolo, #page-kds .kds-finalizacao');
  if (!el) return;
  const pedido = el.classList.contains('kds-pedido');
  const fixo = pedido ? _kdsLargo() : window.innerWidth >= 700;
  if (!pedido) el.classList.toggle('kds-fixo', fixo);
  if (!fixo) { el.style.height = ''; return; }
  const top = el.getBoundingClientRect().top + window.scrollY;
  el.style.height = `calc(100dvh - ${Math.max(0, top)}px${document.body.classList.contains('kds-full') ? '' : ' - 16px'})`;
}
window.addEventListener('resize', () => { if (['pedido', 'pizzaiolo', 'finalizacao'].includes(_kds.tela)) _kdsAjustarAltura(); });

// Busca: redesenha só as colunas, sem perder o foco do campo
function _kdsRefazerColunas() {
  const box = document.getElementById('kdsPcols');
  if (!box) return;
  const tmp = document.createElement('div');
  tmp.innerHTML = _kdsHtmlPedidoTela();
  const voltar = _kdsGuardarScroll();
  box.innerHTML = tmp.querySelector('#kdsPcols').innerHTML;
  voltar();
  if (typeof _vtpAtualizar === 'function') _vtpAtualizar();
  document.querySelectorAll('.kds-ptabs button span').forEach((s, i) => { s.textContent = tmp.querySelectorAll('.kds-ptabs button span')[i]?.textContent || ''; });
  _kdsTick();
}

function _kdsHtmlCardPed(o) {
  const { cw, ped, st } = o;
  const prev = o.prev || {};
  const { de, fim } = _kdsMinutos(o);
  const limite = cw.interno ? 9999 : _kdsPrometidoMin(cw);
  const beb = cw.interno ? [] : _kdsBebidas(cw);
  const ref = ped ? ped.id : 'cw-' + cw.id;
  const tempo = st === 'agendado'
    ? `<span class="kds-pc-tempo">${new Date(ped.entra_fila_em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>`
    : fim ? `<span class="kds-pc-tempo${prev.atrasado ? ' atraso' : ''}"><i></i>${Math.max(0, Math.round(_kdsSeg(de, fim) / 60))} min</span>`
    : `<span class="kds-pc-tempo" data-kds-desde="${de}" data-kds-fmt="pmin" data-kds-limite="${limite}"><i></i><span></span></span>`;
  const canal = cw.interno ? _kdsHtmlCanal(cw)
    : `<span class="kds-pc-canal kds-pc-canal-${_kdsEsc(cw.sales_channel || 'catalog')}">${_kdsCanalNome(cw)}${cw.external_display_id && ['ifood', 'food99'].includes(cw.sales_channel) ? ' ' + _kdsEsc(cw.external_display_id) : ''}</span>`;
  const total = cw.total != null ? `<span class="kds-pc-valor">${_kdsBrl(cw.total)}</span>` : '';
  const nPz = o.pizzas.length ? o.pizzas.filter(z => z.status !== 'cancelada').length : _kdsExtrairPizzas(cw).length;
  const nBeb = beb.reduce((s, b) => s + b.qtd, 0);
  const res = _kdsResultado(o);
  const cls = 'kds-pc' + (prev.risco ? ' kds-pc-risco' : st === 'pronto' ? ' kds-pc-pronto' : '') + (_kds.pedSel === ref ? ' kds-pc-sel' : '') + (res?.atraso ? ' kds-pc-atrasou' : '');
  const espCliente = ['pronto', 'retirada'].includes(st) ? _kdsProntoMs(cw, o.pizzas) : null;
  const faixa = espCliente ? `<span class="kds-pc-fim">${lc('check-circle', 14)}<span>Pronto às <b>${_kdsHora(espCliente)}</b></span><span class="kds-pc-fim-min">Aguardando cliente</span></span>` : res ? `<span class="kds-pc-fim${res.atraso ? ' atraso' : ''}">${res.atraso ? '<i class="kds-sonar"></i>' : lc('check-circle', 14)}
      <span>${res.verbo} às <b>${_kdsHora(res.t)}</b></span>${res.min ? `<span class="kds-pc-fim-min"><b>${res.min} min</b>${res.atraso ? ` · atrasou ${res.atraso} min` : ''}</span>` : ''}</span>` : '';
  return `
    <button class="${cls}" data-ref="${ref}" onclick="_kdsAbrirPed('${ref}')">
      ${faixa}
      <span class="kds-pc-ico">${_kdsIcoTipo(cw)}</span>
      <span class="kds-pc-info">
        <span class="kds-pc-l1"><b>#${_kdsEsc(cw.display_id)}</b> <span>${_kdsEsc(cw.customer_name || 'Cliente')}</span></span>
        <span class="kds-pc-l2">${canal}${total}</span>
        <span class="kds-pc-l3">${nPz ? `<span class="kds-pc-pz">${KDS_SVG.pizza.replace(/width="20" height="20"/, 'width="14" height="14"')} ${nPz}</span>` : ''}
          ${nBeb ? `<span class="kds-pc-beb">${KDS_SVG.copo} ${nBeb} bebida${nBeb > 1 ? 's' : ''}</span>` : ''}
          ${cw.interno ? '' : _kdsTagRota(cw)}
          ${o.antigo ? `<span class="kds-pc-antigo">Chegou ${new Date(cw.cw_created_at).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</span>` : ''}
          ${_kds.novos.has(cw.id) ? `<span class="kds-novo kds-novo-claro">Novo ${KDS_SVG.estrela}</span>` : ''}</span>
      </span>
      <span class="kds-pc-dir">${res ? '' : tempo}${_kdsBadgeSt(st)}</span>
    </button>`;
}

// ── Detalhe do pedido ──────────────────────────────────────────

const KDS_PAG = {
  ifood: 'Pago no iFood', food99: 'Pago na 99Food', food99_voucher: 'Cupom 99Food', pix_auto: 'Pix online',
  online_credit_card: 'Cartão de crédito online', pix: 'Pix na entrega', money: 'Dinheiro', debt_book: 'Fiado',
  credit_card: 'Cartão de crédito', debit_card: 'Cartão de débito',
};
const _kdsBrl = v => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
function _kdsPagamentos(cw) {
  return (cw.payments || []).map(p => {
    const marca = p.card_brand ? p.card_brand[0].toUpperCase() + p.card_brand.slice(1) : '';
    return {
      nome: KDS_PAG[p.payment_method] || (p.payment_type === 'online' ? 'Pago online' : 'Na entrega'),
      cartao: p.card_number ? `${marca} •••• ${p.card_number}` : marca,
      troco: p.change_for ? `Troco para ${_kdsBrl(p.change_for)}` : '',
      pago: p.status === 'paid' || p.payment_type === 'online',
      total: p.total,
    };
  });
}
function _kdsEnderecoLinhas(a) {
  if (!a || typeof a !== 'object') return [];
  const cidade = [a.city, a.state].filter(Boolean).join('/');
  return [
    [a.street, a.number].filter(Boolean).join(', '),
    [a.neighborhood, cidade].filter(Boolean).join(', ') + (a.postal_code ? ` (${String(a.postal_code).replace(/^(\d{5})(\d{3})$/, '$1-$2')})` : ''),
    a.complement, a.reference,
  ].filter(s => s && s.trim());
}
function _kdsHora(ms) { return new Date(ms).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); }

async function _kdsHistCliente(id) {
  _kds.hist = _kds.hist || new Map();
  if (!id || _kds.hist.has(id)) return;
  _kds.hist.set(id, null);
  const { data } = await _kdsDb().from('cw_pedidos').select('status,order_type,cw_created_at,status_timestamps,estimated_time')
    .eq('customer_id', id).limit(1000);
  const ok = (data || []).filter(c => !_kdsCancelado(c) && !_kdsSemPagamento(c));
  let noPrazo = 0, atrasado = 0;
  for (const c of ok) {
    const fim = c.order_type === 'delivery' && c.status_timestamps?.delivered;
    if (fim) _kdsSeg(_kdsInicio(c), fim) > _kdsPrometidoMin(c) * 60 ? atrasado++ : noPrazo++;
  }
  const desde = ok.reduce((m, c) => Math.min(m, new Date(c.cw_created_at).getTime()), Infinity);
  _kds.hist.set(id, { pedidos: ok.length, noPrazo, atrasado, desde: isFinite(desde) ? desde : null });
  if (_kds.modal?.tipo === 'ped-det') _kdsRefazerModal();
  _kdsRefazerPainel();
}
function _kdsClienteDesde(ms) {
  const meses = Math.floor((Date.now() - ms) / (30.44 * 864e5));
  return meses < 1 ? 'Cliente novo' : meses < 12 ? `Cliente há ${meses} ${meses === 1 ? 'mês' : 'meses'}` : `Cliente há ${Math.floor(meses / 12)} ano${meses >= 24 ? 's' : ''}`;
}

function _kdsFoneFmt(f) {
  let d = String(f || '').replace(/\D/g, '');
  if (d.length > 11 && d.startsWith('55')) d = d.slice(2);
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
    : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : String(f || '');
}
function _kdsFoneWa(cw) {
  const fone = String(cw.customer_phone || '').replace(/\D/g, '');
  return fone ? (fone.length <= 11 ? '55' + fone : fone) : '';
}
function _kdsLinkAviso(cw, prev) {
  const fone = _kdsFoneWa(cw);
  if (!fone) return '';
  const nome = String(cw.customer_name || '').split(' ')[0];
  const msg = `Oi${nome ? ', ' + nome : ''}! Aqui é da Vai Ter Pizza. Seu pedido #${cw.display_id} vai atrasar alguns minutos e deve chegar por volta das ${_kdsHora(prev.previsto || Date.now() + 10 * 60e3)}. Desculpe pela espera!`;
  return `https://wa.me/${fone}?text=${encodeURIComponent(msg)}`;
}

function _kdsAcharPedido(ref) {
  const eh = o => (o.ped && o.ped.id === ref) || (!o.ped && 'cw-' + o.cw.id === ref);
  return (_kds.dia && _kds.diaPed?.find(eh)) || _kdsPedidosTurno().find(eh);
}

const KDS_ETAPAS = [
  ['pending_online_payment', 'Aguardando pagamento'], ['pending_payment', 'Aguardando pagamento'],
  ['waiting_confirmation', 'Recebido'], ['confirmed', 'Em preparo'], ['ready', 'Pronto'],
  ['released', 'Saiu para entrega'], ['waiting_to_catch', 'Aguardando retirada'], ['delivered', 'Entregue'],
  ['closed', 'Concluído'], ['canceled', 'Cancelado'],
];
// Etapas do CW + o que aconteceu no nosso KDS, com o nome de quem fez
function _kdsLinhaTempo(o) {
  const { cw, ped } = o;
  const ts = cw.status_timestamps || {};
  const quem = id => _kds.operadores.find(x => x.id === id)?.nome?.split(' ')[0] || '';
  const pizzas = (o.pizzas || []).filter(z => z.status !== 'cancelada');
  const pts = KDS_ETAPAS.filter(([k]) => ts[k]).map(([k, nome]) => ({ k, nome, t: new Date(ts[k]).getTime() }));
  if (!ts.waiting_confirmation && cw.cw_created_at) pts.unshift({ k: 'criado', nome: cw.interno ? 'Lançado' : 'Recebido', t: new Date(cw.cw_created_at).getTime(), por: cw.interno ? ped?.criado_por : '' });
  const num = z => pizzas.length > 1 ? ` ${_kdsPad(z.seq)}` : '';
  for (const z of pizzas) {
    if (z.iniciado_em) pts.push({ k: 'kds', nome: `Pizza${num(z)} em montagem`, t: new Date(z.iniciado_em).getTime(), por: quem(z.iniciado_por) });
    if (z.montagem_fim_em) pts.push({ k: 'kds', nome: `Pizza${num(z)} no forno`, t: new Date(z.montagem_fim_em).getTime(), por: quem(z.iniciado_por) });
    if (z.finalizado_em) pts.push({ k: 'kds', nome: `Pizza${num(z)} finalizada`, t: new Date(z.finalizado_em).getTime(), por: quem(z.finalizado_por) });
  }
  const pronto = pts.find(p => p.k === 'ready');
  if (pronto && pizzas.length && pizzas.every(z => z.finalizado_em)) {
    const ult = pizzas.reduce((a, b) => (a.finalizado_em > b.finalizado_em ? a : b));
    pronto.por = quem(ult.finalizado_por);
  }
  return pts.sort((a, b) => a.t - b.t);
}

// Pedido terminado: quando chegou ao cliente (ou ficou pronto, na retirada) e
// quanto levou desde o pedido
function _kdsResultado(o) {
  const { cw, st } = o;
  if (st !== 'concluido' || cw.interno) return null;
  const ts = cw.status_timestamps || {};
  const fim = _kdsProntoMs(cw, o.pizzas) || ts.delivered || ts.closed;
  if (!fim) return null;
  const t = new Date(fim).getTime();
  const min = Math.max(0, Math.round((t - new Date(_kdsInicio(cw)).getTime()) / 60e3));
  const prometido = _kdsPrometidoMin(cw);
  return { t, min, prometido, atraso: min > prometido ? min - prometido : 0, verbo: cw.order_type === 'delivery' ? 'Entregue' : 'Pronto' };
}

// Onde o tempo foi gasto: cada etapa do pedido contra a meta da operação
function _kdsEtapasPedido(o) {
  const { cw } = o;
  const ts = cw.status_timestamps || {};
  const ms = v => v ? new Date(v).getTime() : null;
  const cfg = _kdsCfg();
  const criado = ms(_kdsInicio(cw)), pronto = _kdsProntoMs(cw, o.pizzas) || ms(ts.ready), saiu = ms(ts.released);
  const fim = ms(ts.delivered) || ms(ts.closed);
  const ini = (o.pizzas || []).map(z => ms(z.iniciado_em)).filter(Boolean).sort((a, b) => a - b)[0] || null;
  const deliv = cw.order_type === 'delivery';
  const et = [];
  const add = (id, nome, a, b, meta, causa) => { if (a && b && b >= a) et.push({ id, nome, min: Math.round((b - a) / 60e3), meta, causa }); };
  if (ini && pronto) {
    add('fila', 'Fila para começar', criado, ini, cfg.metaFila, 'Gargalo na fila: o pedido esperou para começar a ser montado');
    add('preparo', 'Preparo', ini, pronto, Math.max(1, cfg.metaPreparo - cfg.metaFila), 'O preparo demorou (montagem, forno ou finalização)');
  } else {
    add('cozinha', 'Cozinha (fila + preparo)', criado, pronto, cfg.metaPreparo, 'A cozinha demorou entre receber o pedido e deixar pronto');
  }
  if (deliv) {
    add('espera', 'Pronto até sair', pronto, saiu, cfg.metaEspera, 'A logística demorou a aceitar a corrida');
    // o motoboy tem o que sobra do prazo prometido depois da cozinha e da espera
    const metaRota = Math.max(5, _kdsPrometidoMin(cw) - cfg.metaPreparo - cfg.metaEspera);
    add('rota', 'Motoboy até concluir', saiu, fim, metaRota, 'O motoboy demorou até concluir — possivelmente fez outras entregas no caminho');
  }   // retirada: termina no pronto (a espera do cliente não é etapa nossa)
  et.forEach(e => { e.excesso = Math.max(0, e.min - e.meta); });
  const pior = et.filter(e => e.excesso > 0).sort((a, b) => b.excesso - a.excesso)[0] || null;
  return { etapas: et, pior };
}

function _kdsSecao(ico, titulo, corpo, extra = '') {
  return `<section class="kds-det-sec"><h4>${lc(ico, 16)}<span>${titulo}</span>${extra}</h4>${corpo}</section>`;
}

// Itens agrupados pelo produto comprado (combo, pizza avulsa, bebida); as
// pizzas do KDS entram na mesma ordem em que o CW manda os itens.
function _kdsItensAgrupados(cw, pizzasKds) {
  const porSeq = new Map((pizzasKds || []).map(z => [z.seq, z]));
  const grupos = [];
  let seq = 0;
  for (const it of cw.items || []) {
    if (it.status === 'canceled') continue;
    const subs = it.items?.length ? it.items.filter(s => s.status !== 'canceled') : [it];
    const g = { nome: it.name, qtd: it.quantity || 1, total: it.total_price, combo: !!it.items?.length, linhas: [] };
    for (const sub of subs) {
      const r = typeof _vInterpretarItem === 'function' ? _vInterpretarItem(sub) : { pizzas: [], bebidas: [] };
      const q = (it.quantity || 1) * (sub !== it ? (sub.quantity || 1) : 1);
      for (let k = 0; k < q; k++) for (const pz of r.pizzas || []) { seq++; g.linhas.push({ z: porSeq.get(seq) || { seq, ..._kdsMontarPizza(pz, sub.observation) } }); }
      // bebida do próprio item já vem com a quantidade dele; opção de bebida vem por unidade
      (r.bebidas || []).forEach(b => g.linhas.push({ beb: b.nome, qtd: (b.qtd || 1) * (b.nome === sub.name ? (sub !== it ? (it.quantity || 1) : 1) : q) }));
      if (!r.pizzas?.length && !(r.bebidas || []).length) g.linhas.push({ beb: sub.name, qtd: q });
    }
    grupos.push(g);
  }
  return grupos;
}

KDS_MODAIS['ped-det'] = (m) => {
  const o = _kdsAcharPedido(m.ref);
  if (!o) return '';
  return `<div class="kds-dlg kds-det">
    <button class="kds-dlg-x" onclick="_kdsFecharModal()">${KDS_SVG.x}</button>
    ${_kdsHtmlDetalhe(o)}</div>`;
};

function _kdsHtmlDetalhe(o) {
  const { cw, ped, st } = o;
  const prev = _kdsPrevisao(o, _kds.op || _kdsOperacao());
  if (cw.customer_id && !_kds.hist?.has(cw.customer_id)) _kdsHistCliente(cw.customer_id);
  const hist = _kds.hist?.get(cw.customer_id);
  const nome = id => _kds.operadores.find(x => x.id === id)?.nome?.split(' ')[0] || '';
  const naCozinha = KDS_ST[st].col === 'cozinha';
  const stPz = z => !z.status || (!naCozinha && z.status !== 'cancelada') ? ''
    : z.status === 'cancelada' ? ({ refeita: 'Refeita', reaproveitada: 'Reaproveitada', desperdicio: 'Desperdício' }[z.destino] || 'Cancelada')
    : z.status === 'aguardando' ? 'Aguardando'
    : z.status === 'em_preparo' ? `Em preparo${nome(z.iniciado_por) ? ' · ' + nome(z.iniciado_por) : ''}`
    : z.status === 'finalizacao' ? 'Finalização'
    : `Pronta${z.finalizado_por ? ' · ' + nome(z.finalizado_por) : ''}`;
  const pizzas = ped ? o.pizzas.filter(z => z.status !== 'cancelada' || z.destino) : _kdsExtrairPizzas(cw);
  const beb = cw.interno ? [] : _kdsBebidas(cw);
  const naFila = ped && !_kds.dia && ['agendado', 'aguardando', 'em_preparo', 'finalizacao'].includes(st);
  const ag = cw.order_timing === 'scheduled' && cw.schedule?.scheduled_date_time_start;
  const entrega = cw.order_type === 'delivery';
  const tipo = cw.interno ? 'Interno' : entrega ? 'Delivery' : cw.order_type === 'takeout' ? 'Retirada' : 'Mesa';
  const canal = cw.interno ? '' : _kdsCanalNome(cw);
  const fone = _kdsFoneWa(cw);

  const cliente = cw.interno ? '' : _kdsSecao('user', 'Cliente', `
    <div class="kds-det-lin">
      <div><b>${_kdsEsc(cw.customer_name || 'Cliente')}</b>
        ${cw.customer_phone ? `<div class="kds-det-fone">${_kdsEsc(_kdsFoneFmt(cw.customer_phone))}${fone ? `<a href="https://wa.me/${fone}" target="_blank" rel="noopener" title="WhatsApp">${lc('message-circle', 16)}</a>` : ''}</div>` : ''}</div>
      ${hist ? `<div class="kds-det-dir">${hist.desde ? `<span>${_kdsClienteDesde(hist.desde)}</span>` : ''}<span>${hist.pedidos} pedido${hist.pedidos === 1 ? '' : 's'}</span>
        ${hist.noPrazo + hist.atrasado ? `<span><em class="kds-det-ok">${hist.noPrazo} no prazo</em> <em class="${hist.atrasado ? 'kds-det-atr' : 'kds-det-ok'}">${hist.atrasado} atrasado${hist.atrasado === 1 ? '' : 's'}</em></span>` : ''}</div>` : ''}
    </div>`);

  const end = _kdsEnderecoLinhas(cw.delivery_address);
  const secEntrega = entrega && !cw.interno ? _kdsSecao('map-pin', 'Endereço de entrega', `
    ${end.length ? `<div class="kds-det-end"><b>${_kdsEsc(end[0])}</b>${end.slice(1).map(l => `<span>${_kdsEsc(l)}</span>`).join('')}</div>` : ''}
    ${prev.prometido ? `<div class="kds-det-prev"><span>Entrega prevista</span><b>${cw.estimated_time ? _kdsHora(prev.prometido - KDS_JANELA_MIN * 60e3) + ' – ' : ''}${_kdsHora(prev.prometido)}</b></div>` : ''}`) : '';

  const linhaPz = z => `<div class="kds-det-it${z.status === 'cancelada' ? ' off' : ''}">
      <span class="kds-det-num kds-det-num-pz" title="Pizza ${_kdsPad(z.seq)} do pedido"><small>Pizza</small>${_kdsPad(z.seq)}</span>
      <div class="kds-det-it-info"><b>${z.tamanho === 'grande' ? 'Pizza Grande' : 'Pizza Pequena'}</b>
        <span class="kds-det-chips">${_kdsSabores(z).map(_kdsChip).join('')}</span>
        ${z.observacao ? `<span class="kds-pz-obs">${_kdsEsc(z.observacao)}</span>` : ''}</div>
      ${stPz(z) ? `<em>${_kdsEsc(stPz(z))}</em>` : ''}
    </div>`;
  // Item que não vai para a cozinha (bebida etc.): ícone no lugar do número
  // da pizza e a quantidade escrita por extenso, à direita — "01" é sempre a
  // pizza, nunca quantidade.
  const linhaBeb = (nome, qtd) => `<div class="kds-det-it kds-det-beb"><span class="kds-det-num kds-det-num-beb" aria-hidden="true">${KDS_SVG.copo}</span><div class="kds-det-it-info"><b>${_kdsEsc(nome)}</b></div><em class="kds-det-qtd">${qtd} un.</em></div>`;
  const linha = l => l.z ? linhaPz(l.z) : linhaBeb(l.beb, l.qtd);
  let corpoItens;
  if (cw.interno || !(cw.items || []).length) {
    corpoItens = pizzas.map((z, i) => linhaPz({ ...z, seq: z.seq || i + 1 })).join('');
  } else {
    const grupos = _kdsItensAgrupados(cw, ped ? o.pizzas : null);
    corpoItens = grupos.map(g => g.combo || g.linhas.length !== 1
      ? `<div class="kds-det-prod"><div class="kds-det-prod-h"><b>${g.qtd > 1 ? g.qtd + '× ' : ''}${_kdsEsc(g.nome)}</b>${g.total != null ? `<span>${_kdsBrl(g.total)}</span>` : ''}</div>${g.linhas.map(linha).join('')}</div>`
      : `<div class="kds-det-prod kds-det-prod-solo">${linha(g.linhas[0])}${g.total != null ? `<span class="kds-det-prod-preco">${_kdsBrl(g.total)}</span>` : ''}</div>`).join('');
    const extras = ped ? o.pizzas.filter(z => z.status === 'cancelada' && z.destino) : [];
    corpoItens += extras.map(linhaPz).join('');
  }
  const itens = _kdsSecao('list', 'Itens do pedido', `
    ${corpoItens || '<div class="kds-ficha-vazia" style="padding:8px 0">Sem itens.</div>'}
    ${(cw.observation || '').trim() ? `<div class="kds-obs" style="margin-top:10px">${_kdsEsc(cw.observation)}</div>` : ''}`);

  let valores = '';
  if (cw.total != null && !cw.interno) {
    const sub = (cw.items || []).filter(it => it.status !== 'canceled').reduce((s, it) => s + Number(it.total_price || 0), 0);
    const quem = d => !d.sponsorship || d.sponsorship === 'merchant' ? 'da loja' : d.sponsorship === 'ifood' ? 'iFood' : /99|food99/i.test(d.sponsorship) ? '99Food' : d.sponsorship;
    const desc = (cw.discounts || []).map(d => [d.category === 'cashback' ? 'Cashback' : d.coupon_code ? `Cupom ${d.coupon_code}` : d.coupon_name || `Desconto ${quem(d)}`, d.total]);
    const lin = (l, v, cls = '') => `<div class="kds-det-val${cls}"><span>${l}</span><span>${v}</span></div>`;
    valores = `<section class="kds-det-sec kds-det-vals">
      ${lin('Subtotal', _kdsBrl(sub))}
      ${Number(cw.delivery_fee) ? lin('Taxa de entrega', '+ ' + _kdsBrl(cw.delivery_fee)) : ''}
      ${Number(cw.service_fee) ? lin('Taxa de serviço', '+ ' + _kdsBrl(cw.service_fee)) : ''}
      ${Number(cw.additional_fee) ? lin('Taxa adicional', '+ ' + _kdsBrl(cw.additional_fee)) : ''}
      ${desc.map(([l, v]) => lin(l, '− ' + _kdsBrl(v), ' kds-det-desc')).join('')}
      ${lin('Total', _kdsBrl(cw.total), ' kds-det-tot')}
    </section>`;
  }

  const pags = cw.interno ? [] : _kdsPagamentos(cw);
  const pagamento = pags.length ? _kdsSecao('credit-card', 'Pagamento', pags.map(p => `<div class="kds-det-lin">
      <div><b>${_kdsEsc(p.nome)}</b>${p.cartao ? `<span class="kds-det-sub2">${_kdsEsc(p.cartao)}</span>` : ''}${p.troco ? `<span class="kds-det-sub2">${_kdsEsc(p.troco)}</span>` : ''}</div>
      <div class="kds-det-dir kds-det-pag"><span class="d-badge d-badge-sm ${p.pago ? 'd-badge-success' : 'd-badge-warning'} d-badge-soft">${p.pago ? 'Pago' : 'Cobrar na entrega'}</span>${p.total != null ? `<b>${_kdsBrl(p.total)}</b>` : ''}</div>
    </div>`).join('')) : '';

  const tl = _kdsLinhaTempo(o);
  const res = _kdsResultado(o);
  const destaque = res ? `<div class="kds-det-res${res.atraso ? ' atraso' : ''}">
      ${res.atraso ? '<i class="kds-sonar"></i>' : lc('check-circle', 18)}
      <div><b>${res.min ? `${res.verbo} em ${res.min} min` : `${res.verbo} na hora`}</b><span>às ${_kdsHora(res.t)} · prometido até ${res.prometido} min${res.atraso ? ` · atrasou ${res.atraso} min` : ''}</span></div></div>` : '';
  const an = res ? _kdsEtapasPedido(o) : null;
  const onde = an && an.etapas.length ? `<div class="kds-det-onde${res.atraso ? ' atraso' : ''}">
      ${res.atraso && an.pior ? `<p><b>Onde atrasou:</b> ${_kdsEsc(an.pior.causa)} (+${an.pior.excesso} min além da meta).</p>`
        : res.atraso ? '<p><b>Onde atrasou:</b> nenhuma etapa passou da meta sozinha; o atraso veio da soma das etapas.</p>' : ''}
      ${an.etapas.map(e => `<div class="kds-det-etapa${e.excesso ? ' alto' : ''}${an.pior === e && res.atraso ? ' pior' : ''}">
        <span>${e.nome}</span><b>${e.min} min</b><small>meta ${e.meta}${e.excesso ? ` · +${e.excesso}` : ''}</small>
        <i style="--p:${Math.min(100, Math.round(e.min / Math.max(e.meta, 1) * 50))}%"></i></div>`).join('')}
    </div>` : '';
  const historico = tl.length ? _kdsSecao('history', 'Histórico', `${destaque}${onde}<ol class="kds-det-tl">${tl.map((p, i) =>
    `<li class="${p.k === 'canceled' ? 'cancel' : p.k === 'kds' ? 'kds-ev' : ''}"><i></i><span>${p.nome}${p.por ? `<small>por ${_kdsEsc(p.por)}</small>` : ''}</span><b>${_kdsHora(p.t)}</b>${i ? `<em>+${Math.max(0, Math.round((p.t - tl[i - 1].t) / 60e3))} min</em>` : '<em></em>'}</li>`).join('')}</ol>`) : '';

  return `
    <div class="kds-det-head">
      <span class="kds-pc-ico">${_kdsIcoTipo(cw)}</span>
      <div><h3>Pedido #${_kdsEsc(cw.display_id)}</h3>
        <div class="kds-det-sub">${_kdsBadgeSt(st)}<span>${tipo}${canal ? ' · ' + canal : ''}${cw.external_display_id ? ' ' + _kdsEsc(cw.external_display_id) : ''} · feito às ${_kdsHora(new Date(cw.cw_created_at).getTime())}</span></div></div>
    </div>
    ${prev.risco || prev.atrasado ? `<div class="kds-det-risco"><i class="kds-sonar"></i><span>${prev.atrasado ? 'Atrasado' : 'Vai atrasar'} · prometido até ${_kdsHora(prev.prometido)}${prev.previsto ? ` · previsto ${_kdsHora(prev.previsto)}` : ''}</span>
      ${_kdsLinkAviso(cw, prev) ? `<a class="d-btn d-btn-sm d-btn-error" href="${_kdsLinkAviso(cw, prev)}" target="_blank" rel="noopener">${lc('message-circle', 16)} Avisar cliente</a>` : ''}</div>` : ''}
    ${ag ? `<div class="kds-det-aviso">Agendado para <b>${_kdsHora(new Date(ag).getTime())}</b> · entra na fila às <b>${_kdsHora(new Date(ped?.entra_fila_em || ag).getTime())}</b></div>` : ''}
    ${cw.interno ? `<div class="kds-det-aviso">Pedido interno · ${_kdsEsc(_kdsMotivoLabel(ped.motivo))}${ped.criado_por ? ' · lançado por ' + _kdsEsc(ped.criado_por) : ''}</div>` : ''}
    ${cliente}${cw.interno ? '' : _kdsSecRota(cw)}${secEntrega}${itens}${valores}${pagamento}${historico}
    ${naFila ? `<section class="kds-det-sec"><h4>${lc('list', 16)}<span>Ordem na fila</span></h4>
      <div class="kds-det-acoes">
        <button class="kds-btn kds-btn-roxo" onclick="_kdsMoverFila('${ped.id}','topo')">Passar para o topo</button>
        <button class="kds-btn kds-btn-claro" onclick="_kdsMoverFila('${ped.id}','sobe')">${KDS_SVG.seta} Subir</button>
        <button class="kds-btn kds-btn-claro" onclick="_kdsMoverFila('${ped.id}','desce')">${KDS_SVG.seta.replace('m6 15 6-6 6 6', 'm6 9 6 6 6-6')} Descer</button>
      </div></section>` : ''}
    ${cw.interno && st === 'pronto' ? `<button class="kds-btn kds-btn-sim kds-btn-bloco" style="margin-top:16px" onclick="_kdsInternoAcao('${ped.id}','concluir')">Marcar como entregue</button>` : ''}
    ${cw.interno && _kdsPode('Pedido interno') && !['concluido', 'cancelado'].includes(st) ? `<button class="kds-btn-refazer" onclick="_kdsInternoAcao('${ped.id}','cancelar')">Cancelar pedido interno</button>` : ''}`;
}

async function _kdsMoverFila(pedId, dir) {
  const fila = _kdsPedidosTurno().filter(o => o.ped && ['aguardando', 'em_preparo', 'finalizacao'].includes(o.st))
    .map(o => o.ped).sort((a, b) => a.prioridade - b.prioridade);
  const i = fila.findIndex(p => p.id === pedId);
  if (i < 0) return;
  let nova;
  if (dir === 'topo') { if (i === 0) return _kdsAviso('Já é o primeiro da fila'); nova = fila[0].prioridade - 60; }
  else if (dir === 'sobe') { if (i === 0) return _kdsAviso('Já é o primeiro da fila'); nova = i > 1 ? (fila[i - 2].prioridade + fila[i - 1].prioridade) / 2 : fila[0].prioridade - 60; }
  else { if (i === fila.length - 1) return _kdsAviso('Já é o último da fila'); nova = i < fila.length - 2 ? (fila[i + 1].prioridade + fila[i + 2].prioridade) / 2 : fila[i + 1].prioridade + 60; }
  const { error } = await _kdsDb().rpc('kds_prioridade', { p_pedido: pedId, p_prioridade: nova });
  if (error) return _kdsAviso('Não foi possível mudar a ordem', 'err');
  _kds.pedidos.get(pedId).prioridade = nova;
  _kdsRender(); _kdsRefazerModal();
  _kdsAviso('Ordem da fila atualizada — o pizzaiolo já vê a nova ordem');
}

async function _kdsInternoAcao(pedId, acao) {
  if (acao === 'cancelar' && !confirm('Cancelar este pedido interno? As pizzas que ainda não começaram saem da fila.')) return;
  const { data, error } = await _kdsDb().rpc(acao === 'cancelar' ? 'kds_interno_cancelar' : 'kds_interno_concluir', { p_pedido: pedId });
  if (error || !data) return _kdsAviso('Não foi possível atualizar o pedido', 'err');
  _kdsFecharModal(); _kdsAviso(acao === 'cancelar' ? 'Pedido interno cancelado' : 'Pedido interno entregue');
  _kdsCarregar();
}

// ── Novo pedido interno (gestor) ───────────────────────────────

function _kdsSaboresAtivos() {
  return (typeof opcoes !== 'undefined' ? opcoes : []).filter(o => o.active !== false)
    .sort((a, b) => (a.categoria || '').localeCompare(b.categoria || '') || a.nome.localeCompare(b.nome, 'pt'));
}

function _kdsNovoInterno() {
  if (!_kdsPode('Pedido interno')) return _kdsAviso('Seu acesso não permite lançar pedido interno', 'err');
  _kdsAbrirModal({ tipo: 'ped-novo', motivo: 'marketing', descricao: '', obs: '', pizzas: [{ tamanho: 'grande', s1: '', s2: '' }] });
}

// guarda o que já foi digitado antes de redesenhar o modal
function _kdsLerNovo() {
  const m = _kds.modal;
  const v = id => document.getElementById(id)?.value ?? '';
  m.motivo = v('kdsNiMotivo'); m.descricao = v('kdsNiDesc'); m.obs = v('kdsNiObs');
  m.pizzas.forEach((p, i) => { p.tamanho = v(`kdsNiT${i}`) || p.tamanho; p.s1 = v(`kdsNiA${i}`); p.s2 = v(`kdsNiB${i}`); });
}
function _kdsNovoPizza(i) { _kdsLerNovo(); if (i == null) _kds.modal.pizzas.push({ tamanho: 'grande', s1: '', s2: '' }); else _kds.modal.pizzas.splice(i, 1); _kdsRefazerModal(); }

KDS_MODAIS['ped-novo'] = (m) => {
  const sab = _kdsSaboresAtivos();
  const opts = sel => `<option value="">Sabor</option>` + ['salgada', 'doce'].map(c => {
    const l = sab.filter(o => (o.categoria || 'salgada') === c);
    return l.length ? `<optgroup label="${c === 'doce' ? 'Doces' : 'Salgadas'}">${l.map(o => `<option value="${o.id}"${String(sel) === String(o.id) ? ' selected' : ''}>${_kdsEsc(o.nome)}</option>`).join('')}</optgroup>` : '';
  }).join('');
  const tipos = typeof tiposSaidaDe === 'function' ? tiposSaidaDe('consumo', 'desperdicio') : [];   // ajuste manual é só do Estoque
  return `<div class="kds-dlg" style="max-width:620px">
    <button class="kds-dlg-x" onclick="_kdsFecharModal()">${KDS_SVG.x}</button>
    <h3 class="kds-dlg-tit">Novo pedido interno</h3>
    <p class="kds-dlg-nota" style="text-align:left;margin-top:0">Vai só para a cozinha — não entra no CW, nas vendas nem no ticket médio. Sai do estoque com o motivo escolhido quando cada pizza fica pronta.</p>
    <div class="kds-form">
      <div class="kds-form-2">
        <label>Motivo<select class="kds-input" id="kdsNiMotivo">${tipos.map(t => `<option value="${t.id}"${m.motivo === t.id ? ' selected' : ''}>${_kdsEsc(t.label)}</option>`).join('')}</select></label>
        <label>Para quem / descrição<input class="kds-input" id="kdsNiDesc" value="${_kdsEsc(m.descricao)}" placeholder="Ex.: sócios, influenciadora…"></label>
      </div>
      <label>Pizzas</label>
      ${m.pizzas.map((p, i) => `<div class="kds-ni-pz">
        <select class="kds-input" id="kdsNiT${i}" onchange="_kdsLerNovo();_kdsRefazerModal()">
          <option value="grande"${p.tamanho === 'grande' ? ' selected' : ''}>Grande</option>
          <option value="pequena"${p.tamanho === 'pequena' ? ' selected' : ''}>Pequena</option></select>
        <select class="kds-input" id="kdsNiA${i}">${opts(p.s1)}</select>
        ${p.tamanho === 'grande' ? `<select class="kds-input" id="kdsNiB${i}"><option value="">Inteira (mesmo sabor)</option>${opts(p.s2).replace('<option value="">Sabor</option>', '')}</select>` : '<span></span>'}
        <button class="kds-ni-x" onclick="_kdsNovoPizza(${i})" ${m.pizzas.length === 1 ? 'disabled' : ''} title="Remover">${KDS_SVG.x}</button>
      </div>`).join('')}
      <button class="kds-link-btn" onclick="_kdsNovoPizza()">+ Adicionar pizza</button>
      <label>Observação para a cozinha<input class="kds-input" id="kdsNiObs" value="${_kdsEsc(m.obs)}" placeholder="opcional"></label>
      <button class="kds-btn kds-btn-roxo kds-btn-bloco" id="kdsSim" onclick="_kdsSalvarInterno()">Enviar para a cozinha</button>
    </div>
  </div>`;
};

async function _kdsSalvarInterno() {
  _kdsLerNovo();
  const m = _kds.modal;
  const opc = id => opcoes.find(o => String(o.id) === String(id));
  const pizzas = [];
  for (const p of m.pizzas) {
    const a = opc(p.s1);
    if (!a) return _kdsAviso('Escolha o sabor de todas as pizzas', 'err');
    const b = p.tamanho === 'grande' ? (opc(p.s2) || a) : null;
    const meias = [a, b].filter(Boolean).map(o => ({ opcao_id: o.id, nome: o.nome }));
    const cats = new Set([a, b].filter(Boolean).map(o => o.categoria || 'salgada'));
    pizzas.push({ seq: pizzas.length + 1, tamanho: p.tamanho, meias, tipo: cats.size > 1 ? 'mista' : [...cats][0], observacao: null });
  }
  if (!m.motivo) return _kdsAviso('Escolha o motivo', 'err');
  const btn = document.getElementById('kdsSim'); if (btn) btn.disabled = true;
  const { error } = await _kdsDb().rpc('kds_pedido_interno', {
    p_motivo: m.motivo, p_descricao: m.descricao, p_observacao: m.obs, p_criado_por: getCurrentUser()?.name || null, p_pizzas: pizzas,
  });
  if (error) { if (btn) btn.disabled = false; return _kdsAviso(error.message, 'err'); }
  _kdsFecharModal(); _kdsAviso('Pedido interno enviado para a cozinha');
  _kdsCarregar();
}

// ── Desempenho (gestor) ────────────────────────────────────────

function _kdsPeriodo() {
  const p = _kds.periodo || 'hoje';
  const ini = _kdsInicioTurno();
  if (p === 'ontem') { const a = new Date(ini); a.setDate(a.getDate() - 1); return [a, ini]; }
  if (p === '7d') { const a = new Date(ini); a.setDate(a.getDate() - 6); return [a, new Date(Date.now() + 3600e3)]; }
  if (p === '30d') { const a = new Date(ini); a.setDate(a.getDate() - 29); return [a, new Date(Date.now() + 3600e3)]; }
  return [ini, new Date(Date.now() + 3600e3)];
}

async function _kdsCarregarDesempenho() {
  const [de, ate] = _kdsPeriodo();
  _kds.desemp = null; _kdsRender();
  const { data, error } = await _kdsDb().from('kds_pizzas')
    .select('meias,tipo,status,destino,iniciado_em,iniciado_por,montagem_fim_em,finalizado_em,finalizado_por,descartado_por,refeita_de,kds_pedidos!inner(created_at)')
    .not('iniciado_em', 'is', null)   // o dia é o da chegada do pedido, não o da montagem
    .gte('kds_pedidos.created_at', de.toISOString()).lt('kds_pedidos.created_at', ate.toISOString()).limit(5000);
  if (error) { _kdsAviso('Não foi possível carregar o desempenho', 'err'); return; }
  const { data: ops } = await _kdsDb().from('kds_operadores').select('id,nome');
  _kds.operadores = ops || _kds.operadores;
  _kds.desemp = data || [];
  if (_kds.tela === 'desempenho') _kdsRender();
}

function _kdsHtmlDesempenho() {
  if (_kds.desemp === undefined) { _kdsCarregarDesempenho(); }
  const d = _kds.desemp;
  const per = _kds.periodo || 'hoje';
  const filtros = `<div class="kds-hist-tabs kds-desemp-per">${[['hoje', 'Hoje'], ['ontem', 'Ontem'], ['7d', '7 dias'], ['30d', '30 dias']].map(([v, t]) =>
    `<button class="${per === v ? 'on' : ''}" onclick="_kds.periodo='${v}';_kdsCarregarDesempenho()">${t}</button>`).join('')}</div>`;
  if (!d) return `<div class="kds">${_kdsHtmlTop('Desempenho')}${filtros}<div class="kds-vazio">Carregando…</div></div>`;

  const nome = id => _kds.operadores.find(o => o.id === id)?.nome || '—';
  const mmss = s => s ? _kdsMmSs(s).replace(/^0/, '') : '—';
  const med = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : 0;
  const montSeg = z => { const s = _kdsSeg(z.iniciado_em, z.montagem_fim_em); return s > 20 && s < 1800 ? s : null; };
  const finSeg = z => { const s = _kdsSeg(z.montagem_fim_em, z.finalizado_em); return s > 30 && s < 3600 ? s : null; };

  const montadas = d.filter(z => z.montagem_fim_em);
  const pessoas = new Map();
  const P = id => pessoas.get(id) || (pessoas.set(id, { id, mont: [], fin: [], refeitas: 0, desp: 0 }), pessoas.get(id));
  for (const z of montadas) { if (z.iniciado_por) { const s = montSeg(z); P(z.iniciado_por).mont.push(s); } }
  for (const z of d.filter(z => z.finalizado_em && z.finalizado_por)) P(z.finalizado_por).fin.push(finSeg(z));
  for (const z of d.filter(z => z.destino === 'refeita' && z.iniciado_por)) P(z.iniciado_por).refeitas++;
  for (const z of d.filter(z => z.destino === 'desperdicio' && z.descartado_por)) P(z.descartado_por).desp++;

  const sabores = new Map();
  for (const z of montadas) {
    const s = montSeg(z);
    const nomes = [...new Set((z.meias || []).map(m => m.nome))];
    for (const n of nomes) { const x = sabores.get(n) || { n, qtd: 0, mont: [], fin: [] }; x.qtd++; if (s) x.mont.push(s); const f = finSeg(z); if (f) x.fin.push(f); sabores.set(n, x); }
  }

  const total = montadas.length;
  const refeitas = d.filter(z => z.destino === 'refeita').length;
  const desp = d.filter(z => z.destino === 'desperdicio').length;
  const reap = d.filter(z => z.destino === 'reaproveitada').length;
  const ciclo = med(d.filter(z => z.finalizado_em).map(z => _kdsSeg(z.iniciado_em, z.finalizado_em)).filter(s => s > 60 && s < 7200));

  const linhasP = [...pessoas.values()].sort((a, b) => b.mont.length - a.mont.length || b.fin.length - a.fin.length).map(p => {
    const m = p.mont.filter(Boolean), f = p.fin.filter(Boolean);
    const taxa = p.mont.length ? Math.round(p.refeitas / p.mont.length * 100) : 0;
    return `<tr><td><b>${_kdsEsc(nome(p.id))}</b></td><td>${p.mont.length}</td><td>${mmss(med(m))}</td>
      <td class="${p.refeitas ? 'kds-td-alerta' : ''}">${p.refeitas}${p.mont.length ? ` <small>(${taxa}%)</small>` : ''}</td>
      <td>${p.fin.length}</td><td>${mmss(med(f))}</td><td>${p.desp}</td></tr>`;
  }).join('');
  const linhasS = [...sabores.values()].sort((a, b) => b.qtd - a.qtd).map(s =>
    `<tr><td><b>${_kdsEsc(s.n)}</b></td><td>${s.qtd}</td><td>${mmss(med(s.mont))}</td><td>${mmss(med(s.fin))}</td></tr>`).join('');

  return `<div class="kds kds-desemp">
    ${_kdsHtmlTop('Desempenho')}
    ${filtros}
    <div class="kds-desemp-kpis">
      <div><span>Pizzas montadas</span><b>${total}</b></div>
      <div><span>Ciclo médio (início → pronta)</span><b>${mmss(ciclo)}</b></div>
      <div><span>Refeitas (erro de montagem)</span><b>${refeitas}</b></div>
      <div><span>Desperdício</span><b>${desp}</b></div>
      <div><span>Reaproveitadas</span><b>${reap}</b></div>
    </div>
    <section class="kds-desemp-box">
      <h3>Por pessoa</h3>
      <div class="kds-tabela-wrap"><table class="kds-tabela">
        <thead><tr><th>Pessoa</th><th>Montou</th><th>Tempo médio montagem</th><th>Refeitas</th><th>Finalizou</th><th>Forno + finalização</th><th>Desperdício</th></tr></thead>
        <tbody>${linhasP || '<tr><td colspan="7" class="kds-ficha-vazia">Sem produção no período.</td></tr>'}</tbody>
      </table></div>
    </section>
    <section class="kds-desemp-box">
      <h3>Por sabor</h3>
      <div class="kds-tabela-wrap"><table class="kds-tabela">
        <thead><tr><th>Sabor</th><th>Pizzas</th><th>Montagem</th><th>Forno + finalização</th></tr></thead>
        <tbody>${linhasS || '<tr><td colspan="4" class="kds-ficha-vazia">Sem produção no período.</td></tr>'}</tbody>
      </table></div>
    </section>
  </div>`;
}
