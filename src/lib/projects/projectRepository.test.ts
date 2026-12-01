import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProjectVersions,
  deleteProject,
  loadMostRecentProject,
  loadProjects,
  loadProject,
  loadProjectMemory,
  persistProject,
  saveProjectMemory,
} from "./projectRepository";
const mocks = vi.hoisted(() => ({
  from: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: mocks.from },
}));

const project = {
  id: "project-a",
  user_id: "user-a",
  title: "Private app",
  prompt: "Build a private app",
  code: "export default function App() { return null; }",
  files: {},
  messages: [],
  thumbnail: null,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
  deleted_at: null,
};

const createQuery = (result: { data?: unknown; error: unknown }) => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    single: vi.fn(),
    maybeSingle: vi.fn(),
    upsert: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    delete: vi.fn(),
    is: vi.fn(),
    then: (resolve: (value: typeof result) => unknown) => Promise.resolve(result).then(resolve),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.order.mockReturnValue(query);
  query.limit.mockReturnValue(query);
  query.upsert.mockReturnValue(query);
  query.insert.mockReturnValue(query);
  query.update.mockReturnValue(query);
  query.delete.mockReturnValue(query);
  query.is.mockReturnValue(query);
  query.single.mockResolvedValue(result);
  query.maybeSingle.mockResolvedValue(result);
  return query;
};

