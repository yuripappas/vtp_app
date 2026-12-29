-- Proteção do kv_store (29/12/2026)
-- Um computador com a lista de usuários de 15/12 aberta gravou a lista inteira
-- por cima da atual e apagou 4 usuários (Maria Clara, Treinamento, Eduardo e o
-- nº 23). O app agora junta as mudanças antes de gravar (js/db.js); isto aqui é
-- a segunda trava, no banco, que vale até para um aparelho com o app antigo:
--
--  1. HISTÓRICO: toda gravação guarda a versão anterior, com quem gravou e de
--     qual aparelho (cabeçalhos x-vtp-usuario / x-vtp-aparelho que o app manda).
--     Dá para ver quem fez e voltar qualquer chave. Guarda 60 dias.
--  2. TRAVA: uma gravação que tiraria mais de 1 usuário ou funcionário de uma vez
--     é recusada (excluir pelo app é sempre um de cada vez).

CREATE TABLE IF NOT EXISTS kv_store_hist (
  id             BIGSERIAL PRIMARY KEY,
  key            TEXT NOT NULL,
  valor_anterior JSONB,
  gravado_em     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  gravado_por    TEXT,
  aparelho       TEXT,
  resumo         TEXT
);
CREATE INDEX IF NOT EXISTS kv_store_hist_key_idx ON kv_store_hist (key, gravado_em DESC);
ALTER TABLE kv_store_hist ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon_read_hist" ON kv_store_hist;
CREATE POLICY "anon_read_hist" ON kv_store_hist FOR SELECT USING (true);
-- sem política de escrita: só a função abaixo (SECURITY DEFINER) grava aqui

CREATE OR REPLACE FUNCTION kv_store_proteger()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  h        JSON;
  sumiram  TEXT[];
  quem     TEXT;
  aparelho TEXT;
BEGIN
  IF NEW.value IS NOT DISTINCT FROM OLD.value THEN RETURN NEW; END IF;

  BEGIN h := current_setting('request.headers', true)::json; EXCEPTION WHEN OTHERS THEN h := NULL; END;
  quem     := h ->> 'x-vtp-usuario';
  aparelho := h ->> 'x-vtp-aparelho';

  -- Trava: listas de pessoas não perdem mais de 1 registro numa gravação só
  IF NEW.key IN ('vtp_users', 'vtp_funcionarios')
     AND jsonb_typeof(OLD.value) = 'array' AND jsonb_typeof(NEW.value) = 'array' THEN
    SELECT array_agg(COALESCE(o ->> 'name', o ->> 'nome', o ->> 'id'))
      INTO sumiram
      FROM jsonb_array_elements(OLD.value) o
     WHERE o ? 'id'
       AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.value) x WHERE x -> 'id' = o -> 'id');
    IF COALESCE(array_length(sumiram, 1), 0) > 1 THEN
      RAISE EXCEPTION 'VTP: gravação bloqueada — removeria % registros de % (%)',
        array_length(sumiram, 1), NEW.key, array_to_string(sumiram, ', ');
    END IF;
  END IF;

  -- Histórico (senhas ficam de fora; o log de atividades muda o tempo todo)
  IF OLD.key NOT LIKE 'vtp_pass_%' AND OLD.key NOT IN ('vtp_auditlog', 'vtp_ck_sessoes') THEN
    INSERT INTO kv_store_hist (key, valor_anterior, gravado_por, aparelho, resumo)
    VALUES (OLD.key, OLD.value, quem, aparelho,
            CASE WHEN jsonb_typeof(OLD.value) = 'array' AND jsonb_typeof(NEW.value) = 'array'
                 THEN jsonb_array_length(OLD.value) || ' → ' || jsonb_array_length(NEW.value) || ' itens' END);
    DELETE FROM kv_store_hist WHERE key = OLD.key AND gravado_em < NOW() - INTERVAL '60 days';
  ELSIF OLD.key LIKE 'vtp_pass_%' THEN
    -- da senha guarda só quem trocou e quando, nunca o valor
    INSERT INTO kv_store_hist (key, valor_anterior, gravado_por, aparelho, resumo)
    VALUES (OLD.key, NULL, quem, aparelho, 'senha alterada');
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS kv_store_proteger_trg ON kv_store;
CREATE TRIGGER kv_store_proteger_trg
  BEFORE UPDATE ON kv_store
  FOR EACH ROW EXECUTE FUNCTION kv_store_proteger();
