-- Apply only after every appigen-worker instance uses the fenced RPCs.
REVOKE ALL ON FUNCTION public.consume_appigen_build_prompt_update(uuid)
  FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.complete_appigen_build_job(
  uuid, uuid, uuid, text, text, text, jsonb, jsonb, jsonb, jsonb, uuid, text
) FROM PUBLIC, anon, authenticated, service_role;
