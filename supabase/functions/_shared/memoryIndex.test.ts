import { describe, expect, it } from "vitest";
import { buildProjectInventory, extractExplicitPreferences, normalizeIndexedMessages, summarizeConversation } from "./memoryIndex";

describe("AppiGen memory indexing", () => {
  it("indexes long conversation input without replacing or mutating source messages", () => {
    const messages = Array.from({ length: 1200 }, (_, index) => ({ role: index % 2 ? "assistant" : "user", content: `Original message ${index}`, timestamp: index + 1 }));
    const normalized = normalizeIndexedMessages(messages);
    expect(normalized).toHaveLength(1200);
    expect(normalized[0].content).toBe("Original message 0");
    expect(normalized[0].syntheticId).toBe(true);
    expect(normalized.at(-1)?.content).toBe("Original message 1199");
    expect(messages).toHaveLength(1200);
  });

  it("retains exact source message references while filtering UI-only activity", () => {
    const normalized = normalizeIndexedMessages([
      { role: "user", content: "Keep the dark theme", timestamp: 1000 },
      { role: "assistant", content: "Build stage started", kind: "activity", timestamp: 2000 },
      { role: "assistant", content: "Use dark theme as requested", timestamp: 3000 },
      { role: "user", content: "Actually use light theme", timestamp: 4000, superseded: true },
    ]);
    expect(normalized.map((message) => message.content)).toEqual(["Keep the dark theme", "Use dark theme as requested"]);
    expect(normalized[0].id).toBe("1970-01-01T00:00:01.000Z:1");
  });

  it("summarizes decisions and unresolved questions with message references", () => {
    const messages = normalizeIndexedMessages([
      { id: "user-msg-1", role: "user", content: "Use a compact layout for this project", timestamp: "2026-12-01T12:00:00Z" },
      { id: "user-msg-2", role: "user", content: "Should the dashboard include exports?", timestamp: "2026-12-01T12:01:00Z" },
      { id: "assistant-msg", role: "assistant", content: "Yes, I can add exports.", timestamp: "2026-12-01T12:02:00Z" },
    ]);
    const summary = summarizeConversation(messages);
    expect(summary.decisions[0].sourceMessageId).toBe("user-msg-1");
    expect(summary.unresolved[0].sourceMessageId).toBe("user-msg-2");
  expect(messages[0].syntheticId).toBe(false);
    expect(summary.sourceMessageCount).toBe(3);
  });

  it("extracts only explicit low-risk response and UI preferences", () => {
    const messages = normalizeIndexedMessages([
      { id: "pref-1", role: "user", content: "Please respond in Hinglish", timestamp: 1 },
      { id: "pref-2", role: "user", content: "I prefer compact layout", timestamp: 2 },
      { id: "private-1", role: "user", content: "My password is abc123", timestamp: 3 },
    ]);
    expect(extractExplicitPreferences(messages)).toEqual([
      { category: "communication", key: "response_language", value: "hinglish", sourceMessageId: "pref-1", confidence: 0.98 },
      { category: "preference", key: "compact_layout", value: "compact layout", sourceMessageId: "pref-2", confidence: 0.92 },
    ]);
  });
  it("extracts explicit Hindi and Hinglish response preferences", () => {
    const messages = normalizeIndexedMessages([
      { id: "hi-1", role: "user", content: "Mujhe Hindi me jawab dena", timestamp: 1 },
      { id: "hi-2", role: "user", content: "Hinglish me baat karo", timestamp: 2 },
      { id: "hi-3", role: "user", content: "Roman Hindi mein reply karna", timestamp: 3 },
      { id: "hi-4", role: "assistant", content: "Theek hai", timestamp: 4 },
    ]);

    expect(extractExplicitPreferences(messages)).toEqual([
      { category: "communication", key: "response_language", value: "hindi", sourceMessageId: "hi-1", confidence: 0.98 },
      { category: "communication", key: "response_language", value: "hinglish", sourceMessageId: "hi-2", confidence: 0.98 },
      { category: "communication", key: "response_language", value: "roman hindi", sourceMessageId: "hi-3", confidence: 0.98 },
    ]);
  });
  it("builds project inventory from saved files, routes, components, forms, and state", () => {
    const result = buildProjectInventory({
      title: "Book shop",
      prompt: "Online bookstore with browse and detail pages",
      updatedAt: "2026-12-02T10:00:00Z",
      code: "",
      files: {
        "src/App.tsx": "import { Route } from 'react-router-dom'; export default function App(){ return <Route path='/books/:id' element={<BookDetail/>}/> }",
        "src/pages/BookDetail.tsx": "export function BookDetail(){ const [saved,setSaved]=useState(false); return <form><button>Save</button></form> }",
        "src/styles.css": "body { color: #111 }",
      },
    });
    expect(result.inventory.fileCount).toBe(3);
    expect(result.inventory.routes).toContain("/books/:id");
    expect(result.inventory.components).toContain("BookDetail");
    expect(result.inventory.interactions).toEqual(expect.arrayContaining(["forms", "buttons", "client state"]));
    expect(result.inventory.styleFiles).toContain("src/styles.css");
    expect(result.summary).toContain("Online bookstore");
  });

  it("does not invent routes or features from the project title alone", () => {
    const result = buildProjectInventory({ title: "School app", prompt: "A school", code: "export default function App(){ return <main/> }", updatedAt: "2026-12-02" });
    expect(result.inventory.routes).toEqual([]);
    expect(result.inventory.interactions).toEqual([]);
    expect(result.summary).toContain("no explicit route registrations detected");
  });
});