describe("project repository account ownership", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("only requests project summaries for the active account", async () => {
    const query = createQuery({ data: [project], error: null });
    mocks.from.mockReturnValue(query);

    const projects = await loadProjects("user-a");

    expect(projects).toEqual([project]);
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(projects.some((entry) => entry.user_id !== "user-a")).toBe(false);
  });

  it("loads the latest project through the active account scope", async () => {
    const summaryQuery = createQuery({ data: project, error: null });
    const detailQuery = createQuery({ data: project, error: null });
    mocks.from.mockReturnValueOnce(summaryQuery).mockReturnValueOnce(detailQuery);

    const loaded = await loadMostRecentProject("user-a");

    expect(loaded?.id).toBe("project-a");
    expect(summaryQuery.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(detailQuery.eq).toHaveBeenCalledWith("user_id", "user-a");
  });

  it("restores the complete stored file map when marker code is unavailable", async () => {
    const stored = {
      ...project,
      code: "export default function App() { return null; }",
      files: {
        "src/App.tsx": "export default function App() { return <Layout />; }",
        "src/components/Layout.tsx": "export default function Layout() { return null; }",
      },
    };
    const query = createQuery({ data: stored, error: null });
    mocks.from.mockReturnValue(query);

    const loaded = await loadProject("project-a", "user-a");

    expect(loaded.files["src/components/Layout.tsx"]).toContain("Layout");
    expect(loaded.code).toContain("// FILE: src/components/Layout.tsx");
  });

  it("rejects opening a project outside the active account scope", async () => {
    const query = createQuery({ data: null, error: new Error("Project not found") });
    mocks.from.mockReturnValue(query);

    await expect(loadProject("project-b", "user-a")).rejects.toThrow("Project not found");
    expect(query.eq).toHaveBeenCalledWith("id", "project-b");
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-a");
  });

  it("persists new projects with the active account owner", async () => {
    const query = createQuery({ data: { id: "project-new" }, error: null });
    mocks.from.mockReturnValue(query);

    const id = await persistProject({
      projectId: null,
      userId: "user-a",
      title: "New app",
      prompt: "Build an app",
      code: "export default function App() { return null; }",
      messages: [],
    });

    expect(id).toBe("project-new");
    expect(query.insert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: "user-a", title: "New app" }),
    );
  });

  it("retries a keyed project create without duplicating an already-created row", async () => {
    const insertQuery = createQuery({ data: null, error: new Error("duplicate key") });
    const existingQuery = createQuery({
      data: {
        id: "stable-project",
        title: "New app",
        prompt: "Build an app",
        code: "same",
        messages: [],
        deleted_at: null,
      },
      error: null,
    });
    mocks.from.mockReturnValueOnce(insertQuery).mockReturnValueOnce(existingQuery);

    await expect(persistProject({
      projectId: null,
      createId: "stable-project",
      userId: "user-a",
      title: "New app",
      prompt: "Build an app",
      code: "same",
      messages: [],
    })).resolves.toBe("stable-project");

    expect(insertQuery.insert).toHaveBeenCalledWith(
      expect.objectContaining({ id: "stable-project", user_id: "user-a" }),
    );
    expect(existingQuery.eq).toHaveBeenCalledWith("id", "stable-project");
    expect(existingQuery.eq).toHaveBeenCalledWith("user_id", "user-a");
  });

  it("soft-deletes only the active account's project", async () => {
    const query = createQuery({
      data: {
        id: "project-a",
        title: "Private app",
        updated_at: "2026-01-02T00:00:00Z",
        project_memory: {},
      },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await deleteProject("project-a", "user-a");

    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({ deleted_at: expect.any(String) }));
    expect(query.eq).toHaveBeenCalledWith("id", "project-a");
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
  });

  it("clears every version for the active project owner", async () => {
    const query = createQuery({ data: null, error: null });
    mocks.from.mockReturnValue(query);

    await clearProjectVersions("project-a", "user-a");

    expect(query.eq).toHaveBeenCalledWith("project_id", "project-a");
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-a");
  });

  it("treats a concurrent identical save as already successful", async () => {
    const staleQuery = createQuery({ data: null, error: null });
    const latestQuery = createQuery({
      data: { id: "project-a", title: "New app", prompt: "Build an app", code: "same", messages: [], deleted_at: null },
      error: null,
    });
    mocks.from.mockReturnValueOnce(staleQuery).mockReturnValueOnce(latestQuery);

    await expect(persistProject({
      projectId: "project-a",
      userId: "user-a",
      title: "New app",
      prompt: "Build an app",
      code: "same",
      messages: [],
      expectedUpdatedAt: "stale-revision",
    })).resolves.toBe("project-a");
    expect(latestQuery.maybeSingle).toHaveBeenCalled();
  });

  it("saves conversation messages without overwriting newer project fields", async () => {
    const existingMessage = {
      role: "user" as const,
      content: "Earlier prompt",
      timestamp: 100,
    };
    const incomingMessage = {
      role: "user" as const,
      content: "hi baby",
      timestamp: 200,
    };
    const currentProject = {
      ...project,
      title: "Current title",
      prompt: "Current prompt",
      code: "current code",
      messages: [existingMessage],
    };
    const query = createQuery({ data: currentProject, error: null });
    mocks.from.mockReturnValue(query);

    await expect(persistProject({
      projectId: "project-a",
      userId: "user-a",
      title: "Stale title",
      prompt: "Stale prompt",
      code: "stale code",
      messages: [existingMessage, incomingMessage],
      expectedUpdatedAt: "stale-revision",
      conversationOnly: true,
    })).resolves.toBe("project-a");

    expect(query.update).toHaveBeenCalledWith({
      messages: [existingMessage, incomingMessage],
      updated_at: expect.any(String),
    });
  });

    it("loads cloud memory only for the active project owner", async () => {
    const memory = {
      projectKey: "project-a",
      requirements: ["Keep sidebar"],
    };
    const query = createQuery({
      data: { project_memory: memory },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await expect(loadProjectMemory("project-a", "user-a")).resolves.toMatchObject({
      projectId: "project-a",
      projectKey: "project-a",
      requirements: ["Keep sidebar"],
      title: "Untitled Project",
      architectureSummary: "",
      keyModules: [],
      decisions: [],
      changeHistory: [],
      conflicts: [],
      clarifications: [],
    });

    expect(query.select).toHaveBeenCalledWith("project_memory");
    expect(query.eq).toHaveBeenCalledWith("id", "project-a");
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
  });

  it("saves cloud memory only for the active project owner", async () => {
    const memory = {
      projectKey: "project-a",
      requirements: ["Keep sidebar"],
    };
    const query = createQuery({
      data: {
        id: "project-a",
        title: "Private app",
        updated_at: "2026-01-02T00:00:00Z",
        project_memory: {},
      },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await expect(
      saveProjectMemory("project-a", "user-a", memory),
    ).resolves.toBeUndefined();

    expect(query.update).toHaveBeenCalledWith(expect.objectContaining({
      project_memory: expect.objectContaining({
        projectId: "project-a",
        projectKey: "project-a",
        requirements: ["Keep sidebar"],
        decisions: [],
        changeHistory: [],
      }),
      updated_at: expect.any(String),
    }));
    expect(query.eq).toHaveBeenCalledWith("id", "project-a");
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-a");
    expect(query.is).toHaveBeenCalledWith("deleted_at", null);
  });

  it("does not overwrite newer project memory from another session", async () => {
    const query = createQuery({
      data: {
        ...project,
        project_memory: {
          projectId: "project-a",
          projectKey: "project-a",
          title: "Private app",
          updatedAt: Date.now() + 60_000,
          requirements: ["Latest saved requirement"],
        },
      },
      error: null,
    });
    mocks.from.mockReturnValue(query);

    await expect(
      saveProjectMemory("project-a", "user-a", {
        projectId: "project-a",
        projectKey: "project-a",
        updatedAt: Date.now(),
        requirements: ["Stale requirement"],
      }),
    ).rejects.toThrow("newer conflicting changes");
    expect(query.update).not.toHaveBeenCalled();
  });
});
