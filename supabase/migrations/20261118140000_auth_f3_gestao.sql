-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F3: Gestão grava pelo usuário da sessão (auth.uid())
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md (seção 3.1, Etapa A). Volta:
-- supabase/rollback/20261118140000_auth_f3_gestao.down.sql
--
-- Etapa A (compatível com o js/gestao.js atual): as RPCs gestao_* mantêm a
-- assinatura com p_usuario_id, mas quem grava passa a ser o usuário do JWT.
-- O p_usuario_id que o navegador manda só é conferido contra a sessão.
-- anon perde EXECUTE; só authenticated chama.
-- Etapa B (depois): assinaturas sem p_usuario_id e js/gestao.js sem o parâmetro.
--
-- gestao_usuario_valido continua lendo o vtp_users: valida OUTROS usuários
-- (responsáveis), inclusive quem ainda não entrou depois da migração. Desde a F2
-- o vtp_users só é gravado por RPC de gerente.

CREATE OR REPLACE FUNCTION gestao_exigir_usuario(p_usuario_id TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid TEXT := app_exigir_usuario();
BEGIN
  IF nullif(trim(p_usuario_id), '') IS NOT NULL AND trim(p_usuario_id) <> v_uid THEN
    RAISE EXCEPTION 'O usuário da tela não é o da sessão. Recarregue a página.';
  END IF;
  RETURN v_uid;
END $$;
REVOKE ALL ON FUNCTION gestao_exigir_usuario(TEXT) FROM PUBLIC, anon, authenticated;

-- Todas as RPCs públicas da Gestão (as que recebem p_usuario_id): só authenticated.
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
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
  END LOOP;
END $$;
