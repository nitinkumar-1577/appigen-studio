import { afterEach, describe, expect, it } from "vitest";
import {
  clearLocalVersions,
  clearProjectChangeRecords,
  clearProjectMemory,
  deleteLocalVersion,
  discardProjectDraft,
  preparePromptHistoryBranch,
  readLocalVersionsForProject,
  readProjectChangeRecords,
  readProjectDraft,
  readProjectMemory,
  readWorkspaceNavigation,
  writeLocalVersion,
  writeProjectChangeRecord,
  writeProjectDraft,
  writeProjectMemory,
  writeWorkspaceNavigation,
} from "./projectStorage";

describe("project draft persistence", () => {
  afterEach(() => localStorage.clear());

  it("restores the saved project id and generated code", () => {
    writeProjectDraft({
      projectId: "project-123",
      ownerId: "user-123",
      title: "Tasks",
      prompt: "Add filters",
      code: "export default function App() {}",
      messages: [],
      versions: [],
      updatedAt: 42,
    });

    describe("prompt edit and regeneration history", () => {
      const messages = [
        { role: "user" as const, content: "Build a school app", timestamp: 10 },
        { role: "assistant" as const, content: "The school app is ready", timestamp: 11 },
        { role: "user" as const, content: "Add teacher login", timestamp: 12 },
        { role: "assistant" as const, content: "Teacher login added", timestamp: 13 },
      ];

      it("keeps earlier context and preserves the edited conversation branch", () => {
        const branch = preparePromptHistoryBranch(messages, {
          type: "edit",
          targetTimestamp: 12,
        });

        expect(branch?.conversationMessages).toEqual(messages.slice(0, 2));
        expect(branch?.forceConversationOnly).toBe(false);
        expect(branch?.preservedMessages).toEqual([
          ...messages.slice(0, 2),
          { ...messages[2], superseded: true },
          { ...messages[3], superseded: true },
        ]);
      });

      it("regenerates from the associated prompt without including its old answer", () => {
        const branch = preparePromptHistoryBranch(messages, {
          type: "regenerate",
          targetTimestamp: 13,
        });

        expect(branch?.conversationMessages).toEqual(messages.slice(0, 2));
        expect(branch?.forceConversationOnly).toBe(true);
        expect(branch?.preservedMessages.slice(2).every((message) => message.superseded)).toBe(true);
      });

      it("rejects stale message actions instead of using unrelated context", () => {
        expect(preparePromptHistoryBranch(messages, {
          type: "edit",
          targetTimestamp: 999,
        })).toBeNull();
      });
    });

    expect(readProjectDraft()?.projectId).toBe("project-123");
    expect(readProjectDraft()?.ownerId).toBe("user-123");
    expect(readProjectDraft()?.code).toBe("export default function App() {}");
  });

  it("removes a draft when the owner discards it", () => {
    writeProjectDraft({
      projectId: null,
      title: "Untitled Project",
      prompt: "A draft",
      code: null,
      messages: [],
      versions: [],
      updatedAt: 42,
    });
    discardProjectDraft();
    expect(readProjectDraft()).toBeNull();
  });

  it("restores and clears local version history by project", () => {
    const version = {
      id: "version-123",
      code: "export default function App() { return null; }",
      prompt: "Add a header",
      createdAt: 43,
    };
    writeLocalVersion("local:current", version);

    expect(readLocalVersionsForProject("local:current")).toEqual([version]);
    clearLocalVersions("local:current");
    expect(readLocalVersionsForProject("local:current")).toEqual([]);
  });

  it("deletes only the selected local version", () => {
    const first = { id: "version-1", code: "one", prompt: "First", createdAt: 1 };
    const second = { id: "version-2", code: "two", prompt: "Second", createdAt: 2 };
    writeLocalVersion("local:current", first);
    writeLocalVersion("local:current", second);

    deleteLocalVersion("local:current", first.id);

    expect(readLocalVersionsForProject("local:current")).toEqual([second]);
  });
    it("persists and clears guest build recovery checkpoints", () => {
    const recovery = {
      prompt: "Build a portfolio website",
      completedPaths: ["src/App.tsx", "src/styles.css"],
      buildFiles: [
        {
          path: "src/App.tsx",
          purpose: "Main application",
          status: "completed",
          attempts: 1,
        },
      ],
      buildTimeline: ["Completed src/App.tsx"],
      currentStage: "Paused",
    };

    writeProjectDraft({
      projectId: null,
      title: "Portfolio",
      prompt: recovery.prompt,
      code: "export default function App() {}",
      messages: [],
      versions: [],
      buildRecovery: recovery,
      updatedAt: 100,
    });

    expect(readProjectDraft()?.buildRecovery).toEqual(recovery);

    const savedDraft = readProjectDraft();
    if (!savedDraft) throw new Error("Draft was not saved");

    writeProjectDraft({
      ...savedDraft,
      buildRecovery: null,
      updatedAt: 101,
    });

    expect(readProjectDraft()?.buildRecovery).toBeNull();
    expect(readProjectDraft()?.code).toBe("export default function App() {}");
  });
});
  it("stores and isolates project memory and change records by project key", () => {
    writeProjectMemory("p1", { projectId: "p1", projectKey: "p1", title: "A", architectureSummary: "a", keyModules: [], decisions: [], requirements: ["req"], changeHistory: [], conflicts: [], clarifications: [], updatedAt: 1 });
    writeProjectMemory("p2", { projectId: "p2", projectKey: "p2", title: "B", architectureSummary: "b", keyModules: [], decisions: [], requirements: ["other"], changeHistory: [], conflicts: [], clarifications: [], updatedAt: 2 });
    expect(readProjectMemory("p1")?.requirements).toEqual(["req"]);
    expect(readProjectMemory("p2")?.requirements).toEqual(["other"]);
    writeProjectChangeRecord("p1", { id: "c1", projectKey: "p1", prompt: "x", reason: "edit", at: 1, changedPaths: ["src/App.tsx"], addedPaths: [], removedPaths: [], unchangedCount: 0, files: [], summary: "Changes: modified 1" });
    expect(readProjectChangeRecords("p1")[0]?.id).toBe("c1");
    expect(readProjectChangeRecords("p2")).toEqual([]);
    clearProjectMemory("p1");
    clearProjectChangeRecords("p1");
    expect(readProjectMemory("p1")).toBeNull();
    expect(readProjectChangeRecords("p1")).toEqual([]);
  });

