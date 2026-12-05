
import { beforeEach, describe, expect, it, vi } from "vitest";
const { queryTrace, fixtures, rpc, semanticSearch, indexPending } = vi.hoisted(() => ({
  queryTrace: [] as Array<{ table: string; method: string; args: unknown[] }>,
  fixtures: {} as Record<string, unknown[]>,
  rpc: vi.fn(),
  semanticSearch: vi.fn(),
  indexPending: vi.fn().mockResolvedValue(0),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (table: string) => {
      const builder: Record<string, unknown> = {};
      for (const method of ["select", "eq", "is", "order", "limit", "range", "update", "delete"]) {
        builder[method] = (...args: unknown[]) => {
          queryTrace.push({ table, method, args });
          return builder;
        };
      }
      builder.maybeSingle = async () => ({ data: fixtures[table]?.[0] ?? null, error: null });
      builder.then = (resolve: (value: unknown) => unknown) =>
        Promise.resolve({ data: fixtures[table] ?? [], error: null }).then(resolve);
      return builder;
    },
    rpc,
  },
}));

vi.mock("./semanticMemory", () => ({
  indexPendingSemanticMemoryMessages: indexPending,
  searchSemanticHistoricalMessages: semanticSearch,
}));

import {
  deleteUserMemory,
  loadOwnedProjectCandidates,
  loadProductKnowledge,
  loadSafeAccountSettings,
  loadUserMemories,
  searchHistoricalMessages,
} from "./memoryRepository";
describe("memory repository account ownership", () => {
  beforeEach(() => {
    queryTrace.length = 0;
    Object.keys(fixtures).forEach((key) => delete fixtures[key]);
    rpc.mockReset();
    semanticSearch.mockReset();
    indexPending.mockReset();
    indexPending.mockResolvedValue(0);
    it("ranks relevant product knowledge before applying the result limit", async () => {
  fixtures.appigen_product_knowledge = [
    {
      id: "recent-1",
      content: "Unrelated recent release notes",
      verified_at: "2026-12-05",
      is_active: true,
    },
    {
      id: "relevant-1",
      content: "AppiGen memory architecture and retrieval",
      verified_at: "2026-11-20",
      is_active: true,
    },
  ];

  const results = await loadProductKnowledge("memory", 1);

  expect(results).toHaveLength(1);
  expect(results[0].id).toBe("relevant-1");
});
  });

  it("restricts user-memory retrieval to the authenticated account id", async () => {
    fixtures.appigen_user_memories = [{
      id: "m1", user_id: "user-a", category: "preference",
      memory_key: "language", memory_value: "Hinglish", confidence: 1,
      status: "active", source_refs: [], last_confirmed_at: null,
      created_at: "", updated_at: "",
    }];
    const rows = await loadUserMemories("user-a");
    expect(rows).toHaveLength(1);
    expect(queryTrace).toContainEqual({
      table: "appigen_user_memories", method: "eq", args: ["user_id", "user-a"],
    });
    expect(queryTrace).toContainEqual({
      table: "appigen_user_memories", method: "eq", args: ["status", "active"],
    });
  });

  it("restricts project inventory to the account owner and excludes deleted projects", async () => {
    fixtures.projects = [{
      id: "p1", title: "Owned", prompt: "", code: "", created_at: "", updated_at: "",
    }];
    const rows = await loadOwnedProjectCandidates("user-a");
    expect(rows[0].id).toBe("p1");
    expect(queryTrace).toContainEqual({
      table: "projects", method: "eq", args: ["user_id", "user-a"],
    });
    expect(queryTrace).toContainEqual({
      table: "projects", method: "is", args: ["deleted_at", null],
    });
  });

  it("deletes a memory only when both the memory id and owner id match", async () => {
    fixtures.appigen_user_memories = [{ id: "m1" }];
    await deleteUserMemory("user-a", "m1");
    expect(queryTrace).toContainEqual({
      table: "appigen_user_memories", method: "eq", args: ["user_id", "user-a"],
    });
    expect(queryTrace).toContainEqual({
      table: "appigen_user_memories", method: "eq", args: ["id", "m1"],
    });
  });

  it("removes nested credential fields from settings context", async () => {
    fixtures.user_settings = [{
      user_id: "user-a",
      generation_settings: {
        provider: "groq", model: "model-x", api_key: "secret",
        nested: { access_token: "secret" },
      },
      app_preferences: { theme: "dark" },
      updated_at: "2026-12-02",
    }];
    const result = await loadSafeAccountSettings("user-a");
    const serialized = JSON.stringify(result);
    expect(serialized).toContain("groq");
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("api_key");
    expect(serialized).not.toContain("access_token");
  });

  it("merges keyword and semantic results without duplicate message ids", async () => {
    rpc.mockResolvedValue({
      data: [{
        id: "message-1", project_id: "project-1",
        conversation_key: "chat-1", role: "user",
        content: "keyword match",
        message_timestamp: "2026-12-01T10:00:00Z",
        source_message_id: "source-1", relevance: 0.6,
      }],
      error: null,
    });

    semanticSearch.mockResolvedValue([
      {
        id: "message-1", projectId: "project-1",
        conversationKey: "chat-1", role: "user",
        content: "semantic duplicate",
        timestamp: "2026-12-01T10:00:00Z",
        sourceMessageId: "source-1", relevance: 0.9,
      },
      {
        id: "message-2", projectId: "project-2",
        conversationKey: "chat-2", role: "assistant",
        content: "meaning match",
        timestamp: "2026-12-01T11:00:00Z",
        sourceMessageId: "source-2", relevance: 0.8,
      },
    ]);

    const results = await searchHistoricalMessages("user-a", "same meaning", null, 8);

    expect(semanticSearch).toHaveBeenCalledWith("user-a", "same meaning", null, 8);
    expect(results).toHaveLength(2);
    expect(results.find((item) => item.id === "message-1")?.relevance).toBe(0.9);
    expect(results.find((item) => item.id === "message-2")?.content).toBe("meaning match");
  });

  it("keeps keyword results when semantic search fails", async () => {
    rpc.mockResolvedValue({
      data: [{
        id: "keyword-1", project_id: null,
        conversation_key: "chat-1", role: "user",
        content: "keyword fallback",
        message_timestamp: "2026-12-01T10:00:00Z",
        source_message_id: "source-1", relevance: 0.7,
      }],
      error: null,
    });

    semanticSearch.mockRejectedValue(new Error("model download failed"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);

    const results = await searchHistoricalMessages("user-a", "older discussion");

    expect(results.map((item) => item.id)).toEqual(["keyword-1"]);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("still reports a keyword-search database error", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: new Error("database unavailable"),
    });

    await expect(
      searchHistoricalMessages("user-a", "older discussion"),
    ).rejects.toThrow("database unavailable");

    expect(semanticSearch).not.toHaveBeenCalled();
  });
});
