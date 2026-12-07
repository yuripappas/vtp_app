-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — D+14: fim da convivência com as senhas antigas
-- ══════════════════════════════════════════════════════════════
-- Rodar 14 dias depois do deploy do login novo (docs/auth-supabase-plano.md, seção 1),
-- junto com o secret AUTH_MIGRACAO_ATE já vencido na Edge Function auth-entrar.
-- Quem não entrou até aqui recebe do gerente uma senha provisória
-- (Configurações → Usuários → Nova senha provisória).

-- 1. Quem ainda não migrou (conferir antes de apagar)
SELECT u->>'id' AS id, u->>'name' AS nome, u->>'email' AS email
  FROM kv_store k, jsonb_array_elements(k.value) u
 WHERE k.key = 'vtp_users' AND coalesce(u->>'active', 'true') <> 'false'
   AND NOT EXISTS (SELECT 1 FROM profiles p WHERE p.vtp_user_id = u->>'id')
 ORDER BY 2;

-- 2. Apaga os hashes antigos que sobraram (irreversível)
-- DELETE FROM kv_store WHERE key LIKE 'vtp\_pass\_%';
