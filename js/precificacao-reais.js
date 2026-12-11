// ══════════════════════════════════════════════════════════════
// PREÇO NO AR × SIMULAÇÃO (subaba Pizzas da Precificação)
//
// "No ar" no site = o cardápio publicado no Cardápio Web (Edge Function
// cw-catalogo); vale assim que o preço muda lá, sem esperar venda.
// No iFood e no 99Food = o último preço cobrado, lido dos pedidos (cw_pedidos).
// Nos dois casos: base do item "Pizza Grande/Pequena | Salgada/
// Doce" + o adicional de cada meia (option.unit_price). Pizza inteira grande =
// base + 2 × adicional da meia; pequena = base + adicional. Itens de combo e
// pizzas avulsas de vitrine ("Calabresa | Pizza Tradicional") ficam de fora.
// O preço digitado na tabela é a simulação; quando difere do que está no ar,
// a linha avisa e dá para voltar ao preço real com um clique.
// ══════════════════════════════════════════════════════════════
const PC_REAIS_KEY  = 'vtp_precificacao_reais';
const PC_REAIS_DIAS = 90;
let _pcReaisCarregando = false;
let _pcReaisAutoTentado = false;

// Preços do site, direto do cardápio. Formato igual ao dos outros canais,
// mais `itens` (avulsos, por nome).
async function _pcLerCardapioSite() {
  const { data, error } = await _cwGetSbClient().functions.invoke('cw-catalogo', { body: {} });
  if (error) throw new Error(error.message);
  if (!data?.ok) throw new Error(data?.erro || 'resposta inválida');
  const site = { itens: {} };
  let achou = 0;
  for (const it of data.itens || []) {
    const nome = _cwNorm(it.nome);
    const m = /^pizza\s+(grande|pequena)\b.*\|\s*pizza\s+(salgada|doce)/.exec(nome);
    if (!m) {
      if (it.tipo === 'regular_item' && it.preco > 0 && !it.grupos.length) site.itens[nome] = +it.preco;
      continue;
    }
    const [, tam, cat] = m;
    const t = site[tam] = site[tam] || { base: {}, adic: {} };
    t.base[cat] = +it.preco || 0;
    // só o grupo de sabores; os outros são ofertas de complemento
    for (const g of it.grupos) {
      if (!/^pizza\s+(grande|pequena)\b/.test(_cwNorm(g.nome))) continue;
      for (const o of g.opcoes) {
        const opc = vendasOpcaoDeSabor(_cwSaborKey(o.nome));
        if (opc) { t.adic[opc.id] = +o.preco || 0; achou++; }
      }
    }
  }
  if (!achou) throw new Error('não encontrei as pizzas no cardápio');
  return site;
}

function _pcReais() { return db._get(PC_REAIS_KEY, null); }

// Canal do CW correspondente a cada plataforma da config (id ou nome).
function _pcCanalDaPlat(plat) {
  const s = `${plat.id} ${plat.nome}`.toLowerCase();
  if (/ifood/.test(s)) return 'ifood';
  if (/99/.test(s)) return '99food';
  return plat.id;
}

