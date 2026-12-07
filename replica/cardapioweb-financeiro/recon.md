# Recon map: Cardápio Web — Módulo Financeiro (web)

Escopo: o módulo Financeiro do portal do parceiro: Lançamentos, Fluxo de caixa, Análise de
pagamentos, Análise de recebimentos e Configurações. As outras áreas do portal ficam de fora.
Para: uso interno da Vai Ter Pizza. O módulo entra no app da VTP, não é produto para vender.
Data: 2026-11-18
Método: navegação na conta da própria VTP, com o usuário logado, em ritmo humano. Formulários
abertos só para ler os campos e sempre fechados com Cancelar, sem nenhum dado gravado. Não
foram lidos bundles JS nem chamadas de rede.

## Fontes

| # | fonte | URL | notas |
| --- | --- | --- | --- |
| 1 | conta da VTP: Lançamentos | https://portal.cardapioweb.com/financeiro/lancamentos | 3 abas, formulários, importação |
| 2 | conta da VTP: Fluxo de caixa | https://portal.cardapioweb.com/financeiro/fluxo-caixa/tabela (`/grafico`, `/calendario`) | só abre pelo menu; URL direta redireciona para /analise-vendas |
| 3 | conta da VTP: Análise de pagamentos | https://portal.cardapioweb.com/financeiro/analise-pagamentos/categorias (`/centros-custos`, `/fornecedores`) | |
| 4 | conta da VTP: Análise de recebimentos | https://portal.cardapioweb.com/financeiro/analise-recebimentos/categorias (idem) | |
| 5 | conta da VTP: Configurações | https://portal.cardapioweb.com/financeiro/configuracoes/contas (`/categorias`, `/centros-de-custo`, `/fornecedores`, `/formas-de-pagamento`) | |
| 6 | texto do modal de importação | (dentro de S07) | regras de CSV ditas pelo próprio app |

A central de ajuda pública não foi consultada. Ela pode completar o que não deu para ver
sem gravar dados (exportação, edição de série recorrente).

## Loop central

Registrar contas a pagar e a receber (manuais, recorrentes, parceladas ou geradas
automaticamente pelas vendas do PDV), dar baixa quando paga ou recebe e ver o caixa projetado
dia a dia por categoria (plano de contas tipo DRE).

## Telas

