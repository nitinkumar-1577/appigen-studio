import { describe, expect, it } from "vitest";
import { createInitialStudioState, getValidationSummary, removePromptConversationBlocks, requiresClarification, resolveProjectTitle, resolveSplitDrop, shouldAutoHideSidebar, shouldShowSavedProjectBackButton } from "./Index";
import { hasGeneratedAppSource, hasMeaningfulStudioWork, initialMobileTabForSavedProject, resolveWorkspacePreviewState } from "@/lib/projects/workspaceState";
import { getWorkspaceCreateId, resolveStoredSplitRatio, shouldMountMyAppsPage, shouldRestoreActiveBuild } from "@/lib/projects/workspaceNavigation";
import { shouldAppendPromptToActiveBuild } from "@/lib/projects/buildWorkflow";

describe("Index startup state", () => {
  it("starts every fresh Studio session as a clean Untitled Project", () => {
    expect(createInitialStudioState()).toEqual({
      prompt: "",
      title: "Untitled Project",
      code: null,
      projectId: null,
      messages: [],
      versions: [],
      mobileTab: "chat",
    });
  });

  it("does not treat an empty Untitled workspace as meaningful work", () => {
    expect(hasMeaningfulStudioWork({
      prompt: "",
      code: null,
      messages: [],
    })).toBe(false);
    expect(hasMeaningfulStudioWork({
      prompt: "",
      code: "const App = () => { return ( <div> <h1>Hello, World!</h1> </div> ); }; export default App;",
      messages: [],
    })).toBe(false);
  });

  it("preserves conversation, prompt, generated code, and active builds", () => {
    expect(hasMeaningfulStudioWork({
      prompt: "",
      code: null,
      messages: [{ role: "assistant", content: "A previous answer", timestamp: 1 }],
    })).toBe(true);
    expect(hasMeaningfulStudioWork({
      prompt: "Build a dashboard",
      code: null,
      messages: [],
    })).toBe(true);
    expect(hasMeaningfulStudioWork({
      prompt: "",
      code: "export default function App() { return <main />; }",
      messages: [],
    })).toBe(true);
    expect(hasMeaningfulStudioWork({
      prompt: "",
      code: null,
      messages: [],
      hasActiveBuild: true,
    })).toBe(true);
  });

  it("does not show a preview for the saved default build-instruction scaffold", () => {
    expect(hasGeneratedAppSource(`export default function App() {
      return <main><p>Describe an app and build it to see your preview here.</p></main>;
    }`)).toBe(false);
    expect(hasGeneratedAppSource("export default function App() { return <main>Generated app</main>; }")).toBe(true);
  });
});

describe("saved project preview restoration", () => {
  const bookstoreCode = "// FILE: src/App.tsx\nexport default function App() { return <main>Bookstore</main>; }";
  const anotherProjectCode = "// FILE: src/App.tsx\nexport default function App() { return <main>Travel planner</main>; }";

  it("opens a saved project's generated preview without an active build", () => {
    expect(resolveWorkspacePreviewState({ code: bookstoreCode, isGenerating: false })).toMatchObject({
      showPreview: true,
      previewCode: bookstoreCode,
    });
    expect(initialMobileTabForSavedProject(bookstoreCode, false)).toBe("preview");
  });

  it("keeps preview/progress visible for a saved project with an active build", () => {
    expect(resolveWorkspacePreviewState({ code: bookstoreCode, isGenerating: true }).showPreview).toBe(true);
    expect(initialMobileTabForSavedProject(bookstoreCode, true)).toBe("preview");
  });

  it("keeps the preview hidden for empty and default starter projects", () => {
    const empty = resolveWorkspacePreviewState({ code: null, isGenerating: false });
    const starterCode = `export default function App() {
      return <main><p>Describe an app and build it to see your preview here.</p></main>;
    }`;

    expect(empty.showPreview).toBe(false);
    expect(initialMobileTabForSavedProject(null, false)).toBe("chat");
    expect(resolveWorkspacePreviewState({ code: starterCode, isGenerating: false }).showPreview).toBe(false);
    expect(initialMobileTabForSavedProject(starterCode, false)).toBe("chat");
  });

  it("hides the previous project's preview during a switch and then uses only the newly selected code", () => {
    const duringSwitch = resolveWorkspacePreviewState({
      code: bookstoreCode,
      isGenerating: false,
      openingSavedProjectId: "project-travel",
    });
    const afterSwitch = resolveWorkspacePreviewState({ code: anotherProjectCode, isGenerating: false });

    expect(duringSwitch.showPreview).toBe(false);
    expect(duringSwitch.previewCode).toBeNull();
    expect(afterSwitch.showPreview).toBe(true);
    expect(afterSwitch.previewCode).toBe(anotherProjectCode);
    expect(afterSwitch.previewCode).not.toContain("Bookstore");
  });

  it("automatically selects Preview on mobile for generated saved projects", () => {
    expect(initialMobileTabForSavedProject(bookstoreCode, false)).toBe("preview");
  });
});

