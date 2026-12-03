/**
 * VTP Compras — Vai Ter Pizza!
 * estoque-saldo.js — Motor de saldo do estoque por ciclos
 *
 * Modelo "saldo único" (dez/2026). Dois centros de estoque:
 *
 *  • LOJA (Vai Ter Pizza) — um saldo só por item. Os locais (Corredor,
 *    Estoque Cozinha…) servem apenas para organizar a contagem:
 *      saldo = soma do contado em todos os locais na última rodada aplicada
 *            + entradas − baixas − vendas automáticas (débito da ficha)
 *            + entregas vindas da Gráfica
 *    tudo DEPOIS da data da rodada. Não existe transferência entre locais da loja.
 *
 *  • TERCEIRO (Gráfica) — o que já foi comprado e ainda está guardado no
 *    fornecedor. Entra pela compra (nota) e sai a cada entrega para a loja
 *    (transferência gráfica → loja, que no CMV conta como compra da loja).
 *    Não tem contagem: saldo = comprado − entregue.
 *
 * Rodada = as contagens de todos os locais com a mesma data_ref. Ela só vira
 * a base do item quando todos os cards dela que têm o item foram aplicados
 * (senão o saldo cairia para só o que foi contado no 1º local aplicado).
 *
 * Item que ainda não teve nenhuma contagem usa o saldo antigo (item.qty), sem
 * débito de venda. Toda movimentação nova também ajusta item.qty (ver
 * estAplicarLegado em estoque-mov.js).
 *
 * Dados: tabelas est_* no Supabase (ver migration 20261010120000) + cw_pedidos.
 */

// ── Acesso às tabelas ──────────────────────────────────────────

// Datas vêm em formatos diferentes (Postgres em UTC, CW com fuso) — compara
// sempre em milissegundos, nunca como texto.
const _estMs = s => (s ? Date.parse(s) : 0) || 0;

function _estSb() {
  const sb = window._vtpSb;
  if (!sb) throw new Error('Sem conexão com o servidor');
  return sb;
}

