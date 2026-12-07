# Arquitetura: Financeiro VTP (as funcionalidades do Financeiro do Cardápio Web dentro do app da VTP)

Base: `recon.md` e `features.csv` desta pasta. Schema: `schema.sql`, ainda um rascunho que não
foi rodado em nenhum Postgres. Ele vira a primeira migration do build e precisa ser testado
numa transação desfeita, como foi feito na Gestão com o `scripts/gestao-testes.sql`.

## Stack

Não há stack nova: o módulo entra no app que já existe. O clone precisa das funcionalidades
do Cardápio Web, não da arquitetura dele.

| camada | escolha | por quê |
| --- | --- | --- |
| web | JS puro em `js/fin-*.js`, um módulo a mais no `index.html` (rota `#financeiro`) | é como o app inteiro já é feito; sem build |
| UI | daisyUI 5 + tema vtp (`css/daisy.css`, `ds.css`), branch `ds/padronizacao` | design system em migração; o financeiro já nasce nele |
| gráficos | Chart.js 4.4.1 (já carregado) | rosca, barras + linha |
| planilhas | xlsx 0.18.5 (já carregado) | importar CSV/XLSX e exportar |
| banco | Postgres no Supabase do app | um banco só |
| acesso | RPC `SECURITY DEFINER` com checagem `fin_pode(aba)`; usuário pelo JWT (`auth.uid()` → `profiles`) | Supabase Auth F1–F3 (`docs/auth-supabase-plano.md`); só `authenticated` executa |
| arquivos | bucket privado `fin-anexos` + Edge Function `fin-anexo` (URL assinada) | boleto e comprovante não podem ficar públicos |
| jobs | pg_cron (já em uso) + triggers | receitas das vendas e das compras sem intervenção manual |
| hospedagem | a mesma do app (GitHub Pages / CNAME) | nada muda |

Fica de fora do pacote padrão: pagamentos (Stripe) e e-mail. Este é um módulo interno, não um produto.

## Schema

9 tabelas novas (`fin_*`), 2 views, 1 bucket; 22 RPCs, 1 Edge Function e 3 automáticos. Ver `schema.sql`.

| tabela | telas | observação |
| --- | --- | --- |
| `fin_contas` | S14 | só uma conta padrão (índice único parcial) |
| `fin_categorias` | S15, S16 | árvore de 3 níveis por trigger; `cat_insumo` liga o CMV à categoria de insumo |
| `fin_centros_custo` | S17 | |
| `fin_formas_pagamento` | S19a | formas do financeiro |
| `fin_destinos_venda` | S19b | só a conta de destino por canal ou método. Taxa e prazo **não** ficam aqui |
| `fin_series` | S04 | parcelado / recorrente |
| `fin_lancamentos` | S01–S05, S09 | `valor_total` é coluna gerada; `origem_ref` único garante a idempotência |
| `fin_rateios` | S04 | soma = valor, verificada por constraint trigger deferida |
| `fin_transferencias` | S06 | contas diferentes |
| (log) `est_log` | todas | usa o trigger de log que o app já tem |

**Regras de acesso.** RLS ligado e **nenhuma** policy para anon. Toda leitura e escrita passa
por RPC, e cada uma começa com `fin_exigir('<aba>')` (o usuário vem da sessão do Supabase Auth, não do navegador). As permissões são por aba,
como na Gestão: `Financeiro: Lançamentos`, `Financeiro: Fluxo de caixa`,
`Financeiro: Análises`, `Financeiro: Configurações`. Gerente sempre tem acesso.

**Fontes únicas (regra dos dados unificados).** O financeiro não cria nenhuma lista própria:
- **Fornecedor e funcionário** vêm de `vtp_suppliers` / `vtp_funcionarios` (kv). O lançamento guarda
  `favorecido_tipo + favorecido_id + favorecido_nome` (nome congelado, como já faz o `cp_compras`).
  O cadastro de fornecedor existente em Configurações ganha os campos tipo de pessoa, CPF/CNPJ,
  razão social, tipo e chave PIX. Não existe uma tela de fornecedores do financeiro.
