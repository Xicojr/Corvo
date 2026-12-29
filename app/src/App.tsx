import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle,
  Briefcase,
  CalendarDays,
  Command,
  CreditCard,
  Download,
  Fingerprint,
  FolderKanban,
  Landmark,
  LayoutDashboard,
  LogOut,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  Repeat,
  Search,
  ShoppingBag,
  Sparkles,
  Sun,
  Wallet,
  Zap,
} from "lucide-react";

import { AgendaView, type AgendaItemFilter } from "./components/AgendaView";
import { AssistantDrawer } from "./components/AssistantDrawer";
import { AuthGate } from "./components/AuthGate";
import { CardsModal } from "./components/CardsModal";
import { CategoriesModal } from "./components/CategoriesModal";
import { CommandPalette } from "./components/CommandPalette";
import { CorvoMark } from "./components/CorvoMark";
import { EventModal } from "./components/EventModal";
import { FinanceCharts } from "./components/FinanceCharts";
import { InvestmentAssetModal } from "./components/InvestmentAssetModal";
import { InvestmentMovementModal } from "./components/InvestmentMovementModal";
import { InvestmentsView } from "./components/InvestmentsView";
import { InvoicesView } from "./components/InvoicesView";
import { JobModal } from "./components/JobModal";
import { JobsView } from "./components/JobsView";
import { MilestoneModal } from "./components/MilestoneModal";
import { NotificationCenterPopover } from "./components/NotificationCenterPopover";
import { OfflineBanner } from "./components/OfflineBanner";
import { OverviewView } from "./components/OverviewView";
import { RecurringDeleteModal } from "./components/RecurringDeleteModal";
import { RecurringModal } from "./components/RecurringModal";
import { RecurringView } from "./components/RecurringView";
import { SecurityModal } from "./components/SecurityModal";
import { SummaryCards } from "./components/SummaryCards";
import { TaskModal } from "./components/TaskModal";
import { TransactionList } from "./components/TransactionList";
import { TransactionModal } from "./components/TransactionModal";
import { WidgetView } from "./components/WidgetView";
import { WishlistModal } from "./components/WishlistModal";
import { WishlistView } from "./components/WishlistView";
import {
  addDaysIsoDate,
  currentYearMonth,
  formatCurrencyBRL,
  formatDateBR,
  formatInvoiceMonthBR,
  formatMonthYearBR,
  getWeekStartIso,
  localIsoDateFromDateTime,
  shiftEventRangeToTargetDay,
  todayIsoDate,
  toNumericAmount,
} from "./lib/formatters";
import { getQueuedMutationsCount } from "./lib/offlineStore";
import type { SuggestedSlot } from "./lib/smartReschedule";
import {
  applyThemePreference,
  getStoredThemePreference,
  nextThemePreference,
  type ThemePreference,
} from "./lib/theme";
import {
  agendaApi,
  authApi,
  dashboardApi,
  financeApi,
  jobsApi,
  syncOfflineQueue,
} from "./services/api";
import type { MutatedModule } from "./types/assistant";
import type {
  AgendaEvent,
  AgendaEventCreate,
  AgendaEventUpdate,
  DashboardOverview,
  EventOccurrenceUpsert,
  GoogleCalendarStatus,
  MilestoneCreate,
  MilestoneSummary,
  MilestoneUpdate,
  Task,
  TaskCreate,
  TaskPriority,
  TaskUpdate,
} from "./types/agenda";
import type {
  CardInvoice,
  CardInvoicesOverview,
  Category,
  CategoryCreate,
  FinanceAnalytics,
  FinancialCard,
  FinancialCardCreate,
  FinancialCardUpdate,
  FinancialKind,
  FinancialSummary,
  InvestmentAsset,
  InvestmentAssetCreate,
  InvestmentAssetUpdate,
  InvestmentMovement,
  InvestmentMovementCreate,
  InvestmentsOverview,
  PaymentMethod,
  RecurringBillRegisterPayload,
  RecurringDeleteAction,
  RecurringEntry,
  RecurringEntryCreate,
  RecurringEntryUpdate,
  RecurringMonthItem,
  RecurringOverview,
  Transaction,
  TransactionCreate,
  WishlistItem,
  WishlistItemCreate,
  WishlistItemUpdate,
  WishlistPurchasePayload,
  WishlistSummary,
} from "./types/finance";
import type {
  JobApplication,
  JobApplicationCreate,
  JobApplicationUpdate,
  JobFunnelSummary,
  JobStatus,
} from "./types/jobs";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

type AppTab = "overview" | "agenda" | "finance" | "jobs";

const TABS: Array<{
  id: AppTab;
  label: string;
  title: string;
  shortcut: string;
  icon: typeof LayoutDashboard;
}> = [
  {
    id: "overview",
    label: "Hoje",
    title: "Hoje",
    shortcut: "1",
    icon: LayoutDashboard,
  },
  {
    id: "agenda",
    label: "Agenda",
    title: "Agenda & Rotinas",
    shortcut: "2",
    icon: CalendarDays,
  },
  {
    id: "finance",
    label: "Finanças",
    title: "Finanças",
    shortcut: "3",
    icon: Wallet,
  },
  {
    id: "jobs",
    label: "Vagas",
    title: "Carreira & Vagas",
    shortcut: "4",
    icon: Briefcase,
  },
];

const THEME_LABELS: Record<ThemePreference, string> = {
  dark: "Escuro (Petróleo & Cobre)",
  light: "Claro (Papel & Petróleo)",
  system: "Automático (Sistema)",
};

const EMPTY_JOB_SUMMARY: JobFunnelSummary = {
  total: 0,
  saved: 0,
  applied: 0,
  interviewing: 0,
  offer: 0,
  rejected: 0,
  withdrawn: 0,
  upcoming_followups: 0,
};

const EMPTY_SUMMARY: FinancialSummary = {
  total_income: 0,
  total_expense: 0,
  balance: 0,
  transaction_count: 0,
};

const EMPTY_WISHLIST_SUMMARY: WishlistSummary = {
  planned_count: 0,
  purchased_count: 0,
  total_planned_amount: 0,
  priority_planned_amount: 0,
  target_reached_count: 0,
  tracked_count: 0,
};

type FinanceSubView =
  | "ledger"
  | "invoices"
  | "recurring"
  | "investments"
  | "wishlist";

