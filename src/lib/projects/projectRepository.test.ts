import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearProjectVersions,
  deleteProject,
  enqueueBuildJob,
  ActiveBuildConflictError,
  loadMostRecentProject,
  loadProjects,
  loadProject,
  loadProjectMemory,
  loadStudioSession,
  acceptRemoteStudioSession,
  isNewerStudioSession,
  persistProject,
  saveStudioSession,
  saveProjectMemory,
  subscribeToBuildJob,
  subscribeToStudioSession,
  StudioSessionConflictError,
} from "./projectRepository";
const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: mocks.from,
    channel: mocks.channel,
    removeChannel: mocks.removeChannel,
  },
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

const studioSession = {
  user_id: "studio-session-test-user",
  project_id: null,
  title: "Untitled Project",
  prompt: "",
  messages: [],
  active_build_job_id: null,
  updated_at: "2026-01-02T00:00:00.000Z",
};

const createQuery = (result: { data?: unknown; error: unknown }) => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    order: vi.fn(),
    limit: vi.fn(),
    single: vi.fn(),
    maybeSingle: vi.fn(),
    in: vi.fn(),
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
  query.in.mockReturnValue(query);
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

  it("reuses a matching active build after a cross-tab uniqueness conflict", async () => {
    const requestPayload = {
      prompt: "Add a chart",
      code: "export default function App() { return null; }",
      existingProject: true,
      provider: "groq",
      model: "model-a",
      intent: "edit",
      system: "Keep the existing app",
      temperature: 0.2,
      topP: 0.9,
    };
    const activeJob = {
      id: "job-active",
      user_id: "user-a",
      project_id: "project-a",
      status: "queued",
      request_payload: requestPayload,
      created_at: "2026-01-02T00:00:00.000Z",
    };
    const insertConflict = createQuery({
      data: null,
      error: { code: "23505", message: "active job already exists" },
    });
    const activeQuery = createQuery({ data: activeJob, error: null });
    mocks.from.mockReturnValueOnce(insertConflict).mockReturnValueOnce(activeQuery);

    await expect(
      enqueueBuildJob({
        userId: "user-a",
        projectId: "project-a",
        requestPayload,
      }),
    ).resolves.toEqual(activeJob);

    const mismatchedInsert = createQuery({
      data: null,
      error: { code: "23505", message: "active job already exists" },
    });
    const mismatchedActiveQuery = createQuery({ data: activeJob, error: null });
    mocks.from
      .mockReturnValueOnce(mismatchedInsert)
      .mockReturnValueOnce(mismatchedActiveQuery);
    await expect(
      enqueueBuildJob({
        userId: "user-a",
        projectId: "project-a",
        requestPayload: { ...requestPayload, prompt: "Change the footer" },
      }),
    ).rejects.toBeInstanceOf(ActiveBuildConflictError);
  });

  it("uses an atomic updated_at compare-and-swap for Studio session writes", async () => {
    const userId = "studio-session-insert-update-user";
    const inserted = { ...studioSession, user_id: userId };
    const insertQuery = createQuery({ data: inserted, error: null });
    const updated = {
      ...inserted,
      prompt: "Build a dashboard",
      updated_at: "2026-01-03T00:00:00.000Z",
    };
    const updateQuery = createQuery({ data: updated, error: null });
    mocks.from.mockReturnValueOnce(insertQuery).mockReturnValueOnce(updateQuery);

    await saveStudioSession({
      userId,
      projectId: null,
      title: "Untitled Project",
      prompt: "",
      messages: [],
      activeBuildJobId: null,
    });
    await saveStudioSession({
      userId,
      projectId: null,
      title: "Untitled Project",
      prompt: "Build a dashboard",
      messages: [],
      activeBuildJobId: null,
    });

    expect(insertQuery.insert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: userId }),
    );
    expect(insertQuery.upsert).not.toHaveBeenCalled();
    expect(updateQuery.update).toHaveBeenCalledWith(
      expect.objectContaining({ prompt: "Build a dashboard" }),
    );
    expect(updateQuery.eq).toHaveBeenCalledWith(
      "updated_at",
      inserted.updated_at,
    );
  });

  it("merges concurrent Studio messages and rejects conflicting workspace edits", async () => {
    const userId = "studio-session-concurrent-user";
    const base = { ...studioSession, user_id: userId };
    const loadQuery = createQuery({ data: base, error: null });
    const staleWriteQuery = createQuery({ data: null, error: null });
    const remoteMessage = {
      role: "user" as const,
      content: "Remote request",
      timestamp: 200,
    };
    const remote = {
      ...base,
      messages: [remoteMessage],
      updated_at: "2026-01-03T00:00:00.000Z",
    };
    const latestQuery = createQuery({ data: remote, error: null });
    const merged = {
      ...remote,
      messages: [
        remoteMessage,
        { role: "user" as const, content: "Local request", timestamp: 300 },
      ],
      updated_at: "2026-01-04T00:00:00.000Z",
    };
    const retryQuery = createQuery({ data: merged, error: null });
    mocks.from
      .mockReturnValueOnce(loadQuery)
      .mockReturnValueOnce(staleWriteQuery)
      .mockReturnValueOnce(latestQuery)
      .mockReturnValueOnce(retryQuery);

    await loadStudioSession(userId);
    await saveStudioSession({
      userId,
      projectId: null,
      title: base.title,
      prompt: base.prompt,
      messages: [
        { role: "user", content: "Local request", timestamp: 300 },
      ],
      activeBuildJobId: null,
    });

    expect(retryQuery.update).toHaveBeenCalledWith(
      expect.objectContaining({
        messages: [remoteMessage, { role: "user", content: "Local request", timestamp: 300 }],
      }),
    );

    const conflictUser = "studio-session-conflict-user";
    const conflictBase = { ...studioSession, user_id: conflictUser };
    const conflictLoad = createQuery({ data: conflictBase, error: null });
    const conflictWrite = createQuery({ data: null, error: null });
    const conflictLatest = createQuery({
      data: {
        ...conflictBase,
        title: "Remote title",
        updated_at: "2026-01-05T00:00:00.000Z",
      },
      error: null,
    });
    mocks.from
      .mockReturnValueOnce(conflictLoad)
      .mockReturnValueOnce(conflictWrite)
      .mockReturnValueOnce(conflictLatest);

    await loadStudioSession(conflictUser);
    await expect(
      saveStudioSession({
        userId: conflictUser,
        projectId: null,
        title: "Local title",
        prompt: "",
        messages: [],
        activeBuildJobId: null,
      }),
    ).rejects.toBeInstanceOf(StudioSessionConflictError);
  });

  it("ignores stale Studio revisions and refreshes the canonical row after reconnect", async () => {
    const userId = "studio-session-reconnect-user";
    const newer = {
      ...studioSession,
      user_id: userId,
      updated_at: "2026-01-03T00:00:00.000Z",
    };
    const older = {
      ...newer,
      updated_at: "2026-01-02T00:00:00.000Z",
    };
    acceptRemoteStudioSession(userId, newer);
    expect(isNewerStudioSession(userId, older)).toBe(false);

    let statusListener: ((status: string) => void) | undefined;
    const channel = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((listener: (status: string) => void) => {
        statusListener = listener;
        return channel;
      }),
    };
    mocks.channel.mockReturnValue(channel);
    mocks.from.mockReturnValueOnce(
      createQuery({ data: newer, error: null }),
    );
    const onChange = vi.fn();

    const unsubscribe = subscribeToStudioSession(userId, onChange);
    statusListener?.("SUBSCRIBED");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(newer));
    unsubscribe();

    expect(mocks.removeChannel).toHaveBeenCalledWith(channel);
  });

  it("keeps build progress monotonic across duplicate, stale, and reconnect events", async () => {
    const userId = "build-revision-user";
    const projectId = "build-revision-project";
    const running = {
      id: "build-revision-job",
      user_id: userId,
      project_id: projectId,
      status: "running",
      updated_at: "2026-01-02T00:00:00.000Z",
    };
    const completed = {
      ...running,
      status: "completed",
      updated_at: "2026-01-02T00:00:02.000Z",
    };
    const stale = {
      ...running,
      status: "running",
      updated_at: "2026-01-02T00:00:01.000Z",
    };
    let changeListener:
      | ((payload: { new: unknown }) => void)
      | undefined;
    let statusListener: ((status: string) => void) | undefined;
    const channel = {
      on: vi.fn(
        (
          _event: string,
          _filter: unknown,
          listener: (payload: { new: unknown }) => void,
        ) => {
        changeListener = listener;
        return channel;
        },
      ),
      subscribe: vi.fn((listener?: (status: string) => void) => {
        statusListener = listener;
        return channel;
      }),
    };
    mocks.channel.mockReturnValue(channel);
    const query = createQuery({ data: completed, error: null });
    mocks.from.mockReturnValueOnce(query);
    const onChange = vi.fn();

    const unsubscribe = subscribeToBuildJob(projectId, userId, onChange);
    changeListener?.({ new: running });
    changeListener?.({ new: completed });
    changeListener?.({ new: stale });

    expect(onChange.mock.calls.map(([job]) => job.status)).toEqual([
      "running",
      "completed",
      "completed",
    ]);

    statusListener?.("SUBSCRIBED");
    await vi.waitFor(() =>
      expect(onChange.mock.calls.at(-1)?.[0].status).toBe("completed"),
    );
    expect(query.eq).toHaveBeenCalledWith("project_id", projectId);
    expect(query.eq).toHaveBeenCalledWith("user_id", userId);

    unsubscribe();
    expect(mocks.removeChannel).toHaveBeenCalledWith(channel);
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

  it("uses the saved generated files when the code column contains a placeholder scaffold", async () => {
    const stored = {
      ...project,
      code: `// FILE: src/App.tsx\nexport default function App() { return <main>Describe an app and build it to see your preview here.</main>; }`,
      files: {
        "src/App.tsx": "export default function App() { return <main>Bookstore home</main>; }",
        "src/styles.css": "main { color: navy; }",
      },
    };
    const query = createQuery({ data: stored, error: null });
    mocks.from.mockReturnValue(query);

    const loaded = await loadProject("project-a", "user-a");

    expect(loaded.code).toContain("Bookstore home");
    expect(loaded.code).toContain("// FILE: src/styles.css");
    expect(loaded.code).not.toContain("Describe an app and build it to see your preview here");
  });

  it("does not replace valid generated code with a placeholder file map", async () => {
    const stored = {
      ...project,
      code: "export default function App() { return <main>Bookstore home</main>; }",
      files: {
        "src/App.tsx": "export default function App() { return <main>Describe an app and build it to see your preview here.</main>; }",
      },
    };
    const query = createQuery({ data: stored, error: null });
    mocks.from.mockReturnValue(query);

    const loaded = await loadProject("project-a", "user-a");

    expect(loaded.code).toContain("Bookstore home");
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
