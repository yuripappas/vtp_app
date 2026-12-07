# Auditoria do Design System — VTP Sistema de Operação

**Data:** 29/10/2026 · **Escopo:** `css/` (tokens, style, kds), `index.html` e os 47 módulos em `js/`
**Ferramentas:** skill `design-auditor` (validador de tokens no CSS) + `scripts/ds-audit.py` (varredura de estilo inline em JS/HTML) + roteiro de auditoria da skill `design-system`.

---

## Veredito

**O sistema existe e é bom; o app é que não o usa.**

O `css/tokens.css` tem uma arquitetura de 7 camadas bem pensada (primitivas → marca → semântico → feedback → ação → componente → chart), escalas de tipografia, espaço, raio, sombra e motion. O problema é de **adoção**: os módulos foram construídos com HTML gerado em JS cheio de `style="..."`, valores soltos e nomes legados. O CSS central também deriva da própria escala.

| Indicador | Valor | Leitura |
|---|---|---|
| Blocos `style="..."` em JS/HTML | **5.488** | O estilo do app mora no JS, não no CSS |
| Atribuições `el.style.x =` em JS | 436 | Estilo imperativo espalhado |
| Espaçamentos fora da escala (JS/HTML) | **2.681 de 5.399 (50%)** | 10px, 14px, 6px, 5px, 3px, 7px, 9px, 18px… |
| Usos de tokens **legados** (`--muted`, `--purple`, `--r8`…) | **4.364 de 7.411 (59%)** | A migração de nomes parou no meio |
| Referências a tokens **que não existem** | **33** | Bug visual: a cor some silenciosamente |
| Cores hex fora da paleta | 393 (130+ valores distintos) | `#fff` ×211, cinzas Tailwind, rosa Instagram… |
| Tamanhos de fonte em px fora da escala | 119 de 163 | 10px ×65, 9px ×39, 7.5px, 8.5px, 9.5px |
| Raios fora da escala | 118 de 312 | `99px`, `999px` (≠ `--radius-pill`), 10px, 3px, 5px |
| Conformidade do `css/` (validador da skill) | **42,7% — nota F** | Fonte em `rem` solto, transições literais, pesos literais |
| Botões com `style` inline | 296 de 892 | 1 em cada 3 botões é feito à mão |
| Tabelas com `style` inline | 27 de 37 | Quase nenhuma tabela usa um componente |
| Inputs/selects com `style` inline | 233 de 678 | |

> Observação: o validador da skill tem um bug de parser (lê `.58rem` como `58rem`), então os números de fonte do CSS estão inflados no relatório bruto. A conclusão continua: o CSS usa `rem` soltos (`.55rem`, `.62rem`, `1.05rem`) enquanto a escala oficial está em `px`.

---

## 1. Inventário

**Fundações (tokens)** — `css/tokens.css`, 278 variáveis
- ✅ Primitivas: neutros, roxo VTP, roxo muted, lilás, vermelho, laranja, amarelo, verde
- ✅ Semântico: `--bg*`, `--fg*`, `--border*`, `--accent*`
- ✅ Feedback: success / warning / danger / info / orange (bg, bg-bold, fg, fg-on, border)
- ✅ Ação: primary, secondary, ghost, danger, success, wa, warm
- ✅ Componente: card, input, nav, modal, toast, tooltip, skeleton
- ✅ Tipografia (11 tamanhos), espaço (base 4), raios (7), sombras (5), motion, layout
- ⚠️ Bloco de aliases legados “remover gradualmente” — ainda é a camada **mais usada** do app

**Componentes no CSS** — 479 classes definidas, 94 nunca usadas
- Botões: `.btn` + 9 variantes (`primary`, `ghost`, `outline`, `green`, `red`, `orange`, `warm`, `wa`, `sm`/`xs`), mais **~20 botões próprios** do KDS e do checklist
- Cards: `.card` (+ header/body/title/warm), `kpi-card`, `action-card`, `dispatch-card`, `etq-card`, `oc-sup-card`, `ck-guided-card`
- Badges: `.badge`, `.chip` + 6 cores, `kds-chip`, `sb-badge`, `dw-badge`…
- Modais: `.modal`, `.ck-modal`, `.fm-modal`, `kds-fin-hist-modal`, além de **28 modais montados com `position:fixed` inline**
- KPIs: **20 classes** para o mesmo conceito (`kpi`, `kpi-card`, `kpi-val`, `kpi-v`, `kpi-l`, `kpi-label`, `metric`, `kds-kpi`, `dash-kpis`…)
- Ícones: `js/icons.js` (Lucide, 155 ícones, ~1.000 usos de `lc()`) **convivendo** com centenas de emojis usados como ícone

