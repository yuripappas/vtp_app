-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — conferência ANTES de aplicar as migrations auth_f1/f2/f3
-- ══════════════════════════════════════════════════════════════
-- Só leitura: nenhum comando aqui altera dados. Rodar no SQL Editor do Supabase
-- (produção) e guardar o resultado de cada bloco. Ver docs/auth-supabase-plano.md.

-- 1. A tabela profiles existe? (NULL = não existe)
SELECT to_regclass('public.profiles') AS profiles;

-- 2. Se existe: colunas e quantidade de linhas.
--    A migration auth_f1 renomeia uma profiles antiga (sem a coluna vtp_user_id)
--    para profiles_pre_auth em vez de apagar.
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'profiles'
 ORDER BY ordinal_position;

-- Só se o bloco 1 não voltou NULL (senão este comando dá erro "relation does not exist"):
-- SELECT count(*) AS profiles_linhas FROM public.profiles;

-- 3. Já existe alguma conta no Supabase Auth? (a migração cria as contas;
--    conta pré-existente com o mesmo e-mail de um usuário do app trava o primeiro login dele)
SELECT count(*) AS contas_auth FROM auth.users;
SELECT u.email, au.id AS auth_id
  FROM kv_store k, jsonb_array_elements(k.value) u
  JOIN auth.users au ON lower(au.email) = lower(trim(u->>'email'))
 WHERE k.key = 'vtp_users';

-- 4. E-mails repetidos ou vazios em vtp_users (precisam ser corrigidos à mão antes)
SELECT coalesce(lower(trim(u->>'email')), '') AS email, count(*) AS qtd,
       string_agg(u->>'id' || ' ' || coalesce(u->>'name', ''), ', ') AS usuarios
  FROM kv_store k, jsonb_array_elements(k.value) u
 WHERE k.key = 'vtp_users'
 GROUP BY 1
HAVING count(*) > 1 OR coalesce(lower(trim(u->>'email')), '') = '';

-- 5. Situação das senhas de cada usuário ativo
--    sem_senha       → entra com a senha padrão do perfil e será obrigado a trocar
--    texto_puro      → senha guardada sem hash (legado)
--    sha256          → hash antigo; migra no primeiro login
SELECT u->>'id' AS id, u->>'name' AS nome, u->>'email' AS email, u->>'role' AS perfil,
       CASE WHEN p.value IS NULL OR p.value = 'null'::jsonb THEN 'sem_senha'
            WHEN p.value #>> '{}' LIKE 'sha256:%' THEN 'sha256'
            ELSE 'texto_puro' END AS senha
  FROM kv_store k, jsonb_array_elements(k.value) u
  LEFT JOIN kv_store p ON p.key = 'vtp_pass_' || (u->>'id')
 WHERE k.key = 'vtp_users' AND coalesce(u->>'active', 'true') <> 'false'
 ORDER BY senha, nome;

-- 6. Policies atuais do kv_store (a auth_f2 troca estas quatro)
SELECT policyname, cmd, roles, qual, with_check
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'kv_store';

-- 7. Funções gestao_* e quem pode executar (a auth_f3 tira o anon)
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args,
       has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname LIKE 'gestao\_%'
 ORDER BY 1;

-- 8. (F4–F7) O que as migrations de fechamento vão pegar — tabelas do public com
--    policy de anon/public, RLS desligado ou GRANT para anon (mesmos filtros da auth_f6;
--    kds_* entra na F4, etiq_print_jobs na F5, kv_store na F7; mkt_creator_* e fin_* ficam de fora)
SELECT c.relname AS tabela, c.relrowsecurity AS rls,
       (SELECT string_agg(p.policyname || ' [' || p.cmd || ']', ', ')
          FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname
           AND p.roles && ARRAY['public', 'anon']::name[]) AS policies_anon,
       has_table_privilege('anon', c.oid, 'SELECT') AS anon_le
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
 ORDER BY (c.relname LIKE 'mkt\_creator%' OR c.relname LIKE 'fin\_%'), c.relname;

-- 9. (F6) RPCs que o anon executa hoje e vão passar a exigir login
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS args, p.prosecdef AS security_definer
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p') AND p.prorettype <> 'trigger'::regtype
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
   AND has_function_privilege('anon', p.oid, 'EXECUTE')
 ORDER BY 1;

-- 10. (F6b) Sinais de um portal externo dos criadores usando a anon key:
--     sessões/OTP recentes em mkt_creator_sessions / mkt_creator_otp_codes.
--     Se houver uso recente, NÃO fechar mkt_creator_* sem antes passar o portal por RPC.
SELECT 'mkt_creator_sessions' AS tabela, count(*) AS linhas FROM mkt_creator_sessions
UNION ALL SELECT 'mkt_creator_otp_codes', count(*) FROM mkt_creator_otp_codes;

-- 11. (F5) Conta de dispositivo da impressão (depois de criar no painel)
-- SELECT id, email, created_at FROM auth.users WHERE email = 'impressora@vaiterpizza.com.br';
