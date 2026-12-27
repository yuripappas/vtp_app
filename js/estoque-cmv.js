/**
 * VTP Compras — Vai Ter Pizza!
 * estoque-cmv.js — CMV real e GAP por ciclo (módulo CMV › aba "CMV do ciclo")
 *
 *   CMV real     = estoque inicial + compras − estoque final      (R$)
 *   CMV teórico  = vendas do período × fichas técnicas (débito automático)
 *   Perdas       = baixas registradas no período
 *   GAP          = CMV real − CMV teórico − perdas   → o que ninguém explicou
 *
 * Só entram as categorias marcadas como "Entra no CMV" (escritório, higiene e
 * descartáveis ficam fora — ver estCatsForaCMV).
 *
 * Estoque inicial: contagem de abertura (1º ciclo) ou o fechamento do ciclo
 * anterior (contagens de ciclo aprovadas com data = início do ciclo).
 * Estoque final: contagens de fechamento do ciclo, aprovadas.
 * Valores pelo custo congelado na contagem (custo_unit do item contado) e,
 * nas compras, pelo custo da nota.
 * Faturamento: soma de cw_pedidos.total (mesma fonte do Dashboard e do Vendas).
 *
 * Estoque em terceiro (Gráfica): fica fora do CMV. A compra na gráfica (nota)
 * não conta; cada ENTREGA da gráfica para a loja conta como compra da loja,
 * pelo custo da nota. Contagens feitas na gráfica (até nov/2026) são ignoradas.
 *
 * Duas bases (seletor na tela, _cmvBase):
 *  • 'geral' (padrão): estoque inicial/final = insumos comprados + processados
 *    contados, convertidos nos insumos de origem pela ficha (ftQtdNativaPreparo, por
 *    rendimento_kg). Mede o consumo do ciclo só com contagens — não depende de
 *    lançar produção. Ex.: 10 kg de Triturada contada = 10,2 kg de Barra.
 *  • 'compras': só os insumos comprados; processados à parte, só para confronto
 *    (real = inicial + produção lançada − final). Oscila quando o estoque de
 *    processados sobe ou desce no ciclo (procIni → procFim, avisado na tela).
 * Teórico e perdas:
 *  • 'geral': vendas × ficha, descendo o processado até o insumo comprado.
 *  • 'compras' (padrão desde 25/11/2026): o processado com ficha só puxa insumo
 *    pelo que teve que ser PRODUZIDO no ciclo, descontando o estoque dele:
 *      produção = saída digital do processado (vendas + baixas) − estoque inicial
 *                 do processado + estoque final do processado   (mín. 0)
 *    e essa produção desce pela ficha até o insumo comprado. Ex.: Barra 50 kg,
 *    Triturada 10 kg no início, saíram 30 kg de Triturada e ela zerou → produção
 *    20 kg → teórico da Barra = 20 kg pela ficha. Esses insumos ficam marcados
 *    como "estimado" (estimadoDe). Ordens de produção ainda não entram aqui.
 * O resultado guarda as duas (porBase) e os campos da tela seguem _cmvBase.
 */

// Padrão: CMV Compras (25/11/2026). A troca para Geral vale até recarregar a página.
let _cmvBase = 'compras';
function cmvSetBase(b) {
  _cmvBase = b === 'compras' ? 'compras' : 'geral';
  if (typeof _cmvAba !== 'undefined' && _cmvAba === 'consumo' && typeof _csRender === 'function') _csRender();
  else estRenderAbaCMV();
}
function cmvBaseHtml() {
  const b = (id, t, dica) => { const on = _cmvBase === id; return `<button onclick="cmvSetBase('${id}')" title="${dica}" style="padding:7px 14px;border:none;cursor:pointer;font-family:inherit;font-size:var(--text-sm);font-weight:700;border-radius:var(--radius-field);
    background:${on ? 'var(--purple)' : 'transparent'};color:${on ? '#fff' : 'var(--text2)'}">${t}</button>`; };
  return `<div style="display:inline-flex;align-items:center;gap:8px"><span style="font-size:var(--text-sm);color:var(--text2);font-weight:600">Base</span>
    <div style="display:inline-flex;gap:3px;background:var(--surface2);border-radius:var(--radius-field);padding:3px">
      ${b('geral', 'CMV Geral', 'Insumos comprados + processados contados, convertidos pela ficha')}${b('compras', 'CMV Compras', 'Só os insumos comprados; processados fora do cálculo')}</div></div>`;
}

// Processado → insumos comprados, recursivo. → { insumoId: qtd } (ou o próprio item se não for processado / sem ficha)
function estExplodirItem(itemId, qtd, acc = {}, visitados = new Set()) {
  const it = items.find(i => i.id === itemId);
  const ings = it?.isProd ? it.fichaTecnica?.ingredientes : null;
  if (!it || !ings?.length || visitados.has(it.id)) { acc[itemId] = (acc[itemId] || 0) + qtd; return acc; }
  const fracao = qtd / (it.fichaTecnica.rendimento_kg || 1);
  visitados.add(it.id);
  for (const ing of ings) if (ing.item_id != null && ing.peso_g > 0) estExplodirItem(ing.item_id, ftQtdNativaPreparo(ing) * fracao, acc, visitados);
  visitados.delete(it.id);
  return acc;
}

let _cmvCicloId = null;
let _cmvCache = {};   // cicloId → resultado

