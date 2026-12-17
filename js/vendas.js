/**
 * VTP Compras — Vai Ter Pizza!
 * vendas.js — Interpretador de pedidos do Cardápio Web (motor de Vendas)
 *
 * Lê cw_pedidos e normaliza cada pedido em LINHAS DE VENDA (o container que
 * gera receita) e seus COMPONENTES (o que debita custo):
 *
 *   linha   = { pedidoId, ts, canal, categoria, nome, qtd, receita, pizzas, bebidas }
 *   pizzas  = [{ tamanho:'grande'|'pequena', meias:{ saborKey: nº de meias } }]
 *   bebidas = [{ nome, qtd }]
 *
 * Regras (validadas nos pedidos reais — ver planejamento):
 *   • Cada pizza = um option_group_id distinto. O mesmo nome de grupo pode
 *     repetir num combo (2 grandes) — é o id que separa as pizzas.
 *   • O tamanho vem do nome do grupo ("Pizza Grande/Pequena ... | ...").
 *   • quantity da opção = nº de meias porções. Pizza inteira de 1 sabor = 2
 *     meias (mesma opção x2); meio a meio = 1 + 1.
 *   • Layout B ("Sabor | Pizza Tradicional" + opção "Pizza Grande/Pequena"):
 *     sabor no nome do item, tamanho na opção.
 *   • Bebida: grupo com "bebida", opção solta sem grupo, ou item avulso.
 *   • Receita = preço do item NO PEDIDO (varia por canal — CW/iFood/99Food).
 *     Combos têm o preço no container; pizzas internas vêm a 0.
 *
 * A associação saborKey → Opção e bebida → Produto/insumo (pra custo) usa a
 * similaridade de cadastros.js (_cwRank), reaproveitada — não duplicada.
 */

// ── Interpretação estrutural ───────────────────────────────────

// Tamanho: "grande" ou "8 fatias/pedaços" = grande (2 meias); o resto
// ("pequena", "4 fatias", "broto", sem tamanho) = pequena (1 sabor).
function _vTam(str) { return /grande|\b8\s*(fatias?|peda[cç]os?)/i.test(str || '') ? 'grande' : 'pequena'; }

// Regra da loja: NUNCA esconder uma pizza. Nome com cara de pizza (pizza,
// fatias, pedaços, broto) entra como pizza mesmo com sabor sem cadastro —
// aparece na cozinha com o nome que veio e um aviso "sem cadastro", em vez
// de virar bebida e sumir da fila.
function _vPizzaPeloNome(nome) { return /\bpizzas?\b|\bfatias?\b|\bpeda[cç]os?\b|\bbroto/i.test(nome || ''); }
function _vGrupoDeSabor(g) {
  return _vPizzaPeloNome(g) && /sabor|salgad|doce|inteira|metade|1\/2|escolh/i.test(g)
    && !/borda|adicion|extra|bebida|refri|molho|massa/i.test(g);
}

// Nº de "meias porções" que uma pizza INTEIRA de 1 sabor só vale — regra de
// negócio: grande sempre soma 2 (meio a meio 1+1, ou inteira do mesmo sabor
// 2x); pequena sempre soma 1 (nunca é dividida, é sempre 1 sabor só).
function _vUnidadesInteira(tamanho) { return tamanho === 'grande' ? 2 : 1; }

// Chave do sabor sem as palavras de tamanho; sem sabor nenhum no nome
// ("Pizza Grande") vira "sabor nao informado" — a pizza aparece mesmo assim.
// Nome legível de cada chave (com acento e maiúsculas, como veio do CW) —
// a cozinha vê "Brigadeiro Gourmet", não "brigadeiro gourmet".
const _vNomeDe = {};
function _vGuardarNome(key, nome) {
  if (!key || _vNomeDe[key]) return;
  const n = String(nome || '').replace(/^\s*1\/2\s*/i, '').split('|')[0]
    .replace(/^\s*pizza\s+(de\s+)?/i, '').replace(/\s*\(\s*\d+\s*(fatias?|peda[cç]os?)\s*\)/gi, '')
    .replace(/\s+[-–]\s*(pizza\b.*)?$/i, '').replace(/\b(grande|pequena|broto)\b/gi, '').replace(/\s+/g, ' ').trim();
  _vNomeDe[key] = n || (key === 'sabor nao informado' ? 'Sabor não informado' : key);
}
function _vChaveSabor(nome) {
  const k = _cwSaborKey(nome).replace(/\b(grande|pequena|broto|\d+\s*(fatias?|pedacos?))\b/g, ' ')
    .replace(/[()]/g, ' ').replace(/\s+[-–]\s*$/, '').replace(/\s+/g, ' ').trim();
  const key = k || 'sabor nao informado';
  _vGuardarNome(key, nome);
  return key;
}

function _vAddMeia(meias, nome, q) {
  const k = _cwSaborKey(nome);
  if (!k || /^(grande|pequena)\b/.test(k) || /pedaco/.test(k)) return;
  _vGuardarNome(k, nome);
  meias[k] = (meias[k] || 0) + (q || 1);
}

// Opção "solta" (sem option_group_name) é ambígua — combos costumam listar
// metades de pizza lado a lado com bebidas de verdade, ambas sem grupo. Só
// decide que é bebida se o nome não corresponder a nenhum sabor cadastrado.
function _vSaborCadastrado(nome) {
  if (typeof vendasOpcaoDeSabor !== 'function') return false;
  const key = _cwSaborKey(nome);
  if (!key) return false;
  return !!vendasOpcaoDeSabor(key);
}

