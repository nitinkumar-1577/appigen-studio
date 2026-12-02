-- Run one bounded, lease-fenced memory job on each worker tick.
-- Uses the existing Vault-held worker credentials; no secrets are stored here.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'appigen-memory-worker') THEN
    PERFORM cron.schedule(
      'appigen-memory-worker',
      '10 seconds',
      $job$
        select net.http_post(
          url := 'https://kdmenojgblikqtuholkn.supabase.co/functions/v1/appigen-memory-worker',
          headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'appigen_worker_anon_jwt'),
            'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'appigen_worker_anon_jwt'),
            'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'appigen_worker_secret')
          ),
          body := '{}'::jsonb,
          timeout_milliseconds := 120000
        );
      $job$
    );
  END IF;
END;
$$;
