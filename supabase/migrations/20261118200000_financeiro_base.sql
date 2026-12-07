-- ══════════════════════════════════════════════════════════════
-- Financeiro — base (tabelas, views, acesso e RPCs do corte)
-- Gerado a partir de replica/cardapioweb-financeiro/schema.sql + RPCs.
-- DEPENDE das migrations de Auth F1 (app_exigir_usuario, app_pode).
-- Aplicar DEPOIS de 20261118120000_auth_f1_profiles.sql.
-- ══════════════════════════════════════════════════════════════
-- ══════════════════════════════════════════════════════════════
-- ══════════════════════════════════════════════════════════════

-- ── Contas financeiras (S14) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS fin_contas (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome               TEXT NOT NULL,
  tipo               TEXT NOT NULL CHECK (tipo IN ('corrente','poupanca','investimento','dinheiro','outro')),
  banco              TEXT,
  saldo_inicial      NUMERIC(14,2) NOT NULL DEFAULT 0,
  data_saldo_inicial DATE NOT NULL,
  padrao             BOOLEAN NOT NULL DEFAULT false,
  ativa              BOOLEAN NOT NULL DEFAULT true,
  ordem              INTEGER NOT NULL DEFAULT 0,
  criado_por         TEXT NOT NULL,
  atualizado_por     TEXT,
  excluido_em        TIMESTAMPTZ,
  excluido_por       TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_contas_padrao_unica ON fin_contas ((true)) WHERE padrao AND excluido_em IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fin_contas_nome ON fin_contas (lower(nome)) WHERE excluido_em IS NULL;

-- ── Plano de contas (S15/S16) ────────────────────────────────
-- Árvore de até 3 níveis. O código DRE ("4.0.05.01.") fica no nome, como no original.
-- cat_insumo liga uma subcategoria de CMV à categoria de insumo (fonte única), para
-- a compra virar conta a pagar já rateada (Laticínios → 3.01.03. Laticínios).
CREATE TABLE IF NOT EXISTS fin_categorias (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo           TEXT NOT NULL CHECK (tipo IN ('receita','despesa')),
  nome           TEXT NOT NULL,
  parent_id      UUID REFERENCES fin_categorias(id) ON DELETE RESTRICT,
  nivel          SMALLINT NOT NULL DEFAULT 1 CHECK (nivel BETWEEN 1 AND 3),   -- mantido por trigger
  cor            TEXT,                                                        -- herda do pai se null
  ordem          INTEGER NOT NULL DEFAULT 0,
  cat_insumo     TEXT,                                                        -- chave em vtp_emp_cat_insumo
  ativa          BOOLEAN NOT NULL DEFAULT true,
  criado_por     TEXT NOT NULL,
  atualizado_por TEXT,
  excluido_em    TIMESTAMPTZ,
  excluido_por   TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS fin_categorias_parent ON fin_categorias (parent_id);
CREATE UNIQUE INDEX IF NOT EXISTS fin_categorias_insumo ON fin_categorias (cat_insumo) WHERE cat_insumo IS NOT NULL AND excluido_em IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS fin_categorias_nome ON fin_categorias (tipo, coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(nome)) WHERE excluido_em IS NULL;

-- Filho tem o mesmo tipo do pai e no máximo 3 níveis
CREATE OR REPLACE FUNCTION fin_categorias_arvore() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE p fin_categorias;
BEGIN
  IF NEW.parent_id IS NULL THEN NEW.nivel := 1; RETURN NEW; END IF;
  IF NEW.parent_id = NEW.id THEN RAISE EXCEPTION 'Categoria não pode ser pai de si mesma'; END IF;
  SELECT * INTO p FROM fin_categorias WHERE id = NEW.parent_id;
  IF p.tipo <> NEW.tipo THEN RAISE EXCEPTION 'Subcategoria precisa ser do mesmo tipo da categoria pai'; END IF;
  IF p.nivel >= 3 THEN RAISE EXCEPTION 'Máximo de 3 níveis'; END IF;
  NEW.nivel := p.nivel + 1;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fin_categorias_arvore ON fin_categorias;
CREATE TRIGGER fin_categorias_arvore BEFORE INSERT OR UPDATE OF parent_id, tipo ON fin_categorias
  FOR EACH ROW EXECUTE FUNCTION fin_categorias_arvore();

-- ── Centros de custo (S17) ───────────────────────────────────
CREATE TABLE IF NOT EXISTS fin_centros_custo (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome           TEXT NOT NULL,
  ativo          BOOLEAN NOT NULL DEFAULT true,
  criado_por     TEXT NOT NULL,
  atualizado_por TEXT,
  excluido_em    TIMESTAMPTZ,
  excluido_por   TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_centros_nome ON fin_centros_custo (lower(nome)) WHERE excluido_em IS NULL;

-- ── Formas de pagamento do financeiro (S19a) ─────────────────
CREATE TABLE IF NOT EXISTS fin_formas_pagamento (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nome           TEXT NOT NULL,
  ativa          BOOLEAN NOT NULL DEFAULT true,
  criado_por     TEXT NOT NULL,
  atualizado_por TEXT,
  excluido_em    TIMESTAMPTZ,
  excluido_por   TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_formas_nome ON fin_formas_pagamento (lower(nome)) WHERE excluido_em IS NULL;

-- ── Destino do dinheiro das vendas (S19b) ────────────────────
-- Só o "para qual conta vai". Taxa % / fixa e prazo NÃO são duplicados aqui:
-- vêm da configuração de canais/formas que vendas-canais.js já usa (fonte única).
-- origem_chave: 'canal:ifood' | 'canal:99food' | 'metodo:pix_auto' | 'metodo:online_credit_card' | 'metodo:money' ...
CREATE TABLE IF NOT EXISTS fin_destinos_venda (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  origem_chave   TEXT NOT NULL UNIQUE,
  conta_id       UUID REFERENCES fin_contas(id) ON DELETE RESTRICT,   -- null = não gera receita
  categoria_id   UUID REFERENCES fin_categorias(id) ON DELETE RESTRICT, -- default "Receitas de vendas"
  categoria_taxa_id UUID REFERENCES fin_categorias(id) ON DELETE RESTRICT, -- default "Taxas de cartões / Pix"
  ativo          BOOLEAN NOT NULL DEFAULT true,
  atualizado_por TEXT,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Séries: parcelado / recorrente (F03/F04) ─────────────────
CREATE TABLE IF NOT EXISTS fin_series (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo           TEXT NOT NULL CHECK (tipo IN ('parcelado','recorrente')),
  frequencia     TEXT NOT NULL CHECK (frequencia IN ('diaria','semanal','quinzenal','mensal','bimestral','trimestral','semestral','anual')),
  quantidade     INTEGER NOT NULL CHECK (quantidade BETWEEN 2 AND 360),
  inicio         DATE NOT NULL,           -- 1º vencimento
  criado_por     TEXT NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ── Lançamentos (S01–S05) ────────────────────────────────────
CREATE TABLE IF NOT EXISTS fin_lancamentos (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tipo               TEXT NOT NULL CHECK (tipo IN ('despesa','receita')),
  descricao          TEXT NOT NULL,
  valor              NUMERIC(14,2) NOT NULL CHECK (valor > 0),          -- valor base, sempre positivo
  conta_id           UUID NOT NULL REFERENCES fin_contas(id) ON DELETE RESTRICT,
  vencimento         DATE NOT NULL,
  competencia        DATE NOT NULL,                                     -- default = vencimento (RPC)
  -- favorecido: referência a cadastro de outro módulo + nome congelado
  favorecido_tipo    TEXT CHECK (favorecido_tipo IN ('fornecedor','funcionario','terceirizado','outro')),
  favorecido_id      TEXT,                                              -- id em vtp_suppliers/vtp_funcionarios...
  favorecido_nome    TEXT,
  forma_pagamento_id UUID REFERENCES fin_formas_pagamento(id) ON DELETE RESTRICT,
  -- baixa
  pago_em            DATE,                                              -- null = em aberto
  juros              NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (juros >= 0),
  multa              NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (multa >= 0),
  desconto           NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (desconto >= 0),
  taxas              NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (taxas >= 0), -- só receita (cartão, marketplace)
  valor_total        NUMERIC(14,2) GENERATED ALWAYS AS (valor + juros + multa - desconto - taxas) STORED,
  -- série
  serie_id           UUID REFERENCES fin_series(id) ON DELETE RESTRICT,
  ocorrencia         INTEGER,                                           -- 1..quantidade
  -- origem e idempotência
  origem             TEXT NOT NULL DEFAULT 'manual'
                     CHECK (origem IN ('manual','importacao','compra','repasse','venda_dia')),
  origem_ref         TEXT,                                              -- 'repasse:<uuid>' | 'venda:2026-11-18:pix_auto' | 'compra:<uuid>'
  editado_manual     BOOLEAN NOT NULL DEFAULT false,                    -- sync automático não sobrescreve
  obs                TEXT,
  anexos             JSONB NOT NULL DEFAULT '[]',                       -- [{path, nome, tamanho}] no bucket fin-anexos
  criado_por         TEXT NOT NULL,
  atualizado_por     TEXT,
  excluido_em        TIMESTAMPTZ,
  excluido_por       TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fin_lanc_taxas_so_receita CHECK (tipo = 'receita' OR taxas = 0),
  CONSTRAINT fin_lanc_total_nao_negativo CHECK (valor + juros + multa - desconto - taxas >= 0),
  CONSTRAINT fin_lanc_serie_ocorrencia CHECK ((serie_id IS NULL) = (ocorrencia IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS fin_lanc_origem_ref ON fin_lancamentos (origem_ref) WHERE origem_ref IS NOT NULL AND excluido_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_lanc_vencimento  ON fin_lancamentos (vencimento)  WHERE excluido_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_lanc_competencia ON fin_lancamentos (competencia) WHERE excluido_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_lanc_pago_em     ON fin_lancamentos (pago_em)     WHERE excluido_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_lanc_conta       ON fin_lancamentos (conta_id);
CREATE INDEX IF NOT EXISTS fin_lanc_serie       ON fin_lancamentos (serie_id, ocorrencia);
CREATE INDEX IF NOT EXISTS fin_lanc_favorecido  ON fin_lancamentos (favorecido_tipo, favorecido_id);
CREATE INDEX IF NOT EXISTS fin_lanc_forma       ON fin_lancamentos (forma_pagamento_id);
CREATE INDEX IF NOT EXISTS fin_lanc_busca       ON fin_lancamentos USING gin (to_tsvector('portuguese', descricao || ' ' || coalesce(favorecido_nome, '')));

-- ── Rateio por categoria/centro (S04 "+ Adicionar categoria") ──
CREATE TABLE IF NOT EXISTS fin_rateios (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  lancamento_id   UUID NOT NULL REFERENCES fin_lancamentos(id) ON DELETE CASCADE,
  categoria_id    UUID NOT NULL REFERENCES fin_categorias(id) ON DELETE RESTRICT,
  centro_custo_id UUID REFERENCES fin_centros_custo(id) ON DELETE RESTRICT,
  valor           NUMERIC(14,2) NOT NULL CHECK (valor > 0),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS fin_rateios_lanc   ON fin_rateios (lancamento_id);
CREATE INDEX IF NOT EXISTS fin_rateios_cat    ON fin_rateios (categoria_id);
CREATE INDEX IF NOT EXISTS fin_rateios_centro ON fin_rateios (centro_custo_id);

-- Soma do rateio = valor base, e categoria do mesmo tipo do lançamento.
-- Exceção: receita de venda tem 1 linha de receita (valor) e a taxa vai em "taxas";
-- a análise de recebimentos lê a taxa pela categoria_taxa_id do destino.
CREATE OR REPLACE FUNCTION fin_checar_rateio() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE v_id UUID; l fin_lancamentos; s NUMERIC; n_tipo INTEGER;
BEGIN
  IF TG_TABLE_NAME = 'fin_rateios' THEN
    v_id := CASE WHEN TG_OP = 'DELETE' THEN OLD.lancamento_id ELSE NEW.lancamento_id END;
  ELSE
    v_id := NEW.id;
  END IF;
  SELECT * INTO l FROM fin_lancamentos WHERE id = v_id;
  IF NOT FOUND OR l.excluido_em IS NOT NULL THEN RETURN NULL; END IF;
  SELECT coalesce(sum(r.valor), 0), count(*) FILTER (WHERE c.tipo <> l.tipo)
    INTO s, n_tipo
    FROM fin_rateios r JOIN fin_categorias c ON c.id = r.categoria_id
   WHERE r.lancamento_id = v_id;
  IF s <> l.valor THEN RAISE EXCEPTION 'Rateio (%) diferente do valor do lançamento (%)', s, l.valor; END IF;
  IF n_tipo > 0 THEN RAISE EXCEPTION 'Categoria de % em lançamento de %', CASE l.tipo WHEN 'receita' THEN 'despesa' ELSE 'receita' END, l.tipo; END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS fin_rateios_checar ON fin_rateios;
CREATE CONSTRAINT TRIGGER fin_rateios_checar AFTER INSERT OR UPDATE OR DELETE ON fin_rateios
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_checar_rateio();
DROP TRIGGER IF EXISTS fin_lanc_checar_rateio ON fin_lancamentos;
CREATE CONSTRAINT TRIGGER fin_lanc_checar_rateio AFTER INSERT OR UPDATE OF valor, tipo ON fin_lancamentos
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION fin_checar_rateio();

-- ── Transferências (S06) ─────────────────────────────────────
CREATE TABLE IF NOT EXISTS fin_transferencias (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  data             DATE NOT NULL,
  valor            NUMERIC(14,2) NOT NULL CHECK (valor > 0),
  conta_origem_id  UUID NOT NULL REFERENCES fin_contas(id) ON DELETE RESTRICT,
  conta_destino_id UUID NOT NULL REFERENCES fin_contas(id) ON DELETE RESTRICT,
  descricao        TEXT NOT NULL,
  obs              TEXT,
  origem_ref       TEXT,                    -- ex.: 'repasse:<uuid>' quando o iFood Pago transfere p/ banco
  criado_por       TEXT NOT NULL,
  atualizado_por   TEXT,
  excluido_em      TIMESTAMPTZ,
  excluido_por     TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT fin_transf_contas_diferentes CHECK (conta_origem_id <> conta_destino_id)
);
CREATE INDEX IF NOT EXISTS fin_transf_data    ON fin_transferencias (data) WHERE excluido_em IS NULL;
CREATE INDEX IF NOT EXISTS fin_transf_origem  ON fin_transferencias (conta_origem_id);
CREATE INDEX IF NOT EXISTS fin_transf_destino ON fin_transferencias (conta_destino_id);
CREATE UNIQUE INDEX IF NOT EXISTS fin_transf_origem_ref ON fin_transferencias (origem_ref) WHERE origem_ref IS NOT NULL AND excluido_em IS NULL;

-- ══════════════════════════════════════════════════════════════
-- Views (usadas só dentro das RPCs; sem grant para anon)
-- ══════════════════════════════════════════════════════════════

-- Hoje no fuso da loja (Maceió, sem horário de verão). Nunca CURRENT_DATE (UTC).
CREATE OR REPLACE FUNCTION fin_hoje() RETURNS DATE
LANGUAGE sql STABLE AS $$ SELECT (now() AT TIME ZONE 'America/Maceio')::date $$;

CREATE OR REPLACE VIEW fin_v_lancamentos AS
SELECT l.*,
       CASE WHEN l.pago_em IS NOT NULL      THEN 'pago'
            WHEN l.vencimento <  fin_hoje() THEN 'vencido'
            WHEN l.vencimento =  fin_hoje() THEN 'vence_hoje'
            ELSE 'a_vencer' END            AS status,
       CASE l.tipo WHEN 'despesa' THEN -1 ELSE 1 END AS sinal
  FROM fin_lancamentos l
 WHERE l.excluido_em IS NULL;

-- Saldo realizado por conta = inicial + baixas (a partir da data do saldo inicial) ± transferências
CREATE OR REPLACE VIEW fin_v_saldos AS
SELECT c.id AS conta_id, c.nome,
       c.saldo_inicial
     + coalesce((SELECT sum(CASE l.tipo WHEN 'receita' THEN l.valor_total ELSE -l.valor_total END)
                   FROM fin_lancamentos l
                  WHERE l.conta_id = c.id AND l.excluido_em IS NULL
                    AND l.pago_em IS NOT NULL AND l.pago_em >= c.data_saldo_inicial), 0)
     + coalesce((SELECT sum(t.valor) FROM fin_transferencias t
                  WHERE t.conta_destino_id = c.id AND t.excluido_em IS NULL AND t.data >= c.data_saldo_inicial), 0)
     - coalesce((SELECT sum(t.valor) FROM fin_transferencias t
                  WHERE t.conta_origem_id = c.id AND t.excluido_em IS NULL AND t.data >= c.data_saldo_inicial), 0)
       AS saldo
  FROM fin_contas c
 WHERE c.excluido_em IS NULL;

-- ══════════════════════════════════════════════════════════════
-- Acesso
-- ══════════════════════════════════════════════════════════════

-- Permissões por aba, no mesmo formato da Gestão (perms individuais do usuário em vtp_users
-- substituem as do perfil em vtp_perms[role]); gerente sempre pode. Regra em app_pode()
-- (migration 20261118120000_auth_f1_profiles.sql), que identifica o usuário pelo JWT:
--   'Financeiro: Lançamentos' · 'Financeiro: Fluxo de caixa' · 'Financeiro: Análises' · 'Financeiro: Configurações'
-- Depende das migrations auth_f1/f2 aplicadas antes deste schema.
CREATE OR REPLACE FUNCTION fin_pode(p_aba TEXT) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT app_pode('Financeiro: ' || p_aba)
$$;

-- Devolve o vtp_user_id de quem chama (para os campos *_por), ou para tudo.
CREATE OR REPLACE FUNCTION fin_exigir(p_aba TEXT) RETURNS TEXT
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid TEXT := app_exigir_usuario();
BEGIN
  IF NOT fin_pode(p_aba) THEN RAISE EXCEPTION 'Sem permissão no Financeiro (%)', p_aba; END IF;
  RETURN v_uid;
END $$;

REVOKE ALL ON FUNCTION fin_pode(TEXT), fin_exigir(TEXT) FROM PUBLIC, anon, authenticated;

-- ── Triggers padrão do app + RLS fechado ──
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['fin_contas','fin_categorias','fin_centros_custo','fin_formas_pagamento',
                           'fin_destinos_venda','fin_series','fin_lancamentos','fin_transferencias'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_touch ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_touch BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION est_touch_updated_at()', t, t);
    EXECUTE format('DROP TRIGGER IF EXISTS %I_log ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_log AFTER INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION est_registrar_log()', t, t);
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON %I FROM anon, authenticated', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['fin_contas','fin_categorias','fin_centros_custo','fin_formas_pagamento',
                           'fin_lancamentos','fin_transferencias'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS %I_nodelete ON %I', t, t);
    EXECUTE format('CREATE TRIGGER %I_nodelete BEFORE DELETE ON %I FOR EACH ROW EXECUTE FUNCTION est_bloquear_delete()', t, t);
  END LOOP;
  ALTER TABLE fin_rateios ENABLE ROW LEVEL SECURITY;          -- rateio é regravado inteiro pela RPC (delete permitido)
  REVOKE ALL ON fin_rateios FROM anon, authenticated;
  REVOKE ALL ON fin_v_lancamentos, fin_v_saldos FROM anon, authenticated;
END $$;

-- Anexos: bucket privado; upload e URL assinada via RPC/Edge Function que confere fin_pode.
INSERT INTO storage.buckets (id, name, public) VALUES ('fin-anexos', 'fin-anexos', false)
ON CONFLICT (id) DO NOTHING;


-- ══════════════════════════════════════════════════════════════
-- RPCs — escopo do corte (configurações, lançamentos, séries, transferência,
-- importação, fluxo de caixa). Todas exigem sessão do Supabase Auth.
-- ══════════════════════════════════════════════════════════════

-- ── Helpers ──────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION fin_txt(p JSONB, k TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE AS $$ SELECT nullif(trim(p->>k), '') $$;

CREATE OR REPLACE FUNCTION fin_num(p JSONB, k TEXT) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE AS $$ SELECT coalesce(nullif(trim(p->>k), '')::numeric, 0) $$;

CREATE OR REPLACE FUNCTION fin_uuid(p JSONB, k TEXT) RETURNS UUID
LANGUAGE sql IMMUTABLE AS $$ SELECT nullif(trim(p->>k), '')::uuid $$;

CREATE OR REPLACE FUNCTION fin_dt(p JSONB, k TEXT) RETURNS DATE
LANGUAGE sql IMMUTABLE AS $$ SELECT nullif(trim(p->>k), '')::date $$;

-- n-ésima data da série (n começa em 0)
CREATE OR REPLACE FUNCTION fin_data_serie(p_inicio DATE, p_freq TEXT, p_n INTEGER) RETURNS DATE
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_freq
    WHEN 'diaria'     THEN p_inicio + p_n
    WHEN 'semanal'    THEN p_inicio + 7 * p_n
    WHEN 'quinzenal'  THEN p_inicio + 15 * p_n
    WHEN 'mensal'     THEN (p_inicio + make_interval(months => p_n))::date
    WHEN 'bimestral'  THEN (p_inicio + make_interval(months => 2 * p_n))::date
    WHEN 'trimestral' THEN (p_inicio + make_interval(months => 3 * p_n))::date
    WHEN 'semestral'  THEN (p_inicio + make_interval(months => 6 * p_n))::date
    WHEN 'anual'      THEN (p_inicio + make_interval(years => p_n))::date
  END
$$;

-- data de referência do lançamento conforme o regime
CREATE OR REPLACE FUNCTION fin_data_ref(p_venc DATE, p_comp DATE, p_pago DATE, p_regime TEXT) RETURNS DATE
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_regime = 'competencia' THEN p_comp ELSE coalesce(p_pago, p_venc) END
$$;

-- grava os rateios de um lançamento (substitui os existentes)
CREATE OR REPLACE FUNCTION fin_gravar_rateios(p_lanc UUID, p_rateios JSONB) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r JSONB;
BEGIN
  DELETE FROM fin_rateios WHERE lancamento_id = p_lanc;
  IF p_rateios IS NULL OR jsonb_typeof(p_rateios) <> 'array' OR jsonb_array_length(p_rateios) = 0 THEN
    RAISE EXCEPTION 'Informe ao menos uma categoria';
  END IF;
  FOR r IN SELECT * FROM jsonb_array_elements(p_rateios) LOOP
    IF fin_uuid(r, 'categoria_id') IS NULL THEN RAISE EXCEPTION 'Categoria obrigatória em todas as linhas'; END IF;
    INSERT INTO fin_rateios (lancamento_id, categoria_id, centro_custo_id, valor)
    VALUES (p_lanc, fin_uuid(r, 'categoria_id'), fin_uuid(r, 'centro_custo_id'), fin_num(r, 'valor'));
  END LOOP;
END $$;

-- ══════════════════════════════════════════════════════════════
-- Configurações
-- ══════════════════════════════════════════════════════════════

CREATE OR REPLACE FUNCTION fin_config_listar() RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- quem lança precisa ver contas/categorias; só Configurações edita
  IF NOT (fin_pode('Lançamentos') OR fin_pode('Configurações') OR fin_pode('Fluxo de caixa') OR fin_pode('Análises')) THEN
    PERFORM fin_exigir('Lançamentos');
  END IF;
  RETURN jsonb_build_object(
    'contas', coalesce((SELECT jsonb_agg(to_jsonb(c) || jsonb_build_object('saldo', s.saldo) ORDER BY c.ordem, c.nome)
                          FROM fin_contas c JOIN fin_v_saldos s ON s.conta_id = c.id
                         WHERE c.excluido_em IS NULL), '[]'),
    'categorias', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.tipo, c.ordem, c.nome)
                              FROM fin_categorias c WHERE c.excluido_em IS NULL), '[]'),
    'centros', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.nome)
                           FROM fin_centros_custo c WHERE c.excluido_em IS NULL), '[]'),
    'formas', coalesce((SELECT jsonb_agg(to_jsonb(f) ORDER BY f.created_at)
                          FROM fin_formas_pagamento f WHERE f.excluido_em IS NULL), '[]'),
    'destinos', coalesce((SELECT jsonb_agg(to_jsonb(d)) FROM fin_destinos_venda d), '[]'),
    'pode', jsonb_build_object(
      'lancamentos', fin_pode('Lançamentos'), 'fluxo', fin_pode('Fluxo de caixa'),
      'analises', fin_pode('Análises'), 'configuracoes', fin_pode('Configurações'))
  );
END $$;

-- p_dados: {id?, nome, tipo, banco, saldo_inicial, data_saldo_inicial, padrao, ativa,
--           saldo_atual_alvo?}  ← se vier, recalcula o saldo_inicial para o saldo atual bater
CREATE OR REPLACE FUNCTION fin_conta_salvar(p_dados JSONB) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Configurações'); v_id UUID := fin_uuid(p_dados, 'id'); v_mov NUMERIC;
BEGIN
  IF fin_txt(p_dados, 'nome') IS NULL THEN RAISE EXCEPTION 'Informe o nome da conta'; END IF;
  IF coalesce((p_dados->>'padrao')::boolean, false) THEN
    UPDATE fin_contas SET padrao = false, atualizado_por = v_u WHERE padrao AND id IS DISTINCT FROM v_id;
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO fin_contas (nome, tipo, banco, saldo_inicial, data_saldo_inicial, padrao, ativa, criado_por)
    VALUES (fin_txt(p_dados, 'nome'), coalesce(fin_txt(p_dados, 'tipo'), 'corrente'), fin_txt(p_dados, 'banco'),
            fin_num(p_dados, 'saldo_inicial'), coalesce(fin_dt(p_dados, 'data_saldo_inicial'), fin_hoje()),
            coalesce((p_dados->>'padrao')::boolean, false), coalesce((p_dados->>'ativa')::boolean, true), v_u)
    RETURNING id INTO v_id;
  ELSE
    UPDATE fin_contas SET nome = fin_txt(p_dados, 'nome'), tipo = coalesce(fin_txt(p_dados, 'tipo'), tipo),
           banco = fin_txt(p_dados, 'banco'), saldo_inicial = fin_num(p_dados, 'saldo_inicial'),
           data_saldo_inicial = coalesce(fin_dt(p_dados, 'data_saldo_inicial'), data_saldo_inicial),
           padrao = coalesce((p_dados->>'padrao')::boolean, padrao), ativa = coalesce((p_dados->>'ativa')::boolean, ativa),
           atualizado_por = v_u
     WHERE id = v_id AND excluido_em IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Conta não encontrada'; END IF;
  END IF;
  IF fin_txt(p_dados, 'saldo_atual_alvo') IS NOT NULL THEN
    SELECT s.saldo - c.saldo_inicial INTO v_mov FROM fin_v_saldos s JOIN fin_contas c ON c.id = s.conta_id WHERE c.id = v_id;
    UPDATE fin_contas SET saldo_inicial = fin_num(p_dados, 'saldo_atual_alvo') - coalesce(v_mov, 0), atualizado_por = v_u WHERE id = v_id;
  END IF;
  RETURN v_id;
END $$;

-- p_dados: {id?, tipo, nome, parent_id?, cor?, ativa?, cat_insumo?}
CREATE OR REPLACE FUNCTION fin_categoria_salvar(p_dados JSONB) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Configurações'); v_id UUID := fin_uuid(p_dados, 'id');
BEGIN
  IF fin_txt(p_dados, 'nome') IS NULL THEN RAISE EXCEPTION 'Informe o nome da categoria'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO fin_categorias (tipo, nome, parent_id, cor, ativa, cat_insumo, ordem, criado_por)
    VALUES (fin_txt(p_dados, 'tipo'), fin_txt(p_dados, 'nome'), fin_uuid(p_dados, 'parent_id'), fin_txt(p_dados, 'cor'),
            coalesce((p_dados->>'ativa')::boolean, true), fin_txt(p_dados, 'cat_insumo'), fin_num(p_dados, 'ordem')::int, v_u)
    RETURNING id INTO v_id;
  ELSE
    UPDATE fin_categorias SET nome = fin_txt(p_dados, 'nome'), parent_id = fin_uuid(p_dados, 'parent_id'),
           cor = fin_txt(p_dados, 'cor'), ativa = coalesce((p_dados->>'ativa')::boolean, ativa),
           cat_insumo = fin_txt(p_dados, 'cat_insumo'), atualizado_por = v_u
     WHERE id = v_id AND excluido_em IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'Categoria não encontrada'; END IF;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION fin_centro_salvar(p_dados JSONB) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Configurações'); v_id UUID := fin_uuid(p_dados, 'id');
BEGIN
  IF fin_txt(p_dados, 'nome') IS NULL THEN RAISE EXCEPTION 'Informe o nome do centro de custo'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO fin_centros_custo (nome, ativo, criado_por)
    VALUES (fin_txt(p_dados, 'nome'), coalesce((p_dados->>'ativo')::boolean, true), v_u) RETURNING id INTO v_id;
  ELSE
    UPDATE fin_centros_custo SET nome = fin_txt(p_dados, 'nome'), ativo = coalesce((p_dados->>'ativo')::boolean, ativo), atualizado_por = v_u
     WHERE id = v_id AND excluido_em IS NULL;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION fin_forma_salvar(p_dados JSONB) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Configurações'); v_id UUID := fin_uuid(p_dados, 'id');
BEGIN
  IF fin_txt(p_dados, 'nome') IS NULL THEN RAISE EXCEPTION 'Informe o nome da forma de pagamento'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO fin_formas_pagamento (nome, ativa, criado_por)
    VALUES (fin_txt(p_dados, 'nome'), coalesce((p_dados->>'ativa')::boolean, true), v_u) RETURNING id INTO v_id;
  ELSE
    UPDATE fin_formas_pagamento SET nome = fin_txt(p_dados, 'nome'), ativa = coalesce((p_dados->>'ativa')::boolean, ativa), atualizado_por = v_u
     WHERE id = v_id AND excluido_em IS NULL;
  END IF;
  RETURN v_id;
END $$;

-- Exclusão lógica; recusa se o cadastro estiver em uso em lançamento ativo (sugere desativar)
CREATE OR REPLACE FUNCTION fin_cadastro_excluir(p_tabela TEXT, p_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Configurações'); v_uso INTEGER;
BEGIN
  IF p_tabela = 'fin_contas' THEN
    SELECT count(*) INTO v_uso FROM fin_lancamentos WHERE conta_id = p_id AND excluido_em IS NULL;
    v_uso := v_uso + (SELECT count(*) FROM fin_transferencias WHERE p_id IN (conta_origem_id, conta_destino_id) AND excluido_em IS NULL);
  ELSIF p_tabela = 'fin_categorias' THEN
    SELECT count(*) INTO v_uso FROM fin_rateios r JOIN fin_lancamentos l ON l.id = r.lancamento_id
     WHERE r.categoria_id = p_id AND l.excluido_em IS NULL;
    v_uso := v_uso + (SELECT count(*) FROM fin_categorias WHERE parent_id = p_id AND excluido_em IS NULL);
  ELSIF p_tabela = 'fin_centros_custo' THEN
    SELECT count(*) INTO v_uso FROM fin_rateios r JOIN fin_lancamentos l ON l.id = r.lancamento_id
     WHERE r.centro_custo_id = p_id AND l.excluido_em IS NULL;
  ELSIF p_tabela = 'fin_formas_pagamento' THEN
    SELECT count(*) INTO v_uso FROM fin_lancamentos WHERE forma_pagamento_id = p_id AND excluido_em IS NULL;
  ELSE
    RAISE EXCEPTION 'Cadastro inválido';
  END IF;
  IF v_uso > 0 THEN RAISE EXCEPTION 'Em uso em % registro(s). Desative em vez de excluir.', v_uso; END IF;
  EXECUTE format('UPDATE %I SET excluido_em = now(), excluido_por = $1 WHERE id = $2', p_tabela) USING v_u, p_id;
END $$;

-- ══════════════════════════════════════════════════════════════
-- Lançamentos
-- ══════════════════════════════════════════════════════════════

-- p_filtro: {aba: pagar|receber|todos, de, ate, regime: caixa|competencia, contas: [uuid], busca,
--            status: [pago|vencido|vence_hoje|a_vencer], categoria_id, centro_id, favorecido_id,
--            origem, tipo_lancamento: unico|parcelado|recorrente, pagina, por_pagina}
CREATE OR REPLACE FUNCTION fin_lancamentos_listar(p_filtro JSONB) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u TEXT := fin_exigir('Lançamentos');
  v_aba TEXT := coalesce(fin_txt(p_filtro, 'aba'), 'pagar');
  v_reg TEXT := coalesce(fin_txt(p_filtro, 'regime'), 'caixa');
  v_de DATE := fin_dt(p_filtro, 'de');
  v_ate DATE := fin_dt(p_filtro, 'ate');
  v_contas UUID[] := CASE WHEN jsonb_typeof(p_filtro->'contas') = 'array' AND jsonb_array_length(p_filtro->'contas') > 0
                          THEN ARRAY(SELECT jsonb_array_elements_text(p_filtro->'contas')::uuid) END;
  v_status TEXT[] := CASE WHEN jsonb_typeof(p_filtro->'status') = 'array' AND jsonb_array_length(p_filtro->'status') > 0
                          THEN ARRAY(SELECT jsonb_array_elements_text(p_filtro->'status')) END;
  v_busca TEXT := fin_txt(p_filtro, 'busca');
  v_cat UUID := fin_uuid(p_filtro, 'categoria_id');
  v_centro UUID := fin_uuid(p_filtro, 'centro_id');
  v_pag INTEGER := greatest(coalesce(nullif(p_filtro->>'pagina', '')::int, 1), 1);
  v_pp INTEGER := least(greatest(coalesce(nullif(p_filtro->>'por_pagina', '')::int, 100), 10), 500);
  v_res JSONB;
BEGIN
  WITH base AS (
    SELECT l.*, fin_data_ref(l.vencimento, l.competencia, l.pago_em, v_reg) AS data_ref
      FROM fin_v_lancamentos l
     WHERE (v_aba = 'todos' OR l.tipo = CASE v_aba WHEN 'pagar' THEN 'despesa' ELSE 'receita' END)
       AND (v_contas IS NULL OR l.conta_id = ANY (v_contas))
       AND (v_busca IS NULL OR (l.descricao || ' ' || coalesce(l.favorecido_nome, '')) ILIKE '%' || v_busca || '%')
       AND (v_cat IS NULL OR EXISTS (SELECT 1 FROM fin_rateios r WHERE r.lancamento_id = l.id AND r.categoria_id = v_cat))
       AND (v_centro IS NULL OR EXISTS (SELECT 1 FROM fin_rateios r WHERE r.lancamento_id = l.id AND r.centro_custo_id = v_centro))
       AND (fin_txt(p_filtro, 'favorecido_id') IS NULL OR l.favorecido_id = fin_txt(p_filtro, 'favorecido_id'))
       AND (fin_txt(p_filtro, 'origem') IS NULL OR l.origem = fin_txt(p_filtro, 'origem'))
       AND (fin_txt(p_filtro, 'tipo_lancamento') IS NULL
            OR (fin_txt(p_filtro, 'tipo_lancamento') = 'unico' AND l.serie_id IS NULL)
            OR EXISTS (SELECT 1 FROM fin_series s WHERE s.id = l.serie_id AND s.tipo = fin_txt(p_filtro, 'tipo_lancamento')))
  ), periodo AS (
    SELECT * FROM base WHERE (v_de IS NULL OR data_ref >= v_de) AND (v_ate IS NULL OR data_ref <= v_ate)
  ), filtrado AS (
    SELECT * FROM periodo WHERE v_status IS NULL OR status = ANY (v_status)
  )
  SELECT jsonb_build_object(
    'total_linhas', (SELECT count(*) FROM filtrado),
    'totais', (SELECT jsonb_build_object(
        'vencidos',     coalesce(sum(valor_total) FILTER (WHERE status = 'vencido'), 0),
        'vence_hoje',   coalesce(sum(valor_total) FILTER (WHERE status = 'vence_hoje'), 0),
        'a_vencer',     coalesce(sum(valor_total) FILTER (WHERE status = 'a_vencer'), 0),
        'pagos',        coalesce(sum(valor_total) FILTER (WHERE status = 'pago'), 0),
        'total',        coalesce(sum(valor_total), 0),
        'rec_aberto',   coalesce(sum(valor_total) FILTER (WHERE tipo = 'receita' AND status <> 'pago'), 0),
        'rec_pago',     coalesce(sum(valor_total) FILTER (WHERE tipo = 'receita' AND status = 'pago'), 0),
        'desp_aberto',  coalesce(sum(valor_total) FILTER (WHERE tipo = 'despesa' AND status <> 'pago'), 0),
        'desp_pago',    coalesce(sum(valor_total) FILTER (WHERE tipo = 'despesa' AND status = 'pago'), 0),
        'saldo',        coalesce(sum(valor_total * sinal), 0)) FROM periodo),
    'linhas', coalesce((
      SELECT jsonb_agg(x ORDER BY (x->>'data_ref'), (x->>'descricao'))
        FROM (
          SELECT jsonb_build_object(
                   'id', f.id, 'tipo', f.tipo, 'descricao', f.descricao, 'valor', f.valor, 'valor_total', f.valor_total,
                   'taxas', f.taxas, 'juros', f.juros, 'multa', f.multa, 'desconto', f.desconto,
                   'conta_id', f.conta_id, 'conta_nome', c.nome, 'vencimento', f.vencimento, 'competencia', f.competencia,
                   'pago_em', f.pago_em, 'status', f.status, 'data_ref', f.data_ref,
                   'favorecido_tipo', f.favorecido_tipo, 'favorecido_id', f.favorecido_id, 'favorecido_nome', f.favorecido_nome,
                   'serie_id', f.serie_id, 'ocorrencia', f.ocorrencia,
                   'serie', (SELECT jsonb_build_object('tipo', s.tipo, 'quantidade', s.quantidade, 'frequencia', s.frequencia) FROM fin_series s WHERE s.id = f.serie_id),
                   'origem', f.origem, 'tem_anexo', jsonb_array_length(f.anexos) > 0,
                   'rateios', (SELECT coalesce(jsonb_agg(jsonb_build_object('categoria_id', r.categoria_id, 'categoria', cat.nome, 'cor', cat.cor,
                                                                            'centro_custo_id', r.centro_custo_id, 'centro', cc.nome, 'valor', r.valor)), '[]')
                                 FROM fin_rateios r JOIN fin_categorias cat ON cat.id = r.categoria_id
                                 LEFT JOIN fin_centros_custo cc ON cc.id = r.centro_custo_id
                                WHERE r.lancamento_id = f.id)) AS x
            FROM filtrado f JOIN fin_contas c ON c.id = f.conta_id
           ORDER BY f.data_ref, f.descricao
           LIMIT v_pp OFFSET (v_pag - 1) * v_pp) q), '[]')
  ) INTO v_res;
  RETURN v_res;
END $$;

CREATE OR REPLACE FUNCTION fin_lancamento_obter(p_id UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); v JSONB;
BEGIN
  SELECT to_jsonb(l)
         || jsonb_build_object(
              'rateios', (SELECT coalesce(jsonb_agg(jsonb_build_object('categoria_id', r.categoria_id, 'centro_custo_id', r.centro_custo_id, 'valor', r.valor) ORDER BY r.created_at), '[]')
                            FROM fin_rateios r WHERE r.lancamento_id = l.id),
              'serie', (SELECT to_jsonb(s) FROM fin_series s WHERE s.id = l.serie_id))
    INTO v
    FROM fin_v_lancamentos l WHERE l.id = p_id;
  IF v IS NULL THEN RAISE EXCEPTION 'Lançamento não encontrado'; END IF;
  RETURN v;
END $$;

-- Cria um lançamento (ou a série inteira).
-- p_dados: {tipo, descricao, valor, conta_id, vencimento, competencia?, favorecido_tipo?, favorecido_id?, favorecido_nome?,
--           forma_pagamento_id?, rateios:[{categoria_id, centro_custo_id?, valor}], obs?,
--           baixa?: {pago_em, juros, multa, desconto, taxas},          ← só na 1ª ocorrência
--           serie?: {tipo: parcelado|recorrente, frequencia, quantidade},
--           origem?, origem_ref?}
CREATE OR REPLACE FUNCTION fin_lancamento_criar(p_dados JSONB) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u TEXT := fin_exigir('Lançamentos');
  v_venc DATE := fin_dt(p_dados, 'vencimento');
  v_comp DATE := coalesce(fin_dt(p_dados, 'competencia'), fin_dt(p_dados, 'vencimento'));
  v_serie JSONB := CASE WHEN jsonb_typeof(p_dados->'serie') = 'object' THEN p_dados->'serie' END;
  v_baixa JSONB := CASE WHEN jsonb_typeof(p_dados->'baixa') = 'object' THEN p_dados->'baixa' END;
  v_qtd INTEGER := 1; v_serie_id UUID; v_id UUID; v_ids UUID[] := '{}'; i INTEGER;
BEGIN
  IF fin_txt(p_dados, 'descricao') IS NULL THEN RAISE EXCEPTION 'Informe a descrição'; END IF;
  IF fin_num(p_dados, 'valor') <= 0 THEN RAISE EXCEPTION 'Informe um valor maior que zero'; END IF;
  IF v_venc IS NULL THEN RAISE EXCEPTION 'Informe o vencimento'; END IF;
  IF fin_uuid(p_dados, 'conta_id') IS NULL THEN RAISE EXCEPTION 'Informe a conta'; END IF;

  IF v_serie IS NOT NULL THEN
    v_qtd := coalesce(nullif(v_serie->>'quantidade', '')::int, 0);
    IF v_qtd < 2 THEN RAISE EXCEPTION 'Quantidade de % precisa ser 2 ou mais',
         CASE v_serie->>'tipo' WHEN 'parcelado' THEN 'parcelas' ELSE 'ocorrências' END; END IF;
    INSERT INTO fin_series (tipo, frequencia, quantidade, inicio, criado_por)
    VALUES (v_serie->>'tipo', v_serie->>'frequencia', v_qtd, v_venc, v_u) RETURNING id INTO v_serie_id;
  END IF;

  FOR i IN 0 .. v_qtd - 1 LOOP
    INSERT INTO fin_lancamentos (
      tipo, descricao, valor, conta_id, vencimento, competencia,
      favorecido_tipo, favorecido_id, favorecido_nome, forma_pagamento_id,
      pago_em, juros, multa, desconto, taxas,
      serie_id, ocorrencia, origem, origem_ref, obs, criado_por)
    VALUES (
      fin_txt(p_dados, 'tipo'), fin_txt(p_dados, 'descricao'), fin_num(p_dados, 'valor'), fin_uuid(p_dados, 'conta_id'),
      CASE WHEN v_serie_id IS NULL THEN v_venc ELSE fin_data_serie(v_venc, v_serie->>'frequencia', i) END,
      -- parcelado: competência fixa; recorrente: anda junto com o vencimento
      CASE WHEN v_serie_id IS NULL OR v_serie->>'tipo' = 'parcelado' THEN v_comp
           ELSE fin_data_serie(v_comp, v_serie->>'frequencia', i) END,
      fin_txt(p_dados, 'favorecido_tipo'), fin_txt(p_dados, 'favorecido_id'), fin_txt(p_dados, 'favorecido_nome'),
      fin_uuid(p_dados, 'forma_pagamento_id'),
      CASE WHEN i = 0 THEN fin_dt(v_baixa, 'pago_em') END,
      CASE WHEN i = 0 THEN fin_num(v_baixa, 'juros') ELSE 0 END,
      CASE WHEN i = 0 THEN fin_num(v_baixa, 'multa') ELSE 0 END,
      CASE WHEN i = 0 THEN fin_num(v_baixa, 'desconto') ELSE 0 END,
      CASE WHEN i = 0 THEN fin_num(v_baixa, 'taxas') ELSE 0 END,
      v_serie_id, CASE WHEN v_serie_id IS NOT NULL THEN i + 1 END,
      coalesce(fin_txt(p_dados, 'origem'), 'manual'),
      CASE WHEN i = 0 THEN fin_txt(p_dados, 'origem_ref') ELSE fin_txt(p_dados, 'origem_ref') || ':' || (i + 1) END,
      fin_txt(p_dados, 'obs'), v_u)
    RETURNING id INTO v_id;
    PERFORM fin_gravar_rateios(v_id, p_dados->'rateios');
    v_ids := v_ids || v_id;
  END LOOP;
  RETURN jsonb_build_object('ids', to_jsonb(v_ids), 'serie_id', v_serie_id);
END $$;

-- Edita. Em série, p_escopo = este | proximos | todos (aplica descrição, valor, conta, favorecido, forma,
-- rateios e obs; o vencimento só muda no próprio lançamento).
CREATE OR REPLACE FUNCTION fin_lancamento_editar(p_id UUID, p_dados JSONB, p_escopo TEXT DEFAULT 'este') RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); l fin_lancamentos; v_n INTEGER := 0; r RECORD;
BEGIN
  SELECT * INTO l FROM fin_lancamentos WHERE id = p_id AND excluido_em IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Lançamento não encontrado'; END IF;
  IF fin_txt(p_dados, 'descricao') IS NULL THEN RAISE EXCEPTION 'Informe a descrição'; END IF;
  IF fin_num(p_dados, 'valor') <= 0 THEN RAISE EXCEPTION 'Informe um valor maior que zero'; END IF;

  FOR r IN
    SELECT id, (id = p_id) AS proprio FROM fin_lancamentos
     WHERE excluido_em IS NULL
       AND (id = p_id
            OR (l.serie_id IS NOT NULL AND serie_id = l.serie_id
                AND (p_escopo = 'todos' OR (p_escopo = 'proximos' AND ocorrencia > l.ocorrencia))))
  LOOP
    UPDATE fin_lancamentos SET
      descricao = fin_txt(p_dados, 'descricao'), valor = fin_num(p_dados, 'valor'),
      conta_id = coalesce(fin_uuid(p_dados, 'conta_id'), conta_id),
      vencimento = CASE WHEN r.proprio THEN coalesce(fin_dt(p_dados, 'vencimento'), vencimento) ELSE vencimento END,
      competencia = CASE WHEN r.proprio THEN coalesce(fin_dt(p_dados, 'competencia'), fin_dt(p_dados, 'vencimento'), competencia) ELSE competencia END,
      favorecido_tipo = fin_txt(p_dados, 'favorecido_tipo'), favorecido_id = fin_txt(p_dados, 'favorecido_id'),
      favorecido_nome = fin_txt(p_dados, 'favorecido_nome'), forma_pagamento_id = fin_uuid(p_dados, 'forma_pagamento_id'),
      obs = fin_txt(p_dados, 'obs'),
      editado_manual = true, atualizado_por = v_u
     WHERE id = r.id;
    PERFORM fin_gravar_rateios(r.id, p_dados->'rateios');
    v_n := v_n + 1;
  END LOOP;

  -- baixa só no próprio
  IF jsonb_typeof(p_dados->'baixa') = 'object' THEN
    UPDATE fin_lancamentos SET pago_em = fin_dt(p_dados->'baixa', 'pago_em'),
           juros = fin_num(p_dados->'baixa', 'juros'), multa = fin_num(p_dados->'baixa', 'multa'),
           desconto = fin_num(p_dados->'baixa', 'desconto'), taxas = fin_num(p_dados->'baixa', 'taxas'), atualizado_por = v_u
     WHERE id = p_id;
  ELSIF p_dados ? 'baixa' THEN   -- baixa: null → volta a em aberto
    UPDATE fin_lancamentos SET pago_em = NULL, juros = 0, multa = 0, desconto = 0, taxas = 0, atualizado_por = v_u WHERE id = p_id;
  END IF;
  RETURN v_n;
END $$;

CREATE OR REPLACE FUNCTION fin_lancamentos_excluir(p_ids UUID[], p_escopo TEXT DEFAULT 'este') RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); v_n INTEGER;
BEGIN
  WITH alvo AS (
    SELECT l2.id FROM fin_lancamentos l
      JOIN fin_lancamentos l2 ON l2.id = l.id
        OR (p_escopo <> 'este' AND l.serie_id IS NOT NULL AND l2.serie_id = l.serie_id
            AND (p_escopo = 'todos' OR l2.ocorrencia > l.ocorrencia))
     WHERE l.id = ANY (p_ids)
  )
  UPDATE fin_lancamentos SET excluido_em = now(), excluido_por = v_u
   WHERE id IN (SELECT id FROM alvo) AND excluido_em IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- p_baixa: {pago_em?, juros?, multa?, desconto?, taxas?}; sem pago_em = hoje
CREATE OR REPLACE FUNCTION fin_lancamentos_baixar(p_ids UUID[], p_baixa JSONB DEFAULT '{}') RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); v_n INTEGER; v_um BOOLEAN := cardinality(p_ids) = 1;
BEGIN
  UPDATE fin_lancamentos SET
    pago_em = coalesce(fin_dt(p_baixa, 'pago_em'), fin_hoje()),
    -- encargos só fazem sentido numa baixa individual
    juros = CASE WHEN v_um AND p_baixa ? 'juros' THEN fin_num(p_baixa, 'juros') ELSE juros END,
    multa = CASE WHEN v_um AND p_baixa ? 'multa' THEN fin_num(p_baixa, 'multa') ELSE multa END,
    desconto = CASE WHEN v_um AND p_baixa ? 'desconto' THEN fin_num(p_baixa, 'desconto') ELSE desconto END,
    taxas = CASE WHEN v_um AND p_baixa ? 'taxas' THEN fin_num(p_baixa, 'taxas') ELSE taxas END,
    atualizado_por = v_u
   WHERE id = ANY (p_ids) AND excluido_em IS NULL AND pago_em IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

CREATE OR REPLACE FUNCTION fin_lancamentos_estornar(p_ids UUID[]) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); v_n INTEGER;
BEGIN
  UPDATE fin_lancamentos SET pago_em = NULL, atualizado_por = v_u
   WHERE id = ANY (p_ids) AND excluido_em IS NULL AND pago_em IS NOT NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END $$;

-- Lote: troca conta, vencimento ou categoria/centro (rateio vira 1 linha com o valor todo)
-- p_campos: {conta_id?, vencimento?, categoria_id?, centro_custo_id?}
CREATE OR REPLACE FUNCTION fin_lancamentos_editar_lote(p_ids UUID[], p_campos JSONB) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); v_n INTEGER; l RECORD;
BEGIN
  UPDATE fin_lancamentos SET
    conta_id = coalesce(fin_uuid(p_campos, 'conta_id'), conta_id),
    vencimento = coalesce(fin_dt(p_campos, 'vencimento'), vencimento),
    editado_manual = true, atualizado_por = v_u
   WHERE id = ANY (p_ids) AND excluido_em IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF fin_uuid(p_campos, 'categoria_id') IS NOT NULL THEN
    FOR l IN SELECT id, valor FROM fin_lancamentos WHERE id = ANY (p_ids) AND excluido_em IS NULL LOOP
      PERFORM fin_gravar_rateios(l.id, jsonb_build_array(jsonb_build_object(
        'categoria_id', p_campos->>'categoria_id', 'centro_custo_id', p_campos->>'centro_custo_id', 'valor', l.valor)));
    END LOOP;
  END IF;
  RETURN v_n;
END $$;

-- ── Transferências ──────────────────────────────────────────
CREATE OR REPLACE FUNCTION fin_transferencia_salvar(p_dados JSONB) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos'); v_id UUID := fin_uuid(p_dados, 'id');
BEGIN
  IF fin_num(p_dados, 'valor') <= 0 THEN RAISE EXCEPTION 'Informe um valor maior que zero'; END IF;
  IF fin_txt(p_dados, 'descricao') IS NULL THEN RAISE EXCEPTION 'Informe a descrição'; END IF;
  IF v_id IS NULL THEN
    INSERT INTO fin_transferencias (data, valor, conta_origem_id, conta_destino_id, descricao, obs, origem_ref, criado_por)
    VALUES (coalesce(fin_dt(p_dados, 'data'), fin_hoje()), fin_num(p_dados, 'valor'),
            fin_uuid(p_dados, 'conta_origem_id'), fin_uuid(p_dados, 'conta_destino_id'),
            fin_txt(p_dados, 'descricao'), fin_txt(p_dados, 'obs'), fin_txt(p_dados, 'origem_ref'), v_u)
    RETURNING id INTO v_id;
  ELSE
    UPDATE fin_transferencias SET data = coalesce(fin_dt(p_dados, 'data'), data), valor = fin_num(p_dados, 'valor'),
           conta_origem_id = fin_uuid(p_dados, 'conta_origem_id'), conta_destino_id = fin_uuid(p_dados, 'conta_destino_id'),
           descricao = fin_txt(p_dados, 'descricao'), obs = fin_txt(p_dados, 'obs'), atualizado_por = v_u
     WHERE id = v_id AND excluido_em IS NULL;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION fin_transferencia_excluir(p_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos');
BEGIN
  UPDATE fin_transferencias SET excluido_em = now(), excluido_por = v_u WHERE id = p_id AND excluido_em IS NULL;
END $$;

CREATE OR REPLACE FUNCTION fin_transferencias_listar(p_de DATE, p_ate DATE, p_contas UUID[] DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Lançamentos');
BEGIN
  RETURN coalesce((SELECT jsonb_agg(to_jsonb(t) || jsonb_build_object('origem_nome', co.nome, 'destino_nome', cd.nome) ORDER BY t.data, t.created_at)
                     FROM fin_transferencias t
                     JOIN fin_contas co ON co.id = t.conta_origem_id
                     JOIN fin_contas cd ON cd.id = t.conta_destino_id
                    WHERE t.excluido_em IS NULL AND t.data BETWEEN p_de AND p_ate
                      AND (p_contas IS NULL OR t.conta_origem_id = ANY (p_contas) OR t.conta_destino_id = ANY (p_contas))), '[]');
END $$;

-- ══════════════════════════════════════════════════════════════
-- Importação (F08)
-- p_linhas: [{ref, tipo, descricao, valor (positivo), conta, vencimento, competencia?, pago_em?,
--             juros?, multa?, desconto?, taxas?, categoria, centro?, forma?, favorecido_tipo?,
--             favorecido_id?, favorecido_nome?, obs?}]
-- O navegador já resolveu fornecedor/funcionário (cadastro do app) e o sinal → tipo.
-- Conta, categoria, centro e forma que não existirem são criados (categoria com código
-- "3.01.03." se pendura no pai "3.01."). p_simular = true não grava nada.
-- ══════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION fin_buscar_ou_criar_categoria(p_tipo TEXT, p_nome TEXT, p_u TEXT, p_criar BOOLEAN) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_id UUID; v_cod TEXT; v_pai UUID; v_cod_pai TEXT;
BEGIN
  SELECT id INTO v_id FROM fin_categorias
   WHERE excluido_em IS NULL AND tipo = p_tipo AND lower(trim(nome)) = lower(trim(p_nome)) LIMIT 1;
  IF v_id IS NOT NULL OR NOT p_criar THEN RETURN v_id; END IF;
  -- pai pelo código: "3.01.03. Laticínios" → procura categoria que começa com "3.01."
  v_cod := substring(trim(p_nome) FROM '^((?:\d+\.)+)\s');
  IF v_cod IS NOT NULL THEN
    v_cod_pai := substring(v_cod FROM '^((?:\d+\.)+)\d+\.$');
    IF v_cod_pai IS NOT NULL THEN
      SELECT id INTO v_pai FROM fin_categorias
       WHERE excluido_em IS NULL AND tipo = p_tipo AND trim(nome) LIKE v_cod_pai || ' %' AND nivel < 3
       ORDER BY nivel DESC LIMIT 1;
    END IF;
  END IF;
  INSERT INTO fin_categorias (tipo, nome, parent_id, criado_por) VALUES (p_tipo, trim(p_nome), v_pai, p_u) RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION fin_lancamentos_importar(p_linhas JSONB, p_simular BOOLEAN DEFAULT true) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_u TEXT := fin_exigir('Lançamentos');
  r JSONB; n INTEGER := 0; v_ok INTEGER := 0; v_dup INTEGER := 0;
  v_erros JSONB := '[]'; v_novos JSONB := '{"contas":[],"categorias":[],"centros":[],"formas":[]}';
  v_conta UUID; v_cat UUID; v_centro UUID; v_forma UUID; v_tipo TEXT; v_ref TEXT;
BEGIN
  IF fin_pode('Configurações') IS NOT TRUE AND p_simular IS NOT TRUE THEN
    -- importar pode criar cadastros; exige as duas abas
    PERFORM fin_exigir('Configurações');
  END IF;
  IF jsonb_typeof(p_linhas) <> 'array' THEN RAISE EXCEPTION 'Formato inválido'; END IF;
  IF jsonb_array_length(p_linhas) > 3000 THEN RAISE EXCEPTION 'Máximo de 3.000 linhas por importação'; END IF;

  FOR r IN SELECT * FROM jsonb_array_elements(p_linhas) LOOP
    n := n + 1;
    BEGIN
      v_tipo := fin_txt(r, 'tipo');
      v_ref := 'imp:' || fin_txt(r, 'ref');
      IF v_tipo NOT IN ('despesa', 'receita') THEN RAISE EXCEPTION 'tipo inválido'; END IF;
      IF fin_txt(r, 'descricao') IS NULL THEN RAISE EXCEPTION 'sem descrição'; END IF;
      IF fin_num(r, 'valor') <= 0 THEN RAISE EXCEPTION 'valor inválido'; END IF;
      IF fin_dt(r, 'vencimento') IS NULL THEN RAISE EXCEPTION 'sem vencimento'; END IF;
      IF fin_txt(r, 'categoria') IS NULL THEN RAISE EXCEPTION 'sem categoria'; END IF;
      IF fin_txt(r, 'conta') IS NULL THEN RAISE EXCEPTION 'sem conta'; END IF;

      IF fin_txt(r, 'ref') IS NOT NULL AND EXISTS (SELECT 1 FROM fin_lancamentos WHERE origem_ref = v_ref AND excluido_em IS NULL) THEN
        v_dup := v_dup + 1; CONTINUE;
      END IF;

      SELECT id INTO v_conta FROM fin_contas WHERE excluido_em IS NULL AND lower(nome) = lower(fin_txt(r, 'conta'));
      IF v_conta IS NULL THEN
        IF NOT (v_novos->'contas') ? fin_txt(r, 'conta') THEN v_novos := jsonb_set(v_novos, '{contas}', (v_novos->'contas') || to_jsonb(fin_txt(r, 'conta'))); END IF;
        IF NOT p_simular THEN
          INSERT INTO fin_contas (nome, tipo, data_saldo_inicial, criado_por)
          VALUES (fin_txt(r, 'conta'), 'outro', '2000-01-01', v_u) RETURNING id INTO v_conta;
        END IF;
      END IF;

      v_cat := fin_buscar_ou_criar_categoria(v_tipo, fin_txt(r, 'categoria'), v_u, NOT p_simular);
      IF v_cat IS NULL AND NOT (v_novos->'categorias') ? (v_tipo || ': ' || fin_txt(r, 'categoria')) THEN
        v_novos := jsonb_set(v_novos, '{categorias}', (v_novos->'categorias') || to_jsonb(v_tipo || ': ' || fin_txt(r, 'categoria')));
      END IF;

      v_centro := NULL;
      IF fin_txt(r, 'centro') IS NOT NULL THEN
        SELECT id INTO v_centro FROM fin_centros_custo WHERE excluido_em IS NULL AND lower(nome) = lower(fin_txt(r, 'centro'));
        IF v_centro IS NULL THEN
          IF NOT (v_novos->'centros') ? fin_txt(r, 'centro') THEN v_novos := jsonb_set(v_novos, '{centros}', (v_novos->'centros') || to_jsonb(fin_txt(r, 'centro'))); END IF;
          IF NOT p_simular THEN INSERT INTO fin_centros_custo (nome, criado_por) VALUES (fin_txt(r, 'centro'), v_u) RETURNING id INTO v_centro; END IF;
        END IF;
      END IF;

      v_forma := NULL;
      IF fin_txt(r, 'forma') IS NOT NULL THEN
        SELECT id INTO v_forma FROM fin_formas_pagamento WHERE excluido_em IS NULL AND lower(nome) = lower(fin_txt(r, 'forma'));
        IF v_forma IS NULL THEN
          IF NOT (v_novos->'formas') ? fin_txt(r, 'forma') THEN v_novos := jsonb_set(v_novos, '{formas}', (v_novos->'formas') || to_jsonb(fin_txt(r, 'forma'))); END IF;
          IF NOT p_simular THEN INSERT INTO fin_formas_pagamento (nome, criado_por) VALUES (fin_txt(r, 'forma'), v_u) RETURNING id INTO v_forma; END IF;
        END IF;
      END IF;

      IF NOT p_simular THEN
        INSERT INTO fin_lancamentos (tipo, descricao, valor, conta_id, vencimento, competencia,
          favorecido_tipo, favorecido_id, favorecido_nome, forma_pagamento_id,
          pago_em, juros, multa, desconto, taxas, origem, origem_ref, obs, criado_por)
        VALUES (v_tipo, fin_txt(r, 'descricao'), fin_num(r, 'valor'), v_conta, fin_dt(r, 'vencimento'),
          coalesce(fin_dt(r, 'competencia'), fin_dt(r, 'vencimento')),
          fin_txt(r, 'favorecido_tipo'), fin_txt(r, 'favorecido_id'), fin_txt(r, 'favorecido_nome'), v_forma,
          fin_dt(r, 'pago_em'), fin_num(r, 'juros'), fin_num(r, 'multa'), fin_num(r, 'desconto'),
          CASE WHEN v_tipo = 'receita' THEN fin_num(r, 'taxas') ELSE 0 END,
          'importacao', CASE WHEN fin_txt(r, 'ref') IS NOT NULL THEN v_ref END, fin_txt(r, 'obs'), v_u)
        RETURNING id INTO v_conta;  -- reaproveita a variável para o id do lançamento
        INSERT INTO fin_rateios (lancamento_id, categoria_id, centro_custo_id, valor)
        VALUES (v_conta, v_cat, v_centro, fin_num(r, 'valor'));
      END IF;
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      v_erros := v_erros || jsonb_build_object('linha', n, 'erro', SQLERRM);
    END;
  END LOOP;

  RETURN jsonb_build_object('linhas', n, 'ok', v_ok, 'duplicadas', v_dup, 'erros', v_erros, 'novos', v_novos, 'simulado', p_simular);
END $$;

-- ══════════════════════════════════════════════════════════════
-- Fluxo de caixa (S08–S11)
-- Devolve valores por (categoria-folha × período); a árvore é montada no navegador
-- com as categorias do fin_config_listar.
-- p_modo: ambos | previsto | realizado ; p_agrupar: dia|semana|mes|trimestre|semestre|ano
-- p_dimensao: categoria | centro
-- ══════════════════════════════════════════════════════════════
CREATE OR REPLACE FUNCTION fin_periodo(p_data DATE, p_agrupar TEXT) RETURNS DATE
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE p_agrupar
    WHEN 'dia'       THEN p_data
    WHEN 'semana'    THEN (p_data - extract(dow FROM p_data)::int)            -- semana começa no domingo
    WHEN 'mes'       THEN date_trunc('month', p_data)::date
    WHEN 'trimestre' THEN date_trunc('quarter', p_data)::date
    WHEN 'semestre'  THEN make_date(extract(year FROM p_data)::int, CASE WHEN extract(month FROM p_data) <= 6 THEN 1 ELSE 7 END, 1)
    WHEN 'ano'       THEN date_trunc('year', p_data)::date
  END
$$;

CREATE OR REPLACE FUNCTION fin_fluxo(p_de DATE, p_ate DATE, p_regime TEXT DEFAULT 'caixa', p_modo TEXT DEFAULT 'ambos',
                                     p_agrupar TEXT DEFAULT 'dia', p_dimensao TEXT DEFAULT 'categoria',
                                     p_contas UUID[] DEFAULT NULL) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Fluxo de caixa'); v_res JSONB; v_ini NUMERIC;
BEGIN
  IF p_ate < p_de THEN RAISE EXCEPTION 'Período inválido'; END IF;
  IF p_agrupar = 'dia' AND p_ate - p_de > 731 THEN RAISE EXCEPTION 'Agrupar por dia aceita até 2 anos'; END IF;

  -- saldo realizado das contas até a véspera do período
  SELECT coalesce(sum(c.saldo_inicial), 0)
       + coalesce((SELECT sum(CASE l.tipo WHEN 'receita' THEN l.valor_total ELSE -l.valor_total END)
                     FROM fin_lancamentos l JOIN fin_contas c2 ON c2.id = l.conta_id
                    WHERE l.excluido_em IS NULL AND l.pago_em IS NOT NULL AND l.pago_em < p_de AND l.pago_em >= c2.data_saldo_inicial
                      AND c2.excluido_em IS NULL AND (p_contas IS NULL OR l.conta_id = ANY (p_contas))), 0)
       + coalesce((SELECT sum(t.valor) FROM fin_transferencias t JOIN fin_contas c3 ON c3.id = t.conta_destino_id
                    WHERE t.excluido_em IS NULL AND t.data < p_de AND t.data >= c3.data_saldo_inicial AND c3.excluido_em IS NULL
                      AND (p_contas IS NULL OR t.conta_destino_id = ANY (p_contas))), 0)
       - coalesce((SELECT sum(t.valor) FROM fin_transferencias t JOIN fin_contas c4 ON c4.id = t.conta_origem_id
                    WHERE t.excluido_em IS NULL AND t.data < p_de AND t.data >= c4.data_saldo_inicial AND c4.excluido_em IS NULL
                      AND (p_contas IS NULL OR t.conta_origem_id = ANY (p_contas))), 0)
    INTO v_ini
    FROM fin_contas c WHERE c.excluido_em IS NULL AND (p_contas IS NULL OR c.id = ANY (p_contas));

  WITH l AS (
    SELECT l.*, fin_data_ref(l.vencimento, l.competencia, l.pago_em, p_regime) AS dref
      FROM fin_v_lancamentos l
     WHERE (p_contas IS NULL OR l.conta_id = ANY (p_contas))
       AND (p_modo = 'ambos' OR (p_modo = 'realizado' AND l.pago_em IS NOT NULL) OR (p_modo = 'previsto' AND l.pago_em IS NULL))
  ), v AS (
    -- valor de cada rateio proporcional ao valor_total (juros/multa/desconto/taxas entram na mesma proporção)
    SELECT fin_periodo(l.dref, p_agrupar) AS periodo,
           CASE WHEN p_dimensao = 'centro' THEN r.centro_custo_id ELSE r.categoria_id END AS no,
           l.tipo,
           sum(r.valor * l.valor_total / l.valor * l.sinal) AS valor
      FROM l JOIN fin_rateios r ON r.lancamento_id = l.id
     WHERE l.dref BETWEEN p_de AND p_ate
     GROUP BY 1, 2, 3
  ), tr AS (
    SELECT fin_periodo(t.data, p_agrupar) AS periodo,
           sum(CASE WHEN p_contas IS NULL THEN 0
                    WHEN t.conta_destino_id = ANY (p_contas) AND NOT t.conta_origem_id = ANY (p_contas) THEN t.valor
                    WHEN t.conta_origem_id = ANY (p_contas) AND NOT t.conta_destino_id = ANY (p_contas) THEN -t.valor
                    ELSE 0 END) AS valor
      FROM fin_transferencias t
     WHERE t.excluido_em IS NULL AND t.data BETWEEN p_de AND p_ate
       AND (p_modo <> 'previsto')
     GROUP BY 1
  )
  SELECT jsonb_build_object(
    'saldo_inicial', v_ini,
    'colunas', (SELECT jsonb_agg(DISTINCT fin_periodo(d::date, p_agrupar) ORDER BY fin_periodo(d::date, p_agrupar))
                  FROM generate_series(p_de, p_ate, interval '1 day') d),
    'valores', coalesce((SELECT jsonb_agg(jsonb_build_object('periodo', periodo, 'no', no, 'tipo', tipo, 'valor', round(valor, 2))) FROM v), '[]'),
    'transferencias', coalesce((SELECT jsonb_agg(jsonb_build_object('periodo', periodo, 'valor', valor)) FROM tr WHERE valor <> 0), '[]')
  ) INTO v_res;
  RETURN v_res;
END $$;

-- Lançamentos de uma célula do fluxo (p_nos = categoria/centro + descendentes, calculado no navegador)
CREATE OR REPLACE FUNCTION fin_fluxo_celula(p_nos UUID[], p_de DATE, p_ate DATE, p_regime TEXT DEFAULT 'caixa',
                                            p_modo TEXT DEFAULT 'ambos', p_dimensao TEXT DEFAULT 'categoria',
                                            p_contas UUID[] DEFAULT NULL, p_sem_no BOOLEAN DEFAULT false) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v_u TEXT := fin_exigir('Fluxo de caixa');
BEGIN
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', l.id, 'tipo', l.tipo, 'descricao', l.descricao, 'favorecido_nome', l.favorecido_nome,
                                        'vencimento', l.vencimento, 'competencia', l.competencia, 'pago_em', l.pago_em, 'status', l.status,
                                        'conta_nome', c.nome, 'valor_total', l.valor_total, 'serie_id', l.serie_id) ORDER BY fin_data_ref(l.vencimento, l.competencia, l.pago_em, p_regime))
      FROM fin_v_lancamentos l JOIN fin_contas c ON c.id = l.conta_id
     WHERE fin_data_ref(l.vencimento, l.competencia, l.pago_em, p_regime) BETWEEN p_de AND p_ate
       AND (p_contas IS NULL OR l.conta_id = ANY (p_contas))
       AND (p_modo = 'ambos' OR (p_modo = 'realizado' AND l.pago_em IS NOT NULL) OR (p_modo = 'previsto' AND l.pago_em IS NULL))
       AND EXISTS (SELECT 1 FROM fin_rateios r WHERE r.lancamento_id = l.id
                    AND ((p_dimensao = 'centro' AND (r.centro_custo_id = ANY (p_nos) OR (p_sem_no AND r.centro_custo_id IS NULL)))
                      OR (p_dimensao <> 'centro' AND r.categoria_id = ANY (p_nos))))), '[]');
