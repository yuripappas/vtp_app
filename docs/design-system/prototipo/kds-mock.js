/* ============================================================
   Backend simulado do KDS para o protótipo.
   O protótipo carrega os MESMOS arquivos do app real (js/kds.js,
   kds-finalizacao.js, kds-pedido.js). Este arquivo só troca o que
   eles buscam fora: Supabase (tabelas + RPCs), usuário logado,
   configuração, cadastros (sabores, insumos, fichas) e toast.
   Tudo em memória — recarregar a página volta ao estado inicial.
   ============================================================ */
(() => {
  const agora = Date.now();
  const iso = minAtras => new Date(agora - minAtras * 60e3).toISOString();
  const uid = (() => { let n = 0; return p => `${p}-${++n}`; })();

  /* Cadastros (insumos, sabores, fichas), usuário, configuração e toast:
     catalogo-mock.js. Supabase simulado: sb-mock.js. Aqui ficam só as
     tabelas e as RPCs do KDS. */
  window._vInterpretarItem = it => it.kind === 'bebida' ? { pizzas: [], bebidas: [{ nome: it.name, qtd: 1 }] } : { pizzas: [{}], bebidas: [] };

  /* ── Tabelas ── */
  const T = { cw_pedidos: [], kds_pedidos: [], kds_pizzas: [], kds_operadores: [], kds_jornadas: [], crm_clientes: [] };
  const OP = { yuri: 'op-yuri', diego: 'op-diego', rafa: 'op-rafa', ana: 'op-ana' };
  T.kds_operadores.push({ id: OP.yuri, nome: 'Yuri Pappas', usuario_id: '1' }, { id: OP.diego, nome: 'Diego Santos', usuario_id: '2' },
    { id: OP.rafa, nome: 'Rafaela Nunes', usuario_id: '3' }, { id: OP.ana, nome: 'Ana Ferreira', usuario_id: '4' });
  T.kds_jornadas.push({ operador_id: OP.diego, posto: 'pizzaiolo', inicio: iso(240), fim: null }, { operador_id: OP.rafa, posto: 'pizzaiolo', inicio: iso(230), fim: null });

  const sab = id => { const o = opcoes.find(x => x.id === id); return { opcao_id: o.id, nome: o.nome }; };
  let prio = 100;
  // pedido(cw, pizzas): cria cw_pedidos + kds_pedidos + kds_pizzas
  function pedido(c, pizzas, extra = {}) {
    const cw = { id: uid('cw'), status: 'confirmed', order_type: 'delivery', order_timing: 'immediate', sales_channel: 'site', external_display_id: null, customer_id: uid('cli'),
      observation: '', schedule: null, status_timestamps: {}, items: [{ name: 'Pizza', kind: 'pizza' }, ...(c.beb || []).map(n => ({ name: n, kind: 'bebida' }))], ...c,
      cw_created_at: iso(c.min) };
    delete cw.min; delete cw.beb;
    T.cw_pedidos.push(cw);
    T.crm_clientes.push({ id: cw.customer_id, primeiro_pedido: c.novo ? cw.cw_created_at : iso(60 * 24 * 40) });
    const ped = { id: uid('ped'), origem: 'cw', cw_pedido_id: cw.id, numero: String(cw.display_id), prioridade: prio += 10, created_at: cw.cw_created_at,
      entra_fila_em: extra.entra || cw.cw_created_at, cancelado_em: null, concluido_em: null };
    T.kds_pedidos.push(ped);
    pizzas.forEach((p, i) => T.kds_pizzas.push(pizza(ped.id, i + 1, p)));
    return ped;
  }
  function pizza(pedidoId, seq, p) {
    const meias = p.s.map(sab);
    if (p.tam === 'grande' && meias.length === 1) meias.push({ ...meias[0] });
    const cats = new Set(p.s.map(id => opcoes.find(o => o.id === id).categoria));
    return { id: uid('pz'), pedido_id: pedidoId, seq, tamanho: p.tam, meias, tipo: cats.size > 1 ? 'mista' : [...cats][0], observacao: p.obs || null,
      status: p.st || 'aguardando', iniciado_por: p.por || null, iniciado_em: p.ini != null ? iso(p.ini) : null,
      montagem_fim_em: p.mont != null ? iso(p.mont) : null, finalizado_em: p.fim != null ? iso(p.fim) : null, finalizado_por: p.finPor || null,
      destino: null, descartado_por: null, refeita_de: p.refeita ? 'pz-x' : null };
  }

  // Fila de hoje — cobre todos os estados que a cozinha encontra no turno
  pedido({ display_id: 1048, customer_name: 'Mariana Souza', min: 3, novo: true, beb: ['Coca-Cola 2L'] },
    [{ tam: 'grande', s: [5, 13], obs: 'Sem cebola na calabresa' }]);
  pedido({ display_id: 1047, customer_name: 'Carlos Lima', min: 10, sales_channel: 'ifood', external_display_id: '4821', order_type: 'takeout', beb: ['Guaraná 2L', 'Água'] },
    [{ tam: 'grande', s: [3], st: 'em_preparo', por: OP.diego, ini: 7 }, { tam: 'pequena', s: [27] }]);
  pedido({ display_id: 1046, customer_name: 'Ana Paula Reis', min: 24, sales_channel: 'food99', external_display_id: '77310' },
    [{ tam: 'grande', s: [10, 11], st: 'em_preparo', por: OP.rafa, ini: 22 }]);
  pedido({ display_id: 1045, customer_name: 'Roberto Dias', min: 16, beb: ['Coca-Cola 2L'], observation: 'Cortar em 12 pedaços' },
    [{ tam: 'grande', s: [14, 5], st: 'finalizacao', por: OP.diego, ini: 15, mont: 7 }, { tam: 'grande', s: [13], st: 'pronto', por: OP.yuri, ini: 14, mont: 8, fim: 2, finPor: OP.ana }, { tam: 'pequena', s: [29] }]);
  pedido({ display_id: 1049, customer_name: 'Beatriz Costa', min: 11, status: 'canceled' },
    [{ tam: 'grande', s: [5], st: 'finalizacao', por: OP.yuri, ini: 10, mont: 3 }, { tam: 'pequena', s: [26] }]);
  pedido({ display_id: 1050, customer_name: 'Thiago Ramos', min: 1, order_type: 'takeout', sales_channel: 'keeta', external_display_id: 'K-209' },
    [{ tam: 'grande', s: [1] }, { tam: 'grande', s: [11, 3] }]);
  pedido({ display_id: 1044, customer_name: 'Fernanda Rocha', min: 27, sales_channel: 'ifood', external_display_id: '4790', status: 'ready' },
    [{ tam: 'grande', s: [11, 14], st: 'pronto', por: OP.diego, ini: 25, mont: 17, fim: 5, finPor: OP.ana }]);
  pedido({ display_id: 1043, customer_name: 'Lucas Martins', min: 38, status: 'released', beb: ['Coca-Cola 2L'] },
    [{ tam: 'grande', s: [5, 10], st: 'pronto', por: OP.yuri, ini: 36, mont: 28, fim: 19, finPor: OP.ana }]);
  pedido({ display_id: 1042, customer_name: 'Juliana Alves', min: 33, order_type: 'takeout', status: 'waiting_to_catch' },
    [{ tam: 'pequena', s: [3], st: 'pronto', por: OP.diego, ini: 31, mont: 25, fim: 17, finPor: OP.ana }]);
  pedido({ display_id: 1041, customer_name: 'Pedro Henrique', min: 64, sales_channel: 'ifood', external_display_id: '4702', status: 'closed', status_timestamps: { closed: iso(18) } },
    [{ tam: 'grande', s: [13, 5], st: 'pronto', por: OP.yuri, ini: 62, mont: 53, fim: 44, finPor: OP.ana, refeita: true }]);
  // Agendado: entra na fila no horário − (preparo + entrega)
  const inicioAg = new Date(agora + 70 * 60e3).toISOString();
  pedido({ display_id: 1052, customer_name: 'Marcos Vinícius', min: 40, status: 'scheduled_confirmed', order_timing: 'scheduled', schedule: { scheduled_date_time_start: inicioAg } },
    [{ tam: 'grande', s: [5] }], { entra: new Date(agora + 10 * 60e3).toISOString() });
  // Pedido interno (só gestor)
  const interno = { id: uid('ped'), origem: 'interno', cw_pedido_id: null, numero: 'I-07', motivo: 'alimentacao', descricao: 'Equipe — jantar', observacao: '', criado_por: 'Yuri Pappas',
    prioridade: prio += 10, created_at: iso(4), entra_fila_em: iso(4), cancelado_em: null, concluido_em: null };
  T.kds_pedidos.push(interno);
  T.kds_pizzas.push(pizza(interno.id, 1, { tam: 'grande', s: [5, 3] }));

  // Histórico (Desempenho, capacidade e performance do pizzaiolo): 30 dias
  const turno = (() => { const d = new Date(); if (d.getHours() < 6) d.setDate(d.getDate() - 1); d.setHours(6, 0, 0, 0); return d.getTime(); })();
  const quem = [OP.diego, OP.diego, OP.yuri, OP.rafa];
  const sabs = [5, 5, 13, 3, 10, 11, 14, 1, 27, 26, 29];
  let r = 7;
  const rnd = () => (r = (r * 9301 + 49297) % 233280) / 233280;
  for (let i = 0; i < 520; i++) {
    const ini = i < 24 ? Math.max(turno, agora - (70 + i * 9) * 60e3) : agora - (1 + rnd() * 29) * 864e5 - rnd() * 4 * 3600e3;
    if (i < 24 && ini === turno && i > 0) continue;
    const mont = ini + (150 + rnd() * 180) * 1e3, fim = mont + (420 + rnd() * 360) * 1e3;
    const s1 = sabs[Math.floor(rnd() * sabs.length)], s2 = rnd() < .5 ? s1 : sabs[Math.floor(rnd() * sabs.length)];
    const dest = rnd() < .03 ? 'refeita' : rnd() < .02 ? 'desperdicio' : rnd() < .015 ? 'reaproveitada' : null;
    T.kds_pizzas.push({ id: uid('pzh'), pedido_id: 'hist', seq: 1, tamanho: rnd() < .8 ? 'grande' : 'pequena', meias: [sab(s1), sab(s2)], tipo: opcoes.find(o => o.id === s1).categoria,
      status: dest ? 'cancelada' : 'pronto', destino: dest, iniciado_por: quem[i % 4], iniciado_em: new Date(ini).toISOString(),
      montagem_fim_em: new Date(mont).toISOString(), finalizado_em: dest ? null : new Date(fim).toISOString(), finalizado_por: dest ? null : OP.ana,
      descartado_por: dest === 'desperdicio' ? OP.ana : null, refeita_de: null });
  }

  /* ── RPCs: mesmas regras do banco (migrations kds_*) ── */
  const pz = id => T.kds_pizzas.find(z => z.id === id);
  const pd = id => T.kds_pedidos.find(p => p.id === id);
  const cwDe = ped => T.cw_pedidos.find(c => c.id === ped?.cw_pedido_id);
  const opNome = id => T.kds_operadores.find(o => o.id === id)?.nome;
  const now = () => new Date().toISOString();
  function prontoDoPedido(pedId) {
    const vivas = T.kds_pizzas.filter(z => z.pedido_id === pedId && z.status !== 'cancelada');
    return vivas.length > 0 && vivas.every(z => z.status === 'pronto');
  }
  function resultadoPronto(z) {
    const ped = pd(z.pedido_id);
    return { ok: true, pedido_pronto: prontoDoPedido(ped.id), cw_pedido_id: ped.cw_pedido_id, origem: ped.origem };
  }
  const RPC = {
    kds_entrar_usuario: ({ p_usuario_id }) => ({ operador_id: T.kds_operadores.find(o => o.usuario_id === p_usuario_id)?.id || OP.yuri, jornada_id: uid('jor') }),
    kds_sair: () => true,
    kds_gerar_pizzas: () => true,
    kds_iniciar({ p_pizza, p_operador }) {
      const z = pz(p_pizza);
      if (!z || z.status !== 'aguardando') return z?.status === 'em_preparo' ? { ok: false, motivo: 'ocupada', por: opNome(z.iniciado_por) } : { ok: false, motivo: 'status' };
      if (T.kds_pizzas.some(x => x.status === 'em_preparo' && x.iniciado_por === p_operador)) return { ok: false, motivo: 'ja_montando' };
      Object.assign(z, { status: 'em_preparo', iniciado_por: p_operador, iniciado_em: now() });
      return { ok: true };
    },
    kds_finalizar_montagem({ p_pizza }) { const z = pz(p_pizza); if (!z || z.status !== 'em_preparo') return null; Object.assign(z, { status: 'finalizacao', montagem_fim_em: now() }); return true; },
    kds_devolver_fila({ p_pizza }) { const z = pz(p_pizza); if (!z) return null; Object.assign(z, { status: 'aguardando', iniciado_por: null, iniciado_em: null }); return true; },
    kds_finalizar({ p_pizza, p_operador }) {
      const z = pz(p_pizza); if (!z || z.status !== 'finalizacao') return { ok: false };
      Object.assign(z, { status: 'pronto', finalizado_em: now(), finalizado_por: p_operador });
      return resultadoPronto(z);
    },
    kds_refazer({ p_pizza }) {
      const z = pz(p_pizza); if (!z) return null;
      const nova = { ...JSON.parse(JSON.stringify(z)), id: uid('pz'), status: 'aguardando', iniciado_por: null, iniciado_em: null, montagem_fim_em: null, finalizado_em: null, finalizado_por: null, refeita_de: z.id };
      Object.assign(z, { status: 'cancelada', destino: 'refeita' });
      T.kds_pizzas.push(nova);
      const ped = pd(z.pedido_id); ped.prioridade = Math.min(...T.kds_pedidos.map(p => p.prioridade)) - 10;   // volta no início da fila
      return true;
    },
    kds_descartar({ p_pizza, p_operador }) { const z = pz(p_pizza); if (!z) return null; Object.assign(z, { status: 'cancelada', destino: 'desperdicio', descartado_por: p_operador }); return true; },
    kds_reaproveitar({ p_origem, p_destino }) {
      const o = pz(p_origem), d = pz(p_destino);
      if (!o || !d || d.status !== 'aguardando') return { ok: false, motivo: 'destino' };
      Object.assign(d, { status: o.status, iniciado_por: o.iniciado_por, iniciado_em: o.iniciado_em, montagem_fim_em: o.montagem_fim_em, finalizado_em: o.finalizado_em, finalizado_por: o.finalizado_por });
      Object.assign(o, { status: 'cancelada', destino: 'reaproveitada' });
      return resultadoPronto(d);
    },
    kds_prioridade({ p_pedido, p_prioridade }) { pd(p_pedido).prioridade = p_prioridade; return true; },
    kds_interno_concluir({ p_pedido }) { pd(p_pedido).concluido_em = now(); return true; },
    kds_interno_cancelar({ p_pedido }) {
      pd(p_pedido).cancelado_em = now();
      T.kds_pizzas.filter(z => z.pedido_id === p_pedido && z.status === 'aguardando').forEach(z => { z.status = 'cancelada'; });
      return true;
    },
    kds_pedido_interno({ p_motivo, p_descricao, p_observacao, p_criado_por, p_pizzas }) {
      const n = T.kds_pedidos.filter(p => p.origem === 'interno').length + 7;
      const ped = { id: uid('ped'), origem: 'interno', cw_pedido_id: null, numero: 'I-' + String(n).padStart(2, '0'), motivo: p_motivo, descricao: p_descricao, observacao: p_observacao,
        criado_por: p_criado_por, prioridade: Math.max(...T.kds_pedidos.map(p => p.prioridade)) + 10, created_at: now(), entra_fila_em: now(), cancelado_em: null, concluido_em: null };
      T.kds_pedidos.push(ped);
      p_pizzas.forEach(p => T.kds_pizzas.push({ id: uid('pz'), pedido_id: ped.id, seq: p.seq, tamanho: p.tamanho, meias: p.meias, tipo: p.tipo, observacao: p.observacao,
        status: 'aguardando', iniciado_por: null, iniciado_em: null, montagem_fim_em: null, finalizado_em: null, finalizado_por: null, destino: null, refeita_de: null }));
      return ped.id;
    },
  };
  Object.assign(SBMock.tabelas, T);
  Object.assign(SBMock.rpcs, RPC);
  // CW pronto / em preparo: muda o status do pedido simulado
  SBMock.funcoes['cw-status'] = body => {
    const cw = T.cw_pedidos.find(c => c.id === body.order_id);
    if (cw && body.acao === 'prepared') cw.status = 'ready';
    if (cw && body.acao === 'start_preparation') cw.status = 'confirmed';
    return { ok: true };
  };
  window.KDS_PROTO_TABELAS = T;   // inspeção no console
})();
