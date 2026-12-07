-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F7: kv_store inteiro só para usuário logado
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md (seção 4, F7). Volta:
-- supabase/rollback/20261118180000_auth_f7_kv_store.down.sql
--
-- As policies da F2 (kv_ler / kv_inserir / kv_alterar / kv_apagar, que já barram
-- vtp_pass_*, vtp_reset_tokens e a escrita direta de vtp_users/vtp_perms) passam a
-- valer só para authenticated + app_logado(). A anon key não lê mais nada — inclusive
-- vtp_users (CPF e salário dos funcionários) e vtp_config.
--
-- O front precisa estar na versão que só sincroniza com sessão (js/init.js): sem
-- sessão o boot não lê o kv_store e mostra o login; depois do login a página recarrega.
-- Edge Functions leem o kv_store com service role e não são afetadas.

SELECT auth_fechar_tabela('f7', 'public', 'kv_store');
