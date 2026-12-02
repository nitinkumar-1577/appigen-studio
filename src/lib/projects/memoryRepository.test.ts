import { beforeEach, describe, expect, it, vi } from "vitest";

const { queryTrace, fixtures, rpc } = vi.hoisted(() => ({
  queryTrace: [] as Array<{ table: string; method: string; args: unknown[] }>,
  fixtures: {} as Record<string, unknown[]>,
  rpc: vi.fn(),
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
      builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: fixtures[table] ?? [], error: null }).then(resolve);
      return builder;
    },
    rpc,
  },
}));

import { deleteUserMemory, loadOwnedProjectCandidates, loadSafeAccountSettings, loadUserMemories } from "./memoryRepository";

describe("memory repository account ownership", () => {
  beforeEach(() => {
    queryTrace.length = 0;
    Object.keys(fixtures).forEach((key) => delete fixtures[key]);
    rpc.mockReset();
  });

  it("restricts user-memory retrieval to the authenticated account id", async () => {
    fixtures.appigen_user_memories = [{ id: "m1", user_id: "user-a", category: "preference", memory_key: "language", memory_value: "Hinglish", confidence: 1, status: "active", source_refs: [], last_confirmed_at: null, created_at: "", updated_at: "" }];
    const rows = await loadUserMemories("user-a");
    expect(rows).toHaveLength(1);
    expect(queryTrace).toContainEqual({ table: "appigen_user_memories", method: "eq", args: ["user_id", "user-a"] });
    expect(queryTrace).toContainEqual({ table: "appigen_user_memories", method: "eq", args: ["status", "active"] });
  });

  it("restricts project inventory to the account owner and excludes deleted projects", async () => {
    fixtures.projects = [{ id: "p1", title: "Owned", prompt: "", code: "", created_at: "", updated_at: "" }];
    const rows = await loadOwnedProjectCandidates("user-a");
    expect(rows[0].id).toBe("p1");
    expect(queryTrace).toContainEqual({ table: "projects", method: "eq", args: ["user_id", "user-a"] });
    expect(queryTrace).toContainEqual({ table: "projects", method: "is", args: ["deleted_at", null] });
  });

  it("deletes a memory only when both the memory id and owner id match", async () => {
    fixtures.appigen_user_memories = [{ id: "m1" }];
    await deleteUserMemory("user-a", "m1");
    expect(queryTrace).toContainEqual({ table: "appigen_user_memories", method: "eq", args: ["user_id", "user-a"] });
    expect(queryTrace).toContainEqual({ table: "appigen_user_memories", method: "eq", args: ["id", "m1"] });
  });

  it("removes nested credential fields from settings context", async () => {
    fixtures.user_settings = [{ user_id: "user-a", generation_settings: { provider: "groq", model: "model-x", api_key: "secret", nested: { access_token: "secret" } }, app_preferences: { theme: "dark" }, updated_at: "2026-12-02" }];
    const result = await loadSafeAccountSettings("user-a");
    const serialized = JSON.stringify(result);
    expect(serialized).toContain("groq");
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("api_key");
    expect(serialized).not.toContain("access_token");
  });
});
