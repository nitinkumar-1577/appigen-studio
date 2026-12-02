-- Additive, ownership-scoped memory tables. Existing conversations remain in
-- projects/studio_sessions; these tables are searchable indexes and summaries.
CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.appigen_memory_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_key text NOT NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  source_table text NOT NULL CHECK (source_table IN ('projects', 'studio_sessions')),
  source_record_id text NOT NULL,
  source_message_id text NOT NULL,
  message_ordinal integer NOT NULL CHECK (message_ordinal > 0),
  role text NOT NULL CHECK (role IN ('user', 'assistant', 'system', 'tool')),
  content text NOT NULL,
  message_timestamp timestamptz,
  source_hash text NOT NULL,
  source_metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  search_document tsvector GENERATED ALWAYS AS (to_tsvector('simple', coalesce(content, ''))) STORED,
  indexed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, source_table, source_record_id, message_ordinal)
);

CREATE TABLE IF NOT EXISTS public.appigen_conversation_summaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_key text NOT NULL,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  summary text NOT NULL DEFAULT '',
  key_decisions jsonb NOT NULL DEFAULT '[]'::jsonb,
  unresolved_items jsonb NOT NULL DEFAULT '[]'::jsonb,
  referenced_entities jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_message_count integer NOT NULL DEFAULT 0 CHECK (source_message_count >= 0),
  source_watermark timestamptz,
  summary_version integer NOT NULL DEFAULT 1 CHECK (summary_version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, conversation_key)
);

CREATE TABLE IF NOT EXISTS public.appigen_user_memories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL,
  memory_key text NOT NULL,
  memory_value text NOT NULL,
  confidence numeric NOT NULL DEFAULT 0.7 CHECK (confidence >= 0 AND confidence <= 1),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'superseded')),
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  last_confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, category, memory_key)
);

CREATE TABLE IF NOT EXISTS public.appigen_project_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  project_updated_at timestamptz,
  indexed_project_updated_at timestamptz,
  indexed_code_hash text,
  summary text NOT NULL DEFAULT '',
  inventory jsonb NOT NULL DEFAULT '{}'::jsonb,
  source_refs jsonb NOT NULL DEFAULT '[]'::jsonb,
  index_status text NOT NULL DEFAULT 'pending' CHECK (index_status IN ('pending', 'processing', 'ready', 'stale', 'failed')),
  last_error text,
  indexed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, project_id)
);

