-- VTP360 Monitor — cron a cada 2 minutos no horário de operação (18h–23h30, ter–dom)
-- Usa pg_cron (já habilitado no projeto, ver migration do cw-sync)

SELECT cron.schedule(
  'vtp360-monitor',
  '*/2 18-23 * * 0,2,3,4,5,6',  -- a cada 2min, das 18h às 23h, dom+ter a sab
  $$
  SELECT net.http_post(
    url     := current_setting('app.supabase_url') || '/functions/v1/vtp360-monitor',
    headers := jsonb_build_object(
      'Content-Type',  'application/json',
      'Authorization', 'Bearer ' || current_setting('app.service_role_key')
    ),
    body    := '{}'::jsonb
  );
  $$
);
