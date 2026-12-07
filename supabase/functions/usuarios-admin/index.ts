// VTP — usuarios-admin (Supabase Auth, F1/F2). Plano: docs/auth-supabase-plano.md.
// Só gerente ativo (JWT no header Authorization). Chamada por Configurações → Usuários.
//
// POST { acao: 'definir_senha', vtp_user_id, senha }
//   Senha provisória definida pelo gerente (usuário novo ou "esqueci a senha"):
//   cria a conta no Auth se ainda não existir, senão troca a senha. A pessoa é
//   obrigada a criar uma senha própria no próximo login (trocar_senha = true),
//   a não ser que o gerente esteja definindo a própria senha.
//
// POST { acao: 'sincronizar', vtp_user_id }
//   Depois de usuarios_salvar (RPC): acerta no Auth o e-mail e o bloqueio
//   (inativo ou excluído → banido; ativo → desbloqueado). Sem conta no Auth: nada a fazer.

import {
  admin, ativo, BAN_PERMANENTE, chamador, contaPorEmail, CORS, emailDe, json, lerUsuarios,
  logMigracao, validarSenhaNova,
} from '../_shared/auth-comum.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ ok: false, erro: 'Método não permitido' }, 405);

  const body = await req.json().catch(() => ({}));
  const sb = admin();
  try {
    const quem = await chamador(sb, req);
    if (!quem) return json({ ok: false, erro: 'Sessão expirada. Entre de novo.' }, 401);
    const usuarios = await lerUsuarios(sb);
    const eu = usuarios.find((x) => String(x.id) === quem.perfil.vtp_user_id);
    if (!ativo(eu) || eu!.role !== 'gerente' || quem.perfil.trocar_senha) {
      return json({ ok: false, erro: 'Só o gerente pode fazer isso.' }, 403);
    }

    const alvoId = String(body.vtp_user_id ?? '').trim();
    if (!alvoId) return json({ ok: false, erro: 'Usuário não informado' }, 400);
    const alvo = usuarios.find((x) => String(x.id) === alvoId) || null;
    const { data: perfil } = await sb.from('profiles').select('*').eq('vtp_user_id', alvoId).maybeSingle();

    if (body.acao === 'definir_senha') {
      if (!alvo) return json({ ok: false, erro: 'Usuário não encontrado. Salve o usuário antes.' });
      if (!ativo(alvo)) return json({ ok: false, erro: 'Usuário inativo. Reative antes de definir a senha.' });
      const email = emailDe(alvo);
      if (!email) return json({ ok: false, erro: 'Usuário sem e-mail.' });
      const invalida = validarSenhaNova(body.senha, email);
      if (invalida) return json({ ok: false, erro: invalida });
      const senha = body.senha as string;
      const trocar = alvoId !== quem.perfil.vtp_user_id;

      if (perfil) {
        const { error } = await sb.auth.admin.updateUserById(perfil.id, {
          password: senha, email, email_confirm: true, ban_duration: 'none',
        });
        if (error) return json({ ok: false, erro: 'Falha ao definir a senha: ' + error.message });
        await sb.from('profiles').update({ trocar_senha: trocar, email }).eq('id', perfil.id);
      } else {
        let authId: string | null = null;
        const { data: criado, error } = await sb.auth.admin.createUser({
          email, password: senha, email_confirm: true, app_metadata: { vtp_user_id: alvoId },
        });
        if (criado?.user) authId = criado.user.id;
        else if (/already|registered|exists/i.test(error?.message || '')) {
          // Conta já existia no Auth sem profiles (criada à mão): o gerente assume e liga.
          const existente = await contaPorEmail(sb, email);
          if (!existente) return json({ ok: false, erro: 'Falha ao criar o acesso: ' + error?.message });
          const { error: e2 } = await sb.auth.admin.updateUserById(existente.id, {
            password: senha, email_confirm: true, ban_duration: 'none', app_metadata: { vtp_user_id: alvoId },
          });
          if (e2) return json({ ok: false, erro: 'Falha ao definir a senha: ' + e2.message });
          authId = existente.id;
        } else {
          return json({ ok: false, erro: 'Falha ao criar o acesso: ' + (error?.message || 'erro desconhecido') });
        }
        const { error: errPerfil } = await sb.from('profiles').insert({
          id: authId, vtp_user_id: alvoId, email, nome: alvo.name || email, role: alvo.role || 'funcionario',
          trocar_senha: trocar, origem: 'gerente',
        });
        if (errPerfil) return json({ ok: false, erro: 'Falha ao ligar o acesso ao usuário: ' + errPerfil.message });
      }
      await sb.from('kv_store').delete().eq('key', `vtp_pass_${alvoId}`);
      await logMigracao(sb, alvoId, 'senha_gerente', quem.perfil.vtp_user_id);
      return json({ ok: true, trocar_senha: trocar });
    }

    if (body.acao === 'sincronizar') {
      if (!perfil) return json({ ok: true, conta: false });
      const liberado = ativo(alvo);
      const attrs: Record<string, unknown> = { ban_duration: liberado ? 'none' : BAN_PERMANENTE };
      const email = alvo ? emailDe(alvo) : '';
      // Compara com o e-mail da conta no Auth (profiles.email já foi atualizado pela RPC usuarios_salvar).
      const { data: conta } = await sb.auth.admin.getUserById(perfil.id);
      const emailAuth = (conta?.user?.email || '').toLowerCase();
      if (liberado && email && email !== emailAuth) { attrs.email = email; attrs.email_confirm = true; }
      const { error } = await sb.auth.admin.updateUserById(perfil.id, attrs);
      if (error) return json({ ok: false, erro: 'Falha ao atualizar o acesso: ' + error.message });
      if (attrs.email) await sb.from('profiles').update({ email }).eq('id', perfil.id);
      await logMigracao(sb, alvoId, liberado ? 'sincronizado' : 'bloqueado', quem.perfil.vtp_user_id);
      return json({ ok: true, conta: true, bloqueado: !liberado });
    }

    return json({ ok: false, erro: 'Ação inválida' }, 400);
  } catch (e) {
    console.error('[usuarios-admin]', e);
    return json({ ok: false, erro: 'Erro no servidor. Tente de novo.' }, 500);
  }
});
