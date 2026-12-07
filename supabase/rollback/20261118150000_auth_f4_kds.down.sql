-- Volta da F4 (20261118150000_auth_f4_kds.sql). Rodar depois das voltas de F8 → F5
-- (elas usam auth_reabrir_fase, que esta volta apaga no fim).

-- Tabelas e RPCs do KDS voltam como estavam (policies/grants guardados em auth_fechamento).
SELECT auth_reabrir_fase('f4');

-- kds_entrar_usuario volta a confiar no id mandado pelo tablet (20261028150000_kds_login_usuario.sql).
CREATE OR REPLACE FUNCTION kds_entrar_usuario(p_usuario_id TEXT, p_nome TEXT, p_posto TEXT, p_dispositivo TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_op UUID; v_jornada UUID;
BEGIN
  IF coalesce(trim(p_usuario_id), '') = '' THEN RAISE EXCEPTION 'Usuário não informado'; END IF;

  INSERT INTO kds_operadores (usuario_id, nome, criado_por)
  VALUES (p_usuario_id, coalesce(nullif(trim(p_nome), ''), 'Usuário'), 'app')
  ON CONFLICT (usuario_id) DO UPDATE
    SET nome = coalesce(nullif(trim(EXCLUDED.nome), ''), kds_operadores.nome), ativo = true, updated_at = NOW()
  RETURNING id INTO v_op;

  UPDATE kds_jornadas SET fim = NOW() WHERE operador_id = v_op AND fim IS NULL;
  INSERT INTO kds_jornadas (operador_id, posto, dispositivo) VALUES (v_op, p_posto, p_dispositivo)
  RETURNING id INTO v_jornada;
  RETURN jsonb_build_object('operador_id', v_op, 'jornada_id', v_jornada);
END $$;
REVOKE ALL ON FUNCTION kds_entrar_usuario(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION kds_entrar_usuario(TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;

-- Ferramenta de fechamento: só apaga se nenhuma outra fase ficou fechada.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM auth_fechamento) THEN
    RAISE NOTICE 'auth_fechamento ainda tem fases fechadas (%); ferramenta mantida.',
      (SELECT string_agg(DISTINCT fase, ', ') FROM auth_fechamento);
  ELSE
    DROP FUNCTION auth_reabrir_fase(TEXT);
    DROP FUNCTION auth_fechar_funcao(TEXT, REGPROCEDURE);
    DROP FUNCTION auth_fechar_tabela(TEXT, TEXT, TEXT, TEXT, BOOLEAN, TEXT[]);
    DROP TABLE auth_fechamento;
    DROP FUNCTION app_logado();
  END IF;
END $$;
