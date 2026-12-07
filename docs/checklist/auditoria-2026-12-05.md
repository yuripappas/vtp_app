# Auditoria do módulo Checklist (05/12/2026)

Escopo: código (`js/checklist.js`, `js/db.js`, `js/login.js`), banco de produção (somente leitura), dados reais de sessões e templates, usabilidade da tela Equipe e Meu Checklist.

## Resumo

O módulo **está rodando em produção**: as sessões são criadas todo dia, e os funcionários com template marcam e concluem. O que o time sente como "não aparece" vem de quatro causas:

1. **O Realtime do banco está desligado para a tabela `kv_store`.** O app inteiro (checklist incluído) espera receber as mudanças ao vivo e não recebe. Um celular que ficou aberto mostra dados velhos até recarregar a página: checklist que não aparece, marcação que "some", status errado.
2. **O status (pendente, em andamento, concluído) é calculado no celular, em cima desses dados velhos.** Exemplo real: a sessão da Cinara (Liderança da Produção) de 04/12 tem os 15 itens marcados no banco e continua "em andamento".
3. **Quatro pessoas ativas não têm nenhum checklist configurado**: JULIO, Ana Paula, Marcus Ucleio e Lucas Sorgato (supervisor). Para elas, a tela diz "Nenhum checklist para hoje — aguarde seu supervisor", todo dia.
4. **A "mudança do banco" (Supabase Auth, migrações de 18/11) não foi aplicada em produção.** A tabela `profiles` não existe lá, e o front publicado (`main`) ainda usa o login antigo. Ela **não** quebrou o checklist. Mas o branch local `ds/padronizacao` já tem o login novo: publicado sem as migrações, ele tranca todo mundo para fora.

O arquivo `js/checklist.js` em produção não muda desde 09/10. A queda de conclusões em 03/12 e 04/12 coincide com o deploy do Estoque (03/12, 16:39), mas esse deploy não tocou em nada do checklist. A causa provável é a combinação dos itens 1 e 2.

## Notas

| Eixo | Nota | Por quê |
|---|---|---|
| Função | **D** | Funciona com uma só tela aberta; com vários aparelhos, perde sincronização e o status fica errado |
| Design | **C** | Hierarquia boa no Meu Checklist; a tela Equipe desperdiça espaço e mostra dados crus |
| Acessibilidade | **C** | Itens com `role=checkbox` e teclado (bom); contraste falha em cabeçalhos e selos amarelos |
| Segurança | **F** | A anon key (pública no JS) lê e grava o hash da senha dos 19 usuários, além de CPF e salário |

---

## P0: crítico (o checklist não funciona direito sem isto)

### P0.1 Realtime desligado para `kv_store`
- **Evidência:** `pg_publication_tables` lista 20 tabelas em `supabase_realtime`, e `kv_store` não está entre elas. Não há migração no repositório que a adicione; ela deve ter sido ligada pelo painel um dia e saiu.
- **Efeito:** `db.subscribeRealtime()` (`js/db.js:68`) assina e nunca recebe nada. O gestor na aba Equipe não vê o progresso ao vivo, e o funcionário não vê a sessão que o gestor atribuiu depois de abrir o app.
- **Ajuste (banco):** `ALTER PUBLICATION supabase_realtime ADD TABLE kv_store;` e gravar isso numa migração, para não sumir de novo.
- **Ajuste (código, defesa):** recarregar `vtp_ck_sessoes` do servidor ao abrir o módulo e ao voltar para a aba (`visibilitychange`/`focus`). Hoje o módulo só confia no cache local.

### P0.2 Status calculado no aparelho com dados velhos
- **Evidência:** sessão `ck-auto-1796385206597-brmm` (Cinara, 04/12): 15 de 15 respostas, `status = em_andamento`, `concluidoEm = null`. O último item foi marcado às 15:20, quase 5 horas depois dos outros, por um aparelho que não tinha os outros 14 itens.
- **Causa:** `_ckRecalcStatus` (`js/checklist.js:255`) roda no cliente. O cliente manda só o diff (`resp` + `patch` de status), e o servidor aplica sem conferir.
- **Ajuste:** em `ck_aplicar_ops`, depois de aplicar as operações, recalcular `status` e `concluidoEm` de cada sessão tocada, a partir das respostas e do template. Também uma correção única para as sessões que já estão inconsistentes.

### P0.3 Senhas e dados pessoais abertos para a anon key
- **Evidência:** produção usa as policies `anon_read`/`anon_write`/`anon_update`/`anon_delete` em `kv_store`, e há 19 chaves `vtp_pass_*` lá. A anon key está no JS público.
- **Efeito:** qualquer pessoa com a URL do app pode ler o hash da senha, CPF e salário, e também trocar senhas ou apagar os checklists.
- **Ajuste:** concluir a migração do Auth (F1–F7) **junto** com o deploy do front novo, seguindo o `docs/auth-supabase-plano.md`. Não é do checklist, mas é o maior risco do app hoje.

---

## P1: alto