- **Taxas e prazos de recebimento** vêm da configuração de canais e formas que o
  `vendas-canais.js` já usa e que já foi conferida com os extratos.
- **Categorias de insumo** vêm de `vtp_emp_cat_insumo` (via `cat_insumo`).

Dinheiro em `NUMERIC(14,2)` e não em centavos inteiros: vendas, compras e repasses já são
`NUMERIC(14,2)`. Converter só no financeiro criaria arredondamentos diferentes entre módulos.

## API

Todas são RPCs (`sb.rpc(...)`) sem `p_usuario_id`: o servidor lê o usuário do JWT. Coluna "quem" = aba exigida.

### Lançamentos (F01–F08)

| RPC | faz | quem | entrada | saída | fluxo |
| --- | --- | --- | --- | --- | --- |
| `fin_lancamentos_listar` | lista paginada + chips de totais | Lançamentos | `{aba: pagar\|receber\|todos, de, ate, regime: caixa\|competencia, contas[], busca, filtros{status, categoria, centro, favorecido, forma, origem, tipo_lancamento, valor_min/max}, pagina, por_pagina}` | `{linhas[], totais{vencidos, vence_hoje, a_vencer, pagos, total}, total_linhas}` | F01 |
| `fin_lancamento_obter` | um lançamento com rateios, série e anexos | Lançamentos | `id` | lançamento | F02 |
| `fin_lancamento_salvar` | cria; se parcelado/recorrente, cria `fin_series` + N ocorrências | Lançamentos | `{tipo, descricao, valor, conta_id, vencimento, competencia?, favorecido{tipo,id,nome}?, forma_id?, rateios[{categoria_id, centro_id?, valor}], baixa{pago_em, juros, multa, desconto, taxas}?, serie{tipo, frequencia, quantidade}?, obs}` | `{ids[]}` | F02–F04 |
| `fin_lancamento_editar` | edita; em série pergunta o escopo | Lançamentos | `id, dados, escopo: este\|proximos\|todos` | qtde | F04 |
| `fin_lancamentos_excluir` | exclusão lógica | Lançamentos | `ids[], escopo` | qtde | F05 |
| `fin_lancamentos_baixar` | marca pago/recebido | Lançamentos | `ids[], {pago_em, juros?, multa?, desconto?, taxas?}` | qtde | F05 |
| `fin_lancamentos_estornar` | volta para em aberto | Lançamentos | `ids[]` | qtde | F05 |
| `fin_lancamentos_editar_lote` | troca conta, categoria, centro ou vencimento em vários | Lançamentos | `ids[], campos` | qtde | F05 |
| `fin_lancamentos_importar` | valida (simular) e grava CSV/XLSX lido no navegador | Lançamentos | `linhas[], simular` | relatório por linha + cadastros a criar | F08 |
| `fin_transferencia_salvar` / `_excluir` | | Lançamentos | `{data, valor, origem, destino, descricao, obs}` | id | F07 |
| `fin-anexo` (Edge Function) | upload e URL assinada (5 min) | Lançamentos | `lancamento_id, arquivo` | `{path}` / `{url}` | F02 |

Exportar (S01, S08) é feito no navegador com xlsx a partir do retorno da listagem ou do fluxo. Não precisa de rota.

### Fluxo de caixa e análises (F09, F10)

| RPC | faz | quem | entrada | saída |
| --- | --- | --- | --- | --- |
| `fin_fluxo` | matriz árvore × período | Fluxo de caixa | `de, ate, regime, modo: previsto\|realizado\|ambos, agrupar: dia\|semana\|mes\|trimestre\|semestre\|ano, dimensao: categoria\|centro, contas[]` | `{colunas[], saldo_inicial[], arvore[{id, nome, cor, nivel, valores[], total, filhos[]}], transferencias[], saldo_final[], saldo_total[]}` |
| `fin_fluxo_celula` | lançamentos de uma célula | Fluxo de caixa | `no, de, ate, regime, modo, contas[]` | linhas (S09) |
| `fin_analise` | rosca + tabela de % | Análises | `tipo: pagamentos\|recebimentos, dimensao: categoria\|centro\|favorecido, de, ate, regime, modo, contas[]` | `{itens[{id, nome, cor, valor, pct, filhos[]}], total}` |

