import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ArrowRight,
  Briefcase,
  CalendarDays,
  CalendarPlus,
  CornerDownLeft,
  Fingerprint,
  FolderKanban,
  LayoutDashboard,
  Link2,
  ListTodo,
  Loader2,
  LogOut,
  Plus,
  RefreshCw,
  Search,
  Wallet,
} from "lucide-react";

import { formatCurrencyBRL, todayIsoDate } from "../lib/formatters";
import {
  isLikelyUrl,
  parseQuickFinanceInput,
  parseQuickTaskInput,
} from "../lib/quickCapture";
import type { TaskPriority } from "../types/agenda";
import type { TransactionCreate } from "../types/finance";

export type PaletteTab = "overview" | "agenda" | "finance" | "jobs";

interface CommandPaletteProps {
  open: boolean;
  activeTab: PaletteTab;
  authEnabled: boolean;
  onClose: () => void;
  onSelectTab: (tab: PaletteTab) => void;
  onOpenNewEvent: () => void;
  onOpenNewTask: () => void;
  onOpenNewTransaction: () => void;
  onOpenNewJob: () => void;
  onOpenCategories: () => void;
  onOpenSecurity: () => void;
  onRefresh: () => void;
  onLogout: () => void;
  onQuickCreateTransaction: (payload: TransactionCreate) => Promise<void>;
  onQuickCreateTask: (
    title: string,
    priority: TaskPriority,
    dueOn: string,
  ) => Promise<void>;
  onImportJobFromUrl: (url: string) => Promise<void>;
}

interface PaletteCommandItem {
  id: string;
  group: "instant" | "navigate" | "create" | "system";
  label: string;
  hint?: string;
  shortcut?: string;
  accent?: "sage" | "emerald" | "rose" | "default";
  icon: typeof Search;
  run: () => void | Promise<void>;
}

const GROUP_LABELS: Record<PaletteCommandItem["group"], string> = {
  instant: "Captura instantânea",
  navigate: "Ir para área",
  create: "Criar ou gerenciar",
  system: "Sistema",
};

