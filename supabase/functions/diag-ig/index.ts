import { createClient } from 'jsr:@supabase/supabase-js@2';
import { exigirUsuarioApp } from '../_shared/auth-comum.ts';

Deno.serve(async (req) => {
  // F8 do Supabase Auth: só usuário do app logado (docs/auth-supabase-plano.md)
  const negado = await exigirUsuarioApp(req); if (negado) return negado;
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  // Token vive em atd_tokens_oauth (renovado automaticamente por ig-token-refresh,
  // via pg_cron) — o secret INSTAGRAM_USER_ACCESS_TOKEN fica só como fallback.
  const { data: igTokenRow } = await sb.from('atd_tokens_oauth').select('access_token').eq('provider', 'instagram').maybeSingle();
  const token = igTokenRow?.access_token ?? Deno.env.get('INSTAGRAM_USER_ACCESS_TOKEN') ?? '';

  // Busca todos contatos Instagram sem stats
  const { data: contatos } = await sb.from('atd_contatos')
    .select('id,instagram_id,nome')
    .eq('canal_origem','instagram')
    .not('instagram_id','is',null)
    .is('ig_followers', null)
    .limit(50);

  const results = [];
  for (const c of contatos ?? []) {
    try {
      const r = await fetch(
        `https://graph.instagram.com/v21.0/${c.instagram_id}?fields=name,profile_pic,username,follower_count,is_verified_user&access_token=${token}`
      );
      const p = await r.json();
      if (p.follower_count != null || p.username) {
        await sb.from('atd_contatos').update({
          ...(p.name     ? { nome: p.name }               : {}),
          ...(p.profile_pic ? { avatar_url: p.profile_pic } : {}),
          ...(p.username ? { instagram_handle: p.username } : {}),
          ...(p.follower_count != null ? { ig_followers: p.follower_count } : {}),
        }).eq('id', c.id);
        results.push({ id: c.id, nome: c.nome, followers: p.follower_count, username: p.username });
      } else {
        results.push({ id: c.id, nome: c.nome, error: p.error?.message });
      }
    } catch (e) {
      results.push({ id: c.id, nome: c.nome, error: String(e) });
    }
  }

  return new Response(JSON.stringify({ total: results.length, results }, null, 2), {
    headers: { 'Content-Type': 'application/json' }
  });
});
