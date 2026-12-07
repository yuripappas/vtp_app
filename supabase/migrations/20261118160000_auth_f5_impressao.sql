-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — F5: fila de impressão (etiq_print_jobs)
-- ══════════════════════════════════════════════════════════════
-- Plano: docs/auth-supabase-plano.md (seção 4, F5). Volta:
-- supabase/rollback/20261118160000_auth_f5_impressao.down.sql
--
-- Quem mexe na fila:
--  • o app (usuário logado) grava os jobs na Etiquetagem;
--  • o agente de impressão (print-agent/agent.js) e o Ponto de Impressão
--    (ponto-impressao.html) entram com uma CONTA DE DISPOSITIVO do Supabase Auth
--    (não é usuário do app, não tem vtp_users). Ela só enxerga etiq_print_jobs:
--    nas outras tabelas a regra é app_logado(), que é falso para dispositivo.
-- Sem service role no aparelho (seria acesso total ao banco).
--
-- ANTES desta migration: criar a conta do dispositivo (scripts/auth-criar-dispositivo-impressao.sql)
-- e atualizar o agente e o ponto de impressão — senão a impressão para.

CREATE TABLE IF NOT EXISTS auth_dispositivos (
  id         UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  nome       TEXT NOT NULL,
  escopo     TEXT NOT NULL CHECK (escopo IN ('impressao')),
  ativo      BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE auth_dispositivos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON auth_dispositivos FROM anon, authenticated;

-- A sessão é de um dispositivo ativo com este escopo?
CREATE OR REPLACE FUNCTION app_dispositivo(p_escopo TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM auth_dispositivos WHERE id = auth.uid() AND escopo = p_escopo AND ativo)
$$;
REVOKE ALL ON FUNCTION app_dispositivo(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION app_dispositivo(TEXT) TO authenticated, service_role;

SELECT auth_fechar_tabela('f5', 'public', 'etiq_print_jobs',
                          '((SELECT app_logado()) OR (SELECT app_dispositivo(''impressao'')))');
