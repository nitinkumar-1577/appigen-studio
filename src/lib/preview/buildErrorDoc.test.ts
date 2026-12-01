import { describe, expect, it } from "vitest";
import { buildErrorDoc } from "./buildErrorDoc";

describe("build error preview", () => {
  it("renders escaped error details without the Tailwind CDN", () => {
    const doc = buildErrorDoc("<script>bad</script>", "<script>failed</script>");

    expect(doc).not.toContain("cdn.tailwindcss.com");
    expect(doc).toContain("&lt;script>failed&lt;/script>");
    expect(doc).toContain("&lt;script>bad&lt;/script>");
  });
});
