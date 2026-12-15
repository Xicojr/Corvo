import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  CalendarDays,
  Download,
  Fingerprint,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Plus,
  RefreshCw,
  Wallet,
} from "lucide-react";

import { AgendaView, type AgendaItemFilter } from "./components/AgendaView";
import { AuthGate } from "./components/AuthGate";
import { CategoriesModal } from "./components/CategoriesModal";
import { EventModal } from "./components/EventModal";
import { OfflineBanner } from "./components/OfflineBanner";
import { OverviewView } from "./components/OverviewView";
import { SecurityModal } from "./components/SecurityModal";
import { SummaryCards } from "./components/SummaryCards";
import { TaskModal } from "./components/TaskModal";
import { TransactionList } from "./components/TransactionList";
import { TransactionModal } from "./components/TransactionModal";
import {
  addDaysIsoDate,
  formatDateBR,
  getWeekStartIso,
  localIsoDateFromDateTime,
  shiftEventRangeToTargetDay,
  todayIsoDate,
} from "./lib/formatters";
import { getQueuedMutationsCount } from "./lib/offlineStore";
import type { SuggestedSlot } from "./lib/smartReschedule";
import {
  agendaApi,
  authApi,
  dashboardApi,
  financeApi,
  syncOfflineQueue,
} from "./services/api";
import type {
  AgendaEvent,
  AgendaEventCreate,
  AgendaEventUpdate,
  DashboardOverview,
  EventOccurrenceUpsert,
  GoogleCalendarStatus,
  Task,
  TaskCreate,
  TaskUpdate,
} from "./types/agenda";
import type {
  Category,
  CategoryCreate,
  FinancialKind,
  FinancialSummary,
  Transaction,
  TransactionCreate,
} from "./types/finance";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type AppTab = "overview" | "finance" | "agenda";

const TABS: Array<{
  id: AppTab;
  label: string;
  title: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: "overview", label: "Geral", title: "Painel Geral", icon: LayoutDashboard },
  { id: "finance", label: "Financeiro", title: "Controle Financeiro", icon: Wallet },
  { id: "agenda", label: "Agenda", title: "Agenda & Rotinas", icon: CalendarDays },
];

const EMPTY_SUMMARY: FinancialSummary = {
  total_income: 0,
  total_expense: 0,
  balance: 0,
  transaction_count: 0,
};

