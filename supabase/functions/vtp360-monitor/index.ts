// VTP360 Monitor — Varredura de atrasos
// Disparada por pg_cron a cada 2 minutos durante a operação.
//
// Nasce em MODO TESTE: só registra em vtp360_monitor_log o que enviaria.
// Só escreve para cliente com o segredo VTP360_MONITOR_MODO=enviar na função.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { type Modo, rodarMonitor } from './monitor.ts';

const json = (corpo: unknown, status = 200) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } });

Deno.serve(async () => {
  const url = Deno.env.get('SUPABASE_URL')!;
  const chave = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
  const modo: Modo = Deno.env.get('VTP360_MONITOR_MODO') === 'enviar' ? 'enviar' : 'teste';
  const sb = createClient(url, chave);
  const { data: cfg } = await sb.from('kv_store').select('value').eq('key', 'vtp_config').maybeSingle();

  const enviar = async (conversaId: string, texto: string) => {
    const res = await fetch(`${url}/functions/v1/enviar-mensagem`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${chave}` },
      body: JSON.stringify({ conversa_id: conversaId, texto, atendente_id: null, visibilidade: 'publica' }),
    });
    if (!res.ok) throw new Error(`enviar-mensagem HTTP ${res.status}`);
  };
  try {
    return json(await rodarMonitor(sb, cfg?.value?.kds ?? {}, modo, enviar));
  } catch (e) {
    console.error('[vtp360-monitor]', e);
    return json({ error: 'falha ao verificar pedidos' }, 500);
  }
});
