-- Estoque em terceiro (Gráfica) — entregas para a loja
--
-- Saldo único (dez/2026): a loja tem um saldo só por insumo; o que fica
-- guardado no fornecedor (caixas na Gráfica) é um estoque à parte.
--  • est_entregas / est_entrega_itens: "Solicitar entrega" pede à gráfica parte
--    do que já foi comprado; a chegada é conferida no Recebimento. Ao confirmar,
--    cada item recebido vira est_movimentacoes tipo 'transferencia' da gráfica
--    (local_origem) para a loja (local_destino 'loja'), ref_tipo 'entrega',
--    ref_id = est_entrega_itens.id. No CMV ela conta como compra da loja.

CREATE TABLE IF NOT EXISTS est_entregas (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero           BIGINT GENERATED ALWAYS AS IDENTITY,
  local_terceiro   TEXT NOT NULL,
  status           TEXT NOT NULL DEFAULT 'solicitada' CHECK (status IN ('solicitada','recebida','cancelada')),
  previsao         DATE,
  obs              TEXT,
  recebido_em      TIMESTAMPTZ,
  recebido_por     TEXT,
  divergencias     JSONB,
  cancelado_motivo TEXT,
  criado_por       TEXT,
  atualizado_por   TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS est_entregas_status_idx ON est_entregas (status, created_at DESC);

CREATE TABLE IF NOT EXISTS est_entrega_itens (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entrega_id      UUID NOT NULL REFERENCES est_entregas(id) ON DELETE RESTRICT,
  item_id         INTEGER NOT NULL,
  item_nome       TEXT NOT NULL,
  unidade         TEXT,
  qtd_solicitada  NUMERIC(14,4) NOT NULL,
  qtd_recebida    NUMERIC(14,4),
  custo_unit      NUMERIC(14,4),
  obs             TEXT,
  criado_por      TEXT,
  atualizado_por  TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS est_entrega_itens_ent_idx ON est_entrega_itens (entrega_id);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['est_entregas','est_entrega_itens'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_touch ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION est_touch_updated_at()', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I_log ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_log AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION est_registrar_log()', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I_nodelete ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_nodelete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION est_bloquear_delete()', t, t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS "anon_read_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "anon_read_%s" ON %I FOR SELECT USING (true)', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "anon_insert_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "anon_insert_%s" ON %I FOR INSERT WITH CHECK (true)', t, t);
    EXECUTE format('DROP POLICY IF EXISTS "anon_update_%s" ON %I', t, t);
    EXECUTE format('CREATE POLICY "anon_update_%s" ON %I FOR UPDATE USING (true)', t, t);
  END LOOP;
END $$;