| ID | tela | rota / como chegar | propósito | componentes-chave | estados vistos |
| --- | --- | --- | --- | --- | --- |
| S01 | Lançamentos: Contas a pagar | /financeiro/lancamentos, aba 1 | lista de despesas do período | tabs, seletor Caixa/Competência, navegador de período (‹ mês ›), seletor de contas (multi, com busca), busca por descrição, botão Filtro, Adicionar ▾, Ações ▾, 5 chips de totais, tabela com checkbox | cheio; vencido (data vermelha), pago (data verde), recorrente (ícone ↻) |
| S02 | Lançamentos: Contas a receber | mesma rota, aba 2 | lista de receitas | idem; valor com linha "bruto − taxa" embaixo do líquido | cheio, recebido, vencido |
| S03 | Lançamentos: Todos | mesma rota, aba 3 | visão consolidada | chips: Receitas em aberto / realizadas, Despesas em aberto / realizadas, Total do período (saldo) | cheio |
| S04 | Modal "Adicionar/Editar despesa" | Adicionar ▸ Despesa; ✏️ na linha | criar/editar conta a pagar | ver campos no F02; rateio por categoria; toggle Pago; tipo Único/Parcelado/Recorrente; aviso explicativo; Anexos (só na edição); "Criado em / Atualizado em" | novo, editar, pago, parcelado, recorrente, rateio 2+ linhas |
| S05 | Modal "Adicionar/Editar receita" | Adicionar ▸ Receita | criar/editar conta a receber | igual ao S04 **sem Fornecedor**, "Recebido" no lugar de "Pago", campo **Taxas** extra na baixa | novo, editar (automática do PDV) |
| S06 | Modal "Registrar transferência" | Adicionar ▸ Transferência | mover saldo entre contas | Data, Valor, Conta origem*, Conta destino*, Descrição*, Observações | novo |
| S07 | Modal "Importação de lançamentos" | Ações ▸ Importar | importar CSV/TSV | caixa de regras, link "arquivo modelo", zona de arrastar e soltar, Continuar | vazio |
| S08 | Fluxo de caixa: Tabela | /financeiro/fluxo-caixa/tabela | DRE de caixa por período | período, contas, Previsto e Realizado / Realizado / Previsto, Filtro, Exportar, Análise por categoria / por centro de custo, Agrupar por dia, semana, mês, trimestre, semestre ou ano, Sem análise / Análise vertical / Análise horizontal; linhas: Saldo inicial, Total de receitas (+ categorias), Total de despesas (+ árvore de categorias expansível), Saldo final do período, Saldo total | cheio, expandido (3 níveis) |
| S09 | Modal "Lançamentos" (detalhe da célula) | clique em um valor da S08 | lançamentos que compõem a célula | tabela com ações Editar / Excluir / Baixar, paginação (50 por página) | 1 item |
| S10 | Fluxo de caixa: Gráfico | aba Gráfico | evolução | barras de receitas (verde) e despesas (vermelho) + linha de saldo final; tabela Data, Saldo inicial, Receitas, Despesas, Transferências, Saldo do período, Saldo final | cheio |
| S11 | Fluxo de caixa: Calendário | aba Calendário | visão mensal | grade dom–sáb; cada dia mostra ↑ receitas, ↓ despesas, $ saldo; faixa verde ou vermelha conforme o saldo; dias futuros em cinza (previsto) | mês com passado e futuro |
| S12 | Análise de pagamentos | /financeiro/analise-pagamentos/{categorias,centros-custos,fornecedores} | para onde vai o dinheiro | rosca com % + tabela hierárquica (Categoria, Valor, Percentual), cores por categoria | cheio; "Sem centro de custo" |
| S13 | Análise de recebimentos | /financeiro/analise-recebimentos/… | de onde vem o dinheiro | idem S12; as taxas de cartão aparecem como "5. Despesas Financeiras", então o percentual passa de 100% | cheio; "Sem fornecedor" |
| S14 | Config: Contas | /financeiro/configuracoes/contas | contas financeiras | busca, Filtro, Nova conta; tabela Conta (selo "Padrão"), Banco, Tipo, Status, Saldo; rodapé "Saldo total" | cheio, saldo negativo |
| S15 | Config: Categorias financeiras | …/categorias | plano de contas | contadores (139 de despesa, 28 de receita) servindo de abas, busca, Adicionar categoria ▾ (de receita / de despesa); linha: status, + subcategoria, ✏️, 🗑 | árvore de 3 níveis |
| S16 | Modal "Adicionar categoria" | S15 ▸ Adicionar | | Nome*, toggle "É uma subcategoria" (mostra a categoria pai), paleta de 20 cores, toggle Ativa ("apenas ativas podem ser usadas") | novo |
| S17 | Config: Centros de custo | …/centros-de-custo | | lista Nome/Status; modal: Nome*, Ativo | 2 itens |
| S18 | Config: Fornecedores | …/fornecedores | fornecedores e funcionários | contadores-aba (311 fornecedores, 30 funcionários), lista Nome/Grupo/Tipo de pessoa/Status, paginação 10 por página; modal: Tipo de pessoa* (PF/PJ), CPF/CNPJ, Grupo* (Fornecedor/Funcionário), Nome fantasia*, Ativo; na edição: Razão social, Telefone, E-mail, Tipo da chave Pix (CPF, CNPJ, E-mail, Telefone, Aleatória), Chave Pix, Observações | lista, novo, editar, confirmar exclusão (Voltar/Excluir) |
| S19 | Config: Formas de pagamento | …/formas-de-pagamento | duas tabelas | (a) formas do financeiro: Dinheiro, Boleto, Pix, Crédito, Débito + Nova; (b) **formas dos pedidos**: Nome, Conta de recebimento, Dias para recebimento, Taxa %, Taxa fixa, Status; modal de edição: Conta*, Dias, Taxa %, Taxa R$ | cheio, inativas |

Estados não vistos (construir mesmo assim): lista vazia, período sem dados, erro de rede,
importação com erro de linha, conta sem permissão e mobile (o portal é só desktop).

## Fluxos

