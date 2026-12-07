# Migração do login para Supabase Auth — plano

> Status: **F1–F8 implementadas no código (18/11/2026), nada aplicado em produção.** Ver a seção 7
> (o que foi feito, desvios do plano, passo a passo de aplicação e volta).
> Data: 18/11/2026. Contexto: o Financeiro entra em 01/12/2026 e a folha salarial só pode ir ao ar
> depois deste plano chegar pelo menos à Fase 3 (ver `replica/cardapioweb-financeiro/architecture.md`, decisão 2).

## 0. O que o código mostra hoje

| Ponto | Onde | Consequência |
|---|---|---|
| Login confere e-mail/senha **no navegador** | `js/login.js:142` (`doLogin`) | Não existe sessão no servidor; o "login" é só `sessionStorage.vtp_session`. |
| Hash = SHA-256 **sem sal**, com legado em texto puro | `js/login.js:114-126` | Hash fraco; não dá para importar no Supabase Auth (só aceita bcrypt/argon2). |
| Hashes em `kv_store` (`vtp_pass_<id>`) | `js/login.js:162`, `:288` | `kv_store` tem `SELECT/INSERT/UPDATE/DELETE USING (true)` para anon (`20260524000001`, `…02`). **Qualquer um com a anon key lê os hashes e também pode sobrescrevê-los.** |
| Senha padrão por perfil quando não há `vtp_pass_<id>` | `js/login.js:205` (`gerente123`, `supervisor123`, `comprador123`, `123456`) | Todo usuário que nunca trocou a senha entra com a senha padrão do perfil. |
| Tokens de reset em `kv_store.vtp_reset_tokens` | `js/login.js:752-756`, `:772` | Lidos por anon: quem ler a chave troca a senha de qualquer usuário. |
| `vtp_users` e `vtp_perms` em `kv_store` | `js/data.js:67`, `js/configuracoes.js:2534` | Papel (`role`), `active` e `perms` são graváveis por anon. `gestao_usuario_valido()` e o futuro `fin_pode()` confiam nessa chave. |
| ids de usuário são **inteiros** em `vtp_users` (`id:1`), tratados como TEXT nas RPCs | `js/data.js:68`, `gestao_v2.sql:15` | O id de negócio (`responsavel_id`, `usuario_id`, `atendente_id`) é o id do `vtp_users`. |
| `profiles` **não existe em nenhuma migration** | `atendimento_schema.sql:4` diz que não existe; `js/atendimento.js:2316` consulta `profiles(id, nome, role)` | Ou existe só em produção (criada à mão) ou a transferência de conversa hoje volta vazia. **Conferir antes da Fase 1** (SQL na seção 2). |
| Um `createClient` por módulo | `js/init.js:36`, `atendimento.js:12`, `cw-api.js:17`, `marketing.js:13`, `etiquetagem.js:850`, `kds.js:63` | Com Auth, vários clientes disputam o refresh do token. Precisa virar um cliente só (`window._vtpSb`). |
| Sync do `kv_store` acontece **antes** do login | `js/init.js:33-58` | Quando o `kv_store` fechar para anon, o boot precisa restaurar a sessão primeiro e só depois sincronizar. |
| Edge Functions chamadas com `Bearer <anon key>` | `atendimento.js` (≈15 chamadas), `cp-compras.js:537`, `cp-recebimento.js:316` | Continuam funcionando (anon key é JWT válido), mas não identificam o usuário. |
| Agente de impressão e ponto de impressão usam a anon key | `print-agent/agent.js:25`, `ponto-impressao.html:86` | Quebram quando `etiq_print_jobs` fechar para anon. |
| `atd_presenca` com RLS **desligado** | `20260713120000_profiles_last_seen.sql` | Precisa ligar RLS. |

Resumo: hoje o problema não é só "quem souber o id de um gerente chama a RPC". Com a anon key dá para
**virar gerente** (editar `vtp_users`), **trocar a senha de qualquer um** (`vtp_pass_*` ou `vtp_reset_tokens`)
e **entrar com senha padrão**. O plano fecha isso em fases curtas, cada uma reversível.

---

## 1. Criar as contas no Supabase Auth sem trocar senha de todo mundo no mesmo dia

O Supabase Auth não importa SHA-256 sem sal, então não dá para copiar os hashes. A saída é
**migração no primeiro login**, feita no servidor:

