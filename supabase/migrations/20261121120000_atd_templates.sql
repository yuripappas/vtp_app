-- Templates HSM do WhatsApp (mensagens proativas fora da janela de 24h)
-- Compartilhado por todos os atendentes; gerenciado pela tela de Configurações do Omnichannel.

CREATE TABLE IF NOT EXISTS atd_templates (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  titulo        text NOT NULL,
  nome          text NOT NULL UNIQUE,   -- nome exato no Meta (ex: _vtp_atendimento_pedido)
  idioma        text NOT NULL DEFAULT 'pt_BR',
  corpo_preview text NOT NULL,          -- texto com {{1}}, {{2}}... para preview local
  ativo         boolean NOT NULL DEFAULT true,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE atd_templates ENABLE ROW LEVEL SECURITY;

-- Leitura: qualquer usuário autenticado do app
CREATE POLICY "atd_templates_select" ON atd_templates
  FOR SELECT TO authenticated USING (true);

-- Escrita: apenas service_role (via edge functions) ou authenticated
CREATE POLICY "atd_templates_insert" ON atd_templates
  FOR INSERT TO authenticated WITH CHECK (true);

CREATE POLICY "atd_templates_update" ON atd_templates
  FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

CREATE POLICY "atd_templates_delete" ON atd_templates
  FOR DELETE TO authenticated USING (true);

-- Template inicial
INSERT INTO atd_templates (titulo, nome, idioma, corpo_preview) VALUES (
  'Atendimento ao Pedido',
  '_vtp_atendimento_pedido',
  'pt_BR',
  'Olá, {{1}}! 🍕 Aqui é da Vai Ter Pizza.' || chr(10) ||
  'Estamos entrando em contato sobre seu pedido nº {{2}} para compartilhar uma informação importante sobre o atendimento.' || chr(10) ||
  'Podemos continuar a conversa por aqui?'
) ON CONFLICT (nome) DO NOTHING;
