-- Volta da F3 (20261118140000_auth_f3_gestao.sql): Gestão volta a confiar no
-- p_usuario_id vindo do navegador e anon volta a executar as RPCs (como em 20261106120000_gestao_v2.sql).

CREATE OR REPLACE FUNCTION gestao_exigir_usuario(p_usuario_id TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT gestao_usuario_valido(p_usuario_id) THEN RAISE EXCEPTION 'Usuário inválido ou inativo'; END IF;
  RETURN trim(p_usuario_id);
END $$;
REVOKE ALL ON FUNCTION gestao_exigir_usuario(TEXT) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN
    SELECT p.oid::regprocedure AS sig
      FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname = 'public' AND p.proname LIKE 'gestao\_%'
       AND p.proname NOT IN ('gestao_exigir_usuario', 'gestao_usuario_valido')
       AND pg_get_function_identity_arguments(p.oid) LIKE 'p_usuario_id text%'
  LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO PUBLIC, anon, authenticated', f.sig);
  END LOOP;
END $$;
