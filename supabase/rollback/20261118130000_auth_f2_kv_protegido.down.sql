-- Volta da F2 (20261118130000_auth_f2_kv_protegido.sql): kv_store volta a ser
-- todo aberto para anon, como em 20260524000001/02. Voltar o front junto (o front
-- novo grava vtp_users/vtp_perms pelas RPCs, que continuariam funcionando, mas o
-- login antigo precisa ler vtp_pass_*).
-- Os vtp_reset_tokens apagados não voltam (eram tokens de uso único, de 1 hora).

DROP POLICY IF EXISTS "kv_ler"     ON kv_store;
DROP POLICY IF EXISTS "kv_inserir" ON kv_store;
DROP POLICY IF EXISTS "kv_alterar" ON kv_store;
DROP POLICY IF EXISTS "kv_apagar"  ON kv_store;

CREATE POLICY "anon_read"   ON kv_store FOR SELECT USING (true);
CREATE POLICY "anon_write"  ON kv_store FOR INSERT WITH CHECK (true);
CREATE POLICY "anon_update" ON kv_store FOR UPDATE USING (true);
CREATE POLICY "anon_delete" ON kv_store FOR DELETE USING (true);

DROP FUNCTION IF EXISTS usuario_meu_perfil_salvar(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS perfis_salvar(JSONB);
DROP FUNCTION IF EXISTS usuarios_salvar(JSONB);
DROP FUNCTION IF EXISTS kv_chave_protegida(TEXT);
DROP FUNCTION IF EXISTS kv_chave_secreta(TEXT);