// CMV projetado do período: o mesmo cálculo da aba "CMV projetado" (vendas × fichas)
async function _cmvProjetado(inicioISO, fimISO) {
  try {
    const linhas = await vendasCarregarPeriodo(inicioISO, fimISO);
    let receita = 0, custo = 0;
    Object.values(vendasPorCategoria(linhas)).forEach(x => { receita += x.receita; custo += x.custo; });
    return { receita, custo };
  } catch (e) { console.warn('[cmv] projetado:', e.message); return null; }
}

async function _cmvFaturamento(inicioISO, fimISO) {
  const PAGE = 1000; let total = 0, pedidos = 0;
  for (let from = 0; ; from += PAGE) {
    let q = _estSb().from('cw_pedidos').select('total, status').gt('cw_created_at', inicioISO).order('id').range(from, from + PAGE - 1);
    if (fimISO) q = q.lte('cw_created_at', fimISO);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    for (const p of (data || [])) {
      if (p.status === 'canceling' || p.status === 'canceled') continue;
      total += Number(p.total) || 0; pedidos++;
    }
    if (!data || data.length < PAGE) break;
  }
  return { total, pedidos };
}

async function _cmvItensDasContagens(ids) {
  if (!ids.length) return [];
  const out = [];
  for (let i = 0; i < ids.length; i += 200) {
    out.push(...await _estSelectTodos(() => _estSb().from('est_contagem_itens')
      .select('item_id, item_nome, unidade, categoria, contado, custo_unit, debito_auto').in('contagem_id', ids.slice(i, i + 200)).not('contado', 'is', null).is('removido_em', null)));
  }
  return out;
}

