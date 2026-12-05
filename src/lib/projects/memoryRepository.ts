import { supabase } from "@/integrations/supabase/client";
import { asAppigenRuntimeClient, type AppigenRuntimeDatabase } from "@/lib/backend/types";
import type { MemorySearchResult, ProjectCandidate } from "./assistantAwareness";
import {
  indexPendingSemanticMemoryMessages,
  searchSemanticHistoricalMessages,
} from "./semanticMemory";
const db = asAppigenRuntimeClient(supabase);
export type UserMemory = AppigenRuntimeDatabase["public"]["Tables"]["appigen_user_memories"]["Row"];
type ProjectKnowledge = AppigenRuntimeDatabase["public"]["Tables"]["appigen_project_knowledge"]["Row"];
type ProductKnowledge = AppigenRuntimeDatabase["public"]["Tables"]["appigen_product_knowledge"]["Row"];


export async function searchHistoricalMessages(
  userId: string,
  query: string,
  projectId: string | null = null,
  limit = 8,
): Promise<MemorySearchResult[]> {
  if (!userId || !query.trim()) return [];

  const safeLimit = Math.max(1, Math.min(limit, 20));
  const normalizedQuery = query.trim().slice(0, 500);

  // Existing keyword search remains the reliable fallback.
  const { data, error } = await db.rpc("search_appigen_memory_messages", {
    p_query: normalizedQuery,
    p_project_id: projectId,
    p_limit: safeLimit,
  });

  if (error) throw error;

  const keywordResults: MemorySearchResult[] = (data ?? []).map((item) => ({
    id: item.id,
    projectId: item.project_id,
    conversationKey: item.conversation_key,
    role: item.role,
    content: item.content,
    timestamp: item.message_timestamp,
    sourceMessageId: item.source_message_id,
    relevance: item.relevance,
  }));

  // Semantic search is optional: failures must never disable keyword search.
  let semanticResults: MemorySearchResult[] = [];

  try {
        await indexPendingSemanticMemoryMessages(userId, 1);
    semanticResults = await searchSemanticHistoricalMessages(
      userId,
      normalizedQuery,
      projectId,
      safeLimit,
    );
  } catch (semanticError) {
    console.warn(
      "AppiGen semantic memory unavailable; using keyword results.",
      semanticError,
    );
  }

  // Merge both sources and avoid duplicate messages.
  const merged = new Map<string, MemorySearchResult>();

  for (const item of keywordResults) {
    merged.set(item.id, item);
  }

  for (const item of semanticResults) {
    const existing = merged.get(item.id);

    if (!existing || item.relevance > existing.relevance) {
      merged.set(item.id, item);
    }
  }

  return [...merged.values()];
}

export async function loadUserMemories(userId: string, limit = 40): Promise<UserMemory[]> {
  if (!userId) return [];
  const { data, error } = await db.from("appigen_user_memories")
    .select("*").eq("user_id", userId).eq("status", "active")
    .order("updated_at", { ascending: false }).limit(Math.max(1, Math.min(limit, 100)));
  if (error) throw error;
  return data ?? [];
}