describe("Index review status messaging", () => {
  it("explains that AI review was skipped while local validation passed", () => {
    const message = getValidationSummary(true, 2);

    expect(message).toContain("AI review was skipped to save tokens");
    expect(message).toContain("local project validation passed");
    expect(message).not.toContain("Review complete");
  });

  it("keeps the completed-review message for first builds", () => {
    expect(getValidationSummary(false, 1)).toContain("Review complete");
  });

  it("removes complete conversation blocks for the selected prompt", () => {
    const messages = [
      { role: "user" as const, content: "Build the first app", timestamp: 1 },
      { role: "assistant" as const, content: "First app ready", timestamp: 2 },
      { role: "user" as const, content: "Add a chart", timestamp: 3 },
      { role: "assistant" as const, content: "Chart added", timestamp: 4 },
      { role: "user" as const, content: "Add a chart", timestamp: 5 },
    ];

    expect(removePromptConversationBlocks(messages, "Add a chart")).toEqual([
      messages[0],
      messages[1],
    ]);
  });
});

describe("AI project title", () => {
  it("uses the AI plan title for new projects and keeps manual names for edits", () => {
    expect(resolveProjectTitle({ editMode: false, planTitle: "Expense Tracker", fallback: "Fallback Title", currentTitle: "Untitled Project" })).toBe("Expense Tracker");
    expect(resolveProjectTitle({ editMode: false, fallback: "Fallback Title", currentTitle: "Untitled Project" })).toBe("Fallback Title");
    expect(resolveProjectTitle({ editMode: true, planTitle: "Ignored", fallback: "Fallback Title", currentTitle: "My Renamed App" })).toBe("My Renamed App");
    expect(resolveProjectTitle({ editMode: true, fallback: "Fallback Title", currentTitle: "Untitled Project" })).toBe("Fallback Title");
  });
});

describe("studio split divider", () => {
  it("defaults new layouts to a 40/60 chat and preview split without overriding saved ratios", () => {
    expect(resolveStoredSplitRatio(null)).toBe(40);
    expect(resolveStoredSplitRatio("35")).toBe(35);
    expect(resolveStoredSplitRatio("invalid")).toBe(40);
  });

  it("keeps a draggable divider between chat and preview panels", async () => {
    const { render, screen } = await import("@testing-library/react");
    const { ResizableHandle, ResizablePanel, ResizablePanelGroup } = await import("@/components/ui/resizable");
    const chatSize = resolveStoredSplitRatio(null);
    render(
      <ResizablePanelGroup direction="horizontal" autoSaveId="appigen-studio-split">
        <ResizablePanel defaultSize={chatSize} minSize={20} maxSize={45}><div>Chat</div></ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={100 - chatSize} minSize={55}><div>Preview</div></ResizablePanel>
      </ResizablePanelGroup>,
    );
    expect(screen.getByText("Chat")).toBeInTheDocument();
    expect(screen.getByText("Preview")).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });
});