async function estCalcularCMV(ciclo, contagens) {
  const fora = estCatsForaCMV();
  const noCmv = cat => estCatNoCMV(cat, fora);
  const inicio = ciclo.inicio;
  const ate = ciclo.fim || null;
  const concl = contagens.filter(c => c.status === 'aplicada' && c.tipo_id === 'cmv' && !estLocalTerceiro(c.local_id));
  // Abertura: contagens de ciclo aprovadas no instante de início do ciclo
  const abertura = concl.filter(c => Math.abs(_estMs(c.data_ref) - _estMs(inicio)) < 1000);
  const fechamento = concl.filter(c => c.ciclo_id === ciclo.id && c.fecha_ciclo);
  const fimReal = ate || (fechamento.length ? fechamento.map(c => c.data_ref).sort((a, b) => _estMs(b) - _estMs(a))[0] : null);
  const fimConsulta = fimReal || new Date().toISOString();

  const [itensIni, itensFim, movs, debitos, fat, proj] = await Promise.all([
    _cmvItensDasContagens(abertura.map(c => c.id)),
    _cmvItensDasContagens(fechamento.map(c => c.id)),
    estBuscarMovimentacoes({ desde: inicio, ate: fimConsulta }),
    estBuscarDebitos(inicio, fimConsulta),
    _cmvFaturamento(inicio, fimConsulta),
    _cmvProjetado(inicio, fimConsulta),
  ]);

  // Por item: quantidades e valores
  const porItem = new Map();
  const reg = (id, nome, cat, unid) => {
    if (!porItem.has(id)) {
      const it = items.find(i => i.id === id);
      porItem.set(id, { id, nome: nome || it?.name || '—', cat: cat ?? it?.cat, unid: unid || it?.unit || '',
        debAuto: false, ini: 0, iniV: 0, fim: 0, fimV: 0, iniG: 0, iniGV: 0, fimG: 0, fimGV: 0, compras: 0, comprasV: 0, producao: 0,
        vendas: 0, vendasV: 0, perdas: 0, perdasV: 0, vendasC: 0, vendasCV: 0, perdasC: 0, perdasCV: 0, clV: {}, clCV: {}, clQ: {}, estimadoDe: null, custo: it?.cost || 0,
        proc: !!it?.isProd, semFicha: !!(it?.isProd && !it.fichaTecnica?.ingredientes?.length), viaProc: {} });
    }
    return porItem.get(id);
  };
  // Lança qtd (e valor) do item; processado é distribuído pelos insumos da ficha.
  // O valor do processado é rateado pelo custo de cada parte, pra o total em R$ não mudar.
  const somar = (acc, classe, v) => { acc[classe] = (acc[classe] || 0) + v; };   // perdas por classe (desperdício × consumo × ajuste)
  const lancar = (id, qtd, valor, campo, campoV, info = {}) => {
    const partes = Object.entries(estExplodirItem(Number(id), Number(qtd) || 0)).map(([k, q]) => [Number(k), q]);
    const viaProc = partes.length > 1 || (partes[0] && partes[0][0] !== Number(id));
    const pesos = partes.map(([k, q]) => q * (items.find(i => i.id === k)?.cost || 0));
    const somaP = pesos.reduce((a, b) => a + b, 0);
    partes.forEach(([k, q], i) => {
      const r = viaProc ? reg(k) : reg(k, info.nome, info.cat, info.unid);
      r[campo] += q;
      const vParte = !campoV ? 0 : valor === null ? q * r.custo : somaP > 0 ? valor * pesos[i] / somaP : valor / partes.length;
      if (campoV) r[campoV] += vParte;
      if (info.classe) somar(r.clV, info.classe, vParte);
      if (viaProc && (campo === 'iniG' || campo === 'fimG')) {
        const nm = items.find(x => x.id === Number(id))?.name || info.nome || '?';
        const vp = r.viaProc[nm] || (r.viaProc[nm] = { ini: 0, fim: 0, unid: items.find(x => x.id === Number(id))?.unit || '' });
        vp[campo === 'iniG' ? 'ini' : 'fim'] += Number(qtd) || 0;
      }
    });
    return partes;
  };
  // Contagem: cada item no próprio registro (processado não vira insumo)
  const contar = (x, campo) => { const r = reg(x.item_id, x.item_nome, x.categoria, x.unidade); r[campo] += +x.contado; r[campo + 'V'] += x.contado * (x.custo_unit || 0); };
  // Processado com ficha: o que vai para o CMV desce aos insumos; aqui fica a linha dele, só para confronto
  const comFicha = id => { const it = items.find(i => i.id === Number(id)); return !!(it?.isProd && it.fichaTecnica?.ingredientes?.length); };
  for (const x of itensIni) contar(x, 'ini');
  for (const x of itensFim) contar(x, 'fim');
  // Base geral: o processado contado entra nos insumos de origem (valor rateado pelo custo de cada parte)
  const contarGeral = (x, campo) => {
    if (comFicha(x.item_id)) lancar(x.item_id, x.contado, x.contado * (x.custo_unit || 0), campo + 'G', campo + 'GV', { nome: x.item_nome, cat: x.categoria, unid: x.unidade });
    else { const r = reg(x.item_id, x.item_nome, x.categoria, x.unidade); r[campo + 'G'] += +x.contado; r[campo + 'GV'] += x.contado * (x.custo_unit || 0); }
  };
  for (const x of itensIni) contarGeral(x, 'ini');
  for (const x of itensFim) contarGeral(x, 'fim');
  for (const m of movs) {
    if (_estMs(m.data_mov) <= _estMs(inicio)) continue;
    const v = (Number(m.qtd) || 0) * (Number(m.custo_unit) || 0);
    const info = { nome: m.item_nome, cat: m.categoria, unid: m.unidade };
    if (m.tipo === 'recebimento' || m.tipo === 'compra_avulsa') { if (!estLocalTerceiro(m.local_destino)) lancar(m.item_id, m.qtd, v, 'compras', 'comprasV', info); }
    else if (estEhEntregaTerceiro(m)) lancar(m.item_id, m.qtd, v || (Number(m.qtd) || 0) * (items.find(i => i.id === m.item_id)?.cost || 0), 'compras', 'comprasV', info);
    else if (m.tipo === 'producao') reg(m.item_id, m.item_nome, m.categoria, m.unidade).producao += +m.qtd;   // só informativo
    else if (m.tipo === 'baixa') {
      const classe = tipoSaidaClasse(m.tipo_baixa);
      lancar(m.item_id, m.qtd, v, 'perdas', 'perdasV', { ...info, classe });
      if (comFicha(m.item_id)) { const r = reg(m.item_id, m.item_nome, m.categoria, m.unidade); r.perdas += +m.qtd; somar(r.clQ, classe, +m.qtd); }
      else { const r = reg(m.item_id, m.item_nome, m.categoria, m.unidade); r.perdasC += +m.qtd; r.perdasCV += v; somar(r.clCV, classe, v); }
    }
  }
  for (const p of debitos) {
    for (const [id, q] of Object.entries(p.itens)) {
      lancar(Number(id), q, null, 'vendas', 'vendasV').forEach(([k]) => { reg(k).debAuto = true; });
      if (comFicha(id)) { const r = reg(Number(id)); r.vendas += q; r.debAuto = true; }
      else { const r = reg(Number(id)); r.vendasC += q; r.vendasCV += q * r.custo; r.debAuto = true; }
    }
  }

  const temIni = abertura.length > 0, temFim = fechamento.length > 0;
  // Base Compras: processado com ficha puxa insumo só pelo que foi produzido no ciclo
  for (const rp of [...porItem.values()].filter(r => comFicha(r.id))) {
    const saida = rp.vendas + rp.perdas;
    const prod = Math.max(0, saida - (temIni ? rp.ini : 0) + (temFim ? rp.fim : 0));
    if (!(prod > 0.0005)) continue;
    const fv = saida > 0 ? rp.vendas / saida : 1;   // parte venda × parte baixa
    for (const [k, q] of Object.entries(estExplodirItem(rp.id, prod))) {
      const r = reg(Number(k));
      r.vendasC += q * fv; r.vendasCV += q * fv * r.custo;
      r.perdasC += q * (1 - fv); r.perdasCV += q * (1 - fv) * r.custo;
      if (rp.perdas > 0) for (const [c, qc] of Object.entries(rp.clQ)) somar(r.clCV, c, q * (1 - fv) * r.custo * qc / rp.perdas);
      r.debAuto = true;
      (r.estimadoDe ||= []).push({ nome: rp.nome, unid: rp.unid, saida, ini: temIni ? rp.ini : 0, fim: temFim ? rp.fim : 0, prod, usa: q });
    }
  }

  const procs = [...porItem.values()].filter(r => noCmv(r.cat) && r.proc);
  const procIni = procs.reduce((s, r) => s + r.iniV, 0), procFim = procs.reduce((s, r) => s + r.fimV, 0);
  const compras = [...porItem.values()].filter(r => noCmv(r.cat) && !r.proc).reduce((s, r) => s + r.comprasV, 0);

  // Monta a visão de uma base: g = true usa os estoques com processados convertidos
  const montar = g => {
    const I = g ? 'iniG' : 'ini', F = g ? 'fimG' : 'fim';
    const V = g ? 'vendas' : 'vendasC', P = g ? 'perdas' : 'perdasC';
    const insumos = [...porItem.values()].filter(r => noCmv(r.cat) && !r.proc);
    const teorico = insumos.reduce((s, r) => s + r[V + 'V'], 0);
    const perdas = insumos.reduce((s, r) => s + r[P + 'V'], 0);
    const perdasDe = {};
    for (const r of insumos) for (const [c, v] of Object.entries(g ? r.clV : r.clCV)) somar(perdasDe, c, v);
    // geral: processado com ficha já está dentro dos insumos; sem ficha fica como linha própria
    const entra = r => noCmv(r.cat) && (!r.proc || (g && r.semFicha));
    const lista = [...porItem.values()].filter(entra);
    const ei = lista.reduce((s, r) => s + r[I + 'V'], 0), ef = lista.reduce((s, r) => s + r[F + 'V'], 0);
    const real = temIni && temFim ? ei + compras - ef : null;
    const gap = real !== null ? real - teorico - perdas : null;
    const consumoDe = r => r[I] + r.compras + (r.proc ? r.producao : 0) - r[F];
    // Tabela do ciclo: todo item do CMV que teve estoque, compra ou venda.
    // Teórico = vendas pela ficha + baixas registradas. Diferença = teórico − real:
    // positivo = sobrou (sobra), negativo = sumiu (falta).
    const divergencias = temIni && temFim ? lista.map(r => {
      const consumo = consumoDe(r), teorico = r[V] + r[P], dif = teorico - consumo;
      return { ...r, ei: r[I], ef: r[F], consumo, teorico, dif, difV: dif * r.custo,
        difPct: teorico > 0.0005 ? dif / teorico * 100 : null, estimadoDe: g ? null : r.estimadoDe };
    }).filter(r => [r.ei, r.ef, r.compras, r.teorico].some(v => Math.abs(v) > 0.0005))
      .sort((a, b) => Math.abs(b.difV) - Math.abs(a.difV)) : [];
    const consumoTop = temIni && temFim ? lista.map(r => ({ ...r, consumoV: r[I + 'V'] + r.comprasV - r[F + 'V'] }))
      .filter(r => r.consumoV > 0.005).sort((a, b) => b.consumoV - a.consumoV).slice(0, 10) : [];
    // Itens do Consumo de insumos: na geral o processado com ficha some (está nos insumos); na compras fica à parte
    const itens = [...porItem.values()].filter(r => !(g && r.proc && !r.semFicha)).map(r => {
      const real = temIni && temFim ? consumoDe(r) : null;
      const digital = r[V] + r[P];
      return { ...r, estimadoDe: g ? null : r.estimadoDe, viaProc: g ? r.viaProc : {}, proc: g ? false : r.proc, noCmv: noCmv(r.cat), real, realV: real !== null ? real * r.custo : null, digital, digitalV: digital * r.custo,
        dif: real !== null ? real - digital : null, difV: real !== null ? (real - digital) * r.custo : null };
    });
    return { ei, ef, real, gap, teorico, perdas, perdasDe, divergencias, consumoTop, itens };
  };
  const porBase = { geral: montar(true), compras: montar(false) };

  const res = {
    ciclo, inicio, fim: fimReal, aberto: !fimReal, temIni, temFim, aberturaCount: abertura.length,
    compras, fat: fat.total, pedidos: fat.pedidos, procIni, procFim, nProc: procs.length, porBase,
    custos: _cmvVariacaoCustos(inicio, fimReal), geradoEm: new Date().toISOString(),
    proj: proj?.custo ?? null, projRec: proj?.receita ?? null,
  };
  // Projetado e GAP pelo mesmo motor da aba "CMV projetado" (vendas × custo da ficha de cada venda)
  res.projPct = res.proj !== null && res.projRec > 0 ? res.proj / res.projRec * 100 : null;
  Object.defineProperty(res, 'gapProj', { get: () => res.real !== null && res.proj !== null ? res.real - res.proj - res.perdas : null, enumerable: true });
  // Campos da base escolhida (seguem o seletor sem recalcular) + a outra base para comparação
  for (const k of ['ei', 'ef', 'real', 'gap', 'teorico', 'perdas', 'perdasDe', 'divergencias', 'consumoTop', 'itens'])
    Object.defineProperty(res, k, { get: () => res.porBase[_cmvBase][k], enumerable: true });
  Object.defineProperty(res, 'outra', { get: () => res.porBase[_cmvBase === 'geral' ? 'compras' : 'geral'] });
  return res;
}

