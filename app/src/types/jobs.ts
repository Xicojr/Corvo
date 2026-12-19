export type JobStatus =
  | "saved"
  | "applied"
  | "interviewing"
  | "offer"
  | "rejected"
  | "withdrawn";

export interface JobApplication {
  id: string;
  company: string;
  role_title: string;
  url: string | null;
  location: string | null;
  salary_range: string | null;
  status: JobStatus;
  applied_on: string | null;
  next_step_on: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobApplicationCreate {
  company: string;
  role_title: string;
  url?: string | null;
  location?: string | null;
  salary_range?: string | null;
  status?: JobStatus;
  applied_on?: string | null;
  next_step_on?: string | null;
  notes?: string | null;
}

export interface JobApplicationUpdate {
  company?: string;
  role_title?: string;
  url?: string | null;
  location?: string | null;
  salary_range?: string | null;
  status?: JobStatus;
  applied_on?: string | null;
  next_step_on?: string | null;
  notes?: string | null;
}

export interface JobFunnelSummary {
  total: number;
  saved: number;
  applied: number;
  interviewing: number;
  offer: number;
  rejected: number;
  withdrawn: number;
  upcoming_followups: number;
}

export const JOB_STATUS_META: Record<
  JobStatus,
  { label: string; badgeClass: string; dotClass: string }
> = {
  saved: {
    label: "Salva",
    badgeClass: "border-tag-edge bg-tag text-tag-fg",
    dotClass: "bg-slate-400",
  },
  applied: {
    label: "Aplicada",
    badgeClass: "border-sky-500/35 bg-sky-500/12 text-sky-300",
    dotClass: "bg-sky-400",
  },
  interviewing: {
    label: "Entrevistando",
    badgeClass: "border-amber-500/40 bg-amber-500/14 text-amber-300",
    dotClass: "bg-amber-400",
  },
  offer: {
    label: "Proposta",
    badgeClass: "border-emerald-500/40 bg-emerald-500/14 text-emerald-300",
    dotClass: "bg-emerald-400",
  },
  rejected: {
    label: "Recusada",
    badgeClass: "border-rose-500/35 bg-rose-500/12 text-rose-300",
    dotClass: "bg-rose-400",
  },
  withdrawn: {
    label: "Desisti",
    badgeClass: "border-hairline bg-well text-slate-500",
    dotClass: "bg-slate-500",
  },
};

export const JOB_STATUS_ORDER: JobStatus[] = [
  "saved",
  "applied",
  "interviewing",
  "offer",
  "rejected",
  "withdrawn",
];
