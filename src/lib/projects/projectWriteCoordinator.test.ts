import { describe, expect, it } from "vitest";
import {
  mergeProjectMessages,
  ProjectRevisionConflictError,
  ProjectUnavailableError,
  reconcileProjectWrite,
  serializeProjectWrite,
} from "./projectWriteCoordinator";

const row = {
  title: "Dashboard",
  prompt: "Add totals",
  code: "base source",
  messages: [
    { role: "user" as const, content: "Question", timestamp: 1 },
  ],
};

describe("project write coordination", () => {
  it("serializes overlapping same-project saves so both changes survive", async () => {
    const saved: string[] = [];
    let activeWrites = 0;
    let maxActiveWrites = 0;

    const write = (value: string) =>
      serializeProjectWrite("project-a", async () => {
        activeWrites += 1;
        maxActiveWrites = Math.max(maxActiveWrites, activeWrites);
        await new Promise((resolve) => setTimeout(resolve, 5));
        saved.push(value);
        activeWrites -= 1;
      });

    await Promise.all([write("autosave"), write("chat response")]);

    expect(maxActiveWrites).toBe(1);
    expect(saved).toEqual(["autosave", "chat response"]);
  });

  it("merges chat saves with an autosave without dropping or duplicating messages", () => {
    const merged = mergeProjectMessages(
      [
        ...row.messages,
        { role: "assistant", content: "First answer", timestamp: 2 },
      ],
      [
        ...row.messages,
        { role: "assistant", content: "First answer", timestamp: 2 },
        { role: "user", content: "Second question", timestamp: 3 },
        { role: "assistant", content: "Second answer", timestamp: 4 },
      ],
    );

    expect(merged.map(({ content }) => content)).toEqual([
      "Question",
      "First answer",
      "Second question",
      "Second answer",
    ]);
  });

  it("keeps a generated code update when the competing chat save used the same base", () => {
    expect(
      reconcileProjectWrite({
        current: {
          ...row,
          code: "generated source",
          messages: [
            ...row.messages,
            { role: "user", content: "Add totals", timestamp: 2 },
          ],
        },
        incoming: {
          ...row,
          code: "base source",
          messages: [
            ...row.messages,
            { role: "assistant", content: "Here is the answer", timestamp: 3 },
          ],
        },
        baseCode: "base source",
      }),
    ).toMatchObject({
      code: "generated source",
      messages: [
        { content: "Question" },
        { content: "Add totals" },
        { content: "Here is the answer" },
      ],
    });
  });

  it("accepts a build update over an intervening messages-only save", () => {
    expect(
      reconcileProjectWrite({
        current: row,
        incoming: { ...row, code: "generated source" },
        baseCode: "base source",
      }).code,
    ).toBe("generated source");
  });

  it("rejects stale code when a different session changed the project source", () => {
    expect(() =>
      reconcileProjectWrite({
        current: { ...row, code: "another session source" },
        incoming: { ...row, code: "stale editor source" },
        baseCode: "base source",
      }),
    ).toThrow(ProjectRevisionConflictError);
  });

  it("does not mistake deleted and missing projects for revision conflicts", () => {
    expect(new ProjectUnavailableError("deleted").message).toContain("deleted");
    expect(new ProjectUnavailableError("not-found").message).toContain("could not be found");
  });
});
