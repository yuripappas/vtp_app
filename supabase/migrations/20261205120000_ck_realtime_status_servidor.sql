-- Checklist: Realtime do kv_store de volta + status calculado no servidor.
-- Diagnóstico: docs/checklist/auditoria-2026-12-05.md (P0.1 e P0.2).
--
-- 1. kv_store tinha saído da publicação supabase_realtime (não havia migração que
--    a garantisse). Sem ela, db.subscribeRealtime() não recebe nada e cada aparelho
--    fica com a cópia que carregou ao abrir o app.
-- 2. O status da sessão (pendente / em_andamento / concluido) era calculado só no
--    aparelho, em cima dessa cópia velha, e mandado como patch. Resultado: sessões
--    com todos os itens marcados e status "em_andamento". Agora ck_aplicar_ops
--    recalcula o status de cada sessão que as operações tocaram, com a mesma regra
--    de _ckRecalcStatus (js/checklist.js):
--      alvo = itens obrigatórios do template (ou todos, se nenhum for obrigatório)
--      todos do alvo respondidos → concluido (concluidoEm mantém o já gravado ou vira agora)
--      senão → em_andamento se algum item do template tem resposta, senão pendente;
--              concluidoEm = null

-- ── 1. Realtime ───────────────────────────────────────────────
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_publication_tables
                  WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'kv_store') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.kv_store;
  END IF;
END $$;

-- ── 2. Status da sessão a partir das respostas e do template ──
-- Sem template (excluído do array) a sessão volta como está.
CREATE OR REPLACE FUNCTION ck_status_recalc(p_sess JSONB, p_tmpls JSONB)
RETURNS JSONB
LANGUAGE plpgsql IMMUTABLE
AS $$
DECLARE
  v_tmpl  JSONB;
  v_resp  JSONB := COALESCE(p_sess->'respostas', '{}'::jsonb);
  v_alvo  JSONB;
  v_ok    BOOLEAN;
  v_feitos INT;
BEGIN
  IF jsonb_typeof(v_resp) <> 'object' THEN v_resp := '{}'::jsonb; END IF;

  SELECT t INTO v_tmpl
    FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_tmpls) = 'array' THEN p_tmpls ELSE '[]'::jsonb END) t
   WHERE t->>'id' = p_sess->>'templateId'
   LIMIT 1;
  IF v_tmpl IS NULL OR jsonb_typeof(v_tmpl->'itens') <> 'array' THEN RETURN p_sess; END IF;

  SELECT COALESCE(jsonb_agg(i), '[]'::jsonb) INTO v_alvo
    FROM jsonb_array_elements(v_tmpl->'itens') i
   WHERE (i->>'obrigatorio')::boolean IS TRUE;
  IF jsonb_array_length(v_alvo) = 0 THEN v_alvo := v_tmpl->'itens'; END IF;

  -- resposta "marcada" = existe e não é null/false (no JS: !!respostas[id])
  SELECT bool_and(COALESCE(jsonb_typeof(v_resp->(i->>'id')) NOT IN ('null'), false)
                  AND COALESCE(v_resp->(i->>'id') <> 'false'::jsonb, false))
    INTO v_ok
    FROM jsonb_array_elements(v_alvo) i;

  SELECT count(*) INTO v_feitos
    FROM jsonb_array_elements(v_tmpl->'itens') i
   WHERE jsonb_typeof(v_resp->(i->>'id')) IS NOT NULL
     AND jsonb_typeof(v_resp->(i->>'id')) <> 'null'
     AND v_resp->(i->>'id') <> 'false'::jsonb;

  IF COALESCE(v_ok, false) THEN
    RETURN p_sess || jsonb_build_object(
      'status', 'concluido',
      'concluidoEm', COALESCE(NULLIF(p_sess->'concluidoEm', 'null'::jsonb),
                              to_jsonb(to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))));
  END IF;
  RETURN p_sess || jsonb_build_object(
    'status', CASE WHEN v_feitos > 0 THEN 'em_andamento' ELSE 'pendente' END,
    'concluidoEm', NULL);
END;
$$;

-- ── 3. ck_aplicar_ops com recálculo das sessões tocadas ───────
CREATE OR REPLACE FUNCTION ck_aplicar_ops(p_ops JSONB)
RETURNS JSONB
LANGUAGE plpgsql
AS $$
DECLARE
  v      JSONB;
  op     JSONB;
  idx    INT;
  resp   JSONB;
  tocados TEXT[] := '{}';
  tmpls  JSONB;
