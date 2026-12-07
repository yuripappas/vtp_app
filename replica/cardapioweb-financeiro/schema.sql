-- ══════════════════════════════════════════════════════════════
-- VTP — Módulo Financeiro (clone funcional do Financeiro do Cardápio Web)
-- Rascunho do schema. Vira migration supabase/migrations/2026MMDD_financeiro_base.sql
-- no início do build. NÃO aplicar direto daqui.
--
-- Convenções do app mantidas:
--   • dinheiro em NUMERIC(14,2) (o resto do app usa assim; cents divergiria das vendas/compras)
--   • usuario_id TEXT = id do vtp_users (kv_store); sem empresa_id (loja única)
--   • "excluir" = excluido_em/por; DELETE físico bloqueado (est_bloquear_delete)
--   • touch updated_at + log (est_touch_updated_at / est_registrar_log)
--   • escrita só por RPC SECURITY DEFINER; quem chama vem do JWT (auth.uid() →
--     profiles → vtp_users), nunca de um id mandado pelo navegador (Supabase Auth F1–F3)
-- Diferença proposital: SEM policy de leitura anon. Dados de folha e saldo
-- bancário não ficam abertos para a anon key como o resto do app; a leitura
-- também passa por RPC que confere a permissão (ver fin_pode).
--
-- Fontes únicas (regra "dados unificados"): fornecedores = kv vtp_suppliers (id INTEGER),
-- funcionários = kv vtp_funcionarios, categorias de insumo = kv vtp_emp_cat_insumo,
-- taxas/prazos dos canais = configuração de vendas-canais. O financeiro só REFERENCIA.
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
-- Assinaturas das RPCs (corpo escrito no build — ver architecture.md › API)
-- Todas: LANGUAGE plpgsql SECURITY DEFINER SET search_path = public,
--        primeira linha = v_uid := fin_exigir('<aba>') (usuário vem do JWT),
--        REVOKE ALL FROM PUBLIC, anon; GRANT EXECUTE TO authenticated (só).
-- ══════════════════════════════════════════════════════════════
-- fin_lancamentos_listar(p_filtro JSONB)                      RETURNS JSONB
-- fin_lancamento_obter(p_id UUID)                              RETURNS JSONB
-- fin_lancamento_salvar(p_dados JSONB)                         RETURNS JSONB  -- cria série se parcelado/recorrente
-- fin_lancamento_editar(p_id UUID, p_dados JSONB, p_escopo TEXT) RETURNS INTEGER -- 'este'|'proximos'|'todos'
-- fin_lancamentos_excluir(p_ids UUID[], p_escopo TEXT)         RETURNS INTEGER
-- fin_lancamentos_baixar(p_ids UUID[], p_baixa JSONB)          RETURNS INTEGER  -- {pago_em, juros, multa, desconto, taxas}
-- fin_lancamentos_estornar(p_ids UUID[])                       RETURNS INTEGER
-- fin_lancamentos_editar_lote(p_ids UUID[], p_campos JSONB)    RETURNS INTEGER  -- conta, categoria, centro, vencimento
-- fin_lancamentos_importar(p_linhas JSONB, p_simular BOOLEAN)  RETURNS JSONB   -- relatório por linha
-- fin_transferencia_salvar(p_dados JSONB)                      RETURNS UUID
-- fin_transferencia_excluir(p_id UUID)                         RETURNS VOID
-- fin_fluxo(p_de DATE, p_ate DATE, p_regime TEXT, p_modo TEXT,
--           p_agrupar TEXT, p_dimensao TEXT, p_contas UUID[])                     RETURNS JSONB
-- fin_fluxo_celula(p_no UUID, p_de DATE, p_ate DATE, p_regime TEXT, p_modo TEXT, p_contas UUID[]) RETURNS JSONB
-- fin_analise(p_tipo TEXT, p_dimensao TEXT, p_de DATE, p_ate DATE,
--             p_regime TEXT, p_modo TEXT, p_contas UUID[])                        RETURNS JSONB
-- fin_config_listar()                                            RETURNS JSONB  -- contas+saldos, categorias, centros, formas, destinos
-- fin_conta_salvar / fin_categoria_salvar / fin_centro_salvar / fin_forma_salvar / fin_destino_salvar (p_dados JSONB) RETURNS UUID
-- fin_cadastro_excluir(p_tabela TEXT, p_id UUID)               RETURNS VOID  -- recusa se em uso
-- fin_anexo_url(p_lancamento_id UUID, p_path TEXT)             -- via Edge Function fin-anexo (URL assinada)
-- Automáticos (sem usuário; executados por pg_cron/trigger com service role):
-- fin_sincronizar_repasses()            -- trigger em vd_repasses: 1 receita por repasse
-- fin_sincronizar_vendas_dia(p_dia DATE) -- pg_cron: 1 receita por forma direta (Pix, cartão online, dinheiro, maquininha)
-- fin_sincronizar_compra(p_compra_id UUID) -- trigger em cp_compras: 1 despesa rateada por categoria de insumo
