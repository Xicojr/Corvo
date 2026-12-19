import { useMemo, useState, type FormEvent } from "react";
import {
  Briefcase,
  CalendarClock,
  ExternalLink,
  Link2,
  Loader2,
  MapPin,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";

import { formatDateBR, todayIsoDate } from "../lib/formatters";
import {
  JOB_STATUS_META,
  JOB_STATUS_ORDER,
  type JobApplication,
  type JobFunnelSummary,
  type JobStatus,
} from "../types/jobs";

interface JobsViewProps {
  jobs: JobApplication[];
  summary: JobFunnelSummary;
  loading: boolean;
  activeStatus: JobStatus | null;
  onStatusFilterChange: (status: JobStatus | null) => void;
  onOpenNewJob: () => void;
  onEditJob: (job: JobApplication) => void;
  onQuickStatusChange: (job: JobApplication, status: JobStatus) => Promise<void>;
  onImportFromUrl: (url: string) => Promise<void>;
}

export function JobsView({
  jobs,
  summary,
  loading,
  activeStatus,
  onStatusFilterChange,
  onOpenNewJob,
  onEditJob,
  onQuickStatusChange,
  onImportFromUrl,
}: JobsViewProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [importUrl, setImportUrl] = useState("");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const today = todayIsoDate();

  async function handleImportSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = importUrl.trim();
    if (!trimmed) {
      return;
    }
    setImporting(true);
    setImportError(null);
    try {
      await onImportFromUrl(trimmed);
      setImportUrl("");
    } catch (err) {
      setImportError(
        err instanceof Error
          ? err.message
          : "Não foi possível importar a vaga. Verifique o link ou cadastre manualmente.",
      );
    } finally {
      setImporting(false);
    }
  }

  const filteredJobs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) {
      return jobs;
    }
    return jobs.filter(
      (job) =>
        job.company.toLowerCase().includes(q) ||
        job.role_title.toLowerCase().includes(q) ||
        (job.location ?? "").toLowerCase().includes(q) ||
        (job.notes ?? "").toLowerCase().includes(q),
    );
  }, [jobs, searchTerm]);

  async function handleStageSelect(job: JobApplication, nextStatus: JobStatus) {
    if (job.status === nextStatus) {
      return;
    }
    setUpdatingId(job.id);
    try {
      await onQuickStatusChange(job, nextStatus);
    } finally {
      setUpdatingId(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Quick URL Import Bar */}
      <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <form
          onSubmit={handleImportSubmit}
          className="flex flex-col gap-2.5 sm:flex-row sm:items-center"
        >
          <label className="relative flex-1">
            <span className="sr-only">Link da vaga para importar</span>
            <Link2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="url"
              name="job_import_url"
              autoComplete="off"
              spellCheck={false}
              value={importUrl}
              onChange={(e) => {
                setImportUrl(e.target.value);
                if (importError) {
                  setImportError(null);
                }
              }}
              placeholder="Cole o link da vaga (Gupy, Greenhouse, Lever, site da empresa…)…"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 py-2.5 pr-3 pl-10 text-xs text-slate-100 placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
            />
          </label>
          <button
            type="submit"
            disabled={importing || !importUrl.trim()}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400 disabled:opacity-50"
          >
            {importing ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Importando…
              </>
            ) : (
              "Importar como Salva"
            )}
          </button>
        </form>
        {importError && (
          <p
            role="alert"
            className="mt-2.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            {importError}
          </p>
        )}
      </section>

      {/* Funnel summary cards */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <p className="text-xs font-medium text-slate-400">Total no radar</p>
          <p className="mt-1 text-2xl font-bold text-slate-50">{summary.total}</p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {summary.saved} salvas · {summary.applied} aplicadas
          </p>
        </div>

        <div className="rounded-2xl border border-amber-500/20 bg-amber-500/5 p-4">
          <p className="text-xs font-medium text-amber-300">Em entrevista</p>
          <p className="mt-1 text-2xl font-bold text-amber-200">
            {summary.interviewing}
          </p>
          <p className="mt-0.5 text-[11px] text-amber-300/70">
            Processos ativos
          </p>
        </div>

        <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-4">
          <p className="text-xs font-medium text-emerald-300">Propostas</p>
          <p className="mt-1 text-2xl font-bold text-emerald-200">
            {summary.offer}
          </p>
          <p className="mt-0.5 text-[11px] text-emerald-300/70">
            Ofertas recebidas
          </p>
        </div>

        <div className="rounded-2xl border border-sky-500/20 bg-sky-500/5 p-4">
          <p className="text-xs font-medium text-sky-300">Follow-ups (7d)</p>
          <p className="mt-1 text-2xl font-bold text-sky-200">
            {summary.upcoming_followups}
          </p>
          <p className="mt-0.5 text-[11px] text-sky-300/70">
            Próximos passos
          </p>
        </div>
      </section>

      {/* Filters & Search */}
      <section className="flex flex-col gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStatusFilterChange(null)}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
              activeStatus === null
                ? "bg-slate-100 text-slate-950"
                : "border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
            }`}
          >
            Todas ({summary.total})
          </button>
          {JOB_STATUS_ORDER.map((status) => {
            const meta = JOB_STATUS_META[status];
            const count = summary[status];
            const selected = activeStatus === status;
            return (
              <button
                key={status}
                type="button"
                onClick={() =>
                  onStatusFilterChange(selected ? null : status)
                }
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  selected
                    ? "border border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                    : "border border-slate-800 bg-slate-950 text-slate-400 hover:text-slate-200"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                {meta.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar empresa, cargo..."
            className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pr-3 pl-9 text-xs text-slate-100 outline-none placeholder:text-slate-500 focus:border-emerald-500"
          />
        </div>
      </section>

      {/* Job cards list */}
      {loading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {[0, 1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-2xl border border-slate-800 bg-slate-900/60"
            />
          ))}
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-slate-800 bg-slate-900/40 px-6 py-12 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-800/80 text-slate-400">
            <Briefcase className="h-6 w-6" />
          </div>
          <h3 className="mt-4 text-sm font-semibold text-slate-200">
            {jobs.length === 0
              ? "Nenhuma vaga cadastrada ainda"
              : "Nenhuma vaga corresponde ao filtro"}
          </h3>
          <p className="mt-1 max-w-sm text-xs text-slate-400">
            Centralize suas candidaturas, acompanhe etapas de entrevista e
            datas de follow-up em um só lugar.
          </p>
          <button
            type="button"
            onClick={onOpenNewJob}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
          >
            <Plus className="h-4 w-4" />
            Adicionar primeira vaga
          </button>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {filteredJobs.map((job) => {
            const meta = JOB_STATUS_META[job.status];
            const isFollowupOverdue =
              job.next_step_on !== null &&
              job.next_step_on <= today &&
              !["rejected", "withdrawn"].includes(job.status);

            return (
              <article
                key={job.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/70 p-4 transition hover:border-slate-700"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="min-w-0 text-left"
                    >
                      <h3 className="truncate text-sm font-bold text-slate-100 hover:text-emerald-300">
                        {job.role_title}
                      </h3>
                      <p className="truncate text-xs font-medium text-slate-400">
                        {job.company}
                      </p>
                    </button>

                    <span
                      className={`shrink-0 rounded-lg border px-2 py-0.5 text-[11px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                    {job.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3 w-3 text-slate-500" />
                        {job.location}
                      </span>
                    )}
                    {job.salary_range && (
                      <span className="inline-flex items-center gap-1 text-emerald-300/90">
                        <Sparkles className="h-3 w-3" />
                        {job.salary_range}
                      </span>
                    )}
                    {job.applied_on && (
                      <span>Aplicada em {formatDateBR(job.applied_on)}</span>
                    )}
                  </div>

                  {job.next_step_on && (
                    <div
                      className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                        isFollowupOverdue
                          ? "border border-amber-500/40 bg-amber-500/15 text-amber-200"
                          : "border border-slate-800 bg-slate-950 text-slate-300"
                      }`}
                    >
                      <CalendarClock className="h-3.5 w-3.5" />
                      Próximo passo: {formatDateBR(job.next_step_on)}
                    </div>
                  )}

                  {job.notes && (
                    <p className="line-clamp-2 text-xs text-slate-400">
                      {job.notes}
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-slate-800/80 pt-3">
                  <select
                    aria-label={`Alterar etapa de ${job.role_title}`}
                    value={job.status}
                    disabled={updatingId === job.id}
                    onChange={(e) =>
                      void handleStageSelect(job, e.target.value as JobStatus)
                    }
                    className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-200 outline-none focus:border-emerald-500 disabled:opacity-50"
                  >
                    {JOB_STATUS_ORDER.map((stage) => (
                      <option key={stage} value={stage}>
                        Mover: {JOB_STATUS_META[stage].label}
                      </option>
                    ))}
                  </select>

                  <div className="flex items-center gap-2">
                    {job.url && (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-slate-100"
                      >
                        Abrir
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="rounded-lg border border-slate-800 bg-slate-950 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-700 hover:text-slate-100"
                    >
                      Editar
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