async function _estSelectTodos(montarQuery) {
  const PAGE = 1000, out = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await montarQuery().range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

// Base de cada (item, centro): a última rodada completa aplicada, somando o
// contado em todos os locais da rodada. → Map "itemId|centro" → { qtd, data, contagemId }
// Card ainda aberto (pendente/andamento/revisão) numa rodada recente segura a
// rodada; card abandonado há mais de 30 dias não segura mais.
const _EST_CARD_ABERTO = ['pendente', 'andamento', 'revisao'];
async function estBuscarBasesContagem(ateISO = null) {
  const linhas = await _estSelectTodos(() => {
    let q = _estSb()
      .from('est_contagem_itens')
      .select('item_id, contado, contagem:est_contagens!inner(id, local_id, data_ref, status, excluido_em)')
      .neq('contagem.status', 'cancelada')
      .is('contagem.excluido_em', null)
      .is('removido_em', null);
    if (ateISO) q = q.lte('contagem.data_ref', ateISO);
    return q;
  });
  const recente = Date.now() - 30 * 864e5;
  // "item|centro" → Map(segundo da rodada → { soma, conta, aberta, data, contagemId })
  const rodadas = new Map();
  for (const l of linhas) {
    const c = l.contagem, k = l.item_id + '|' + estCentro(c.local_id);
    const t = Math.round(_estMs(c.data_ref) / 1000);
    const porRodada = rodadas.get(k) || rodadas.set(k, new Map()).get(k);
    const r = porRodada.get(t) || porRodada.set(t, { soma: 0, conta: false, aberta: false, data: c.data_ref, contagemId: null }).get(t);
    if (c.status === 'aplicada') {
      if (l.contado !== null) { r.soma += Number(l.contado) || 0; r.conta = true; r.contagemId = c.id; }
    } else if (_EST_CARD_ABERTO.includes(c.status) && _estMs(c.data_ref) > recente) r.aberta = true;
  }
  const bases = new Map();
  for (const [k, porRodada] of rodadas) {
    const ok = [...porRodada.entries()].filter(([, r]) => r.conta && !r.aberta).sort((a, b) => b[0] - a[0])[0];
    if (ok) bases.set(k, { qtd: ok[1].soma, data: ok[1].data, contagemId: ok[1].contagemId });
  }
  return bases;
}

async function estBuscarMovimentacoes({ desde = null, ate = null, incluirExcluidas = false } = {}) {
  return _estSelectTodos(() => {
    let q = _estSb().from('est_movimentacoes').select('*').order('data_mov', { ascending: false });
    if (desde) q = q.gte('data_mov', desde);
    if (ate)   q = q.lte('data_mov', ate);
    if (!incluirExcluidas) q = q.is('excluido_em', null);
    return q;
  });
}

// ── Débito automático por pedido ───────────────────────────────
// Diferente do CMV (vendasInsumosConsumidos), aqui NÃO desce para dentro do
// preparado: a pizza baixa a Mussarela Triturada, não a Mussarela em Barra.
// peso_g das fichas de produto/opção já está na unidade do item referenciado.

function _estAcumFicha(ficha, mult, acc) {
  for (const ing of (ficha?.ingredientes || [])) {
    const q = (ing.peso_g || 0) * mult;
    if (ing.item_id == null || !(q > 0)) continue;
    acc[ing.item_id] = (acc[ing.item_id] || 0) + q;
  }
}

function _estAcumBebida(nome, qtd, acc) {
  if (typeof _cwPoolBebidas !== 'function' || typeof _cwRank !== 'function') return;
  const c = _cwRank(nome, _cwPoolBebidas(), 'nome', 1)[0];
  if (!c || c.s < 0.6) return;
  if (c.x.tipo === 'insumo') {
    acc[c.x.id] = (acc[c.x.id] || 0) + qtd;
  } else {
    const prod = produtos.find(p => p.id === c.x.id);
    if (prod?.fichaTecnica) _estAcumFicha(prod.fichaTecnica, qtd, acc);
  }
}

// Linhas de venda (vendas.js) → um registro por pedido com o que ele debitou.
// → [{ pedidoId, ts, canal, produtos:[nome…], itens:{ itemId: qtd } }]
// Nome do sabor para exibição: "1/2 Calabresa" → "Calabresa"
function _estNomeSabor(k) {
  const nome = (typeof vendasOpcaoDeSabor === 'function' ? vendasOpcaoDeSabor(k)?.nome : null)
    || String(k).replace(/\b\w/g, c => c.toUpperCase());
  return nome.replace(/^\s*1\/2\s*/i, '').trim();
}

// O que o cliente pediu, legível: "Pizza Grande | 1/2 Calabresa + 1/2 Mussarela",
// "Pizza Pequena | Frango", "2× Coca-Cola 1L". Combos listam cada pizza.
function _estDescPedido(linhas) {
  const partes = [];
  for (const l of linhas) {
    for (const pz of (l.pizzas || [])) {
      const tam = pz.tamanho === 'grande' ? 'Pizza Grande' : 'Pizza Pequena';
      const ks = Object.entries(pz.meias || {});
      const sab = ks.length <= 1 ? (ks[0] ? _estNomeSabor(ks[0][0]) : '—')
        : ks.map(([k, n]) => `${pz.tamanho === 'grande' && n === 1 ? '1/2 ' : ''}${_estNomeSabor(k)}`).join(' + ');
      partes.push(`${tam} | ${sab}`);
    }
    for (const b of (l.bebidas || [])) for (let i = 0; i < (b.qtd || 1); i++) partes.push(b.nome);
  }
  // Agrupa iguais: "2× Pizza Grande | Calabresa"
  const cont = new Map();
  partes.forEach(x => cont.set(x, (cont.get(x) || 0) + 1));
  return [...cont.entries()].map(([x, n]) => n > 1 ? `${n}× ${x}` : x);
}

function estDebitosPorPedido(linhas) {
  const porPedido = new Map();
  for (const l of linhas) {
    let p = porPedido.get(l.pedidoId);
    if (!p) { p = { pedidoId: l.pedidoId, ts: l.ts, canal: l.canal, produtos: [], linhas: [], itens: {} }; porPedido.set(l.pedidoId, p); }
    p.produtos.push(l.qtd > 1 ? `${l.qtd}× ${l.nome}` : l.nome);
    p.linhas.push(l);
    for (const pz of (l.pizzas || [])) {
      const base = produtosPizza.find(b => new RegExp(pz.tamanho, 'i').test(b.nome));
      if (base) _estAcumFicha(base.fichaTecnica, 1, p.itens);
      for (const [k, meias] of Object.entries(pz.meias || {})) {
        const opc = vendasOpcaoDeSabor(k);
        if (opc) _estAcumFicha(opc.fichaTecnica, meias, p.itens);
      }
    }
    for (const b of (l.bebidas || [])) _estAcumBebida(b.nome, b.qtd || 1, p.itens);
  }
  for (const p of porPedido.values()) { p.desc = _estDescPedido(p.linhas); delete p.linhas; }
  return [...porPedido.values()].sort((a, b) => _estMs(b.ts) - _estMs(a.ts));
}

async function estBuscarDebitos(desdeISO, ateISO = null) {
  if (!desdeISO || typeof _vFetchPeriodo !== 'function') return [];
  const linhas = await _vFetchPeriodo(desdeISO, ateISO);
  return estDebitosPorPedido(linhas);
}

// ── Entra no CMV? ──────────────────────────────────────────────
// Regra de negócio: o CMV só conta o que influencia a venda direta
// (insumos e processados). Escritório, higiene e descartáveis são contados
// no estoque, mas entram como outra categoria de despesa. Configurável por
// categoria em Configurações › Personalização › Estoque.
const EST_CATS_FORA_CMV_PADRAO = ['MATERIAL DE ESCRITÓRIO', 'HIGIENE E LIMPEZA', 'DESCARTÁVEIS'];
function estCatsForaCMV() {
  const cfg = typeof getConfig === 'function' ? getConfig() : {};
  return new Set(Array.isArray(cfg.catsForaCMV) ? cfg.catsForaCMV : EST_CATS_FORA_CMV_PADRAO);
}
const estCatNoCMV  = (cat, fora = estCatsForaCMV()) => !fora.has(cat || 'Outros');
const estItemNoCMV = (item, fora) => estCatNoCMV(item?.cat, fora);

// ── Centros e locais ───────────────────────────────────────────
// EST_LOJA é o centro "Vai Ter Pizza" (o saldo único). Local marcado como
// estoque em terceiro (a Gráfica) é um centro à parte. Qualquer outro local
// pertence à loja e só existe para a contagem.

const EST_SEM_LOCAL = '_sem_local';
const EST_LOJA = 'loja';

function estLocalTerceiro(id) {
  if (!id || id === EST_LOJA || id === EST_SEM_LOCAL) return false;
  const l = (typeof inventarioLocs !== 'undefined' ? inventarioLocs : []).find(x => x.id === id);
  return l ? l.terceiro === true || (l.terceiro === undefined && /^grafica/i.test(id)) : /^grafica/i.test(id);
}
const estCentro = l => estLocalTerceiro(l) ? l : EST_LOJA;
const estLocaisTerceiro = () => (typeof inventarioLocs !== 'undefined' ? inventarioLocs : []).filter(l => estLocalTerceiro(l.id));
const estCentroLabel = c => c === EST_LOJA ? 'Vai Ter Pizza' : estLocalLabel(c);

// Locais da loja onde o item é contado (cadastro). Campos antigos (localEntrada/
// localSaida) ainda valem para itens que não foram salvos de novo.
function estLocaisDoItem(item) {
  const l = [...new Set([item.localEntrada, item.localSaida, ...(item.locais || [])].filter(x => x && x !== EST_SEM_LOCAL && !estLocalTerceiro(x)))];
  return l.length ? l : [EST_SEM_LOCAL];
}
// Estoque em terceiro do item (ex.: caixas guardadas na Gráfica), ou null
function estTerceiroDoItem(item) {
  if (!item) return null;
  if ('localTerceiro' in item) return item.localTerceiro || null;
  return [item.localEntrada, item.localSaida, ...(item.locais || [])].find(estLocalTerceiro) || null;
}
// Saída (vendas, baixas, produção) é sempre do saldo da loja. Compra de item
// guardado em terceiro entra no terceiro; o resto entra na loja.
const estLocalSaida   = () => EST_LOJA;
const estLocalEntrada = item => estTerceiroDoItem(item) || EST_LOJA;
const estTipoItem     = item => item.isProd ? 'preparado' : 'insumo';

// ── Apresentações de compra (embalagens) ─────────────────────────
// item.apresentacoes = [{ id, nome, qtd, padrao, ativa }] — qtd na unidade do item
// (ex.: Calabresa em kg → "Pacote 5 kg" = 5, "Caixa 50 kg" = 50). Item antigo
// sem a lista usa a embalagem única de antes (unidCompra / qtdEmb).
function estApresentacoes(item, soAtivas = true) {
  const aps = Array.isArray(item?.apresentacoes) ? item.apresentacoes
    : (item?.unidCompra && Number(item.qtdEmb) > 0
      // embalagem antiga igual à própria unidade (ex.: "Kg" com 1 kg) não é apresentação
      && !(Number(item.qtdEmb) === 1 && String(item.unidCompra).trim().toLowerCase() === String(item.unit || '').toLowerCase())
      ? [{ id: 1, nome: item.unidCompra, qtd: Number(item.qtdEmb), padrao: true, ativa: true }] : []);
  return soAtivas ? aps.filter(a => a.ativa !== false && Number(a.qtd) > 0) : aps;
}
// Quantidade na apresentação escolhida: "2 Caixa 10 kg (20 kg)"; sem apresentação: "20 kg".
// ap = { nome, fator } (o que fica salvo no pedido)
function estQtdApresentacao(qtd, unidade, ap) {
  const base = `${_estQ(qtd)} ${unidade || ''}`.trim();
  return ap && Number(ap.fator) > 0 ? `${_estQ(qtd / ap.fator)} ${ap.nome} (${base})` : base;
}

// ── Cálculo ────────────────────────────────────────────────────
// Quanto cada movimentação mexe em cada centro: [[centro, delta], …]
// Transferência entre locais da loja (registros antigos) não mexe em nada.
function estEfeitoMov(m) {
  const q = Number(m.qtd) || 0;
  if (m.tipo === 'transferencia') {
    const o = estCentro(m.local_origem), d = estCentro(m.local_destino);
    return o === d ? [] : [[o, -q], [d, q]];
  }
  if (m.sinal > 0) return [[estCentro(m.local_destino || m.local_origem), q]];
  if (m.sinal < 0) return [[estCentro(m.local_origem || m.local_destino), -q]];
  return [];
}
// Entrega da Gráfica para a loja (conta como compra da loja no CMV)
const estEhEntregaTerceiro = m => m.tipo === 'transferencia' && estLocalTerceiro(m.local_origem) && !estLocalTerceiro(m.local_destino);

const _EST_GRUPO_MOV = {
  recebimento: 'entradas', compra_avulsa: 'entradas', producao: 'entradas', entrada_manual: 'entradas',
  baixa: 'baixas', consumo_producao: 'baixas', ajuste_contagem: 'ajustes', transferencia: 'transferencias',
};
const _estPlVazio = () => ({ saldo: 0, base: 0, baseData: null, entradas: 0, vendas: 0, baixas: 0, transferencias: 0, ajustes: 0 });

/**
 * Calcula o saldo de todos os itens ativos (agora, ou no momento `ate`).
 * → { porItem: Map itemId → resumo, debitos:[pedidos], geradoEm }
 *   resumo = { item, total (saldo da loja), terceiro (saldo em terceiros),
 *              porLocal: { centro: { saldo, base, baseData, entradas, vendas,
 *              baixas, transferencias, ajustes } }, semContagem }
 *   porLocal tem a chave EST_LOJA e, se houver, a do terceiro (ex.: Gráfica).
 */
async function estCalcularSaldos({ ate = null } = {}) {
  // `ate`: saldo naquele momento (ex.: hora em que o estoque foi contado),
  // ignorando contagens, movimentações e vendas posteriores.
  const [bases, movs] = await Promise.all([estBuscarBasesContagem(ate), estBuscarMovimentacoes({ ate })]);
  const ativos = items.filter(i => i.active !== false);

  // Débitos de venda: só a partir da base de loja mais antiga
  const datasBase = [...bases.entries()].filter(([k]) => k.endsWith('|' + EST_LOJA)).map(([, b]) => b.data).sort((a, b) => _estMs(a) - _estMs(b));
  const debitos = datasBase.length ? await estBuscarDebitos(new Date(_estMs(datasBase[0])).toISOString(), ate) : [];

  const porItem = new Map();
  for (const item of ativos) {
    const porLocal = { [EST_LOJA]: _estPlVazio() };
    const ter = estTerceiroDoItem(item);
    if (ter) porLocal[ter] = _estPlVazio();
    for (const [k, b] of bases) {
      const [id, centro] = [Number(k.slice(0, k.indexOf('|'))), k.slice(k.indexOf('|') + 1)];
      if (id !== item.id) continue;
      const pl = porLocal[centro] || (porLocal[centro] = _estPlVazio());
      pl.base = b.qtd; pl.baseData = b.data;
    }
    const semContagem = !porLocal[EST_LOJA].baseData;
    if (semContagem) {
      // Sem contagem ainda: saldo antigo (importação CW) menos o que as movimentações já mexeram nele
      const movsItem = movs.filter(m => m.item_id === item.id && m.ref_tipo !== 'desperdicio_legado');
      porLocal[EST_LOJA].base = (Number(item.qty) || 0) - movsItem.reduce((s, m) => s + estEfeitoMov(m).reduce((a, [c, d]) => a + (c === EST_LOJA || !porLocal[c]?.baseData ? d : 0), 0), 0);
    }
    porItem.set(item.id, { item, porLocal, semContagem, total: 0, terceiro: 0 });
  }

  // Movimentações depois da base de cada centro
  for (const m of movs) {
    const r = porItem.get(m.item_id);
    if (!r || (r.semContagem && m.ref_tipo === 'desperdicio_legado')) continue; // migradas: já estavam no item.qty
    for (const [centro, delta] of estEfeitoMov(m)) {
      const pl = r.porLocal[centro] || (r.porLocal[centro] = _estPlVazio());
      if (pl.baseData && _estMs(m.data_mov) <= _estMs(pl.baseData)) continue;
      const g = estEhEntregaTerceiro(m) && centro === EST_LOJA ? 'entradas' : (_EST_GRUPO_MOV[m.tipo] || 'ajustes');
      pl[g] += delta;
    }
  }

  // Vendas automáticas: debitam a loja, depois da base dela
  for (const ped of debitos) {
    for (const [idStr, qtd] of Object.entries(ped.itens)) {
      const r = porItem.get(Number(idStr));
      if (!r || r.semContagem) continue;
      const pl = r.porLocal[EST_LOJA];
      if (!pl.baseData || _estMs(ped.ts) <= _estMs(pl.baseData)) continue;
      pl.vendas -= qtd;
    }
  }

  for (const r of porItem.values()) {
    for (const [c, pl] of Object.entries(r.porLocal)) {
      pl.saldo = pl.base + pl.entradas + pl.vendas + pl.baixas + pl.transferencias + pl.ajustes;
      if (c === EST_LOJA) r.total = pl.saldo; else r.terceiro += pl.saldo;
    }
  }
  return { porItem, debitos, geradoEm: new Date().toISOString() };
}

// Cache simples: a aba Estoque e as próximas (Contagem, Movimentações) leem daqui
let _estSaldosCache = null;
let _estSaldosPromise = null;
async function estSaldos(forcar = false) {
  if (_estSaldosCache && !forcar) return _estSaldosCache;
  if (_estSaldosPromise && !forcar) return _estSaldosPromise;
  _estSaldosPromise = estCalcularSaldos()
    .then(r => { _estSaldosCache = r; return r; })
    .finally(() => { _estSaldosPromise = null; });
  return _estSaldosPromise;
}
function estInvalidarSaldos() { _estSaldosCache = null; }

// Último preço pago (histórico de compras)
function estUltimoPreco(itemId) {
  let ult = null;
  for (const p of (typeof priceHistory !== 'undefined' ? priceHistory : [])) {
    if (p.itemId !== itemId || !(p.precoUnit > 0)) continue;
    if (!ult || _estMs(p.data) >= _estMs(ult.data)) ult = p;
  }
  return ult;
}
