-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F4: KDS só com usuário logado
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md (seção 4, F4). Volta:
-- supabase/rollback/20261118150000_auth_f4_kds.down.sql
--
-- Também cria a ferramenta de fechamento usada pelas fases F4–F7:
--   auth_fechar_tabela(fase, schema, tabela, condição)
--     troca cada policy de anon/public da tabela pela MESMA regra, só para
--     authenticated e com a condição extra (padrão: usuário do app logado e ativo);
--     tira os GRANTs do anon; liga RLS se estava desligado.
--   auth_fechar_funcao(fase, função)  → anon e PUBLIC perdem EXECUTE; authenticated e service_role ganham.
--   auth_reabrir_fase(fase)            → desfaz tudo o que a fase fechou (usado pelos scripts de volta).
-- O estado original fica guardado em auth_fechamento, então a volta é exata.

-- ── Quem está logado ──────────────────────────────────────────

-- Usuário do app logado, ativo e com a senha já trocada (para policies).
-- Em policy, usar sempre "(SELECT app_logado())": vira um initPlan e roda uma vez por consulta.
CREATE OR REPLACE FUNCTION app_logado() RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_usuario_id() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION app_logado() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_logado() TO authenticated, service_role;

-- ── Ferramenta de fechamento (reversível) ─────────────────────

CREATE TABLE IF NOT EXISTS auth_fechamento (
  id          BIGSERIAL PRIMARY KEY,
  fase        TEXT NOT NULL,
  tipo        TEXT NOT NULL CHECK (tipo IN ('policy', 'grant_tabela', 'rls', 'grant_funcao')),
  schemaname  TEXT NOT NULL,
  objeto      TEXT NOT NULL,       -- tabela, ou assinatura da função (regprocedure)
  policyname  TEXT,
  permissive  TEXT,
  roles       TEXT[],              -- policy: papéis originais; grant_funcao: quem tinha EXECUTE
  cmd         TEXT,
  qual        TEXT,
  with_check  TEXT,
  privilegios TEXT[],              -- grant_tabela: privilégios do anon
  quando      TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE auth_fechamento ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_fechamento FROM anon, authenticated;

CREATE OR REPLACE FUNCTION auth_fechar_tabela(
  p_fase TEXT, p_schema TEXT, p_tabela TEXT,
  p_cond TEXT DEFAULT '(SELECT app_logado())',
  p_revogar_grant BOOLEAN DEFAULT true,
  p_politicas TEXT[] DEFAULT NULL          -- NULL = todas as de anon/public
) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  pol     RECORD;
  v_rls   BOOLEAN;
  v_priv  TEXT[];
  v_using TEXT;
  v_check TEXT;
  v_tab   TEXT := format('%I.%I', p_schema, p_tabela);
BEGIN
  SELECT c.relrowsecurity INTO v_rls
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = p_schema AND c.relname = p_tabela AND c.relkind IN ('r', 'p');
  IF v_rls IS NULL THEN RAISE NOTICE 'auth_fechar_tabela: % não existe, pulando', v_tab; RETURN; END IF;

  IF p_revogar_grant THEN
    -- relacl direto (information_schema só mostra grants do papel atual)
    SELECT array_agg(DISTINCT a.privilege_type) INTO v_priv
      FROM pg_class c, aclexplode(c.relacl) a
     WHERE c.oid = v_tab::regclass AND a.grantee = 'anon'::regrole::oid;
    IF v_priv IS NOT NULL THEN
      INSERT INTO auth_fechamento (fase, tipo, schemaname, objeto, privilegios)
      VALUES (p_fase, 'grant_tabela', p_schema, p_tabela, v_priv);
      EXECUTE format('REVOKE ALL ON %s FROM anon', v_tab);
    END IF;
  END IF;

  IF NOT v_rls THEN
    INSERT INTO auth_fechamento (fase, tipo, schemaname, objeto) VALUES (p_fase, 'rls', p_schema, p_tabela);
    EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', v_tab);
    EXECUTE format('CREATE POLICY %I ON %s FOR ALL TO authenticated USING (%s) WITH CHECK (%s)',
                   'auth_logado_' || p_tabela, v_tab, p_cond, p_cond);
    RETURN;
  END IF;

  FOR pol IN
    SELECT * FROM pg_policies
     WHERE schemaname = p_schema AND tablename = p_tabela
       AND roles && ARRAY['public', 'anon']::name[]
       AND (p_politicas IS NULL OR policyname = ANY (p_politicas))
  LOOP
    INSERT INTO auth_fechamento (fase, tipo, schemaname, objeto, policyname, permissive, roles, cmd, qual, with_check)
    VALUES (p_fase, 'policy', p_schema, p_tabela, pol.policyname, pol.permissive, pol.roles::text[], pol.cmd, pol.qual, pol.with_check);

    v_using := CASE WHEN pol.cmd = 'INSERT' THEN NULL
                    ELSE p_cond || coalesce(' AND (' || pol.qual || ')', '') END;
    -- Sem WITH CHECK explícito, o Postgres usa o USING na linha nova (UPDATE/ALL): mantém isso.
    v_check := CASE WHEN pol.cmd IN ('SELECT', 'DELETE') THEN NULL
                    ELSE p_cond || coalesce(' AND (' || coalesce(pol.with_check, pol.qual) || ')', '') END;

    EXECUTE format('DROP POLICY %I ON %s', pol.policyname, v_tab);
    EXECUTE format('CREATE POLICY %I ON %s AS %s FOR %s TO authenticated', pol.policyname, v_tab, pol.permissive, pol.cmd)
         || coalesce(' USING (' || v_using || ')', '')
         || coalesce(' WITH CHECK (' || v_check || ')', '');
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION auth_fechar_funcao(p_fase TEXT, p_func REGPROCEDURE) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE v_roles TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid = p_func AND a.grantee = 0 AND a.privilege_type = 'EXECUTE') THEN
    v_roles := v_roles || 'public';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
              WHERE p.oid = p_func AND a.grantee = 'anon'::regrole::oid AND a.privilege_type = 'EXECUTE') THEN
    v_roles := v_roles || 'anon';
  END IF;
  IF cardinality(v_roles) = 0 THEN RETURN; END IF;
  INSERT INTO auth_fechamento (fase, tipo, schemaname, objeto, roles)
  VALUES (p_fase, 'grant_funcao', 'public', p_func::text, v_roles);
  -- authenticated e service_role (Edge Functions) continuam podendo chamar.
  EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', p_func);
  EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon', p_func);
