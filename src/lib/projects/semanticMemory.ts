
import { supabase } from "@/integrations/supabase/client";

export const SEMANTIC_MEMORY_MODEL_KEY = "multilingual-e5-small-v1";
const MODEL_ID = "Xenova/multilingual-e5-small";
const MODEL_MODULE_URL =
  "https://esm.sh/@huggingface/transformers@3.7.2?bundle";
const EMBEDDING_DIMENSIONS = 384;
const BATCH_SIZE = 25;

export type SemanticMemoryProgress = {
  status: "loading" | "indexing" | "ready" | "error" | "cancelled";
  message: string;
  completed?: number;
  total?: number;
  percentage?: number;
};

export type SemanticMemoryMatch = {
  id: string;
  projectId: string | null;
  conversationKey: string;
  role: string;
  content: string;
  timestamp: string | null;
  sourceMessageId: string;
  relevance: number;
};

type PendingMessage = {
  message_id: string;
  source_hash: string;
  content: string;
};

type Extractor = (
  text: string,
  options?: {
    pooling?: "mean";
    normalize?: boolean;
    truncation?: boolean;
  },
) => Promise<{ data: Float32Array | number[] }>;

type TransformersModule = {
  env: {
    allowLocalModels: boolean;
    allowRemoteModels: boolean;
    useBrowserCache: boolean;
    backends?: {
      onnx?: {
        wasm?: {
          numThreads?: number;
        };
      };
    };
  };
  pipeline: (
    task: string,
    model: string,
    options?: Record<string, unknown>,
  ) => Promise<Extractor>;
};

let extractorPromise: Promise<Extractor> | null = null;
let indexingPromise: Promise<number> | null = null;
let indexingCancelled = false;
let backgroundIndexingCancelled = false;
function reportProgress(progress: SemanticMemoryProgress): void {
  if (typeof window === "undefined") return;

  window.dispatchEvent(
    new CustomEvent<SemanticMemoryProgress>(
      "appigen:semantic-memory-progress",
      { detail: progress },
    ),
  );
}
function checkCancelled(signal?: AbortSignal): void {
  if (
    indexingCancelled ||
    backgroundIndexingCancelled ||
    signal?.aborted
  ) {
    throw new DOMException("Semantic indexing cancelled", "AbortError");
  }
}

function isAbortError(error: unknown): boolean {
  return (
    error instanceof DOMException && error.name === "AbortError"
  );
}

async function verifySignedInUser(userId: string): Promise<void> {
  if (!userId) throw new Error("A signed-in user is required.");

  const { data, error } = await supabase.auth.getUser();

  if (error) throw error;

  if (!data.user || data.user.id !== userId) {
    throw new Error("The signed-in account changed. Please try again.");
  }
}

async function loadExtractor(): Promise<Extractor> {
  if (extractorPromise) return extractorPromise;

  extractorPromise = (async () => {
    if (typeof window === "undefined") {
      throw new Error("Semantic memory requires a browser.");
    }

    reportProgress({
      status: "loading",
      message: "Loading the multilingual memory model…",
    });

    try {
      // Loaded only when semantic memory is first used.
      const moduleUrl: string = MODEL_MODULE_URL;
      const transformers = (await import(
        /* @vite-ignore */ moduleUrl
      )) as TransformersModule;

      transformers.env.allowLocalModels = false;
      transformers.env.allowRemoteModels = true;
      transformers.env.useBrowserCache = true;

      if (transformers.env.backends?.onnx?.wasm) {
        transformers.env.backends.onnx.wasm.numThreads = 1;
      }

      const extractor = await transformers.pipeline(
        "feature-extraction",
        MODEL_ID,
        {
          dtype: "q8",
          device: "wasm",
          progress_callback: (event: {
            status?: string;
            file?: string;
            progress?: number;
          }) => {
            if (event.status === "progress") {
              reportProgress({
                status: "loading",
                message: event.file
                  ? `Downloading model file: ${event.file}`
                  : "Downloading the multilingual model…",
                percentage:
                  typeof event.progress === "number"
                    ? Math.round(event.progress)
                    : undefined,
              });
            } else if (event.status === "ready") {
              reportProgress({
                status: "loading",
                message: "Preparing the multilingual model…",
              });
            }
          },
        },
      );

      reportProgress({
        status: "ready",
        message: "Multilingual memory model is ready.",
      });

      return extractor;
    } catch (error) {
      extractorPromise = null;
      reportProgress({
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "Could not load the multilingual model.",
      });
      throw error;
    }
  })();

  return extractorPromise;
}

async function createEmbedding(
  text: string,
  prefix: "query" | "passage",
): Promise<number[]> {
  const extractor = await loadExtractor();
  const input = `${prefix}: ${text.trim().slice(0, 5000)}`;

  const output = await extractor(input, {
    pooling: "mean",
    normalize: true,
    truncation: true,
  });

  const vector = Array.from(output.data, Number);

  if (
    vector.length !== EMBEDDING_DIMENSIONS ||
    vector.some((value) => !Number.isFinite(value))
  ) {
    throw new Error("The embedding model returned an invalid vector.");
  }

  return vector;
}

function toVectorParameter(vector: number[]): string {
  return `[${vector.join(",")}]`;
}

