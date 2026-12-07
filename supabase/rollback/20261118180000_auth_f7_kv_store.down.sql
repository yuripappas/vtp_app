-- Volta da F7 (20261118180000_auth_f7_kv_store.sql): kv_store volta às policies da F2
-- (anon lê tudo menos os segredos; vtp_users/vtp_perms só por RPC). Rodar depois da volta da F8.

SELECT auth_reabrir_fase('f7');
