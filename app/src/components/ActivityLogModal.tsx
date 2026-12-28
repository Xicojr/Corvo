import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Globe,
  RefreshCw,
  UserPen,
  X,
} from "lucide-react";

import { activityApi } from "../services/api";
import type {
  ActivityLogItem,
  ActivityLogSummary,
  ActivitySource,
} from "../types/activity";

interface ActivityLogModalProps {
  open: boolean;
  onClose: () => void;
}

const MODULE_LABELS: Record<string, string> = {
  finance: "Finanças",
  investments: "Investimentos",
  agenda: "Agenda",
  jobs: "Vagas",
  auth: "Segurança",
  dashboard: "Painel",
  system: "Sistema",
};

function formatTimestampBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function ActivityLogModal({ open, onClose }: ActivityLogModalProps) {
  const [sourceFilter, setSourceFilter] = useState<"all" | ActivitySource>(
    "all",
  );
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [items, setItems] = useState<ActivityLogItem[]>([]);
  const [summary, setSummary] = useState<ActivityLogSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await activityApi.listLogs({
        source: sourceFilter === "all" ? undefined : sourceFilter,
        status: onlyErrors ? "error" : undefined,
        limit: 120,
      });
      setItems(res.items);
      setSummary(res.summary);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Não foi possível carregar os logs de atividade.",
      );
    } finally {
      setLoading(false);
    }
  }, [onlyErrors, sourceFilter]);

  useEffect(() => {
    if (!open) {
      return;
    }
    void loadLogs();
  }, [loadLogs, open]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="activity-log-modal-title"
    >
      <div className="bg-sheet border-edge flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl border shadow-2xl sm:rounded-2xl">
        <div className="border-hairline flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Activity className="text-accent h-5 w-5" />
            <div>
              <h2
                id="activity-log-modal-title"
                className="text-base font-bold text-slate-100"
              >
                Atividade & Logs do App
              </h2>
              <p className="text-xs text-slate-400">
                Auditoria de escritas do usuário e consultas a APIs externas
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadLogs()}
              disabled={loading}
              aria-label="Atualizar logs"
              className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading ? "animate-spin" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar modal"
              className="hover:bg-hover rounded-lg p-1.5 text-slate-400 transition-colors hover:text-slate-100"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* 24h KPI strip */}
        {summary && (
          <div className="border-hairline bg-well/40 grid grid-cols-2 gap-px border-b sm:grid-cols-4">
            <div className="px-4 py-2.5">
              <p className="text-[11px] text-slate-400">Últimas 24h</p>
              <p className="font-mono text-base font-bold text-slate-100 tabular-nums">
                {summary.total_24h}
              </p>
            </div>
            <div className="px-4 py-2.5">
              <p className="text-[11px] text-slate-400">Escritas do usuário</p>
              <p className="font-mono text-base font-bold text-slate-100 tabular-nums">
                {summary.user_actions_24h}
              </p>
            </div>
            <div className="px-4 py-2.5">
              <p className="text-[11px] text-slate-400">APIs externas</p>
              <p className="font-mono text-base font-bold text-sky-300 tabular-nums">
                {summary.external_apis_24h}
              </p>
            </div>
            <div className="px-4 py-2.5">
              <p className="text-[11px] text-slate-400">Erros</p>
              <p
                className={`font-mono text-base font-bold tabular-nums ${
                  summary.errors_24h > 0 ? "text-rose-400" : "text-emerald-400"
                }`}
              >
                {summary.errors_24h}
              </p>
            </div>
          </div>
        )}

        {/* Filters */}
        <div className="border-hairline flex flex-wrap items-center justify-between gap-2 border-b px-5 py-2.5">
          <div className="bg-cover border-edge inline-flex items-center gap-0.5 rounded-lg border p-0.5">
            {(
              [
                { id: "all", label: "Tudo" },
                { id: "user_action", label: "Usuário" },
                { id: "external_api", label: "APIs externas" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setSourceFilter(opt.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors ${
                  sourceFilter === opt.id
                    ? "bg-brand text-brand-fg"
                    : "text-slate-400 hover:text-slate-100"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-300">
            <input
              type="checkbox"
              checked={onlyErrors}
              onChange={(e) => setOnlyErrors(e.target.checked)}
              className="rounded border-slate-600 bg-slate-900"
            />
            Somente erros
          </label>
        </div>

        {/* Feed */}
        <div className="divide-hairline flex-1 divide-y overflow-y-auto">
          {error && (
            <div className="m-4 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
              {error}
            </div>
          )}

          {!loading && !error && items.length === 0 && (
            <div className="py-12 text-center text-xs text-slate-400">
              Nenhuma ação registrada para este filtro ainda.
            </div>
          )}

          {items.map((item) => {
            const isExternal = item.source === "external_api";
            const isError = item.status === "error";
            return (
              <div
                key={item.id}
                className="flex items-start justify-between gap-3 px-5 py-3 text-xs"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <span
                    className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md ${
                      isExternal
                        ? "bg-sky-500/15 text-sky-300"
                        : "bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {isExternal ? (
                      <Globe className="h-3.5 w-3.5" />
                    ) : (
                      <UserPen className="h-3.5 w-3.5" />
                    )}
                  </span>

                  <div className="min-w-0 space-y-0.5">
                    <p className="truncate font-medium text-slate-100">
                      {item.summary}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      <span className="border-hairline bg-well rounded border px-1.5 py-0.5 font-medium text-slate-300">
                        {MODULE_LABELS[item.module] || item.module}
                      </span>
                      {item.provider && (
                        <span className="font-mono text-sky-300">
                          {item.provider}
                        </span>
                      )}
                      {item.duration_ms !== null && (
                        <span className="font-mono tabular-nums">
                          {item.duration_ms}ms
                        </span>
                      )}
                      <span className="font-mono text-slate-500 tabular-nums">
                        {formatTimestampBR(item.created_at)}
                      </span>
                    </div>
                  </div>
                </div>

                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums ${
                    isError
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-emerald-500/15 text-emerald-300"
                  }`}
                >
                  {isError ? (
                    <AlertCircle className="h-3 w-3" />
                  ) : (
                    <CheckCircle2 className="h-3 w-3" />
                  )}
                  {item.status_code ?? (isError ? "ERR" : "OK")}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