**Documentação:** `design-system.html` (1.694 linhas) cobre marca, cores, tipografia, botões, badges, formulários, cards, tabela, modal, feedback, navegação e ícones. Ela descreve o sistema ideal, mas não o que os módulos usam de fato.

---

## 2. Lacunas (o que falta no sistema)

| Lacuna | Evidência | Consequência |
|---|---|---|
| **Escala tipográfica pequena** | 104 usos de 9px e 10px inline | Faltam degraus abaixo de `--text-2xs` (11px), ou é preciso decidir que não deve haver texto abaixo de 11px |
| **Espaços intermediários** | 10px ×769, 14px ×460, 6px ×449 | A escala de espaço (4/8/12/16…) é rígida demais para UI densa; o time “completa” na mão |
| **Componente de tabela** | 27 de 37 tabelas com estilo inline | Não há `.table` documentada e reutilizável no CSS |
| **Componente de campo** | Só `field`/`kds-input` no CSS; 233 inputs estilizados inline | Faltam label + input + ajuda + erro como componente |
| **Lista / linha de item** | `ft-list-row`, `conv-item`, `enc-loc-item`… cada módulo tem a sua | Padrão de lista mais usado do app sem componente |
| **Empty state, skeleton e loading** | `empty`, `ft-empty-list`, `ft-list-empty`, `kds-vazio`, `atd-skeleton-page` | 5 jeitos de dizer “nada aqui” |
| **Overlay/scrim** | `rgba(0,0,0,.45)`, `.55`, `rgba(26,10,46,.6)`, `--modal-overlay .48` | 4 opacidades para o mesmo papel |
| **Cores de marcas externas** | Instagram `#e1306c` ×15, iFood `#ea1d2c`, WhatsApp | Precisam de tokens `--ext-*` |
| **Classes usadas mas nunca definidas** | 59 (ex.: `modal-body`, `modal-footer`, `card-sub`, `conv-item`, `msg-bubble`) | Ou estão em `<style>` dentro do JS, ou não estilizam nada |

---

## 3. Fragmentação (o mesmo componente feito de vários jeitos)

1. **Botão** — `.btn*` (551 usos) × 296 `<button style="…">` × ~20 `kds-btn-*` / `ck-guided-btn-*` com regras próprias.
2. **KPI / métrica** — 20 classes diferentes; `kpi-val` e `kpi-v`, `kpi-label` e `kpi-l` coexistem.
3. **Modal** — 4 famílias de classe e 28 modais montados à mão com `position:fixed`.
4. **Badge / chip / tag / pill / status** — 19 classes, com `--radius-pill`, `99px` e `999px` misturados.
5. **Raio “pílula”** — `--radius-pill` (9999px) × `99px` ×37 × `999px` ×21.
6. **Ícones** — Lucide (`lc()`) × emoji, às vezes na mesma tela.
7. **Branco** — `#fff` literal ×211 em vez de `--fg-on-brand` / `--bg-elevated`.

---

## 4. Drift (desvio dos tokens)

**Tokens legados mais usados:**
`--muted` 1.213 · `--purple` 591 · `--surface2` 261 · `--text2` 257 · `--green` 245 · `--r8` 228 · `--red` 219 · `--purple-xlight` 186 · `--surface` 183 · `--text` 170 · `--orange-dark` 162

**Tokens que não existem (bugs: a propriedade simplesmente não é aplicada):**
| Token | Usos | Onde | Deveria ser |
|---|---|---|---|
| `--danger` | 17 | `atendimento.js` (atrasado, expirada, erro de lista) | `--danger-fg` |
| `--r14` | 8 | vários | `--radius-lg` ou `--radius-xl` |
| `--surface3` | 3 | `atendimento.js` (avatar concluído, chip) | `--bg-hover` |
| `--border-subtle` | 2 | | `--border` |
| `--purple-a12`, `--text1`, `--text3` | 1 cada | | `--accent-subtle`, `--fg`, `--fg-subtle` |

**Cores fora da paleta mais frequentes:** `#fff` 211 · `#e1306c` 15 · `#000` 10 · `#0ea5e9` 9 · `#b45309` 6 · `#cbd5e1` 6 · `#111` 6 · `#ccc` 5 · `#e5e7eb` 5 · `#ea1d2c` 4 (cinzas genéricos do Tailwind no lugar dos neutros roxos da marca)