BEGIN
  INSERT INTO kv_store (key, value) VALUES ('vtp_ck_sessoes', '[]'::jsonb)
  ON CONFLICT (key) DO NOTHING;

  SELECT value INTO v FROM kv_store WHERE key = 'vtp_ck_sessoes' FOR UPDATE;
  IF v IS NULL OR jsonb_typeof(v) <> 'array' THEN v := '[]'::jsonb; END IF;

  FOR op IN SELECT * FROM jsonb_array_elements(COALESCE(p_ops, '[]'::jsonb)) LOOP
    idx := NULL;

    IF op->>'op' = 'add' THEN
      SELECT (e.i - 1) INTO idx
      FROM jsonb_array_elements(v) WITH ORDINALITY AS e(s, i)
      WHERE e.s->>'id' = op->'sess'->>'id'
         OR (e.s->>'templateId' = op->'sess'->>'templateId'
             AND e.s->>'userId' = op->'sess'->>'userId'
             AND e.s->>'data'   = op->'sess'->>'data')
      LIMIT 1;
      IF idx IS NULL THEN
        v := v || jsonb_build_array(op->'sess');
        tocados := tocados || (op->'sess'->>'id');
      END IF;
      CONTINUE;
    END IF;

    SELECT (e.i - 1) INTO idx
    FROM jsonb_array_elements(v) WITH ORDINALITY AS e(s, i)
    WHERE e.s->>'id' = op->>'id'
    LIMIT 1;
    IF idx IS NULL THEN CONTINUE; END IF;

    IF op->>'op' = 'del' THEN
      v := v - idx;
    ELSIF op->>'op' = 'patch' THEN
      v := jsonb_set(v, ARRAY[idx::text], (v->idx) || COALESCE(op->'fields', '{}'::jsonb));
      tocados := tocados || (op->>'id');
    ELSIF op->>'op' = 'resp' THEN
      resp := v->idx->'respostas';
      IF resp IS NULL OR jsonb_typeof(resp) <> 'object' THEN resp := '{}'::jsonb; END IF;
      IF op->'val' IS NULL OR jsonb_typeof(op->'val') = 'null' THEN
        resp := resp - (op->>'item');
      ELSE
        resp := resp || jsonb_build_object(op->>'item', op->'val');
      END IF;
      v := jsonb_set(v, ARRAY[idx::text, 'respostas'], resp);
      tocados := tocados || (op->>'id');
    END IF;
  END LOOP;

  -- Status sempre a partir do que ficou gravado, não do que o aparelho achava.
  IF array_length(tocados, 1) > 0 THEN
    SELECT value INTO tmpls FROM kv_store WHERE key = 'vtp_ck_templates';
    SELECT COALESCE(jsonb_agg(CASE WHEN e.s->>'id' = ANY (tocados)
                                   THEN ck_status_recalc(e.s, tmpls) ELSE e.s END ORDER BY e.i), '[]'::jsonb)
      INTO v
      FROM jsonb_array_elements(v) WITH ORDINALITY AS e(s, i);
  END IF;

  UPDATE kv_store SET value = v WHERE key = 'vtp_ck_sessoes';
  RETURN v;
END;
$$;

GRANT EXECUTE ON FUNCTION ck_status_recalc(JSONB, JSONB) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION ck_aplicar_ops(JSONB)          TO anon, authenticated;

-- ── 4. Correção única: sessões completas que ficaram sem "concluido" ──
-- Só promove (nunca rebaixa histórico antigo cujo template mudou depois).
-- concluidoEm = hora da última resposta, não a hora desta migração.
DO $$
DECLARE v JSONB; tmpls JSONB;
BEGIN
  SELECT value INTO tmpls FROM kv_store WHERE key = 'vtp_ck_templates';
  SELECT value INTO v FROM kv_store WHERE key = 'vtp_ck_sessoes' FOR UPDATE;
  IF v IS NULL OR jsonb_typeof(v) <> 'array' THEN RETURN; END IF;

  SELECT jsonb_agg(
           CASE WHEN e.s->>'status' IS DISTINCT FROM 'concluido'
                 AND ck_status_recalc(e.s, tmpls)->>'status' = 'concluido'
                THEN e.s || jsonb_build_object(
                       'status', 'concluido',
                       'concluidoEm', COALESCE(
                         (SELECT to_jsonb(max(r.val->>'hora'))
                            FROM jsonb_each(e.s->'respostas') r(k, val)
                           WHERE jsonb_typeof(r.val) = 'object'),
                         ck_status_recalc(e.s, tmpls)->'concluidoEm'))
                ELSE e.s END ORDER BY e.i)
    INTO v
    FROM jsonb_array_elements(v) WITH ORDINALITY AS e(s, i);

  UPDATE kv_store SET value = v WHERE key = 'vtp_ck_sessoes';
END $$;
