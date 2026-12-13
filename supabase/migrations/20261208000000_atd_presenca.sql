-- Presença de atendentes online no Omnichannel
-- Atualizada a cada 30s pelo cliente; expirada automaticamente se > 2min sem heartbeat.

CREATE TABLE IF NOT EXISTS atd_presenca (
  user_id       text    PRIMARY KEY,
  nome          text    NOT NULL,
  avatar_url    text,
  role          text,
  last_seen     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE atd_presenca ENABLE ROW LEVEL SECURITY;

CREATE POLICY "atd_presenca_select" ON atd_presenca FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY "atd_presenca_upsert" ON atd_presenca FOR INSERT TO anon, authenticated WITH CHECK (true);
CREATE POLICY "atd_presenca_update" ON atd_presenca FOR UPDATE TO anon, authenticated USING (true) WITH CHECK (true);
CREATE POLICY "atd_presenca_delete" ON atd_presenca FOR DELETE TO anon, authenticated USING (true);