### Edge Function `auth-entrar` (nova, `verify_jwt` padrão — chamada com a anon key)

1. Recebe `{ email, senha }`.
2. Com service role, lê `vtp_users` e acha o usuário pelo e-mail (minúsculo, `trim`).
   - não existe ou `active === false` → erro genérico "E-mail ou senha incorretos".
3. Se já existe conta no Auth para esse e-mail (`profiles.email`), responde `{ migrado: true }` e o
   front faz `signInWithPassword` direto (a função não confere senha nesse caso).
4. Senão, lê `vtp_pass_<id>` e compara (tempo constante) com:
   - `sha256:<hex>` → compara `sha256(senha)`;
   - texto puro (legado) → compara direto.
   - **Sem `vtp_pass_<id>` (senha padrão do perfil) → recusa** e responde `{ precisa_definir_senha: true }`.
     O front mostra "Enviamos um link para criar sua senha" e dispara o fluxo da seção 5.2. A senha padrão
     não vira senha do Supabase.
5. Senha certa → `auth.admin.createUser({ email, password: senha, email_confirm: true, app_metadata: { vtp_user_id } })`,
   insere a linha em `profiles` (seção 2) e **apaga `vtp_pass_<id>`** do `kv_store`.
6. Responde ok; o front chama `signInWithPassword(email, senha)` e passa a ter sessão real.

O Supabase guarda a senha em bcrypt. A pessoa continua usando a mesma senha; nada muda para ela.

Proteções da função:
- limite de tentativas por e-mail e por IP (tabela `auth_tentativas`, ex.: 5 erros em 15 min → bloqueia 15 min);
- mesma mensagem para "e-mail não existe" e "senha errada" (hoje `login.js:155` diz "E-mail não encontrado", o que entrega quais e-mails existem);
- log em `auth_migracao_log (vtp_user_id, quando, resultado)` para acompanhar quem já migrou.

### Prazo de convivência

- **Dia D** (deploy do novo `login.js`): todo login passa a abrir sessão Supabase. Quem estava com
  `vtp_session` antiga é deslogado uma vez (sem sessão Supabase válida → tela de login).
- Do dia D até **D+14**: `auth-entrar` aceita o hash antigo.
- **D+14**: quem não entrou recebe e-mail de convite (`auth.admin.inviteUserByEmail` /
  `generateLink('invite')`) para criar senha; `auth-entrar` deixa de aceitar hash antigo; as chaves
  `vtp_pass_*` restantes são apagadas.

### Usuários novos e troca de senha (depois do dia D)

- **Configurações → Usuários → Novo**: deixa de gravar em `vtp_users` + `vtp_pass_*`. Chama a Edge Function
  `usuarios-admin` (confere que quem chama é gerente pelo JWT) que cria a conta no Auth (convite por e-mail,
  sem senha definida pelo gerente) e a linha em `profiles`.
- **Alterar senha** (`login.js:607`): `sb.auth.updateUser({ password })`.
- `saveUserPassword`, `_hashPass`, `_checkPass`, `_defaultPass` saem do front.

---

## 2. Mapeamento `auth.uid()` ↔ id do `vtp_users`

**Decisão proposta:** o id de negócio continua sendo o id do `vtp_users` (TEXT). Nenhuma coluna existente
(`gestao_*.responsavel_id`, `kds_operadores.usuario_id`, `atd_*.atendente_id`, `est_log`…) muda.
O `auth.uid()` só serve para descobrir **quem é** o `vtp_user_id`.

### Conferir antes (no SQL Editor, só leitura)

```sql
SELECT to_regclass('public.profiles');                         -- existe?
SELECT column_name, data_type FROM information_schema.columns
 WHERE table_schema = 'public' AND table_name = 'profiles';    -- quais colunas
SELECT count(*) FROM profiles;                                  -- tem dados? de onde vieram?
SELECT count(*) FROM auth.users;                                -- já existe alguma conta?
-- e-mails repetidos ou vazios em vtp_users (bloqueiam a migração):
SELECT lower(trim(u->>'email')) e, count(*) FROM kv_store k, jsonb_array_elements(k.value) u
 WHERE k.key = 'vtp_users' GROUP BY 1 HAVING count(*) > 1 OR coalesce(lower(trim(u->>'email')), '') = '';
```