// Interpreta 1 item de pedido → { pizzas:[...], bebidas:[...] }
function _vInterpretarItem(it) {
  const opts    = it.options || [];
  const porGrupo = {}; // option_group_id → { tamanho, meias }
  const bebidas  = [];
  const soltas   = []; // opções sem grupo que resolveram como sabor de pizza
  const inteiras = []; // pizzas inteiras próprias (ver comentário abaixo)
  const sizeOpt  = opts.find(o => _RE_SIZE_OPT.test(o.name || ''));

  for (const o of opts) {
    const g = o.option_group_name || '';
    if (_RE_SLOT.test(g)) {
      const gid = o.option_group_id ?? g;              // id separa pizzas iguais no combo
      if (!porGrupo[gid]) porGrupo[gid] = { tamanho: _vTam(g), meias: {} };
      _vAddMeia(porGrupo[gid].meias, o.name, o.quantity);
    } else if (_RE_BEBIDA.test(g)) {
      bebidas.push({ nome: o.name, qtd: o.quantity || 1 });
    } else if (_RE_SIZE_OPT.test(o.name || '')) {
      /* opção de tamanho (layout B) — tratada abaixo */
    } else if (/\|\s*pizza/i.test(o.name || '')) {
      // Tamanho vem do próprio nome da opção ("Sabor | Pizza Grande/Pequena").
      // "1/2 X | Pizza Y" é METADE de uma pizza compartilhada (agrupa pelo
      // option_group_id, como sempre) — mas sabor SEM "1/2" é uma pizza
      // INTEIRA própria. "Dia da Pizza" deixa escolher 2 pizzas inteiras na
      // mesma compra, ambas com o MESMO option_group_id — agrupar por gid
      // juntaria as duas numa só (contando 1 pizza em vez de 2).
      const tamanho  = _vTam(o.name);
      const ehMetade = /^\s*1\/2\b/.test(o.name || '');
      if (ehMetade) {
        const gid = 'opc-' + (o.option_group_id ?? o.name);
        if (!porGrupo[gid]) porGrupo[gid] = { tamanho, meias: {} };
        _vAddMeia(porGrupo[gid].meias, o.name, o.quantity);
      } else {
        // quantity aqui é nº de pizzas INTEIRAS desse sabor (ex.: "Dia da
        // Pizza" com quantity:2 = 2 pizzas grandes de Catupirella, não 1
        // pizza com o dobro de recheio) — cada unidade vira sua própria
        // pizza, senão a base (massa/caixa/embalagem) fica subcobrada.
        // Meias por unidade: 2 se grande, 1 se pequena (pequena nunca soma 2).
        const key = _cwSaborKey(o.name);
        if (key) for (let i = 0; i < (o.quantity || 1); i++) inteiras.push({ tamanho, meias: { [key]: _vUnidadesInteira(tamanho) } });
      }
    } else if (g && (_vGrupoDeSabor(g) || _vSaborCadastrado(o.name))) {
      // Grupo de sabor fora do padrão "Pizza Grande | Pizza Salgada"
      // (ex.: "Escolha o sabor da pizza doce") — cada grupo é uma pizza.
      const gid = 'g-' + (o.option_group_id ?? g);
      if (!porGrupo[gid]) porGrupo[gid] = { tamanho: _vTam(g + ' ' + (it.name || '')), meias: {} };
      _vAddMeia(porGrupo[gid].meias, o.name, o.quantity);
    } else if (!g) {
      if (_vSaborCadastrado(o.name) || _vPizzaPeloNome(o.name)) soltas.push(o);
      else bebidas.push({ nome: o.name, qtd: o.quantity || 1 });
    }
  }

  let pizzas = Object.values(porGrupo).filter(p => Object.keys(p.meias).length);
  // Grupo com só 1 sabor selecionado (não meio a meio) é pizza inteira desse
  // sabor — grande soma 2, pequena soma 1, nunca 1 fixo (só acontece quando
  // o cliente escolhe 1 sabor só numa pizza que permite meio a meio).
  for (const pz of pizzas) {
    const chaves = Object.keys(pz.meias);
    if (chaves.length === 1) pz.meias[chaves[0]] = _vUnidadesInteira(pz.tamanho);
  }
  pizzas.push(...inteiras);

  // Layout B: sabor no nome do item, tamanho na opção de tamanho. Sabor único
  // (sem "+") é pizza inteira — vale _vUnidadesInteira(tamanho), não 1 fixo;
  // meio a meio ("+") já soma certo (1+1) via _vAddMeia.
  if (!pizzas.length && sizeOpt) {
    const meias = {};
    (it.name || '').split('|')[0].split('+').forEach(p => _vAddMeia(meias, p, 1));
    const tamanho = _vTam(sizeOpt.name);
    const chaves = Object.keys(meias);
    if (chaves.length === 1) meias[chaves[0]] = _vUnidadesInteira(tamanho);
    if (chaves.length) pizzas = [{ tamanho, meias }];
  }

  // Layout C: tudo embutido no nome do item ("Sabor1 + Sabor2 | Pizza Grande").
  // Normalmente vem com options:[], mas pode trazer adicionais que não são
  // sabor (ex.: pedido 74 de 18/10 — "1/2 Frango Cremoso + 1/2 Calabresa |
  // Pizza Grande" com a opção "Coca-cola Zero 1l"). Vale sempre que nenhuma
  // opção virou pizza; as bebidas continuam contando à parte.
  if (!pizzas.length && !soltas.length) {
    const parteTam = ((it.name || '').split('|')[1] || '').trim();
    if (_RE_SIZE_OPT.test(parteTam)) {
      const meias = {};
      (it.name || '').split('|')[0].split('+').forEach(p => _vAddMeia(meias, p, 1));
      const tamanho = _vTam(parteTam);
      const chaves = Object.keys(meias);
      if (chaves.length === 1) meias[chaves[0]] = _vUnidadesInteira(tamanho);
      if (chaves.length) pizzas = [{ tamanho, meias }];
    }
  }

  // Opções soltas de combo (sem option_group_id pra parear as metades) —
  // sabor "inteiro" (sem "1/2") vira 1 pizza própria; metades: ver abaixo.
  // Tamanho: quando o nome do item menciona os dois ("02 Pizzas Grandes +
  // 01 Pizza Doce Pequena Grátis | Combo Galera"), o padrão observado é
  // meio a meio = grande e sabor único = pequena (a pizza "grátis"/bônus
  // do combo); com um só tamanho no nome, usa esse pra tudo.
  if (soltas.length) {
    const nomeItem   = it.name || '';
    const temAmbos   = /grande/i.test(nomeItem) && /pequena/i.test(nomeItem);
    const tamMetade  = temAmbos ? 'grande' : _vTam(nomeItem);
    const tamInteira = temAmbos ? 'pequena' : _vTam(nomeItem);

    // Metades soltas (combo do iFood/99 vem sem option_group_id, então o CW
    // não diz qual meia vai com qual). Regra da loja, igual à comanda do CW:
    // "2 1/2 Calabresa" = 1 pizza INTEIRA de Calabresa (as 2 metades são do
    // mesmo sabor). Cada par vira uma inteira; a meia que sobra (quantity
    // ímpar) casa com a próxima meia que sobrar, na ordem em que o pedido
    // lista. Ex.: 2× Calabresa, 1× Lombinho, 1× Frango → Calabresa inteira +
    // Lombinho/Frango. O total de meias por sabor (CMV) não muda.
    const metades   = soltas.filter(o => /^\s*1\/2\b/.test(o.name || ''));
    const inteiras2 = soltas.filter(o => !/^\s*1\/2\b/.test(o.name || ''));

    for (const o of inteiras2) {
      // a própria opção pode dizer o tamanho ("Pizza De Banana Nevada - (4 Fatias)")
      const tam = /grande|pequena|fatia|peda[cç]o|broto/i.test(o.name || '') ? _vTam(o.name) : tamInteira;
      const key = _vChaveSabor(o.name);
      for (let i = 0; i < (o.quantity || 1); i++) {
        pizzas.push({ tamanho: tam, meias: { [key]: _vUnidadesInteira(tam) } });
      }
    }

    let pendente = null; // pizza com só 1 metade, aguardando a 2ª
    for (const o of metades) {
      const q = o.quantity || 1;
      for (let i = 0; i < Math.floor(q / 2); i++) {
        const p = { tamanho: tamMetade, meias: {} };
        _vAddMeia(p.meias, o.name, _vUnidadesInteira(tamMetade));
        if (Object.keys(p.meias).length) pizzas.push(p);
      }
      if (q % 2) {
        if (pendente) { _vAddMeia(pendente.meias, o.name, 1); pendente = null; }
        else {
          const p = { tamanho: tamMetade, meias: {} };
          _vAddMeia(p.meias, o.name, 1);
          if (Object.keys(p.meias).length) { pizzas.push(p); pendente = p; }
        }
      }
    }
  }

  // Item avulso — sem opções e sem marcação estrutural de pizza/combo no
  // nome. Raro, mas existe pizza de sabor único sem "|" nem opção nenhuma
  // (ex.: "Pizza Nutella", preço 0, aninhada em outro item) — antes de
  // assumir bebida de revenda, tenta casar o nome com um sabor cadastrado.
  if (!pizzas.length && !soltas.length && !sizeOpt && !/combo|promo/i.test(it.name || '')
      && (!opts.length || _vPizzaPeloNome(it.name))) {
    if (_vSaborCadastrado(it.name) || _vPizzaPeloNome(it.name)) {
      const tamanho = _vTam(it.name || '');
      pizzas = [{ tamanho, meias: { [_vChaveSabor(it.name)]: _vUnidadesInteira(tamanho) } }];
      bebidas.length = 0; // opções desse item (se houver) não eram bebidas: eram ele mesmo
    } else {
      bebidas.push({ nome: it.name, qtd: it.quantity || 1 });
    }
  }

  return { pizzas, bebidas };
}