Gráfico (S10) e calendário (S11) usam o mesmo `fin_fluxo` (`agrupar=dia`): sem rota extra.
A análise vertical e a horizontal são calculadas no navegador em cima da matriz.

**Regras do fluxo:**
- **Regime caixa:** a data de cada lançamento é `pago_em` quando já foi pago, e `vencimento` quando está em aberto.
- **Regime competência:** a data é sempre `competencia`.
- **Previsto:** lançamentos em aberto. **Realizado:** lançamentos pagos.
- **Saldo inicial:** saldo das contas filtradas na véspera do período (`fin_v_saldos` + movimentos até `de − 1`).
- **Receitas de venda:** a taxa aparece como despesa na `categoria_taxa_id` do destino, para a DRE bater com o original.

### Configurações (F11)

| RPC | faz | quem |
| --- | --- | --- |
| `fin_config_listar` | contas com saldo, categorias (árvore), centros, formas e destinos | Configurações (contas e categorias também liberadas para Lançamentos, no modo leitura) |
| `fin_conta_salvar`, `fin_categoria_salvar`, `fin_centro_salvar`, `fin_forma_salvar`, `fin_destino_salvar` | upsert | Configurações |
| `fin_cadastro_excluir` | exclusão lógica; recusa se houver lançamento em aberto usando o cadastro, e sugere desativar | Configurações |

### Automáticos (o PDV alimentando o financeiro, versão VTP)

| gatilho | quando | faz | `origem_ref` |
| --- | --- | --- | --- |
| trigger `AFTER INSERT/UPDATE` em `vd_repasses` | ao registrar ou importar um repasse (iFood, 99Food) | 1 **receita** por repasse: vencimento = `data_repasse`; valor = vendas brutas da semana; taxas = bruto − `valor_estimado`; quando `valor_pago` é preenchido, dá baixa e as taxas viram bruto − `valor_pago` | `repasse:<id>` |
| pg_cron `fin_sincronizar_vendas_dia` | 23h50 e 04h00 (fora da janela de sync 17h–23h) | 1 **receita** por dia e por forma direta (Pix, Pix automático, cartão online, dinheiro, maquininha) a partir de `cw_pedidos.payments`; taxa e prazo vêm da config de vendas-canais; vencimento = dia + prazo | `venda:<dia>:<metodo>` |
| trigger em `cp_compras` (inserção / exclusão lógica) | compra lançada no Compras | 1 **despesa** para o fornecedor, rateada por `cp_compra_itens.categoria` → `fin_categorias.cat_insumo`; vencimento = data da compra + `prazoPagamento` do fornecedor | `compra:<id>` |

Regra de reprocessamento: os automáticos fazem upsert por `origem_ref` **só** quando
`editado_manual = false` e o lançamento ainda não foi pago. Se alguém editou ou deu baixa,
a fonte não sobrescreve; ela grava um aviso de divergência no log.

Webhooks de entrada e de saída: nenhum. As únicas APIs externas são as que o app já usa
(Cardápio Web via `cw-sync`).

## As partes que mordem

- **Fuso horário:** tudo em `DATE`, com "hoje" = `fin_hoje()` (America/Maceio, sem horário de
  verão). O vencido/vence hoje nunca sai de `CURRENT_DATE` (UTC): depois das 21h ele viraria o
  dia antes da hora. Os pedidos de `cw_pedidos` (timestamptz) são cortados por dia no fuso da loja.
- **Recorrência e calendário:** mensal a partir do dia 31 cai no último dia do mês
  (`+ interval '1 month'` faz isso); quinzenal = +15 dias. Parcelado: competência fixa.
  Recorrente: competência anda junto com o vencimento (regra vista no app).
- **Arredondamento do parcelado:** no original o valor digitado se repete em cada parcela. Fica
  igual (não divide), e o texto do formulário deixa isso explícito.