Se `profiles` existir com outro formato, a migration ajusta (renomeia o que houver para `profiles_old` e
recria); se não existir, cria. `js/atendimento.js:2316` passa a funcionar com ela.

### Tabela

```sql
CREATE TABLE profiles (
  id           UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  vtp_user_id  TEXT NOT NULL UNIQUE,         -- id do vtp_users (business key)
  email        TEXT NOT NULL UNIQUE,
  nome         TEXT NOT NULL,
  role         TEXT NOT NULL,                -- gerente | supervisor | comprador | funcionario | dispositivo
  perfil       TEXT,                         -- chave em vtp_perms
  perms        JSONB NOT NULL DEFAULT '[]',
  ativo        BOOLEAN NOT NULL DEFAULT true,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY profiles_ler ON profiles FOR SELECT TO authenticated USING (true);  -- lista de pessoas para atribuir responsáveis
-- sem policy de escrita: só RPC/Edge Function de gerente
```

### Funções base (substituem `gestao_usuario_valido` como fonte de verdade)

```sql
-- id do vtp_users de quem está logado, ou NULL
CREATE FUNCTION app_usuario_id() RETURNS TEXT LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT vtp_user_id FROM profiles WHERE id = auth.uid() AND ativo
$$;

-- igual, mas para tudo se não houver usuário ativo
CREATE FUNCTION app_exigir_usuario() RETURNS TEXT ...  -- RAISE 'Sessão expirada ou usuário inativo'

-- tem a permissão (perms do usuário, perms do perfil em vtp_perms, ou gerente)
CREATE FUNCTION app_pode(p_perm TEXT) RETURNS BOOLEAN ...
```

### Fonte de verdade de usuários e permissões

**Como ficou na implementação (desvio do rascunho original):** `vtp_users` continua sendo a fonte
de verdade de `role`, `perms` e `active`, e `vtp_perms` a dos perfis. O que muda é que, desde a F2,
o `kv_store` **não aceita escrita direta** nessas duas chaves: só as RPCs `usuarios_salvar` /
`perfis_salvar` (gerente) e `usuario_meu_perfil_salvar` (cada um, nome/telefone/foto). `profiles`
guarda só o vínculo (`auth.uid()` → `vtp_user_id`), o e-mail, uma cópia de nome/role para leitura
e o `trocar_senha`. Motivo: evita duas fontes de verdade e deixa `gestao_usuario_valido` validar
responsáveis que ainda não entraram depois da migração.

---

## 3. Trocar `p_usuario_id` por `auth.uid()` nas RPCs

### 3.1 Gestão (primeira)

RPCs que recebem `p_usuario_id`: `gestao_atividade_salvar`, `_arquivar`, `_links`, `gestao_processo_salvar`,
`_arquivar`, `gestao_rotina_salvar`, `gestao_rotina_excluir`, `gestao_balanco_abrir`, `_responder`, `_fechar`
(`20261106120000_gestao_v2.sql`, `20261107120000_gestao_balanco_escala.sql`, `20261107200000_gestao_rotina_excluir.sql`).

Em **duas etapas**, para não precisar sincronizar deploy de banco e de front no mesmo minuto:

1. **Etapa A — compatível.** Só muda o corpo de `gestao_exigir_usuario(p_usuario_id)`:
   ```sql
   v_uid := app_exigir_usuario();                       -- vem do JWT
   IF nullif(trim(p_usuario_id), '') IS NOT NULL AND trim(p_usuario_id) <> v_uid THEN
     RAISE EXCEPTION 'Usuário da sessão não confere';
   END IF;
   RETURN v_uid;
   ```
   e `REVOKE EXECUTE ... FROM anon; GRANT ... TO authenticated` em cada `gestao_*`. O front não muda
   (continua mandando `p_usuario_id`, que agora é só conferido). Também passa a exigir a permissão da aba
   (`app_pode('Gestão: Plano de Ação')` etc.), que hoje só é checada na tela.
2. **Etapa B — limpeza.** Novas assinaturas sem `p_usuario_id`, `js/gestao.js` para de mandar o parâmetro,
   `DROP` das versões antigas.

### 3.2 Financeiro (nasce certo)

O schema ainda não foi aplicado, então **não criar** a versão com `p_usuario_id`. Ajustar
`replica/cardapioweb-financeiro/schema.sql` antes do build:

