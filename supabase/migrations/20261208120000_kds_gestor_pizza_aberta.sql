-- KDS — gestor resolve pizza que ficou aberta com outra pessoa (quem deu o play
-- saiu, esqueceu ou não trabalha mais). Nada pode ficar em aberto na operação.
--   assumir  → a pizza passa a ser do gestor, que finaliza a montagem normalmente
--   devolver → volta para a fila, como se ninguém tivesse começado
-- A checagem de gestor é feita no app (mesmo padrão das outras RPCs do KDS).

CREATE OR REPLACE FUNCTION kds_gestor_pizza(p_pizza UUID, p_operador UUID, p_acao TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_acao = 'assumir' THEN
    IF EXISTS (SELECT 1 FROM kds_pizzas WHERE iniciado_por = p_operador AND status = 'em_preparo' AND id <> p_pizza) THEN
      RETURN jsonb_build_object('ok', false, 'motivo', 'ja_montando');
    END IF;
    UPDATE kds_pizzas SET iniciado_por = p_operador, updated_at = NOW()
     WHERE id = p_pizza AND status = 'em_preparo';
  ELSIF p_acao = 'devolver' THEN
    UPDATE kds_pizzas SET status = 'aguardando', iniciado_em = NULL, iniciado_por = NULL, jornada_id = NULL, updated_at = NOW()
     WHERE id = p_pizza AND status = 'em_preparo';
  ELSE
    RETURN jsonb_build_object('ok', false, 'motivo', 'acao_invalida');
  END IF;
  IF FOUND THEN RETURN jsonb_build_object('ok', true); END IF;
  RETURN jsonb_build_object('ok', false, 'motivo', 'indisponivel');
EXCEPTION WHEN unique_violation THEN
  RETURN jsonb_build_object('ok', false, 'motivo', 'ja_montando');
END $$;

GRANT EXECUTE ON FUNCTION kds_gestor_pizza(UUID, UUID, TEXT) TO anon, authenticated;
