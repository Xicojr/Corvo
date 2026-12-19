import { useMemo, useState, type FormEvent } from "react";
import {
  Briefcase,
  ExternalLink,
  Link2,
  Loader2,
  Plus,
  Search,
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
      {/* 1. Open URL Import Bar (no outer card box) */}
      <section aria-label="Importar vaga pelo link" className="space-y-2">
        <form
          onSubmit={handleImportSubmit}
          className="flex flex-col gap-2 sm:flex-row sm:items-center"
        >
          <label className="relative flex-1">
            <span className="sr-only">Link da vaga para importar</span>
            <Link2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-500" />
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
              className="focus:border-sage-400 w-full rounded-lg border border-[#24332C] bg-[#0E1412] py-2 pr-3 pl-10 text-xs text-slate-100 placeholder:text-[#647A70] focus:outline-none sm:text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={importing || !importUrl.trim()}
            className="bg-pine-500 hover:bg-pine-400 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-[#F4F8F6] transition-colors disabled:opacity-45"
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
            className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
          >
            {importError}
          </p>
        )}
      </section>

      {/* 2. Flat Editorial Funnel Ledger Strip (replaces 4 glowing boxes) */}
      <section
        aria-label="Resumo do funil"
        className="grid grid-cols-2 divide-y divide-[#212E28] border-y border-[#212E28] sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <div className="py-3 pr-4">
          <p className="text-xs text-slate-400">No radar</p>
          <p className="mt-0.5 font-mono text-lg font-semibold text-slate-50 tabular-nums">
            {summary.total}
          </p>
          <p className="text-[11px] text-slate-500">
            {summary.saved} salvas · {summary.applied} aplicadas
          </p>
        </div>

        <div className="py-3 sm:px-4">
          <p className="text-xs text-slate-400">Em entrevista</p>
          <p className="mt-0.5 font-mono text-lg font-semibold text-amber-300 tabular-nums">
            {summary.interviewing}
          </p>
          <p className="text-[11px] text-slate-500">Processos ativos</p>
        </div>

        <div className="py-3 pr-4 sm:px-4">
          <p className="text-xs text-slate-400">Propostas</p>
          <p className="mt-0.5 font-mono text-lg font-semibold text-emerald-400 tabular-nums">
            {summary.offer}
          </p>
          <p className="text-[11px] text-slate-500">Ofertas recebidas</p>
        </div>

        <div className="py-3 sm:pl-4">
          <p className="text-xs text-slate-400">Follow-ups (7d)</p>
          <p className="text-sage-300 mt-0.5 font-mono text-lg font-semibold tabular-nums">
            {summary.upcoming_followups}
          </p>
          <p className="text-[11px] text-slate-500">Próximos passos</p>
        </div>
      </section>

      {/* 3. Open Filter & Search Toolbar */}
      <section className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onStatusFilterChange(null)}
            className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
              activeStatus === null
                ? "bg-pine-600 text-[#F2F7F4]"
                : "text-slate-400 hover:bg-[#18221E] hover:text-slate-200"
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
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                  selected
                    ? "bg-pine-600 text-[#F2F7F4]"
                    : "text-slate-400 hover:bg-[#18221E] hover:text-slate-200"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                {meta.label} ({count})
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-60">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar empresa, cargo…"
            className="focus:border-sage-400 w-full rounded-lg border border-[#24332C] bg-[#0E1412] py-1.5 pr-3 pl-8.5 text-xs text-slate-100 placeholder:text-[#647A70] focus:outline-none"
          />
        </div>
      </section>

      {/* 4. Flat Editorial Hairline Rows (replaces card grid) */}
      {loading ? (
        <div className="space-y-2">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="h-14 animate-pulse rounded-lg bg-slate-900/60"
            />
          ))}
        </div>
      ) : filteredJobs.length === 0 ? (
        <div className="border-t border-[#212E28] py-12 text-center">
          <Briefcase className="mx-auto h-6 w-6 text-slate-500" />
          <h3 className="mt-3 text-sm font-semibold text-slate-200">
            {jobs.length === 0
              ? "Nenhuma vaga acompanhada ainda"
              : "Nenhuma vaga corresponde ao filtro"}
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-xs text-slate-400">
            Cole o link de uma vaga acima para importar automaticamente ou
            cadastre manualmente.
          </p>
          <button
            type="button"
            onClick={onOpenNewJob}
            className="bg-pine-500 hover:bg-pine-400 mt-4 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#F4F8F6] transition-colors"
          >
            <Plus className="h-3.5 w-3.5" />
            Adicionar vaga
          </button>
        </div>
      ) : (
        <div className="divide-y divide-[#1D2823] border-t border-[#212E28]">
          {filteredJobs.map((job) => {
            const meta = JOB_STATUS_META[job.status];
            const isFollowupDue =
              job.next_step_on !== null &&
              job.next_step_on <= today &&
              !["rejected", "withdrawn"].includes(job.status);

            return (
              <article
                key={job.id}
                className="flex flex-col gap-2.5 py-3.5 transition-colors hover:bg-[#18221E]/60 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="hover:text-sage-200 truncate text-left text-sm font-semibold text-slate-100"
                    >
                      {job.role_title}
                    </button>
                    <span className="text-xs font-medium text-slate-400">
                      {job.company}
                    </span>
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10px] font-medium ${meta.badgeClass}`}
                    >
                      {meta.label}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                    {job.location && <span>{job.location}</span>}
                    {job.salary_range && (
                      <span className="text-sage-300 font-mono tabular-nums">
                        {job.salary_range}
                      </span>
                    )}
                    {job.applied_on && (
                      <span className="font-mono tabular-nums">
                        Aplicada {formatDateBR(job.applied_on).slice(0, 5)}
                      </span>
                    )}
                    {job.next_step_on && (
                      <span
                        className={`font-mono tabular-nums ${
                          isFollowupDue
                            ? "font-semibold text-amber-300"
                            : "text-slate-400"
                        }`}
                      >
                        Próx. passo {formatDateBR(job.next_step_on)}
                      </span>
                    )}
                  </div>

                  {job.notes && (
                    <p className="line-clamp-1 text-xs text-slate-500">
                      {job.notes}
                    </p>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <select
                    aria-label={`Alterar etapa de ${job.role_title}`}
                    value={job.status}
                    disabled={updatingId === job.id}
                    onChange={(e) =>
                      void handleStageSelect(job, e.target.value as JobStatus)
                    }
                    className="focus:border-sage-400 rounded-md border border-[#24332C] bg-[#0E1412] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none disabled:opacity-50"
                  >
                    {JOB_STATUS_ORDER.map((stage) => (
                      <option key={stage} value={stage}>
                        {JOB_STATUS_META[stage].label}
                      </option>
                    ))}
                  </select>

                  {job.url && (
                    <a
                      href={job.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Abrir vaga ${job.role_title}`}
                      className="inline-flex items-center gap-1 rounded-md border border-[#273830] bg-[#18221E] px-2.5 py-1.5 text-xs text-[#A4BDB2] transition-colors hover:text-slate-100"
                    >
                      Link
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onEditJob(job)}
                    className="rounded-md border border-[#273830] bg-[#18221E] px-2.5 py-1.5 text-xs text-[#A4BDB2] transition-colors hover:text-slate-100"
                  >
                    Editar
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