```sql
CREATE FUNCTION fin_pode(p_aba TEXT) RETURNS BOOLEAN ... AS $$ SELECT app_pode('Financeiro: ' || p_aba) $$;
CREATE FUNCTION fin_exigir(p_aba TEXT) RETURNS TEXT ...   -- app_exigir_usuario() + fin_pode
```

Todas as RPCs `fin_*` sem `p_usuario_id`, `GRANT EXECUTE ... TO authenticated` só, nada para anon.
Se o Financeiro tiver que ir ao ar em 01/12 **antes** da Fase 1 estar pronta: sobe sem as abas/lançamentos
de folha (como já previsto na arquitetura), e as RPCs `fin_*` ficam com a mesma dupla etapa da Gestão.

### 3.3 KDS

`kds_entrar_usuario(p_usuario_id, p_nome, …)` (`20261028150000_kds_login_usuario.sql`) e as demais `kds_*`
seguem a mesma Etapa A/B. `p_nome` passa a vir de `profiles.nome`.

### 3.4 Demais RPCs `SECURITY DEFINER`

Levantar com:
```sql
SELECT p.proname, pg_get_function_identity_arguments(p.oid)
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.prosecdef
   AND has_function_privilege('anon', p.oid, 'EXECUTE');
```
(atd_*, ck_* de checklist, est_*, cp_*, crm_*). Mesma regra: anon perde EXECUTE, a função passa a ler
o usuário de `app_usuario_id()` quando precisar dele.

---

## 4. Ordem de fechamento das policies

Cada passo é uma migration própria, com o script de volta (`CREATE POLICY ... TO anon ...`) escrito junto.
O padrão de troca é: `DROP POLICY "anon_*"` e recriar a mesma regra `TO authenticated` (e, onde fizer
sentido, `USING (app_usuario_id() IS NOT NULL)` para barrar usuário inativo com token ainda válido).

| Passo | O que muda | O que quebra / precisa estar pronto antes |
|---|---|---|
| **F1 — Login novo** | `profiles`, `app_*`, Edge Function `auth-entrar`; `login.js` usa Supabase Auth; **um cliente Supabase só** (`window._vtpSb`, os outros módulos passam a usá-lo); `init.js` restaura a sessão antes do sync | Abas abertas com o JS antigo: forçar reload (subir `?v=`). Nenhuma policy muda ainda. |
| **F2 — Fechar segredos no kv** | `kv_store`: anon e authenticated sem `SELECT/INSERT/UPDATE/DELETE` em `vtp_pass_%` e `vtp_reset_tokens`; escrita em `vtp_users` e `vtp_perms` só via RPC | O sync genérico (`db._set`) de `vtp_users`/`vtp_perms` passa a falhar → `configuracoes.js` (salvar usuário, perfis) e `login.js:salvarPerfil` precisam usar as RPCs **no mesmo deploy**. O "esqueci minha senha" antigo para de funcionar → seção 5.2 entra junto. |
| **F3 — Gestão e Financeiro por Auth** | Etapa A da seção 3 nas `gestao_*`; `fin_*` só `authenticated` | Ninguém, se F1 estiver no ar (todo mundo logado tem sessão). **Folha salarial liberada a partir daqui.** |
| **F4 — KDS** | `kds_*` RPCs e leitura de `kds_pizzas`/`kds_pedidos`/`kds_jornadas` `TO authenticated` | Tablets precisam estar logados (seção 5.1). O realtime respeita RLS: o canal só recebe eventos se o cliente tiver a sessão (resolvido pelo cliente único da F1). |
| **F5 — Impressão** | `etiq_print_jobs` `TO authenticated` | **`print-agent` (Raspberry) e `ponto-impressao.html` quebram.** Antes: criar usuário de dispositivo `impressora@…` (`role = 'dispositivo'`), login no agente com `signInWithPassword` (senha em `.env` do Raspberry, refresh automático do supabase-js) e policy que deixa `dispositivo` mexer só em `etiq_print_jobs`. Não usar service role no Raspberry (é acesso total ao banco num aparelho na loja). |
| **F6 — Tabelas operacionais** | `est_*`, `cp_*`, `crm_*`, `cw_pedidos`, `vd_repasses`, `ifood_cache`, `gestao_*` (leitura), `atd_*`; ligar RLS em `atd_presenca`; buckets do Storage (`atd_midias`, mídias de marketing) | Edge Functions com service role (`cw-sync`, `cw-webhook`, `crm-sync`, `webhook-*`, `enviar-mensagem`, `gerar-resposta`, `ifood-reviews`, `limpar-midias`, `ig-token-refresh`, `mcp-relatorios`…) **não quebram**: service role ignora RLS. Os crons do `pg_cron` que chamam Functions com a anon key também não (o gateway aceita a anon key). Conferir função por função se alguma usa a anon key para ler/gravar tabela (grep `SUPABASE_ANON_KEY` nas functions). |
| **F6b — `mkt_creator_*`** | — | **Conferir antes**: se existe portal externo dos criadores usando anon key + OTP (`mkt_creator_sessions`, `mkt_creator_otp_codes`), essas tabelas não podem ir para `authenticated`; o portal precisa passar por RPCs próprias que validam a sessão OTP. Não achei o portal neste repositório. |
| **F7 — `kv_store` inteiro** | `kv_store` `TO authenticated` (exceto as chaves já fechadas na F2) | O boot sem sessão não consegue mais sincronizar → tela de login antes de qualquer dado (já preparado na F1). Modo offline continua com o `localStorage` do último sync. |
| **F8 — Edge Functions identificam o usuário** | front chama Functions com `sb.functions.invoke` (manda o JWT do usuário); Functions chamadas pelo app (`enviar-mensagem`, `wpp-connect`, `ler-nota`, `gerar-resposta-preview`, `corrigir-mensagem`…) passam a validar `auth.getUser()` | Hoje qualquer um com a anon key consegue mandar WhatsApp pela `enviar-mensagem`. Pode andar em paralelo com F6. |

