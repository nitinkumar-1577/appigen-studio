import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.0";
import { buildProjectInventory, normalizeIndexedMessages, summarizeConversation, extractExplicitPreferences } from "../_shared/memoryIndex.ts";
import {
  shouldRetryMemoryJob,
  formatMemoryJobError,
  classifyMemoryJobFailureResult,
} from "../_shared/memoryJobPolicy.ts";
type Json = Record<string, unknown>;
const url = Deno.env.get("SUPABASE_URL")!;
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
const respond = (body: Json, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });

const asRecord = (value: unknown): Json => value && typeof value === "object" && !Array.isArray(value) ? value as Json : {};
const string = (value: unknown, fallback = "") => typeof value === "string" ? value : fallback;

async function sourceRecord(sourceTable: string, id: string, userId: string) {
  if (sourceTable === "projects") {
    const { data, error } = await supabase.from("projects").select("id,user_id,title,prompt,code,files,messages,updated_at,deleted_at").eq("id", id).eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data;
  }
  if (sourceTable === "studio_sessions") {
    const { data, error } = await supabase.from("studio_sessions").select("user_id,project_id,title,prompt,messages,updated_at").eq("user_id", userId).maybeSingle();
    if (error) throw error;
    return data;
  }
  throw new Error("Unsupported memory source table.");
}

