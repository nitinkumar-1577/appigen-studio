ALTER TABLE public.projects
ADD COLUMN IF NOT EXISTS project_memory jsonb
NOT NULL DEFAULT '{}'::jsonb;