F1 → F2 → F3 são o caminho crítico para a folha. F4 em diante pode vir depois de 01/12.

---

## 5. Riscos

### 5.1 Sessão nos tablets do KDS

- **Muda o comportamento:** hoje a sessão está em `sessionStorage` (fecha a aba, sai). O Supabase guarda
  a sessão em `localStorage` com refresh token: o tablet fica logado com a última pessoa por dias.
  Como o KDS registra o operador pelo usuário logado (`kds.js:718`), as pizzas iriam para o nome errado.
- **Proposta (mantém a regra "só entra no KDS quem tem login no app"):**
  - botão **"Trocar operador"** no KDS = encerra a jornada + `signOut()` + tela de login;
  - fechamento automático às 23h (horário da loja): encerra jornadas abertas e faz `signOut()` nos tablets;
  - JWT de 1h (padrão) e refresh automático; queda de internet só atrasa o refresh, não derruba a tela.
- Alternativa (não recomendada agora): conta de dispositivo por tablet + escolha do operador na tela.
  É mais prático no balcão, mas volta a confiar num id vindo do navegador.

### 5.2 Reset de senha (`_verificarResetToken`)

- O fluxo atual (`login.js:737-849`) é inseguro hoje: tokens legíveis por anon em `vtp_reset_tokens`.
  Sai inteiro na F2.
- Novo fluxo: `sb.auth.resetPasswordForEmail(email, { redirectTo: 'https://app.vaiterpizza.com' })` →
  link do Supabase → evento `PASSWORD_RECOVERY` no `onAuthStateChange` → tela "Nova senha" →
  `sb.auth.updateUser({ password })`.
- Usuário que **ainda não migrou** (não tem conta no Auth) pede reset: a Edge Function `auth-entrar`
  (ação `reset`) cria a conta sem senha e envia o link de convite/recuperação.
- **E-mail:** o SMTP padrão do Supabase manda poucos e-mails por hora e só para membros do time.
  Configurar SMTP próprio (ex.: Resend) **ou** o *Send Email Hook* do Supabase apontando para o webhook do
  n8n que já envia o e-mail de reset hoje. Sem isso o reset não chega.
- Configurar em Auth → URL Configuration: Site URL `https://app.vaiterpizza.com` e redirect permitido.

### 5.3 Usuários inativos

- `auth-entrar` recusa `active === false` (não cria conta).
- Desativar alguém (RPC `usuarios_salvar`) passa a: `profiles.ativo = false` + `auth.admin.updateUserById(id, { ban_duration: '876000h' })`
  (via `usuarios-admin`). O banimento impede novo login e refresh.
- O access token que já está na mão da pessoa vale até 1h; por isso as RPCs e as policies checam
  `app_usuario_id()` (que exige `ativo`), e o efeito é imediato no banco.
