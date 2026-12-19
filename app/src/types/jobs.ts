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
    badgeClass: "border-[#273830] bg-[#18221E] text-[#A4BDB2]",
    dotClass: "bg-slate-400",
  },
  applied: {
    label: "Aplicada",
    badgeClass: "border-[#2A423E] bg-[#162624] text-[#9AC2BC]",
    dotClass: "bg-sky-400",
  },
  interviewing: {
    label: "Entrevistando",
    badgeClass: "border-[#4A3E28] bg-[#241F16] text-[#DBC191]",
    dotClass: "bg-amber-400",
  },
  offer: {
    label: "Proposta",
    badgeClass: "border-[#254A39] bg-[#152A21] text-[#9CD3B3]",
    dotClass: "bg-emerald-400",
  },
  rejected: {
    label: "Recusada",
    badgeClass: "border-[#4A2B29] bg-[#241716] text-[#E09B95]",
    dotClass: "bg-rose-400",
  },
  withdrawn: {
    label: "Desisti",
    badgeClass: "border-slate-800 bg-slate-900 text-slate-500",
    dotClass: "bg-slate-600",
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
