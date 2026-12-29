// VTP Atendimento — enviar-template-motoboy
// Envia, pelo número oficial (Meta WABA), um template aprovado com o pin de
// localização no cabeçalho para um número que não tem conversa aberta (motoboy).
// Body: { numero, latitude, longitude, params: string[], conversa_id?, atendente_id?, nome_destino?, template_name?, template_language? }

import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin':  '*',
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const JSON_HEADERS = { ...CORS_HEADERS, 'Content-Type': 'application/json' };

interface Body {
  numero: string;
  latitude: number;
  longitude: number;
  params?: string[];
  nome_local?: string;
  endereco_local?: string;
  conversa_id?: string;
  atendente_id?: string | null;
  nome_destino?: string;
  template_name?: string;
  template_language?: string;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS_HEADERS });
  try {
    return await tratar(req);
  } catch (e) {
    return new Response(JSON.stringify({ error: 'falha interna', detalhe: String(e) }), { status: 500, headers: JSON_HEADERS });
  }
});

async function tratar(req: Request): Promise<Response> {

  const body: Body = await req.json();
  if (!body.numero || body.latitude == null || body.longitude == null) {
    return new Response(JSON.stringify({ error: 'numero, latitude e longitude são obrigatórios' }), { status: 400, headers: JSON_HEADERS });
  }

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const WA_PHONE_ID = Deno.env.get('WA_PHONE_NUMBER_ID')!;
  const WA_TOKEN    = Deno.env.get('WA_ACCESS_TOKEN')!;

  const digits = body.numero.replace(/\D/g, '');
  const to = digits.startsWith('55') ? digits : `55${digits}`;
  const templateName = body.template_name || 'endereco_motoboy';

  const components: Record<string, unknown>[] = [
    {
      type: 'header',
      parameters: [{
        type: 'location',
        location: {
          latitude: String(body.latitude),
          longitude: String(body.longitude),
          name: body.nome_local || 'Endereço da entrega',
          address: body.endereco_local || `${body.latitude}, ${body.longitude}`,
        },
      }],
    },
  ];
  if (body.params?.length) {
    components.push({ type: 'body', parameters: body.params.map((text) => ({ type: 'text', text })) });
  }

  const waRes = await fetch(`https://graph.facebook.com/v21.0/${WA_PHONE_ID}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${WA_TOKEN}` },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to,
      type: 'template',
      template: { name: templateName, language: { code: body.template_language || 'pt_BR' }, components },
    }),
  });

  if (!waRes.ok) {
    const detalhe = await waRes.text();
    return new Response(JSON.stringify({ error: `Meta WABA HTTP ${waRes.status}`, detalhe }), { status: 502, headers: JSON_HEADERS });
  }
  const waData = await waRes.json();

  if (body.conversa_id) {
    await sb.from('atd_mensagens').insert({
      conversa_id:  body.conversa_id,
      origem:       'atendente',
      atendente_id: body.atendente_id ?? null,
      visibilidade: 'interna',
      tipo:         'texto',
      conteudo:     { texto: `📍 Endereço enviado ao motoboy ${body.nome_destino || ''} (${to}) pelo número oficial` },
    });
  }

  return new Response(JSON.stringify({ ok: true, id: waData?.messages?.[0]?.id ?? null }), { headers: JSON_HEADERS });
}
