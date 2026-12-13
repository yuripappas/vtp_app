// VTP360 Monitor — Varredura proativa de atrasos
// Disparada por pg_cron a cada 2 minutos durante o horário de operação.
// Verifica pedidos em andamento que vão atrasar e avisa o cliente 1 minuto
// antes do prazo vencer — sem esperar ele perguntar.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { CW_API_BASE } from '../_shared/cw-pedido.ts';

Deno.serve(async (req) => {
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
  const SERVICE_KEY  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const sb = createClient(SUPABASE_URL, SERVICE_KEY);

  const { data: cfgRow } = await sb.from('kv_store').select('value').eq('key', 'vtp_config').single();
  const CW_TOKEN = cfgRow?.value?.codLoja as string | undefined;
  if (!CW_TOKEN) return new Response(JSON.stringify({ error: 'token CW não configurado' }), { status: 400 });

  // Busca conversas abertas com pedido vinculado e bot ativo (sem humano)
  const { data: conversas } = await sb
    .from('atd_conversas')
    .select('id, pedido_id, pedido_data, atd_contatos(nome)')
    .eq('status', 'aberta')
    .eq('bot_ativo', true)
    .eq('precisa_humano', false)
    .not('pedido_id', 'is', null);

  if (!conversas?.length) {
    return new Response(JSON.stringify({ verificadas: 0 }), { headers: { 'Content-Type': 'application/json' } });
  }

  let avisos = 0;
  let crises = 0;

  for (const conv of conversas) {
    try {
      // Verifica status ao vivo do pedido no CW
      const res = await fetch(`${CW_API_BASE}/orders/${conv.pedido_id}`, {
        headers: { 'X-API-KEY': CW_TOKEN, 'Accept': 'application/json' },
      });
      if (!res.ok) continue;
      const pedido = await res.json();

      // Pedidos já entregues ou cancelados — ignora
      const statusFinal = ['delivered', 'closed', 'canceled'];
      if (statusFinal.includes(pedido.status)) continue;

      const agora = Date.now();
      const prazoEstimado = pedido.estimated_delivery_time
        ? new Date(pedido.estimated_delivery_time).getTime()
        : null;

      if (!prazoEstimado) continue;

      const minutosFaltando = (prazoEstimado - agora) / 60000;
      const nomeCliente = (conv as any).atd_contatos?.nome?.split(' ')[0] ?? null;
      const saudacao = nomeCliente ? `, ${nomeCliente}` : '';

      // ── CRISE: motoboy sumido (20+ min além do prazo, ainda não entregue) ─
      const statusEmRota = ['released', 'waiting_to_catch'];
      if (statusEmRota.includes(pedido.status) && minutosFaltando < -20) {
        // Verifica se já escalou (evita escalada dupla)
        const { data: convAtual } = await sb
          .from('atd_conversas').select('precisa_humano, motivo_crise').eq('id', conv.id).single();
        if (!convAtual?.precisa_humano) {
          await sb.from('atd_conversas').update({
            precisa_humano: true,
            bot_ativo: false,
            humano_solicitado_em: new Date().toISOString(),
            motivo_crise: 'motoboy_sumido: pedido em rota há mais de 20min além do prazo',
          }).eq('id', conv.id);

          await sb.from('atd_mensagens').insert({
            conversa_id: conv.id,
            origem: 'bot',
            visibilidade: 'interna',
            tipo: 'texto',
            conteudo: { texto: `🚨 VTP360 Monitor: motoboy sumido — pedido #${pedido.display_id} em rota há ${Math.abs(Math.round(minutosFaltando))}min além do prazo estimado.` },
          });

          // Avisa o cliente
          await _enviarMensagem(SUPABASE_URL, SERVICE_KEY, conv.id,
            `Oi${saudacao}, pedimos desculpas pela espera! Estou acionando nossa equipe agora para verificar o que aconteceu com seu pedido. Um momento!`
          );
          crises++;
        }
        continue;
      }

      // ── AVISO PROATIVO: falta 1 minuto para o prazo e pedido ainda não saiu ─
      const statusPreparando = ['confirmed', 'scheduled_confirmed', 'waiting_waiter_confirmation', 'ready'];
      if (statusPreparando.includes(pedido.status) && minutosFaltando <= 1 && minutosFaltando > -5) {
        // Verifica se já enviou aviso de atraso nessa conversa (evita spam)
        const { data: jaAvisou } = await sb
          .from('atd_mensagens')
          .select('id')
          .eq('conversa_id', conv.id)
          .eq('origem', 'bot')
          .eq('visibilidade', 'publica')
          .ilike('conteudo->>texto', '%demanda maior%')
          .limit(1);

        if (jaAvisou?.length) continue; // já avisou antes

        // Novo prazo estimado: +15 a 20 minutos
        const novoPrazo = new Date(prazoEstimado + 17 * 60000);
        const novoHorario = novoPrazo.toLocaleTimeString('pt-BR', {
          timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit',
        });

        await _enviarMensagem(SUPABASE_URL, SERVICE_KEY, conv.id,
          `Oi${saudacao}, pedimos desculpas! Tivemos uma demanda maior aqui hoje. Seu pedido chega por volta de ${novoHorario}. Obrigado pela paciência!`
        );
        avisos++;
      }
    } catch (e) {
      console.error('[vtp360-monitor] erro ao verificar conversa', conv.id, e);
    }
  }

  return new Response(
    JSON.stringify({ verificadas: conversas.length, avisos, crises }),
    { headers: { 'Content-Type': 'application/json' } }
  );
});

async function _enviarMensagem(supabaseUrl: string, serviceKey: string, conversaId: string, texto: string): Promise<void> {
  try {
    await fetch(`${supabaseUrl}/functions/v1/enviar-mensagem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${serviceKey}` },
      body: JSON.stringify({ conversa_id: conversaId, texto, atendente_id: null, visibilidade: 'publica' }),
    });
  } catch (e) {
    console.error('[vtp360-monitor] falha ao enviar mensagem', e);
  }
}
