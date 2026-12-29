-- PR #45: Personal Context Vault (.md documents) for the Corvo AI Strategist
-- Stores private Markdown context files (identity, rhythm, what works/traps, career/finance, goals, physical/emotional check-in).

CREATE TABLE IF NOT EXISTS public.assistant_context_docs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
    title text NOT NULL CHECK (length(trim(title)) > 0),
    content text NOT NULL DEFAULT '',
    is_active boolean NOT NULL DEFAULT true,
    sort_order smallint NOT NULL DEFAULT 10,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assistant_context_docs_active_order
    ON public.assistant_context_docs (is_active, sort_order, slug);

DROP TRIGGER IF EXISTS trg_assistant_context_docs_updated_at ON public.assistant_context_docs;
CREATE TRIGGER trg_assistant_context_docs_updated_at
    BEFORE UPDATE ON public.assistant_context_docs
    FOR EACH ROW
    EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.assistant_context_docs ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.assistant_context_docs FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.assistant_context_docs FROM authenticated;
    END IF;
END
$$;
