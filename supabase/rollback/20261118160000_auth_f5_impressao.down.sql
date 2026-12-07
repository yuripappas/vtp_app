-- Volta da F5 (20261118160000_auth_f5_impressao.sql): etiq_print_jobs volta aberta para anon.
-- Rodar depois das voltas de F8 → F6. A conta do dispositivo no Auth não é apagada
-- (o agente novo continua funcionando com ela; o antigo, com a anon key, também volta a funcionar).

SELECT auth_reabrir_fase('f5');
DROP FUNCTION IF EXISTS app_dispositivo(TEXT);
DROP TABLE IF EXISTS auth_dispositivos;