async function pcAtualizarReais(silencioso) {
  if (_pcReaisCarregando) return;
  _pcReaisCarregando = true;
  if (!silencioso) renderVendasPrecos();
  let erroSite = null;
  try {
    const site = await _pcLerCardapioSite().catch(e => { erroSite = e.message; return null; });
    const sb = _cwGetSbClient();
    const ini = new Date(Date.now() - PC_REAIS_DIAS * 864e5).toISOString();
    const pedidos = [];
    for (let de = 0; de < 12000; de += 1000) {
      const { data, error } = await sb.from('cw_pedidos')
        .select('sales_channel, items, status, cw_created_at')
        .gte('cw_created_at', ini).order('cw_created_at', { ascending: false })
        .range(de, de + 999);
      if (error) throw new Error(error.message);
      pedidos.push(...data);
      if (data.length < 1000) break;
    }
    const canais = {};
    for (const ped of pedidos) {
      if (ped.status === 'canceled' || ped.status === 'canceling') continue;
      const canal = _cwMapCanal(ped.sales_channel);
      if (!['ifood', '99food'].includes(canal)) continue;
      for (const it of ped.items || []) {
        if (it.kind !== 'regular_item') continue;
        const nome = _cwNorm(it.name);
        const m = /^pizza\s+(grande|pequena)\b/.exec(nome);
        if (!m || /combo|\+/.test(nome)) continue;
        const tam = m[1], cat = /doce/.test(nome) ? 'doce' : 'salgada';
        const c = canais[canal] = canais[canal] || {};
        const t = c[tam] = c[tam] || { base: {}, adic: {} };
        // pedidos vêm do mais recente: o primeiro preço visto é o que está no ar
        if (t.base[cat] == null) t.base[cat] = +it.unit_price || 0;
        for (const o of it.options || []) {
          const opc = vendasOpcaoDeSabor(_cwSaborKey(o.name));
          // sabor doce dentro de pizza salgada é complemento, não metade
          if (opc && (opc.categoria === 'doce') === (cat === 'doce') && t.adic[opc.id] == null) t.adic[opc.id] = +o.unit_price || 0;
        }
      }
    }
    // Cardápio fora do ar: mantém a última leitura dele, com a data dela.
    const ant = _pcReais(), agora = new Date().toISOString();
    canais.site = site || ant?.canais?.site || {};
    db._set(PC_REAIS_KEY, { em: agora, siteEm: site ? agora : (ant?.siteEm || null), dias: PC_REAIS_DIAS, pedidos: pedidos.length, canais });
    if (!silencioso && site) toast('Preços do site lidos do cardápio; iFood e 99Food, dos pedidos', 'ok');
    if (!silencioso && !site) toast('Não deu para ler o cardápio do site: ' + erroSite, 'err');
  } catch (e) {
    if (!silencioso) toast('Não deu para ler os pedidos do Cardápio Web: ' + e.message, 'err');
  } finally {
    _pcReaisCarregando = false;
    renderVendasPrecos();
  }
}

// Busca sozinho na primeira vez da sessão se não houver leitura ou se ela
// tiver mais de 10 minutos (a API do cardápio aceita 5 consultas por minuto).
function _pcReaisAuto() {
  if (_pcReaisAutoTentado) return;
  _pcReaisAutoTentado = true;
  const r = _pcReais();
  if (!r?.siteEm || Date.now() - new Date(r.em).getTime() > 10 * 60e3) setTimeout(() => pcAtualizarReais(true), 50);
}

// Preço no ar de um produto da precificação num canal ('site', 'ifood', '99food').
// null = sem venda desse tamanho/sabor no canal dentro da janela.
function pcPrecoNoAr(p, canal) {
  const R = _pcReais();
  if (R && canal === 'site' && p.tipo === 'produto') return R.canais?.site?.itens?.[_cwNorm(_pcNomeProduto(p))] ?? null;
  if (!R || p.tipo !== 'pizza') return null;
  const t = R.canais?.[canal]?.[p.tamanho];
  if (!t) return null;
  const o1 = opcoes.find(o => o.id === p.sabor1Id);
  const base = t.base[o1?.categoria === 'doce' ? 'doce' : 'salgada'];
  const a1 = t.adic[p.sabor1Id];
  if (base == null || a1 == null) return null;
  if (p.tamanho !== 'grande') return +(base + a1).toFixed(2);
  if (!p.sabor2Id || p.sabor2Id === p.sabor1Id) return +(base + 2 * a1).toFixed(2);
  const a2 = t.adic[p.sabor2Id];
  return a2 == null ? null : +(base + a1 + a2).toFixed(2);
}

// Simulação difere do que está no ar? (só conta onde o preço no ar é conhecido)
function _pcDifereNoAr(simulado, noAr) { return noAr != null && Math.abs(simulado - noAr) >= 0.01; }

// Linha "no ar" embaixo do campo de preço
function _pcLinhaNoAr(p, canalId, canalCw, simulado, custo) {
  const noAr = pcPrecoNoAr(p, canalCw);
  if (!_pcReais()) return '';
  if (noAr == null) return `<div style="font-size:var(--text-2xs);color:var(--muted);text-align:right;margin-top:3px">${canalId === 'site' ? 'fora do cardápio do site' : `no ar: sem venda em ${PC_REAIS_DIAS} dias`}</div>`;
  const cmv = noAr > 0 && canalId === 'site' ? ` · ${fmt(custo / noAr * 100)}%` : '';
  if (!_pcDifereNoAr(simulado, noAr)) return `<div style="font-size:var(--text-2xs);color:var(--success-fg);text-align:right;margin-top:3px">igual ao que está no ar</div>`;
  const dif = simulado - noAr;
  return `<div style="font-size:var(--text-2xs);color:var(--warning-fg);text-align:right;margin-top:3px;white-space:nowrap">
    no ar R$ ${fmt(noAr)}${cmv} · simulação ${dif > 0 ? '+' : '−'}R$ ${fmt(Math.abs(dif))}
    <button type="button" class="btn d-btn btn-ghost d-btn-ghost btn-xs d-btn-xs" style="padding:0 4px;min-height:0;height:18px" onclick="_pcVoltarNoAr(${p.id},'${canalId}')" title="Voltar ao preço que está no ar">${lc('refresh-cw', 10, 'currentColor')}</button>
  </div>`;
}

