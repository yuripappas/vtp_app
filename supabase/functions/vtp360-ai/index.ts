// VTP360 AI — Atendimento autônomo via Claude
// Chamada pelo webhook (whatsapp/instagram) quando bot_ativo = true na conversa.
// Recebe { conversa_id } e responde automaticamente ao cliente.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import Anthropic from 'npm:@anthropic-ai/sdk@0.32.1';
import { buildSystemPrompt } from '../_shared/vtp360-system-prompt.ts';
import { CW_API_BASE } from '../_shared/cw-pedido.ts';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

interface Body { conversa_id: string; }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS });

  const SUPABASE_URL  = Deno.env.get('SUPABASE_URL')!;
  const SERVICE_KEY   = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY')!;
  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const anthropic = new Anthropic({ apiKey: ANTHROPIC_KEY });

  const body: Body = await req.json();
  if (!body.conversa_id) {
    return new Response(JSON.stringify({ error: 'conversa_id obrigatório' }), { status: 400, headers: CORS_HEADERS });
  }

  // ── 1. Carrega conversa + contato ────────────────────────────────────────
  const { data: conversa, error: convErr } = await sb
    .from('atd_conversas')
    .select(`
      id, canal_tipo, status, bot_ativo, precisa_humano,
      pedido_id, pedido_data, rascunho_pedido, motivo_crise,
      atd_contatos(id, nome, telefone, instagram_id, total_pedidos, ticket_medio, ultima_compra_em)
    `)
    .eq('id', body.conversa_id)
    .single();

  if (convErr || !conversa) {
    return new Response(JSON.stringify({ error: 'conversa não encontrada' }), { status: 404, headers: CORS_HEADERS });
  }

  // Não processa se bot foi desativado ou já escalou para humano
  if (!conversa.bot_ativo || conversa.precisa_humano) {
    return new Response(JSON.stringify({ skipped: true, reason: 'bot inativo ou humano assumiu' }), { headers: CORS_HEADERS });
  }

  const contato = (conversa as any).atd_contatos;

  // ── 2. Histórico de mensagens (últimas 20 públicas) ───────────────────────
  const { data: mensagens } = await sb
    .from('atd_mensagens')
    .select('origem, tipo, conteudo, enviado_em')
    .eq('conversa_id', body.conversa_id)
    .eq('visibilidade', 'publica')
    .order('enviado_em', { ascending: true })
    .limit(20);

  if (!mensagens?.length) {
    return new Response(JSON.stringify({ skipped: true, reason: 'sem mensagens' }), { headers: CORS_HEADERS });
  }

  const ultimaMsg = [...mensagens].reverse().find(m => m.origem === 'cliente');
  if (!ultimaMsg) {
    return new Response(JSON.stringify({ skipped: true, reason: 'nenhuma msg do cliente' }), { headers: CORS_HEADERS });
  }

  // Mídia sem texto — bot não responde
  const tiposSoMidia = ['imagem', 'audio', 'video', 'sticker', 'documento', 'localizacao'];
  if (tiposSoMidia.includes(ultimaMsg.tipo)) {
    await _escalarHumano(sb, body.conversa_id, 'midia_sem_texto');
    return new Response(JSON.stringify({ escalado: true, reason: 'mídia' }), { headers: CORS_HEADERS });
  }

  // ── 3. Token CW para tools de pedido ────────────────────────────────────
  const { data: cfgRow } = await sb.from('kv_store').select('value').eq('key', 'vtp_config').single();
  const CW_TOKEN = cfgRow?.value?.codLoja as string | undefined;

  // ── 4. Monta contexto para o system prompt ───────────────────────────────
  const agora = new Date();
  const datahora = agora.toLocaleString('pt-BR', {
    timeZone: 'America/Maceio',
    weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
  const horaLocal = agora.toLocaleString('pt-BR', { timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit', hour12: false });
  const [hStr] = horaLocal.split(':');
  const hora = parseInt(hStr, 10);
  // Loja aberta: terça(2) a domingo(0) das 18h às 23h30
  const diaSemana = agora.getDay(); // 0=dom...6=sab
  const lojaAberta = diaSemana !== 1 && hora >= 18 && hora < 24; // 1=segunda fechada
  // Histórico resumido do contato
  const historicoCliente = contato?.total_pedidos
    ? `${contato.total_pedidos} pedido(s). Ticket médio: R$${contato.ticket_medio?.toFixed(2) ?? '—'}. Último pedido: ${contato.ultima_compra_em ? new Date(contato.ultima_compra_em).toLocaleDateString('pt-BR') : '—'}.`
    : null;

  // Pedido em aberto (snapshot já salvo na conversa)
  let pedidoAtualStr: string | null = null;
  if (conversa.pedido_id && conversa.pedido_data) {
    const p = conversa.pedido_data as any;
    pedidoAtualStr = `#${p.display_id} — ${p.status} — Total: R$${p.total}`;
  }

  const systemPrompt = buildSystemPrompt({
    nomeCliente: contato?.nome ?? null,
    historicoCliente,
    pedidoAtual: pedidoAtualStr,
    rascunhoPedido: conversa.rascunho_pedido ? JSON.stringify(conversa.rascunho_pedido) : null,
    cardapio: null, // será carregado via tool se necessário
    horarioAberto: lojaAberta,
    horarioFechamento: '23h30',
    datahora,
    canalTipo: conversa.canal_tipo as 'whatsapp' | 'instagram',
  });

  // ── 5. Monta histórico para o Claude ─────────────────────────────────────
  const claudeMessages: Anthropic.MessageParam[] = mensagens.map(m => ({
    role: m.origem === 'cliente' ? 'user' : 'assistant',
    content: m.tipo === 'texto' ? (m.conteudo?.texto ?? '') : `[${m.tipo}]`,
  }));

  // Garante que termina com 'user'
  if (claudeMessages[claudeMessages.length - 1]?.role !== 'user') {
    return new Response(JSON.stringify({ skipped: true, reason: 'última msg não é do cliente' }), { headers: CORS_HEADERS });
  }

  // ── 6. Definição das tools ───────────────────────────────────────────────
  const tools: Anthropic.Tool[] = [
    {
      name: 'buscar_cardapio',
      description: 'Busca o cardápio atual com categorias, itens, preços e disponibilidade. Use SEMPRE antes de falar de qualquer item ou preço.',
      input_schema: { type: 'object', properties: {}, required: [] },
    },
    {
      name: 'buscar_historico_cliente',
      description: 'Retorna os últimos pedidos do cliente para sugerir repetição.',
      input_schema: { type: 'object', properties: {}, required: [] },
    },
    {
      name: 'consultar_pedido_aberto',
      description: 'Verifica o status atual do pedido em andamento (onde está, prazo estimado, status de entrega).',
      input_schema: { type: 'object', properties: {}, required: [] },
    },
    {
      name: 'propor_pedido',
      description: 'Salva o rascunho do pedido sendo montado. Chame sempre que adicionar ou remover itens.',
      input_schema: {
        type: 'object',
        properties: {
          itens: {
            type: 'array',
            description: 'Lista de itens do pedido',
            items: {
              type: 'object',
              properties: {
                nome: { type: 'string' },
                quantidade: { type: 'number' },
                preco_unitario: { type: 'number' },
                observacao: { type: 'string' },
              },
              required: ['nome', 'quantidade', 'preco_unitario'],
            },
          },
          tipo: { type: 'string', enum: ['delivery', 'takeout'], description: 'Tipo do pedido' },
          total: { type: 'number', description: 'Valor total calculado' },
        },
        required: ['itens', 'total'],
      },
    },
    {
      name: 'criar_pedido_cw',
      description: 'Cria o pedido no CardápioWeb. APENAS após confirmação explícita do cliente e com método de pagamento definido.',
      input_schema: {
        type: 'object',
        properties: {
          tipo: { type: 'string', enum: ['delivery', 'takeout'] },
          itens: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                nome: { type: 'string' },
                quantidade: { type: 'number' },
                preco_unitario: { type: 'number' },
                observacao: { type: 'string' },
              },
              required: ['nome', 'quantidade', 'preco_unitario'],
            },
          },
          total: { type: 'number' },
          pagamento: { type: 'string', enum: ['pix', 'cartao_credito'], description: 'Método de pagamento confirmado pelo cliente' },
          endereco: {
            type: 'object',
            description: 'Obrigatório para delivery',
            properties: {
              rua: { type: 'string' },
              numero: { type: 'string' },
              bairro: { type: 'string' },
              complemento: { type: 'string' },
            },
          },
          observacao: { type: 'string' },
        },
        required: ['tipo', 'itens', 'total', 'pagamento'],
      },
    },
    {
      name: 'escalar_humano',
      description: 'Escala a conversa para atendimento humano. Use em situações de crise: cancelamento, reembolso, alergia, agressividade, motoboy sumido, ameaça jurídica/reputação.',
      input_schema: {
        type: 'object',
        properties: {
          motivo: {
            type: 'string',
            enum: [
              'cancelamento_reembolso',
              'alergia_ingrediente',
              'cliente_agressivo',
              'motoboy_sumido',
              'ameaca_juridica',
              'ameaca_reputacao',
              'qualidade_grave',
              'resolucao_falhou',
              'midia_sem_texto',
              'outro',
            ],
          },
          descricao: { type: 'string', description: 'Descrição do que aconteceu para o atendente humano' },
        },
        required: ['motivo'],
      },
    },
  ];

  // ── 7. Loop de chamada ao Claude com tool use ────────────────────────────
  let resposta: string | null = null;
  let escalou = false;
  let novoRascunho: any = conversa.rascunho_pedido;

  try {
    let currentMessages = [...claudeMessages];
    let iteracoes = 0;
    const MAX_ITER = 5; // proteção contra loop infinito

    while (iteracoes < MAX_ITER) {
      iteracoes++;

      const response = await anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 1024,
        system: systemPrompt,
        tools,
        messages: currentMessages,
      });

      // Resposta de texto — fim do loop
      if (response.stop_reason === 'end_turn') {
        const textBlock = response.content.find(b => b.type === 'text');
        resposta = (textBlock as any)?.text?.trim() ?? null;
        break;
      }

      // Tool use — executa e continua o loop
      if (response.stop_reason === 'tool_use') {
        const toolResults: Anthropic.ToolResultBlockParam[] = [];

        for (const block of response.content) {
          if (block.type !== 'tool_use') continue;
          const toolName = block.name;
          const toolInput = block.input as any;
          let resultado: string;

          if (toolName === 'buscar_cardapio') {
            resultado = await _buscarCardapio(sb, CW_TOKEN);
          } else if (toolName === 'buscar_historico_cliente') {
            resultado = await _buscarHistoricoCliente(sb, contato?.telefone, contato?.instagram_id);
          } else if (toolName === 'consultar_pedido_aberto') {
            resultado = await _consultarPedidoAberto(sb, conversa.pedido_id, CW_TOKEN);
          } else if (toolName === 'propor_pedido') {
            novoRascunho = { itens: toolInput.itens, tipo: toolInput.tipo, total: toolInput.total };
            await sb.from('atd_conversas').update({ rascunho_pedido: novoRascunho }).eq('id', body.conversa_id);
            resultado = JSON.stringify({ ok: true, rascunho: novoRascunho });
          } else if (toolName === 'criar_pedido_cw') {
            resultado = await _criarPedidoCw(sb, body.conversa_id, contato, toolInput, CW_TOKEN);
          } else if (toolName === 'escalar_humano') {
            escalou = true;
            await _escalarHumano(sb, body.conversa_id, toolInput.motivo, toolInput.descricao);
            resultado = JSON.stringify({ ok: true, escalado: true });
          } else {
            resultado = JSON.stringify({ error: 'tool desconhecida' });
          }

          toolResults.push({ type: 'tool_result', tool_use_id: block.id, content: resultado });
        }

        // Adiciona resposta do assistente + resultados das tools ao histórico
        currentMessages = [
          ...currentMessages,
          { role: 'assistant', content: response.content },
          { role: 'user', content: toolResults },
        ];
        continue;
      }

      break; // stop_reason inesperado
    }
  } catch (e) {
    console.error('[vtp360-ai] erro Claude:', e);
    return new Response(JSON.stringify({ error: 'falha ao chamar IA', detalhe: String(e) }), { status: 502, headers: CORS_HEADERS });
  }

  // Se escalou, não envia resposta da IA (humano assume)
  if (escalou) {
    return new Response(JSON.stringify({ ok: true, escalado: true }), { headers: CORS_HEADERS });
  }

  if (!resposta) {
    return new Response(JSON.stringify({ skipped: true, reason: 'sem resposta gerada' }), { headers: CORS_HEADERS });
  }

  // ── 8. Envia a mensagem via edge function enviar-mensagem ─────────────────
  const envioRes = await fetch(`${SUPABASE_URL}/functions/v1/enviar-mensagem`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${SERVICE_KEY}`,
    },
    body: JSON.stringify({
      conversa_id: body.conversa_id,
      texto: resposta,
      atendente_id: null, // null = bot
      visibilidade: 'publica',
    }),
  });

  if (!envioRes.ok) {
    const err = await envioRes.text();
    console.error('[vtp360-ai] falha ao enviar mensagem:', err);
    return new Response(JSON.stringify({ error: 'IA respondeu mas falhou ao enviar', detalhe: err }), { status: 502, headers: CORS_HEADERS });
  }

  return new Response(JSON.stringify({ ok: true, resposta }), { headers: CORS_HEADERS });
});

// ── Helpers ──────────────────────────────────────────────────────────────────

async function _buscarCardapio(sb: any, cwToken: string | undefined): Promise<string> {
  if (!cwToken) return JSON.stringify({ error: 'token CW não configurado' });
  try {
    // Busca categorias e itens ativos via API CW
    const res = await fetch(`${CW_API_BASE}/catalog`, {
      headers: { 'X-API-KEY': cwToken, 'Accept': 'application/json' },
    });
    if (!res.ok) return JSON.stringify({ error: `CW API HTTP ${res.status}` });
    const data = await res.json();
    // Resumo compacto: categoria → itens com preço
    const resumo = (data.categories || data || []).map((cat: any) => ({
      categoria: cat.name,
      ativo: cat.active !== false,
      itens: (cat.items || []).filter((i: any) => i.active !== false).map((i: any) => ({
        id: i.id,
        nome: i.name,
        descricao: i.description,
        preco: i.price,
        disponivel: i.available !== false,
      })),
    }));
    return JSON.stringify(resumo);
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
}

async function _buscarHistoricoCliente(sb: any, telefone: string | null, instagramId: string | null): Promise<string> {
  if (!telefone && !instagramId) return JSON.stringify({ pedidos: [], msg: 'sem telefone ou instagram_id' });
  try {
    // Busca pedidos do cliente via telefone normalizado
    let query = sb.from('cw_pedidos').select('id, display_id, status, total, items, cw_created_at').order('cw_created_at', { ascending: false }).limit(5);
    if (telefone) query = query.eq('customer_phone', telefone);
    const { data } = await query;
    if (!data?.length) return JSON.stringify({ pedidos: [], msg: 'nenhum pedido anterior' });
    return JSON.stringify(data.map((p: any) => ({
      id: p.display_id,
      status: p.status,
      total: p.total,
      data: new Date(p.cw_created_at).toLocaleDateString('pt-BR'),
      itens: (p.items || []).slice(0, 3).map((i: any) => i.name || i.nome).join(', '),
    })));
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
}

async function _consultarPedidoAberto(sb: any, pedidoId: string | null, cwToken: string | undefined): Promise<string> {
  if (!pedidoId) return JSON.stringify({ msg: 'nenhum pedido vinculado a esta conversa' });
  if (!cwToken) return JSON.stringify({ error: 'token CW não configurado' });
  try {
    const res = await fetch(`${CW_API_BASE}/orders/${pedidoId}`, {
      headers: { 'X-API-KEY': cwToken, 'Accept': 'application/json' },
    });
    if (!res.ok) return JSON.stringify({ error: `CW API HTTP ${res.status}` });
    const p = await res.json();
    return JSON.stringify({
      id: p.display_id,
      status: p.status,
      total: p.total,
      tipo: p.order_type,
      criado_em: p.created_at,
      entrega_estimada: p.estimated_delivery_time ?? null,
      entregador: p.driver?.name ?? null,
    });
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
}

async function _criarPedidoCw(sb: any, conversaId: string, contato: any, input: any, cwToken: string | undefined): Promise<string> {
  if (!cwToken) return JSON.stringify({ error: 'token CW não configurado' });

  // Busca métodos de pagamento da loja
  const { data: pmRow } = await sb.from('kv_store').select('value').eq('key', 'vtp_payment_methods').maybeSingle();
  const paymentMethods: Record<string, number> = pmRow?.value ?? {};
  const pmId = paymentMethods[input.pagamento];
  if (!pmId) return JSON.stringify({ error: `método de pagamento '${input.pagamento}' não configurado. Execute a sincronização de métodos de pagamento.` });

  const orderId = `vtp360-${Date.now()}`;
  const displayId = `A${Math.floor(Math.random() * 9000) + 1000}`;

  const payload: any = {
    order_id: orderId,
    display_id: displayId,
    order_type: input.tipo,
    created_at: new Date().toISOString(),
    items: input.itens.map((item: any) => ({
      name: item.nome,
      quantity: item.quantidade,
      unit_price: item.preco_unitario,
      total_price: item.quantidade * item.preco_unitario,
      observation: item.observacao ?? undefined,
    })),
    totals: {
      order_amount: input.total,
      delivery_fee: input.tipo === 'delivery' ? 0 : undefined,
    },
    payments: [{ payment_method_id: pmId, total: input.total }],
    observation: input.observacao ?? undefined,
  };

  if (input.tipo === 'delivery') {
    if (!input.endereco?.rua || !input.endereco?.bairro) {
      return JSON.stringify({ error: 'endereço incompleto para delivery' });
    }
    payload.customer = { name: contato?.nome ?? 'Cliente', phone: contato?.telefone ?? '' };
    payload.delivery_address = {
      street: input.endereco.rua,
      number: input.endereco.numero ?? 's/n',
      neighborhood: input.endereco.bairro,
      complement: input.endereco.complemento ?? undefined,
      city: 'Maceió',
      state: 'AL',
      postal_code: '57000000', // será refinado futuramente com geocoding
      coordinates: { latitude: -9.6658, longitude: -35.7350 }, // placeholder Maceió centro
    };
  }

  try {
    const res = await fetch(`${CW_API_BASE}/orders`, {
      method: 'POST',
      headers: { 'X-API-KEY': cwToken, 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const detalhe = await res.text();
      return JSON.stringify({ error: `CW API HTTP ${res.status}`, detalhe });
    }
    const criado = await res.json();

    // Vincula o pedido criado à conversa e limpa o rascunho
    await sb.from('atd_conversas').update({
      pedido_id: String(criado.id ?? criado.order_id ?? orderId),
      pedido_data: criado,
      rascunho_pedido: null,
    }).eq('id', conversaId);

    return JSON.stringify({ ok: true, display_id: displayId, pedido_id: criado.id ?? orderId });
  } catch (e) {
    return JSON.stringify({ error: String(e) });
  }
}

async function _escalarHumano(sb: any, conversaId: string, motivo: string, descricao?: string): Promise<void> {
  // Marca a conversa para humano
  await sb.from('atd_conversas').update({
    precisa_humano: true,
    bot_ativo: false,
    humano_solicitado_em: new Date().toISOString(),
    motivo_crise: descricao ? `${motivo}: ${descricao}` : motivo,
  }).eq('id', conversaId);

  // Registra nota interna visível ao time
  const notaTexto = descricao
    ? `🚨 VTP360 escalou para humano — ${motivo}: ${descricao}`
    : `🚨 VTP360 escalou para humano — ${motivo}`;

  await sb.from('atd_mensagens').insert({
    conversa_id: conversaId,
    origem: 'bot',
    visibilidade: 'interna',
    tipo: 'texto',
    conteudo: { texto: notaTexto },
  });
}
