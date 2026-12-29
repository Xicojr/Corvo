import {
  cacheGet,
  cacheSet,
  enqueueMutation,
  listQueuedMutations,
  removeQueuedMutation,
} from "../lib/offlineStore";
import type {
  AssistantChatResponse,
  AssistantContextDoc,
  AssistantContextDocUpsert,
  AssistantHistoryMessage,
  AssistantStatus,
} from "../types/assistant";
import type {
  AgendaEvent,
  AgendaEventCreate,
  AgendaEventUpdate,
  DashboardOverview,
  EventOccurrenceUpsert,
  EventStatus,
  GoogleCalendarStatus,
  MilestoneCreate,
  MilestoneDetail,
  MilestoneDistributeTopicsPayload,
  MilestoneStatus,
  MilestoneSummary,
  MilestoneUpdate,
  Task,
  TaskCreate,
  TaskOccurrenceUpsert,
  TaskStatus,
  TaskUpdate,
} from "../types/agenda";
import type {
  CardInvoice,
  CardInvoicePayPayload,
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
  PriceSnapshotSource,
  RecurringBillRegisterPayload,
  RecurringDeleteAction,
  RecurringEntry,
  RecurringEntryCreate,
  RecurringEntryUpdate,
  RecurringOverview,
  Transaction,
  TransactionCreate,
  TransactionRecurringActionResult,
  WishlistImportance,
  WishlistItem,
  WishlistItemCreate,
  WishlistItemUpdate,
  WishlistPriceSnapshot,
  WishlistPurchasePayload,
  WishlistStatus,
  WishlistSummary,
} from "../types/finance";
import type {
  JobApplication,
  JobApplicationCreate,
  JobApplicationUpdate,
  JobFunnelSummary,
  JobStatus,
} from "../types/jobs";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://127.0.0.1:8000"
).replace(/\/+$/, "");

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const data = await response.json();
    if (typeof data?.detail === "string") {
      return data.detail;
    }
    if (Array.isArray(data?.detail) && data.detail.length > 0) {
      return data.detail
        .map((item: { msg?: string }) => item.msg || JSON.stringify(item))
        .join("; ");
    }
  } catch {
    // fallback to HTTP status
  }
  return `Erro HTTP ${response.status}`;
}

function isNetworkFailure(err: unknown): boolean {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return true;
  }
  return err instanceof TypeError;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || "GET").toUpperCase();
  const isAuthPath = path.startsWith("/auth/");

  try {
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      credentials: "include",
      headers: {
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });

    if (!response.ok) {
      if (response.status === 401 && !isAuthPath) {
        window.dispatchEvent(new Event("corvo:unauthorized"));
      }
      throw new Error(await extractErrorMessage(response));
    }

    if (response.status === 204) {
      return undefined as T;
    }

    const data = (await response.json()) as T;
    if (method === "GET" && !isAuthPath) {
      void cacheSet(path, data);
    }
    return data;
  } catch (err) {
    if (!isAuthPath && isNetworkFailure(err)) {
      if (method === "GET") {
        const cached = await cacheGet<T>(path);
        if (cached !== null) {
          return cached;
        }
      } else if (path !== "/jobs/import") {
        const bodyText =
          typeof init?.body === "string" ? init.body : null;
        await enqueueMutation({ path, method, body: bodyText });
        return undefined as T;
      } else {
        throw new Error(
          "Sem conexão com a internet para buscar os dados do link da vaga.",
        );
      }
    }
    throw err;
  }
}

export async function syncOfflineQueue(): Promise<{
  synced: number;
  failed: number;
}> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return { synced: 0, failed: 0 };
  }
  const queued = await listQueuedMutations();
  let synced = 0;
  let failed = 0;

  for (const item of queued) {
    if (item.id === undefined) {
      continue;
    }
    try {
      const response = await fetch(`${API_BASE_URL}${item.path}`, {
        method: item.method,
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: item.body ?? undefined,
      });
      if (response.ok || (response.status >= 400 && response.status < 500 && response.status !== 401)) {
        await removeQueuedMutation(item.id);
        if (response.ok) {
          synced += 1;
        } else {
          failed += 1;
        }
      } else {
        break;
      }
    } catch {
      break;
    }
  }
  return { synced, failed };
}