// Categoria (espelha o catálogo do CW, derivada da estrutura do item)
function _vCategoria(it) {
  const n = _cwNorm(it.name);
  if (/combo/.test(n)) return 'Vai Ter Combo';
  // "Dia da Pizza" é um item de Promo do Dia no catálogo do CW, mas não tem
  // a palavra "promo" no nome (o pedido sincronizado não traz categoria
  // nenhuma do catálogo — só dá pra inferir pelo nome/estrutura do item).
  // Também evita cair em Pizza Doce/Salgada por engano: esse item deixa
  // escolher 1 sabor doce E 1 salgado na mesma pizza (mista), então nenhuma
  // das duas categorias representaria a venda corretamente.
  if (/promo/.test(n) || /dia da pizza/.test(n)) return 'Promo do Dia';
  const temSlot = (it.options || []).some(o => _RE_SLOT.test(o.option_group_name || ''));
  if (temSlot || _RE_SLOT.test(it.name)) return 'Monte seu Sabor';
  // Pizza de sabor único pode vir com o tamanho só na opção de tamanho
  // (layout B, sizeOpt) OU com "Sabor | Pizza Tamanho" embutido na própria
  // opção (mesmo padrão que _vInterpretarItem já reconhece como sabor) —
  // sem checar a opção, esses itens caíam por padrão em "Bebidas".
  const optPizza = (it.options || []).find(o => _RE_SIZE_OPT.test(o.name || '') || /\|\s*pizza/i.test(o.name || ''));
  if (!(/\|\s*pizza/.test(n) || optPizza)) {
    // Sem nenhuma marcação estrutural (raro: item sem opções nem "|" no
    // nome) — último recurso: o próprio nome bate com um sabor cadastrado?
    if (!(it.options || []).length) {
      const opc = typeof vendasOpcaoDeSabor === 'function' ? vendasOpcaoDeSabor(_cwSaborKey(it.name)) : null;
      if (opc) return opc.categoria === 'doce' ? 'Pizza Doce' : 'Pizza Salgada';
    }
    return 'Bebidas';
  }
  // O sabor realmente escolhido (via Opção cadastrada) decide doce/salgada —
  // não o texto do grupo. Promos como "Dia da Pizza" usam um grupo único
  // "Salgada e Doce" pros dois tipos juntos, então checar "doce" no texto do
  // grupo classifica errado qualquer sabor salgado vendido por ali.
  if (optPizza) {
    const opc = typeof vendasOpcaoDeSabor === 'function' ? vendasOpcaoDeSabor(_cwSaborKey(optPizza.name)) : null;
    if (opc) return opc.categoria === 'doce' ? 'Pizza Doce' : 'Pizza Salgada';
  }
  const ehDoce = /doce/.test(n) || /doce/i.test(optPizza?.option_group_name || '') || /doce/i.test(optPizza?.name || '');
  return ehDoce ? 'Pizza Doce' : 'Pizza Salgada';
}

