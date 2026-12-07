-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F2: segredos e usuários fora do alcance do anon
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md. Volta: supabase/rollback/20261118130000_auth_f2_kv_protegido.down.sql
-- Aplicar JUNTO com o deploy do front novo (login.js, data.js, db.js, configuracoes.js):
-- o front antigo grava vtp_users/vtp_perms direto e lê vtp_pass_* para logar.
--
--  • vtp_pass_<id> e vtp_reset_tokens: ninguém lê nem grava pela API (só service role,
--    usada pela Edge Function auth-entrar na migração do primeiro login).
--  • vtp_users e vtp_perms: leitura continua aberta (o app inteiro usa), escrita só
--    pelas RPCs abaixo — gerente para tudo, cada um para o próprio nome/telefone/foto.
--  • As demais chaves continuam como estavam (anon lê e grava) até a F7.

-- Tokens de reset antigos são inseguros (lidos por anon) e o fluxo saiu do app.
DELETE FROM kv_store WHERE key = 'vtp_reset_tokens';

CREATE OR REPLACE FUNCTION kv_chave_secreta(p_key TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT p_key LIKE 'vtp\_pass\_%' OR p_key = 'vtp_reset_tokens'
$$;

CREATE OR REPLACE FUNCTION kv_chave_protegida(p_key TEXT) RETURNS BOOLEAN
LANGUAGE sql IMMUTABLE AS $$
  SELECT kv_chave_secreta(p_key) OR p_key IN ('vtp_users', 'vtp_perms')
$$;

DROP POLICY IF EXISTS "anon_read"   ON kv_store;
DROP POLICY IF EXISTS "anon_write"  ON kv_store;
DROP POLICY IF EXISTS "anon_update" ON kv_store;
DROP POLICY IF EXISTS "anon_delete" ON kv_store;

-- Mesmo alcance de antes (anon e authenticated), menos as chaves protegidas.
CREATE POLICY "kv_ler"     ON kv_store FOR SELECT USING (NOT kv_chave_secreta(key));
CREATE POLICY "kv_inserir" ON kv_store FOR INSERT WITH CHECK (NOT kv_chave_protegida(key));
CREATE POLICY "kv_alterar" ON kv_store FOR UPDATE USING (NOT kv_chave_protegida(key))
                                               WITH CHECK (NOT kv_chave_protegida(key));
CREATE POLICY "kv_apagar"  ON kv_store FOR DELETE USING (NOT kv_chave_protegida(key));

-- ══════════════════════════════════════════════════════════════
-- RPCs de escrita
-- ══════════════════════════════════════════════════════════════

-- Grava a lista inteira de usuários (Configurações → Usuários). Só gerente.
-- Mantém profiles.nome/email/role em dia para quem já tem conta no Auth.
-- O e-mail e o bloqueio da conta no Auth são acertados depois pela Edge Function
-- usuarios-admin (ação sincronizar), que o front chama em seguida.
CREATE OR REPLACE FUNCTION usuarios_salvar(p_users JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_eu   TEXT := app_exigir_usuario();
  v_novo JSONB;
BEGIN
  IF NOT app_eh_gerente() THEN RAISE EXCEPTION 'Só o gerente altera usuários'; END IF;
  IF jsonb_typeof(p_users) <> 'array' OR jsonb_array_length(p_users) = 0 THEN
    RAISE EXCEPTION 'Lista de usuários inválida';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_users) u
              WHERE jsonb_typeof(u) <> 'object' OR coalesce(trim(u->>'id'), '') = ''
                 OR coalesce(trim(u->>'email'), '') = '' OR coalesce(trim(u->>'role'), '') = '') THEN
    RAISE EXCEPTION 'Todo usuário precisa de id, e-mail e perfil';
  END IF;
  IF (SELECT count(DISTINCT u->>'id') <> count(*) OR count(DISTINCT lower(trim(u->>'email'))) <> count(*)
        FROM jsonb_array_elements(p_users) u) THEN
    RAISE EXCEPTION 'Há id ou e-mail repetido na lista de usuários';
  END IF;

  -- O gerente não se tranca para fora: continua na lista, ativo e gerente.
  SELECT u INTO v_novo FROM jsonb_array_elements(p_users) u WHERE u->>'id' = v_eu;
  IF v_novo IS NULL OR coalesce(v_novo->>'active', 'true') = 'false' OR v_novo->>'role' <> 'gerente' THEN
    RAISE EXCEPTION 'Você não pode excluir, desativar nem tirar o perfil de gerente de si mesmo';
  END IF;

  INSERT INTO kv_store (key, value) VALUES ('vtp_users', p_users)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

  UPDATE profiles p
     SET nome  = coalesce(nullif(trim(u->>'name'), ''), p.nome),
         email = lower(trim(u->>'email')),
         role  = u->>'role'
    FROM jsonb_array_elements(p_users) u
   WHERE u->>'id' = p.vtp_user_id
     AND (p.nome, p.email, p.role) IS DISTINCT FROM
         (coalesce(nullif(trim(u->>'name'), ''), p.nome), lower(trim(u->>'email')), u->>'role');
END $$;

-- Perfis de acesso (vtp_perms). Só gerente. O perfil 'gerente' não pode sumir.
CREATE OR REPLACE FUNCTION perfis_salvar(p_perms JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM app_exigir_usuario();
  IF NOT app_eh_gerente() THEN RAISE EXCEPTION 'Só o gerente altera perfis de acesso'; END IF;
  IF jsonb_typeof(p_perms) <> 'object' OR NOT p_perms ? 'gerente' THEN
    RAISE EXCEPTION 'Perfis de acesso inválidos';
  END IF;
  INSERT INTO kv_store (key, value) VALUES ('vtp_perms', p_perms)
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
END $$;

-- Cada um edita o próprio nome, telefone e foto (menu de perfil).
CREATE OR REPLACE FUNCTION usuario_meu_perfil_salvar(p_nome TEXT, p_phone TEXT, p_foto TEXT) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_eu TEXT := app_exigir_usuario();
BEGIN
  IF coalesce(trim(p_nome), '') = '' THEN RAISE EXCEPTION 'Informe seu nome'; END IF;
  UPDATE kv_store k SET value = (
    SELECT jsonb_agg(CASE WHEN u->>'id' = v_eu
                          THEN u || jsonb_build_object('name', trim(p_nome), 'phone', coalesce(p_phone, ''))
                                 || CASE WHEN p_foto IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('foto', p_foto) END
                          ELSE u END ORDER BY ord)
      FROM jsonb_array_elements(k.value) WITH ORDINALITY AS e(u, ord))
   WHERE k.key = 'vtp_users' AND jsonb_typeof(k.value) = 'array';
  UPDATE profiles SET nome = trim(p_nome) WHERE vtp_user_id = v_eu AND nome IS DISTINCT FROM trim(p_nome);
END $$;

REVOKE ALL ON FUNCTION usuarios_salvar(JSONB)                        FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION perfis_salvar(JSONB)                          FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION usuario_meu_perfil_salvar(TEXT, TEXT, TEXT)   FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION usuarios_salvar(JSONB), perfis_salvar(JSONB),
                          usuario_meu_perfil_salvar(TEXT, TEXT, TEXT) TO authenticated;
