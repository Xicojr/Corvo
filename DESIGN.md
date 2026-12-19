# Corvo — Design System (`Obsidian & Cobre`)

Documento de referência visual e de interação do **Corvo** (modo *Operate* — aplicativo pessoal de comando diário para agenda/rotinas, finanças e carreira).

---

## 1. Filosofia Visual (Anti-"Template de IA")

1. **Superfícies de grafite neutro (`Obsidian`), sem azulado genérico:** o fundo e os painéis usam grafite profundo (`#0A0B0D` → `#121418` → `#1D2026`), criando contraste limpo sem depender de bordas brilhantes ou halos neon.
2. **Uma única cor de assinatura (`Âmbar / Cobre #E59A3C`):** toda ação primária, aba ativa, indicador de foco e horário de destaque usa exclusivamente o tom cobre/âmbar.
3. **Cores semânticas restritas a dados:**
   - **Esmeralda (`#34D399`)**: apenas para receitas (`+R$`), saldo positivo e ícones de item concluído.
   - **Rosa/Carmim (`#FB7185`)**: apenas para despesas (`-R$`), saldo negativo, atrasos e ações destrutivas.
   - **Céu (`#38BDF8`)**: apenas como estágio intermediário de dados (ex.: vaga `Aplicada` ou gráfico secundário), nunca em botões primários.
4. **Elevação declarada uma única vez:** painéis usam borda sutil (`border-slate-800`); modais e FABs usam sombra suave com offset vertical, sem halos coloridos.

---

## 2. Tokens de Cor

| Papel | Token CSS / Classe | Hex | Uso |
|---|---|---|---|
| Canvas (Fundo) | `--color-slate-950` | `#0A0B0D` | Fundo global, inputs e `<meta name="theme-color">` |
| Superfície 1 (Painel) | `--color-slate-900` | `#121418` | Cards, cabeçalho, barras e modais |
| Superfície 2 / Borda | `--color-slate-800` | `#1D2026` | Divisórias sutis, pílulas secundárias e hover |
| Borda Interativa | `--color-slate-700` | `#2B303B` | Controles de formulário e botões secundários |
| Texto Secundário | `--color-slate-400` | `#9BA2B0` | Rótulos, legendas e metadados |
| Texto Principal | `--color-slate-100` / `50` | `#F2F4F7` / `#FAFBFD` | Títulos e conteúdo de leitura |
| Assinatura Primária | `--color-amber-500` | `#E59A3C` | Botões primários, seleção ativa, foco (`:focus-visible`) |
| Assinatura Hover | `--color-amber-400` | `#F0AD54` | Estado hover de CTAs primários |

---

## 3. Tipografia & Números

- **Interface (`--font-sans`):** `Plus Jakarta Sans` (pesos 400, 500, 600, 700) — leitura nítida em densidades altas de dashboard.
- **Dados, Horários e Moeda (`--font-mono` + `tabular-nums`):** `JetBrains Mono` com `font-variant-numeric: tabular-nums` aplicado a:
  - Horários (`09:30–10:15`), datas curtas e códigos TOTP;
  - Valores monetários (`R$ 3.249,25`) e percentuais;
  - Contadores de progresso (`2/5 concluídos`) e funil de vagas.

---

## 4. Padrões de Interação e Ergonomia

1. **Ação inline antes de modal:** tarefas corriqueiras (lançar gasto rápido `"Almoço 38,50"`, criar tarefa do dia, colar URL de vaga, concluir compromisso ou abrir reagendamento inteligente) acontecem direto na superfície.
2. **Gestos sem conflito de eixo:**
   - **Lista Vertical (Modo Dia):** *swipe* horizontal habilitado para toque e mouse (direita conclui, esquerda reagenda), sempre acompanhado de botões equivalentes de 1 clique.
   - **Colunas Horizontais (Modo Semana / Kanban):** sem *swipe* nos cards; arraste no desktop move entre dias e botões de 1 clique executam ações rápidas.
3. **Proteção em ações destrutivas:** exclusões em listas (como lançamentos financeiros) exigem confirmação inline em 2 passos (`Excluir?` / `Cancelar`) em vez de remoção imediata ao primeiro toque.
4. **Acessibilidade & Plataforma:** `color-scheme: dark` nativo, link *Pular para o conteúdo*, anéis `:focus-visible` em cobre, `aria-live="polite"` para feedbacks assíncronos, `overscroll-behavior: contain` em modais e respeito integral a `prefers-reduced-motion`.