END $$;

CREATE OR REPLACE FUNCTION auth_reabrir_fase(p_fase TEXT) RETURNS VOID
LANGUAGE plpgsql AS $$
DECLARE
  r      RECORD;
  v_tab  TEXT;
  v_para TEXT;
BEGIN
  FOR r IN SELECT * FROM auth_fechamento WHERE fase = p_fase ORDER BY id DESC LOOP
    v_tab := format('%I.%I', r.schemaname, r.objeto);
    v_para := (SELECT string_agg(CASE WHEN x = 'public' THEN 'PUBLIC' ELSE quote_ident(x) END, ', ')
                 FROM unnest(r.roles) x);
    IF r.tipo = 'policy' THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %s', r.policyname, v_tab);
      EXECUTE format('CREATE POLICY %I ON %s AS %s FOR %s TO %s', r.policyname, v_tab, r.permissive, r.cmd, v_para)
           || coalesce(' USING (' || r.qual || ')', '')
           || coalesce(' WITH CHECK (' || r.with_check || ')', '');
    ELSIF r.tipo = 'rls' THEN
      EXECUTE format('DROP POLICY IF EXISTS %I ON %s', 'auth_logado_' || r.objeto, v_tab);
      EXECUTE format('ALTER TABLE %s DISABLE ROW LEVEL SECURITY', v_tab);
    ELSIF r.tipo = 'grant_tabela' THEN
      EXECUTE format('GRANT %s ON %s TO anon', array_to_string(r.privilegios, ', '), v_tab);
    ELSIF r.tipo = 'grant_funcao' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO %s', r.objeto, v_para);
    END IF;
  END LOOP;
  DELETE FROM auth_fechamento WHERE fase = p_fase;
END $$;

REVOKE ALL ON FUNCTION auth_fechar_tabela(TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION auth_fechar_funcao(TEXT, REGPROCEDURE)                     FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION auth_reabrir_fase(TEXT)                                     FROM PUBLIC, anon, authenticated;

-- ── KDS ────────────────────────────────────────────────────────

-- Abre a jornada de QUEM ESTÁ LOGADO (antes: do id que o tablet mandava).
-- Mantém a assinatura (js/kds.js não muda); p_usuario_id só é conferido e
-- o nome vem do cadastro.
CREATE OR REPLACE FUNCTION kds_entrar_usuario(p_usuario_id TEXT, p_nome TEXT, p_posto TEXT, p_dispositivo TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     TEXT := app_exigir_usuario();
  v_nome    TEXT := coalesce(nullif(trim(app_vtp_usuario(v_uid)->>'name'), ''), nullif(trim(p_nome), ''), 'Usuário');
  v_op      UUID;
  v_jornada UUID;
BEGIN
  IF nullif(trim(p_usuario_id), '') IS NOT NULL AND trim(p_usuario_id) <> v_uid THEN
    RAISE EXCEPTION 'O usuário da tela não é o da sessão. Recarregue a página.';
  END IF;

  INSERT INTO kds_operadores (usuario_id, nome, criado_por)
  VALUES (v_uid, v_nome, 'app')
  ON CONFLICT (usuario_id) DO UPDATE
    SET nome = EXCLUDED.nome, ativo = true, updated_at = NOW()
  RETURNING id INTO v_op;

  UPDATE kds_jornadas SET fim = NOW() WHERE operador_id = v_op AND fim IS NULL;
  INSERT INTO kds_jornadas (operador_id, posto, dispositivo) VALUES (v_op, p_posto, p_dispositivo)
  RETURNING id INTO v_jornada;
  RETURN jsonb_build_object('operador_id', v_op, 'jornada_id', v_jornada);
END $$;

-- Tabelas do KDS: leitura só para usuário logado (o realtime dos tablets
-- respeita a policy: o canal só recebe eventos com a sessão aberta).
SELECT auth_fechar_tabela('f4', 'public', t)
  FROM unnest(ARRAY['kds_operadores', 'kds_jornadas', 'kds_pedidos', 'kds_pizzas', 'kds_operador_pin']) t;

-- Todas as RPCs kds_*: só authenticated.
SELECT auth_fechar_funcao('f4', p.oid::regprocedure)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname LIKE 'kds\_%' AND p.prokind = 'f'
   AND p.prorettype <> 'trigger'::regtype;