export function CommandPalette({
  open,
  activeTab,
  authEnabled,
  onClose,
  onSelectTab,
  onOpenNewEvent,
  onOpenNewTask,
  onOpenNewTransaction,
  onOpenNewJob,
  onOpenCategories,
  onOpenSecurity,
  onRefresh,
  onLogout,
  onQuickCreateTransaction,
  onQuickCreateTask,
  onImportJobFromUrl,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setQuery("");
    setSelectedIndex(0);
    setSubmitting(false);
    setError(null);
    const frame = window.requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  const items = useMemo<PaletteCommandItem[]>(() => {
    const raw = query.trim();
    const today = todayIsoDate();
    const instant: PaletteCommandItem[] = [];

    if (raw) {
      if (isLikelyUrl(raw)) {
        instant.push({
          id: "instant-job-url",
          group: "instant",
          label: "Importar vaga pelo link",
          hint: raw,
          accent: "sage",
          icon: Link2,
          run: async () => {
            await onImportJobFromUrl(raw);
            onClose();
          },
        });
      } else {
        const parsedFinance = parseQuickFinanceInput(raw);
        if (parsedFinance) {
          const isIncome = parsedFinance.kind === "income";
          instant.push({
            id: "instant-finance",
            group: "instant",
            label: `${isIncome ? "Registrar receita" : "Registrar despesa"}: ${parsedFinance.description}`,
            hint: `${isIncome ? "+" : "-"}${formatCurrencyBRL(parsedFinance.amount)} · Hoje`,
            accent: isIncome ? "emerald" : "rose",
            icon: Wallet,
            run: async () => {
              await onQuickCreateTransaction({
                category_id: null,
                kind: parsedFinance.kind,
                amount: parsedFinance.amount,
                description: parsedFinance.description,
                occurred_on: today,
                source: "natural_language",
              });
              onClose();
            },
          });
        }

        const parsedTask = parseQuickTaskInput(raw);
        if (parsedTask) {
          instant.push({
            id: "instant-task",
            group: "instant",
            label: `Criar tarefa hoje: ${parsedTask.title}`,
            hint:
              parsedTask.priority === "high"
                ? "Prioridade alta"
                : "Prioridade média",
            accent: "sage",
            icon: ListTodo,
            run: async () => {
              await onQuickCreateTask(
                parsedTask.title,
                parsedTask.priority,
                today,
              );
              onClose();
            },
          });
        }
      }
    }

    const staticItems: PaletteCommandItem[] = [
      {
        id: "nav-overview",
        group: "navigate",
        label: "Hoje — Visão geral e roteiro",
        hint: activeTab === "overview" ? "Área atual" : undefined,
        shortcut: "1",
        icon: LayoutDashboard,
        run: () => {
          onSelectTab("overview");
          onClose();
        },
      },
      {
        id: "nav-agenda",
        group: "navigate",
        label: "Agenda & Rotinas",
        hint: activeTab === "agenda" ? "Área atual" : "Modo Dia e Kanban Semana",
        shortcut: "2",
        icon: CalendarDays,
        run: () => {
          onSelectTab("agenda");
          onClose();
        },
      },
      {
        id: "nav-finance",
        group: "navigate",
        label: "Finanças",
        hint: activeTab === "finance" ? "Área atual" : "Fluxo de caixa e categorias",
        shortcut: "3",
        icon: Wallet,
        run: () => {
          onSelectTab("finance");
          onClose();
        },
      },
      {
        id: "nav-jobs",
        group: "navigate",
        label: "Carreira & Vagas",
        hint: activeTab === "jobs" ? "Área atual" : "Funil e follow-ups",
        shortcut: "4",
        icon: Briefcase,
        run: () => {
          onSelectTab("jobs");
          onClose();
        },
      },
      {
        id: "create-event",
        group: "create",
        label: "Novo compromisso ou rotina…",
        icon: CalendarPlus,
        run: () => {
          onClose();
          onOpenNewEvent();
        },
      },
      {
        id: "create-task",
        group: "create",
        label: "Nova tarefa detalhada…",
        icon: Plus,
        run: () => {
          onClose();
          onOpenNewTask();
        },
      },
      {
        id: "create-tx",
        group: "create",
        label: "Novo lançamento financeiro completo…",
        icon: Wallet,
        run: () => {
          onClose();
          onOpenNewTransaction();
        },
      },
      {
        id: "create-job",
        group: "create",
        label: "Nova vaga manual…",
        icon: Briefcase,
        run: () => {
          onClose();
          onOpenNewJob();
        },
      },
      {
        id: "manage-categories",
        group: "create",
        label: "Gerenciar categorias financeiras…",
        icon: FolderKanban,
        run: () => {
          onClose();
          onOpenCategories();
        },
      },
      {
        id: "sys-refresh",
        group: "system",
        label: "Sincronizar e atualizar dados",
        shortcut: "R",
        icon: RefreshCw,
        run: () => {
          onClose();
          onRefresh();
        },
      },
    ];

    if (authEnabled) {
      staticItems.push(
        {
          id: "sys-security",
          group: "system",
          label: "Segurança e Passkeys (Biometria)",
          icon: Fingerprint,
          run: () => {
            onClose();
            onOpenSecurity();
          },
        },
        {
          id: "sys-logout",
          group: "system",
          label: "Encerrar sessão",
          accent: "rose",
          icon: LogOut,
          run: () => {
            onClose();
            onLogout();
          },
        },
      );
    }

    if (!raw) {
      return staticItems;
    }

    const qLower = raw.toLowerCase();
    const matchedStatic = staticItems.filter(
      (item) =>
        item.label.toLowerCase().includes(qLower) ||
        (item.hint?.toLowerCase().includes(qLower) ?? false),
    );

    return [...instant, ...matchedStatic];
  }, [
    activeTab,
    authEnabled,
    onClose,
    onImportJobFromUrl,
    onLogout,
    onOpenCategories,
    onOpenNewEvent,
    onOpenNewJob,
    onOpenNewTask,
    onOpenNewTransaction,
    onOpenSecurity,
    onQuickCreateTask,
    onQuickCreateTransaction,
    onRefresh,
    onSelectTab,
    query,
  ]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  if (!open) {
    return null;
  }

  const safeIndex =
    items.length === 0 ? -1 : Math.min(selectedIndex, items.length - 1);

  async function executeItem(item: PaletteCommandItem | undefined) {
    if (!item || submitting) {
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      await item.run();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível executar este comando.",
      );
      setSubmitting(false);
    }
  }

  function handleKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      if (items.length > 0) {
        setSelectedIndex((prev) => (prev + 1) % items.length);
      }
      return;
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length > 0) {
        setSelectedIndex((prev) => (prev - 1 + items.length) % items.length);
      }
      return;
    }
    if (e.key === "Enter" && safeIndex >= 0) {
      e.preventDefault();
      void executeItem(items[safeIndex]);
    }
  }

  const groupedOrder: Array<PaletteCommandItem["group"]> = [
    "instant",
    "navigate",
    "create",
    "system",
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Captura rápida e comandos"
      onKeyDown={handleKeyDown}
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/65 px-3 pt-[10vh] pb-6 sm:px-4 sm:pt-[13vh]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div className="corvo-surface-enter w-full max-w-xl overflow-hidden rounded-2xl border border-[#283A32] bg-[#0D1411] shadow-[0_24px_60px_rgba(0,0,0,0.65)]">
        <div className="flex items-center gap-3 border-b border-[#1E2B25] px-4 py-3">
          {submitting ? (
            <Loader2 className="text-sage-300 h-4 w-4 shrink-0 animate-spin" />
          ) : (
            <Search className="h-4 w-4 shrink-0 text-slate-400" />
          )}
          <input
            ref={inputRef}
            type="text"
            value={query}
            disabled={submitting}
            onChange={(e) => {
              setQuery(e.target.value);
              if (error) {
                setError(null);
              }
            }}
            placeholder='Gasto ("Almoço 38,50"), tarefa ("Ligar p/ contador !"), link de vaga ou comando…'
            className="min-w-0 flex-1 bg-transparent text-sm text-slate-100 placeholder:text-[#687F74] focus:outline-none"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-[#25352E] bg-[#141E1A] px-2 py-0.5 font-mono text-[11px] text-slate-400 transition-colors hover:text-slate-200"
          >
            Esc
          </button>
        </div>

        {error && (
          <p
            role="alert"
            className="border-b border-rose-500/30 bg-rose-500/10 px-4 py-2 text-xs text-rose-200"
          >
            {error}
          </p>
        )}

        <div className="max-h-[58vh] overflow-y-auto p-2">
          {items.length === 0 ? (
            <p className="px-3 py-8 text-center text-xs text-slate-400">
              Nenhum comando correspondente.
            </p>
          ) : (
            groupedOrder.map((groupKey) => {
              const groupItems = items.filter((it) => it.group === groupKey);
              if (groupItems.length === 0) {
                return null;
              }
              return (
                <div key={groupKey} className="mb-2 last:mb-0">
                  <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-slate-500">
                    {GROUP_LABELS[groupKey]}
                  </p>
                  <div className="space-y-0.5">
                    {groupItems.map((item) => {
                      const flatIdx = items.indexOf(item);
                      const active = flatIdx === safeIndex;
                      const Icon = item.icon;
                      const accentColor =
                        item.accent === "emerald"
                          ? "text-emerald-400"
                          : item.accent === "rose"
                            ? "text-rose-400"
                            : item.accent === "sage"
                              ? "text-sage-300"
                              : "text-slate-400";

                      return (
                        <button
                          key={item.id}
                          type="button"
                          disabled={submitting}
                          onMouseEnter={() => setSelectedIndex(flatIdx)}
                          onClick={() => void executeItem(item)}
                          className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-xs transition-colors ${
                            active
                              ? "bg-[#18251F] text-slate-50"
                              : "text-slate-300 hover:bg-[#141E19]"
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active && !item.accent
                                  ? "text-sage-300"
                                  : accentColor
                              }`}
                            />
                            <span className="truncate font-medium">
                              {item.label}
                            </span>
                          </div>

                          <div className="flex shrink-0 items-center gap-2">
                            {item.hint && (
                              <span
                                className={`max-w-[190px] truncate font-mono text-[11px] tabular-nums ${
                                  item.accent === "emerald"
                                    ? "text-emerald-400"
                                    : item.accent === "rose"
                                      ? "text-rose-400"
                                      : "text-slate-400"
                                }`}
                              >
                                {item.hint}
                              </span>
                            )}
                            {item.shortcut ? (
                              <kbd className="rounded border border-[#283931] bg-[#0F1714] px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
                                {item.shortcut}
                              </kbd>
                            ) : active ? (
                              <CornerDownLeft className="text-sage-300 h-3.5 w-3.5" />
                            ) : (
                              <ArrowRight className="h-3.5 w-3.5 opacity-0" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#1A2621] bg-[#0A100E] px-4 py-2 text-[11px] text-slate-500">
          <span>
            Dica: comece com <code className="text-emerald-400">+</code> para
            receita ou termine com <code className="text-amber-300">!</code>{" "}
            para tarefa urgente
          </span>
          <span className="hidden items-center gap-1.5 font-mono sm:inline-flex">
            <span>↑↓ navegar</span>
            <span>·</span>
            <span>↵ executar</span>
          </span>
        </div>
      </div>
    </div>
  );
}
