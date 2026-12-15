-- Fatia 7: Tracker pessoal de candidaturas e vagas de trabalho.

create table if not exists public.job_applications (
    id uuid primary key default gen_random_uuid(),
    company text not null check (char_length(trim(company)) > 0),
    role_title text not null check (char_length(trim(role_title)) > 0),
    url text,
    location text,
    salary_range text,
    status text not null default 'saved'
        check (status in ('saved', 'applied', 'interviewing', 'offer', 'rejected', 'withdrawn')),
    applied_on date,
    next_step_on date,
    notes text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists idx_job_applications_status_next_step
    on public.job_applications (status, next_step_on);