- Reativar = `ativo = true` + `ban_duration: 'none'`.

### 5.4 Outros

| Risco | Tratamento |
|---|---|
| E-mails repetidos ou vazios em `vtp_users` | Rodar a consulta da seção 2 antes da F1 e corrigir à mão. |
| Login compartilhado (ex.: um e-mail de "cozinha" usado por várias pessoas) | Levantar com o gerente antes da F1; cada pessoa precisa de conta própria para a auditoria e o KDS fazerem sentido. |
| Gerente troca o e-mail de alguém em Configurações | Passa a ir por `usuarios-admin` (`updateUserById({ email })`), senão o login quebra. |
| Senha padrão do perfil | Não migra (seção 1, passo 4); a pessoa recebe link para criar senha. Avisar a equipe no dia D. |
| `auth-entrar` vira um "oráculo" de senha | Limite de tentativas + mensagem genérica + desligar o caminho do hash antigo em D+14. |
| Vários `createClient` brigando pelo refresh | Cliente único na F1 (pré-requisito da F4 por causa do realtime). |
| Hashes `vtp_pass_*` já expostos (SHA-256 sem sal, quebráveis offline) | Tratar senhas atuais como possivelmente vazadas: depois da F2, recomendar troca de senha para gerente e supervisor. |
| Rollback | Cada passo tem o script inverso; F1 pode voltar ao `login.js` antigo enquanto F2 não tiver rodado (a partir da F2 os hashes antigos são apagados, então o rollback do login vira "reset por e-mail"). |

---

## 6. O que precisa de decisão

1. Aprovar a migração no primeiro login com prazo de **14 dias** (ou outro prazo).
2. Provedor de e-mail para reset/convite: SMTP próprio ou *Send Email Hook* → n8n.
3. KDS: login pessoal + "Trocar operador" + logout às 23h (proposto) ou conta por tablet.
4. Agente de impressão com usuário de dispositivo (proposto) ou outra solução.
5. Calendário: F1–F3 antes da folha; F4–F8 depois de 01/12.

---

## 7. Implementação F1–F8 (18/11/2026)

Escopo aprovado: todas as fases (F1–F8). Nada foi aplicado em produção nem publicado; nada commitado.

### Decisões usadas (padrões; podem ser trocadas)

| Decisão | Padrão usado |
|---|---|
| Prazo de convivência das senhas antigas | 14 dias (secret `AUTH_MIGRACAO_ATE` na `auth-entrar`) |
| E-mail de reset | **nenhum por enquanto.** "Esqueci minha senha" só orienta a pedir ao gerente; o gerente define uma senha provisória em Configurações → Usuários e a pessoa cria a própria no próximo login. O fluxo antigo por link foi desligado. |
| Senha padrão do perfil (`gerente123` etc.) | aceita uma última vez para criar a conta, mas o app só abre depois de a pessoa criar uma senha própria |
| KDS | login pessoal; menu "Trocar operador" (encerra a jornada e sai); saída automática na primeira passagem das 23h depois de entrar |
| Impressão | conta de **dispositivo** no Supabase Auth (`auth_dispositivos`, escopo `impressao`), só enxerga `etiq_print_jobs`; agente entra com `signInWithPassword` (senha no `.env`); Ponto de Impressão tem tela de acesso. Sem service role no aparelho. |
| F6b `mkt_creator_*` | **não fechadas.** O portal externo dos criadores não está neste repositório; se existir e usar a anon key, fechar quebraria. Bloco 10 do SQL de conferência mostra se há uso. |

### Desvios do rascunho

- `vtp_users` continua a fonte de verdade de perfil/permissões/ativo (fechado para escrita direta desde a F2);
  `profiles` só liga `auth.uid()` ao `vtp_user_id` (ver seção 2).
- F4–F7 usam uma ferramenta de fechamento genérica (`auth_fechar_tabela`, `auth_fechar_funcao`,
  `auth_reabrir_fase`, criada na F4): troca cada policy de anon/public pela **mesma regra** só para
  `authenticated` + `app_logado()`, tira os GRANTs do anon e guarda o estado original em
  `auth_fechamento`. A volta de cada fase é `SELECT auth_reabrir_fase('fN')`, exata. Pega também
  tabelas que só existem em produção.
