import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const edgeDependencyFiles = [
  "implementationPlan.ts",
  "projectMemory.ts",
  "projectUnderstanding.ts",
  "changeTracking.ts",
  "projectStorage.ts",
  "buildWorkflow.ts",
  "conversationActivity.ts",
];

describe("Deno-compatible project planner imports", () => {
  it("keeps the Edge Function dependency graph on explicit local TypeScript imports", () => {
    for (const filename of edgeDependencyFiles) {
      const source = readFileSync(resolve(process.cwd(), "src/lib/projects", filename), "utf8");
      expect(source, filename).not.toMatch(/from\s+["']@\//);
      const localImports = [...source.matchAll(/(?:from\s*|import\s*)["'](\.{1,2}\/[^"']+)["']/g)].map((match) => match[1]);
      for (const specifier of localImports) expect(specifier, `${filename}: ${specifier}`).toMatch(/\.ts$/);
    }

    const planner = readFileSync(resolve(process.cwd(), "src/lib/projects/implementationPlan.ts"), "utf8");
    expect(planner).toContain('from "./pageArchitecture.ts"');
  });
    it("keeps memory worker imports connected to the shared TypeScript policies", () => {
    const worker = readFileSync(
      resolve(process.cwd(), "supabase/functions/appigen-memory-worker/index.ts"),
      "utf8",
    );

    expect(worker).toContain('from "../_shared/memoryIndex.ts"');
    expect(worker).toContain('from "../_shared/memoryJobPolicy.ts"');
    expect(worker).toContain("shouldRetryMemoryJob(job.attempts, job.max_attempts)");
    expect(worker).toContain("formatMemoryJobError(error)");
      expect(worker).toContain("classifyMemoryJobFailureResult,");
expect(worker).toContain("classifyMemoryJobFailureResult(failed, failError)");
expect(worker).toContain('failureResult === "rpc_error"');
expect(worker).toContain('failureResult === "lease_lost"');
    const policy = readFileSync(
      resolve(process.cwd(), "supabase/functions/_shared/memoryJobPolicy.ts"),
      "utf8",
    );

    expect(policy).toContain("export function shouldRetryMemoryJob");
    expect(policy).toContain("export function formatMemoryJobError");
      expect(policy).toContain("export function classifyMemoryJobFailureResult");
  });
    it("preserves all memory worker routes and lease-fenced job handling", () => {
    const worker = readFileSync(
      resolve(process.cwd(), "supabase/functions/appigen-memory-worker/index.ts"),
      "utf8",
    );

    for (const jobType of [
      "index_project",
      "index_conversation",
      "summarize_conversation",
      "extract_user_memories",
      "refresh_product_knowledge",
    ]) {
      expect(worker).toContain(`jobType === "${jobType}"`);
    }

    expect(worker).toContain("Product knowledge refresh jobs must be system-owned.");
    expect(worker).toContain("eq(\"user_id\", userId)");
    expect(worker).toContain("claim_appigen_memory_job");
    expect(worker).toContain("complete_appigen_memory_job");
    expect(worker).toContain("fail_appigen_memory_job");
    expect(worker).toContain("p_lease_token: leaseToken");
  });
});