CREATE TABLE IF NOT EXISTS public.appigen_product_knowledge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  product_key text NOT NULL,
  version text NOT NULL,
  content text NOT NULL,
  source_paths jsonb NOT NULL DEFAULT '[]'::jsonb,
  source_hash text NOT NULL,
  verified_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.appigen_memory_jobs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  job_type text NOT NULL CHECK (job_type IN ('index_conversation', 'index_project', 'summarize_conversation', 'extract_user_memories', 'refresh_product_knowledge')),
  conversation_key text,
  project_id uuid REFERENCES public.projects(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'retrying', 'completed', 'failed', 'cancelled')),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  next_run_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  lease_token uuid,
  lease_until timestamptz,
  heartbeat_at timestamptz,
  UNIQUE (user_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS appigen_memory_messages_search_idx ON public.appigen_memory_messages USING gin (search_document);
CREATE INDEX IF NOT EXISTS appigen_memory_messages_user_time_idx ON public.appigen_memory_messages (user_id, message_timestamp DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS appigen_memory_messages_project_time_idx ON public.appigen_memory_messages (user_id, project_id, message_timestamp DESC NULLS LAST);
CREATE INDEX IF NOT EXISTS appigen_memory_messages_user_conversation_idx ON public.appigen_memory_messages (user_id, conversation_key, message_timestamp);
CREATE INDEX IF NOT EXISTS appigen_conversation_summaries_user_updated_idx ON public.appigen_conversation_summaries (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS appigen_user_memories_active_idx ON public.appigen_user_memories (user_id, status, category);
CREATE INDEX IF NOT EXISTS appigen_project_knowledge_user_updated_idx ON public.appigen_project_knowledge (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS appigen_memory_jobs_queue_idx ON public.appigen_memory_jobs (status, next_run_at, created_at) WHERE status IN ('queued', 'retrying');
CREATE INDEX IF NOT EXISTS appigen_memory_jobs_lease_idx ON public.appigen_memory_jobs (lease_until) WHERE status = 'running';

ALTER TABLE public.appigen_memory_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appigen_conversation_summaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appigen_user_memories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appigen_project_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appigen_product_knowledge ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.appigen_memory_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can read their indexed AppiGen messages" ON public.appigen_memory_messages;
CREATE POLICY "Users can read their indexed AppiGen messages" ON public.appigen_memory_messages FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Users can read their AppiGen conversation summaries" ON public.appigen_conversation_summaries;
CREATE POLICY "Users can read their AppiGen conversation summaries" ON public.appigen_conversation_summaries FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Users can read their AppiGen memories" ON public.appigen_user_memories;
CREATE POLICY "Users can read their AppiGen memories" ON public.appigen_user_memories FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Users can create their AppiGen memories" ON public.appigen_user_memories;
CREATE POLICY "Users can create their AppiGen memories" ON public.appigen_user_memories FOR INSERT TO authenticated WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Users can update their AppiGen memories" ON public.appigen_user_memories;
CREATE POLICY "Users can update their AppiGen memories" ON public.appigen_user_memories FOR UPDATE TO authenticated USING ((SELECT auth.uid()) = user_id) WITH CHECK ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Users can delete their AppiGen memories" ON public.appigen_user_memories;
CREATE POLICY "Users can delete their AppiGen memories" ON public.appigen_user_memories FOR DELETE TO authenticated USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Users can read their AppiGen project knowledge" ON public.appigen_project_knowledge;
CREATE POLICY "Users can read their AppiGen project knowledge" ON public.appigen_project_knowledge FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);
DROP POLICY IF EXISTS "Authenticated users can read active AppiGen product knowledge" ON public.appigen_product_knowledge;
CREATE POLICY "Authenticated users can read active AppiGen product knowledge" ON public.appigen_product_knowledge FOR SELECT TO authenticated USING (is_active = true);
DROP POLICY IF EXISTS "Users can read their AppiGen memory jobs" ON public.appigen_memory_jobs;
CREATE POLICY "Users can read their AppiGen memory jobs" ON public.appigen_memory_jobs FOR SELECT TO authenticated USING ((SELECT auth.uid()) = user_id);

GRANT SELECT ON public.appigen_memory_messages, public.appigen_conversation_summaries, public.appigen_project_knowledge, public.appigen_product_knowledge, public.appigen_memory_jobs TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.appigen_user_memories TO authenticated;
REVOKE ALL ON public.appigen_memory_messages, public.appigen_conversation_summaries, public.appigen_user_memories, public.appigen_project_knowledge, public.appigen_product_knowledge, public.appigen_memory_jobs FROM anon;

CREATE OR REPLACE FUNCTION public.search_appigen_memory_messages(p_query text, p_project_id uuid DEFAULT NULL, p_limit integer DEFAULT 12)
RETURNS TABLE(id uuid, project_id uuid, conversation_key text, role text, content text, message_timestamp timestamptz, source_table text, source_message_id text, relevance real)
LANGUAGE sql STABLE SET search_path = public, pg_catalog AS $$
  WITH query_input AS (SELECT nullif(btrim(coalesce(p_query, '')), '') AS q)
  SELECT m.id, m.project_id, m.conversation_key, m.role, m.content, m.message_timestamp, m.source_table, m.source_message_id,
    CASE WHEN m.search_document @@ websearch_to_tsquery('simple', query_input.q)
      THEN ts_rank_cd(m.search_document, websearch_to_tsquery('simple', query_input.q)) ELSE 0::real END AS relevance
  FROM public.appigen_memory_messages AS m CROSS JOIN query_input
  WHERE m.user_id = (SELECT auth.uid())
    AND length(coalesce(query_input.q, '')) > 0
    AND (p_project_id IS NULL OR m.project_id = p_project_id)
    AND (m.search_document @@ websearch_to_tsquery('simple', query_input.q) OR m.content ILIKE ('%' || query_input.q || '%'))
  ORDER BY relevance DESC, m.message_timestamp DESC NULLS LAST
  LIMIT greatest(1, least(coalesce(p_limit, 12), 50));
$$;
REVOKE ALL ON FUNCTION public.search_appigen_memory_messages(text, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_appigen_memory_messages(text, uuid, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.claim_appigen_memory_job()
RETURNS SETOF public.appigen_memory_jobs
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
DECLARE v_job public.appigen_memory_jobs%ROWTYPE;
BEGIN
  UPDATE public.appigen_memory_jobs SET status = 'failed',
    last_error = coalesce(last_error || E'\n', '') || 'Worker lease expired after maximum attempts.',
    lease_token = NULL, lease_until = NULL, processed_at = now(), updated_at = now()
  WHERE status = 'running' AND lease_until < now() AND attempts >= max_attempts;
  SELECT j.* INTO v_job FROM public.appigen_memory_jobs AS j
  WHERE ((j.status IN ('queued', 'retrying') AND j.next_run_at <= now()) OR (j.status = 'running' AND j.lease_until < now() AND j.attempts < j.max_attempts))
    AND j.attempts < j.max_attempts ORDER BY j.next_run_at, j.created_at FOR UPDATE SKIP LOCKED LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  RETURN QUERY UPDATE public.appigen_memory_jobs AS j SET status = 'running', attempts = j.attempts + 1,
    lease_token = gen_random_uuid(), lease_until = now() + interval '2 minutes', heartbeat_at = now(), updated_at = now(), last_error = NULL
  WHERE j.id = v_job.id RETURNING j.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.complete_appigen_memory_job(p_job_id uuid, p_lease_token uuid)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.appigen_memory_jobs SET status = 'completed', processed_at = now(), updated_at = now(), lease_token = NULL, lease_until = NULL, heartbeat_at = now(), last_error = NULL
  WHERE id = p_job_id AND status = 'running' AND lease_token = p_lease_token;
  RETURN FOUND;
END;
$$;

CREATE OR REPLACE FUNCTION public.fail_appigen_memory_job(p_job_id uuid, p_lease_token uuid, p_error text, p_retry boolean)
RETURNS boolean LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  UPDATE public.appigen_memory_jobs SET status = CASE WHEN p_retry AND attempts < max_attempts THEN 'retrying' ELSE 'failed' END,
    last_error = left(coalesce(p_error, 'Memory processing failed.'), 2000),
    next_run_at = CASE WHEN p_retry AND attempts < max_attempts THEN now() + make_interval(secs => least(900, (2 ^ least(attempts, 9))::integer)) ELSE next_run_at END,
    processed_at = CASE WHEN NOT p_retry OR attempts >= max_attempts THEN now() ELSE NULL END,
    updated_at = now(), lease_token = NULL, lease_until = NULL, heartbeat_at = now()
  WHERE id = p_job_id AND status = 'running' AND lease_token = p_lease_token;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_appigen_memory_job() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.complete_appigen_memory_job(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.fail_appigen_memory_job(uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_appigen_memory_job() TO service_role;
GRANT EXECUTE ON FUNCTION public.complete_appigen_memory_job(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.fail_appigen_memory_job(uuid, uuid, text, boolean) TO service_role;

CREATE OR REPLACE FUNCTION private.enqueue_appigen_project_memory_jobs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_project_hash text; v_conversation_hash text;
BEGIN
  IF NEW.deleted_at IS NOT NULL THEN
    DELETE FROM public.appigen_project_knowledge WHERE user_id = NEW.user_id AND project_id = NEW.id;
    DELETE FROM public.appigen_memory_messages WHERE user_id = NEW.user_id AND source_table = 'projects' AND source_record_id = NEW.id::text;
    DELETE FROM public.appigen_conversation_summaries WHERE user_id = NEW.user_id AND conversation_key = 'project:' || NEW.id::text;
    UPDATE public.appigen_memory_jobs SET status = 'cancelled', lease_token = NULL, lease_until = NULL, updated_at = now(), processed_at = now()
      WHERE user_id = NEW.user_id AND project_id = NEW.id AND status IN ('queued', 'retrying', 'running');
    UPDATE public.appigen_user_memories AS memory SET source_refs = coalesce((
      SELECT jsonb_agg(reference) FROM jsonb_array_elements(memory.source_refs) AS reference WHERE reference->>'project_id' <> NEW.id::text
    ), '[]'::jsonb), updated_at = now()
      WHERE memory.user_id = NEW.user_id AND EXISTS (SELECT 1 FROM jsonb_array_elements(memory.source_refs) reference WHERE reference->>'project_id' = NEW.id::text);
    DELETE FROM public.appigen_user_memories WHERE user_id = NEW.user_id AND jsonb_array_length(source_refs) = 0;
    RETURN NEW;
  END IF;
  v_project_hash := md5(coalesce(NEW.title, '') || E'\n' || coalesce(NEW.prompt, '') || E'\n' || coalesce(NEW.code, '') || E'\n' || coalesce(NEW.files::text, '{}') || E'\n' || coalesce(NEW.project_memory::text, '{}'));
  v_conversation_hash := md5(coalesce(NEW.prompt, '') || E'\n' || coalesce(NEW.messages::text, '[]'));
  INSERT INTO public.appigen_project_knowledge(user_id, project_id, project_updated_at, index_status)
    VALUES (NEW.user_id, NEW.id, NEW.updated_at, 'pending')
    ON CONFLICT (user_id, project_id) DO UPDATE SET project_updated_at = EXCLUDED.project_updated_at,
      index_status = CASE WHEN public.appigen_project_knowledge.indexed_code_hash IS NULL THEN 'pending' ELSE 'stale' END, updated_at = now();
  INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
    VALUES (NEW.user_id, 'index_project', NEW.id, 'project:' || NEW.id::text, 'project-index:' || NEW.id::text || ':' || v_project_hash,
      jsonb_build_object('project_id', NEW.id, 'project_updated_at', NEW.updated_at, 'source_hash', v_project_hash))
    ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  IF jsonb_array_length(coalesce(NEW.messages, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
      VALUES (NEW.user_id, 'index_conversation', NEW.id, 'project:' || NEW.id::text, 'conversation-index:project:' || NEW.id::text || ':' || v_conversation_hash,
        jsonb_build_object('source_table', 'projects', 'source_record_id', NEW.id, 'source_hash', v_conversation_hash)),
        (NEW.user_id, 'summarize_conversation', NEW.id, 'project:' || NEW.id::text, 'conversation-summary:project:' || NEW.id::text || ':' || v_conversation_hash,
        jsonb_build_object('source_table', 'projects', 'source_record_id', NEW.id, 'source_hash', v_conversation_hash))
      ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION private.enqueue_appigen_studio_memory_jobs()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE v_hash text;
BEGIN
  v_hash := md5(coalesce(NEW.prompt, '') || E'\n' || coalesce(NEW.messages::text, '[]') || E'\n' || coalesce(NEW.project_id::text, ''));
  IF jsonb_array_length(coalesce(NEW.messages, '[]'::jsonb)) > 0 THEN
    INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
      VALUES (NEW.user_id, 'index_conversation', NEW.project_id, 'studio:' || NEW.user_id::text, 'conversation-index:studio:' || NEW.user_id::text || ':' || v_hash,
        jsonb_build_object('source_table', 'studio_sessions', 'source_record_id', NEW.user_id, 'source_hash', v_hash)),
        (NEW.user_id, 'summarize_conversation', NEW.project_id, 'studio:' || NEW.user_id::text, 'conversation-summary:studio:' || NEW.user_id::text || ':' || v_hash,
        jsonb_build_object('source_table', 'studio_sessions', 'source_record_id', NEW.user_id, 'source_hash', v_hash))
      ON CONFLICT (user_id, idempotency_key) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.enqueue_appigen_project_memory_jobs() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION private.enqueue_appigen_studio_memory_jobs() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS appigen_project_memory_after_insert ON public.projects;
CREATE TRIGGER appigen_project_memory_after_insert AFTER INSERT ON public.projects FOR EACH ROW EXECUTE FUNCTION private.enqueue_appigen_project_memory_jobs();
DROP TRIGGER IF EXISTS appigen_project_memory_after_update ON public.projects;
CREATE TRIGGER appigen_project_memory_after_update AFTER UPDATE OF title, prompt, code, files, messages, project_memory, deleted_at ON public.projects FOR EACH ROW EXECUTE FUNCTION private.enqueue_appigen_project_memory_jobs();
DROP TRIGGER IF EXISTS appigen_studio_memory_after_insert ON public.studio_sessions;
CREATE TRIGGER appigen_studio_memory_after_insert AFTER INSERT ON public.studio_sessions FOR EACH ROW EXECUTE FUNCTION private.enqueue_appigen_studio_memory_jobs();
DROP TRIGGER IF EXISTS appigen_studio_memory_after_update ON public.studio_sessions;
CREATE TRIGGER appigen_studio_memory_after_update AFTER UPDATE OF project_id, title, prompt, messages ON public.studio_sessions FOR EACH ROW EXECUTE FUNCTION private.enqueue_appigen_studio_memory_jobs();

-- Idempotent backfill: source rows remain untouched; only index jobs are queued.
INSERT INTO public.appigen_project_knowledge(user_id, project_id, project_updated_at, index_status)
SELECT user_id, id, updated_at, 'pending' FROM public.projects WHERE deleted_at IS NULL
ON CONFLICT (user_id, project_id) DO NOTHING;
INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
SELECT user_id, 'index_project', id, 'project:' || id::text, 'project-index:' || id::text || ':' || md5(coalesce(title,'') || E'\n' || coalesce(prompt,'') || E'\n' || coalesce(code,'') || E'\n' || coalesce(files::text,'{}') || E'\n' || coalesce(project_memory::text,'{}')),
  jsonb_build_object('project_id', id, 'project_updated_at', updated_at, 'source_hash', md5(coalesce(title,'') || E'\n' || coalesce(prompt,'') || E'\n' || coalesce(code,'') || E'\n' || coalesce(files::text,'{}') || E'\n' || coalesce(project_memory::text,'{}')))
FROM public.projects WHERE deleted_at IS NULL ON CONFLICT (user_id, idempotency_key) DO NOTHING;
INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
SELECT user_id, 'index_conversation', id, 'project:' || id::text, 'conversation-index:project:' || id::text || ':' || md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]')),
  jsonb_build_object('source_table','projects','source_record_id',id,'source_hash',md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]')))
FROM public.projects WHERE deleted_at IS NULL AND jsonb_array_length(coalesce(messages,'[]'::jsonb)) > 0
ON CONFLICT (user_id, idempotency_key) DO NOTHING;
INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
SELECT user_id, 'summarize_conversation', id, 'project:' || id::text, 'conversation-summary:project:' || id::text || ':' || md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]')),
  jsonb_build_object('source_table','projects','source_record_id',id,'source_hash',md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]')))
FROM public.projects WHERE deleted_at IS NULL AND jsonb_array_length(coalesce(messages,'[]'::jsonb)) > 0
ON CONFLICT (user_id, idempotency_key) DO NOTHING;
INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
SELECT user_id, 'index_conversation', project_id, 'studio:' || user_id::text,
  'conversation-index:studio:' || user_id::text || ':' || md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]') || E'\n' || coalesce(project_id::text,'')),
  jsonb_build_object('source_table','studio_sessions','source_record_id',user_id,'source_hash',md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]') || E'\n' || coalesce(project_id::text,'')))
FROM public.studio_sessions WHERE jsonb_array_length(coalesce(messages,'[]'::jsonb)) > 0
ON CONFLICT (user_id, idempotency_key) DO NOTHING;
INSERT INTO public.appigen_memory_jobs(user_id, job_type, project_id, conversation_key, idempotency_key, payload)
SELECT user_id, 'summarize_conversation', project_id, 'studio:' || user_id::text,
  'conversation-summary:studio:' || user_id::text || ':' || md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]') || E'\n' || coalesce(project_id::text,'')),
  jsonb_build_object('source_table','studio_sessions','source_record_id',user_id,'source_hash',md5(coalesce(prompt,'') || E'\n' || coalesce(messages::text,'[]') || E'\n' || coalesce(project_id::text,'')))
FROM public.studio_sessions WHERE jsonb_array_length(coalesce(messages,'[]'::jsonb)) > 0
ON CONFLICT (user_id, idempotency_key) DO NOTHING;
