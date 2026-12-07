// Partes comuns de auth-entrar e usuarios-admin (Supabase Auth, F1/F2).
// Plano: docs/auth-supabase-plano.md

import { createClient, SupabaseClient } from 'jsr:@supabase/supabase-js@2';

export const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Erros de regra voltam com status 200 e { ok:false, erro } — o front mostra a mensagem.
export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export function admin(): SupabaseClient {
  return createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

// Senhas padrão por perfil do login antigo (js/login.js, _defaultPass). Nunca valem como senha nova.
export const SENHA_PADRAO: Record<string, string> = {
  gerente: 'gerente123', supervisor: 'supervisor123', comprador: 'comprador123',
};
export const SENHA_PADRAO_OUTROS = '123456';
export const SENHAS_PROIBIDAS = new Set([...Object.values(SENHA_PADRAO), SENHA_PADRAO_OUTROS]);

export const MIN_SENHA = 6;

export function validarSenhaNova(senha: unknown, email?: string): string | null {
  if (typeof senha !== 'string' || senha.length < MIN_SENHA) return `A senha precisa ter pelo menos ${MIN_SENHA} caracteres.`;
  if (SENHAS_PROIBIDAS.has(senha)) return 'Essa é uma senha padrão do sistema. Escolha outra.';
  if (email && senha.toLowerCase() === email.toLowerCase()) return 'A senha não pode ser o seu e-mail.';
  return null;
}

export type VtpUser = { id: number | string; name?: string; email?: string; role?: string; active?: boolean };

export async function lerUsuarios(sb: SupabaseClient): Promise<VtpUser[]> {
  const { data, error } = await sb.from('kv_store').select('value').eq('key', 'vtp_users').maybeSingle();
  if (error) throw new Error('Falha ao ler usuários: ' + error.message);
  return Array.isArray(data?.value) ? data!.value : [];
}

export const ativo = (u?: VtpUser | null) => !!u && u.active !== false;
export const emailDe = (u: VtpUser) => String(u.email || '').trim().toLowerCase();

export async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return 'sha256:' + Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Comparação em tempo constante (não vaza, pelo tempo de resposta, quantos caracteres batem).
export function iguais(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}

// Quem chamou (JWT do usuário no header Authorization) → linha de profiles, ou null.
export async function chamador(sb: SupabaseClient, req: Request) {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data, error } = await sb.auth.getUser(token);
  if (error || !data?.user) return null;
  const { data: perfil } = await sb.from('profiles').select('*').eq('id', data.user.id).maybeSingle();
  return perfil ? { user: data.user, perfil } : null;
}

// Conta do Auth por e-mail (equipe pequena: percorre as páginas do admin).
export async function contaPorEmail(sb: SupabaseClient, email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await sb.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw new Error(error.message);
    const achou = data.users.find((u) => (u.email || '').toLowerCase() === email);
    if (achou) return achou;
    if (data.users.length < 200) return null;
  }
  return null;
}

export async function logMigracao(sb: SupabaseClient, vtp_user_id: string, evento: string, por?: string) {
  await sb.from('auth_migracao_log').insert({ vtp_user_id, evento, por: por ?? null });
}

export const BAN_PERMANENTE = '876000h';

// F8 — Edge Functions chamadas pelo app: só usuário do app logado e ativo (JWT da
// sessão no Authorization), ou a service role (chamadas internas/manuais).
// A anon key sozinha, ou a conta de dispositivo da impressão, é recusada.
// Uso, logo depois do OPTIONS:  const negado = await exigirUsuarioApp(req); if (negado) return negado;
export async function exigirUsuarioApp(req: Request): Promise<Response | null> {
  const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!token) return json({ ok: false, erro: 'Entre no app para usar esta função.' }, 401);
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (service && iguais(token, service)) return null;
  const sb = admin();
  const quem = await chamador(sb, req);
  if (!quem || quem.perfil.trocar_senha) return json({ ok: false, erro: 'Sessão expirada. Entre de novo.' }, 401);
  const usuarios = await lerUsuarios(sb);
  if (!ativo(usuarios.find((x) => String(x.id) === quem.perfil.vtp_user_id))) {
    return json({ ok: false, erro: 'Usuário inativo.' }, 403);
  }
  return null;
}