const VENDAS_CATEGORIAS = ['Promo do Dia', 'Vai Ter Combo', 'Monte seu Sabor', 'Pizza Salgada', 'Pizza Doce', 'Bebidas'];

// Interpreta 1 pedido → array de linhas de venda
function _vInterpretarPedido(p) {
  const linhas = [];
  const ts    = p.cw_created_at;
  const canal = typeof _cwMapCanal === 'function' ? _cwMapCanal(p.sales_channel) : p.sales_channel;

  // "Promo da Quarta - Frete Grátis - Cupom: FRETEGRATIS" é um item marcador
  // (R$0, sem opções) que acompanha a venda real no mesmo pedido — o item que
  // carrega o valor (ex.: uma pizza Monte Seu Sabor) tem sua própria estrutura
  // normal, mas a venda pertence à Promo do Dia por ter sido feita através
  // desse cupom. Confirmado com o Yuri (2026-07-20): é a única variante desse
  // marcador em todo o histórico. Redireciona a(s) linha(s) reais do pedido
  // pra "Promo do Dia" com o nome do próprio marcador como produto.
  const marcadorPromo = (p.items || []).find(it => /cupom:?\s*fretegratis/.test(_cwNorm(it.name)));

  for (const it of (p.items || [])) {
    if (it.status === 'canceled') continue;
    if (it === marcadorPromo) continue; // marcador não gera linha própria (R$0, sem ficha)

    // Alguns combos vêm com os sub-itens ANINHADOS dentro do próprio item
    // (it.items — cada um já com options completas), em vez de tudo solto em
    // it.options. Sem isso, o container ("Combo Duo") não tinha ficha pra
    // extrair e ficava sem pizza/bebida nenhuma (linha descartada por inteiro)
    // — o combo inteiro sumia do CMV. Processa cada sub-item com o motor
    // normal e junta tudo numa linha só, categorizada pelo container (que
    // carrega o nome "Combo X" e o preço total real da venda).
    let pizzas, bebidas;
    if (it.items && it.items.length) {
      pizzas = []; bebidas = [];
      for (const sub of it.items) {
        if (sub.status === 'canceled') continue;
        const r = _vInterpretarItem(sub);
        pizzas.push(...r.pizzas);
        bebidas.push(...r.bebidas);
      }
    } else {
      ({ pizzas, bebidas } = _vInterpretarItem(it));
    }

    if (!pizzas.length && !bebidas.length) continue;

    let categoria = marcadorPromo ? 'Promo do Dia' : _vCategoria(it);
    // Pizza Salgada/Doce NUNCA tem meio a meio (regra confirmada com o Yuri,
    // 2026-07-20) — mas o layout "tudo embutido no nome, sem opção nenhuma"
    // (ex.: "1/2 Frango Cremoso + 1/2 Calabresa | Pizza Grande", options:[])
    // não dá pra _vCategoria() reconhecer de antemão (não existe grupo de
    // opção pra bater o padrão de Monte Seu Sabor). Se a pizza já interpretada
    // saiu com 2 sabores diferentes numa categoria que não deveria permitir
    // isso, a origem real da venda é Monte Seu Sabor — corrige aqui.
    if ((categoria === 'Pizza Salgada' || categoria === 'Pizza Doce')
        && pizzas.some(pz => Object.keys(pz.meias).length > 1)) {
      categoria = 'Monte seu Sabor';
    }

    linhas.push({
      pedidoId:  p.id,
      ts, canal,
      categoria,
      nome:      marcadorPromo ? marcadorPromo.name : it.name,
      qtd:       it.quantity || 1,
      receita:   it.total_price ?? it.unit_price ?? 0, // preço de tabela do item (ajustado abaixo)
      pizzas, bebidas,
    });
  }

  // O preço de tabela por item não reflete desconto aplicado no fechamento
  // do pedido (cupom, "pague 1 leve 2", frete grátis promocional...) — só
  // o total do PEDIDO (p.total, o mesmo valor que bate com o Cardápio Web
  // no Dashboard → Performance) é o valor real vendido. Reaplica esse total
  // proporcionalmente entre as linhas, senão a receita do CMV fica sempre
  // maior que a venda real de verdade.
  const somaBruta = linhas.reduce((s, l) => s + l.receita, 0);
  if (somaBruta > 0 && typeof p.total === 'number') {
    const fator = p.total / somaBruta;
    for (const l of linhas) l.receita *= fator;
  }

  return linhas;
}

// Nº de pizzas INTEIRAS (grande/pequena) de 1 pedido — motor único usado
// tanto pelo CMV (vendasProdutosPorCategoria, agregando várias linhas) quanto
// pelo Dashboard (cw-api.js, por pedido). Antes o Dashboard lia uma contagem
// pré-calculada e desatualizada (cw_pedidos.pizzas_grande/pequena, gravada
// por uma regex simplificada na Edge Function cw-sync) que não reconhecia
// todos os formatos de pedido do CW — chegou a subcontar 30 pedidos entregues
// como só 23 pizzas, quando o CMV (este motor) contava 40. Reutilizar
// _vInterpretarPedido aqui garante que as duas telas nunca mais divirjam.
function contarPizzasPedido(p) {
  let grande = 0, pequena = 0;
  for (const l of _vInterpretarPedido(p)) {
    for (const pz of l.pizzas) {
      if (pz.tamanho === 'grande') grande++; else pequena++;
    }
  }
  return { grande, pequena };
}