export function App() {
  const [themePreference, setThemePreference] = useState<ThemePreference>(() =>
    getStoredThemePreference(),
  );
  const [authChecked, setAuthChecked] = useState(false);
  const [authEnabled, setAuthEnabled] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [passkeysCount, setPasskeysCount] = useState(0);
  const [securityModalOpen, setSecurityModalOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantInitialPrompt, setAssistantInitialPrompt] = useState<
    string | null
  >(null);
  const [activeTab, setActiveTab] = useState<AppTab>("overview");
  const [widgetMode, setWidgetMode] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("mode") === "widget";
  });
  const [agendaInitialViewMode, setAgendaInitialViewMode] = useState<
    "day" | "week" | "milestones" | null
  >(null);
  const [commandOpen, setCommandOpen] = useState(false);

  // Overview state
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);

  // Finance state
  const [financeSubView, setFinanceSubView] =
    useState<FinanceSubView>("ledger");
  const [summary, setSummary] = useState<FinancialSummary>(EMPTY_SUMMARY);
  const [analytics, setAnalytics] = useState<FinanceAnalytics | null>(null);
  const [analyticsMonths, setAnalyticsMonths] = useState<number>(6);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [cards, setCards] = useState<FinancialCard[]>([]);
  const [invoiceMonth, setInvoiceMonth] = useState<string>(() =>
    currentYearMonth(),
  );
  const [invoicesOverview, setInvoicesOverview] =
    useState<CardInvoicesOverview | null>(null);
  const [busyInvoiceCardId, setBusyInvoiceCardId] = useState<string | null>(
    null,
  );
  const [recurringMonth, setRecurringMonth] = useState<string>(() =>
    currentYearMonth(),
  );
  const [recurringOverview, setRecurringOverview] =
    useState<RecurringOverview | null>(null);
  const [recurringModalOpen, setRecurringModalOpen] = useState(false);
  const [editingRecurringEntry, setEditingRecurringEntry] =
    useState<RecurringEntry | null>(null);
  const [recurringDeleteTx, setRecurringDeleteTx] =
    useState<Transaction | null>(null);
  const [investmentsOverview, setInvestmentsOverview] =
    useState<InvestmentsOverview | null>(null);
  const [investmentAssetModalOpen, setInvestmentAssetModalOpen] =
    useState(false);
  const [editingInvestmentAsset, setEditingInvestmentAsset] =
    useState<InvestmentAsset | null>(null);
  const [movementTargetAsset, setMovementTargetAsset] =
    useState<InvestmentAsset | null>(null);
  const [wishlistItems, setWishlistItems] = useState<WishlistItem[]>([]);
  const [wishlistSummary, setWishlistSummary] = useState<WishlistSummary>(
    EMPTY_WISHLIST_SUMMARY,
  );
  const [wishlistModalOpen, setWishlistModalOpen] = useState(false);
  const [editingWishlistItem, setEditingWishlistItem] =
    useState<WishlistItem | null>(null);
  const [txFilter, setTxFilter] = useState<FinancialKind | null>(null);
  const [ledgerMonth, setLedgerMonth] = useState<string | null>(() =>
    currentYearMonth(),
  );
  const [confirmingTxId, setConfirmingTxId] = useState<string | null>(null);
  const [paymentMethodFilter, setPaymentMethodFilter] =
    useState<PaymentMethod | null>(null);
  const [cardFilter, setCardFilter] = useState<string | null>(null);
  const [financeLoading, setFinanceLoading] = useState(false);
  const [deletingTxId, setDeletingTxId] = useState<string | null>(null);

  // Agenda Kanban state
  const [events, setEvents] = useState<AgendaEvent[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [milestones, setMilestones] = useState<MilestoneSummary[]>([]);
  const [selectedMilestoneId, setSelectedMilestoneId] = useState<string | null>(
    null,
  );
  const [milestoneModalOpen, setMilestoneModalOpen] = useState(false);
  const [editingMilestone, setEditingMilestone] =
    useState<MilestoneSummary | null>(null);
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

  // Jobs tracker state
  const [jobs, setJobs] = useState<JobApplication[]>([]);
  const [jobSummary, setJobSummary] =
    useState<JobFunnelSummary>(EMPTY_JOB_SUMMARY);
  const [jobStatusFilter, setJobStatusFilter] = useState<JobStatus | null>(null);
  const [jobsLoading, setJobsLoading] = useState(false);
  const [jobModalOpen, setJobModalOpen] = useState(false);
  const [editingJob, setEditingJob] = useState<JobApplication | null>(null);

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
  const [cardsModalOpen, setCardsModalOpen] = useState(false);
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<AgendaEvent | null>(null);
  const [editingEventOccDate, setEditingEventOccDate] = useState<string | null>(
    null,
  );
  const [defaultEventDate, setDefaultEventDate] = useState<string | null>(null);
  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [editingTaskOccDate, setEditingTaskOccDate] = useState<string | null>(
    null,
  );
  const [defaultTaskDate, setDefaultTaskDate] = useState<string | null>(null);
  const [activityDraft, setActivityDraft] = useState<{
    title?: string;
    notes?: string;
    date?: string;
  } | null>(null);
  const [convertingTask, setConvertingTask] = useState<Task | null>(null);

  useEffect(() => {
    applyThemePreference(themePreference);
    if (themePreference !== "system" || typeof window === "undefined") {
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      applyThemePreference("system");
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [themePreference]);

  const handleCycleTheme = useCallback(() => {
    setThemePreference((prev) => nextThemePreference(prev));
  }, []);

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
    async (
      filter: FinancialKind | null,
      silent = false,
      months = analyticsMonths,
      pmFilter: PaymentMethod | null = paymentMethodFilter,
      cFilter: string | null = cardFilter,
      invMonth: string = invoiceMonth,
      recMonth: string = recurringMonth,
      ledMonth: string | null = ledgerMonth,
    ) => {
      if (!silent) {
        setFinanceLoading(true);
      }
      const today = todayIsoDate();
      let ledgerStart: string | null = null;
      let ledgerEnd: string | null = null;
      if (ledMonth) {
        const [y, m] = ledMonth.split("-").map(Number);
        if (y && m) {
          const lastDay = new Date(y, m, 0).getDate();
          ledgerStart = `${ledMonth}-01`;
          ledgerEnd = `${ledMonth}-${String(lastDay).padStart(2, "0")}`;
        }
      }
      // Fetch recurring overview first so due fixed subscriptions auto-materialize
      // before summary, analytics, transactions, and invoices are queried.
      const recurringData = await financeApi.getRecurringOverview(
        recMonth,
        today,
      );
      const [
        summaryData,
        analyticsData,
        transactionsData,
        categoriesData,
        cardsData,
        invoicesData,
        investmentsData,
        wishlistData,
        wishlistSummaryData,
      ] = await Promise.all([
        financeApi.getSummary({
          start_date: ledgerStart,
          end_date: ledgerEnd,
        }),
        financeApi.getAnalytics(months),
        financeApi.listTransactions({
          kind: filter,
          payment_method: pmFilter,
          card_id: cFilter,
          start_date: ledgerStart,
          end_date: ledgerEnd,
        }),
        financeApi.listCategories(),
        financeApi.listCards(),
        financeApi.getInvoices(invMonth, today),
        financeApi.getInvestments(6, today),
        financeApi.listWishlist(),
        financeApi.getWishlistSummary(),
      ]);
      setRecurringOverview(recurringData);
      setSummary(summaryData);
      setAnalytics(analyticsData);
      setTransactions(transactionsData);
      setCategories(categoriesData);
      setCards(cardsData);
      setInvoicesOverview(invoicesData);
      setInvestmentsOverview(investmentsData);
      setWishlistItems(wishlistData);
      setWishlistSummary(wishlistSummaryData);
      setFinanceLoading(false);
    },
    [
      analyticsMonths,
      cardFilter,
      invoiceMonth,
      ledgerMonth,
      paymentMethodFilter,
      recurringMonth,
    ],
  );

  const loadAgenda = useCallback(
    async (weekStart: string, silent = false) => {
      if (!silent) {
        setAgendaLoading(true);
      }
      const rangeStart = addDaysIsoDate(weekStart, -14);
      const rangeEnd = addDaysIsoDate(weekStart, 20);
      const [eventsData, tasksData, gcalData, milestonesData] = await Promise.all([
        agendaApi.listEvents({
          start_date: rangeStart,
          end_date: rangeEnd,
          limit: 200,
        }),
        agendaApi.listTasks({ limit: 200 }),
        agendaApi.getGoogleCalendarStatus(),
        agendaApi.listMilestones(),
      ]);
      setEvents(eventsData);
      setTasks(tasksData);
      setMilestones(milestonesData);
      setGoogleStatus(gcalData);
      setAgendaLoading(false);
    },
    [],
  );

  const loadJobs = useCallback(
    async (statusFilter: JobStatus | null, silent = false) => {
      if (!silent) {
        setJobsLoading(true);
      }
      const [jobsData, summaryData] = await Promise.all([
        jobsApi.listJobs(statusFilter),
        jobsApi.getSummary(),
      ]);
      setJobs(jobsData);
      setJobSummary(summaryData);
      setJobsLoading(false);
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
            financeApi.listCards().then(setCards),
          ]);
        } else if (tab === "finance") {
          await loadFinance(txFilter, isManualRefresh);
        } else if (tab === "agenda") {
          await loadAgenda(anchorWeekStart, isManualRefresh);
        } else {
          await loadJobs(jobStatusFilter, isManualRefresh);
        }
      } catch (err) {
        const rawMsg =
          err instanceof Error
            ? err.message
            : "Não foi possível carregar os dados.";
        setError(
          /failed to fetch|networkerror|load failed/i.test(rawMsg)
            ? "Não foi possível conectar à API do Corvo. Verifique se o servidor está ativo."
            : rawMsg,
        );
        setOverviewLoading(false);
        setFinanceLoading(false);
        setAgendaLoading(false);
        setJobsLoading(false);
      } finally {
        setRefreshing(false);
      }
    },
    [
      anchorWeekStart,
      jobStatusFilter,
      loadAgenda,
      loadFinance,
      loadJobs,
      loadOverview,
      txFilter,
    ],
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

  // Consume PWA Home Screen Shortcuts (manifest.shortcuts) and Web Share Target (?share_url=...)
  useEffect(() => {
    if (!authChecked || !authenticated || typeof window === "undefined") {
      return;
    }
    const params = new URLSearchParams(window.location.search);
    if (!params.toString()) {
      return;
    }
    const tabParam = params.get("tab");
    const viewParam = params.get("view");
    const actionParam = params.get("action");
    const modeParam = params.get("mode");
    const sharedRaw = [
      params.get("share_url") || "",
      params.get("share_text") || "",
      params.get("share_title") || "",
    ]
      .join(" ")
      .trim();
    const sharedUrlMatch = sharedRaw.match(/https?:\/\/[^\s]+/i);

    if (modeParam === "widget") {
      setWidgetMode(true);
    }
    if (tabParam === "agenda") {
      setActiveTab("agenda");
      if (viewParam === "milestones") {
        setAgendaInitialViewMode("milestones");
      }
    } else if (tabParam === "finance") {
      setActiveTab("finance");
    } else if (tabParam === "jobs") {
      setActiveTab("jobs");
    } else if (tabParam === "overview") {
      setActiveTab("overview");
    }

    if (actionParam === "new-expense") {
      setActiveTab("finance");
      setTxModalOpen(true);
    } else if (actionParam === "new-task") {
      setActiveTab("agenda");
      setTaskModalOpen(true);
    }

    if (sharedUrlMatch) {
      const targetUrl = sharedUrlMatch[0];
      setWidgetMode(false);
      setActiveTab("jobs");
      void jobsApi
        .importFromUrl(targetUrl)
        .then(async () => {
          await Promise.all([loadJobs(null, true), loadOverview(true)]);
        })
        .catch(() => {
          // If auto-import fails, still open Jobs tab so user can review/add manually
        });
    }

    // Keep clean URL (preserving ?mode=widget only when in widget mode)
    const cleanUrl = modeParam === "widget" ? "/?mode=widget" : "/";
    window.history.replaceState({}, "", cleanUrl);
  }, [authChecked, authenticated, loadJobs, loadOverview]);

  const anyModalOpen =
    commandOpen ||
    txModalOpen ||
    catModalOpen ||
    cardsModalOpen ||
    recurringModalOpen ||
    recurringDeleteTx !== null ||
    investmentAssetModalOpen ||
    movementTargetAsset !== null ||
    wishlistModalOpen ||
    eventModalOpen ||
    taskModalOpen ||
    jobModalOpen ||
    securityModalOpen ||
    assistantOpen;

  useEffect(() => {
    if (!authChecked || !authenticated) {
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCommandOpen((prev) => !prev);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setAssistantOpen((prev) => !prev);
        return;
      }

      if (anyModalOpen || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === "/") {
        e.preventDefault();
        setCommandOpen(true);
        return;
      }

      if (e.key === "1") {
        setActiveTab("overview");
      } else if (e.key === "2") {
        setActiveTab("agenda");
      } else if (e.key === "3") {
        setActiveTab("finance");
      } else if (e.key === "4") {
        setActiveTab("jobs");
      } else if (e.key.toLowerCase() === "r") {
        void refreshActiveTab(activeTab, true);
      } else if (e.key.toLowerCase() === "t") {
        handleCycleTheme();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    activeTab,
    anyModalOpen,
    authChecked,
    authenticated,
    handleCycleTheme,
    refreshActiveTab,
  ]);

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
      setCommandOpen(false);
      setOverview(null);
      setEvents([]);
      setTasks([]);
      setTransactions([]);
      setCards([]);
      setInvoicesOverview(null);
      setRecurringOverview(null);
      setInvestmentsOverview(null);
      setWishlistItems([]);
      setWishlistSummary(EMPTY_WISHLIST_SUMMARY);
      setJobs([]);
      setJobSummary(EMPTY_JOB_SUMMARY);
    }
  };

  const handleLogoutAll = async () => {
    try {
      await authApi.logoutAll();
    } finally {
      setAuthenticated(false);
      setSecurityModalOpen(false);
      setCommandOpen(false);
      setOverview(null);
      setEvents([]);
      setTasks([]);
      setTransactions([]);
      setCards([]);
      setInvoicesOverview(null);
      setRecurringOverview(null);
      setInvestmentsOverview(null);
      setWishlistItems([]);
      setWishlistSummary(EMPTY_WISHLIST_SUMMARY);
      setJobs([]);
      setJobSummary(EMPTY_JOB_SUMMARY);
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
    setConvertingTask(null);
    setActivityDraft(null);
    setDefaultEventDate(dateIso || todayIsoDate());
    setEventModalOpen(true);
  };

  const openEditEvent = (evt: AgendaEvent, occDate?: string) => {
    setEditingEvent(evt);
    setEditingEventOccDate(
      occDate ||
        evt.original_occurrence_date ||
        localIsoDateFromDateTime(evt.starts_at),
    );
    setConvertingTask(null);
    setActivityDraft(null);
    setDefaultEventDate(null);
    setEventModalOpen(true);
  };

  const openCreateTask = (dateIso?: string) => {
    setEditingTask(null);
    setEditingTaskOccDate(null);
    setConvertingTask(null);
    setActivityDraft(null);
    setDefaultTaskDate(dateIso !== undefined ? dateIso : todayIsoDate());
    setTaskModalOpen(true);
  };

  const openEditTask = (task: Task, occDate?: string) => {
    setEditingTask(task);
    setEditingTaskOccDate(occDate || task.original_occurrence_date || null);
    setConvertingTask(null);
    setActivityDraft(null);
    setDefaultTaskDate(null);
    setTaskModalOpen(true);
  };

  const handleSwitchEventToTask = (draft: {
    title: string;
    notes: string;
    dueOn: string;
  }) => {
    setEventModalOpen(false);
    setEditingTask(null);
    setEditingTaskOccDate(null);
    setConvertingTask(null);
    setDefaultTaskDate(draft.dueOn);
    setActivityDraft({
      title: draft.title,
      notes: draft.notes,
      date: draft.dueOn,
    });
    setTaskModalOpen(true);
  };

  const handleSwitchTaskToEvent = (draft: {
    title: string;
    description: string;
    date: string;
  }) => {
    setTaskModalOpen(false);
    setEditingEvent(null);
    setEditingEventOccDate(null);
    setConvertingTask(null);
    setDefaultEventDate(draft.date);
    setActivityDraft({
      title: draft.title,
      notes: draft.description,
      date: draft.date,
    });
    setEventModalOpen(true);
  };

  const handleConvertTaskToEvent = (task: Task) => {
    setTaskModalOpen(false);
    setEditingEvent(null);
    setEditingEventOccDate(null);
    setConvertingTask(task);
    const targetDate = task.due_on || todayIsoDate();
    setDefaultEventDate(targetDate);
    setActivityDraft({
      title: task.title,
      notes: task.notes || "",
      date: targetDate,
    });
    setEventModalOpen(true);
  };

  const openCreateJob = () => {
    setEditingJob(null);
    setJobModalOpen(true);
  };

  const openEditJob = (job: JobApplication) => {
    setEditingJob(job);
    setJobModalOpen(true);
  };

  const handleCreateJob = async (payload: JobApplicationCreate) => {
    await jobsApi.createJob(payload);
    setToast(`Vaga "${payload.role_title}" na ${payload.company} adicionada.`);
    await Promise.all([
      loadJobs(jobStatusFilter, true),
      activeTab === "overview" ? loadOverview(true) : Promise.resolve(),
    ]);
  };

  const handleImportJobFromUrl = async (url: string) => {
    const created = await jobsApi.importFromUrl(url);
    setToast(`Vaga "${created.role_title}" importada como Salva.`);
    await Promise.all([
      loadJobs(jobStatusFilter, true),
      activeTab === "overview" ? loadOverview(true) : Promise.resolve(),
    ]);
    openEditJob(created);
  };

  const handleQuickCreateTask = async (
    title: string,
    priority: TaskPriority,
    dueOn: string,
  ) => {
    await agendaApi.createTask({
      title,
      priority,
      due_on: dueOn,
      source: "natural_language",
    });
    setToast(`Tarefa "${title}" adicionada para hoje.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleScheduleTaskToday = async (task: Task) => {
    const today = todayIsoDate();
    await agendaApi.updateTask(task.id, { due_on: today });
    setToast(`"${task.title}" agendada para hoje.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleUpdateJob = async (id: string, payload: JobApplicationUpdate) => {
    await jobsApi.updateJob(id, payload);
    setToast("Vaga atualizada.");
    await Promise.all([
      loadJobs(jobStatusFilter, true),
      activeTab === "overview" ? loadOverview(true) : Promise.resolve(),
    ]);
  };

  const handleDeleteJob = async (id: string) => {
    await jobsApi.deleteJob(id);
    setToast("Vaga removida.");
    await Promise.all([
      loadJobs(jobStatusFilter, true),
      activeTab === "overview" ? loadOverview(true) : Promise.resolve(),
    ]);
  };

  const handleQuickJobStatusChange = async (
    job: JobApplication,
    status: JobStatus,
  ) => {
    const appliedOn =
      status === "applied" && !job.applied_on ? todayIsoDate() : undefined;
    await jobsApi.updateJob(job.id, {
      status,
      ...(appliedOn ? { applied_on: appliedOn } : {}),
    });
    setToast(`Etapa de "${job.company}" atualizada.`);
    await loadJobs(jobStatusFilter, true);
  };

  const handleCreateTransaction = async (payload: TransactionCreate) => {
    await financeApi.createTransaction(payload, todayIsoDate());
    const installmentSuffix =
      payload.installments && payload.installments > 1
        ? ` em ${payload.installments}x`
        : "";
    setToast(`Lançamento "${payload.description}"${installmentSuffix} salvo.`);
    await refreshActiveTab(activeTab, true);
  };

  const handleConfirmScheduledTransaction = async (tx: Transaction) => {
    setConfirmingTxId(tx.id);
    try {
      await financeApi.confirmTransaction(tx.id, undefined, todayIsoDate());
      setToast(
        tx.kind === "income"
          ? `Recebimento de "${tx.description}" confirmado!`
          : `Pagamento de "${tx.description}" confirmado!`,
      );
      await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Erro ao confirmar lançamento.",
      );
    } finally {
      setConfirmingTxId(null);
    }
  };

  const handleDeleteTransaction = async (tx: Transaction) => {
    if (tx.recurring_entry_id) {
      setRecurringDeleteTx(tx);
      return;
    }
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

  const handleConfirmRecurringDeleteAction = async (
    tx: Transaction,
    action: RecurringDeleteAction,
  ) => {
    await financeApi.applyTransactionRecurringAction(tx.id, action);
    if (action === "pause") {
      setToast(
        `"${tx.description}" marcada como Pausada (fora da soma de despesas e fatura).`,
      );
    } else if (action === "resume") {
      setToast(`"${tx.description}" reativada.`);
    } else if (action === "delete_single") {
      setToast(`Lançamento de "${tx.description}" excluído apenas neste mês.`);
    } else {
      setToast(`"${tx.description}" excluída e recorrência encerrada.`);
    }
    await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
  };

  const openCreateRecurringEntry = () => {
    setEditingRecurringEntry(null);
    setRecurringModalOpen(true);
  };

  const openEditRecurringEntry = (entry: RecurringEntry) => {
    setEditingRecurringEntry(entry);
    setRecurringModalOpen(true);
  };

  const handleCreateRecurringEntry = async (payload: RecurringEntryCreate) => {
    await financeApi.createRecurringEntry(payload, todayIsoDate());
    setToast(`Recorrência "${payload.name}" cadastrada.`);
    await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
  };

  const handleUpdateRecurringEntry = async (
    id: string,
    payload: RecurringEntryUpdate,
  ) => {
    await financeApi.updateRecurringEntry(id, payload, todayIsoDate());
    setToast("Recorrência atualizada.");
    await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
  };

  const handleTogglePauseRecurringEntry = async (entry: RecurringEntry) => {
    const nextStatus = entry.status === "paused" ? "active" : "paused";
    await financeApi.updateRecurringEntry(
      entry.id,
      { status: nextStatus },
      todayIsoDate(),
    );
    setToast(
      nextStatus === "paused"
        ? `"${entry.name}" pausada.`
        : `"${entry.name}" reativada.`,
    );
    await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
  };

  const handleDeleteRecurringEntry = async (entry: RecurringEntry) => {
    await financeApi.deleteRecurringEntry(entry.id);
    setToast(`Recorrência "${entry.name}" removida.`);
    await loadFinance(txFilter, true);
  };

  const handleRegisterRecurringBill = async (
    item: RecurringMonthItem,
    payload: RecurringBillRegisterPayload,
  ) => {
    await financeApi.registerRecurringBill(
      item.entry.id,
      item.competence_month,
      payload,
    );
    setToast(
      `Conta "${item.entry.name}" de ${formatInvoiceMonthBR(item.competence_month)} registrada.`,
    );
    await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
  };

  const handleSkipRecurringMonth = async (item: RecurringMonthItem) => {
    await financeApi.skipRecurringMonth(item.entry.id, item.competence_month);
    setToast(
      `"${item.entry.name}" dispensada em ${formatInvoiceMonthBR(item.competence_month)}.`,
    );
    await loadFinance(txFilter, true);
  };

  const openCreateInvestmentAsset = () => {
    setEditingInvestmentAsset(null);
    setInvestmentAssetModalOpen(true);
  };

  const openEditInvestmentAsset = (asset: InvestmentAsset) => {
    setEditingInvestmentAsset(asset);
    setInvestmentAssetModalOpen(true);
  };

  const handleCreateInvestmentAsset = async (
    payload: InvestmentAssetCreate,
  ) => {
    await financeApi.createInvestmentAsset(payload, todayIsoDate());
    setToast(`Ativo "${payload.name}" adicionado à carteira.`);
    await loadFinance(txFilter, true);
  };

  const handleUpdateInvestmentAsset = async (
    id: string,
    payload: InvestmentAssetUpdate,
  ) => {
    await financeApi.updateInvestmentAsset(id, payload, todayIsoDate());
    setToast("Ativo atualizado.");
    await loadFinance(txFilter, true);
  };

  const handleDeleteInvestmentAsset = async (asset: InvestmentAsset) => {
    await financeApi.deleteInvestmentAsset(asset.id);
    setToast(`Ativo "${asset.name}" removido.`);
    await loadFinance(txFilter, true);
  };

  const handleCreateInvestmentMovement = async (
    assetId: string,
    payload: InvestmentMovementCreate,
  ) => {
    await financeApi.createInvestmentMovement(assetId, payload);
    const label =
      payload.movement_type === "redemption"
        ? "Resgate"
        : payload.movement_type === "dividend"
          ? "Provento"
          : "Aporte";
    setToast(`${label} registrado na carteira.`);
    await loadFinance(txFilter, true);
  };

  const handleDeleteInvestmentMovement = async (mov: InvestmentMovement) => {
    await financeApi.deleteInvestmentMovement(mov.id);
    setToast("Movimentação removida.");
    await loadFinance(txFilter, true);
  };

  const handleCreateCategory = async (payload: CategoryCreate) => {
    await financeApi.createCategory(payload);
    await loadFinance(txFilter, true);
  };

  const handleQuickCreateWishlistCategory = async (
    payload: CategoryCreate,
  ): Promise<Category> => {
    const created = await financeApi.createCategory(payload);
    await loadFinance(txFilter, true);
    return created;
  };

  const openCreateWishlistItem = () => {
    setEditingWishlistItem(null);
    setWishlistModalOpen(true);
  };

  const openEditWishlistItem = (item: WishlistItem) => {
    setEditingWishlistItem(item);
    setWishlistModalOpen(true);
  };

  const handleCreateWishlistItem = async (payload: WishlistItemCreate) => {
    await financeApi.createWishlistItem(payload);
    setToast(`"${payload.name}" adicionada às compras futuras.`);
    await loadFinance(txFilter, true);
  };

  const handleUpdateWishlistItem = async (
    id: string,
    payload: WishlistItemUpdate,
  ) => {
    await financeApi.updateWishlistItem(id, payload);
    setToast("Compra futura atualizada.");
    await loadFinance(txFilter, true);
  };

  const handleDeleteWishlistItem = async (item: WishlistItem) => {
    await financeApi.deleteWishlistItem(item.id);
    setToast(`"${item.name}" removida das compras futuras.`);
    await loadFinance(txFilter, true);
  };

  const handlePurchaseWishlistItem = async (
    item: WishlistItem,
    payload: WishlistPurchasePayload,
  ) => {
    await financeApi.purchaseWishlistItem(item.id, payload);
    setToast(`Compra de "${item.name}" registrada como despesa!`);
    await Promise.all([loadFinance(txFilter, true), loadOverview(true)]);
  };

  const handleDeleteCategory = async (id: string) => {
    await financeApi.deleteCategory(id);
    await loadFinance(txFilter, true);
  };

  const handleCreateCard = async (payload: FinancialCardCreate) => {
    await financeApi.createCard(payload);
    setToast(`Cartão "${payload.name}" adicionado.`);
    await loadFinance(txFilter, true);
  };

  const handleUpdateCard = async (id: string, payload: FinancialCardUpdate) => {
    await financeApi.updateCard(id, payload);
    setToast("Cartão atualizado.");
    await loadFinance(txFilter, true);
  };

  const handleDeleteCard = async (card: FinancialCard) => {
    const nextCardFilter = cardFilter === card.id ? null : cardFilter;
    await financeApi.deleteCard(card.id);
    if (cardFilter === card.id) {
      setCardFilter(null);
    }
    setToast(`Cartão "${card.name}" removido (histórico mantido).`);
    await loadFinance(
      txFilter,
      true,
      analyticsMonths,
      paymentMethodFilter,
      nextCardFilter,
    );
  };

  const handlePayCardInvoice = async (invoice: CardInvoice) => {
    setBusyInvoiceCardId(invoice.card.id);
    try {
      await financeApi.payCardInvoice(
        invoice.card.id,
        invoice.invoice_month,
        { paid_amount: toNumericAmount(invoice.total_amount) },
        todayIsoDate(),
      );
      setToast(
        `Fatura ${invoice.card.name} de ${formatInvoiceMonthBR(invoice.invoice_month)} marcada como paga.`,
      );
      await loadFinance(txFilter, true);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Erro ao dar baixa na fatura.",
      );
    } finally {
      setBusyInvoiceCardId(null);
    }
  };

  const handleReopenCardInvoice = async (invoice: CardInvoice) => {
    setBusyInvoiceCardId(invoice.card.id);
    try {
      await financeApi.reopenCardInvoice(
        invoice.card.id,
        invoice.invoice_month,
      );
      setToast(
        `Fatura ${invoice.card.name} de ${formatInvoiceMonthBR(invoice.invoice_month)} reaberta.`,
      );
      await loadFinance(txFilter, true);
    } catch (err) {
      setToast(
        err instanceof Error ? err.message : "Erro ao reabrir fatura.",
      );
    } finally {
      setBusyInvoiceCardId(null);
    }
  };

  const handleCreateEvent = async (payload: AgendaEventCreate) => {
    await agendaApi.createEvent(payload);
    if (convertingTask) {
      await agendaApi.deleteTask(convertingTask.id);
      setConvertingTask(null);
      setActivityDraft(null);
      setToast(`Tarefa "${payload.title}" alocada como compromisso na agenda.`);
    } else {
      setActivityDraft(null);
      setToast(`Compromisso "${payload.title}" criado.`);
    }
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
      setToast(`"${evt.title}" movido para ${formatDateBR(targetDayIso)}.`);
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
          is_skipped: false,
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

  const handleToggleEventNotDone = async (
    event: AgendaEvent,
    occurrenceDate?: string,
  ) => {
    const nextStatus = event.status === "not_done" ? "scheduled" : "not_done";
    try {
      if (
        (event.recurrence_pattern !== "none" || event.parent_event_id) &&
        occurrenceDate
      ) {
        const masterId = event.parent_event_id || event.id;
        await agendaApi.upsertEventOccurrence(masterId, occurrenceDate, {
          status: nextStatus,
          is_skipped: false,
        });
      } else {
        await agendaApi.updateEvent(event.id, { status: nextStatus });
      }
      setToast(
        nextStatus === "not_done"
          ? `"${event.title}" marcado como não cumprido.`
          : `"${event.title}" reaberto.`,
      );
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
    if (
      editingTask &&
      editingTask.recurrence_pattern !== "none" &&
      editingTaskOccDate &&
      payload.status &&
      payload.status !== "pending"
    ) {
      const { status: occStatus, ...seriesRest } = payload;
      await agendaApi.updateTask(id, { ...seriesRest, status: "pending" });
      await agendaApi.upsertTaskOccurrence(id, editingTaskOccDate, {
        status: occStatus,
        notes: payload.notes,
        is_skipped: false,
      });
      setToast(
        `Status de ${formatDateBR(editingTaskOccDate)} atualizado (rotina mantida).`,
      );
      await refreshActiveTab(activeTab, true);
      return;
    }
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
      setToast(`"${task.title}" movida para ${formatDateBR(targetDayIso)}.`);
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
          is_skipped: false,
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

  const handleToggleTaskNotDone = async (
    task: Task,
    occurrenceDate?: string,
  ) => {
    const nextStatus = task.status === "not_done" ? "pending" : "not_done";
    try {
      if (
        (task.recurrence_pattern !== "none" || task.parent_task_id) &&
        occurrenceDate
      ) {
        const masterId = task.parent_task_id || task.id;
        await agendaApi.upsertTaskOccurrence(masterId, occurrenceDate, {
          status: nextStatus,
          is_skipped: false,
        });
      } else {
        await agendaApi.updateTask(task.id, { status: nextStatus });
      }
      setToast(
        nextStatus === "not_done"
          ? `"${task.title}" marcada como não cumprida.`
          : `"${task.title}" reaberta.`,
      );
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
      <div className="bg-sheet flex min-h-screen items-center justify-center text-slate-100">
        <div className="border-t-accent h-7 w-7 animate-spin rounded-full border-2 border-slate-700" />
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

  if (widgetMode) {
    return (
      <WidgetView
        overview={overview}
        loading={overviewLoading}
        onRefresh={() => void loadOverview(false)}
        onExitWidget={() => {
          setWidgetMode(false);
          window.history.replaceState({}, "", "/");
        }}
        onQuickCreateTransaction={handleCreateTransaction}
        onToggleEventDone={handleToggleEventDone}
        onOpenMilestone={(msId) => {
          setWidgetMode(false);
          setSelectedMilestoneId(msId);
          setAgendaInitialViewMode("milestones");
          setActiveTab("agenda");
          window.history.replaceState({}, "", "/");
        }}
        onOpenJobs={() => {
          setWidgetMode(false);
          setActiveTab("jobs");
          window.history.replaceState({}, "", "/");
        }}
        onOpenAgenda={() => {
          setWidgetMode(false);
          setActiveTab("agenda");
          window.history.replaceState({}, "", "/");
        }}
      />
    );
  }

  const headerMonthLabel = overview
    ? formatMonthYearBR(overview.finance.month_start).slice(0, 3)
    : null;
  const headerBalance =
    activeTab === "finance"
      ? toNumericAmount(summary.balance)
      : overview
        ? toNumericAmount(overview.finance.month_summary.balance)
        : null;
  const activeJobsCount =
    (overview?.jobs?.summary.interviewing ?? jobSummary.interviewing) +
    (overview?.jobs?.summary.applied ?? jobSummary.applied);

  const mainContainerWidth =
    activeTab === "agenda" ? "max-w-[1380px]" : "max-w-6xl";

  const ThemeIcon =
    themePreference === "light"
      ? Sun
      : themePreference === "system"
        ? Monitor
        : Moon;

  return (
    <div className="bg-sheet flex min-h-screen flex-col text-slate-100 transition-colors duration-150">
      <a
        href="#main-content"
        className="bg-brand text-brand-fg sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded-lg focus:px-3.5 focus:py-2 focus:text-xs focus:font-bold"
      >
        Pular para o conteúdo
      </a>

      {/* Unified Horizontal Command Rail (4C Dual-Theme: Petrol & Paper) */}
      <header className="bg-cover border-hairline sticky top-0 z-30 border-b transition-colors duration-150">
        <div className="mx-auto flex h-13 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          {/* Left: Authored Corvo Mark + Horizontal Workspace Tabs */}
          <div className="flex min-w-0 items-center gap-3 lg:gap-5">
            <button
              type="button"
              onClick={() => setActiveTab("overview")}
              className="group flex shrink-0 items-center gap-2.5 rounded-lg py-1 pr-1 text-left transition-colors"
              title="Corvo — Ir para Hoje (1)"
            >
              <CorvoMark
                variant="header"
                className="h-6 w-6 transition-transform duration-150 group-hover:scale-105"
              />
              <span
                translate="no"
                className="text-sm font-bold tracking-[-0.02em] text-slate-50"
              >
                Corvo
              </span>
            </button>

            <span
              aria-hidden="true"
              className="bg-hairline hidden h-4 w-px md:block"
            />

            {/* Mobile Current Surface Title */}
            <span className="truncate text-xs font-medium text-slate-400 md:hidden">
              {activeTabMeta.title}
            </span>

            {/* Desktop Horizontal Workspace Rail */}
            <nav
              aria-label="Navegação principal"
              className="hidden h-13 items-center gap-1 md:flex"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const selected = activeTab === tab.id;
                const badgeCount =
                  tab.id === "jobs" && activeJobsCount > 0
                    ? activeJobsCount
                    : null;

                return (
                  <div
                    key={tab.id}
                    className="relative flex h-full items-center"
                  >
                    <button
                      type="button"
                      aria-current={selected ? "page" : undefined}
                      onClick={() => setActiveTab(tab.id)}
                      className={`inline-flex items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all duration-150 ${
                        selected
                          ? "bg-panel border-edge border text-slate-50"
                          : "hover:bg-hover/70 border border-transparent text-slate-400 hover:text-slate-100"
                      }`}
                    >
                      <Icon
                        className={`h-3.5 w-3.5 ${
                          selected ? "text-accent" : "opacity-80"
                        }`}
                      />
                      <span>{tab.label}</span>
                      {badgeCount !== null && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] leading-none tabular-nums ${
                            selected
                              ? "bg-brand text-brand-fg font-bold"
                              : "bg-tag text-tag-fg"
                          }`}
                        >
                          {badgeCount}
                        </span>
                      )}
                    </button>
                    {selected && (
                      <span
                        aria-hidden="true"
                        className="bg-accent absolute inset-x-2.5 bottom-0 h-[2px] rounded-t-full"
                      />
                    )}
                  </div>
                );
              })}
            </nav>
          </div>

          {/* Right: Global Capture Launcher (Ctrl+K), Live Balance, Theme & System Controls */}
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={() => setCommandOpen(true)}
              aria-label="Abrir captura rápida e comandos (Ctrl+K)"
              className="border-edge bg-panel hover:border-accent/60 hover:bg-hover inline-flex items-center gap-2.5 rounded-lg border px-2.5 py-1.5 text-xs text-slate-300 transition-colors hover:text-slate-50 sm:px-3"
            >
              <Search className="text-accent h-3.5 w-3.5 shrink-0" />
              <span className="hidden text-slate-400 sm:inline">
                Capturar ou ir para…
              </span>
              <span className="text-xs font-medium sm:hidden">Capturar</span>
              <kbd className="border-edge bg-well hidden items-center gap-0.5 rounded border px-1.5 py-0.5 font-mono text-[10px] text-slate-400 lg:inline-flex">
                <Command className="h-2.5 w-2.5" />K
              </kbd>
            </button>

            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              aria-label="Abrir Assistente Corvo (Ctrl+J)"
              title="Assistente Corvo (Ctrl+J)"
              className="border-edge bg-panel hover:border-accent/60 hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:text-slate-50"
            >
              <Sparkles className="text-accent h-3.5 w-3.5 shrink-0" />
              <span className="hidden md:inline">Assistente</span>
            </button>

            {headerBalance !== null && (
              <button
                type="button"
                onClick={() => setActiveTab("finance")}
                title="Abrir Finanças"
                className="hover:border-edge hover:bg-hover hidden items-baseline gap-1.5 rounded-lg border border-transparent px-2.5 py-1.5 text-xs transition-colors xl:inline-flex"
              >
                <span className="text-slate-500 capitalize">
                  {headerMonthLabel ?? "Saldo"}
                </span>
                <span
                  className={`font-mono font-semibold tabular-nums ${
                    headerBalance >= 0 ? "text-emerald-400" : "text-rose-400"
                  }`}
                >
                  {headerBalance >= 0 ? "+" : ""}
                  {formatCurrencyBRL(headerBalance)}
                </span>
              </button>
            )}

            <div className="flex items-center gap-0.5">
              <NotificationCenterPopover />

              <button
                type="button"
                onClick={handleCycleTheme}
                aria-label={`Alternar tema — atual: ${THEME_LABELS[themePreference]}`}
                title={`Tema: ${THEME_LABELS[themePreference]} (T)`}
                className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-50"
              >
                <ThemeIcon className="text-accent h-3.5 w-3.5" />
              </button>

              {installPrompt && (
                <button
                  type="button"
                  onClick={handleInstallPwa}
                  aria-label="Instalar aplicativo"
                  title="Instalar aplicativo"
                  className="text-accent hover:bg-hover inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span className="hidden lg:inline">App</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => refreshActiveTab(activeTab, true)}
                disabled={refreshing}
                aria-label="Atualizar dados (R)"
                title="Atualizar dados (R)"
                className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-50 disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${refreshing ? "animate-spin" : ""}`}
                />
              </button>

              {authEnabled && (
                <>
                  <button
                    type="button"
                    onClick={() => setSecurityModalOpen(true)}
                    aria-label="Segurança e Biometria"
                    title="Segurança e Biometria"
                    className="text-accent hover:bg-hover rounded-lg p-1.5 transition-colors"
                  >
                    <Fingerprint className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleLogout()}
                    aria-label="Sair"
                    title="Sair"
                    className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-rose-400"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Full-Width Workspace Sheet */}
      <div className="min-w-0 flex-1 pb-24 md:pb-14">
        <main
          id="main-content"
          className={`mx-auto ${mainContainerWidth} space-y-6 px-4 pt-6 sm:px-6 md:pt-8 lg:px-8`}
        >
          <OfflineBanner
            isOnline={isOnline}
            pendingCount={pendingSyncCount}
            syncing={syncingOffline}
            onSyncNow={() => void handleSyncOfflineNow()}
          />

          {error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-300">
              <div className="flex items-center gap-2.5">
                <AlertCircle className="h-5 w-5 shrink-0 text-rose-400" />
                <span>{error}</span>
              </div>
              <button
                type="button"
                onClick={() => refreshActiveTab(activeTab)}
                className="rounded-lg bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/30"
              >
                Tentar novamente
              </button>
            </div>
          )}

          {activeTab === "overview" && (
            <div key="tab-overview" className="corvo-surface-enter">
              <OverviewView
                overview={overview}
                loading={overviewLoading}
                onOpenNewTransaction={() => setTxModalOpen(true)}
                onOpenNewEvent={() => openCreateEvent()}
                onOpenNewTask={() => openCreateTask()}
                onOpenNewJob={openCreateJob}
                onQuickCreateTransaction={handleCreateTransaction}
                onQuickCreateTask={handleQuickCreateTask}
                onImportJobFromUrl={handleImportJobFromUrl}
                onEditEvent={openEditEvent}
                onEditTask={openEditTask}
                onEditJob={openEditJob}
                onToggleEventDone={handleToggleEventDone}
                onToggleTaskDone={handleToggleTaskDone}
                onMarkEventNotDone={handleToggleEventNotDone}
                onMarkTaskNotDone={handleToggleTaskNotDone}
                onScheduleTaskToday={handleScheduleTaskToday}
                onSmartRescheduleEvent={handleSmartRescheduleEvent}
                onNavigateFinance={() => setActiveTab("finance")}
                onNavigateAgenda={() => setActiveTab("agenda")}
                onNavigateJobs={() => setActiveTab("jobs")}
                onOpenMilestone={(msId) => {
                  setSelectedMilestoneId(msId);
                  setActiveTab("agenda");
                  void loadAgenda(anchorWeekStart, true);
                }}
              />
            </div>
          )}

          {activeTab === "finance" && (
            <div key="tab-finance" className="corvo-surface-enter space-y-6">
              <header className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-50">
                      Finanças
                    </h1>
                    <p className="mt-1 text-xs text-slate-400">
                      Fluxo de caixa, evolução mensal e planejamento de compras
                      futuras
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCardsModalOpen(true)}
                      className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold text-slate-200 transition-colors"
                    >
                      <CreditCard className="text-accent h-3.5 w-3.5" />
                      Cartões
                    </button>
                    <button
                      type="button"
                      onClick={() => setCatModalOpen(true)}
                      className="border-edge bg-panel hover:bg-hover inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold text-slate-200 transition-colors"
                    >
                      <FolderKanban className="text-accent h-3.5 w-3.5" />
                      Categorias
                    </button>
                    {financeSubView === "wishlist" ? (
                      <button
                        type="button"
                        onClick={openCreateWishlistItem}
                        className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Nova compra futura
                      </button>
                    ) : financeSubView === "recurring" ? (
                      <button
                        type="button"
                        onClick={openCreateRecurringEntry}
                        className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Nova recorrência
                      </button>
                    ) : financeSubView === "investments" ? (
                      <button
                        type="button"
                        onClick={openCreateInvestmentAsset}
                        className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Novo ativo / caixinha
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setTxModalOpen(true)}
                        className="bg-brand hover:bg-brand-hover text-brand-fg inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors"
                      >
                        <Plus className="h-4 w-4" />
                        Novo lançamento
                      </button>
                    )}
                  </div>
                </div>

                {/* Finance Sub-Navigation Rail */}
                <div
                  role="tablist"
                  aria-label="Seções de Finanças"
                  className="border-hairline flex flex-wrap items-center gap-1.5 border-b pb-3"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={financeSubView === "ledger"}
                    onClick={() => setFinanceSubView("ledger")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      financeSubView === "ledger"
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                        : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    <Wallet className="h-3.5 w-3.5" />
                    Extrato & Análise
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={financeSubView === "invoices"}
                    onClick={() => setFinanceSubView("invoices")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      financeSubView === "invoices"
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                        : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    Faturas
                    {invoicesOverview &&
                      invoicesOverview.summary.overdue_count > 0 && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-rose-400 tabular-nums">
                          {invoicesOverview.summary.overdue_count} vencida
                        </span>
                      )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={financeSubView === "recurring"}
                    onClick={() => setFinanceSubView("recurring")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      financeSubView === "recurring"
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                        : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    <Repeat className="h-3.5 w-3.5" />
                    Recorrentes & Assinaturas
                    {recurringOverview &&
                      recurringOverview.summary.pending_variable_count > 0 && (
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                            recurringOverview.summary.overdue_variable_count > 0
                              ? "bg-rose-500/20 text-rose-400"
                              : "bg-amber-500/20 text-amber-400"
                          }`}
                        >
                          {recurringOverview.summary.pending_variable_count}{" "}
                          pendente
                        </span>
                      )}
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={financeSubView === "investments"}
                    onClick={() => setFinanceSubView("investments")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      financeSubView === "investments"
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                        : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    <Landmark className="h-3.5 w-3.5" />
                    Investimentos
                  </button>

                  <button
                    type="button"
                    role="tab"
                    aria-selected={financeSubView === "wishlist"}
                    onClick={() => setFinanceSubView("wishlist")}
                    className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                      financeSubView === "wishlist"
                        ? "bg-brand-soft text-brand-soft-fg border-brand-soft-edge border"
                        : "hover:bg-hover border border-transparent text-slate-400 hover:text-slate-100"
                    }`}
                  >
                    <ShoppingBag className="h-3.5 w-3.5" />
                    Compras Futuras
                    {wishlistSummary.planned_count > 0 && (
                      <span className="bg-tag text-tag-fg rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums">
                        {wishlistSummary.planned_count}
                      </span>
                    )}
                    {wishlistSummary.target_reached_count > 0 && (
                      <span
                        title="Itens que atingiram o preço-alvo"
                        className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-400 tabular-nums"
                      >
                        {wishlistSummary.target_reached_count} no alvo
                      </span>
                    )}
                  </button>
                </div>
              </header>

              {financeSubView === "ledger" ? (
                <div className="space-y-7">
                  {recurringOverview &&
                    recurringOverview.summary.pending_variable_count > 0 && (
                      <div className="border-hairline bg-well flex flex-wrap items-center justify-between gap-3 rounded-lg border px-3.5 py-2.5 text-xs">
                        <div className="flex items-center gap-2 text-slate-200">
                          <Zap className="text-accent h-3.5 w-3.5 shrink-0" />
                          <span>
                            Você tem{" "}
                            <strong className="font-mono font-bold tabular-nums">
                              {recurringOverview.summary.pending_variable_count}
                            </strong>{" "}
                            conta(s) variável(is) aguardando o valor de{" "}
                            {formatInvoiceMonthBR(recurringOverview.month)}.
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setFinanceSubView("recurring")}
                          className="text-accent hover:text-accent-hover font-semibold"
                        >
                          Registrar contas do mês →
                        </button>
                      </div>
                    )}
                  <SummaryCards summary={summary} />
                  <FinanceCharts
                    analytics={analytics}
                    loading={financeLoading}
                    months={analyticsMonths}
                    onMonthsChange={(nextMonths) =>
                      setAnalyticsMonths(nextMonths)
                    }
                  />
                  <TransactionList
                    transactions={transactions}
                    cards={cards}
                    loading={financeLoading}
                    activeMonth={ledgerMonth}
                    activeFilter={txFilter}
                    activePaymentMethod={paymentMethodFilter}
                    activeCardId={cardFilter}
                    deletingId={deletingTxId}
                    confirmingScheduledId={confirmingTxId}
                    onMonthChange={setLedgerMonth}
                    onFilterChange={setTxFilter}
                    onPaymentMethodChange={setPaymentMethodFilter}
                    onCardFilterChange={setCardFilter}
                    onConfirmScheduled={handleConfirmScheduledTransaction}
                    onDelete={handleDeleteTransaction}
                  />
                </div>
              ) : financeSubView === "invoices" ? (
                <InvoicesView
                  overview={invoicesOverview}
                  month={invoiceMonth}
                  loading={financeLoading}
                  busyCardId={busyInvoiceCardId}
                  deletingTxId={deletingTxId}
                  onMonthChange={setInvoiceMonth}
                  onPayInvoice={handlePayCardInvoice}
                  onReopenInvoice={handleReopenCardInvoice}
                  onDeleteTransaction={handleDeleteTransaction}
                  onOpenCards={() => setCardsModalOpen(true)}
                  onOpenNewTransaction={() => setTxModalOpen(true)}
                />
              ) : financeSubView === "recurring" ? (
                <RecurringView
                  overview={recurringOverview}
                  month={recurringMonth}
                  loading={financeLoading}
                  onMonthChange={setRecurringMonth}
                  onOpenNew={openCreateRecurringEntry}
                  onEdit={openEditRecurringEntry}
                  onTogglePauseEntry={handleTogglePauseRecurringEntry}
                  onDeleteEntry={handleDeleteRecurringEntry}
                  onRegisterBill={handleRegisterRecurringBill}
                  onSkipMonth={handleSkipRecurringMonth}
                />
              ) : financeSubView === "investments" ? (
                <InvestmentsView
                  overview={investmentsOverview}
                  loading={financeLoading}
                  onOpenNewAsset={openCreateInvestmentAsset}
                  onEditAsset={openEditInvestmentAsset}
                  onDeleteAsset={handleDeleteInvestmentAsset}
                  onOpenMovement={setMovementTargetAsset}
                  onDeleteMovement={handleDeleteInvestmentMovement}
                />
              ) : (
                <WishlistView
                  items={wishlistItems}
                  summary={wishlistSummary}
                  categories={categories}
                  loading={financeLoading}
                  onOpenNewItem={openCreateWishlistItem}
                  onEditItem={openEditWishlistItem}
                  onPurchaseItem={handlePurchaseWishlistItem}
                />
              )}
            </div>
          )}

          {activeTab === "agenda" && (
            <div key="tab-agenda" className="corvo-surface-enter">
              <AgendaView
                events={events}
                tasks={tasks}
                milestones={milestones}
                initialViewMode={agendaInitialViewMode}
                selectedMilestoneId={selectedMilestoneId}
                onSelectMilestone={setSelectedMilestoneId}
                onOpenNewMilestone={() => {
                  setEditingMilestone(null);
                  setMilestoneModalOpen(true);
                }}
                onEditMilestone={(ms) => {
                  setEditingMilestone(ms);
                  setMilestoneModalOpen(true);
                }}
                onTogglePinMilestone={async (ms) => {
                  await agendaApi.updateMilestone(ms.id, {
                    pinned_on_today: !ms.pinned_on_today,
                  });
                  await Promise.all([
                    loadAgenda(anchorWeekStart, true),
                    loadOverview(true),
                  ]);
                }}
                onDeleteMilestone={async (ms) => {
                  await agendaApi.deleteMilestone(ms.id);
                  if (selectedMilestoneId === ms.id) {
                    setSelectedMilestoneId(null);
                  }
                  await Promise.all([
                    loadAgenda(anchorWeekStart, true),
                    loadOverview(true),
                  ]);
                }}
                onDeleteTask={handleDeleteTask}
                onRefreshAgenda={async () => {
                  await Promise.all([
                    loadAgenda(anchorWeekStart, true),
                    loadOverview(true),
                  ]);
                }}
                onPlanMilestoneWithAI={(ms) => {
                  setAssistantInitialPrompt(
                    `Monte ou ajuste o plano de preparação para minha data-chave "${ms.title}" (alvo: ${formatDateBR(ms.target_date)}, id: ${ms.id}). Distribua as próximas etapas/treinos/estudos na agenda.`,
                  );
                  setAssistantOpen(true);
                }}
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
                onToggleEventNotDone={handleToggleEventNotDone}
                onToggleTaskNotDone={handleToggleTaskNotDone}
                onSmartRescheduleEvent={handleSmartRescheduleEvent}
              />
            </div>
          )}

          {activeTab === "jobs" && (
            <div key="tab-jobs" className="corvo-surface-enter">
              <JobsView
                jobs={jobs}
                summary={jobSummary}
                loading={jobsLoading}
                activeStatus={jobStatusFilter}
                onStatusFilterChange={setJobStatusFilter}
                onOpenNewJob={openCreateJob}
                onEditJob={openEditJob}
                onQuickStatusChange={handleQuickJobStatusChange}
                onImportFromUrl={handleImportJobFromUrl}
              />
            </div>
          )}
        </main>
      </div>

      {/* Mobile Bottom Dock (< md) */}
      <nav
        aria-label="Navegação mobile"
        className="bg-cover border-hairline fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              aria-current={selected ? "page" : undefined}
              onClick={() => setActiveTab(tab.id)}
              className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[11px] font-semibold transition-colors ${
                selected ? "text-accent" : "text-slate-400"
              }`}
            >
              {selected && (
                <span
                  aria-hidden="true"
                  className="bg-accent absolute top-0 h-0.5 w-8 rounded-full"
                />
              )}
              <Icon className="h-4.5 w-4.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="corvo-surface-enter border-edge bg-panel fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border px-4 py-2.5 text-xs font-medium text-slate-100 shadow-[0_14px_34px_rgba(0,0,0,0.35)] md:bottom-7"
        >
          {toast}
        </div>
      )}

      <CommandPalette
        open={commandOpen}
        activeTab={activeTab}
        authEnabled={authEnabled}
        themePreference={themePreference}
        onClose={() => setCommandOpen(false)}
        onSelectTab={setActiveTab}
        onChangeTheme={setThemePreference}
        onOpenNewEvent={() => openCreateEvent()}
        onOpenNewTask={() => openCreateTask()}
        onOpenNewTransaction={() => setTxModalOpen(true)}
        onOpenNewJob={openCreateJob}
        onOpenCategories={() => setCatModalOpen(true)}
        onOpenSecurity={() => setSecurityModalOpen(true)}
        onOpenAssistant={(initialPrompt) => {
          if (initialPrompt) {
            setAssistantInitialPrompt(initialPrompt);
          }
          setAssistantOpen(true);
        }}
        onRefresh={() => void refreshActiveTab(activeTab, true)}
        onLogout={() => void handleLogout()}
        onQuickCreateTransaction={handleCreateTransaction}
        onQuickCreateTask={handleQuickCreateTask}
        onImportJobFromUrl={handleImportJobFromUrl}
      />

      <TransactionModal
        open={txModalOpen}
        categories={categories}
        cards={cards}
        onClose={() => setTxModalOpen(false)}
        onSubmit={handleCreateTransaction}
        onOpenCards={() => setCardsModalOpen(true)}
      />

      <CardsModal
        open={cardsModalOpen}
        cards={cards}
        loading={financeLoading}
        onClose={() => setCardsModalOpen(false)}
        onCreate={handleCreateCard}
        onUpdate={handleUpdateCard}
        onDelete={handleDeleteCard}
      />

      <RecurringModal
        open={recurringModalOpen}
        entry={editingRecurringEntry}
        categories={categories}
        cards={cards}
        defaultStartMonth={recurringMonth}
        onClose={() => setRecurringModalOpen(false)}
        onCreate={handleCreateRecurringEntry}
        onUpdate={handleUpdateRecurringEntry}
        onOpenCards={() => setCardsModalOpen(true)}
      />

      <RecurringDeleteModal
        open={recurringDeleteTx !== null}
        transaction={recurringDeleteTx}
        onClose={() => setRecurringDeleteTx(null)}
        onConfirm={handleConfirmRecurringDeleteAction}
      />

      <InvestmentAssetModal
        open={investmentAssetModalOpen}
        asset={editingInvestmentAsset}
        onClose={() => setInvestmentAssetModalOpen(false)}
        onCreate={handleCreateInvestmentAsset}
        onUpdate={handleUpdateInvestmentAsset}
      />

      <InvestmentMovementModal
        open={movementTargetAsset !== null}
        asset={movementTargetAsset}
        onClose={() => setMovementTargetAsset(null)}
        onSubmit={handleCreateInvestmentMovement}
      />

      <CategoriesModal
        open={catModalOpen}
        categories={categories}
        loading={financeLoading}
        onClose={() => setCatModalOpen(false)}
        onCreate={handleCreateCategory}
        onDelete={handleDeleteCategory}
      />

      <WishlistModal
        open={wishlistModalOpen}
        item={editingWishlistItem}
        categories={categories}
        onClose={() => setWishlistModalOpen(false)}
        onCreate={handleCreateWishlistItem}
        onUpdate={handleUpdateWishlistItem}
        onDelete={handleDeleteWishlistItem}
        onQuickCreateCategory={handleQuickCreateWishlistCategory}
        onPriceSnapshotRecorded={() => loadFinance(txFilter, true)}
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
        initialDraft={
          activityDraft
            ? {
                title: activityDraft.title,
                description: activityDraft.notes,
                date: activityDraft.date,
              }
            : null
        }
        convertingFromTaskTitle={convertingTask?.title || null}
        onClose={() => {
          setEventModalOpen(false);
          setConvertingTask(null);
          setActivityDraft(null);
        }}
        onCreate={handleCreateEvent}
        onUpdate={handleUpdateEvent}
        onSaveOccurrence={handleSaveEventOccurrence}
        onDelete={handleDeleteEvent}
        onSwitchToTask={handleSwitchEventToTask}
      />

      <TaskModal
        open={taskModalOpen}
        task={editingTask}
        defaultDate={defaultTaskDate}
        initialDraft={
          activityDraft
            ? {
                title: activityDraft.title,
                notes: activityDraft.notes,
                dueOn: activityDraft.date,
              }
            : null
        }
        onClose={() => {
          setTaskModalOpen(false);
          setActivityDraft(null);
        }}
        onCreate={handleCreateTask}
        onUpdate={handleUpdateTask}
        onDelete={handleDeleteTask}
        onSwitchToEvent={handleSwitchTaskToEvent}
        onConvertToEvent={handleConvertTaskToEvent}
      />

      <SecurityModal
        open={securityModalOpen}
        onClose={() => setSecurityModalOpen(false)}
        onLogoutAll={handleLogoutAll}
        onPasskeysChanged={setPasskeysCount}
      />

      <AssistantDrawer
        open={assistantOpen}
        initialPrompt={assistantInitialPrompt}
        onConsumeInitialPrompt={() => setAssistantInitialPrompt(null)}
        onClose={() => setAssistantOpen(false)}
        onMutatedModules={async (modules: MutatedModule[]) => {
          const tasksToRun: Array<Promise<unknown>> = [loadOverview(true)];
          if (modules.includes("finance")) {
            tasksToRun.push(loadFinance(txFilter, true));
          }
          if (modules.includes("agenda")) {
            tasksToRun.push(loadAgenda(anchorWeekStart, true));
          }
          if (modules.includes("jobs")) {
            tasksToRun.push(loadJobs(jobStatusFilter, true));
          }
          await Promise.all(tasksToRun);
        }}
      />

      <JobModal
        open={jobModalOpen}
        job={editingJob}
        onClose={() => setJobModalOpen(false)}
        onCreate={handleCreateJob}
        onUpdate={handleUpdateJob}
        onDelete={handleDeleteJob}
      />

      <MilestoneModal
        open={milestoneModalOpen}
        milestone={editingMilestone}
        onClose={() => setMilestoneModalOpen(false)}
        onCreate={async (payload: MilestoneCreate) => {
          const created = await agendaApi.createMilestone(payload);
          setSelectedMilestoneId(created.id);
          await Promise.all([
            loadAgenda(anchorWeekStart, true),
            loadOverview(true),
          ]);
        }}
        onUpdate={async (id: string, payload: MilestoneUpdate) => {
          await agendaApi.updateMilestone(id, payload);
          await Promise.all([
            loadAgenda(anchorWeekStart, true),
            loadOverview(true),
          ]);
        }}
      />
    </div>
  );
}

export default App;