- **Idempotência:** índice único em `origem_ref`; pg_cron pode rodar duas vezes e um repasse pode
  ser reimportado sem duplicar. A importação de CSV tem modo simular antes de gravar.
- **Concorrência:** duas pessoas dando baixa no mesmo lançamento → `UPDATE ... WHERE pago_em IS NULL`;
  quem chega depois recebe "já estava pago". O rateio é regravado inteiro dentro da transação, e a
  verificação da soma é deferida até o commit.
- **Segurança (risco principal, que não depende do financeiro):** o app não usa Supabase Auth.
  `p_usuario_id` vem do navegador e a anon key é pública. O financeiro fecha a leitura direta das
  tabelas, o que já é melhor que o resto do app. Mesmo assim, quem souber o id de um gerente
  consegue chamar as RPCs. Com folha salarial e saldo bancário envolvidos, a correção de verdade
  é migrar o login para Supabase Auth e trocar `p_usuario_id` por `auth.uid()`. Fica proposta
  como tarefa separada; o financeiro já nasce isolado em RPCs para essa troca ser só na checagem.
- **Desempenho do fluxo:** um ano por dia (365 colunas × ~170 categorias) é calculado no banco
  com `generate_series` + `GROUP BY` sobre os índices de data. Acima de 2 anos, o agrupamento
  por dia fica bloqueado na tela.
- **Tamanho de arquivo:** anexos até 10 MB (PDF e imagem); importação até 3.000 linhas, como no original.
- **Dados sensíveis (LGPD):** CPF e PIX de funcionário ficam no cadastro de funcionários
  existente, que hoje está no kv aberto. Isso é um problema do RH e não deve ser copiado para o
  financeiro: o lançamento guarda só o id e o nome.
- **Migração do histórico do Cardápio Web:** exportar de lá e importar aqui (F08). Os nomes de
  categoria, centro e fornecedor que não forem encontrados viram cadastros novos, e a simulação
  mostra antes quais seriam criados, para não duplicar fornecedores com grafia diferente.

## Ordem de construção

Cada marco termina com protótipo aprovado → migration → testes SQL (transação desfeita) → tela.

1. **Fatia vertical (contas a pagar ponta a ponta, sem polimento)**
   - Telas: S14 (só contas), S15 (só listar e criar), S01, S04 (único, 1 categoria, toggle Pago).
   - Tabelas: `fin_contas`, `fin_categorias`, `fin_lancamentos`, `fin_rateios`.
   - RPCs: `fin_config_listar`, `fin_conta_salvar`, `fin_categoria_salvar`, `fin_lancamentos_listar`,
     `fin_lancamento_salvar`, `fin_lancamentos_baixar/estornar`.
   - Prova: lançar a conta de luz, ver nos chips como "a vencer", dar baixa e ver o saldo do C6 mudar.

2. **Obrigatórias (must)**
   - **2a. Lançamentos completos:** S02, S03, S05, rateio N linhas, competência, juros, multa e
     desconto, editar e excluir, regime caixa × competência, filtro de contas, busca, navegador de
     período, transferência (S06).
   - **2b. Séries:** `fin_series`, parcelado e recorrente, edição e exclusão por escopo.
   - **2c. Cadastros:** campos financeiros no fornecedor existente; funcionário como favorecido;
     centros de custo; formas; plano de contas importado da VTP (167 categorias, com cores).
   - **2d. Receitas automáticas:** destinos (S19b), trigger de repasses e cron das vendas do dia.
   - **2e. Fluxo de caixa S08 + S09:** árvore, agrupamentos, previsto e realizado, clique na célula.
   - **2f. Análise de pagamentos por categoria (S12).**
   - **2g. Permissões por aba** em Configurações → Usuários / Perfis.

3. **Desejáveis (should), depois as opcionais (could)**
   - **Should:** filtros avançados, salvar e lançar outra, criar fornecedor na hora, ações em lote,
     anexos, importação com simulação, exportação, compra → conta a pagar, S10 gráfico, S11
     calendário, análises por centro e por favorecido, análise de recebimentos.
   - **Could:** análise vertical e horizontal, drill-down nas análises, alerta de vencimento no
     módulo Alertas, layout mobile das listas (o original é só desktop), auditoria na tela.