END $$;

-- ── Grants: só authenticated executa as RPCs públicas ─────────
DO $$
DECLARE f TEXT;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'fin_config_listar()', 'fin_conta_salvar(jsonb)', 'fin_categoria_salvar(jsonb)', 'fin_centro_salvar(jsonb)',
    'fin_forma_salvar(jsonb)', 'fin_cadastro_excluir(text, uuid)',
    'fin_lancamentos_listar(jsonb)', 'fin_lancamento_obter(uuid)', 'fin_lancamento_criar(jsonb)',
    'fin_lancamento_editar(uuid, jsonb, text)', 'fin_lancamentos_excluir(uuid[], text)',
    'fin_lancamentos_baixar(uuid[], jsonb)', 'fin_lancamentos_estornar(uuid[])', 'fin_lancamentos_editar_lote(uuid[], jsonb)',
    'fin_transferencia_salvar(jsonb)', 'fin_transferencia_excluir(uuid)', 'fin_transferencias_listar(date, date, uuid[])',
    'fin_lancamentos_importar(jsonb, boolean)',
    'fin_fluxo(date, date, text, text, text, text, uuid[])',
    'fin_fluxo_celula(uuid[], date, date, text, text, text, uuid[], boolean)'
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['fin_gravar_rateios(uuid, jsonb)', 'fin_buscar_ou_criar_categoria(text, text, text, boolean)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

-- ── Cadastros iniciais (mesmos nomes do Cardápio Web, para a importação casar) ──
INSERT INTO fin_formas_pagamento (nome, criado_por)
SELECT v, 'sistema' FROM unnest(ARRAY['Dinheiro','Boleto','Pix','Cartão de crédito','Cartão de débito']) v
WHERE NOT EXISTS (SELECT 1 FROM fin_formas_pagamento f WHERE lower(f.nome) = lower(v) AND f.excluido_em IS NULL);
