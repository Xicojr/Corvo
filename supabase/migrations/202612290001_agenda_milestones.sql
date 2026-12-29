-- PR #42: Agenda Key Dates (Milestones) & Preparation Plans
-- Adds agenda_milestones table and links tasks/agenda_events via milestone_id + recurrence_until.

CREATE TABLE IF NOT EXISTS public.agenda_milestones (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    title text NOT NULL CHECK (length(trim(title)) > 0),
    target_date date NOT NULL,
    kind text NOT NULL DEFAULT 'project' CHECK (kind IN ('training', 'study', 'project')),
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'archived')),
    pinned_on_today boolean NOT NULL DEFAULT true,
    notes text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_agenda_milestones_status_target
    ON public.agenda_milestones (status, target_date);

DROP TRIGGER IF EXISTS trg_agenda_milestones_updated_at ON public.agenda_milestones;
CREATE TRIGGER trg_agenda_milestones_updated_at
    BEFORE UPDATE ON public.agenda_milestones
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.tasks
    ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES public.agenda_milestones(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS recurrence_until date;

ALTER TABLE public.agenda_events
    ADD COLUMN IF NOT EXISTS milestone_id uuid REFERENCES public.agenda_milestones(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS recurrence_until date;

CREATE INDEX IF NOT EXISTS idx_tasks_milestone_id
    ON public.tasks (milestone_id)
    WHERE milestone_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_agenda_events_milestone_id
    ON public.agenda_events (milestone_id)
    WHERE milestone_id IS NOT NULL;

ALTER TABLE public.agenda_milestones ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.agenda_milestones FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.agenda_milestones FROM authenticated;
    END IF;
END
$$;
