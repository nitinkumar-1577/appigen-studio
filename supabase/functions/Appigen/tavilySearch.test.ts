import { describe, expect, it } from "vitest";
import { shouldSearchWeb } from "./tavilySearch";

describe("web search intent", () => {
  it("does not claim search activity for ordinary conversation or project prompts", () => {
    expect(shouldSearchWeb("API kya hoti h simple example se smjhao")).toBe(false);
    expect(shouldSearchWeb("Add a contact page to this project")).toBe(false);
    expect(shouldSearchWeb("Thanks, that looks good.")).toBe(false);
  });

  it("searches when the user explicitly requests current or online information", () => {
    expect(shouldSearchWeb("Search the web for the latest React release")).toBe(true);
    expect(shouldSearchWeb("Aaj ki latest news search karo")).toBe(true);
  });
});