| # | Problema | Onde | Ajuste |
|---|---|---|---|
| P1.1 | Marcações perdidas sem aviso. Se o aparelho cria uma sessão (id A) e o servidor já tem a mesma (id B), o servidor descarta A, e as marcações feitas em A caem no `CONTINUE` | `ck_aplicar_ops` (`add` deduplicado) | Devolver o mapa `idCliente → idServidor` e reaplicar as operações pendentes no id certo |
| P1.2 | Falha de gravação tenta de novo a cada 3 s para sempre, sem nada na tela. O funcionário acha que salvou | `_ckEnviarOps` (`js/checklist.js:102`) | Indicador "sincronizando / não salvo", e aviso depois de N tentativas |
| P1.3 | As sessões só nascem quando alguém abre o módulo. Em 24/11 ninguém abriu, então não há nenhuma sessão nesse dia (buraco no Ranking e no histórico) | `_ckAutoAssign` (`js/checklist.js:1050`) | Job `pg_cron` às 04:00 gerando as sessões do dia no servidor |
| P1.4 | O template "ATENDIMENTO - ABERTURA" (id 10) tem itens com id repetido (101 e 103 duas vezes). Marcar um marca o outro, e o contador mostra 9/11 com status concluído | dados do `vtp_ck_templates` | Renumerar os itens repetidos e validar ids únicos ao salvar o template |
| P1.5 | Item "Realizar mise in place" (Auxiliar Abertura) tem prazo "até 16:30". Depois disso o funcionário fica bloqueado e a sessão nunca conclui (Paula: 04/12 pendente) | template 6 | Revisar os prazos com a operação; mostrar no card "X itens bloqueados por horário — chame o supervisor" |

## P2: usabilidade e design

**Meu Checklist (funcionário)**
- O estado vazio "Aguarde seu supervisor atribuir" fica para sempre quando não há template. Quem precisa saber é o gestor, não o funcionário. Mostrar na aba Equipe um alerta: "4 pessoas ativas sem checklist recorrente".
- Item fora do horário aparece com `opacity:.6`, e só o toque explica o bloqueio. Mostrar o cadeado e o motivo na própria linha, sem depender do toast.
- Cabeçalho do card na cor do template com texto branco: com `--yellow`, o contraste fica abaixo de 3:1 (falha WCAG AA). Usar `--fg-on-*` por cor, ou escurecer a variante.

**Equipe (gestor), conforme o print**
- "Mostrar quem não tem checklist (8)" conta os 4 gerentes e o supervisor. Filtrar só quem deveria ter checklist (funcionário, supervisor) ou quem já teve template.
- A linha mostra o perfil cru ("funcionario"); usar o rótulo do perfil ou a função ("Funcionário", "Pizzaiolo").
- "1 checklist(s) hoje": pluralizar de verdade.
- O selo "1 em aberto" usa texto `--yellow` sobre `--yellow-light` e falha no contraste. Usar `--warning-fg`.
- No desktop a barra de progresso tem cerca de 50 px e fica colada à direita, com uns 1500 px vazios no meio. Pôr o progresso e o status ao lado do nome do checklist, ou usar uma grade de 2 a 3 colunas no desktop.
- Os 4 KPIs gastam uma faixa inteira para números pequenos; podem ser uma linha compacta. Falta "Atualizado às HH:MM" e um botão de recarregar (necessário enquanto o Realtime não volta).
- Sessões "em andamento" com 100% dos itens (P0.2) aparecem amarelas: o gestor vê pendência que não existe.

**Dívida de design system** (`js/checklist.js`)
- 272 `style="..."` inline, 11 cores fixas (`#fff`, `rgba(...)`) e 6 `font-family:Inter` fixos. Funciona, mas foge do daisyUI/tema `vtp` da migração em `ds/padronizacao`. Fica para depois dos P0/P1.

---

## O que foi testado e o que não foi
- ✅ Banco de produção, só leitura: usuários, perfis de acesso, templates, sessões de 12/11 a 05/12, policies, publicação do Realtime, a RPC `ck_aplicar_ops` (existe, com grants corretos).
- ✅ Leitura do código publicado (`origin/main`) e do branch local.
- ❌ Clicar no app como funcionário em produção: bloqueado. Exigiria entrar na conta de outra pessoa ou digitar senha. Para o teste de clique, o caminho é uma cópia local com dados de teste, ou um login de teste criado por você.

## Ordem sugerida
1. Religar o Realtime do `kv_store` (1 comando, com migração), e o time volta a ver as mudanças ao vivo.
2. Servidor recalcula o status, mais a correção única das sessões inconsistentes.
3. Dedupe sem perder marcações, mais o indicador "não salvo".
4. Configurar template para JULIO, Ana Paula, Marcus e Lucas, e revisar o prazo de 16:30.
5. Corrigir os ids repetidos do template 10.
6. `pg_cron` diário das sessões.
7. Ajustes de usabilidade da Equipe e contraste.
8. Em paralelo e separado: concluir a migração do Auth (P0.3).