```
F01 Ver o que vence e o que está atrasado
    S01 (abre no mês atual) → chips Vencidos / Vencem hoje / A vencer / Pagos
    cliques: 0 (é a tela inicial do módulo)
    edge: regime Competência × Caixa muda a data de referência; filtro por conta

F02 Lançar uma despesa (conta a pagar)
    S01 → Adicionar ▸ Despesa → S04 → Salvar   (ou "Salvar e lançar outra")
    campos: Descrição*, Valor*, Conta* (vem a padrão), Vencimento* (hoje), Competência,
            Fornecedor (autocomplete; cria na hora com "Adicionar 'X'"), Forma de pagamento,
            Categoria*, Centro de custo, [+ Adicionar categoria → linhas Categoria/Centro/Valor],
            Pago? → Data de pagamento*, Juros, Multa, Desconto, Valor total (calculado),
            Tipo de lançamento* (Único | Parcelado | Recorrente), Observações
    cliques no caminho feliz: ~7 (Adicionar, Despesa, 4 campos, Salvar)
    edge: rateio cuja soma ≠ total; fornecedor novo; despesa já paga

F03 Lançar despesa parcelada
    S04, Tipo = Parcelado → Frequência* + Quantidade de parcelas*
    regra (texto do app): valor aplicado em CADA parcela; vencimentos avançam pela frequência
    a partir do vencimento; a COMPETÊNCIA é a mesma em todas as parcelas.

F04 Lançar despesa recorrente (aluguel, folha, VT)
    S04, Tipo = Recorrente → Frequência* (Diária, Semanal, Quinzenal, Mensal, Bimestral,
    Trimestral, Semestral, Anual) + Quantidade de ocorrências*
    regra: valor em cada ocorrência; vencimento E competência avançam juntos.
    edge (não visto): editar ou excluir "só esta / esta e as próximas / todas"

F05 Dar baixa (pagar ou receber)
    S01/S02 → botão de status na linha (👍) → vira pago; "Mudar para não pago" desfaz
    ou ✏️ → toggle Pago → data + juros/multa/desconto (+ taxas na receita)
    em lote: marcar linhas → barra "N selecionados | R$ total | Ações ▾"
             (Mudar para não pago, Editar selecionados, Excluir selecionados)

F06 Receita automática das vendas (o PDV alimenta o financeiro)
    no fechamento de cada caixa do PDV: 1 receita por forma de pagamento
    "Vendas - iFood / Caixa 6934020", conta = conta de recebimento da forma (S19),
    valor = bruto − taxa% − taxa fixa; mostra "4.221,63 − 709,25 = 3.512,38";
    categoria "Receitas de vendas"; a taxa conta como "Taxas de cartões / Pix" (5. Despesas Financeiras).
    sem botão excluir (só editar e baixar).

F07 Transferência entre contas (ex.: iFood Pago → C6, sangria Caixa → Cofre)
    Adicionar ▸ Transferência → S06 → Salvar ; aparece na coluna Transferências do S10

F08 Importar lançamentos em massa
    Ações ▸ Importar → S07 → arquivo CSV/TSV (até 3.000 linhas) → Continuar
    regras: valor negativo = despesa, positivo = receita; Categoria, Centro, Fornecedor e
    Forma de pagamento que não existirem são CRIADOS; Data de pagamento preenchida = já baixado.

F09 Analisar o caixa da semana ou do mês
    Fluxo de caixa → S08 (agrupa, alterna previsto/realizado, análise V/H) → clique na célula → S09
    alternar S10 (gráfico) / S11 (calendário); Exportar

F10 Ver para onde foi o dinheiro
    S12 → abas categoria / centro de custo / fornecedor; mesmo filtro de período, contas e regime

F11 Montar a base (uma vez)
    S14 contas (saldo inicial + data, padrão) → S15 plano de contas com cores → S17 centros
    → S18 fornecedores e funcionários → S19 conta, prazo e taxa de cada forma dos pedidos
```

## Componentes

