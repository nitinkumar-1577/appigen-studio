
-- AppiGen Step 5: Semantic memory search foundation
-- Keeps the existing message table and keyword search unchanged.

CREATE TABLE IF NOT EXISTS public.appigen_memory_embeddings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id uuid NOT NULL
    REFERENCES public.appigen_memory_messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL
    REFERENCES auth.users(id) ON DELETE CASCADE,
  model_key text NOT NULL,
  source_hash text NOT NULL,
  embedding extensions.vector(384) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT appigen_memory_embeddings_model_check
    CHECK (model_key = 'multilingual-e5-small-v1'),
  CONSTRAINT appigen_memory_embeddings_message_model_unique
    UNIQUE (message_id, model_key)
);

CREATE INDEX IF NOT EXISTS appigen_memory_embeddings_user_model_idx
  ON public.appigen_memory_embeddings (user_id, model_key);

CREATE INDEX IF NOT EXISTS appigen_memory_embeddings_vector_idx
  ON public.appigen_memory_embeddings
  USING hnsw (embedding extensions.vector_cosine_ops);

ALTER TABLE public.appigen_memory_embeddings ENABLE ROW LEVEL SECURITY;

-- Embeddings are accessed through authenticated, user-scoped RPCs only.
REVOKE ALL ON TABLE public.appigen_memory_embeddings
  FROM PUBLIC, anon, authenticated;

-- Return a small batch of messages that need embeddings.
-- Stale embeddings are included again when source_hash changes.
CREATE OR REPLACE FUNCTION public.get_appigen_memory_embedding_batch(
  p_model_key text DEFAULT 'multilingual-e5-small-v1',
  p_limit integer DEFAULT 25
)
RETURNS TABLE (
  message_id uuid,
  source_hash text,
  content text,
  role text,
  project_id uuid,
  conversation_key text,
  message_timestamp timestamptz,
  source_message_id text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_model_key IS DISTINCT FROM 'multilingual-e5-small-v1' THEN
    RAISE EXCEPTION 'Unsupported embedding model';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.source_hash,
    m.content,
    m.role,
    m.project_id,
    m.conversation_key,
    m.message_timestamp,
    m.source_message_id
  FROM public.appigen_memory_messages AS m
  LEFT JOIN public.appigen_memory_embeddings AS e
    ON e.message_id = m.id
   AND e.model_key = p_model_key
   AND e.user_id = auth.uid()
  WHERE m.user_id = auth.uid()
    AND m.content IS NOT NULL
    AND length(btrim(m.content)) > 0
    AND (
      e.id IS NULL
      OR e.source_hash IS DISTINCT FROM m.source_hash
    )
  ORDER BY m.indexed_at ASC NULLS FIRST, m.id ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 25), 1), 50);
END;
$$;

-- Save or refresh one embedding.
-- The user_id is always taken from the authenticated message owner.
CREATE OR REPLACE FUNCTION public.upsert_appigen_memory_embedding(
  p_message_id uuid,
  p_source_hash text,
  p_model_key text,
  p_embedding extensions.vector(384)
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
DECLARE
  v_user_id uuid;
  v_current_hash text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_model_key IS DISTINCT FROM 'multilingual-e5-small-v1' THEN
    RAISE EXCEPTION 'Unsupported embedding model';
  END IF;

  IF p_embedding IS NULL THEN
    RAISE EXCEPTION 'Embedding cannot be null';
  END IF;

  SELECT m.user_id, m.source_hash
    INTO v_user_id, v_current_hash
  FROM public.appigen_memory_messages AS m
  WHERE m.id = p_message_id
    AND m.user_id = auth.uid();

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Message not found or access denied';
  END IF;

  IF v_current_hash IS DISTINCT FROM p_source_hash THEN
    RAISE EXCEPTION 'Message changed; refresh before embedding';
  END IF;

  INSERT INTO public.appigen_memory_embeddings (
    message_id,
    user_id,
    model_key,
    source_hash,
    embedding,
    updated_at
  )
  VALUES (
    p_message_id,
    v_user_id,
    p_model_key,
    p_source_hash,
    p_embedding,
    now()
  )
  ON CONFLICT (message_id, model_key)
  DO UPDATE SET
    user_id = EXCLUDED.user_id,
    source_hash = EXCLUDED.source_hash,
    embedding = EXCLUDED.embedding,
    updated_at = now();
END;
$$;

-- Search only the signed-in user's current embeddings.
-- Similarity is returned for ranking in the application.
CREATE OR REPLACE FUNCTION public.search_appigen_memory_embeddings(
  p_query_embedding extensions.vector(384),
  p_project_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 10,
  p_model_key text DEFAULT 'multilingual-e5-small-v1'
)
RETURNS TABLE (
  message_id uuid,
  project_id uuid,
  conversation_key text,
  source_table text,
  source_record_id text,
  source_message_id text,
  message_ordinal integer,
  role text,
  content text,
  message_timestamp timestamptz,
  similarity double precision
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, extensions
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF p_query_embedding IS NULL THEN
    RAISE EXCEPTION 'Query embedding cannot be null';
  END IF;

  IF p_model_key IS DISTINCT FROM 'multilingual-e5-small-v1' THEN
    RAISE EXCEPTION 'Unsupported embedding model';
  END IF;

  RETURN QUERY
  SELECT
    m.id,
    m.project_id,
    m.conversation_key,
    m.source_table,
    m.source_record_id,
    m.source_message_id,
    m.message_ordinal,
    m.role,
    m.content,
    m.message_timestamp,
    (1 - (e.embedding <=> p_query_embedding))::double precision
  FROM public.appigen_memory_embeddings AS e
  INNER JOIN public.appigen_memory_messages AS m
    ON m.id = e.message_id
  WHERE e.user_id = auth.uid()
    AND m.user_id = auth.uid()
    AND e.model_key = p_model_key
    AND e.source_hash = m.source_hash
    AND (p_project_id IS NULL OR m.project_id = p_project_id)
  ORDER BY e.embedding <=> p_query_embedding ASC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 20);
END;
$$;

-- Restrict RPC access to authenticated users.
REVOKE ALL ON FUNCTION public.get_appigen_memory_embedding_batch(text, integer)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_appigen_memory_embedding_batch(text, integer)
  TO authenticated;

REVOKE ALL ON FUNCTION public.upsert_appigen_memory_embedding(uuid, text, text, extensions.vector)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_appigen_memory_embedding(uuid, text, text, extensions.vector)
  TO authenticated;

REVOKE ALL ON FUNCTION public.search_appigen_memory_embeddings(extensions.vector, uuid, integer, text)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_appigen_memory_embeddings(extensions.vector, uuid, integer, text)
  TO authenticated;
