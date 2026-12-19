# Corvo — Design System (`Pinho Noturno & Sálvia · Command Rail`)

Referência estrutural, cromática, tipográfica e de interação do **Corvo** (modo *Operate* — mesa de comando pessoal rápida para agenda, rotinas, finanças e carreira).

---

## 1. Arquitetura Estrutural (Precisão Rápida, Zero "Cara de IA")

1. **Barra Superior Horizontal + Folha de Largura Total (`Command Rail & Moss Sheet`):**
   - **Trilho Superior (`#0A100E` — `--color-cover`):** cabeçalho horizontal enxuto (`52px`) com emblema geométrico do Corvo, alternador horizontal das 4 áreas (`Hoje`, `Agenda`, `Finanças`, `Vagas`) com sublinhado vivo em sálvia (`#8ABFA8`), lançador global `Ctrl+K` / `⌘K`, leitura discreta do saldo mensal e utilitários de sessão. Elimina a barra lateral larga de painel administrativo antigo e libera 100% da largura horizontal para o conteúdo (`max-w-6xl` nas visões editoriais e `max-w-[1380px]` no Kanban da Agenda).
   - **Folha de Trabalho (`#131A17` — `--color-sheet`):** superfície principal fosca, um tom acima da capa, com microtransição curta (`170ms cubic-bezier(0.16, 1, 0.3, 1)`) na entrada de superfícies e diálogos.
   - **Mobile (`< md`):** cabeçalho compacto com acesso direto ao `Capturar` + dock inferior de 4 abas com traço indicador superior em sálvia.
2. **Ações Integradas & Fim dos Botões Flutuantes de Canto (FABs):**
   - Botões primários (`Novo compromisso`, `Novo lançamento`, `Nova vaga manual`) vivem no cabeçalho contextual de cada tela e na paleta global `Ctrl+K`, nunca como botões flutuantes soltos sobre o conteúdo.
   - Barras de captura (`Hoje` e `Vagas`) usam trilho único (`#0D1411` com borda `#23322B` e foco sálvia) com pré-visualização instantânea do valor/intenção antes do `Enter`.
3. **Hierarquia por Proximidade e Fios de `1px` (Zero Caixas Aninhadas):**
   - Listas, resumos financeiros, funil de vagas, roteiro do dia e backlog sem data **não** usam cards aninhados (`rounded-2xl` envolvendo outros cards).
   - A leitura é guiada por títulos expressivos (`tracking-[-0.025em]`), espaço generoso entre colunas, fios horizontais de `1px` (`#1D2823` / `#212E28`) e linhas táteis com realce sutil ao passar o cursor (`hover:bg-[#17221D]`).
4. **Tons Botânicos Fechados (Zero Neon):**
   - Botões primários e seleções ativas usam **Verde-Pinho fechado (`#245E4A` / `#1F5442`)** com texto claro (`#F4F8F6`).
   - Tags usam superfícies foscas (`#18221E` com borda `#273830` e texto `#A4BDB2`).

---

## 2. Tokens de Cor (`app/src/index.css`)

| Papel | Token CSS | Hex | Uso |
|---|---|---|---|
| Capa / Command Bar & Inputs | `--color-cover` | `#0A100E` | Barra superior, dock mobile e trilhos de captura |
| Folha / Área de Trabalho | `--color-sheet` | `#131A17` | Superfície principal de leitura e operação |
| Superfície de Comando | — | `#0D1411` | Command Palette (`Ctrl+K`), trilhos de input e colunas base |
| Realce de Linha / Hover | — | `#17221D` | Estado hover/selecionado de linhas e abas ativas |
| Fio Divisório (`1px`) | `--color-slate-800` | `#202D27` | Linhas horizontais entre itens e cabeçalhos de seção |
| Borda de Controle | `--color-slate-700` | `#2A3B33` | Inputs, selects e botões secundários |
| Ação Primária (Pinho) | `--color-pine-500` | `#245E4A` | Botões primários (`Registrar`, `Concluir`, `Novo…`) |
| Seleção Ativa | `--color-pine-600` | `#1F5442` | Filtros segmentados ativos |
| Destaque & Indicador (Sálvia) | `--color-sage-300` | `#8ABFA8` | Sublinhado da aba ativa, horários, links de seção e foco |
| Receita / Positivo | `--color-emerald-400` | `#7BC49A` | Valores `+R$` e itens concluídos |
| Despesa / Alerta | `--color-rose-400` | `#D97B73` | Valores `-R$`, atrasos e confirmação de exclusão |

---

## 3. Tipografia & Números

- **Interface (`--font-sans`):** `Plus Jakarta Sans` (400, 500, 600, 700), títulos de página em `24px–26px` (`font-bold`, `tracking-[-0.025em]`).
- **Dados, Horários, Atalhos e Moeda (`--font-mono` + `tabular-nums`):** `JetBrains Mono` aplicado estritamente a horários (`09:30`), datas curtas (`19/12`), teclas de atalho (`⌘K`, `1`–`4`), contadores e valores monetários (`+R$ 3.249,25`).

---

## 4. Regras de Interação & Teclado

- **Paleta Global (`Ctrl+K` / `⌘K` ou `/`):** acessível de qualquer tela para registrar despesas/receitas em linguagem natural, criar tarefas, importar vaga por URL ou saltar entre áreas.
- **Atalhos Diretos:** teclas `1` (`Hoje`), `2` (`Agenda`), `3` (`Finanças`), `4` (`Vagas`) e `R` (`Atualizar`) quando fora de campos de texto.
- **Gestos e Ação em 1 Clique:** swipe horizontal apenas na lista vertical do **Modo Dia** da Agenda; arraste entre colunas + botões diretos no **Modo Semana (Kanban)**.
- **Acessibilidade:** confirmação inline em 2 passos para exclusão, `color-scheme: dark`, anel `:focus-visible` em sálvia e respeito a `prefers-reduced-motion`.