describe("legacy project memory persistence", () => {
  afterEach(() => localStorage.clear());

  it("normalizes legacy local memory while preserving valid history", () => {
    localStorage.setItem("appigen.project-memory.v1", JSON.stringify({
      "legacy-project": {
        projectId: "legacy-project",
        projectKey: "legacy-project",
        title: "Legacy project",
        updatedAt: 50,
        requirements: ["Keep the dashboard"],
        decisions: [{ id: "d1", summary: "Use tabs", files: ["src/App.tsx"], prompt: "Add tabs", at: 40 }],
        changeHistory: [{ prompt: "Add dashboard", summary: "Created dashboard", changed: ["src/App.tsx"], at: 45 }],
      },
    }));

    const memory = readProjectMemory("legacy-project");

    expect(memory).toMatchObject({
      title: "Legacy project",
      updatedAt: 50,
      requirements: ["Keep the dashboard"],
      conflicts: [],
      clarifications: [],
      keyModules: [],
    });
    expect(memory?.decisions[0]?.summary).toBe("Use tabs");
    expect(memory?.changeHistory[0]?.summary).toBe("Created dashboard");
  });
});

describe("workspace navigation persistence", () => {
  afterEach(() => localStorage.clear());

  it("restores the selected saved project and prior Studio project for its owner", () => {
    writeWorkspaceNavigation({
      userId: "user-a",
      page: "apps",
      selectedProjectId: "saved-project",
      studioProjectId: "studio-project",
    });

    expect(readWorkspaceNavigation("user-a")).toEqual({
      userId: "user-a",
      page: "apps",
      selectedProjectId: "saved-project",
      studioProjectId: "studio-project",
    });
    expect(readWorkspaceNavigation("user-b")).toBeNull();
  });

  it("ignores malformed navigation instead of restoring an invalid project id", () => {
    localStorage.setItem(
      "appigen.workspace-navigation.v1",
      JSON.stringify({
        userId: "user-a",
        page: "apps",
        selectedProjectId: { id: "unexpected" },
        studioProjectId: null,
      }),
    );

    expect(readWorkspaceNavigation("user-a")).toBeNull();
  });
});
