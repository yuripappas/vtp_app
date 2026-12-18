// Uma passada do monitor. O banco e o envio entram de fora para poder testar.
//
// Modo 'teste' (padrão): olha TODOS os pedidos em andamento e só grava em
// vtp360_monitor_log o que enviaria. Não escreve para cliente, não mexe na
// conversa. Modo 'enviar': só conversa aberta com o bot ativo e sem humano.

import { type Aviso, decidirAviso, type Metas, prazoMs, textoCrise, textoDemora } from './decisao.ts';

export type Modo = 'teste' | 'enviar';
type Enviar = (conversaId: string, texto: string) => Promise<void>;

const VIVOS = ['confirmed', 'scheduled_confirmed', 'waiting_waiter_confirmation', 'ready', 'released', 'waiting_to_catch'];

// deno-lint-ignore no-explicit-any
export async function rodarMonitor(sb: any, metas: Metas, modo: Modo, enviar: Enviar, agora = Date.now()) {
  const { data: pedidos, error } = await sb.from('cw_pedidos')
    .select('id,display_id,status,order_type,order_timing,sales_channel,customer_name,schedule,cw_created_at,estimated_time')
    .in('status', VIVOS)
    .gte('cw_created_at', new Date(agora - 12 * 3600e3).toISOString());
  if (error) throw error;

  const r = { modo, verificados: pedidos?.length ?? 0, avisos: 0, crises: 0 };
  for (const p of pedidos ?? []) {
    try {
      const prazo = prazoMs(p, metas);
      const faltam = (prazo - agora) / 60000;
      const acao: Aviso = decidirAviso(p, faltam);
      if (!acao) continue;

      const { data: conv } = await sb.from('atd_conversas')
        .select('id,bot_ativo,precisa_humano').eq('pedido_id', String(p.id)).eq('status', 'aberta').limit(1).maybeSingle();
      const botAtende = !!conv && conv.bot_ativo === true && conv.precisa_humano === false;
      if (modo === 'enviar' && !botAtende) continue;

      const nome = String(p.customer_name || '').trim().split(' ')[0];
      const saudacao = nome ? `, ${nome}` : '';
      const hora = new Date(prazo + 17 * 60000).toLocaleTimeString('pt-BR', { timeZone: 'America/Maceio', hour: '2-digit', minute: '2-digit' });
      const texto = acao === 'crise' ? textoCrise(saudacao) : textoDemora(p, saudacao, hora);

      // Um registro por pedido e tipo de aviso: quem já está no log não repete
      const { data: novo, error: eLog } = await sb.from('vtp360_monitor_log').upsert({
        pedido_id: p.id, display_id: p.display_id, modo, acao, order_type: p.order_type, sales_channel: p.sales_channel,
        status_pedido: p.status, prazo: new Date(prazo).toISOString(), minutos_faltando: Math.round(faltam),
        texto, tem_conversa: !!conv, bot_atende: botAtende,
      }, { onConflict: 'pedido_id,acao,modo', ignoreDuplicates: true }).select('id');
      if (eLog) throw eLog;
      if (!novo?.length) continue;
      acao === 'crise' ? r.crises++ : r.avisos++;
      if (modo !== 'enviar') continue;

      if (acao === 'crise') {
        await sb.from('atd_conversas').update({
          precisa_humano: true, bot_ativo: false, humano_solicitado_em: new Date(agora).toISOString(),
          motivo_crise: 'motoboy_sumido: pedido em rota há mais de 20min além do prazo',
        }).eq('id', conv.id);
        await sb.from('atd_mensagens').insert({
          conversa_id: conv.id, origem: 'bot', visibilidade: 'interna', tipo: 'texto',
          conteudo: { texto: `🚨 VTP360 Monitor: motoboy sumido — pedido #${p.display_id} em rota há ${Math.abs(Math.round(faltam))}min além do prazo estimado.` },
        });
      }
      await enviar(conv.id, texto);
    } catch (e) {
      console.error('[vtp360-monitor] erro no pedido', p.id, e);
    }
  }
  return r;
}