function _pcVoltarNoAr(id, canalId) {
  const cfg = _pcConfig();
  const arr = _pcProdutosSalvos();
  const p = arr.find(x => x.id === id); if (!p) return;
  const plat = cfg.plataformas.find(pl => pl.id === canalId);
  const noAr = pcPrecoNoAr(p, canalId === 'site' ? 'site' : _pcCanalDaPlat(plat || { id: canalId, nome: '' }));
  if (noAr == null) return;
  p.precoManual = p.precoManual || {};
  p.precoManual[canalId] = noAr;
  _pcSalvarProdutos(arr);
  renderVendasPrecos();
}

// Quantos produtos têm algum canal simulado diferente do que está no ar.
function _pcContaSimulados(calc, cfg) {
  return calc.filter(({ p, precos }) => _pcProdutoSimulado(p, precos, cfg)).length;
}
function _pcProdutoSimulado(p, precos, cfg) {
  if (_pcDifereNoAr(precos.site.preco, pcPrecoNoAr(p, 'site'))) return true;
  return cfg.plataformas.some(pl => _pcDifereNoAr(precos[pl.id].preco, pcPrecoNoAr(p, _pcCanalDaPlat(pl))));
}

function _pcVoltarTudoNoAr() {
  const cfg = _pcConfig();
  const arr = _pcProdutosSalvos();
  let n = 0;
  for (const p of arr) {
    let mudou = false;
    const site = pcPrecoNoAr(p, 'site');
    p.precoManual = p.precoManual || {};
    if (site != null && _pcDifereNoAr(p.precoManual.site ?? 0, site)) { p.precoManual.site = site; mudou = true; }
    for (const pl of cfg.plataformas) {
      const v = pcPrecoNoAr(p, _pcCanalDaPlat(pl));
      const atual = _pcPrecos(p, cfg)[pl.id].preco;
      if (v != null && _pcDifereNoAr(atual, v)) { p.precoManual[pl.id] = v; mudou = true; }
    }
    if (mudou) n++;
  }
  if (!n) { toast('Nada a voltar: tudo igual ao que está no ar', 'info'); return; }
  if (!confirm(`Voltar ${n} produto${n === 1 ? '' : 's'} ao preço que está no ar? As simulações desses produtos serão descartadas.`)) return;
  _pcSalvarProdutos(arr);
  renderVendasPrecos();
  toast(`${n} produto${n === 1 ? '' : 's'} de volta ao preço no ar`, 'ok');
}

// Barra acima da tabela: origem dos preços no ar + ações.
function _pcBarraNoAr(nSimulados) {
  _pcReaisAuto();
  const r = _pcReais();
  const quando = r?.siteEm ? new Date(r.siteEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  const txt = _pcReaisCarregando ? 'Lendo o cardápio do site e os pedidos…'
    : r ? `<b>No ar</b> · Site: cardápio publicado${quando ? `, lido em ${quando}` : ' (ainda não lido)'} · iFood e 99Food: último preço cobrado nos pedidos (${r.dias} dias)`
    : 'Ainda não li os preços que estão no ar.';
  return `<div class="card d-card ds-card" style="padding:10px 14px;margin-bottom:12px;display:flex;align-items:center;gap:10px;flex-wrap:wrap;justify-content:space-between">
    <span style="font-size:var(--text-xs);color:var(--muted)">${txt}${r && nSimulados ? ` · <b style="color:var(--warning-fg)">${nSimulados} com simulação</b>` : ''}</span>
    <span style="display:flex;gap:6px;flex-wrap:wrap">
      ${r && nSimulados ? `<button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="_pcVoltarTudoNoAr()">Voltar tudo ao que está no ar</button>` : ''}
      <button class="btn d-btn btn-outline btn-xs d-btn-xs" onclick="pcAtualizarReais()" ${_pcReaisCarregando ? 'disabled' : ''}>${lc('refresh-cw', 12, 'currentColor')} Atualizar do Cardápio Web</button>
    </span>
  </div>`;
}
