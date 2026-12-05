
-- Step 6: Secure, global AppiGen product-knowledge refresh support.
-- Existing records and user-owned jobs are preserved.

-- Allow system-owned jobs without attaching them to an arbitrary user.
ALTER TABLE public.appigen_memory_jobs
  ALTER COLUMN user_id DROP NOT NULL;

-- Keep global refresh jobs idempotent.
CREATE UNIQUE INDEX IF NOT EXISTS appigen_memory_jobs_global_idempotency_idx
  ON public.appigen_memory_jobs (job_type, idempotency_key)
  WHERE user_id IS NULL;

-- Queue a global product-knowledge refresh.
-- Only service_role can enqueue these jobs.
CREATE OR REPLACE FUNCTION public.enqueue_appigen_product_knowledge_refresh(
  p_idempotency_key text,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_job_id uuid;
BEGIN
  IF p_idempotency_key IS NULL
     OR length(btrim(p_idempotency_key)) < 8
     OR length(p_idempotency_key) > 200 THEN
    RAISE EXCEPTION 'Invalid product refresh idempotency key.';
  END IF;

  IF p_payload IS NULL OR jsonb_typeof(p_payload) <> 'object' THEN
    RAISE EXCEPTION 'Product refresh payload must be a JSON object.';
  END IF;

  INSERT INTO public.appigen_memory_jobs (
    user_id, job_type, idempotency_key, payload
  )
  VALUES (
    NULL,
    'refresh_product_knowledge',
    p_idempotency_key,
    p_payload
  )
  ON CONFLICT (job_type, idempotency_key)
    WHERE user_id IS NULL
  DO NOTHING;

  SELECT id INTO v_job_id
  FROM public.appigen_memory_jobs
  WHERE user_id IS NULL
    AND job_type = 'refresh_product_knowledge'
    AND idempotency_key = p_idempotency_key;

  RETURN v_job_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.enqueue_appigen_product_knowledge_refresh(text, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.enqueue_appigen_product_knowledge_refresh(text, jsonb)
  TO service_role;


-- Publish a verified product-knowledge snapshot atomically.
-- Previous snapshots are retained as inactive history.
CREATE OR REPLACE FUNCTION public.publish_appigen_product_knowledge(
  p_product_key text,
  p_version text,
  p_content text,
  p_source_paths jsonb,
  p_source_hash text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_id uuid;
BEGIN
  IF p_product_key IS NULL
     OR length(btrim(p_product_key)) = 0
     OR length(p_product_key) > 120 THEN
    RAISE EXCEPTION 'Invalid product key.';
  END IF;

  IF p_version IS NULL
     OR length(btrim(p_version)) = 0
     OR length(p_version) > 120 THEN
    RAISE EXCEPTION 'Invalid product knowledge version.';
  END IF;

  IF p_content IS NULL
     OR length(btrim(p_content)) = 0
     OR length(p_content) > 200000 THEN
    RAISE EXCEPTION 'Invalid product knowledge content.';
  END IF;

  IF p_source_paths IS NULL
     OR jsonb_typeof(p_source_paths) <> 'array' THEN
    RAISE EXCEPTION 'Source paths must be a JSON array.';
  END IF;
IF p_source_hash IS NULL
     OR length(p_source_hash) <> 64
     OR p_source_hash !~ '^[0-9a-fA-F]{64}$' THEN
    RAISE EXCEPTION 'Source hash must be a SHA-256 hex digest.';
  END IF;

  -- Serialize publishing for the same product.
  PERFORM pg_advisory_xact_lock(hashtext(p_product_key));

  -- Reuse the existing active snapshot when nothing changed.
  SELECT id INTO v_id
  FROM public.appigen_product_knowledge
  WHERE product_key = p_product_key
    AND version = p_version
    AND source_hash = lower(p_source_hash)
    AND is_active = true
  ORDER BY verified_at DESC
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  UPDATE public.appigen_product_knowledge
  SET is_active = false
  WHERE product_key = p_product_key
    AND is_active = true;

  INSERT INTO public.appigen_product_knowledge (
    product_key,
    version,
    content,
    source_paths,
    source_hash,
    verified_at,
    is_active
  )
  VALUES (
    p_product_key,
    p_version,
    p_content,
    p_source_paths,
    lower(p_source_hash),
    now(),
    true
  )
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

REVOKE ALL ON FUNCTION
  public.publish_appigen_product_knowledge(text, text, text, jsonb, text)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION
  public.publish_appigen_product_knowledge(text, text, text, jsonb, text)
  TO service_role;

