import { describe, expect, it } from "vitest";
import { createInitialStudioState, getValidationSummary, removePromptConversationBlocks, resolveProjectTitle } from "./Index";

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
  it("keeps a draggable divider between chat and preview panels", async () => {
    const { render, screen } = await import("@testing-library/react");
    const { ResizableHandle, ResizablePanel, ResizablePanelGroup } = await import("@/components/ui/resizable");
    render(
      <ResizablePanelGroup direction="horizontal" autoSaveId="appigen-studio-split">
        <ResizablePanel defaultSize={30} minSize={22} maxSize={40}><div>Chat</div></ResizablePanel>
        <ResizableHandle withHandle />
        <ResizablePanel defaultSize={70} minSize={50}><div>Preview</div></ResizablePanel>
      </ResizablePanelGroup>,
    );
    expect(screen.getByText("Chat")).toBeInTheDocument();
    expect(screen.getByText("Preview")).toBeInTheDocument();
    expect(screen.getByRole("separator")).toBeInTheDocument();
  });
});
