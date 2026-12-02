-- Harden semantic memory RPCs using caller permissions and RLS.

CREATE POLICY "Users can read their own semantic memory embeddings"
ON public.appigen_memory_embeddings
FOR SELECT
TO authenticated
USING (user_id = (SELECT auth.uid()));

CREATE POLICY "Users can insert embeddings for their own current messages"
ON public.appigen_memory_embeddings
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.appigen_memory_messages AS m
    WHERE m.id = appigen_memory_embeddings.message_id
      AND m.user_id = (SELECT auth.uid())
      AND m.source_hash = appigen_memory_embeddings.source_hash
  )
);

CREATE POLICY "Users can update embeddings for their own current messages"
ON public.appigen_memory_embeddings
FOR UPDATE
TO authenticated
USING (user_id = (SELECT auth.uid()))
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1
    FROM public.appigen_memory_messages AS m
    WHERE m.id = appigen_memory_embeddings.message_id
      AND m.user_id = (SELECT auth.uid())
      AND m.source_hash = appigen_memory_embeddings.source_hash
  )
);

GRANT SELECT, INSERT, UPDATE
ON public.appigen_memory_embeddings
TO authenticated;

ALTER FUNCTION public.get_appigen_memory_embedding_batch(text, integer)
  SECURITY INVOKER;

ALTER FUNCTION public.upsert_appigen_memory_embedding(uuid, text, text, extensions.vector)
  SECURITY INVOKER;

ALTER FUNCTION public.search_appigen_memory_embeddings(extensions.vector, uuid, integer, text)
  SECURITY INVOKER;