export async function correctUserMemory(userId: string, memoryId: string, memoryValue: string): Promise<boolean> {
  if (!userId || !memoryId || !memoryValue.trim()) return false;
  const { data, error } = await db.from("appigen_user_memories")
    .update({ memory_value: memoryValue.trim().slice(0, 1200), confidence: 1, last_confirmed_at: new Date().toISOString() })
    .eq("id", memoryId).eq("user_id", userId).eq("status", "active").select("id").maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function deleteUserMemory(userId: string, memoryId: string): Promise<boolean> {
  if (!userId || !memoryId) return false;
  const { data, error } = await db.from("appigen_user_memories")
    .delete().eq("id", memoryId).eq("user_id", userId).select("id").maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

export async function loadProjectKnowledge(userId: string, projectId: string): Promise<ProjectKnowledge | null> {
  if (!userId || !projectId) return null;
  const { data, error } = await db.from("appigen_project_knowledge")
    .select("*").eq("user_id", userId).eq("project_id", projectId).maybeSingle();
  if (error) throw error;
  return data;
}

export async function loadProductKnowledge(
  query: string,
  limit = 4,
): Promise<ProductKnowledge[]> {
  const safeLimit = Math.max(1, Math.min(limit, 10));
  const candidateLimit = 50;

  const { data, error } = await db.from("appigen_product_knowledge")
    .select("*")
    .eq("is_active", true)
    .order("verified_at", { ascending: false })
    .limit(candidateLimit);

  if (error) throw error;

  const terms = query.toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((term) => term.length > 2);

  return (data ?? [])
    .map((entry) => ({
      entry,
      score: terms.reduce(
        (sum, term) =>
          sum + (entry.content.toLowerCase().includes(term) ? 1 : 0),
        0,
      ),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, safeLimit)
    .map(({ entry }) => entry);
}

export async function loadOwnedProjectCandidates(userId: string): Promise<ProjectCandidate[]> {
  if (!userId) return [];
  const pageSize = 100;
  const candidates: ProjectCandidate[] = [];
  for (let offset = 0; offset < 1000; offset += pageSize) {
    const { data, error } = await db.from("projects")
      .select("id, title, prompt, created_at, updated_at, code")
      .eq("user_id", userId).is("deleted_at", null)
      .order("updated_at", { ascending: false }).range(offset, offset + pageSize - 1);
    if (error) throw error;
    for (const row of data ?? []) candidates.push({
      id: row.id,
      title: row.title,
      prompt: row.prompt,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      code: row.code,
    });
    if (!data || data.length < pageSize) break;
  }
  return candidates;
}

export async function loadSafeAccountSettings(userId: string): Promise<Record<string, unknown> | null> {
  if (!userId) return null;
  const { data, error } = await db.from("user_settings")
    .select("generation_settings, app_preferences, updated_at")
    .eq("user_id", userId).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const sanitize = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(sanitize);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>)
      .filter(([key]) => !/(key|secret|token|credential|password)/i.test(key))
      .map(([key, item]) => [key, sanitize(item)]));
  };
  return {
    generation: sanitize(data.generation_settings),
    preferences: sanitize(data.app_preferences),
    updatedAt: data.updated_at,
  };
}

export function formatUserMemoryContext(memories: UserMemory[], maxChars = 3000): string {
  const lines = memories.slice(0, 30).map((memory) => `- ${memory.category}/${memory.memory_key}: ${memory.memory_value} (confidence ${memory.confidence.toFixed(2)})`);
  let result = "User preferences and confirmed long-term memories (correct or disregard outdated items when asked):";
  for (const line of lines) {
    if (result.length + line.length + 1 > Math.max(300, Math.min(maxChars, 6000))) break;
    result += `\n${line}`;
  }
  return result;
}

export function selectRelevantUserMemories(query: string, memories: UserMemory[], limit = 8): UserMemory[] {
  const queryTerms = new Set(query.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []);
  return memories.map((memory) => {
    const text = `${memory.category} ${memory.memory_key} ${memory.memory_value}`.toLowerCase();
    const score = [...queryTerms].reduce((sum, term) => sum + (text.includes(term) ? 1 : 0), 0) * memory.confidence;
    const alwaysRelevant = memory.category === "communication" || memory.memory_key === "response_language";
    return { memory, score: score + (alwaysRelevant ? 0.75 : 0) };
  }).filter(({ memory, score }) => score > 0 || memory.category === "communication")
    .sort((a, b) => b.score - a.score || b.memory.updated_at.localeCompare(a.memory.updated_at))
    .slice(0, Math.max(1, Math.min(limit, 20)))
    .map(({ memory }) => memory);
}

export function formatProjectKnowledgeContext(knowledge: ProjectKnowledge | null): string {
  if (!knowledge) return "No indexed project knowledge is available; use current saved project data as the source of truth.";
  const stale = knowledge.index_status !== "ready" || knowledge.indexed_project_updated_at !== knowledge.project_updated_at;
  return [
    `Saved project knowledge (${stale ? "stale; confirm against current project files" : "current index"}):`,
    knowledge.summary,
    JSON.stringify(knowledge.inventory).slice(0, 5000),
  ].filter(Boolean).join("\n");
}