describe("divider full-panel control", () => {
  it("collapses the preview when the divider is dragged to the far right", () => {
    expect(resolveSplitDrop([98, 2], [30, 70], 30)).toEqual([100, 0]);
  });

  it("collapses the chat when the divider is dragged to the far left", () => {
    expect(resolveSplitDrop([2, 98], [30, 70], 30)).toEqual([0, 100]);
  });

  it("keeps a normal drag position and clamps it to safe bounds", () => {
    expect(resolveSplitDrop([40, 60], [30, 70], 30)).toEqual([40, 60]);
    expect(resolveSplitDrop([60, 40], [30, 70], 30)).toEqual([45, 55]);
  });

  it("restores the last proportion when expanding a collapsed panel", () => {
    expect(resolveSplitDrop([80, 20], [0, 100], 38)).toEqual([38, 62]);
    expect(resolveSplitDrop([20, 80], [100, 0], 24)).toEqual([24, 76]);
  });
});

describe("sidebar auto-hide rules", () => {
  it("keeps the sidebar visible during conversation, questions and planning", () => {
    expect(shouldAutoHideSidebar(false, false)).toBe(false);
    expect(shouldAutoHideSidebar(false, true)).toBe(false);
  });

  it("collapses the sidebar only when a real build or edit starts", () => {
    expect(shouldAutoHideSidebar(true, false)).toBe(true);
    expect(shouldAutoHideSidebar(true, true)).toBe(false);
  });
});

describe("saved project navigation", () => {
  it("shows the return button only while viewing the saved project in My Apps", () => {
    expect(shouldShowSavedProjectBackButton("apps", true)).toBe(true);
    expect(shouldShowSavedProjectBackButton("studio", true)).toBe(false);
    expect(shouldShowSavedProjectBackButton("apps", false)).toBe(false);
  });

  it("mounts My Apps only when the My Apps list is the active workspace", () => {
    expect(shouldMountMyAppsPage("apps", false)).toBe(true);
    expect(shouldMountMyAppsPage("apps", true)).toBe(false);
    expect(shouldMountMyAppsPage("studio", false)).toBe(false);
  });
});

describe("workspace save identity", () => {
  it("reuses one create id for concurrent snapshots of the same unsaved workspace", () => {
    const ids = new Map<string, string>();
    const createId = () => "project-a";

    expect(getWorkspaceCreateId(ids, "workspace-a", createId)).toBe("project-a");
    expect(getWorkspaceCreateId(ids, "workspace-a", () => "duplicate-project")).toBe("project-a");
    expect(getWorkspaceCreateId(ids, "workspace-b", () => "project-b")).toBe("project-b");
  });
});

describe("active build prompt routing", () => {
  it("only appends build requests to an active job for the current project", () => {
    expect(shouldAppendPromptToActiveBuild(false, "project-a", "project-a")).toBe(true);
    expect(shouldAppendPromptToActiveBuild(false, null, "project-a")).toBe(false);
    expect(shouldAppendPromptToActiveBuild(false, "project-a", "project-b")).toBe(false);
    expect(shouldAppendPromptToActiveBuild(true, "project-a", "project-a")).toBe(false);
  });

  it("restores only the account's active job when the current project context differs", () => {
    const job = {
      id: "job-a",
      user_id: "user-a",
      project_id: "project-a",
      status: "running",
    } as const;
    const context = {
      userId: "user-a",
      activeJobId: "job-a",
      currentProjectId: null,
      isSavedProjectOpen: false,
    };

    expect(shouldRestoreActiveBuild(job, context)).toBe(true);
    expect(shouldRestoreActiveBuild(job, { ...context, activeJobId: "job-b" })).toBe(false);
    expect(shouldRestoreActiveBuild(job, { ...context, currentProjectId: "project-a" })).toBe(false);
    expect(shouldRestoreActiveBuild(job, { ...context, isSavedProjectOpen: true })).toBe(false);
    expect(shouldRestoreActiveBuild(job, { ...context, userId: "user-b" })).toBe(false);
  });
});

describe("vague prompt gating", () => {
  it("asks for detail before building a brand new app from a placeholder prompt", () => {
    expect(requiresClarification("bnao isko", false)).toBe(true);
    expect(requiresClarification("design karo", false)).toBe(true);
  });

  it("lets concrete new-app prompts and edits proceed", () => {
    expect(requiresClarification("Mere liye ek expense tracker banao", false)).toBe(false);
    expect(requiresClarification("Isko professional banao", true)).toBe(false);
  });
});
