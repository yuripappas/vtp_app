-- ══════════════════════════════════════════════════════════════
-- Supabase Auth — conta de dispositivo para a impressão (F5)
-- ══════════════════════════════════════════════════════════════
-- 1. Painel do Supabase → Authentication → Users → Add user → Create new user:
--      e-mail: impressora@vaiterpizza.com.br (ou outro que não seja de nenhum usuário do app)
--      senha:  longa e aleatória (ex.: 32 caracteres) — vai só no .env do aparelho
--      marcar "Auto Confirm User"
-- 2. ANTES da F5: no aparelho do agente, print-agent/.env com VTP_DISPOSITIVO_EMAIL e
--    VTP_DISPOSITIVO_SENHA e o agent.js novo (ver print-agent/README.md); no tablet do Ponto de
--    Impressão, abrir a página nova e entrar com a mesma conta. Antes da F5 a fila ainda está
--    aberta, então tudo continua imprimindo.
-- 3. Aplicar a migration auth_f5 e rodar o INSERT abaixo LOGO EM SEGUIDA (troque o e-mail se
--    usou outro). Entre os dois, o dispositivo fica sem acesso à fila.

INSERT INTO auth_dispositivos (id, nome, escopo)
SELECT id, 'Impressão de etiquetas', 'impressao'
  FROM auth.users
 WHERE lower(email) = 'impressora@vaiterpizza.com.br'
ON CONFLICT (id) DO UPDATE SET ativo = true;

-- Conferir:
SELECT d.nome, d.escopo, d.ativo, u.email FROM auth_dispositivos d JOIN auth.users u ON u.id = d.id;

-- Para cortar o acesso de um aparelho perdido: UPDATE auth_dispositivos SET ativo = false WHERE ...;
-- e trocar a senha da conta no painel.
