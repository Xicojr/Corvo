# Corvo — Design System (`3A · Pinho Noturno & Sálvia`)

Referência estrutural, cromática e tipográfica do **Corvo** (modo *Operate* — mesa de comando pessoal para agenda, rotinas, finanças e carreira).

---

## 1. Arquitetura Estrutural (Anti-"Template de IA")

1. **Anatomia Dual-Tone ("Capa Escura & Folha Musgo"):**
   - **A Capa (`#0A100E` — `--color-cover`):** barra lateral fixa à esquerda no desktop (e barras superior/inferior compactas no celular), ancorando a navegação e o saldo do mês.
   - **A Folha (`#131A17` — `--color-sheet`):** superfície principal de trabalho, um tom acima da capa, fosca e orgânica, dando separação espacial imediata sem precisar de caixas pesadas.
2. **Fim das "Caixas dentro de Caixas":**
   - Listas, resumos financeiros, funil de vagas e o roteiro do dia **não** são embrulhados em cards arredondados aninhados (`rounded-2xl` dentro de `rounded-2xl`).
   - A hierarquia é construída com **espaço em branco entre colunas + cabeçalhos discretos + fios divisórios horizontais de `1px` (`#1D2823` / `#212E28`)** direto sobre a folha.
3. **Tons Botânicos Fechados (Zero Neon):**
   - Botões primários e estados ativos usam **Verde-Pinho fechado (`#245E4A` / `#1F5442`)** com texto claro (`#F4F8F6`) — nunca cores fluorescentes de alta luminância.
   - Tags usam superfícies foscas (`#18221E` com borda `#273830` e texto sálvia-acinzentado `#A4BDB2`), eliminando pílulas translúcidas neon (`bg-cor/15`).

---

## 2. Tokens de Cor (`app/src/index.css`)

| Papel | Token CSS | Hex | Uso |
|---|---|---|---|
| Capa / Sidebar & Inputs | `--color-cover` | `#0A100E` | Sidebar lateral, inputs profundos e barras mobile |
| Folha / Área de Trabalho | `--color-sheet` | `#131A17` | Superfície principal de leitura e operação |
| Fio Divisório (`1px`) | `--color-slate-800` | `#202D27` | Linhas horizontais entre itens e cabeçalhos de seção |
| Borda de Controle | `--color-slate-700` | `#2A3B33` | Inputs, selects e botões secundários |
| Ação Primária (Pinho) | `--color-pine-500` | `#245E4A` | Botões primários (`Registrar`, `Concluir`, `Salvar`) |
| Navegação Ativa | `--color-pine-600` | `#1F5442` | Item selecionado na sidebar e filtros ativos |
| Destaque de Horário (Sálvia) | `--color-sage-300` | `#8ABFA8` | Horários na agenda, links de seção e foco |
| Receita / Positivo | `--color-emerald-400` | `#7BC49A` | Valores `+R$` e checkmarks concluídos |
| Despesa / Alerta | `--color-rose-400` | `#D97B73` | Valores `-R$`, atrasos e confirmação de exclusão |

---

## 3. Tipografia & Números

- **Interface (`--font-sans`):** `Plus Jakarta Sans` (400, 500, 600, 700).
- **Dados, Horários e Moeda (`--font-mono` + `tabular-nums`):** `JetBrains Mono` aplicado estritamente a horários (`09:30`), datas curtas (`19/12`), códigos TOTP, contadores e valores monetários (`+R$ 3.249,25`).

---

## 4. Regras de Interação

- **Ação inline antes de modal:** captura rápida no topo de `Hoje` (`Gasto`, `Tarefa`, `Vaga URL`), conclusão e reagendamento em 1 clique.
- **Swipe apenas em listas verticais:** habilitado para toque e mouse no **Modo Dia** da Agenda (sem conflito de eixo), mantendo o **Modo Semana (Kanban)** dedicado a arraste entre colunas + botões de 1 clique.
- **Segurança e acessibilidade:** confirmação inline em 2 passos para exclusão de lançamentos, `color-scheme: dark`, anel `:focus-visible` em sálvia e suporte a `prefers-reduced-motion`.
