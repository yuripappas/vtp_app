/* ============================================================
   Tabelas est_* simuladas para as abas Estoque e Contagem reais
   (js/estoque-aba.js, estoque-saldo.js, estoque-contagem.js).
   Mesmo modelo do banco (migration 20261010120000):
     est_ciclos · est_contagens · est_contagem_itens · est_movimentacoes · est_log
   Os saldos são calibrados: base da última contagem + entradas − vendas
   (débito automático pelas fichas) ≈ o saldo-alvo de cada item.
   ============================================================ */
(() => {
  const T = SBMock.tabelas;
  Object.assign(SBMock.padroes, {
    est_ciclos: { status: 'aberto', fim: null },
    est_contagens: { status: 'pendente', excluido_em: null, aprovado_em: null, aprovado_por: null, iniciado_por: null },
    est_contagem_itens: { contado: null, pacotes: null, removido_em: null, esperado: null, adicionado: false },
    est_movimentacoes: { excluido_em: null, grupo_id: null, produto_nome: null, tipo_baixa: null, motivo: null, ref_tipo: null, ref_id: null },
  });
  const id = p => p + '-' + SBMock.novoId();
  const dia = (d, h = 12) => new Date(`2026-${d}T${String(h).padStart(2, '0')}:00:00-03:00`).toISOString();
  const fora = new Set(getConfig().catsForaCMV);
  const noCmv = i => !fora.has(i.cat);
  const r2 = n => Math.round(n * 1e4) / 1e4;   // 4 casas: a soma base + entradas − vendas fecha no alvo
  const estLocalSaida = i => i.localSaida || i.localEntrada;

  /* ── Ciclos: 12/10 → 19/10 → 26/10 (aberto) ── */
  const C1 = { id: id('cic'), inicio: dia('10-12'), fim: dia('10-19'), status: 'fechado', criado_por: 'Yuri Pappas' };
  const C2 = { id: id('cic'), inicio: dia('10-19'), fim: dia('10-26'), status: 'fechado', criado_por: 'Yuri Pappas' };
  const C3 = { id: id('cic'), inicio: dia('10-26'), fim: null, status: 'aberto', criado_por: 'Yuri Pappas' };
  T.est_ciclos = [C3, C2, C1];
  T.est_contagens = []; T.est_contagem_itens = []; T.est_movimentacoes = []; T.est_log = [];

  /* ── Consumo pelas vendas desde a contagem de 26/10 (mesma regra do débito automático) ── */
  const BASE = Date.parse(dia('10-26'));
  const consumo = {};
  const acum = (ficha, mult) => (ficha?.ingredientes || []).forEach(g => { consumo[g.item_id] = (consumo[g.item_id] || 0) + g.peso_g * mult; });
  for (const v of VENDAS_PROTO) {
    if (Date.parse(v.ts) <= BASE) continue;
    for (const pz of v.pizzas) {
      acum(produtosPizza.find(b => b.tamanho === pz.tamanho).fichaTecnica, 1);
      for (const [k, n] of Object.entries(pz.meias)) acum(vendasOpcaoDeSabor(k)?.fichaTecnica, n);
    }
    for (const b of v.bebidas) { const x = _cwPoolBebidas().find(y => y.nome === b.nome); if (x) consumo[x.id] = (consumo[x.id] || 0) + b.qtd; }
  }

  /* ── Rodadas de contagem ── */
  function rodada({ nome, tipo = 'cmv', data, ciclo, locais, status, categorias = null, por = 'Ana Ferreira', aprovado, valor, entradaESaida = false }) {
    const lote = id('lote');
    return locais.map(([local, st]) => {
      const c = { id: id('ctg'), tipo_id: tipo, nome, local_id: local, data_ref: data, lote, ciclo_id: ciclo?.id || null, fecha_ciclo: tipo === 'cmv',
        categorias, obs: null, status: st || status, criado_por: por, iniciado_por: st === 'pendente' ? null : por, excluido_em: null,
        aprovado_em: (st || status) === 'aplicada' ? (aprovado || data) : null, aprovado_por: (st || status) === 'aplicada' ? 'Yuri Pappas' : null, created_at: data };
      T.est_contagens.push(c);
      const escopo = tipo === 'cmv' ? noCmv : i => (categorias || []).includes(i.cat);
      // rodadas já aplicadas: só o local de saída (onde a base do saldo fica); a de hoje segue a regra da tela (entrada ou saída)
      const noLocal = i => entradaESaida ? [i.localEntrada, i.localSaida].includes(local) : estLocalSaida(i) === local;
      items.filter(i => escopo(i) && noLocal(i)).forEach((i, k) => {
        const contado = c.status === 'pendente' ? null : c.status === 'andamento' && k % 2 ? null : valor(i);
        T.est_contagem_itens.push({ id: id('cti'), contagem_id: c.id, item_id: i.id, item_nome: i.name, item_tipo: i.isProd ? 'preparado' : 'insumo',
          unidade: i.unit, categoria: i.cat, custo_unit: i.cost, contado, pacotes: null, removido_em: null,
          esperado: c.status === 'aplicada' ? contado : null, adicionado: false });
      });
      return c;
    });
  }
  const locaisCmv = [...new Set(items.filter(noCmv).map(estLocalSaida))];

  // Saldo-alvo de hoje = item.qty; base de 26/10 = alvo + parte do consumo; o resto entra por compras/produção
  const alvo = i => i.qty;
  const base26 = i => r2(alvo(i) + (consumo[i.id] || 0) * 0.35);
  rodada({ nome: 'Ciclo 19/10/2026', data: dia('10-19'), ciclo: C1, locais: locaisCmv.map(l => [l]), status: 'aplicada', valor: i => r2(base26(i) * 1.1) });
  rodada({ nome: 'Ciclo 26/10/2026', data: dia('10-26'), ciclo: C2, locais: locaisCmv.map(l => [l]), status: 'aplicada', valor: base26 });
  rodada({ nome: 'Limpeza e descartáveis', tipo: 'outras', data: dia('10-30', 15), ciclo: C3, categorias: ['HIGIENE E LIMPEZA', 'DESCARTÁVEIS'],
    locais: [['estoque_coz'], ['atendimento']], status: 'aplicada', por: 'Pedro Lima', valor: i => alvo(i) });
  // Rodada de hoje (segunda): cada local num estágio do kanban
  const hoje = new Date(); hoje.setHours(12, 0, 0, 0);
  rodada({ nome: 'Ciclo 02/11/2026', data: hoje.toISOString(), ciclo: C3, status: 'pendente', entradaESaida: true, valor: i => r2(alvo(i) * (0.92 + (i.id % 5) * 0.03)),
    locais: [['camara', 'andamento'], ['cozinha_prod', 'revisao'], ['cozinha_fin', 'aplicada'], ['estoque_coz', 'pendente'], ['freezer', 'pendente'], ['atendimento', 'pendente']] });
  // a Cozinha Finalização de hoje já foi aplicada: não pode virar base (data de hoje) sem mexer na calibração → fica como "concluida" (revisada, sem aplicar)
  T.est_contagens.filter(c => c.nome === 'Ciclo 02/11/2026' && c.local_id === 'cozinha_fin').forEach(c => { c.status = 'concluida'; c.aprovado_em = null; c.aprovado_por = null; });

  /* ── Movimentações desde 26/10 ── */
  function mov(tipo, i, qtd, { sinal, de = null, para = null, data, por = 'Yuri Pappas', motivo = null, tipo_baixa = null, ref_tipo = null, grupo = null, produto = null }) {
    T.est_movimentacoes.push({ id: id('mov'), tipo, sinal, item_id: i.id, item_nome: i.name, item_tipo: i.isProd ? 'preparado' : 'insumo', unidade: i.unit, categoria: i.cat,
      qtd: r2(qtd), local_origem: de, local_destino: para, custo_unit: i.cost, motivo, tipo_baixa, data_mov: data, criado_por: por,
      ref_tipo, ref_id: null, grupo_id: grupo, produto_nome: produto, excluido_em: null, created_at: data });
  }
  const DIAS = ['10-27', '10-29', '10-31'];
  for (const i of items.filter(noCmv)) {
    const resto = alvo(i) + (consumo[i.id] || 0) - base26(i);   // fecha exatamente no saldo-alvo
    if (resto <= 0) continue;
    const partes = i.isProd ? 3 : 2;
    for (let k = 0; k < partes; k++) {
      mov(i.isProd ? 'producao' : 'recebimento', i, resto / partes, { sinal: 1, para: estLocalSaida(i), data: dia(DIAS[k], i.isProd ? 15 : 10),
        por: i.isProd ? 'Rafaela Nunes' : 'Ana Ferreira', ref_tipo: i.isProd ? 'producao' : 'recebimento' });
    }
  }
  const it = n => items.find(i => i.name === n);
  // Manuais, para a aba ter de tudo um pouco (e itens fora da meta)
  mov('baixa', it('CEBOLA'), 0.8, { sinal: -1, de: 'cozinha_prod', data: dia('10-30', 18), por: 'Ana Ferreira', tipo_baixa: 'validade', motivo: 'Estragou na câmara' });
  mov('baixa', it('MUSSARELA TRITURADA'), 2.4, { sinal: -1, de: 'cozinha_prod', data: dia('11-01', 21), por: 'Diego Santos', tipo_baixa: 'montagem', motivo: 'KDS · refazer pedido #1041' });
  mov('recebimento', it('COCA-COLA 2L'), 12, { sinal: 1, para: 'camara', data: dia('10-30', 11), por: 'Ana Ferreira', ref_tipo: 'recebimento' });
  mov('transferencia', it('COCA-COLA 2L'), 12, { sinal: 0, de: 'camara', para: 'atendimento', data: dia('10-31', 16), por: 'Pedro Lima' });
  mov('entrada_manual', it('GOIABADA'), 1, { sinal: 1, para: 'cozinha_fin', data: dia('10-28', 17), por: 'Yuri Pappas', motivo: 'Doação do fornecedor' });
  // Bobina de impressora nunca foi contada: aparece "sem contagem" (usa o saldo antigo)
})();
