# Corvo — Design System (`4C · Petróleo & Papel · Dual-Theme`)

Referência estrutural, cromática, tipográfica e de interação do **Corvo** (modo *Operate* — mesa de comando pessoal rápida para agenda, rotinas, finanças e carreira, com suporte dedicado a **Tema Escuro**, **Tema Claro** e **Automático do Sistema**).

---

## 1. Arquitetura Estrutural & Identidade Cromática

1. **Contraste Complementar Azul-Petróleo × Âmbar/Cobre (`4C`):**
   - **Tema Escuro (`Petróleo & Cobre`):** trilho superior em azul-petróleo abissal (`#070C12`), folha principal em petróleo-noturno fosco (`#0E1620`), tinta marfim quente de altíssimo contraste (`#F6F5F0` — AAA) e ações primárias em **Âmbar/Cobre vivo (`#EE9B1B` com texto escuro `#081018`)**.
   - **Tema Claro (`Papel Quente & Petróleo`):** composto separadamente (sem inversão mecânica), combinando trilho em pedra quente (`#EAE8E1`), folha de papel editorial marfim (`#FAF8F3`), tinta azul-petróleo profunda (`#0A1624` — AAA) e ações primárias em **Âmbar queimado (`#BC5904` com texto branco `#FFFFFF`)**.
2. **Barra Superior Horizontal (`Command Rail`) & Largura Total:**
   - Cabeçalho enxuto (`52px`) com emblema geométrico do Corvo adaptável ao tema, abas com indicador ativo em âmbar, lançador global `Ctrl+K` / `⌘K`, alternador de tema em 1 clique (`T`) e leitura do saldo mensal.
   - Largura aproveitada (`max-w-6xl` nas visões editoriais e `max-w-[1380px]` no Kanban da Agenda).
3. **Ações Integradas & Hierarquia por Fios de `1px`:**
   - Fim dos botões flutuantes de canto (FABs) e de caixas aninhadas (`rounded-2xl` dentro de `rounded-2xl`).
   - Ações principais integradas ao cabeçalho contextual de cada tela e à paleta `Ctrl+K`.

---

## 2. Tokens Semânticos (`app/src/index.css`)

| Papel | Token Tailwind / CSS | Escuro (`Petróleo`) | Claro (`Papel`) | Uso |
|---|---|---|---|---|
| Trilho Superior / Dock | `bg-cover` (`--t-cover`) | `#070C12` | `#EAE8E1` | Barra superior, dock mobile e trilhos segmentados |
| Folha de Trabalho | `bg-sheet` (`--t-sheet`) | `#0E1620` | `#FAF8F3` | Superfície principal de leitura e operação |
| Poço / Input Rail | `bg-well` (`--t-well`) | `#0A1018` | `#F1EFE8` | Trilhos de captura, busca e colunas Kanban base |
| Painel / Elevação | `bg-panel` (`--t-panel`) | `#131E2B` | `#FFFFFF` | Modais, Command Palette, aba ativa e spotlight |
| Realce de Linha | `bg-hover` (`--t-hover`) | `#172535` | `#EEEBE2` | Hover tátil de linhas e controles |
| Fio Divisório (`1px`) | `border-hairline` (`--t-hairline`) | `#1E2D3E` | `#DAD6CB` | Divisores horizontais e cabeçalhos |
| Borda de Controle | `border-edge` (`--t-edge`) | `#283C52` | `#C4BFB2` | Inputs, selects e botões secundários |
| Texto Principal | `text-slate-50` / `100` | `#F6F5F0` | `#0A1624` | Títulos e conteúdo principal (contraste AAA) |
| Ação Primária (Âmbar) | `bg-brand` / `text-brand-fg` | `#EE9B1B` / `#081018` | `#BC5904` / `#FFFFFF` | Botões primários (`Registrar`, `Concluir`, `Novo…`) |
| Destaque & Foco | `text-accent` (`--t-accent`) | `#F6B443` | `#B45309` | Sublinhado da aba ativa, horários (`18:00`) e links |
| Receita / Positivo | `text-emerald-400` | `#34D399` | `#0C6B47` | Valores `+R$` e checkmarks concluídos |
| Despesa / Alerta | `text-rose-400` | `#FB7185` | `#B91C1C` | Valores `-R$`, atrasos e confirmação de exclusão |

---

## 3. Tipografia & Números

- **Interface (`--font-sans`):** `Plus Jakarta Sans` (400, 500, 600, 700), títulos de página em `24px–26px` (`font-bold`, `tracking-[-0.025em]`).
- **Dados, Horários, Atalhos e Moeda (`--font-mono` + `tabular-nums`):** `JetBrains Mono` aplicado estritamente a horários, datas curtas, teclas de atalho (`⌘K`, `1`–`4`, `T`), contadores e valores monetários.

---

## 4. Regras de Interação & Teclado

- **Paleta Global (`Ctrl+K` / `⌘K` ou `/`):** captura instantânea de gastos/receitas, tarefas, URLs de vagas, troca de tela e seleção de tema.
- **Atalhos Diretos:** `1` (`Hoje`), `2` (`Agenda`), `3` (`Finanças`), `4` (`Vagas`), `T` (alternar tema Escuro / Claro / Sistema) e `R` (`Atualizar`).
- **Acessibilidade e Persistência:** tema salvo em `localStorage` (`corvo:theme`) com script síncrono no `<head>` sem flash inicial (FOUC), atualização dinâmica de `theme-color` no PWA, anel `:focus-visible` em âmbar e suporte a `prefers-reduced-motion`.
