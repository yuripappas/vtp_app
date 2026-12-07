// VTP — auth-entrar (Supabase Auth, F1). Plano: docs/auth-supabase-plano.md, seção 1.
//
// POST { acao: 'entrar', email, senha }
//   Migração no primeiro login. O front já tentou signInWithPassword e falhou;
//   aqui a senha é conferida contra o login antigo (vtp_pass_<id> no kv_store:
//   'sha256:<hex>' ou texto puro; sem chave = senha padrão do perfil). Se bater,
//   cria a conta no Auth com a MESMA senha, a linha em profiles e apaga o hash
//   antigo. Responde { ok:true, trocar_senha } e o front faz signInWithPassword.
//   Senha padrão do perfil (ou curta/padrão guardada) → conta criada com
//   trocar_senha = true: o app só libera depois de criar uma senha própria.
//
// POST { acao: 'trocar_senha', senha }   (Authorization: Bearer <JWT do usuário>)
//   Troca a senha de quem está logado e libera o app (trocar_senha = false).
//
// Secrets: AUTH_MIGRACAO_ATE (ISO, ex. 2026-12-03T23:59:59-03:00) — depois dessa
// data a migração por senha antiga é recusada (quem não entrou pede senha ao gerente).
// verify_jwt padrão (true): o front chama com a anon key ou com o JWT da sessão.

import {
  admin, ativo, chamador, CORS, emailDe, iguais, json, lerUsuarios, logMigracao,
  MIN_SENHA, SENHA_PADRAO, SENHA_PADRAO_OUTROS, SENHAS_PROIBIDAS, sha256, validarSenhaNova,
} from '../_shared/auth-comum.ts';

const ERRO_LOGIN = 'E-mail ou senha incorretos.';
const LIMITE_EMAIL = 5;   // erros por e-mail em 15 min
const LIMITE_IP = 20;     // erros por IP em 15 min

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, erro: 'Método não permitido' }, 405);

  const body = await req.json().catch(() => ({}));
  const sb = admin();
  try {
    if (body.acao === 'entrar') return await entrar(sb, req, body);
    if (body.acao === 'trocar_senha') return await trocarSenha(sb, req, body);
    return json({ ok: false, erro: 'Ação inválida' }, 400);
  } catch (e) {
    console.error('[auth-entrar]', e);
    return json({ ok: false, erro: 'Erro no servidor. Tente de novo.' }, 500);
  }
});