function buildQuery(params: Record<string, string | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) {
      search.set(key, value);
    }
  }
  const encoded = search.toString();
  return encoded ? `?${encoded}` : "";
}

export const financeApi = {
  getSummary(filters?: {
    start_date?: string | null;
    end_date?: string | null;
  }): Promise<FinancialSummary> {
    return request<FinancialSummary>(
      `/finance/summary${buildQuery({
        start_date: filters?.start_date,
        end_date: filters?.end_date,
      })}`,
    );
  },

  getAnalytics(months = 6): Promise<FinanceAnalytics> {
    return request<FinanceAnalytics>(
      `/finance/analytics${buildQuery({ months: String(months) })}`,
    );
  },

  listTransactions(filters?: {
    kind?: FinancialKind | null;
    payment_method?: PaymentMethod | null;
    card_id?: string | null;
    invoice_month?: string | null;
    start_date?: string | null;
    end_date?: string | null;
  }): Promise<Transaction[]> {
    return request<Transaction[]>(
      `/finance/transactions${buildQuery({
        kind: filters?.kind,
        payment_method: filters?.payment_method,
        card_id: filters?.card_id,
        invoice_month: filters?.invoice_month,
        start_date: filters?.start_date,
        end_date: filters?.end_date,
      })}`,
    );
  },

  createTransaction(
    payload: TransactionCreate,
    referenceDate?: string,
  ): Promise<Transaction> {
    return request<Transaction>(
      `/finance/transactions${buildQuery({ reference_date: referenceDate })}`,
      {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          payment_method: payload.payment_method ?? "pix",
          card_id: payload.card_id ?? null,
          installments: payload.installments ?? 1,
          currency: payload.currency ?? "BRL",
          source: payload.source ?? "manual",
        }),
      },
    );
  },

  confirmTransaction(
    id: string,
    payload?: { occurred_on?: string; amount?: number },
    referenceDate?: string,
  ): Promise<Transaction> {
    return request<Transaction>(
      `/finance/transactions/${encodeURIComponent(id)}/confirm${buildQuery({
        reference_date: referenceDate,
      })}`,
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      },
    );
  },

  deleteTransaction(id: string): Promise<void> {
    return request<void>(`/finance/transactions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  applyTransactionRecurringAction(
    id: string,
    action: RecurringDeleteAction,
  ): Promise<TransactionRecurringActionResult> {
    return request<TransactionRecurringActionResult>(
      `/finance/transactions/${encodeURIComponent(id)}/recurring-action`,
      {
        method: "POST",
        body: JSON.stringify({ action }),
      },
    );
  },

  listCategories(kind?: FinancialKind | null): Promise<Category[]> {
    return request<Category[]>(`/finance/categories${buildQuery({ kind })}`);
  },

  createCategory(payload: CategoryCreate): Promise<Category> {
    return request<Category>("/finance/categories", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  deleteCategory(id: string): Promise<void> {
    return request<void>(`/finance/categories/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  listCards(activeOnly = false): Promise<FinancialCard[]> {
    return request<FinancialCard[]>(
      `/finance/cards${buildQuery({ active_only: activeOnly ? "true" : null })}`,
    );
  },

  createCard(payload: FinancialCardCreate): Promise<FinancialCard> {
    return request<FinancialCard>("/finance/cards", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateCard(id: string, payload: FinancialCardUpdate): Promise<FinancialCard> {
    return request<FinancialCard>(`/finance/cards/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteCard(id: string): Promise<void> {
    return request<void>(`/finance/cards/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  getInvoices(
    month?: string,
    referenceDate?: string,
  ): Promise<CardInvoicesOverview> {
    return request<CardInvoicesOverview>(
      `/finance/invoices${buildQuery({
        month,
        reference_date: referenceDate,
      })}`,
    );
  },

  payCardInvoice(
    cardId: string,
    invoiceMonth: string,
    payload?: CardInvoicePayPayload,
    referenceDate?: string,
  ): Promise<CardInvoice> {
    return request<CardInvoice>(
      `/finance/cards/${encodeURIComponent(cardId)}/invoices/${encodeURIComponent(invoiceMonth)}/pay${buildQuery({
        reference_date: referenceDate,
      })}`,
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      },
    );
  },

  reopenCardInvoice(cardId: string, invoiceMonth: string): Promise<void> {
    return request<void>(
      `/finance/cards/${encodeURIComponent(cardId)}/invoices/${encodeURIComponent(invoiceMonth)}/pay`,
      {
        method: "DELETE",
      },
    );
  },

  getRecurringOverview(
    month?: string,
    referenceDate?: string,
    includeCancelled = false,
  ): Promise<RecurringOverview> {
    return request<RecurringOverview>(
      `/finance/recurring${buildQuery({
        month,
        reference_date: referenceDate,
        include_cancelled: includeCancelled ? "true" : null,
      })}`,
    );
  },

  createRecurringEntry(
    payload: RecurringEntryCreate,
    referenceDate?: string,
  ): Promise<RecurringEntry> {
    return request<RecurringEntry>(
      `/finance/recurring${buildQuery({ reference_date: referenceDate })}`,
      {
        method: "POST",
        body: JSON.stringify({
          ...payload,
          payment_method: payload.payment_method ?? "pix",
          card_id: payload.card_id ?? null,
          currency: payload.currency ?? "BRL",
        }),
      },
    );
  },

  updateRecurringEntry(
    id: string,
    payload: RecurringEntryUpdate,
    referenceDate?: string,
  ): Promise<RecurringEntry> {
    return request<RecurringEntry>(
      `/finance/recurring/${encodeURIComponent(id)}${buildQuery({
        reference_date: referenceDate,
      })}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  deleteRecurringEntry(id: string): Promise<void> {
    return request<void>(`/finance/recurring/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  registerRecurringBill(
    entryId: string,
    competenceMonth: string,
    payload?: RecurringBillRegisterPayload,
  ): Promise<Transaction> {
    return request<Transaction>(
      `/finance/recurring/${encodeURIComponent(entryId)}/months/${encodeURIComponent(competenceMonth)}/register`,
      {
        method: "POST",
        body: JSON.stringify(payload ?? {}),
      },
    );
  },

  skipRecurringMonth(
    entryId: string,
    competenceMonth: string,
  ): Promise<void> {
    return request<void>(
      `/finance/recurring/${encodeURIComponent(entryId)}/months/${encodeURIComponent(competenceMonth)}/skip`,
      {
        method: "POST",
      },
    );
  },

  getWishlistSummary(): Promise<WishlistSummary> {
    return request<WishlistSummary>("/finance/wishlist/summary");
  },

  listWishlist(filters?: {
    status?: WishlistStatus | null;
    importance?: WishlistImportance | null;
    category_id?: string | null;
  }): Promise<WishlistItem[]> {
    return request<WishlistItem[]>(
      `/finance/wishlist${buildQuery({
        status: filters?.status,
        importance: filters?.importance,
        category_id: filters?.category_id,
      })}`,
    );
  },

  createWishlistItem(payload: WishlistItemCreate): Promise<WishlistItem> {
    return request<WishlistItem>("/finance/wishlist", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        currency: payload.currency ?? "BRL",
      }),
    });
  },

  updateWishlistItem(
    id: string,
    payload: WishlistItemUpdate,
  ): Promise<WishlistItem> {
    return request<WishlistItem>(
      `/finance/wishlist/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  deleteWishlistItem(id: string): Promise<void> {
    return request<void>(`/finance/wishlist/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  purchaseWishlistItem(
    id: string,
    payload: WishlistPurchasePayload,
  ): Promise<WishlistItem> {
    return request<WishlistItem>(
      `/finance/wishlist/${encodeURIComponent(id)}/purchase`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  recordWishlistPriceSnapshot(
    id: string,
    observedPrice: number,
    source: PriceSnapshotSource = "manual",
  ): Promise<WishlistItem> {
    return request<WishlistItem>(
      `/finance/wishlist/${encodeURIComponent(id)}/price-snapshots`,
      {
        method: "POST",
        body: JSON.stringify({ observed_price: observedPrice, source }),
      },
    );
  },

  listWishlistPriceHistory(id: string): Promise<WishlistPriceSnapshot[]> {
    return request<WishlistPriceSnapshot[]>(
      `/finance/wishlist/${encodeURIComponent(id)}/price-history`,
    );
  },

  getInvestments(
    months = 6,
    referenceDate?: string,
  ): Promise<InvestmentsOverview> {
    return request<InvestmentsOverview>(
      `/finance/investments${buildQuery({
        months: String(months),
        reference_date: referenceDate,
      })}`,
    );
  },

  createInvestmentAsset(
    payload: InvestmentAssetCreate,
    referenceDate?: string,
  ): Promise<InvestmentAsset> {
    return request<InvestmentAsset>(
      `/finance/investments/assets${buildQuery({
        reference_date: referenceDate,
      })}`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  updateInvestmentAsset(
    id: string,
    payload: InvestmentAssetUpdate,
    referenceDate?: string,
  ): Promise<InvestmentAsset> {
    return request<InvestmentAsset>(
      `/finance/investments/assets/${encodeURIComponent(id)}${buildQuery({
        reference_date: referenceDate,
      })}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  deleteInvestmentAsset(id: string): Promise<void> {
    return request<void>(
      `/finance/investments/assets/${encodeURIComponent(id)}`,
      {
        method: "DELETE",
      },
    );
  },

  createInvestmentMovement(
    assetId: string,
    payload: InvestmentMovementCreate,
  ): Promise<InvestmentMovement> {
    return request<InvestmentMovement>(
      `/finance/investments/assets/${encodeURIComponent(assetId)}/movements`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  deleteInvestmentMovement(movementId: string): Promise<void> {
    return request<void>(
      `/finance/investments/movements/${encodeURIComponent(movementId)}`,
      {
        method: "DELETE",
      },
    );
  },
};

export const agendaApi = {
  listEvents(filters?: {
    status?: EventStatus | null;
    is_routine?: boolean | null;
    start_date?: string | null;
    end_date?: string | null;
    limit?: number;
  }): Promise<AgendaEvent[]> {
    const query = buildQuery({
      status: filters?.status,
      is_routine:
        filters?.is_routine === undefined || filters?.is_routine === null
          ? null
          : String(filters.is_routine),
      start_date: filters?.start_date,
      end_date: filters?.end_date,
      limit: filters?.limit ? String(filters.limit) : "200",
    });
    return request<AgendaEvent[]>(`/agenda/events${query}`);
  },

  createEvent(payload: AgendaEventCreate): Promise<AgendaEvent> {
    return request<AgendaEvent>("/agenda/events", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        source: payload.source ?? "manual",
      }),
    });
  },

  updateEvent(id: string, payload: AgendaEventUpdate): Promise<AgendaEvent> {
    return request<AgendaEvent>(`/agenda/events/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteEvent(id: string): Promise<void> {
    return request<void>(`/agenda/events/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  upsertEventOccurrence(
    eventId: string,
    occurrenceDate: string,
    payload: EventOccurrenceUpsert,
  ): Promise<AgendaEvent> {
    return request<AgendaEvent>(
      `/agenda/events/${encodeURIComponent(eventId)}/occurrences/${encodeURIComponent(occurrenceDate)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  listTasks(filters?: {
    status?: TaskStatus | null;
    is_routine?: boolean | null;
    limit?: number;
  }): Promise<Task[]> {
    return request<Task[]>(
      `/agenda/tasks${buildQuery({
        status: filters?.status,
        is_routine:
          filters?.is_routine === undefined || filters?.is_routine === null
            ? null
            : String(filters.is_routine),
        limit: filters?.limit ? String(filters.limit) : "200",
      })}`,
    );
  },

  createTask(payload: TaskCreate): Promise<Task> {
    return request<Task>("/agenda/tasks", {
      method: "POST",
      body: JSON.stringify({
        ...payload,
        source: payload.source ?? "manual",
      }),
    });
  },

  updateTask(id: string, payload: TaskUpdate): Promise<Task> {
    return request<Task>(`/agenda/tasks/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteTask(id: string): Promise<void> {
    return request<void>(`/agenda/tasks/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  upsertTaskOccurrence(
    taskId: string,
    occurrenceDate: string,
    payload: TaskOccurrenceUpsert,
  ): Promise<Task> {
    return request<Task>(
      `/agenda/tasks/${encodeURIComponent(taskId)}/occurrences/${encodeURIComponent(occurrenceDate)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  getGoogleCalendarStatus(): Promise<GoogleCalendarStatus> {
    return request<GoogleCalendarStatus>("/agenda/google-calendar/status");
  },

  listMilestones(filters?: {
    status?: MilestoneStatus | null;
    pinned_only?: boolean;
  }): Promise<MilestoneSummary[]> {
    const query = buildQuery({
      status: filters?.status,
      pinned_only: filters?.pinned_only ? "true" : null,
    });
    return request<MilestoneSummary[]>(`/agenda/milestones${query}`);
  },

  getMilestoneDetail(id: string): Promise<MilestoneDetail> {
    return request<MilestoneDetail>(
      `/agenda/milestones/${encodeURIComponent(id)}`,
    );
  },

  createMilestone(payload: MilestoneCreate): Promise<MilestoneSummary> {
    return request<MilestoneSummary>("/agenda/milestones", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  updateMilestone(
    id: string,
    payload: MilestoneUpdate,
  ): Promise<MilestoneSummary> {
    return request<MilestoneSummary>(
      `/agenda/milestones/${encodeURIComponent(id)}`,
      {
        method: "PATCH",
        body: JSON.stringify(payload),
      },
    );
  },

  deleteMilestone(id: string): Promise<void> {
    return request<void>(`/agenda/milestones/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  distributeMilestoneTopics(
    id: string,
    payload: MilestoneDistributeTopicsPayload,
  ): Promise<Task[]> {
    return request<Task[]>(
      `/agenda/milestones/${encodeURIComponent(id)}/distribute-topics`,
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
    );
  },

  rescheduleOverdueMilestoneTasks(
    id: string,
  ): Promise<{ rescheduled_count: number; tasks: Task[] }> {
    return request<{ rescheduled_count: number; tasks: Task[] }>(
      `/agenda/milestones/${encodeURIComponent(id)}/reschedule-overdue`,
      {
        method: "POST",
        body: JSON.stringify({}),
      },
    );
  },
};

export const dashboardApi = {
  getOverview(referenceDate?: string): Promise<DashboardOverview> {
    return request<DashboardOverview>(
      `/dashboard/overview${buildQuery({ reference_date: referenceDate })}`,
    );
  },
};

export interface AuthStatus {
  auth_enabled: boolean;
  authenticated: boolean;
  backup_codes_remaining: number;
  passkeys_count: number;
}

export interface AuthLoginResponse {
  authenticated: boolean;
  method: string;
  expires_at: string;
  backup_codes_remaining: number;
}

export interface PasskeyItem {
  id: string;
  device_name: string;
  created_at: string;
  last_used_at: string | null;
}

export const authApi = {
  getStatus(): Promise<AuthStatus> {
    return request<AuthStatus>("/auth/status");
  },

  login(code: string): Promise<AuthLoginResponse> {
    return request<AuthLoginResponse>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ code }),
    });
  },

  logout(): Promise<void> {
    return request<void>("/auth/logout", {
      method: "POST",
    });
  },

  logoutAll(): Promise<void> {
    return request<void>("/auth/logout-all", {
      method: "POST",
    });
  },

  listPasskeys(): Promise<PasskeyItem[]> {
    return request<PasskeyItem[]>("/auth/passkeys");
  },

  getPasskeyRegisterOptions(): Promise<Record<string, unknown>> {
    return request<Record<string, unknown>>("/auth/passkeys/register/options", {
      method: "POST",
    });
  },

  verifyPasskeyRegister(
    credential: unknown,
    deviceName: string,
  ): Promise<PasskeyItem> {
    return request<PasskeyItem>("/auth/passkeys/register/verify", {
      method: "POST",
      body: JSON.stringify({ credential, device_name: deviceName }),
    });
  },

  deletePasskey(id: string): Promise<void> {
    return request<void>(`/auth/passkeys/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  getPasskeyLoginOptions(): Promise<Record<string, unknown>> {
    return request<Record<string, unknown>>("/auth/passkeys/login/options", {
      method: "POST",
    });
  },

  verifyPasskeyLogin(credential: unknown): Promise<AuthLoginResponse> {
    return request<AuthLoginResponse>("/auth/passkeys/login/verify", {
      method: "POST",
      body: JSON.stringify({ credential }),
    });
  },
};

export const jobsApi = {
  getSummary(): Promise<JobFunnelSummary> {
    return request<JobFunnelSummary>("/jobs/summary");
  },

  listJobs(status?: JobStatus | null): Promise<JobApplication[]> {
    return request<JobApplication[]>(`/jobs${buildQuery({ status })}`);
  },

  createJob(payload: JobApplicationCreate): Promise<JobApplication> {
    return request<JobApplication>("/jobs", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  importFromUrl(url: string): Promise<JobApplication> {
    return request<JobApplication>("/jobs/import", {
      method: "POST",
      body: JSON.stringify({ url }),
    });
  },

  updateJob(id: string, payload: JobApplicationUpdate): Promise<JobApplication> {
    return request<JobApplication>(`/jobs/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  deleteJob(id: string): Promise<void> {
    return request<void>(`/jobs/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },
};

export const assistantApi = {
  getStatus(): Promise<AssistantStatus> {
    return request<AssistantStatus>("/assistant/status");
  },

  listContextDocs(): Promise<AssistantContextDoc[]> {
    return request<AssistantContextDoc[]>("/assistant/context-docs");
  },

  upsertContextDoc(
    slug: string,
    payload: AssistantContextDocUpsert,
  ): Promise<AssistantContextDoc> {
    return request<AssistantContextDoc>(
      `/assistant/context-docs/${encodeURIComponent(slug)}`,
      {
        method: "PUT",
        body: JSON.stringify(payload),
      },
    );
  },

  deleteContextDoc(slug: string): Promise<void> {
    return request<void>(
      `/assistant/context-docs/${encodeURIComponent(slug)}`,
      {
        method: "DELETE",
      },
    );
  },

  chat(
    message: string,
    history: AssistantHistoryMessage[],
  ): Promise<AssistantChatResponse> {
    return request<AssistantChatResponse>("/assistant/chat", {
      method: "POST",
      body: JSON.stringify({ message, history }),
    });
  },
};

export interface NotificationPreferences {
  routine_wrapup_enabled: boolean;
  routine_start_enabled: boolean;
  critical_deadlines_enabled: boolean;
  finance_and_jobs_enabled: boolean;
  quiet_hours_enabled: boolean;
  quiet_start_time: string;
  quiet_end_time: string;
  pause_routine_today: boolean;
  pause_routine_on: string | null;
}

export interface NotificationPreferencesUpdate {
  routine_wrapup_enabled?: boolean;
  routine_start_enabled?: boolean;
  critical_deadlines_enabled?: boolean;
  finance_and_jobs_enabled?: boolean;
  quiet_hours_enabled?: boolean;
  quiet_start_time?: string;
  quiet_end_time?: string;
  pause_routine_today?: boolean;
}

export interface UpcomingNotificationPreview {
  kind:
    | "routine_wrapup"
    | "routine_start"
    | "live_prep"
    | "deadline_escalation";
  scheduled_for: string;
  title: string;
  body: string;
  tag: string;
}

export interface NotificationStatus {
  configured: boolean;
  vapid_public_key: string | null;
  active_subscriptions_count: number;
  preferences?: NotificationPreferences | null;
}

export interface NotificationDispatchResult {
  alerts_evaluated: number;
  alerts_dispatched: number;
  deliveries_sent: number;
  deactivated_subscriptions: number;
}

export const notificationsApi = {
  getStatus(): Promise<NotificationStatus> {
    return request<NotificationStatus>("/notifications/status");
  },

  getPreferences(): Promise<NotificationPreferences> {
    return request<NotificationPreferences>("/notifications/preferences");
  },

  updatePreferences(
    payload: NotificationPreferencesUpdate,
  ): Promise<NotificationPreferences> {
    return request<NotificationPreferences>("/notifications/preferences", {
      method: "PATCH",
      body: JSON.stringify(payload),
    });
  },

  getPreview(): Promise<UpcomingNotificationPreview[]> {
    return request<UpcomingNotificationPreview[]>("/notifications/preview");
  },

  subscribe(payload: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    device_label?: string;
  }): Promise<NotificationStatus> {
    return request<NotificationStatus>("/notifications/subscribe", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  },

  unsubscribe(endpoint: string): Promise<void> {
    return request<void>("/notifications/unsubscribe", {
      method: "POST",
      body: JSON.stringify({ endpoint }),
    });
  },

  sendTest(): Promise<NotificationDispatchResult> {
    return request<NotificationDispatchResult>("/notifications/test", {
      method: "POST",
    });
  },
};
