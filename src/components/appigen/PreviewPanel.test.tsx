import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PreviewPanel } from "./PreviewPanel";

vi.mock("@monaco-editor/react", () => ({
  default: ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (
    <textarea aria-label="source editor" value={value} onChange={(event) => onChange(event.target.value)} />
  ),
}));

describe("PreviewPanel", () => {
  it("opens versions and restores/deletes through the versions area", () => {
    const onDeleteVersion = vi.fn();
    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code=""
        onCodeChange={vi.fn()}
        versions={[{ id: "version-1", code: "", prompt: "Build another app", createdAt: 0 }]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={onDeleteVersion}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Versions (1)" }));

    expect(screen.getByText("Build another app")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete version Build another app" }));
    expect(onDeleteVersion).toHaveBeenCalledWith(expect.objectContaining({ id: "version-1" }));
  });

  it("shows only preview, code, and versions tabs", () => {
    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code="export default function App(){ return <main>Hi</main>; }"
        baseCode=""
        onCodeChange={vi.fn()}
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );
    expect(screen.getByRole("button", { name: "Preview" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Code" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Versions (0)" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Changes/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Quality/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /History/i })).not.toBeInTheDocument();
  });

  it("enables the chat-panel control and invokes its toggle callback", () => {
    const onToggleChatPanel = vi.fn();
    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code="export default function App(){ return <main>Hi</main>; }"
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
        onToggleChatPanel={onToggleChatPanel}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Show or hide chat panel" }));

    expect(onToggleChatPanel).toHaveBeenCalledOnce();
  });

  it("enables ZIP download when a download handler is provided", () => {
    const onDownload = vi.fn();
    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code="export default function App(){ return <main>Hi</main>; }"
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
        onDownload={onDownload}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Download project ZIP" }));

    expect(onDownload).toHaveBeenCalledOnce();
  });

  it("shows generated app layers, including the app stylesheet, in Code view", () => {
    const code = `// FILE: src/App.tsx
import "./styles.css";
import HomePage from "./pages/HomePage";
export default function App() { return <HomePage />; }

// FILE: src/pages/HomePage.tsx
import MainView from "../components/MainView";
export default function HomePage() { return <MainView />; }

// FILE: src/components/MainView.tsx
export default function MainView() { return <main>Ready</main>; }

// FILE: src/styles.css
:root { --accent: #2563eb; }`;

    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code={code}
        onCodeChange={vi.fn()}
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Code" }));

    expect(screen.getByText("HomePage.tsx")).toBeInTheDocument();
    expect(screen.getByText("MainView.tsx")).toBeInTheDocument();
    expect(screen.getByText("styles.css")).toBeInTheDocument();
  });

  it("opens and saves an individual nested file without dropping sibling files", () => {
    const onCodeChange = vi.fn();
    const code = `// FILE: src/App.tsx
import "./styles.css";
export default function App() { return <Widget />; }

// FILE: src/components/Widget.tsx
export default function Widget() { return <main>Old</main>; }

// FILE: src/styles.css
main { color: red; }`;

    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code={code}
        onCodeChange={onCodeChange}
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Code" }));
    fireEvent.click(screen.getByRole("button", { name: "Widget.tsx" }));
    expect(screen.getByRole("textbox", { name: "source editor" })).toHaveValue(
      "export default function Widget() { return <main>Old</main>; }",
    );
    fireEvent.change(screen.getByRole("textbox", { name: "source editor" }), {
      target: { value: "export default function Widget() { return <main>New</main>; }" },
    });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));

    expect(onCodeChange).toHaveBeenCalledWith(expect.stringContaining("src/styles.css"));
    expect(onCodeChange).toHaveBeenCalledWith(expect.stringContaining("<main>New</main>"));
  });

  it("allows user-triggered file downloads from the sandboxed preview", () => {
    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code="export default function App() { return <main>Ready</main>; }"
        onCodeChange={vi.fn()}
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    const sandbox = screen.getByTitle("AppiGen Sandbox Preview").getAttribute("sandbox");
    expect(sandbox).toContain("allow-downloads");
    expect(sandbox).not.toContain("allow-same-origin");
  });

  it("shows the generated empty preview skeleton before the first build", () => {
    render(
      <PreviewPanel
        isBuilding={false}
        doc=""
        code={null}
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    expect(screen.getByText("AppiGen Generated")).toBeInTheDocument();
    expect(screen.getByText("Your generated app will appear here")).toBeInTheDocument();
  });

  it("shows a single preview without device controls", () => {
    render(
      <PreviewPanel
        isBuilding={false}
        doc="<main>Ready</main>"
        code="export default function App() { return <main>Ready</main>; }"
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    expect(screen.queryByRole("button", { name: "Desktop" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Tablet" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mobile" })).not.toBeInTheDocument();
    expect(screen.getByTitle("AppiGen Sandbox Preview")).toHaveClass("absolute", "inset-0", "h-full", "w-full");
    expect(screen.getAllByTitle("Reload preview")).toHaveLength(1);
  });
  it("remounts preview when document changes beyond the first 96 characters", () => {
    const prefix = `<!doctype html><html><body>${"x".repeat(120)}`;
    const firstDoc = `${prefix}A</body></html>`;
    const secondDoc = `${prefix}B</body></html>`;

    const props = {
      isBuilding: false,
      code: "export default function App() { return <main>Ready</main>; }",
      versions: [],
      onRestoreVersion: vi.fn(),
      onDeleteVersion: vi.fn(),
      onClearVersions: vi.fn(),
      onManualFix: vi.fn(),
      fixing: false,
    };

    const { rerender } = render(
      <PreviewPanel {...props} doc={firstDoc} />,
    );

    const previousFrame = screen.getByTitle("AppiGen Sandbox Preview");

    rerender(<PreviewPanel {...props} doc={secondDoc} />);

    expect(screen.getByTitle("AppiGen Sandbox Preview")).not.toBe(previousFrame);
  });

  it("shows Ready only after the current preview iframe reports ready", () => {
    render(
      <PreviewPanel
        isBuilding={false}
        doc="<html><body>Ready</body></html>"
        code="export default function App() { return <main>Ready</main>; }"
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent("Loading preview");

    const frame = screen.getByTitle<HTMLIFrameElement>("AppiGen Sandbox Preview");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: { __appigen: true, kind: "ready" },
          source: frame.contentWindow,
        }),
      );
    });

    expect(screen.getByRole("status")).toHaveTextContent("Ready");
  });

  it("shows preview runtime errors in the toolbar status", () => {
    render(
      <PreviewPanel
        isBuilding={false}
        doc="<html><body>App</body></html>"
        code="export default function App() { return <main>App</main>; }"
        versions={[]}
        onRestoreVersion={vi.fn()}
        onDeleteVersion={vi.fn()}
        onClearVersions={vi.fn()}
        onManualFix={vi.fn()}
        fixing={false}
      />,
    );

    const frame = screen.getByTitle<HTMLIFrameElement>("AppiGen Sandbox Preview");

    act(() => {
      window.dispatchEvent(
        new MessageEvent("message", {
          data: {
            __appigen: true,
            kind: "error",
            message: "Test preview error",
          },
          source: frame.contentWindow,
        }),
      );
    });

    expect(screen.getByRole("status")).toHaveTextContent("Preview error");
  });
});