// ── Carga + cache ──────────────────────────────────────────────

let _vLinhas = null;   // cache do CMV (janela por dias)
let _vPeriodoDias = 90;
const _vCache = {};    // cache por chave de período (Insumos usa range custom)

// Busca + interpreta pedidos entre [inicioISO, fimISO]. Pagina (PostgREST
// corta em 1000/request). Não cacheia — quem cacheia é o chamador.
async function _vFetchPeriodo(inicioISO, fimISO) {
  const sb = _cwGetSbClient();
  const PAGE = 1000;
  const linhas = [];
  for (let from = 0; ; from += PAGE) {
    let q = sb.from('cw_pedidos')
      .select('id, items, sales_channel, total, cw_created_at, status')
      .gte('cw_created_at', inicioISO)
      .order('cw_created_at', { ascending: false })
      .range(from, from + PAGE - 1);
    if (fimISO) q = q.lte('cw_created_at', fimISO);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    for (const p of (data || [])) {
      if (p.status === 'canceling' || p.status === 'canceled') continue;
      for (const l of _vInterpretarPedido(p)) linhas.push(l);
    }
    if (!data || data.length < PAGE) break;
  }
  return linhas;
}

async function vendasCarregar(dias = 90, forcar = false) {
  if (_vLinhas && !forcar && dias === _vPeriodoDias) return _vLinhas;
  _vPeriodoDias = dias;
  const inicio = new Date(Date.now() - dias * 864e5).toISOString();
  _vLinhas = await _vFetchPeriodo(inicio, null);
  return _vLinhas;
}

// Carga por período explícito (usada pela aba Insumos). Cacheia por chave.
async function vendasCarregarPeriodo(inicioISO, fimISO, forcar = false) {
  const chave = inicioISO + '|' + (fimISO || '');
  if (_vCache[chave] && !forcar) return _vCache[chave];
  const linhas = await _vFetchPeriodo(inicioISO, fimISO);
  // Só cacheia período já fechado (fim há mais de 1h, margem pro cw-sync).
  // Período aberto ("Hoje") cacheado congelava o custo: com a aba aberta
  // desde ontem às 19h, o "Ontem" de hoje reaproveitava o "Hoje" parcial.
  if (fimISO && new Date(fimISO).getTime() < Date.now() - 3600e3) _vCache[chave] = linhas;
  else delete _vCache[chave];
  return linhas;
}

// ── Resolução de custo (saborKey → Opção; bebida → Produto/insumo) ──

// Devolve a Opção mais provável para um sabor. Prioridade: override manual
// (vtp_cw_mapa.sabores), senão a melhor por similaridade (_cwRank ≥ 0.6).
function vendasOpcaoDeSabor(saborKey) {
  if (typeof _cwMapa === 'object' && _cwMapa?.sabores?.[saborKey]) {
    const o = opcoes.find(x => x.id === _cwMapa.sabores[saborKey].opcaoId);
    if (o) return o;
  }
  if (typeof _cwRank !== 'function') return null;
  const c = _cwRank(saborKey, opcoes, 'nome', 1)[0];
  return c && c.s >= 0.6 ? c.x : null;
}
function vendasCustoOpcao(saborKey) {
  const opc = vendasOpcaoDeSabor(saborKey);
  return opc ? _calcCustoFicha(opc.fichaTecnica) : 0;
}
function vendasCustoBase(tamanho) {
  const base = produtosPizza.find(p => new RegExp(tamanho, 'i').test(p.nome));
  return base ? _calcCustoFicha(base.fichaTecnica) : 0;
}

// Custo total de uma linha de venda (soma das fichas dos componentes)
function vendasCustoLinha(linha) {
  let custo = 0;
  for (const pz of linha.pizzas) {
    custo += vendasCustoBase(pz.tamanho);
    for (const [k, meias] of Object.entries(pz.meias)) custo += vendasCustoOpcao(k) * meias;
  }
  for (const b of linha.bebidas) {
    if (typeof _cwPoolBebidas === 'function') {
      const c = _cwRank(b.nome, _cwPoolBebidas(), 'nome', 1)[0];
      if (c && c.s >= 0.6) {
        const alvo = c.x.tipo === 'produto'
          ? produtos.find(p => p.id === c.x.id)
          : items.find(i => i.id === c.x.id);
        const cUn = alvo?.fichaTecnica ? _calcCustoFicha(alvo.fichaTecnica) : (alvo?.cost || 0);
        custo += cUn * (b.qtd || 1);
      }
    }
  }
  return custo;
}

// ── Agregações (insumo pro módulo de Previsão/CMV) ─────────────

// Meias porções por tamanho, por opção (sabor) e por categoria.
function vendasAgregarMeias(linhas) {
  const porTamanho  = { grande: 0, pequena: 0 };
  const porOpcao    = {}; // saborKey → { grande, pequena, total }
  const porCategoria= {}; // categoria → total de meias
  for (const l of linhas) {
    for (const pz of l.pizzas) {
      for (const [k, meias] of Object.entries(pz.meias)) {
        porTamanho[pz.tamanho] += meias;
        porOpcao[k] = porOpcao[k] || { grande: 0, pequena: 0, total: 0 };
        porOpcao[k][pz.tamanho] += meias;
        porOpcao[k].total += meias;
        porCategoria[l.categoria] = (porCategoria[l.categoria] || 0) + meias;
      }
    }
  }
  return { porTamanho, porOpcao, porCategoria };
}

