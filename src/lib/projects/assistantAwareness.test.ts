import { describe, expect, it } from "vitest";
import { APPIGEN_PRODUCT_CAPABILITIES, APPIGEN_PRODUCT_IDENTITY, classifyAssistantIntent, formatRecallContext, rankMemoryMessages, resolveProjectReference } from "./assistantAwareness";

describe("assistant awareness", () => {
  it.each([
    ["Tum kon ho?", "appigen_product_question"],
    ["AppiGen ko kisne develop kiya?", "appigen_product_question"],
    ["Maine kal kya pucha tha?", "conversation_recall"],
    ["What did you answer in our previous conversation?", "conversation_recall"],
    ["Mere app mein login system tha?", "project_question"],
    ["Meri API settings mein kaunsa provider configured hai?", "settings_question"],
    ["Python mein recursion samjhao", "programming_help"],
    ["Explain how React state works", "programming_help"],
    ["Add payment to this app", "project_modification"],
    ["Build a new booking application", "new_app_generation"],
    ["Hi, thanks!", "general_conversation"],
    ["What is the capital of Japan?", "general_knowledge"],
    ["I have an idea for a travel app", "ambiguous_request"],
  ] as const)("classifies %s", (prompt, expected) => {
    expect(classifyAssistantIntent(prompt)).toBe(expected);
  });

  it("asks which project when similar names have comparable evidence", () => {
    const projects = [
      { id: "older", title: "E-commerce Website", prompt: "Bookstore checkout", createdAt: "2026-11-25", updatedAt: "2026-11-25" },
      { id: "newer", title: "E-commerce Website", prompt: "Clothing store catalog", createdAt: "2026-11-30", updatedAt: "2026-11-30" },
    ];
    expect(resolveProjectReference("Tell me about my e-commerce website", projects)).toMatchObject({ status: "clarify", matches: [{ id: "older" }, { id: "newer" }] });
  });

  it("prefers a specific feature match and uses current project only as a tie-breaker", () => {
    const projects = [
      { id: "book", title: "E-commerce Website", prompt: "Online bookstore with book details and cart", createdAt: "2026-11-25", updatedAt: "2026-11-25" },
      { id: "clothes", title: "E-commerce Website", prompt: "Clothing shop with sizes", createdAt: "2026-11-30", updatedAt: "2026-11-30" },
    ];
    expect(resolveProjectReference("Which app has book details?", projects, "clothes").project?.id).toBe("book");
  });

  it("ranks and cites original historical messages without replacing them with summaries", () => {
    const relevant = { id: "m1", projectId: "p1", conversationKey: "p1", role: "user", content: "Use a blue color palette for the bookstore", timestamp: "2026-11-20T10:00:00Z", sourceMessageId: "source-1", relevance: 0.72 };
    const irrelevant = { ...relevant, id: "m2", content: "Add a student attendance report", sourceMessageId: "source-2", relevance: 0.2 };
    const ranked = rankMemoryMessages("What color did I request for the bookstore?", [irrelevant, relevant]);
    expect(ranked[0].sourceMessageId).toBe("source-1");
    expect(formatRecallContext(ranked)).toContain("Use a blue color palette for the bookstore");
    expect(formatRecallContext(ranked)).toContain("message source-1");
  });

  it("does not invent recall when no indexed original statement exists", () => {
    expect(formatRecallContext([])).toContain("No matching historical messages were found");
  });

  it("defines AppiGen identity and capability limits without exposing secrets", () => {
    expect(APPIGEN_PRODUCT_IDENTITY).toContain("AppiGen");
    expect(APPIGEN_PRODUCT_IDENTITY).toContain("NK Group");
    expect(APPIGEN_PRODUCT_IDENTITY).toContain("not ChatGPT");
    expect(APPIGEN_PRODUCT_CAPABILITIES).toContain("does not execute a full TypeScript or production build");
    expect(APPIGEN_PRODUCT_CAPABILITIES).toContain("secret values must never be returned");
  });
});