async function hashText(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function loadConversation(job: Json, userId: string, projectId: string | null, payload: Json) {
  const sourceTable = string(payload.source_table, "projects");
  const sourceRecordId = string(payload.source_record_id, projectId ?? "");
  if (!sourceRecordId) throw new Error("Conversation memory job is missing its source record id.");

  const source = await sourceRecord(sourceTable, sourceRecordId, userId);
  if (!source) return null;

  const messages = normalizeIndexedMessages(source.messages);
  const conversationKey = string(job.conversation_key, projectId ? `project:${projectId}` : `studio:${sourceRecordId}`);

  return { sourceTable, sourceRecordId, source, messages, conversationKey };
}

async function indexConversation(job: Json, userId: string, projectId: string | null, payload: Json) {
  const context = await loadConversation(job, userId, projectId, payload);
  if (!context) return;

  const { sourceTable, sourceRecordId, source, messages, conversationKey } = context;
  const batchSize = 250;

  for (let offset = 0; offset < messages.length; offset += batchSize) {
    const rows = messages.slice(offset, offset + batchSize).map((message) => ({
      user_id: userId,
      conversation_key: conversationKey,
      project_id: projectId,
      source_table: sourceTable,
      source_record_id: sourceRecordId,
      source_message_id: message.id,
      message_ordinal: message.ordinal,
      role: message.role,
      content: message.content,
      message_timestamp: message.timestamp,
      source_hash: string(payload.source_hash),
      source_metadata: { title: string(source.title), message_id_is_synthetic: message.syntheticId },
    }));

    const { error } = await supabase.from("appigen_memory_messages").upsert(rows, {
      onConflict: "user_id,source_table,source_record_id,message_ordinal",
    });
    if (error) throw error;
  }
}

async function saveUserMemories(
  messages: ReturnType<typeof normalizeIndexedMessages>,
  userId: string,
  projectId: string | null,
  conversationKey: string,
  sourceTable: string,
  sourceRecordId: string,
) {
  const preferences = extractExplicitPreferences(messages);

  for (const preference of preferences) {
    const { error } = await supabase.from("appigen_user_memories").upsert({
      user_id: userId,
      category: preference.category,
      memory_key: preference.key,
      memory_value: preference.value,
      confidence: preference.confidence,
      status: "active",
      source_refs: [{
        project_id: projectId,
        conversation_key: conversationKey,
        source_table: sourceTable,
        source_record_id: sourceRecordId,
        source_message_id: preference.sourceMessageId,
      }],
      last_confirmed_at: new Date().toISOString(),
    }, { onConflict: "user_id,category,memory_key" });

    if (error) throw error;
  }
}

async function summarizeConversationJob(job: Json, userId: string, projectId: string | null, payload: Json) {
  const context = await loadConversation(job, userId, projectId, payload);
  if (!context) return;

const { sourceTable, sourceRecordId, messages, conversationKey } = context;  
  const summary = summarizeConversation(messages);

  const { error } = await supabase.from("appigen_conversation_summaries").upsert({
    user_id: userId,
    conversation_key: conversationKey,
    project_id: projectId,
    summary: summary.summary,
    key_decisions: summary.decisions,
    unresolved_items: summary.unresolved,
    referenced_entities: [],
    source_message_count: summary.sourceMessageCount,
    source_watermark: summary.sourceWatermark,
    summary_version: 1,
  }, { onConflict: "user_id,conversation_key" });

  if (error) throw error;

  await saveUserMemories(messages, userId, projectId, conversationKey, sourceTable, sourceRecordId);
}

async function extractUserMemoriesJob(job: Json, userId: string, projectId: string | null, payload: Json) {
  const context = await loadConversation(job, userId, projectId, payload);
  if (!context) return;

  await saveUserMemories(
    context.messages,
    userId,
    projectId,
    context.conversationKey,
    context.sourceTable,
    context.sourceRecordId,
  );
}
async function indexProject(job: Json, userId: string, projectId: string | null) {
  if (!projectId) throw new Error("Project knowledge job is missing project id.");
  const { data: project, error } = await supabase.from("projects")
    .select("id,user_id,title,prompt,code,files,messages,updated_at,deleted_at")
    .eq("id", projectId).eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!project || project.deleted_at) return;
  const analyzed = buildProjectInventory({ title: project.title, prompt: project.prompt, code: project.code, files: project.files, updatedAt: project.updated_at });
  const sourceHash = await hashText(JSON.stringify({ title: project.title, prompt: project.prompt, code: project.code, files: analyzed.files, updated_at: project.updated_at }));
  const { error: saveError } = await supabase.from("appigen_project_knowledge").upsert({
    user_id: userId,
    project_id: projectId,
    project_updated_at: project.updated_at,
    indexed_project_updated_at: project.updated_at,
    indexed_code_hash: sourceHash,
    summary: analyzed.summary,
    inventory: analyzed.inventory,
    source_refs: Object.keys(analyzed.files).map((path) => ({ path })),
    index_status: "ready",
    last_error: null,
    indexed_at: new Date().toISOString(),
  }, { onConflict: "user_id,project_id" });
  if (saveError) throw saveError;
}
async function refreshProductKnowledgeJob(payload: Json) {
  const productKey = string(payload.product_key);
  const version = string(payload.version);
  const content = string(payload.content);
  const sourceHash = string(payload.source_hash);
  const sourcePaths = payload.source_paths;

  if (!productKey || !version || !content) {
    throw new Error("Product knowledge refresh payload is incomplete.");
  }

  if (!Array.isArray(sourcePaths) || !sourcePaths.every((path) => typeof path === "string")) {
    throw new Error("Product knowledge source paths must be an array of strings.");
  }

  if (!/^[0-9a-f]{64}$/i.test(sourceHash)) {
    throw new Error("Product knowledge source hash is invalid.");
  }

  const { data, error } = await supabase.rpc("publish_appigen_product_knowledge", {
    p_product_key: productKey,
    p_version: version,
    p_content: content,
    p_source_paths: sourcePaths,
    p_source_hash: sourceHash,
  });

  if (error) throw error;
  if (typeof data !== "string") {
    throw new Error("Product knowledge publish did not return an id.");
  }
}
async function processMemoryJob(job: Json) {
  const userId = string(job.user_id);
  const projectId = typeof job.project_id === "string" ? job.project_id : null;
  const payload = asRecord(job.payload);
  const jobType = string(job.job_type);

  if (jobType === "refresh_product_knowledge") {
    if (userId) {
      throw new Error("Product knowledge refresh jobs must be system-owned.");
    }
    return await refreshProductKnowledgeJob(payload);
  }

  if (!userId) throw new Error("Memory job is missing its owner.");

  if (jobType === "index_project") {
    return await indexProject(job, userId, projectId);
  }
  if (jobType === "index_conversation") {
    return await indexConversation(job, userId, projectId, payload);
  }
  if (jobType === "summarize_conversation") {
    return await summarizeConversationJob(job, userId, projectId, payload);
  }
  if (jobType === "extract_user_memories") {
    return await extractUserMemoriesJob(job, userId, projectId, payload);
  }

  throw new Error(`Unsupported memory job type: ${jobType}`);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok");
  if (req.method !== "POST") return respond({ error: "Method not allowed" }, 405);
  const secret = req.headers.get("x-worker-secret") ?? "";
  if (!secret) return respond({ error: "Unauthorized" }, 401);
  const { data: authorized, error: authError } = await supabase.rpc("verify_appigen_worker_secret", { p_secret: secret });
  if (authError || authorized !== true) return respond({ error: "Unauthorized" }, 401);
  const { data: claimed, error: claimError } = await supabase.rpc("claim_appigen_memory_job");
  if (claimError) return respond({ error: "Memory job could not be claimed." }, 500);
  const job = Array.isArray(claimed) ? claimed[0] : claimed;
  if (!job) return respond({ ok: true, idle: true });
  const jobId = string(job.id);
  const leaseToken = string(job.lease_token);
  if (!jobId || !leaseToken) return respond({ ok: false, error: "Claimed memory job has no lease fence." }, 503);
  try {
    await processMemoryJob(job as Json);
    const { data: completed, error } = await supabase.rpc("complete_appigen_memory_job", { p_job_id: jobId, p_lease_token: leaseToken });
    if (error) throw error;
    if (completed !== true) return respond({ ok: false, job_id: jobId, error: "Memory job lease expired before completion." }, 409);
    return respond({ ok: true, job_id: jobId, status: "completed" });
  } catch (error) {
   const message = formatMemoryJobError(error);
const retry = shouldRetryMemoryJob(job.attempts, job.max_attempts);
const { data: failed, error: failError } = await supabase.rpc(
  "fail_appigen_memory_job",
  {
    p_job_id: jobId,
    p_lease_token: leaseToken,
    p_error: message,
    p_retry: retry,
  },
);
const failureResult = classifyMemoryJobFailureResult(failed, failError);

if (failureResult === "rpc_error") {
  return respond({
    ok: false,
    job_id: jobId,
    status: "failure_record_error",
    error: "Memory job failure could not be recorded.",
  }, 500);
}

if (failureResult === "lease_lost") {
  return respond({
    ok: false,
    job_id: jobId,
    status: "lease_lost",
    error: message,
  }, 409);
}
return respond({
  ok: false,
  job_id: jobId,
  status: retry ? "retrying" : "failed",
  error: message,
}, 500);
  }
});