// ── Render ─────────────────────────────────────────────────────

async function estRenderAbaCMV(forcar = false) {
  const el = document.getElementById('cmvAbaBody');
  if (!el) return;
  try {
    if (!_ctgDados || forcar) await _ctgCarregar();
  } catch (e) {
    el.innerHTML = `<div style="padding:40px;text-align:center;color:var(--red)">Não consegui carregar os ciclos: ${_estEsc(e.message)}</div>`;
    return;
  }
  const ciclos = _ctgDados.ciclos;
  if (!ciclos.length) {
    el.innerHTML = `<div class="card d-card ds-card" style="padding:40px;text-align:center">
      <div style="font-size:var(--text-lg);font-weight:800;margin-bottom:6px">Nenhum ciclo ainda</div>
      <div style="font-size:var(--text-md);color:var(--text2);max-width:560px;margin:0 auto 16px;line-height:1.5">
        O CMV real precisa de duas contagens: a de abertura (estoque inicial) e a de fechamento (estoque final). Comece pela contagem de abertura na aba Contagem.</div>
      <button class="btn d-btn btn-primary d-btn-primary" onclick="_estCpAba='contagens';goModule('estoque')">Ir para Contagem</button></div>`;
    return;
  }
  if (!_cmvCicloId || !ciclos.some(c => c.id === _cmvCicloId)) _cmvCicloId = ciclos[0].id;
  const ciclo = ciclos.find(c => c.id === _cmvCicloId);

  if (!_cmvCache[ciclo.id] || forcar || ciclo.status === 'aberto') {
    el.innerHTML = `<div style="padding:60px;display:flex;align-items:center;justify-content:center;gap:8px;color:var(--muted);font-size:var(--text-md)">
      ${lc('refresh-cw', 16, 'currentColor')} Calculando o CMV do ciclo…</div>`;
    try { _cmvCache[ciclo.id] = await estCalcularCMV(ciclo, _ctgDados.contagens); }
    catch (e) {
      el.innerHTML = `<div style="padding:40px;text-align:center;color:var(--red)">Não consegui calcular o CMV: ${_estEsc(e.message)}
        <br><button class="btn d-btn btn-outline btn-sm d-btn-sm" style="margin-top:12px" onclick="estRenderAbaCMV(true)">Tentar de novo</button></div>`;
      return;
    }
  }
  if (!document.getElementById('cmvAbaBody')) return;
  _cmvRender(_cmvCache[ciclo.id]);
}