| componente | variantes | estados | usado em |
| --- | --- | --- | --- |
| Tabs de seção | texto em caixa alta com sublinhado | ativa, inativa | S01–S03, S08, S10–S13 |
| Navegador de período | ‹ rótulo › + popover com 2 calendários e atalhos (Hoje, Ontem, Amanhã, Esta semana, Semana passada, Próxima semana, Este mês, Mês passado, Próximo mês, meses, anos, Este trimestre, Trimestre passado) + OK | mês, intervalo | S01, S08, S10–S13 |
| Seletor de regime | Caixa / Competência | | S01, S08, S10–S13 |
| Seletor multi-contas | busca + checkbox | carregando, selecionado | idem |
| Seletor Previsto/Realizado | 3 opções | | S08, S10–S13 |
| Botão Filtro → menu de critérios | Status, Data de criação, competência e pagamento, Categoria, Centro de custo, Fornecedor, Forma de pagamento, Valor base, Valor total, Origem, Tipo de lançamento, Tipo de atividade, Tipo de recorrência, ID do caixa | aberto, chip aplicado | S01–S03 |
| Chips de totais | Vencidos (vermelho), Vencem hoje (laranja), A vencer (azul), Pagos/Recebidos (verde), Total (roxo) | | S01–S03 |
| Tabela de lançamentos | linha com 2 datas (venc. em cima, competência embaixo), descrição + fornecedor, categoria + centro (várias se rateado), conta, valor (cor por sinal; bruto−taxa embaixo) | selecionada, vencida, paga, recorrente | S01–S03, S09 |
| Barra de ações em lote | fixa no rodapé: contagem + total + Ações ▾ | | S01–S03 |
| Botão de status na linha | 👍 pagar/receber ↔ desfazer | | S01–S03, S09 |
| Modal de formulário | header + X, rodapé Cancelar / Salvar e lançar outra / Salvar | novo, editar | S04–S07, S16–S19 |
| Linha de rateio | Categoria + Centro de custo + Valor + 🗑 | 1..n | S04, S05 |
| Toggle (switch) | Pago, Recebido, Ativa, Padrão, É subcategoria | | vários |
| Autocomplete com criar | "Adicionar 'X'" | vazio, sem resultado | Fornecedor, Forma de pagamento |
| Alerta informativo | azul com (i) | | S04 parcelado/recorrente, S07 |
| Tabela-árvore DRE | linhas de grupo coloridas com ▸, subníveis indentados com └, colunas por período, coluna Total, barra lateral verde (receitas) e vermelha (despesas) | colapsado, expandido | S08 |
| Gráfico de barras + linha | | | S10 |
| Calendário mensal | célula com 3 valores + faixa de cor | passado, futuro, saldo negativo | S11 |
| Rosca + tabela de % | | | S12, S13 |
| Paleta de cores | 20 swatches | selecionado ✓ | S16 |
| Selo | Padrão, Ativa/Inativa, Tipo da conta | | S14–S19 |
| Confirmação de exclusão | Voltar / Excluir | | S18 (e demais) |

## Modelo de dados inferido

```
ContaFinanceira  id, nome, tipo (corrente | poupanca | investimento | dinheiro | outro),
                 banco, saldo_inicial, data_saldo_inicial, ativa, padrao (1 só)
                 saldo_atual = saldo_inicial + Σ lançamentos baixados + Σ transferências
                 evidência: S14 + modal "Nova conta"                       confiança: alta

CategoriaFinanceira  id, nome (com código no texto: "4.0.05.01. Salários"), tipo (receita | despesa),
                     parent_id (árvore de até 3 níveis), cor, ativa
                     evidência: S15, S16, S08, S12                          confiança: alta
                     (o código numérico parece ser parte do nome digitado, não um campo próprio: palpite)

CentroCusto      id, nome, ativo                       evidência: S17          confiança: alta

Fornecedor       id, tipo_pessoa (PF | PJ), documento (CPF/CNPJ), grupo (fornecedor | funcionario),
                 nome_fantasia, razao_social, telefone, email, pix_tipo, pix_chave, observacoes, ativo
                 evidência: S18 + edição                                    confiança: alta

FormaPagamentoFinanceiro  id, nome, ativa              evidência: S19a          confiança: alta

FormaPagamentoPedido  id, nome, conta_recebimento_id, dias_recebimento, taxa_percentual,
                      taxa_fixa, ativa
                      evidência: S19b + modal de edição                     confiança: alta

Lancamento       id, tipo (despesa | receita), descricao, valor_base, conta_id,
                 vencimento, competencia, fornecedor_id?, forma_pagamento_id?,
                 pago (bool), data_pagamento, juros, multa, desconto, taxas (só receita),
                 valor_total (= base + juros + multa − desconto − taxas),
                 tipo_lancamento (unico | parcelado | recorrente),
                 serie_id?, frequencia?, ocorrencia_n?, total_ocorrencias?,
                 origem (manual | importacao | caixa_pdv), caixa_id?, observacoes,
                 created_at, updated_at
                 evidência: S04, S05, filtro de S01 ("Origem", "Tipo de atividade", "ID do caixa")
                 confiança: alta nos campos; média em serie_id e origem

LancamentoRateio  lancamento_id, categoria_id, centro_custo_id?, valor
                  evidência: "+ Adicionar categoria" e linha com 4 categorias em S01   confiança: alta

Anexo            lancamento_id, arquivo           evidência: edição em S05  confiança: alta

Transferencia    id, data, valor, conta_origem_id, conta_destino_id, descricao, observacoes
                 evidência: S06, coluna Transferências em S10               confiança: alta
                 (no app parece não ter categoria e ficar fora da DRE: palpite)

Status derivado  vencido = !pago && vencimento < hoje; vence_hoje; a_vencer; pago
```

