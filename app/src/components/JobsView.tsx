import { useMemo, useState, type FormEvent } from "react";
import {
  Briefcase,
  CornerDownLeft,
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
    <div className="space-y-7">
      {/* 1. Integrated Page Header + Single-Rail URL Importer (Replaces Corner FAB) */}
      <header className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-[-0.025em] text-slate-50">
              Carreira & Vagas
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              Funil de candidaturas, importação automática por URL e controle de
              follow-ups
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenNewJob}
            className="bg-pine-500 hover:bg-pine-400 inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#F4F8F6] transition-colors"
          >
            <Plus className="h-4 w-4" />
            Nova vaga manual
          </button>
        </div>

        <form onSubmit={handleImportSubmit} className="space-y-2">
          <div className="focus-within:border-sage-400/65 flex flex-col gap-2 rounded-xl border border-[#23322B] bg-[#0D1411] p-1.5 transition-colors sm:flex-row sm:items-center">
            <label className="relative flex flex-1 items-center gap-2.5 pl-2.5">
              <span className="sr-only">Link da vaga para importar</span>
              <Link2 className="text-sage-300 h-4 w-4 shrink-0" />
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
                placeholder="Cole o link da vaga (Gupy, Greenhouse, Lever, site da empresa…) para extrair os dados…"
                className="w-full bg-transparent py-1.5 text-xs text-slate-100 placeholder:text-[#637A70] focus:outline-none sm:text-sm"
              />
            </label>
            <button
              type="submit"
              disabled={importing || !importUrl.trim()}
              className="bg-pine-500 hover:bg-pine-400 inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold text-[#F4F8F6] transition-colors disabled:opacity-40"
            >
              {importing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Importando…
                </>
              ) : (
                <>
                  <span>Importar link</span>
                  <CornerDownLeft className="hidden h-3 w-3 opacity-80 sm:inline" />
                </>
              )}
            </button>
          </div>

          {importError && (
            <p
              role="alert"
              className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200"
            >
              {importError}
            </p>
          )}
        </form>
      </header>

      {/* 2. Interactive Editorial Funnel Strip */}
      <section
        aria-label="Resumo do funil"
        className="grid grid-cols-2 divide-y divide-[#212E28] border-y border-[#212E28] sm:grid-cols-4 sm:divide-x sm:divide-y-0"
      >
        <button
          type="button"
          onClick={() => onStatusFilterChange(null)}
          className="group py-4 pr-4 text-left transition-colors hover:bg-[#17221D]/60"
        >
          <p className="text-xs font-medium text-slate-400 group-hover:text-slate-200">
            No radar
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-slate-50 tabular-nums sm:text-2xl">
            {summary.total}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">
            {summary.saved} salvas · {summary.applied} aplicadas
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onStatusFilterChange(
              activeStatus === "interviewing" ? null : "interviewing",
            )
          }
          className="group py-4 text-left transition-colors hover:bg-[#17221D]/60 sm:px-5"
        >
          <p className="text-xs font-medium text-slate-400 group-hover:text-slate-200">
            Em entrevista
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-amber-300 tabular-nums sm:text-2xl">
            {summary.interviewing}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Processos ativos</p>
        </button>

        <button
          type="button"
          onClick={() =>
            onStatusFilterChange(activeStatus === "offer" ? null : "offer")
          }
          className="group py-4 pr-4 text-left transition-colors hover:bg-[#17221D]/60 sm:px-5"
        >
          <p className="text-xs font-medium text-slate-400 group-hover:text-slate-200">
            Propostas
          </p>
          <p className="mt-1 font-mono text-xl font-semibold text-emerald-400 tabular-nums sm:text-2xl">
            {summary.offer}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Ofertas recebidas</p>
        </button>

        <div className="py-4 sm:pl-5">
          <p className="text-xs font-medium text-slate-400">Follow-ups (7d)</p>
          <p className="text-sage-300 mt-1 font-mono text-xl font-semibold tabular-nums sm:text-2xl">
            {summary.upcoming_followups}
          </p>
          <p className="mt-0.5 text-[11px] text-slate-500">Próximos passos</p>
        </div>
      </section>

      {/* 3. Filter & Search Toolbar */}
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

        <label className="relative w-full sm:w-64">
          <span className="sr-only">Buscar empresa ou cargo</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar empresa, cargo…"
            className="focus:border-sage-400 w-full rounded-lg border border-[#24332C] bg-[#0D1411] py-1.5 pr-3 pl-8.5 text-xs text-slate-100 placeholder:text-[#647A70] focus:outline-none"
          />
        </label>
      </section>

      {/* 4. Tactile Hairline Rows */}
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
          <h2 className="mt-3 text-sm font-semibold text-slate-200">
            {jobs.length === 0
              ? "Nenhuma vaga acompanhada ainda"
              : "Nenhuma vaga corresponde ao filtro"}
          </h2>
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
                className="-mx-2 flex flex-col gap-2.5 rounded-lg px-2 py-3.5 transition-colors hover:bg-[#17221D] sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <button
                      type="button"
                      onClick={() => onEditJob(job)}
                      className="hover:text-sage-200 truncate text-left text-sm font-semibold text-slate-100 transition-colors"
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
                    className="focus:border-sage-400 rounded-md border border-[#24332C] bg-[#0D1411] px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none disabled:opacity-50"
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