const CMV_TAB_LINHAS = 30;
// Teórico com ícone quando vem da produção estimada de um processado (base Compras)
function _cmvTeoricoHtml(x, q) {
  if (!x.estimadoDe?.length) return q(x.teorico, x.unid);
  const dica = 'Estimado pela produção do processado (saída − estoque inicial + estoque final):\n'
    + x.estimadoDe.map(e => `${e.nome}: ${_estQ(e.saida)} − ${_estQ(e.ini)} + ${_estQ(e.fim)} = ${_estQ(e.prod)} ${e.unid} produzidos → ${_estQ(e.usa)} ${x.unid} deste item`).join('\n');
  return `<span title="${_estEsc(dica)}" style="cursor:help;display:inline-flex;align-items:center;gap:5px">${lc('git-branch', 12, 'var(--purple)')}${q(x.teorico, x.unid)}</span>`;
}
let _cmvTabTodos = false;

function _cmvRender(r) {
  const el = document.getElementById('cmvAbaBody');
  const ciclos = _ctgDados.ciclos;
  const pct = (v, base) => base > 0 && v !== null ? (v / base * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + '%' : '—';
  const meta = (typeof _vdMetaCMV !== 'undefined' ? _vdMetaCMV : 30);
  const card = (titulo, valor, sub, cor = 'var(--text)', destaque = false, nota = '') => `
    <div class="ds-kpi${destaque ? ' ds-kpi-hl' : ''}">
      <div class="ds-kpi-l">${titulo}</div>
      <div class="ds-kpi-v" style="color:${cor}">${valor}</div>
      ${nota ? `<div class="ds-kpi-sub" style="color:var(--fg-muted);font-weight:500;line-height:1.4">${nota}</div>` : ''}
    </div>`;
  const nd = '<span style="color:var(--muted)">—</span>';
  const pDesp = r.perdasDe.desperdicio || 0, pCons = r.perdasDe.consumo || 0, pAjuste = r.perdasDe.ajuste || 0;
  const cmvPct = r.real !== null && r.fat > 0 ? r.real / r.fat * 100 : null;
  const teoPct = r.fat > 0 ? r.teorico / r.fat * 100 : null;
  const pp = v => (v >= 0 ? '+' : '−') + Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' p.p.';
  const notaProj = r.projPct === null ? '' : `Projetado <b>${r.projPct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%</b>${cmvPct !== null
    ? ` · gap <b style="color:${cmvPct - r.projPct > 0.05 ? 'var(--danger-fg)' : 'var(--success-fg)'}">${pp(cmvPct - r.projPct)}</b> (${_estR(r.real - r.proj)})` : ''}`;

  const periodo = `${new Date(r.inicio).toLocaleDateString('pt-BR')} → ${r.fim ? new Date(r.fim).toLocaleDateString('pt-BR') : 'em aberto'}`;
  let aviso = '';
  if (!r.temIni) aviso = 'A contagem de abertura deste ciclo ainda não foi aprovada — sem estoque inicial, não dá pra calcular o CMV real.';
  else if (!r.temFim) aviso = 'Ciclo em aberto — CMV real, estoque final e GAP só aparecem depois da contagem de fechamento aprovada. Por enquanto: estoque inicial, compras, faturamento, CMV teórico e perdas.';

  const th = (t, a = 'right') => `<th style="padding:9px 12px;text-align:${a};font-size:var(--text-xs);font-weight:700;color:var(--muted);white-space:nowrap">${t}</th>`;

  el.innerHTML = `
    <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;margin-bottom:14px">
      <select class="inp d-select" style="width:auto;font-size:var(--text-md)" onchange="_cmvCicloId=this.value;estRenderAbaCMV()">
        ${ciclos.map(c => `<option value="${c.id}"${c.id === _cmvCicloId ? ' selected' : ''}>Ciclo ${new Date(c.inicio).toLocaleDateString('pt-BR')} → ${c.fim ? new Date(c.fim).toLocaleDateString('pt-BR') : 'em aberto'}</option>`).join('')}
      </select>
      ${cmvBaseHtml()}
      <span style="font-size:var(--text-sm);color:var(--muted)">${r.pedidos} pedidos</span>
      <button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" style="margin-left:auto" onclick="estRenderAbaCMV(true)" title="Recalcular">${lc('refresh-cw', 13, 'currentColor')}</button>
    </div>
    ${aviso ? `<div style="display:flex;gap:8px;padding:10px 14px;border-radius:var(--radius-field);background:var(--warning-bg);color:var(--warning-fg);font-size:var(--text-sm);line-height:1.5;margin-bottom:14px">${lc('info', 14, 'currentColor')}<div>${aviso}</div></div>` : ''}

    <div class="ds-stats" style="margin-bottom:12px">
      ${card('CMV real %', cmvPct !== null ? pct(r.real, r.fat) : nd, `meta ${meta}% · teórico ${teoPct !== null ? pct(r.teorico, r.fat) : '—'}${r.outra?.real != null ? ` · ${_cmvBase === 'geral' ? 'Compras' : 'Geral'}: ${pct(r.outra.real, r.fat)}` : ''}`, cmvPct === null ? 'var(--text)' : cmvPct > meta ? 'var(--danger-fg)' : 'var(--success-fg)', true, notaProj)}
      ${card('Faturamento do ciclo', _estR(r.fat), `cw_pedidos · ${periodo}`)}
      ${card('CMV real', r.real !== null ? _estR(r.real) : nd, 'estoque inicial + compras − estoque final')}
      ${card('CMV projetado', r.proj !== null ? _estR(r.proj) : nd, 'vendas × fichas técnicas (mesmo da aba CMV projetado)')}
    </div>
    <div class="ds-stats" style="margin-bottom:12px">
      ${card('Estoque inicial', r.temIni ? _estR(r.ei) : nd, r.temIni ? `${r.aberturaCount} local(is) contado(s) · ${_cmvBase === 'geral' ? 'com processados' : 'só insumos comprados'}` : 'contagem de abertura pendente')}
      ${card('Compras', _estR(r.compras), 'recebimentos no ciclo')}
      ${card('Estoque final', r.temFim ? _estR(r.ef) : nd, r.temFim ? `contagem de fechamento · ${_cmvBase === 'geral' ? 'com processados' : 'só insumos comprados'}` : 'aguardando fechamento')}
      ${card('Perdas registradas', _estR(pDesp + pCons), '', 'var(--danger-fg)', false,
        `<span class="cmv-perda"><span>Desperdício <small>${pct(pDesp, r.fat)}</small></span><b style="color:var(--danger-fg)">${_estR(pDesp)}</b></span>
         <span class="cmv-perda"><span>Consumo interno <small>${pct(pCons, r.fat)}</small></span><b>${_estR(pCons)}</b></span>`)}
    </div>
    <div class="ds-stats" style="margin-bottom:18px">
      ${card('GAP não explicado', r.gapProj !== null ? _estR(r.gapProj) : nd, 'CMV real − projetado − perdas', r.gapProj === null ? 'var(--text)' : Math.abs(r.gapProj) > 0.005 ? 'var(--danger-fg)' : 'var(--success-fg)', true,
        Math.abs(pAjuste) > 0.005 ? `já descontados ${_estR(pAjuste)} de ajustes manuais do Estoque` : '')}
      ${card('GAP %', r.gapProj !== null ? pct(r.gapProj, r.fat) : nd, 'do faturamento — ficha errada, porcionamento ou perda não registrada')}
    </div>

    ${r.divergencias.length ? (() => {
      const lista = _cmvTabTodos ? r.divergencias : r.divergencias.slice(0, CMV_TAB_LINHAS);
      const q = (v, u) => `${_estQ(v)} <span style="color:var(--muted);font-size:var(--text-xs)">${_estEsc(u)}</span>`;
      const td = (v, extra = '') => `<td style="padding:9px 12px;text-align:right;white-space:nowrap${extra}">${v}</td>`;
      return `<div class="card d-card ds-card" style="margin-bottom:16px">
      <div style="padding:14px 16px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:center;gap:10px">
        <div style="font-size:var(--text-lg);font-weight:800">Itens do ciclo</div>
        <span style="font-size:var(--text-sm);color:var(--muted);display:flex;gap:12px;flex-wrap:wrap;align-items:center">
          <span><b style="color:var(--success-fg)">+ sobra</b> · <b style="color:var(--danger-fg)">− falta</b></span>
          <span>${lc('git-branch', 12, 'var(--purple)')} teórico estimado pela produção do processado</span>
          <span>${r.divergencias.length} itens</span></span>
      </div>
      <div style="overflow-x:auto"><table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-md)">
        <thead style="background:var(--surface2)"><tr>${th('Item', 'left')}${th('Estoque inicial')}${th('Compras')}${th('Estoque final')}${th('Consumo real')}${th('Teórico')}${th('Diferença')}${th('Diferença %')}${th('Valor diferença')}</tr></thead>
        <tbody>${lista.map(x => `<tr style="border-top:1px solid var(--border)">
          <td style="padding:9px 12px;min-width:220px">${_estEsc(x.nome)}<div style="font-size:var(--text-xs);color:var(--muted)">${_estEsc(x.cat || '')}</div></td>
          ${td(q(x.ei, x.unid))}${td(q(x.compras, x.unid))}${td(q(x.ef, x.unid))}
          ${td(q(x.consumo, x.unid), ';font-weight:700')}${td(_cmvTeoricoHtml(x, q))}
          ${(() => { const cor = Math.abs(x.dif) <= 0.0005 ? 'var(--muted)' : x.dif > 0 ? 'var(--success-fg)' : 'var(--danger-fg)';
            return td(Math.abs(x.dif) <= 0.0005 ? '0' : `${x.dif > 0 ? '+' : '−'}${_estQ(Math.abs(x.dif))} ${_estEsc(x.unid)}`, `;font-weight:700;color:${cor}`)
              + td(x.difPct === null ? '—' : `${x.difPct > 0 ? '+' : x.difPct < 0 ? '−' : ''}${Math.abs(x.difPct).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`, `;font-weight:700;color:${x.difPct === null ? 'var(--muted)' : cor}`)
              + td(`${x.difV > 0.005 ? '+' : x.difV < -0.005 ? '−' : ''}${_estR(Math.abs(x.difV))}`, `;font-weight:700;color:${cor}`); })()}</tr>`).join('')}</tbody>
      </table></div>
      ${r.divergencias.length > CMV_TAB_LINHAS ? `<button class="btn d-btn btn-ghost d-btn-ghost btn-sm d-btn-sm" style="width:100%;border-radius:0;border-top:1px solid var(--border);color:var(--purple)" onclick="_cmvTabTodos=!_cmvTabTodos;_cmvRender(_cmvCache[_cmvCicloId])">${_cmvTabTodos ? 'Mostrar menos' : `Mostrar todos (${r.divergencias.length})`}</button>` : ''}
    </div>`; })() : ''}

    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px;margin-bottom:14px">
      <div class="card d-card ds-card" style="margin:0;padding:16px 18px">
        <div style="font-size:var(--text-lg);font-weight:800">Top 5 itens consumidos</div>
        <div style="font-size:var(--text-xs);color:var(--muted);margin:2px 0 10px">${r.temFim ? 'Consumo real do ciclo (contagem), em R$' : 'Consumo digital até agora (vendas + saídas), em R$'}</div>
        <div style="height:220px"><canvas id="cmvTopChart"></canvas></div>
      </div>
      <div class="card d-card ds-card" style="margin:0;padding:16px 18px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px">
          <div><div style="font-size:var(--text-lg);font-weight:800">Linha do tempo do CMV</div>
            <div style="font-size:var(--text-xs);color:var(--muted);margin-top:2px">Real × projetado de cada ciclo fechado, marcado na data de conclusão</div></div>
          <select class="inp d-select" style="width:auto;font-size:var(--text-sm)" onchange="_cmvLtMeses=+this.value;_cmvDesenharLinhaTempo()">
            ${[1, 3, 6, 12].map(m => `<option value="${m}"${m === _cmvLtMeses ? ' selected' : ''}>Últimos ${m} ${m === 1 ? 'mês' : 'meses'}</option>`).join('')}
          </select>
        </div>
        <div style="height:220px;margin-top:10px"><canvas id="cmvLinhaChart"></canvas></div>
      </div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(420px,1fr));gap:14px">
      ${_cmvTabelaCustos('Maiores aumentos de custo no ciclo', r.custos.aumentos, 'var(--danger-fg)')}
      ${_cmvTabelaCustos('Maiores reduções de custo no ciclo', r.custos.reducoes, 'var(--success-fg)')}
    </div>`;
  _cmvDesenharTop(r);
  _cmvDesenharLinhaTempo();
}

// ── Painéis do ciclo ──────────────────────────────────────────

let _cmvLtMeses = 3;
let _cmvCharts = {};

// Custo de cada item no início do ciclo × no fim (ou agora), pelas compras
// registradas (histórico de preços). Só itens que entram no CMV.
function _cmvVariacaoCustos(inicioISO, fimISO) {
  const fora = estCatsForaCMV();
  const ph = typeof priceHistory !== 'undefined' ? priceHistory : [];
  const ini = (inicioISO || '').slice(0, 10), fim = (fimISO || new Date().toISOString()).slice(0, 10);
  const porItem = {};
  for (const p of ph) { if (p.itemId != null && p.precoUnit > 0 && p.data) (porItem[p.itemId] ||= []).push(p); }
  const linhas = [];
  for (const [id, ps] of Object.entries(porItem)) {
    const it = items.find(i => i.id === Number(id));
    if (!it || !estItemNoCMV(it, fora)) continue;
    ps.sort((a, b) => String(a.data).localeCompare(String(b.data)));
    const antes = [...ps].reverse().find(p => String(p.data).slice(0, 10) < ini);
    const depois = [...ps].reverse().find(p => String(p.data).slice(0, 10) <= fim && String(p.data).slice(0, 10) >= ini);
    if (!antes || !depois) continue;
    const de = Number(antes.precoUnit), para = Number(depois.precoUnit);
    if (!(de > 0) || Math.abs(para - de) < 0.005) continue;
    linhas.push({ id: it.id, nome: it.name, de, para, pct: (para - de) / de * 100 });
  }
  return {
    aumentos: linhas.filter(x => x.pct > 0).sort((a, b) => b.pct - a.pct).slice(0, 5),
    reducoes: linhas.filter(x => x.pct < 0).sort((a, b) => a.pct - b.pct).slice(0, 5),
  };
}

function _cmvTabelaCustos(titulo, lista, cor) {
  const th = (t, a = 'right') => `<th style="padding:9px 12px;text-align:${a};font-size:var(--text-xs);font-weight:700;color:var(--muted);white-space:nowrap">${t}</th>`;
  return `<div class="card d-card ds-card" style="margin:0">
    <div style="padding:14px 16px;font-size:var(--text-lg);font-weight:800">${titulo}</div>
    <table class="d-table" style="width:100%;border-collapse:collapse;font-size:var(--text-md)">
      <thead><tr style="border-top:1px solid var(--border)">${th('Produto', 'left')}${th('Custo anterior')}${th('Custo atual')}${th('Variação')}</tr></thead>
      <tbody>${lista.length ? lista.map(x => `<tr style="border-top:1px solid var(--border);cursor:pointer" onclick="cmvDetalheInsumo(${x.id})">
        <td style="padding:10px 12px;font-weight:600">${_estEsc(x.nome)}</td>
        <td style="padding:10px 12px;text-align:right;color:var(--text2)">${_estR(x.de)}</td>
        <td style="padding:10px 12px;text-align:right">${_estR(x.para)}</td>
        <td style="padding:10px 12px;text-align:right;font-weight:700;color:${cor}">${x.pct > 0 ? '+' : ''}${x.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</td></tr>`).join('')
        : `<tr><td colspan="4" style="padding:24px;text-align:center;color:var(--muted);border-top:1px solid var(--border)">Sem compras com preço diferente no ciclo</td></tr>`}</tbody>
    </table></div>`;
}

function _cmvChart(id, cfg) {
  if (typeof Chart === 'undefined') return;
  const cv = document.getElementById(id);
  if (!cv) return;
  _cmvCharts[id]?.destroy();
  _cmvCharts[id] = new Chart(cv, cfg);
}
const _cmvCor = (v, def) => getComputedStyle(document.body).getPropertyValue(v).trim() || def;

function _cmvDesenharTop(r) {
  const val = x => r.temFim ? (x.realV || 0) : x.digitalV;
  const top = r.itens.filter(x => x.noCmv && val(x) > 0.005).sort((a, b) => val(b) - val(a)).slice(0, 5);
  if (!top.length) {
    const cv = document.getElementById('cmvTopChart');
    if (cv) cv.parentElement.innerHTML = `<div style="height:100%;display:flex;align-items:center;justify-content:center;text-align:center;color:var(--muted);font-size:var(--text-sm)">Nenhum consumo no ciclo ainda</div>`;
    return;
  }
  _cmvChart('cmvTopChart', {
    type: 'bar',
    data: { labels: top.map(x => x.nome), datasets: [{ data: top.map(x => +val(x).toFixed(2)), backgroundColor: _cmvCor('--chart-1', '#6B21D4'), borderRadius: 4 }] },
    options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => _estR(c.parsed.x) } } },
      scales: { x: { ticks: { callback: v => 'R$ ' + Number(v).toLocaleString('pt-BR') } }, y: { ticks: { autoSkip: false, font: { size: 11 } } } } },
  });
}