- Toda policy nova exige **usuário do app logado e ativo** (`app_logado()`), não só "authenticated":
  a conta de dispositivo é authenticated e não deve ver nada além da fila de impressão.
- Com a F7, o boot **não sincroniza sem sessão**; login e logout recarregam a página.
- F8 não tem migration: é código das Edge Functions (`exigirUsuarioApp`). A volta é publicar de novo
  a versão anterior das funções (as 3 linhas marcadas "F8 do Supabase Auth" em cada uma).

### Arquivos

| Arquivo | O que faz |
|---|---|
| `scripts/auth-conferir-producao.sql` | conferência só de leitura (profiles, contas no Auth, e-mails, senhas; e para F4–F7: tabelas, RPCs e uso do portal de criadores) |
| `supabase/migrations/20261118120000_auth_f1_profiles.sql` | `profiles`, `auth_tentativas`, `auth_migracao_log`, funções `app_*` |
| `supabase/migrations/20261118130000_auth_f2_kv_protegido.sql` | policies novas do `kv_store`, RPCs `usuarios_salvar`, `perfis_salvar`, `usuario_meu_perfil_salvar`; apaga `vtp_reset_tokens` |
| `supabase/migrations/20261118140000_auth_f3_gestao.sql` | `gestao_exigir_usuario` pelo JWT; `gestao_*` só authenticated |
| `supabase/migrations/20261118150000_auth_f4_kds.sql` | `app_logado()`, ferramenta de fechamento, `kds_entrar_usuario` pela sessão, tabelas e RPCs `kds_*` fechadas |
| `supabase/migrations/20261118160000_auth_f5_impressao.sql` | `auth_dispositivos`, `app_dispositivo()`, `etiq_print_jobs` só para usuário logado ou dispositivo de impressão |
| `supabase/migrations/20261118170000_auth_f6_operacional.sql` | todas as demais tabelas do public (exceto `mkt_creator_*`, `fin_*`, `kv_store`), views, `profiles`, Storage (`atd-midias`, `cp-anexos`) e RPCs que o anon executava |
| `supabase/migrations/20261118180000_auth_f7_kv_store.sql` | `kv_store` só para usuário logado |
| `supabase/rollback/*.down.sql` | volta de cada migration — rodar na ordem inversa (F7 → F1) |
| `supabase/functions/auth-entrar/`, `usuarios-admin/` | login/migração/troca de senha; gerente define senha provisória e sincroniza o Auth |
| `supabase/functions/_shared/auth-comum.ts` | partes comuns + `exigirUsuarioApp` (F8) |
| 9 Edge Functions chamadas pelo app (`gerar-resposta`, `corrigir-mensagem`, `enviar-mensagem`, `gerar-resposta-preview`, `ler-nota`, `cw-status`, `wpp-connect`, `ifood-reviews`, `diag-ig`) | F8: recusam quem não é usuário do app logado (aceitam service role) |
| `scripts/auth-criar-dispositivo-impressao.sql` | liga a conta de dispositivo criada no painel |
| `scripts/auth-d14-encerrar-migracao.sql` | D+14: lista quem não migrou e apaga os hashes antigos |
| `js/config.js` | `vtpSb()` (cliente único) e `vtpBearer()` (JWT da sessão para `fetch` às functions) |
| `js/init.js` | só sincroniza com sessão |
| `js/login.js` | login pelo Auth (recarrega ao entrar/sair), "Crie sua senha", troca de senha, esqueci a senha; módulo `financeiro` nas permissões |
| `js/db.js`, `js/data.js` | `vtp_users`/`vtp_perms` gravados só pelas RPCs |
| `js/configuracoes.js` | usuários pela RPC + `usuarios-admin`; grupo Financeiro (4 abas) na árvore de perfis |
| `js/kds.js` | "Trocar operador" e saída às 23h |
| `js/atendimento.js`, `cp-compras.js`, `cp-recebimento.js` | chamadas às functions com o JWT do usuário |
| `js/cw-api.js`, `marketing.js`, `etiquetagem.js` | cliente único |
| `print-agent/agent.js`, `README.md` | login da conta de dispositivo (`.env`) |
| `ponto-impressao.html` | tela de acesso do dispositivo |

### Passo a passo de aplicação (na ordem)

