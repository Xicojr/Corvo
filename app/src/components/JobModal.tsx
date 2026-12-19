import { useEffect, useState, type FormEvent } from "react";
import { Trash2, X } from "lucide-react";

import {
  JOB_STATUS_META,
  JOB_STATUS_ORDER,
  type JobApplication,
  type JobApplicationCreate,
  type JobApplicationUpdate,
  type JobStatus,
} from "../types/jobs";

interface JobModalProps {
  open: boolean;
  job: JobApplication | null;
  onClose: () => void;
  onCreate: (payload: JobApplicationCreate) => Promise<void>;
  onUpdate: (id: string, payload: JobApplicationUpdate) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export function JobModal({
  open,
  job,
  onClose,
  onCreate,
  onUpdate,
  onDelete,
}: JobModalProps) {
  const [company, setCompany] = useState("");
  const [roleTitle, setRoleTitle] = useState("");
  const [url, setUrl] = useState("");
  const [location, setLocation] = useState("");
  const [salaryRange, setSalaryRange] = useState("");
  const [status, setStatus] = useState<JobStatus>("saved");
  const [appliedOn, setAppliedOn] = useState("");
  const [nextStepOn, setNextStepOn] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setError(null);
    if (job) {
      setCompany(job.company);
      setRoleTitle(job.role_title);
      setUrl(job.url ?? "");
      setLocation(job.location ?? "");
      setSalaryRange(job.salary_range ?? "");
      setStatus(job.status);
      setAppliedOn(job.applied_on ?? "");
      setNextStepOn(job.next_step_on ?? "");
      setNotes(job.notes ?? "");
    } else {
      setCompany("");
      setRoleTitle("");
      setUrl("");
      setLocation("");
      setSalaryRange("");
      setStatus("saved");
      setAppliedOn("");
      setNextStepOn("");
      setNotes("");
    }
  }, [open, job]);

  if (!open) {
    return null;
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!company.trim() || !roleTitle.trim()) {
      setError("Informe a empresa e o cargo da vaga.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const payload: JobApplicationCreate = {
        company: company.trim(),
        role_title: roleTitle.trim(),
        url: url.trim() || null,
        location: location.trim() || null,
        salary_range: salaryRange.trim() || null,
        status,
        applied_on: appliedOn || null,
        next_step_on: nextStepOn || null,
        notes: notes.trim() || null,
      };
      if (job) {
        await onUpdate(job.id, payload);
      } else {
        await onCreate(payload);
      }
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao salvar a vaga.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete() {
    if (!job) {
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await onDelete(job.id);
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Erro ao remover a vaga.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/80 p-0 backdrop-blur-sm sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-modal-title"
    >
      <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto overscroll-contain rounded-t-3xl border border-slate-800 bg-slate-900 p-5 shadow-2xl sm:rounded-3xl sm:p-6">
        <div className="mb-4 flex items-center justify-between">
          <h2
            id="job-modal-title"
            className="text-base font-bold text-slate-50"
          >
            {job ? "Editar vaga" : "Nova vaga"}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar"
            className="rounded-xl p-2 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Empresa *
              </span>
              <input
                type="text"
                required
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                placeholder="Ex.: Nubank, Vercel..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Cargo / Vaga *
              </span>
              <input
                type="text"
                required
                value={roleTitle}
                onChange={(e) => setRoleTitle(e.target.value)}
                placeholder="Ex.: Engenheiro Full Stack"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Etapa do funil
              </span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as JobStatus)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              >
                {JOB_STATUS_ORDER.map((item) => (
                  <option key={item} value={item}>
                    {JOB_STATUS_META[item].label}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Faixa salarial
              </span>
              <input
                type="text"
                value={salaryRange}
                onChange={(e) => setSalaryRange(e.target.value)}
                placeholder="Ex.: R$ 12k - 15k / US$ 4k"
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Local / Modelo
              </span>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Ex.: Remoto, Híbrido SP..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Link da vaga
              </span>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Data da candidatura
              </span>
              <input
                type="date"
                value={appliedOn}
                onChange={(e) => setAppliedOn(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>

            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-300">
                Próximo passo / Follow-up
              </span>
              <input
                type="date"
                value={nextStepOn}
                onChange={(e) => setNextStepOn(e.target.value)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-300">
              Observações, contatos e feedbacks
            </span>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Recrutador, stack cobrada, etapa técnica, pontos para revisar..."
              className="w-full resize-none rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm text-slate-100 outline-none focus:border-amber-500"
            />
          </label>

          {error && (
            <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {error}
            </p>
          )}

          <div className="flex items-center justify-between gap-2 pt-2">
            {job ? (
              <button
                type="button"
                onClick={handleDelete}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Excluir
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="bg-pine-500 hover:bg-pine-400 rounded-lg px-4 py-2.5 text-xs font-semibold text-[#F4F8F6] transition-colors disabled:opacity-50"
              >
                {submitting
                  ? "Salvando..."
                  : job
                    ? "Salvar alterações"
                    : "Cadastrar vaga"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