// Linha do tempo: CMV real (ciclos fechados) × projetado por semana
async function _cmvDesenharLinhaTempo() {
  if (!document.getElementById('cmvLinhaChart')) return;
  const ini = new Date(); ini.setMonth(ini.getMonth() - _cmvLtMeses); ini.setHours(0, 0, 0, 0);
  // Só ciclos fechados: um ponto por ciclo, marcado na data de conclusão (fim)
  const ciclos = (_ctgDados?.ciclos || []).filter(c => c.status === 'fechado' && c.fim && _estMs(c.fim) >= ini.getTime())
    .sort((a, b) => _estMs(a.fim) - _estMs(b.fim));
  const pts = [];
  for (const ci of ciclos) {
    try {
      const r = _cmvCache[ci.id] || (_cmvCache[ci.id] = await estCalcularCMV(ci, _ctgDados.contagens));
      if (!(r.fat > 0)) continue;
      pts.push({ ci, real: r.real !== null ? +(r.real / r.fat * 100).toFixed(1) : null, proj: r.projPct != null ? +r.projPct.toFixed(1) : null });
    } catch (e) { console.warn('[cmv] ciclo', ci.id, e.message); }
  }
  const dm = iso => new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
  const dmy = iso => new Date(iso).toLocaleDateString('pt-BR');
  const meta = typeof _vdMetaCMV !== 'undefined' ? _vdMetaCMV : 30;
  _cmvChart('cmvLinhaChart', {
    type: 'line',
    data: {
      labels: pts.map(p => `${dm(p.ci.inicio)} → ${dm(p.ci.fim)}`),
      datasets: [
        { label: 'CMV real', data: pts.map(p => p.real), borderColor: _cmvCor('--chart-3', '#F5A800'), backgroundColor: _cmvCor('--chart-3', '#F5A800'), spanGaps: true, pointRadius: 5, tension: .25 },
        { label: 'CMV projetado', data: pts.map(p => p.proj), borderColor: _cmvCor('--chart-1', '#6B21D4'), backgroundColor: _cmvCor('--chart-1', '#6B21D4'), spanGaps: true, pointRadius: 4, tension: .25 },
        { label: `Meta ${meta}%`, data: pts.map(() => meta), borderColor: _cmvCor('--muted', '#999'), borderDash: [5, 5], pointRadius: 0, borderWidth: 1 },
      ],
    },
    options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false },
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } },
        tooltip: { callbacks: {
          title: it => { const p = pts[it[0]?.dataIndex]; return p ? `Ciclo ${dmy(p.ci.inicio)} → ${dmy(p.ci.fim)}` : ''; },
          label: c => c.parsed.y === null ? '' : `${c.dataset.label}: ${c.parsed.y.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`,
          afterBody: it => { const p = pts[it[0]?.dataIndex]; return p && p.real !== null && p.proj !== null ? `Gap: ${(p.real - p.proj >= 0 ? '+' : '−') + Math.abs(p.real - p.proj).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} p.p.` : ''; },
        } } },
      scales: { x: { title: { display: true, text: 'ciclo (ponto no fim do ciclo)', font: { size: 10 } } }, y: { beginAtZero: true, ticks: { callback: v => v + '%' } } } },
  });
}