// Meias por dia da semana (0=Dom … 6=Sáb) — insumo pra Previsão dimensionar
// o porcionamento por dia. Também devolve nº de dias distintos observados
// por dia-da-semana, pra calcular a média por dia.
function vendasMeiasPorDiaSemana(linhas) {
  const dow = Array.from({ length: 7 }, () => ({ grande: 0, pequena: 0, total: 0, datas: new Set() }));
  for (const l of linhas) {
    const d = new Date(l.ts);
    const wd = d.getDay();
    const dia = (l.ts || '').slice(0, 10);
    for (const pz of l.pizzas) {
      const n = Object.values(pz.meias).reduce((a, b) => a + b, 0);
      dow[wd][pz.tamanho] += n;
      dow[wd].total += n;
      if (dia) dow[wd].datas.add(dia);
    }
  }
  return dow.map(x => ({ grande: x.grande, pequena: x.pequena, total: x.total, dias: x.datas.size }));
}

// ── Consumo de INSUMOS (aba Insumos) ───────────────────────────
// Expande o consumo de 1 item (insumo cru OU preparado) até chegar em
// insumo cru, cascateando pela ficha técnica de cada preparado no
// caminho — ex.: pizza usa "Mussarela Triturada" (preparado), que por sua
// vez usa "Mussarela em Barra" (insumo); o consumo final é creditado na
// Mussarela em Barra, não no preparado.
//
// Duas escalas coexistem, cada uma no seu nível (validado nos cadastros):
//   • Ficha de Produto/Opção (pizza): peso_g já está na unidade nativa do
//     item referenciado — sem conversão, só multiplica pela quantidade
//     vendida (mult).
//   • Ficha de Preparado: peso_g em GRAMAS para insumo em kg/L (ml no L)
//     e na própria unidade para os demais (un…) — ftQtdNativaPreparo; rendimento_kg diz
//     quantos kg aquela receita rende de uma vez. A fração do lote
//     consumida é qtd(kg) ÷ rendimento_kg, aplicada a cada ingrediente
//     (convertido pra unidade nativa do insumo).
//
// Preparado sem ficha técnica cadastrada não tem como cascatear — registra
// em naoRastreado pra avisar na UI, em vez de ficar silenciosamente de
// fora do cálculo.
function _vExpandeItem(itemId, qtd, tamanho, acc, naoRastreado, visitados) {
  if (!(qtd > 0)) return;
  const it = items.find(i => i.id === itemId);
  if (!it || visitados.has(it.id)) return;
  if (!it.isProd) {
    if (acc[it.id]) acc[it.id][tamanho] += qtd;
    return;
  }
  const ings = it.fichaTecnica?.ingredientes;
  if (!ings || !ings.length) {
    const r = naoRastreado[it.id] || (naoRastreado[it.id] = { nome: it.name, unidade: it.unit, qtd: 0 });
    r.qtd += qtd;
    return;
  }
  const fracaoLote = qtd / (it.fichaTecnica.rendimento_kg || 1);
  visitados.add(it.id);
  for (const sub of ings) _vExpandeItem(sub.item_id, ftQtdNativaPreparo(sub) * fracaoLote, tamanho, acc, naoRastreado, visitados);
  visitados.delete(it.id);
}

function _vExpandeFicha(ficha, mult, tamanho, acc, naoRastreado) {
  for (const ing of (ficha?.ingredientes || [])) {
    _vExpandeItem(ing.item_id, (ing.peso_g || 0) * mult, tamanho, acc, naoRastreado, new Set());
  }
}

// Resolve 1 bebida vendida ao seu Produto/Insumo cadastrado (mesma
// similaridade de vendasCustoLinha, reaproveitada) e cascateia o consumo.
// Produto sem ficha própria não tem como virar consumo de insumo — fica
// de fora (mesma limitação já aceita no cálculo de custo).
function _vExpandeBebida(nome, qtd, acc, naoRastreado) {
  if (typeof _cwPoolBebidas !== 'function' || typeof _cwRank !== 'function') return;
  const c = _cwRank(nome, _cwPoolBebidas(), 'nome', 1)[0];
  if (!c || c.s < 0.6) return;
  if (c.x.tipo === 'insumo') {
    _vExpandeItem(c.x.id, qtd, 'pequena', acc, naoRastreado, new Set());
  } else {
    const prod = produtos.find(p => p.id === c.x.id);
    if (prod?.fichaTecnica) _vExpandeFicha(prod.fichaTecnica, qtd, 'pequena', acc, naoRastreado);
  }
}

// Consumo de INSUMOS CRUS (nunca preparados — eles cascateiam pro insumo
// que consomem) nas PIZZAS e BEBIDAS vendidas, separado por tamanho
// (bebida entra toda em "pequena" — a distinção não se aplica a ela).
// Parte de TODOS os insumos cadastrados — quem não foi vendido no
// período aparece com consumo zero, pra dar visão completa do cadastro.
function vendasInsumosConsumidos(linhas) {
  const acc = {};
  for (const it of items) {
    if (it.isProd) continue;
    acc[it.id] = { id: it.id, nome: it.name, unidade: it.unit, cat: it.cat, custoUn: it.cost || 0, grande: 0, pequena: 0 };
  }
  const naoRastreado = {};
  for (const l of linhas) {
    for (const pz of l.pizzas) {
      const base = produtosPizza.find(p => new RegExp(pz.tamanho, 'i').test(p.nome));
      if (base) _vExpandeFicha(base.fichaTecnica, 1, pz.tamanho, acc, naoRastreado);
      for (const [k, meias] of Object.entries(pz.meias)) {
        const opc = vendasOpcaoDeSabor(k);
        if (opc) _vExpandeFicha(opc.fichaTecnica, meias, pz.tamanho, acc, naoRastreado);
      }
    }
    for (const b of l.bebidas) _vExpandeBebida(b.nome, b.qtd || 1, acc, naoRastreado);
  }
  const arr = Object.values(acc).map(x => {
    const total = x.grande + x.pequena;
    return { ...x, total, custo: total * x.custoUn };
  });
  const custoTotal = arr.reduce((s, x) => s + x.custo, 0);
  arr.forEach(x => x.pct = custoTotal > 0 ? x.custo / custoTotal * 100 : 0);
  arr.sort((a, b) => b.custo - a.custo);
  return { insumos: arr, custoTotal, naoRastreado: Object.values(naoRastreado) };
}