Relações: Conta 1-n Lançamento; Lançamento 1-n Rateio n-1 Categoria e n-1 Centro;
Fornecedor 1-n Lançamento; Categoria 1-n Categoria (pai); FormaPagamentoPedido n-1 Conta;
Caixa do PDV 1-n Lançamento (um por forma de pagamento).

## Encaixe no app da VTP (para o /replica-architect)

- **Fornecedores**: o Compras já tem fornecedores. Pela regra de dados unificados, o financeiro
  reaproveita esse mesmo cadastro (acrescentando grupo, PIX e funcionário) e não cria uma lista própria.
  Funcionário pode vir do RH.
- **Receita automática**: no Cardápio Web ela nasce do fechamento do caixa do PDV. Na VTP a
  origem são os pedidos e repasses que já entram (`vendas-*`, `vd_repasses`). As taxas por canal
  e o prazo de recebimento já são conhecidos pelos extratos do iFood e do 99Food, o que permite
  um previsto mais fiel que o do original.
- **Compras → Contas a pagar**: um pedido de compra recebido pode gerar a conta a pagar do
  fornecedor (o Cardápio Web não faz isso; é ganho para a VTP).
- **Categorias**: o plano de contas da VTP (139 de despesa, 28 de receita) pode ser importado tal
  como está; a numeração DRE já está no nome.

## Matriz de funcionalidades

Ver `features.csv`. 66 linhas. Must: 35, should: 21, could: 7, skip: 3.

## Fora do escopo (não clonável ou não faz sentido)

- **Conciliação e integração bancária** (OFX, Open Finance): o original não tem; seria
  funcionalidade nova, não clone.
- **Caixa do PDV do Cardápio Web** como fonte: os caixas são do sistema deles. A VTP usa as
  fontes de venda que já tem.
- **Dados históricos da conta** (lançamentos, saldos): pertencem à VTP e podem ser migrados pelo
  "Exportar" (ou CSV), mas isso é migração, não clone.

## Tamanho

Telas 19 (11 páginas + 8 modais), fluxos 11, entidades 10.
Partes difíceis:
1. **Séries parceladas e recorrentes**: gerar ocorrências, regra de competência diferente
   entre parcelado e recorrente, e editar ou excluir "esta / próximas / todas".
2. **Fluxo de caixa tipo DRE**: agregação por árvore de categorias × período (dia a ano),
   regime caixa × competência, previsto × realizado, análise vertical e horizontal, saldo
   corrido por conta, tudo rápido.
3. **Receita automática com taxas**: gerar receitas por canal com bruto, taxa e líquido e prazo de
   recebimento, sem duplicar quando os pedidos forem reprocessados.

Também: rateio com validação de soma, importação CSV com criação automática de cadastros,
saldo de conta consistente com baixas e transferências.

Tamanho: **M** (algumas semanas): 1 semana para cadastros + lançamentos, 1 para
recorrência/parcelado/importação, 1–2 para fluxo de caixa, análises e receita automática.
