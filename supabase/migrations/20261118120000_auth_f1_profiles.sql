-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F1: profiles + funções app_*
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md. Volta: supabase/rollback/20261118120000_auth_f1_profiles.down.sql
--
-- O id de negócio continua sendo o id do vtp_users (TEXT). profiles só liga
-- auth.uid() a ele. Papel, permissões e "ativo" continuam no vtp_users (kv_store),
-- que a F2 fecha para escrita direta — assim não há duas fontes de verdade.
--
-- As contas são criadas pela Edge Function auth-entrar no primeiro login
-- (confere o hash antigo) ou pela usuarios-admin (gerente define a senha).
-- Nenhuma policy existente muda nesta fase.

-- Uma profiles antiga (criada à mão, sem vtp_user_id) é guardada, não apagada.
DO $$
BEGIN
  IF to_regclass('public.profiles') IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'profiles' AND column_name = 'vtp_user_id') THEN
    ALTER TABLE public.profiles RENAME TO profiles_pre_auth;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS profiles (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  vtp_user_id   TEXT NOT NULL UNIQUE,               -- id do vtp_users
  email         TEXT NOT NULL UNIQUE,               -- minúsculo
  nome          TEXT NOT NULL,
  role          TEXT NOT NULL,                      -- cópia para leitura (fonte: vtp_users)
  trocar_senha  BOOLEAN NOT NULL DEFAULT false,     -- senha padrão ou temporária: troca antes de usar o app
  origem        TEXT NOT NULL DEFAULT 'migracao' CHECK (origem IN ('migracao', 'gerente')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

DROP TRIGGER IF EXISTS profiles_touch ON profiles;
CREATE TRIGGER profiles_touch BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_kv_timestamp();

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON profiles FROM anon;
DROP POLICY IF EXISTS profiles_ler ON profiles;
CREATE POLICY profiles_ler ON profiles FOR SELECT TO authenticated USING (true);
-- Sem policy de escrita: só Edge Functions (service role) e RPCs abaixo.

-- Tentativas de login na migração (limite por e-mail e por IP) e log da migração.
CREATE TABLE IF NOT EXISTS auth_tentativas (
  id      BIGSERIAL PRIMARY KEY,
  email   TEXT NOT NULL,
  ip      TEXT,
  ok      BOOLEAN NOT NULL,
  quando  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS auth_tentativas_email_idx ON auth_tentativas (email, quando DESC);
CREATE INDEX IF NOT EXISTS auth_tentativas_ip_idx    ON auth_tentativas (ip, quando DESC);

CREATE TABLE IF NOT EXISTS auth_migracao_log (
  id           BIGSERIAL PRIMARY KEY,
  vtp_user_id  TEXT NOT NULL,
  evento       TEXT NOT NULL,   -- migrou_hash | migrou_texto | migrou_padrao | senha_gerente | senha_trocada | sincronizado
  por          TEXT,            -- vtp_user_id de quem fez (gerente), quando houver
  quando       TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE auth_tentativas   ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_migracao_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_tentativas, auth_migracao_log FROM anon, authenticated;

-- ══════════════════════════════════════════════════════════════
-- Funções base
-- ══════════════════════════════════════════════════════════════

-- Linha do vtp_users para um id (NULL se não existe)
CREATE OR REPLACE FUNCTION app_vtp_usuario(p_id TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT u FROM kv_store k,
         jsonb_array_elements(CASE WHEN jsonb_typeof(k.value) = 'array' THEN k.value ELSE '[]'::jsonb END) u
   WHERE k.key = 'vtp_users' AND u->>'id' = trim(p_id)
   LIMIT 1
$$;

-- Existe no vtp_users e não está desativado (mesma regra do front: active !== false)
CREATE OR REPLACE FUNCTION app_vtp_ativo(p_id TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT coalesce(u->>'active', 'true') <> 'false' FROM (SELECT app_vtp_usuario(p_id) AS u) x
                    WHERE x.u IS NOT NULL), false)
$$;

-- id do vtp_users de quem está logado; NULL se não há sessão, se o usuário
-- está inativo/excluído ou se ainda precisa trocar a senha.
CREATE OR REPLACE FUNCTION app_usuario_id() RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.vtp_user_id FROM profiles p
   WHERE p.id = auth.uid() AND NOT p.trocar_senha
     AND app_vtp_ativo(p.vtp_user_id)
$$;

CREATE OR REPLACE FUNCTION app_exigir_usuario() RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v TEXT := app_usuario_id();
BEGIN
  IF v IS NULL THEN RAISE EXCEPTION 'Sessão expirada ou usuário inativo. Entre de novo.'; END IF;
  RETURN v;
END $$;

-- Gerente ativo logado
CREATE OR REPLACE FUNCTION app_eh_gerente() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(app_vtp_usuario(app_usuario_id())->>'role' = 'gerente', false)
$$;

-- Tem a permissão? Mesma regra do front (getUserPerms em js/data.js):
-- perms individuais do usuário substituem as do perfil (vtp_perms[role].perms).
-- Gerente sempre pode.
CREATE OR REPLACE FUNCTION app_pode(p_perm TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH u AS (SELECT app_vtp_usuario(app_usuario_id()) AS j)
  SELECT coalesce((
    SELECT CASE
             WHEN u.j IS NULL THEN false
             WHEN u.j->>'role' = 'gerente' THEN true
             WHEN jsonb_typeof(u.j->'perms') = 'array' THEN (u.j->'perms') ? p_perm
             ELSE coalesce((SELECT (pk.value->(u.j->>'role')->'perms') ? p_perm
                              FROM kv_store pk
                             WHERE pk.key = 'vtp_perms'
                               AND jsonb_typeof(pk.value->(u.j->>'role')->'perms') = 'array'), false)
           END
      FROM u), false)
$$;

-- Usado pelo front logo depois do login, inclusive quando a pessoa ainda precisa
-- trocar a senha (por isso não passa por app_usuario_id).
CREATE OR REPLACE FUNCTION app_minha_sessao() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
           'vtp_user_id',  p.vtp_user_id,
           'trocar_senha', p.trocar_senha,
           'ativo',        app_vtp_ativo(p.vtp_user_id))
    FROM profiles p WHERE p.id = auth.uid()
$$;

REVOKE ALL ON FUNCTION app_vtp_usuario(TEXT)  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_vtp_ativo(TEXT)    FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION app_usuario_id()       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_exigir_usuario()   FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_eh_gerente()       FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_pode(TEXT)         FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION app_minha_sessao()     FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_usuario_id(), app_exigir_usuario(), app_eh_gerente(),
                          app_pode(TEXT), app_minha_sessao() TO authenticated;
