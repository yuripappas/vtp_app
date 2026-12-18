-- VTP360 Monitor em modo teste: registra o que enviaria, sem escrever a clientes.

create table if not exists public.vtp360_monitor_log (
  id               bigint generated always as identity primary key,
  criado_em        timestamptz not null default now(),
  pedido_id        bigint not null,
  display_id       integer,
  modo             text not null check (modo in ('teste','enviar')),
  acao             text not null check (acao in ('demora','crise')),
  order_type       text,
  sales_channel    text,
  status_pedido    text,
  prazo            timestamptz,
  minutos_faltando integer,
  texto            text,
  tem_conversa     boolean not null default false,
  bot_atende       boolean not null default false,
  unique (pedido_id, acao, modo)
);
-- Tem nome de cliente: só a função (service role) lê e grava.
alter table public.vtp360_monitor_log enable row level security;
revoke all on public.vtp360_monitor_log from anon, authenticated;

-- O agendamento antigo dependia de app.supabase_url, que não existe no projeto
-- (falhou em todas as execuções), e o horário estava em UTC. Mesmo padrão e
-- mesma janela do cw-sync-job: 17h à 0h59 de Brasília.
do $$ begin perform cron.unschedule('vtp360-monitor'); exception when others then null; end $$;
select cron.schedule(
  'vtp360-monitor',
  '*/2 20-23,0-3 * * *',
  $$
  select net.http_post(
    url     := 'https://wdfecydgdzwwxxrncdqx.supabase.co/functions/v1/vtp360-monitor',
    headers := jsonb_build_object(
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6IndkZmVjeWRnZHp3d3h4cm5jZHF4Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzk1ODAwOTUsImV4cCI6MjA5NTE1NjA5NX0.sVVljppHf0g7zU-kCuvGxxw67wqAFlVVGRpqjgUBaEA',
      'Content-Type', 'application/json'
    ),
    body    := '{}'::jsonb,
    timeout_milliseconds := 30000
  );
  $$
);
