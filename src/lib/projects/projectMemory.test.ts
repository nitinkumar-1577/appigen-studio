import { describe, expect, it } from "vitest";
import { detectConflicts, deriveRequirements, emptyProjectMemory, formatMemoryForPrompt, normalizeProjectMemory, updateProjectMemory } from "./projectMemory";

describe("project memory", () => {
  it("derives project-scoped requirements from user messages", () => {
    const reqs = deriveRequirements([
      { role: "user", content: "Build a notes app with folders", timestamp: 1 },
      { role: "assistant", content: "ok", timestamp: 2 },
      { role: "user", content: "Add dark mode and remember preference", timestamp: 3 },
    ]);
    expect(reqs).toEqual(["Build a notes app with folders", "Add dark mode and remember preference"]);
  });

  it("detects conflicts and clarification needs for risky follow-ups", () => {
    const memory = updateProjectMemory({
      existing: { ...emptyProjectMemory("proj-a", "proj-a"), changeHistory: [{ at: 1, prompt: "Add login", summary: "added auth", changed: ["src/App.tsx"] }], decisions: [] },
      projectKey: "proj-a",
      projectId: "proj-a",
      understanding: null,
      messages: [{ role: "user", content: "Add login", timestamp: 1 }],
      prompt: "remove authentication",
      changedFiles: ["src/App.tsx"],
      changeSummary: "added auth",
    });
    expect(memory.conflicts.join(" ")).toMatch(/authentication/i);
    const revert = detectConflicts("revert the previous change", emptyProjectMemory("proj-b", "proj-b"));
    expect(revert.clarifications.length).toBeGreaterThan(0);
  });

  it("keeps memory scoped to its project key and formats prompt context", () => {
    const existing = emptyProjectMemory("proj-a", "proj-a");
    existing.requirements = ["Keep sidebar"];
    const updated = updateProjectMemory({
      existing,
      projectKey: "proj-b",
      projectId: "proj-b",
      understanding: { projectId: "proj-b", fileCount: 1, files: [], entryPoints: ["src/App.tsx"], keyModules: ["src/App.tsx"], dependencyGraph: {}, reverseDependencyGraph: {}, areas: { frontend:["src/App.tsx"], state:[], domain:[], styling:[], routing:[], data:[], api:[], backend:[], auth:[], config:[], test:[], other:[] }, routes: [], components: [], hooks: [], contexts: [], utils: [], styles: [], apis: [], dataFiles: [], architectureSummary: "1 files" },
      messages: [{ role: "user", content: "Add search", timestamp: 1 }],
      prompt: "Add search",
    });
    expect(updated.projectKey).toBe("proj-b");
    expect(updated.requirements).toEqual(["Add search"]);
    expect(updated.requirements).not.toContain("Keep sidebar");
    const text = formatMemoryForPrompt(updated, null);
    expect(text).toContain("project-scoped");
    expect(text).toContain("Add search");
  });

  it("normalizes legacy memory with missing arrays and keeps valid fields", () => {
    const normalized = normalizeProjectMemory({
      projectId: "proj-legacy",
      projectKey: "proj-legacy",
      title: "Legacy app",
      updatedAt: 12,
      architectureSummary: "Existing architecture",
      keyModules: ["src/App.tsx"],
      requirements: ["Keep search"],
      decisions: [{
        id: "decision-1",
        summary: "Keep the router",
        files: ["src/router.tsx"],
        prompt: "Preserve routing",
        at: 11,
      }],
    });

    expect(normalized).toMatchObject({
      projectId: "proj-legacy",
      projectKey: "proj-legacy",
      title: "Legacy app",
      updatedAt: 12,
      architectureSummary: "Existing architecture",
      keyModules: ["src/App.tsx"],
      requirements: ["Keep search"],
      conflicts: [],
      clarifications: [],
      changeHistory: [],
    });
    expect(normalized.decisions[0]).toEqual({
      id: "decision-1",
      summary: "Keep the router",
      files: ["src/router.tsx"],
      prompt: "Preserve routing",
      at: 11,
    });
  });

  it("repairs malformed nested entries without dropping valid history", () => {
    const normalized = normalizeProjectMemory({
      projectKey: "proj-legacy",
      updatedAt: 20,
      changeHistory: [
        { at: 10, prompt: "Add login", summary: "Added auth", changed: ["src/Auth.tsx"] },
        { at: "bad", prompt: null, summary: 5, changed: ["src/App.tsx", null] },
        null,
      ],
      decisions: [
        { id: "decision-valid", summary: "Keep auth", files: ["src/Auth.tsx"], prompt: "Add auth", at: 9 },
        { id: 4, summary: null, files: "bad", prompt: {}, at: Infinity },
      ],
    });

    expect(normalized.changeHistory).toEqual([
      { at: 10, prompt: "Add login", summary: "Added auth", changed: ["src/Auth.tsx"] },
      { at: 20, prompt: "", summary: "", changed: ["src/App.tsx"] },
    ]);
    expect(normalized.decisions[0]).toEqual({
      id: "decision-valid",
      summary: "Keep auth",
      files: ["src/Auth.tsx"],
      prompt: "Add auth",
      at: 9,
    });
    expect(normalized.decisions[1]).toMatchObject({
      id: "",
      summary: "",
      files: [],
      prompt: "",
      at: 20,
    });
  });

  it("preserves valid existing requirements and history when update input is empty", () => {
    const existing = {
      projectId: "proj-keep",
      projectKey: "proj-keep",
      title: "Keep",
      updatedAt: 20,
      architectureSummary: "Existing architecture",
      keyModules: ["src/App.tsx"],
      requirements: ["Keep existing requirements"],
      decisions: [{
        id: "decision-keep",
        summary: "Keep the navigation",
        files: ["src/App.tsx"],
        prompt: "Preserve navigation",
        at: 15,
      }],
      changeHistory: [{
        at: 16,
        prompt: "Add navigation",
        summary: "Navigation added",
        changed: ["src/App.tsx"],
      }],
      conflicts: [],
      clarifications: [],
    };

    const updated = updateProjectMemory({
      existing,
      projectKey: "proj-keep",
      projectId: "proj-keep",
      understanding: null,
      messages: [],
      prompt: "Continue the project",
    });

    expect(updated.requirements).toEqual(["Keep existing requirements"]);
    expect(updated.decisions).toEqual(existing.decisions);
    expect(updated.changeHistory).toEqual(existing.changeHistory);
    expect(updated.architectureSummary).toBe("Existing architecture");
    expect(updated.keyModules).toEqual(["src/App.tsx"]);
  });

  it("safely updates and formats incomplete memory for new builds and existing-project edits", () => {
    const legacy = {
      projectKey: "proj-edit",
      requirements: null,
      decisions: [{ summary: "Keep the current layout" }],
      changeHistory: [{ prompt: "Previous request" }],
    };

    const freshBuildMemory = updateProjectMemory({
      existing: null,
      projectKey: "proj-new",
      projectId: null,
      understanding: null,
      messages: [{ role: "user", content: "Build a task tracker", timestamp: 1 }],
      prompt: "Build a task tracker",
    });
    const editedMemory = updateProjectMemory({
      existing: legacy,
      projectKey: "proj-edit",
      projectId: "proj-edit",
      understanding: null,
      messages: [{ role: "user", content: "Keep the current layout", timestamp: 2 }],
      prompt: "Change the page title",
      changedFiles: ["src/App.tsx"],
      changeSummary: "Updated the page title",
    });

    expect(freshBuildMemory.requirements).toEqual(["Build a task tracker"]);
    expect(editedMemory.decisions[0]?.summary).toBe("Keep the current layout");
    expect(editedMemory.changeHistory[0]?.prompt).toBe("Previous request");
    expect(editedMemory.changeHistory[1]?.summary).toBe("Updated the page title");
    expect(() => detectConflicts("replace the layout", legacy)).not.toThrow();
    expect(() => formatMemoryForPrompt(legacy, null)).not.toThrow();
    expect(formatMemoryForPrompt(legacy, null)).toContain("Keep the current layout");
  });
});