**Bloco A — login (F1–F3)**
1. **Conferir**: rodar `scripts/auth-conferir-producao.sql` e guardar o resultado. Corrigir e-mails
   repetidos/vazios em `vtp_users`. Olhar os blocos 8–10 (o que F4–F7 vão fechar; uso do portal de criadores).
2. **Painel do Auth**: e-mail/senha ligado; desligar "Allow new users to sign up"; senha mínima 6.
3. **Edge Functions**: `supabase functions deploy auth-entrar` e `usuarios-admin`;
   `supabase secrets set AUTH_MIGRACAO_ATE=<D+14, ex. 2026-12-03T23:59:59-03:00>`.
4. Aplicar **F1** e **F2**, e **publicar o front logo em seguida** (entre os dois, o front antigo não loga
   nem salva usuários). Todos saem uma vez e entram com a mesma senha.
5. **Gerente entra** e testa Configurações → Usuários (editar alguém; definir senha provisória de um usuário de teste e entrar com ele).
6. Aplicar **F3** e salvar algo na Gestão.

**Bloco B — KDS e impressão (F4–F5)**
7. Aplicar **F4**. Nos tablets do KDS: recarregar e entrar com o login pessoal; testar "Trocar operador".
8. Criar a conta de dispositivo no painel (ver `scripts/auth-criar-dispositivo-impressao.sql`); colocar
   o `agent.js` novo + `.env` no aparelho do agente e reiniciar; no tablet do Ponto de Impressão, abrir a
   página e entrar com a conta. Conferir que continua imprimindo (a fila ainda está aberta).
9. Aplicar **F5** e rodar **logo em seguida** o INSERT do script do dispositivo. Imprimir uma etiqueta de teste.

**Bloco C — resto do banco (F6–F8)**
10. Aplicar **F6**. Passar pelos módulos com um usuário comum (Estoque, Compras com foto de nota, Checklist,
    Omnichannel com mídia, Vendas/CMV, Gestão). Se algo parar, `auth_reabrir_fase('f6')` volta tudo.
11. Aplicar **F7**. Abrir o app numa aba anônima: deve ir direto ao login sem carregar dados.
12. **F8**: publicar as 9 functions alteradas (`supabase functions deploy <nome>` para cada uma).
    Testar no Omnichannel (enviar mensagem, gerar resposta, status do WhatsApp, avaliações do iFood),
    Compras (ler nota) e KDS (status do pedido no CW).
13. **D+14**: `scripts/auth-d14-encerrar-migracao.sql` (bloco 2 comentado; descomentar depois de conferir o 1).

**Volta**: na ordem inversa — F8 (publicar as functions anteriores) → `supabase/rollback/` F7, F6, F5,
F4, F3, F2, F1 — e voltar o front anterior. Depois da F2 os hashes de quem migrou já foram apagados;
voltar o login para essas pessoas vira "gerente define senha".

### Pendências conhecidas

- **`mkt_creator_*` e o bucket `mkt-midias` continuam abertos para a anon key** (F6b), assim como as
  funções `mkt_*`. Fechar quando se souber como o portal dos criadores acessa o banco.
- **Functions chamadas pelo pg_cron** (`cw-sync`, `crm-sync`, `limpar-midias`) ainda aceitam a anon key
  (o cron manda a anon key). Sincronizar por chamada é inofensivo, mas dá para passar a exigir um token
  de cron como já faz a `ig-token-refresh`. Webhooks (`cw-webhook`, `webhook-*`) e `mcp-relatorios` têm autenticação própria e não mudaram.
- RPCs operacionais sem checagem de usuário (estoque, compras, checklist, KDS) ficam acessíveis a
  qualquer conta authenticated — inclusive a de dispositivo, se a senha vazar. Não é pior que hoje (anon),
  mas o ideal é cada uma chamar `app_exigir_usuario()`.
- KDS: `kds_iniciar`/`kds_finalizar`… ainda recebem `p_operador` do tablet; um usuário logado poderia
  agir como outro operador. Fechar exige conferir `p_operador` contra a sessão em cada RPC.
- Gestão: as RPCs ainda não conferem a **permissão da aba**, só o usuário ativo; Etapa B (tirar `p_usuario_id`) pendente.
- Login offline não existe mais (antes conferia o hash guardado no aparelho). Com sessão salva, o app abre offline com os dados em cache.
- Mudança em `vtp_perms` recusada pelo servidor volta o cache, mas não o `PERMS` em memória até recarregar.
