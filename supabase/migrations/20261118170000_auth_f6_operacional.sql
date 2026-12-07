-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F6: tabelas operacionais, Storage e RPCs só com usuário logado
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md (seção 4, F6). Volta:
-- supabase/rollback/20261118170000_auth_f6_operacional.down.sql
--
-- Genérico de propósito: pega também tabelas que existem só em produção (criadas
-- à mão). Rodar antes o bloco 8 de scripts/auth-conferir-producao.sql para ver a lista.
--
-- Tabelas do schema public: toda policy de anon/public vira a mesma regra só para
-- authenticated + app_logado(); anon perde os GRANTs; tabela com RLS desligado
-- (ex.: atd_presenca) liga RLS com uma policy "usuário logado".
-- Ficam de fora:
--   kv_store (F7) · etiq_print_jobs (F5) · kds_* (F4) · fin_* (Financeiro, já nasce fechado)
--   auth_* e profiles (desta migração) · tabelas de extensões
--   mkt_creator_* (F6b): o portal externo dos criadores não está neste repositório;
--     se ele existir e usar a anon key, fechar quebraria. Ficam como estão (ver plano).
-- Edge Functions com service role, webhooks e pg_cron não são afetados (service role
-- ignora RLS; o cron roda como postgres).

-- ── Tabelas ───────────────────────────────────────────────────
SELECT auth_fechar_tabela('f6', 'public', c.relname)
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')
   AND c.relname <> ALL (ARRAY['kv_store', 'etiq_print_jobs', 'profiles'])
   AND c.relname NOT LIKE 'kds\_%'
   AND c.relname NOT LIKE 'fin\_%'
   AND c.relname NOT LIKE 'auth\_%'
   AND c.relname NOT LIKE 'mkt\_creator%'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
 ORDER BY c.relname;

-- ── Views: anon perde SELECT (view roda com o dono e passaria por cima do RLS) ──
DO $$
DECLARE v RECORD; v_priv TEXT[];
BEGIN
  FOR v IN
    SELECT c.oid, c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
       AND c.relname NOT LIKE 'fin\_%' AND c.relname NOT LIKE 'mkt\_creator%'
       AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = c.oid AND d.deptype = 'e')
  LOOP
    SELECT array_agg(DISTINCT a.privilege_type) INTO v_priv
      FROM pg_class c, aclexplode(c.relacl) a WHERE c.oid = v.oid AND a.grantee = 'anon'::regrole::oid;
    IF v_priv IS NOT NULL THEN
      INSERT INTO auth_fechamento (fase, tipo, schemaname, objeto, privilegios)
      VALUES ('f6', 'grant_tabela', 'public', v.relname, v_priv);
      EXECUTE format('REVOKE ALL ON public.%I FROM anon', v.relname);
    END IF;
  END LOOP;
END $$;

-- ── profiles: só usuário do app (a conta de dispositivo não lista a equipe) ──
INSERT INTO auth_fechamento (fase, tipo, schemaname, objeto, policyname, permissive, roles, cmd, qual)
SELECT 'f6', 'policy', schemaname, tablename, policyname, permissive, roles::text[], cmd, qual
  FROM pg_policies WHERE schemaname = 'public' AND tablename = 'profiles' AND policyname = 'profiles_ler';
DROP POLICY IF EXISTS profiles_ler ON profiles;
CREATE POLICY profiles_ler ON profiles FOR SELECT TO authenticated USING ((SELECT app_logado()));

-- ── Storage: buckets do app (Omnichannel e Compras). mkt-midias fica (F6b). ──
-- Buckets públicos continuam servindo arquivos pela URL pública; isto fecha a
-- listagem/leitura pela API e o upload anônimo no cp-anexos.
SELECT auth_fechar_tabela('f6', 'storage', 'objects', '(SELECT app_logado())', false,
                          ARRAY['atd_midias_select', 'cp_anexos_insert', 'cp_anexos_select']);

-- ── RPCs: toda função do public que anon/PUBLIC executa passa a ser só authenticated ──
-- Fora: funções de trigger, de extensões, mkt_* (F6b) e os auxiliares IMMUTABLE das
-- policies do kv_store (kv_chave_*), que precisam continuar avaliáveis por qualquer papel.
SELECT auth_fechar_funcao('f6', p.oid::regprocedure)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prokind IN ('f', 'p')
   AND p.prorettype <> 'trigger'::regtype
   AND p.proname NOT LIKE 'mkt\_%'
   AND p.proname NOT LIKE 'kv\_chave\_%'
   AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.objid = p.oid AND d.deptype = 'e')
   AND (has_function_privilege('anon', p.oid, 'EXECUTE'));