4. **Correções do replica-entrepreneur**: quando ele rodar. Já há candidatos vindos do recon:
   drill-down nas análises, conta a pagar automática a partir da compra, e um previsto de
   recebimento mais fiel usando as taxas reais dos extratos.

## Decisões (fechadas com o usuário em 2026-11-18)

1. **Quem acessa:** só gerente + quem receber `Financeiro: *` por aba.
2. **Supabase Auth vem antes da folha salarial.** Os lançamentos de salário, complemento, VT,
   FGTS e INSS (categoria 4.9 e favorecidos do grupo Funcionário) só entram no app depois que
   o login estiver no Supabase Auth e `fin_pode` usar `auth.uid()`.
3. **Corte:** importar **todo** o histórico do Cardápio Web e operar já no app da VTP.
   Atualizado em 18/11: o go-live foi **antecipado para assim que estiver pronto** ("pode ser já
   de agora"), em vez de 01/12, e o Auth inteiro (F1–F8) também entra hoje. O plano de corte
   abaixo continua valendo; só a data muda. O Cardápio Web fica só para consulta.

## Plano de corte (go-live 01/12/2026)

Hoje é 18/11, faltam 13 dias. O tamanho estimado no recon é **M (algumas semanas)**, então nem
toda a matriz cabe até 01/12. O corte entra com o mínimo para operar o mês, e o resto vem ao
longo de dezembro.

**Precisa estar pronto em 01/12 (sem isso não dá para largar o Cardápio Web):**
- marco 1 + 2a (lançamentos completos, transferência) + 2b (parcelado e recorrente, porque
  aluguel e contas fixas dependem disso) + 2c (cadastros, plano de contas) + 2g (permissões);
- **importação (F08)**, porque é ela que traz o histórico;
- **S08 fluxo de caixa** na visão tabela, para não perder a visão do caixa no primeiro dia.

**Pode chegar durante dezembro (o Cardápio Web segue disponível para consulta):**
- receitas automáticas (2d): até chegarem, as vendas do dia entram por lançamento manual
  ou importação, como receita por canal;
- análises (S12/S13), gráfico (S10), calendário (S11), compra → conta a pagar, anexos, ações em lote.

**Folha salarial e o Auth (decisão 2) × a data de 01/12:** se o Supabase Auth não estiver pronto
em 01/12, os lançamentos de folha de dezembro **e** os importados do histórico ficam fora do app
até lá. Na prática, a folha continua sendo paga e consultada no Cardápio Web nesse intervalo.
A importação separa esses lançamentos (categoria 4.9 e grupo Funcionário) num arquivo à parte,
que entra quando o Auth estiver pronto.

**Migração do histórico (ordem):**
1. Exportar do Cardápio Web: lançamentos (Ações ▸ Exportar), contas com saldo e o plano de
   contas (139 + 28 categorias, com cores e hierarquia). A exportação nunca foi aberta no recon,
   então primeiro é preciso ver o formato real do arquivo.
2. Criar contas, categorias, centros e formas no app (pela importação ou à mão), conferindo o
   mapeamento de fornecedor CW → `vtp_suppliers` (311 fornecedores; grafias diferentes viram
   o mesmo cadastro, não um novo).
3. Importar os lançamentos com `simular = true`, revisar o relatório, importar de verdade.
   `origem = 'importacao'` e `origem_ref = 'cw:<id ou hash da linha>'` para poder reimportar
   sem duplicar.
4. **Conferência de saldo:** em 30/11, à noite, o saldo de cada conta no app tem que bater com
   o saldo do Cardápio Web (S14 de lá: C6, Itaú, Mercado Pago, iFood Pago, CORA, Caixa, Cofre).
   Se não bater, o 01/12 não começa.
5. Lançamentos de dezembro já cadastrados no Cardápio Web (recorrentes e vencimentos futuros)
   entram pela importação. A partir de 01/12 nada novo é lançado lá.