/**
 * Indexes a small number of messages belonging to the signed-in user.
 *
 * The database RPC selects only messages that do not have a current
 * embedding. Re-running this function is safe.
 */
export async function indexPendingSemanticMemoryMessages(
  userId: string,
  maxBatches = 1,
  signal?: AbortSignal,
): Promise<number> {
  if (indexingPromise) return indexingPromise;

  indexingCancelled = false;
  backgroundIndexingCancelled = false;
  const safeBatchCount = Math.max(1, Math.min(maxBatches, 8));

  indexingPromise = (async () => {
    let savedCount = 0;

    try {
      await verifySignedInUser(userId);
      checkCancelled(signal);

      for (let batchNumber = 0; batchNumber < safeBatchCount; batchNumber++) {
        checkCancelled(signal);

        const { data, error } = await supabase.rpc(
          "get_appigen_memory_embedding_batch",
          {
            p_model_key: SEMANTIC_MEMORY_MODEL_KEY,
            p_limit: BATCH_SIZE,
          },
        );

        if (error) throw error;

        const messages = (data ?? []) as PendingMessage[];

        if (messages.length === 0) break;

        reportProgress({
          status: "indexing",
          message: "Indexing previous conversations…",
          completed: savedCount,
          total: savedCount + messages.length,
        });

        for (let index = 0; index < messages.length; index++) {
          checkCancelled(signal);
          await verifySignedInUser(userId);

          const message = messages[index];

          if (
            !message.message_id ||
            !message.source_hash ||
            !message.content?.trim()
          ) {
            continue;
          }

          const vector = await createEmbedding(
            message.content,
            "passage",
          );

          checkCancelled(signal);

          const { error: saveError } = await supabase.rpc(
            "upsert_appigen_memory_embedding",
            {
              p_message_id: message.message_id,
              p_source_hash: message.source_hash,
              p_model_key: SEMANTIC_MEMORY_MODEL_KEY,
              p_embedding: toVectorParameter(vector),
            },
          );

          if (saveError) throw saveError;

          savedCount++;

          reportProgress({
            status: "indexing",
            message: "Indexing previous conversations…",
            completed: savedCount,
            total: savedCount + messages.length - index - 1,
          });
        }

        if (messages.length < BATCH_SIZE) break;
      }

      reportProgress({
        status: "ready",
        message: `${savedCount} messages indexed in this run.`,
        completed: savedCount,
      });

      return savedCount;
    } catch (error) {
if (
  isAbortError(error) ||
  signal?.aborted ||
  indexingCancelled ||
  backgroundIndexingCancelled
) {        reportProgress({
          status: "cancelled",
          message: "Semantic indexing was stopped.",
          completed: savedCount,
        });
        return savedCount;
      }

      reportProgress({
        status: "error",
        message:
          error instanceof Error
            ? error.message
            : "Semantic indexing failed.",
          completed: savedCount,
      });

      throw error;
    } finally {
      indexingPromise = null;
    }
  })();

  return indexingPromise;
}

/**
 * Stops further indexing work in this browser tab.
 * A model download already in progress may finish in the background.
 */
export function cancelSemanticMemoryIndexing(): void {
  indexingCancelled = true;
  backgroundIndexingCancelled = true;
}
/**
 * Continues indexing historical messages in batches until no more
 * pending messages remain. Safe to call again after interruption.
 */
export async function startSemanticMemoryBackgroundIndexing(
  userId: string,
  onBatchComplete?: (indexed: number) => void,
): Promise<number> {
  if (!userId) return 0;

  backgroundIndexingCancelled = false;

  let totalIndexed = 0;
  const maxPasses = 1000;

  for (let pass = 0; pass < maxPasses; pass++) {
    if (backgroundIndexingCancelled) break;

    const indexed = await indexPendingSemanticMemoryMessages(
      userId,
      8,
    );

    totalIndexed += indexed;
    onBatchComplete?.(totalIndexed);

    if (backgroundIndexingCancelled || indexed < 200) {
      break;
    }

    await new Promise<void>((resolve) => {
      setTimeout(resolve, 250);
    });
  }

  return totalIndexed;
}
/**
 * Searches only the signed-in user's semantic memory.
 * Keyword fallback is handled by memoryRepository.ts.
 */
export async function searchSemanticHistoricalMessages(
  userId: string,
  query: string,
  projectId: string | null = null,
  limit = 8,
): Promise<SemanticMemoryMatch[]> {
  const normalizedQuery = query.trim();

  if (!userId || !normalizedQuery) return [];

  await verifySignedInUser(userId);

  const vector = await createEmbedding(normalizedQuery, "query");

  await verifySignedInUser(userId);

  const { data, error } = await supabase.rpc(
    "search_appigen_memory_embeddings",
    {
      p_query_embedding: toVectorParameter(vector),
      p_project_id: projectId,
      p_limit: Math.max(1, Math.min(limit, 20)),
      p_model_key: SEMANTIC_MEMORY_MODEL_KEY,
    },
  );

  if (error) throw error;

  return (data ?? []).map((item) => ({
    id: item.message_id,
    projectId: item.project_id,
    conversationKey: item.conversation_key,
    role: item.role,
    content: item.content,
    timestamp: item.message_timestamp,
    sourceMessageId: item.source_message_id,
    relevance: Number(item.similarity ?? 0),
  }));
}