async function entrar(sb: ReturnType<typeof admin>, req: Request, body: Record<string, unknown>) {
  const email = String(body.email || '').trim().toLowerCase();
  const senha = typeof body.senha === 'string' ? body.senha : '';
  if (!email || !senha) return json({ ok: false, erro: 'Preencha e-mail e senha.' });
  const ip = (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || null;

  // Limite de tentativas
  const desde = new Date(Date.now() - 15 * 60_000).toISOString();
  const [{ count: errosEmail }, { count: errosIp }] = await Promise.all([
    sb.from('auth_tentativas').select('id', { count: 'exact', head: true }).eq('email', email).eq('ok', false).gte('quando', desde),
    ip ? sb.from('auth_tentativas').select('id', { count: 'exact', head: true }).eq('ip', ip).eq('ok', false).gte('quando', desde)
       : Promise.resolve({ count: 0 }),
  ]);
  if ((errosEmail ?? 0) >= LIMITE_EMAIL || (errosIp ?? 0) >= LIMITE_IP) {
    return json({ ok: false, erro: 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.' });
  }
  const falhou = async (erro = ERRO_LOGIN) => {
    await sb.from('auth_tentativas').insert({ email, ip, ok: false });
    return json({ ok: false, erro });
  };

  const prazo = Deno.env.get('AUTH_MIGRACAO_ATE');
  if (prazo && Date.now() > Date.parse(prazo)) {
    return falhou(ERRO_LOGIN + ' Se você ainda não entrou desde a troca do login, peça ao gerente uma senha nova.');
  }

  const usuarios = await lerUsuarios(sb);
  const u = usuarios.find((x) => emailDe(x) === email);
  if (!u || !ativo(u)) return falhou();
  const id = String(u.id);

  // Já migrou: o signInWithPassword do front é que falhou → senha errada.
  const { data: jaTem } = await sb.from('profiles').select('id').eq('vtp_user_id', id).maybeSingle();
  if (jaTem) return falhou();

  const { data: passRow } = await sb.from('kv_store').select('value').eq('key', `vtp_pass_${id}`).maybeSingle();
  const guardada = typeof passRow?.value === 'string' && passRow.value ? passRow.value : null;

  let ok: boolean, evento: string, trocar = false;
  if (guardada?.startsWith('sha256:')) { ok = iguais(await sha256(senha), guardada); evento = 'migrou_hash'; }
  else if (guardada)                   { ok = iguais(senha, guardada);               evento = 'migrou_texto'; }
  else {
    ok = iguais(senha, SENHA_PADRAO[u.role || ''] ?? SENHA_PADRAO_OUTROS);
    evento = 'migrou_padrao'; trocar = true;
  }
  if (!ok) return falhou();
  if (SENHAS_PROIBIDAS.has(senha) || senha.length < MIN_SENHA) trocar = true;

  // O Auth não aceita senha com menos de 6 caracteres (caso raro: legado em texto
  // puro). Nesse caso o gerente define uma senha provisória em Configurações.
  if (senha.length < MIN_SENHA) return falhou('Sua senha antiga é curta demais para o novo login. Peça ao gerente uma senha nova.');

  const { data: criado, error: errCriar } = await sb.auth.admin.createUser({
    email, password: senha, email_confirm: true, app_metadata: { vtp_user_id: id },
  });
  if (errCriar || !criado?.user) {
    console.error('[auth-entrar] createUser', id, errCriar?.message);
    const jaExiste = /already|registered|exists/i.test(errCriar?.message || '');
    return falhou(jaExiste
      ? 'Já existe uma conta com este e-mail. Peça ao gerente para definir uma senha nova em Configurações → Usuários.'
      : 'Não foi possível criar seu acesso. Tente de novo ou fale com o gerente.');
  }

  const { error: errPerfil } = await sb.from('profiles').insert({
    id: criado.user.id, vtp_user_id: id, email, nome: u.name || email, role: u.role || 'funcionario',
    trocar_senha: trocar, origem: 'migracao',
  });
  if (errPerfil) {
    // Corrida (dois logins ao mesmo tempo) ou outro erro: desfaz a conta criada aqui.
    await sb.auth.admin.deleteUser(criado.user.id);
    console.error('[auth-entrar] profiles', id, errPerfil.message);
    return falhou('Não foi possível criar seu acesso. Tente de novo.');
  }

  await sb.from('kv_store').delete().eq('key', `vtp_pass_${id}`);
  await sb.from('auth_tentativas').insert({ email, ip, ok: true });
  await logMigracao(sb, id, evento);
  return json({ ok: true, trocar_senha: trocar });
}

async function trocarSenha(sb: ReturnType<typeof admin>, req: Request, body: Record<string, unknown>) {
  const quem = await chamador(sb, req);
  if (!quem) return json({ ok: false, erro: 'Sessão expirada. Entre de novo.' }, 401);

  const usuarios = await lerUsuarios(sb);
  const u = usuarios.find((x) => String(x.id) === quem.perfil.vtp_user_id);
  if (!ativo(u)) return json({ ok: false, erro: 'Usuário inativo.' }, 403);

  const invalida = validarSenhaNova(body.senha, quem.perfil.email);
  if (invalida) return json({ ok: false, erro: invalida });

  const { error } = await sb.auth.admin.updateUserById(quem.user.id, { password: body.senha as string });
  if (error) return json({ ok: false, erro: 'Não foi possível trocar a senha: ' + error.message });

  await sb.from('profiles').update({ trocar_senha: false }).eq('id', quem.user.id);
  await logMigracao(sb, quem.perfil.vtp_user_id, 'senha_trocada');
  return json({ ok: true });
}