// ── Curva ABC de sabores (aba Produtos) ────────────────────────
// Calcula quantidade (meias vendidas) e receita rateada por sabor no mesmo
// passo. A receita da linha (combo/meio a meio) é distribuída entre as
// meias da linha, proporcionalmente — aproximação honesta, sinalizada na
// UI. Classe A/B/C e % são sempre baseados em QUANTIDADE (volume), padrão
// clássico de curva ABC de cozinha — não muda com a receita.
function vendasABCsabores(linhas) {
  // Agrupa pela Opção resolvida (assim "milho" e "milho verde", que a
  // similaridade manda pra mesma Opção, viram uma linha só). Sem Opção,
  // agrupa pela própria chave do sabor.
  const acc = {}; // grupo → { nome, qtd, receita, grande, pequena }
  for (const l of linhas) {
    const totMeias = l.pizzas.reduce((s, pz) => s + Object.values(pz.meias).reduce((a, b) => a + b, 0), 0);
    for (const pz of l.pizzas) {
      for (const [k, meias] of Object.entries(pz.meias)) {
        const opc = vendasOpcaoDeSabor(k);
        const g   = opc ? 'opc' + opc.id : 'k:' + k;
        if (!acc[g]) acc[g] = { nome: opc ? opc.nome : _cwTitulo(k), qtd: 0, receita: 0, grande: 0, pequena: 0 };
        acc[g].qtd += meias;
        acc[g].receita += totMeias > 0 ? l.receita * (meias / totMeias) : 0;
        acc[g][pz.tamanho] += meias;
      }
    }
  }
  const arr = Object.values(acc).sort((a, b) => b.qtd - a.qtd);
  const total = arr.reduce((s, x) => s + x.qtd, 0);
  let cum = 0;
  arr.forEach(x => {
    cum += x.qtd;
    x.pct = total > 0 ? x.qtd / total * 100 : 0;
    x.cumPct = total > 0 ? cum / total * 100 : 0;
    x.classe = x.cumPct <= 80 ? 'A' : x.cumPct <= 95 ? 'B' : 'C';
  });
  return { itens: arr, total };
}

// Receita + custo por canal (aba Canais). A comissão é aplicada na UI
// (cadastro editável), pra ver a margem líquida por canal.
function vendasPorCanal(linhas) {
  const acc = {};
  for (const l of linhas) {
    const c = l.canal || 'outro';
    if (!acc[c]) acc[c] = { canal: c, vendas: 0, receita: 0, custo: 0 };
    acc[c].vendas += l.qtd;
    acc[c].receita += l.receita;
    acc[c].custo  += vendasCustoLinha(l);
  }
  return acc;
}

// Vendas + receita por categoria (para a aba Categorias)
function vendasPorCategoria(linhas) {
  const cat = {};
  for (const c of VENDAS_CATEGORIAS) cat[c] = { vendas: 0, receita: 0, custo: 0, meiasG: 0, meiasP: 0 };
  for (const l of linhas) {
    const c = cat[l.categoria] || (cat[l.categoria] = { vendas: 0, receita: 0, custo: 0, meiasG: 0, meiasP: 0 });
    c.vendas += l.qtd;
    c.receita += l.receita;
    c.custo  += vendasCustoLinha(l);
    for (const pz of l.pizzas) {
      const n = Object.values(pz.meias).reduce((a, b) => a + b, 0);
      if (pz.tamanho === 'grande') c.meiasG += n; else c.meiasP += n;
    }
  }
  return cat;
}

// Produtos (sabores/bebidas) que aparecem em cada categoria, com nº de vendas.
// Sabor vem com a divisão por tamanho (grande/pequena) — pizza grande sempre
// leva 2 opções (meio a meio) e pizza pequena 1 opção (sabor único) — e a
// categoria soma quantas pizzas grandes/pequenas ela tem, pro custo da base
// (massa, caixa, embalagem) aparecer separado do custo do recheio.
function vendasProdutosPorCategoria(linhas) {
  const cat = {};
  const g = c => cat[c] || (cat[c] = { sabores: {}, bebidas: {}, pizzasGrande: 0, pizzasPequena: 0 });
  for (const l of linhas) {
    const c = g(l.categoria);
    for (const pz of l.pizzas) {
      if (pz.tamanho === 'grande') c.pizzasGrande++; else c.pizzasPequena++;
      for (const [k, m] of Object.entries(pz.meias)) {
        const s = c.sabores[k] || (c.sabores[k] = { grande: 0, pequena: 0, total: 0 });
        s[pz.tamanho] += m;
        s.total += m;
      }
    }
    for (const b of l.bebidas) c.bebidas[_cwNorm(b.nome)] = (c.bebidas[_cwNorm(b.nome)] || 0) + (b.qtd || 1);
  }
  return cat;
}