export function App() {
  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [passkeysCount, setPasskeysCount] = useState(0);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<AppTab>("overview");

  // Overview state
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  // Finance state
  const [summary, setSummary] = useState<FinancialSummary>(EMPTY_SUMMARY);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [txFilter, setTxFilter] = useState<FinancialKind | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);

  // Agenda Kanban state
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [googleStatus, setGoogleStatus] = useState<GoogleCalendarStatus | null>(
    null,
  );
  const [anchorWeekStart, setAnchorWeekStart] = useState<string>(() =>
    getWeekStartIso(todayIsoDate()),
  );
  const [highlightedDate, setHighlightedDate] = useState<string | null>(null);
  const [agendaItemFilter, setAgendaItemFilter] =
    useState<AgendaItemFilter>("all");
  const [agendaLoading, setAgendaLoading] = useState(false);

  // Shared UI state
  const [refreshing, setRefreshing] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== "undefined" ? navigator.onLine : true,
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncingOffline, setSyncingOffline] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [installPrompt, setInstallPrompt] =
    useState<BeforeInstallPromptEvent | null>(null);

  // Modals
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AgendaEvent | null>(null);
  const [editingEventOccDate, setEditingEventOccDate] = useState<string | null>(
    null,
  );
  const [defaultEventDate, setDefaultEventDate] = useState<string | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [defaultTaskDate, setDefaultTaskDate] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    if (!toast) {
      return;
    }
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const loadOverview = useCallback(async (silent = false) => {
    if (!silent) {
      setOverviewLoading(true);
    }
    const data = await dashboardApi.getOverview(todayIsoDate());
    setOverview(data);
    setOverviewLoading(false);
  }, []);

  const loadFinance = useCallback(
    async (filter: FinancialKind | null, silent = false) => {
      if (!silent) {
        setFinanceLoading(true);
      }
      const [summaryData, transactionsData, categoriesData] = await Promise.all([
        financeApi.getSummary(),
        financeApi.listTransactions(filter),
        financeApi.listCategories(),
      ]);
      setSummary(summaryData);
      setTransactions(transactionsData);
      setCategories(categoriesData);
      setFinanceLoading(false);
    },
    [],
  );

  const loadAgenda = useCallback(
    async (weekStart: string, silent = false) => {
      if (!silent) {
        setAgendaLoading(true);
      }
      const rangeStart = addDaysIsoDate(weekStart, -14);
      const rangeEnd = addDaysIsoDate(weekStart, 20);
      const [eventsData, tasksData, gcalData] = await Promise.all([
        agendaApi.listEvents({
          start_date: rangeStart,
          end_date: rangeEnd,
          limit: 200,
        }),
        agendaApi.listTasks({ limit: 200 }),
        agendaApi.getGoogleCalendarStatus(),
      ]);
      setEvents(eventsData);
      setTasks(tasksData);
      setGoogleStatus(gcalData);
      setAgendaLoading(false);
    },
    [],
  );

  const refreshActiveTab = useCallback(
    async (tab: AppTab, isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      }
      setError(null);
      try {
        if (tab === "overview") {
          await Promise.all([
            loadOverview(isManualRefresh),
            financeApi.listCategories().then(setCategories),
          ]);
        } else if (tab === "finance") {
          await loadFinance(txFilter, isManualRefresh);
        } else {
          await loadAgenda(anchorWeekStart, isManualRefresh);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Não foi possível carregar os dados.",
        );
        setOverviewLoading(false);
        setFinanceLoading(false);
        setAgendaLoading(false);
      } finally {
        setRefreshing(false);
      }
    },
    [anchorWeekStart, loadAgenda, loadFinance, loadOverview, txFilter],
  );

  useEffect(() => {
    let active = true;
    authApi
      .getStatus()
      .then((res) => {
        if (!active) {
          return;
        }
        setAuthEnabled(res.auth_enabled);
        setAuthenticated(res.authenticated);
        setPasskeysCount(res.passkeys_count);
        setAuthChecked(true);
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setAuthChecked(true);
        setAuthenticated(true);
      });

    const onUnauthorized = () => {
      setAuthEnabled(true);
      setAuthenticated(false);
    };
    window.addEventListener("corvo:unauthorized", onUnauthorized);
    return () => {
      active = false;
      window.removeEventListener("corvo:unauthorized", onUnauthorized);
    };
  }, []);

  useEffect(() => {
    if (!authChecked || !authenticated) {
      return;
    }
    void refreshActiveTab(activeTab);
  }, [activeTab, authChecked, authenticated, refreshActiveTab]);

  const handleSyncOfflineNow = useCallback(async () => {
    if (syncingOffline) {
      return;
    }
    setSyncingOffline(true);
    try {
      const { synced } = await syncOfflineQueue();
      const remaining = await getQueuedMutationsCount();
      setPendingSyncCount(remaining);
      if (synced > 0) {
        setToast(
          `${synced} alteração(ões) offline sincronizada(s) com o servidor.`,
        );
        await refreshActiveTab(activeTab, true);
      }
    } finally {
      setSyncingOffline(false);
    }
  }, [activeTab, refreshActiveTab, syncingOffline]);

  useEffect(() => {
    void getQueuedMutationsCount().then(setPendingSyncCount);

    const onQueueChanged = () => {
      void getQueuedMutationsCount().then(setPendingSyncCount);
    };
    const onOnline = () => {
      setIsOnline(true);
      void handleSyncOfflineNow();
    };
    const onOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener("corvo:queue-changed", onQueueChanged);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("corvo:queue-changed", onQueueChanged);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [handleSyncOfflineNow]);

  const handleLogout = async () => {
    try {
      await authApi.logout();
    } finally {
      setAuthenticated(false);
      setSecurityModalOpen(false);
      setOverview(null);
      setEvents([]);
      setTasks([]);
      setTransactions([]);
    }
  };

  const handleLogoutAll = async () => {
    try {
      await authApi.logoutAll();
    } finally {
      setAuthenticated(false);
      setSecurityModalOpen(false);
      setOverview(null);
      setEvents([]);
      setTasks([]);
      setTransactions([]);
    }
  };

  const handleInstallPwa = async () => {
    if (!installPrompt) {
      return;
    }
    await installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === "accepted") {
      setInstallPrompt(null);
    }
  };

  const openCreateEvent = (dateIso?: string) => {
    setEditingEvent(null);
    setEditingEventOccDate(null);
    setDefaultEventDate(dateIso || todayIsoDate());
    setEventModalOpen(true);
  };

  const openEditEvent = (evt: AgendaEvent, occDate?: string) => {
    setEditingEvent(evt);
    setEditingEventOccDate(
      occDate || evt.original_occurrence_date || localIsoDateFromDateTime(evt.starts_at),
    );
    setDefaultEventDate(null);
    setEventModalOpen(true);
  };

  const openCreateTask = (dateIso?: string) => {
    setEditingTask(null);
    setDefaultTaskDate(dateIso !== undefined ? dateIso : todayIsoDate());
    setTaskModalOpen(true);
  };

  const openEditTask = (task: Task) => {
    setEditingTask(task);
    setDefaultTaskDate(null);
    setTaskModalOpen(true);
  };

  const handleCreateTransaction = async (payload: TransactionCreate) => {
    await financeApi.createTransaction(payload);
    setToast(`Lançamento "${payload.description}" salvo.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleDeleteTransaction = async (tx: Transaction) => {
    setDeletingTxId(tx.id);
    try {
      await financeApi.deleteTransaction(tx.id);
      setToast(`Lançamento "${tx.description}" removido.`);
      await refreshActiveTab(activeTab, true);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Erro ao remover lançamento.",
      );
    } finally {
      setDeletingTxId(null);
    }
  };

  const handleCreateCategory = async (payload: CategoryCreate) => {
    await financeApi.createCategory(payload);
    await loadFinance(txFilter, true);
  };

  const handleDeleteCategory = async (id: string) => {
    await financeApi.deleteCategory(id);
    await loadFinance(txFilter, true);
  };

  const handleCreateEvent = async (payload: AgendaEventCreate) => {
    await agendaApi.createEvent(payload);
    setToast(`Evento "${payload.title}" criado.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleUpdateEvent = async (id: string, payload: AgendaEventUpdate) => {
    await agendaApi.updateEvent(id, payload);
    setToast("Evento atualizado.");
    await refreshActiveTab(activeTab, true);
  };

  const handleSaveEventOccurrence = async (
    masterId: string,
    occDate: string,
    payload: EventOccurrenceUpsert,
  ) => {
    await agendaApi.upsertEventOccurrence(masterId, occDate, payload);
    setToast(
      payload.is_skipped
        ? `Ocorrência de ${formatDateBR(occDate)} pulada (rotina mantida).`
        : `Alteração salva apenas para ${formatDateBR(occDate)}.`,
    );
    await refreshActiveTab(activeTab, true);
  };

  const handleSmartRescheduleEvent = async (
    evt: AgendaEvent,
    occurrenceDate: string,
    slot: SuggestedSlot,
  ) => {
    const startsAt = new Date(
      `${slot.dateIso}T${slot.startTime}:00`,
    ).toISOString();
    const endsAt = new Date(
      `${slot.dateIso}T${slot.endTime}:00`,
    ).toISOString();
    if (evt.recurrence_pattern !== "none" || evt.parent_event_id) {
      const masterId = evt.parent_event_id || evt.id;
      await agendaApi.upsertEventOccurrence(masterId, occurrenceDate, {
        starts_at: startsAt,
        ends_at: endsAt,
        is_skipped: false,
      });
    } else {
      await agendaApi.updateEvent(evt.id, {
        starts_at: startsAt,
        ends_at: endsAt,
      });
    }
    setToast(
      `"${evt.title}" reagendado para ${formatDateBR(slot.dateIso)} às ${slot.startTime}.`,
    );
    await refreshActiveTab(activeTab, true);
  };

  const handleMoveEventToDay = async (
    evt: AgendaEvent,
    targetDayIso: string,
    occurrenceDate?: string,
  ) => {
    const isRecurringOrInstance =
      evt.recurrence_pattern !== "none" || Boolean(evt.parent_event_id);
    if (isRecurringOrInstance && occurrenceDate) {
      const masterId = evt.parent_event_id || evt.id;
      const shifted = shiftEventRangeToTargetDay(
        evt.starts_at,
        evt.ends_at,
        targetDayIso,
      );
      try {
        await agendaApi.upsertEventOccurrence(masterId, occurrenceDate, {
          starts_at: shifted.starts_at,
          ends_at: shifted.ends_at,
          is_skipped: false,
        });
        setToast(
          `"${evt.title}" remarcado para ${formatDateBR(targetDayIso)} (rotina mantida).`,
        );
        await refreshActiveTab(activeTab, true);
      } catch (err) {
        setToast(err instanceof Error ? err.message : "Erro ao remarcar rotina.");
      }
      return;
    }

    const currentDayIso = localIsoDateFromDateTime(evt.starts_at);
    if (currentDayIso === targetDayIso) {
      return;
    }
    const shifted = shiftEventRangeToTargetDay(
      evt.starts_at,
      evt.ends_at,
      targetDayIso,
    );
    try {
      await agendaApi.updateEvent(evt.id, shifted);
      setToast(
        `"${evt.title}" movido para ${formatDateBR(targetDayIso)}.`,
      );
      await refreshActiveTab(activeTab, true);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao mover evento.");
    }
  };

  const handleToggleEventDone = async (
    event: AgendaEvent,
    occurrenceDate?: string,
  ) => {
    const nextStatus = event.status === "completed" ? "scheduled" : "completed";
    try {
      if (
        (event.recurrence_pattern !== "none" || event.parent_event_id) &&
        occurrenceDate
      ) {
        const masterId = event.parent_event_id || event.id;
        await agendaApi.upsertEventOccurrence(masterId, occurrenceDate, {
          status: nextStatus,
        });
      } else {
        await agendaApi.updateEvent(event.id, { status: nextStatus });
      }
      await refreshActiveTab(activeTab, true);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Erro ao atualizar evento.",
      );
    }
  };

  const handleDeleteEvent = async (event: AgendaEvent) => {
    await agendaApi.deleteEvent(event.id);
    setToast(`Evento "${event.title}" removido.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleCreateTask = async (payload: TaskCreate) => {
    await agendaApi.createTask(payload);
    setToast(`Tarefa "${payload.title}" criada.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleUpdateTask = async (id: string, payload: TaskUpdate) => {
    await agendaApi.updateTask(id, payload);
    setToast("Tarefa atualizada.");
    await refreshActiveTab(activeTab, true);
  };

  const handleMoveTaskToDay = async (
    task: Task,
    targetDayIso: string,
    occurrenceDate?: string,
  ) => {
    if (
      (task.recurrence_pattern !== "none" || task.parent_task_id) &&
      occurrenceDate
    ) {
      const masterId = task.parent_task_id || task.id;
      try {
        await agendaApi.upsertTaskOccurrence(masterId, occurrenceDate, {
          due_on: targetDayIso,
          is_skipped: false,
        });
        setToast(
          `"${task.title}" remarcada para ${formatDateBR(targetDayIso)} (rotina mantida).`,
        );
        await refreshActiveTab(activeTab, true);
      } catch (err) {
        setToast(err instanceof Error ? err.message : "Erro ao remarcar tarefa.");
      }
      return;
    }

    if (task.due_on === targetDayIso) {
      return;
    }
    try {
      await agendaApi.updateTask(task.id, { due_on: targetDayIso });
      setToast(
        `"${task.title}" movida para ${formatDateBR(targetDayIso)}.`,
      );
      await refreshActiveTab(activeTab, true);
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Erro ao mover tarefa.");
    }
  };

  const handleToggleTaskDone = async (
    task: Task,
    occurrenceDate?: string,
  ) => {
    const nextStatus = task.status === "done" ? "pending" : "done";
    try {
      if (
        (task.recurrence_pattern !== "none" || task.parent_task_id) &&
        occurrenceDate
      ) {
        const masterId = task.parent_task_id || task.id;
        await agendaApi.upsertTaskOccurrence(masterId, occurrenceDate, {
          status: nextStatus,
        });
      } else {
        await agendaApi.updateTask(task.id, { status: nextStatus });
      }
      if (nextStatus === "done") {
        setToast(`Tarefa "${task.title}" concluída.`);
      }
      await refreshActiveTab(activeTab, true);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Erro ao atualizar tarefa.",
      );
    }
  };

  const handleDeleteTask = async (task: Task) => {
    await agendaApi.deleteTask(task.id);
    setToast(`Tarefa "${task.title}" removida.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleSelectDateWeek = (isoDate: string) => {
    setHighlightedDate(isoDate);
    setAnchorWeekStart(getWeekStartIso(isoDate));
  };

  const handleShiftWeek = (deltaDays: number) => {
    setHighlightedDate(null);
    setAnchorWeekStart((prev) => addDaysIsoDate(prev, deltaDays));
  };

  const handleResetCurrentWeek = () => {
    setHighlightedDate(null);
    setAnchorWeekStart(getWeekStartIso(todayIsoDate()));
  };

  const activeTabMeta = TABS.find((t) => t.id === activeTab)!;

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-slate-100">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-700 border-t-sky-400" />
      </div>
    );
  }

  if (authEnabled && !authenticated) {
    return (
      <AuthGate
        hasPasskeys={passkeysCount > 0}
        onAuthenticated={() => {
          setAuthenticated(true);
          setError(null);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-slate-950 pb-28 text-slate-100 sm:pb-12">
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3.5">
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight text-slate-50">
              {activeTabMeta.title}
            </h1>
            <p className="text-xs text-slate-400">Corvo</p>
          </div>

          <nav
            aria-label="Navegação principal"
            className="hidden items-center gap-1 rounded-xl border border-slate-800 bg-slate-900 p-1 sm:flex"
          >
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    selected
                      ? "bg-slate-800 text-slate-50"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  {tab.label}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5">
            {installPrompt && (
              <button
                type="button"
                onClick={handleInstallPwa}
                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
              >
                <Download className="h-3.5 w-3.5" />
                Instalar
              </button>
            )}
            {activeTab === "finance" && (
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                aria-label="Categorias"
                title="Categorias"
                className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-slate-300 hover:border-slate-700 hover:text-slate-100"
              >
                <FolderKanban className="h-4 w-4" />
              </button>
            )}
            {authEnabled && (
              <>
                <button
                  type="button"
                  onClick={() => setSecurityModalOpen(true)}
                  aria-label="Segurança e Biometria"
                  title="Segurança e Biometria"
                  className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-emerald-400 hover:border-emerald-500/40 hover:text-emerald-300"
                >
                  <Fingerprint className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  aria-label="Sair"
                  title="Sair"
                  className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-slate-300 hover:border-rose-500/40 hover:text-rose-300"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => refreshActiveTab(activeTab, true)}
              disabled={refreshing}
              aria-label="Atualizar"
              title="Atualizar"
              className="rounded-xl border border-slate-800 bg-slate-900 p-2.5 text-slate-300 hover:border-slate-700 hover:text-slate-100 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pt-5">
        <OfflineBanner
          isOnline={isOnline}
          pendingCount={pendingSyncCount}
          syncing={syncingOffline}
          onSyncNow={() => void handleSyncOfflineNow()}
        />

        {error && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-200">
            <div className="flex items-center gap-2.5">
              <AlertCircle className="h-5 w-5 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
            <button
              type="button"
              onClick={() => refreshActiveTab(activeTab)}
              className="rounded-xl bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-100 hover:bg-rose-500/30"
            >
              Tentar novamente
            </button>
          </div>
        )}

        {activeTab === "overview" && (
          <OverviewView
            overview={overview}
            loading={overviewLoading}
            onOpenNewTransaction={() => setTxModalOpen(true)}
            onOpenNewEvent={() => openCreateEvent()}
            onOpenNewTask={() => openCreateTask()}
            onEditEvent={openEditEvent}
            onNavigateFinance={() => setActiveTab("finance")}
            onNavigateAgenda={() => setActiveTab("agenda")}
            onToggleTaskDone={handleToggleTaskDone}
          />
        )}

        {activeTab === "finance" && (
          <div className="space-y-6">
            <SummaryCards summary={summary} />
            <TransactionList
              transactions={transactions}
              loading={financeLoading}
              activeFilter={txFilter}
              deletingId={deletingTxId}
              onFilterChange={setTxFilter}
              onDelete={handleDeleteTransaction}
            />
          </div>
        )}

        {activeTab === "agenda" && (
          <AgendaView
            events={events}
            tasks={tasks}
            googleStatus={googleStatus}
            loading={agendaLoading}
            anchorWeekStart={anchorWeekStart}
            highlightedDate={highlightedDate}
            itemFilter={agendaItemFilter}
            onItemFilterChange={setAgendaItemFilter}
            onSelectDateWeek={handleSelectDateWeek}
            onShiftWeek={handleShiftWeek}
            onResetCurrentWeek={handleResetCurrentWeek}
            onOpenNewEvent={openCreateEvent}
            onOpenNewTask={openCreateTask}
            onEditEvent={openEditEvent}
            onEditTask={openEditTask}
            onMoveEventToDay={handleMoveEventToDay}
            onMoveTaskToDay={handleMoveTaskToDay}
            onToggleEventDone={handleToggleEventDone}
            onToggleTaskDone={handleToggleTaskDone}
            onSmartRescheduleEvent={handleSmartRescheduleEvent}
          />
        )}
      </main>

      {activeTab === "finance" && (
        <div className="fixed right-4 bottom-20 z-40 sm:right-6 sm:bottom-6">
          <button
            type="button"
            onClick={() => setTxModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-2xl bg-emerald-500 px-5 py-3.5 text-sm font-bold text-slate-950 shadow-lg shadow-emerald-950/50 transition hover:bg-emerald-400 active:scale-95"
          >
            <Plus className="h-5 w-5" />
            Novo lançamento
          </button>
        </div>
      )}

      <nav
        aria-label="Navegação mobile"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-3 border-t border-slate-800 bg-slate-950/95 backdrop-blur sm:hidden"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold ${
                selected ? "text-emerald-400" : "text-slate-400"
              }`}
            >
              <Icon className="h-5 w-5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {toast && (
        <div
          role="status"
          className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-medium text-slate-100 shadow-xl sm:bottom-8"
        >
          {toast}
        </div>
      )}

      <TransactionModal
        open={txModalOpen}
        categories={categories}
        onClose={() => setTxModalOpen(false)}
        onSubmit={handleCreateTransaction}
      />

      <CategoriesModal
        open={catModalOpen}
        categories={categories}
        loading={financeLoading}
        onClose={() => setCatModalOpen(false)}
        onCreate={handleCreateCategory}
        onDelete={handleDeleteCategory}
      />

      <EventModal
        open={eventModalOpen}
        event={editingEvent}
        masterEvent={
          editingEvent?.parent_event_id
            ? events.find((e) => e.id === editingEvent.parent_event_id) || null
            : editingEvent
        }
        occurrenceDate={editingEventOccDate}
        defaultDate={defaultEventDate}
        onClose={() => setEventModalOpen(false)}
        onCreate={handleCreateEvent}
        onUpdate={handleUpdateEvent}
        onSaveOccurrence={handleSaveEventOccurrence}
        onDelete={handleDeleteEvent}
      />

      <TaskModal
        open={taskModalOpen}
        task={editingTask}
        defaultDate={defaultTaskDate}
        onClose={() => setTaskModalOpen(false)}
        onCreate={handleCreateTask}
        onUpdate={handleUpdateTask}
        onDelete={handleDeleteTask}
      />

      <SecurityModal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        onLogoutAll={handleLogoutAll}
        onPasskeysChanged={setPasskeysCount}
      />
    </div>
  );
}

export default App;
