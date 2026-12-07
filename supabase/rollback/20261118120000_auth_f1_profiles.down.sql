-- Volta da F1 (20261118120000_auth_f1_profiles.sql).
-- Rodar só depois de voltar a F3 e a F2 (elas usam estas funções).
-- As contas criadas em auth.users NÃO são apagadas aqui (apagar perde as senhas
-- novas). Para apagar também: DELETE FROM auth.users WHERE id IN (SELECT id FROM profiles);
-- antes do DROP TABLE abaixo.

DROP FUNCTION IF EXISTS app_minha_sessao();
DROP FUNCTION IF EXISTS app_pode(TEXT);
DROP FUNCTION IF EXISTS app_eh_gerente();
DROP FUNCTION IF EXISTS app_exigir_usuario();
DROP FUNCTION IF EXISTS app_usuario_id();
DROP FUNCTION IF EXISTS app_vtp_ativo(TEXT);
DROP FUNCTION IF EXISTS app_vtp_usuario(TEXT);

DROP TABLE IF EXISTS auth_migracao_log;
DROP TABLE IF EXISTS auth_tentativas;
DROP TABLE IF EXISTS profiles;

-- Devolve a profiles antiga, se a F1 a tinha renomeado.
DO $$
BEGIN
  IF to_regclass('public.profiles_pre_auth') IS NOT NULL AND to_regclass('public.profiles') IS NULL THEN
    ALTER TABLE public.profiles_pre_auth RENAME TO profiles;
  END IF;
END $$;
