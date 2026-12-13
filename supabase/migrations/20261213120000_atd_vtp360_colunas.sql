-- VTP360 AI — colunas de suporte na atd_conversas
-- rascunho_pedido: pedido sendo montado na conversa (antes de confirmar)
-- motivo_crise:    razão da escalada humana (alimentado pela IA)

ALTER TABLE atd_conversas
  ADD COLUMN IF NOT EXISTS rascunho_pedido JSONB,
  ADD COLUMN IF NOT EXISTS motivo_crise    TEXT;

-- bot_ativo e precisa_humano já existem; garante humano_solicitado_em
ALTER TABLE atd_conversas
  ADD COLUMN IF NOT EXISTS humano_solicitado_em TIMESTAMPTZ;
