-- Deploy in a maintenance window: stop the worker schedule, let active jobs drain,
-- apply this migration, deploy the fenced worker, then apply the RPC retirement migration.
ALTER TABLE public.build_jobs
  ADD COLUMN IF NOT EXISTS lease_token uuid;

CREATE OR REPLACE FUNCTION public.claim_next_appigen_build_job()
RETURNS SETOF public.build_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
BEGIN
  RETURN QUERY
  WITH candidate AS (
    SELECT id
    FROM public.build_jobs
    WHERE (
      (status IN ('queued', 'retrying') AND next_run_at <= now())
      OR (status = 'running' AND lease_until < now())
    )
    ORDER BY created_at ASC
    FOR UPDATE SKIP LOCKED
    LIMIT 1
  )
  UPDATE public.build_jobs AS job
  SET status = 'running',
      lease_token = gen_random_uuid(),
      lease_until = now() + interval '3 minutes',
      heartbeat_at = now(),
      started_at = coalesce(job.started_at, now()),
      current_stage = CASE
        WHEN job.current_stage = 'Queued' THEN 'Planning'
        ELSE job.current_stage
      END
  FROM candidate
  WHERE job.id = candidate.id
  RETURNING job.*;
END;
$function$;

REVOKE ALL ON FUNCTION public.claim_next_appigen_build_job()
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_next_appigen_build_job()
  TO service_role;

CREATE OR REPLACE FUNCTION public.update_appigen_build_job_fenced(
  p_job_id uuid,
  p_lease_token uuid,
  p_patch jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_patch public.build_jobs%ROWTYPE;
  v_updated_id uuid;
BEGIN
  IF p_patch IS NULL OR jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'Build job patch must be a JSON object';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_object_keys(p_patch) AS patch_keys(key)
    WHERE key <> ALL (ARRAY[
      'status',
      'current_stage',
      'progress',
      'request_payload',
      'implementation_plan',
      'build_files',
      'build_timeline',
      'working_code',
      'result_code',
      'result_messages',
      'error',
      'attempt_count',
      'max_attempts',
      'lease_until',
      'heartbeat_at',
      'next_run_at',
      'started_at',
      'completed_at'
    ]::text[])
  ) THEN
    RAISE EXCEPTION 'Build job patch contains a forbidden field';
  END IF;

  v_patch := jsonb_populate_record(NULL::public.build_jobs, p_patch);

  IF p_patch ? 'status'
     AND (
       v_patch.status IS NULL
       OR v_patch.status NOT IN ('queued', 'retrying', 'failed')
     ) THEN
    RAISE EXCEPTION 'Build worker cannot set this job status';
  END IF;

  UPDATE public.build_jobs AS job
  SET status = CASE WHEN p_patch ? 'status' THEN v_patch.status ELSE job.status END,
      lease_token = CASE
        WHEN p_patch ? 'status' AND v_patch.status <> 'running' THEN NULL
        ELSE job.lease_token
      END,
      current_stage = CASE WHEN p_patch ? 'current_stage' THEN v_patch.current_stage ELSE job.current_stage END,
      progress = CASE WHEN p_patch ? 'progress' THEN v_patch.progress ELSE job.progress END,
      request_payload = CASE WHEN p_patch ? 'request_payload' THEN v_patch.request_payload ELSE job.request_payload END,
      implementation_plan = CASE WHEN p_patch ? 'implementation_plan' THEN v_patch.implementation_plan ELSE job.implementation_plan END,
      build_files = CASE WHEN p_patch ? 'build_files' THEN v_patch.build_files ELSE job.build_files END,
      build_timeline = CASE WHEN p_patch ? 'build_timeline' THEN v_patch.build_timeline ELSE job.build_timeline END,
      working_code = CASE WHEN p_patch ? 'working_code' THEN v_patch.working_code ELSE job.working_code END,
      result_code = CASE WHEN p_patch ? 'result_code' THEN v_patch.result_code ELSE job.result_code END,
      result_messages = CASE WHEN p_patch ? 'result_messages' THEN v_patch.result_messages ELSE job.result_messages END,
      error = CASE WHEN p_patch ? 'error' THEN v_patch.error ELSE job.error END,
      attempt_count = CASE WHEN p_patch ? 'attempt_count' THEN v_patch.attempt_count ELSE job.attempt_count END,
      max_attempts = CASE WHEN p_patch ? 'max_attempts' THEN v_patch.max_attempts ELSE job.max_attempts END,
      lease_until = CASE WHEN p_patch ? 'lease_until' THEN v_patch.lease_until ELSE job.lease_until END,
      heartbeat_at = CASE WHEN p_patch ? 'heartbeat_at' THEN v_patch.heartbeat_at ELSE job.heartbeat_at END,
      next_run_at = CASE WHEN p_patch ? 'next_run_at' THEN v_patch.next_run_at ELSE job.next_run_at END,
      started_at = CASE WHEN p_patch ? 'started_at' THEN v_patch.started_at ELSE job.started_at END,
      completed_at = CASE WHEN p_patch ? 'completed_at' THEN v_patch.completed_at ELSE job.completed_at END
  WHERE job.id = p_job_id
    AND job.status = 'running'
    AND job.lease_token = p_lease_token
    AND job.lease_until > now()
  RETURNING job.id INTO v_updated_id;

  RETURN v_updated_id IS NOT NULL;
