// VTP Compras — cw-catalogo
// Lê o cardápio publicado no Cardápio Web (só leitura) para a Precificação
// mostrar o preço no ar sem esperar venda. O token fica no servidor e a API
// do CW não libera CORS. Limite da API: 5 consultas por minuto.

import { createClient } from 'jsr:@supabase/supabase-js@2';
import { CW_API_BASE } from '../_shared/cw-pedido.ts';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const json = (body: unknown) =>
  new Response(JSON.stringify(body), { headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: cfgRow } = await sb.from('kv_store').select('value').eq('key', 'vtp_config').single();
  const token = cfgRow?.value?.codLoja as string | undefined;
  if (!token) return json({ ok: false, erro: 'Token CW não configurado' });

  const res = await fetch(`${CW_API_BASE}/catalog`, { headers: { 'X-API-KEY': token, 'Accept': 'application/json' } });
  const corpo = await res.json().catch(() => null);
  if (!res.ok) return json({ ok: false, http: res.status, erro: corpo?.message || `HTTP ${res.status}` });

  // Só o que o cliente já vê no site: nome, preço e se está à venda. O resto
  // (custo, estoque) não sai daqui.
  const ativo = (x: any) => x?.status === 'ACTIVE';
  const itens = (corpo?.categories || []).filter(ativo).flatMap((c: any) =>
    (c.items || []).filter(ativo).map((i: any) => ({
      nome: i.name, preco: i.price, tipo: i.kind,
      grupos: (i.option_groups || []).filter(ativo).map((g: any) => ({
        nome: g.name,
        opcoes: (g.options || []).filter(ativo).map((o: any) => ({ nome: o.name, preco: o.price })),
      })),
    })));
  return json({ ok: true, itens });
});