**No próprio `css/style.css` e `css/kds.css`** (validador da skill): 79 espaçamentos fora da escala (`.btn` usa `padding:14px` e `gap:6px`), tamanhos de fonte em `rem` solto, 13 cores `rgba()` literais, 14 transições com duração literal em vez de `--dur-*`, 23 pesos literais em vez de `--weight-*`.

---

## 5. Módulos por prioridade de migração

Ordenados por volume de estilo inline (o que mais pesa na bagunça visual):

| # | Módulo | `style=` inline | Espaço fora | Legado | Hex fora | Tokens inexistentes |
|---|---|---|---|---|---|---|
| 1 | `atendimento.js` | 511 | 212 | 227 | 85 | **22** |
| 2 | `configuracoes.js` | 411 | 186 | 379 | 35 | 0 |
| 3 | `rh.js` | 368 | 260 | 325 | 32 | 0 |
| 4 | `previsao.js` | 362 | 182 | 322 | 15 | 0 |
| 5 | `index.html` | 362 | 135 | 190 | 12 | 0 |
| 6 | `manutencao.js` | 323 | 168 | 295 | 29 | 1 |
| 7 | `cadastros.js` | 305 | 138 | 372 | 4 | 0 |
| 8 | `checklist.js` | 278 | 108 | 243 | 13 | 0 |
| 9 | `vendas-ui.js` | 255 | 97 | 157 | 9 | 0 |
| 10 | `etiquetagem.js` | 253 | 143 | 167 | 37 | 0 |
| 11 | `vendas-canais.js` | 160 | 106 | 95 | 3 | 0 |
| 12 | `estoque-contagem.js` | 154 | 82 | 65 | 9 | 0 |
| 13 | `dashboard.js` | 151 | 97 | 134 | 2 | 6 |
| 14 | `inventario.js` | 149 | 74 | 165 | 1 | 1 |
| 15 | `relatorios.js` | 138 | 66 | 294 | 25 | 0 |

---

## 6. Plano de remediação (fundações → componentes → módulos)

**Fase 0 — Correções imediatas (baixo risco)**
- Corrigir os 33 tokens inexistentes (tabela da seção 4).
- Trocar `99px`/`999px` → `var(--radius-pill)` e `#fff` → token semântico.

**Fase 1 — Fundações (recriar o design system)**
- Decidir a escala de espaço: incluir `6px` e `10px` como degraus oficiais (`--space-1-5`, `--space-2-5`) **ou** absorvê-los em 4/8/12. Os dados mostram que a UI densa precisa deles.
- Decidir a escala de fonte: limite inferior em 11px, ou criar um `--text-3xs` (10px) só para rótulos de KPI e chips.
- Unificar o CSS em `px` (ou tudo em `rem`), sem `.62rem` solto.
- Criar tokens `--overlay`, `--ext-instagram`, `--ext-ifood`, `--ext-whatsapp`.
- Congelar os aliases legados: proibir uso novo e fazer codemod mecânico (`--muted` → `--fg-subtle`, `--purple` → `--accent`, `--r8` → `--radius-md`…).

**Fase 2 — Componentes (os ~12 mais usados)**
Botão · Campo (label/input/ajuda/erro) · Card · KPI · Badge/Chip · Tabela · Lista/linha · Modal (um só) · Abas/segmentado · Empty state · Toast · Ícone (só Lucide)
Cada um com variantes, estados (hover, foco, desabilitado, carregando, erro) e documentação no `design-system.html` reescrito.

**Fase 3 — Migração módulo a módulo**
- Seguir a ordem da seção 5. Para cada módulo: trocar `style=` por classes de componente e utilitários, e emojis por `lc()`.
- Rodar `python3 scripts/ds-audit.py` antes e depois e registrar a queda dos números.

**Fase 4 — Governança**
- Gravar as decisões em `.interface-design/system.md` (skill `interface-design`), para toda sessão futura do Claude carregar as regras.
- Meta mensurável: estilo inline < 500, tokens legados = 0, tokens inexistentes = 0, conformidade do CSS ≥ 90%.

---

## Como reproduzir

```bash
python3 scripts/ds-audit.py            # resumo + docs/design-system/scan.json
```
O validador da skill (`.claude/skills/design-auditor/scripts/design_system_validator.py`) precisa de Python ≥ 3.10, ou de `from __future__ import annotations` no topo para rodar no Python 3.9 do macOS.