END;
$function$;

CREATE OR REPLACE FUNCTION public.consume_appigen_build_prompt_update_fenced(
  p_job_id uuid,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_job public.build_jobs%ROWTYPE;
  v_update public.appigen_build_prompt_updates%ROWTYPE;
BEGIN
  SELECT * INTO v_job
  FROM public.build_jobs
  WHERE id = p_job_id
    AND status = 'running'
    AND lease_token = p_lease_token
    AND lease_until > now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  SELECT * INTO v_update
  FROM public.appigen_build_prompt_updates
  WHERE job_id = p_job_id AND processed_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.build_jobs
  SET request_payload = COALESCE(request_payload, '{}'::jsonb) || jsonb_build_object(
        'prompt', v_update.prompt,
        'code', COALESCE(working_code, request_payload->>'code', ''),
        'existingProject', true,
        'messages', v_update.messages,
        'conversation', COALESCE(request_payload->'conversation', '[]'::jsonb) || jsonb_build_array(
          jsonb_build_object(
            'role', 'user',
            'content', v_update.prompt,
            'timestamp', (extract(epoch FROM now()) * 1000)::bigint
          )
        )
      ),
      implementation_plan = NULL,
      build_files = '[]'::jsonb,
      current_stage = 'Planning',
      progress = 0,
      attempt_count = 0,
      error = NULL,
      updated_at = now(),
      heartbeat_at = now()
  WHERE id = p_job_id
    AND status = 'running'
    AND lease_token = p_lease_token
    AND lease_until > now();

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.appigen_build_prompt_updates
  SET processed_at = now()
  WHERE id = v_update.id;

  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.complete_appigen_build_job_fenced(
  p_job_id uuid,
  p_lease_token uuid,
  p_project_id uuid,
  p_user_id uuid,
  p_title text,
  p_prompt text,
  p_code text,
  p_files jsonb,
  p_messages jsonb,
  p_build_files jsonb,
  p_build_timeline jsonb,
  p_previous_version_id uuid DEFAULT NULL,
  p_previous_code text DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'pg_catalog', 'public'
AS $function$
DECLARE
  v_job public.build_jobs%ROWTYPE;
  v_update public.appigen_build_prompt_updates%ROWTYPE;
BEGIN
  SELECT * INTO v_job
  FROM public.build_jobs
  WHERE id = p_job_id
    AND project_id = p_project_id
    AND user_id = p_user_id
    AND lease_token = p_lease_token
    AND lease_until > now()
  FOR UPDATE;

  IF NOT FOUND OR v_job.status <> 'running' THEN
    RETURN false;
  END IF;

  SELECT * INTO v_update
  FROM public.appigen_build_prompt_updates
  WHERE job_id = p_job_id
    AND processed_at IS NULL
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    UPDATE public.build_jobs
    SET request_payload = COALESCE(request_payload, '{}'::jsonb) || jsonb_build_object(
          'prompt', v_update.prompt,
          'code', COALESCE(working_code, request_payload->>'code', ''),
          'existingProject', true,
          'messages', v_update.messages,
          'conversation', COALESCE(request_payload->'conversation', '[]'::jsonb) || jsonb_build_array(
            jsonb_build_object(
              'role', 'user',
              'content', v_update.prompt,
              'timestamp', (extract(epoch FROM now()) * 1000)::bigint
            )
          )
        ),
        implementation_plan = NULL,
        build_files = '[]'::jsonb,
        current_stage = 'Planning',
        progress = 0,
        status = 'queued',
        lease_token = NULL,
        lease_until = NULL,
        next_run_at = now(),
        attempt_count = 0,
        error = NULL,
        updated_at = now(),
        heartbeat_at = now()
    WHERE id = p_job_id
      AND status = 'running'
      AND lease_token = p_lease_token
      AND lease_until > now();

    IF NOT FOUND THEN
      RETURN false;
    END IF;

    UPDATE public.appigen_build_prompt_updates
    SET processed_at = now()
    WHERE id = v_update.id;

    RETURN false;
  END IF;

  UPDATE public.build_jobs
  SET status = 'completed',
      lease_token = NULL,
      attempt_count = 0,
      current_stage = 'Completed',
      progress = 100,
      result_code = p_code,
      result_messages = p_messages,
      build_files = p_build_files,
      build_timeline = p_build_timeline,
      error = NULL,
      lease_until = NULL,
      completed_at = now(),
      heartbeat_at = now(),
      updated_at = now()
  WHERE id = p_job_id
    AND status = 'running'
    AND lease_token = p_lease_token
    AND lease_until > now();

  IF NOT FOUND THEN
    RETURN false;
  END IF;

  UPDATE public.projects
  SET title = p_title,
      prompt = p_prompt,
      code = p_code,
      files = p_files,
      messages = p_messages,
      updated_at = now()
  WHERE id = p_project_id
    AND user_id = p_user_id
    AND deleted_at IS NULL;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Project not found or no longer available';
  END IF;

  IF p_previous_version_id IS NOT NULL
     AND COALESCE(p_previous_code, '') <> '' THEN
    INSERT INTO public.project_versions (id, project_id, user_id, code, prompt)
    VALUES (p_previous_version_id, p_project_id, p_user_id, p_previous_code, p_prompt)
    ON CONFLICT (id)
    DO UPDATE SET code = EXCLUDED.code, prompt = EXCLUDED.prompt;
  END IF;

  INSERT INTO public.project_versions (id, project_id, user_id, code, prompt)
  VALUES (p_job_id, p_project_id, p_user_id, p_code, p_prompt)
  ON CONFLICT (id)
  DO UPDATE SET code = EXCLUDED.code, prompt = EXCLUDED.prompt;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.update_appigen_build_job_fenced(uuid, uuid, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_appigen_build_job_fenced(uuid, uuid, jsonb)
  TO service_role;

REVOKE ALL ON FUNCTION public.consume_appigen_build_prompt_update_fenced(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_appigen_build_prompt_update_fenced(uuid, uuid)
  TO service_role;

REVOKE ALL ON FUNCTION public.complete_appigen_build_job_fenced(
  uuid, uuid, uuid, uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, uuid, text
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.complete_appigen_build_job_fenced(
  uuid, uuid, uuid, uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, uuid, text
) TO service_role;