// ── Agregação por PRODUTO (aba "Geral" do CMV) ─────────────────
// Cada categoria define seu próprio conceito de "produto", batendo com o
// catálogo real cadastrado no Cardápio Web (confirmado com o Yuri,
// 2026-07-20):
//   • Vai Ter Combo      → nome canônico do combo (texto após o último "|").
//   • Monte seu Sabor    → tamanho×categoria (4 baldes fixos: Grande/Pequena
//     × Salgada/Doce) — NUNCA por sabor. O catálogo só tem 4 produtos aqui;
//     o(s) sabor(es) escolhido(s) (mesmo repetido 2x) não mudam o produto.
//   • Pizza Salgada/Doce → o sabor (Opção) escolhido — aqui cada sabor É um
//     produto cadastrado à parte, diferente de Monte seu Sabor.
//   • Bebidas            → a bebida vendida avulsa.
//   • Promo do Dia       → nome exato do item, mantendo variantes por dia
//     separadas (inclui o marcador "Cupom: FRETEGRATIS" já redirecionado
//     pra cá em _vInterpretarPedido).
// "Qtde vendida" é sempre unidade FÍSICA do produto (1 pizza, 1 combo, 1
// bebida) — diferente da métrica de "meias" usada no drill-down por Insumo,
// que pondera pelo tamanho pra custear a ficha corretamente.
function _vNomeCombo(nome) {
  const partes = (nome || '').split('|');
  return (partes.length > 1 ? partes[partes.length - 1] : partes[0]).trim();
}

function vendasPorProduto(linhas) {
  const cat = {};
  const g = c => cat[c] || (cat[c] = { vendas: 0, receita: 0, custo: 0, produtos: {} });
  const addProduto = (c, nome, qtd, receita, custo) => {
    const p = c.produtos[nome] || (c.produtos[nome] = { nome, qtd: 0, receita: 0, custo: 0 });
    p.qtd += qtd; p.receita += receita; p.custo += custo;
  };

  for (const l of linhas) {
    const c = g(l.categoria);
    c.vendas += l.qtd;
    c.receita += l.receita;
    const custoLinha = vendasCustoLinha(l);
    c.custo += custoLinha;

    if (l.categoria === 'Vai Ter Combo') {
      addProduto(c, _vNomeCombo(l.nome), l.qtd, l.receita, custoLinha);

    } else if (l.categoria === 'Monte seu Sabor') {
      const n = l.pizzas.length || 1;
      for (const pz of l.pizzas) {
        const chaves = Object.keys(pz.meias);
        let catSD = null;
        for (const k of chaves) { const opc = vendasOpcaoDeSabor(k); if (opc) { catSD = opc.categoria; break; } }
        const nome = `${pz.tamanho === 'grande' ? 'Grande' : 'Pequena'} ${catSD === 'doce' ? 'Doce' : 'Salgada'}`;
        const custoPz = vendasCustoBase(pz.tamanho) + chaves.reduce((s, k) => s + vendasCustoOpcao(k) * pz.meias[k], 0);
        addProduto(c, nome, 1, l.receita / n, custoPz);
      }
      if (!l.pizzas.length) addProduto(c, 'Grande Salgada', l.qtd, l.receita, custoLinha);

    } else if (l.categoria === 'Pizza Salgada' || l.categoria === 'Pizza Doce') {
      const n = l.pizzas.length || 1;
      for (const pz of l.pizzas) {
        const k = Object.keys(pz.meias)[0];
        const opc = k ? vendasOpcaoDeSabor(k) : null;
        const nome = opc ? opc.nome : (k ? _cwTitulo(k) : l.nome);
        const custoPz = vendasCustoBase(pz.tamanho) + (k ? vendasCustoOpcao(k) * pz.meias[k] : 0);
        addProduto(c, nome, 1, l.receita / n, custoPz);
      }
      if (!l.pizzas.length) addProduto(c, l.nome, l.qtd, l.receita, custoLinha);

    } else if (l.categoria === 'Bebidas') {
      const totQtd = l.bebidas.reduce((s, b) => s + (b.qtd || 1), 0) || 1;
      for (const b of l.bebidas) {
        const rk = _cwRank(b.nome, _cwPoolBebidas(), 'nome', 1)[0];
        const alvo = (rk && rk.s >= 0.6) ? rk.x : null;
        const item = alvo ? (alvo.tipo === 'produto' ? produtos.find(p => p.id === alvo.id) : items.find(i => i.id === alvo.id)) : null;
        const nome = item ? (item.name || item.nome) : _cwTitulo(b.nome);
        const custoUn = item?.fichaTecnica ? _calcCustoFicha(item.fichaTecnica) : (item?.cost || 0);
        const qtd = b.qtd || 1;
        addProduto(c, nome, qtd, l.receita * (qtd / totQtd), custoUn * qtd);
      }
      if (!l.bebidas.length) addProduto(c, l.nome, l.qtd, l.receita, custoLinha);

    } else { // Promo do Dia (e qualquer categoria nova sem regra própria)
      const n = l.pizzas.length || l.qtd || 1;
      addProduto(c, l.nome, n, l.receita, custoLinha);
    }
  }

  for (const c of Object.values(cat)) {
    c.produtos = Object.values(c.produtos).map(p => ({
      ...p,
      precoMedio: p.qtd > 0 ? p.receita / p.qtd : 0,
      custoMedio: p.qtd > 0 ? p.custo / p.qtd : 0,
      lucro: p.receita - p.custo,
    })).sort((a, b) => b.receita - a.receita);
  }
  return cat;
}

// Sabores e bebidas vendidos que NÃO resolvem numa ficha (pendências)
function vendasPendencias(linhas) {
  const sab = {}, beb = {};
  for (const l of linhas) {
    for (const pz of l.pizzas) for (const [k, m] of Object.entries(pz.meias)) sab[k] = (sab[k] || 0) + m;
    for (const b of l.bebidas) beb[_cwNorm(b.nome)] = (beb[_cwNorm(b.nome)] || 0) + (b.qtd || 1);
  }
  const sabPend = Object.entries(sab).filter(([k]) => !vendasOpcaoDeSabor(k))
    .map(([k, n]) => ({ nome: k, vendas: n })).sort((a, b) => b.vendas - a.vendas);
  const bebPend = Object.entries(beb).filter(([n]) => {
    const c = _cwRank(n, _cwPoolBebidas(), 'nome', 1)[0];
    return !(c && c.s >= 0.6);
  }).map(([n, q]) => ({ nome: n, vendas: q })).sort((a, b) => b.vendas - a.vendas);
  return { sabPend, bebPend };
}
