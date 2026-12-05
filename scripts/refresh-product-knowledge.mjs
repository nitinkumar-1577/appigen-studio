
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

const PRODUCT_KEY = "appigen-core";

const SOURCE_PATHS = [
  "docs/appigen-product-knowledge.md",
  "src/lib/projects/assistantAwareness.ts",
  "src/lib/projects/memoryRepository.ts",
  "supabase/functions/Appigen/index.ts",
  "src/lib/projects/projectUnderstanding.ts",
  "src/lib/projects/projectMemory.ts",
  "src/lib/projects/pageArchitecture.ts",
];

async function main() {
  const root = process.cwd();
  const hash = createHash("sha256");
  const sourceContents = [];

  for (const relativePath of SOURCE_PATHS) {
    const absolutePath = resolve(root, relativePath);

    if (!absolutePath.startsWith(`${root}/`)) {
      throw new Error(`Invalid source path: ${relativePath}`);
    }

    const content = await readFile(absolutePath);

    hash.update(relativePath);
    hash.update("\0");
    hash.update(content);
    hash.update("\0");

    sourceContents.push({
      path: relativePath,
      bytes: content.length,
    });
  }

  const sourceHash = hash.digest("hex");
  const version = (
    process.env.GITHUB_SHA ||
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim()
  ).slice(0, 12);

  const document = await readFile(
    resolve(root, "docs/appigen-product-knowledge.md"),
    "utf8",
  );

  const content = [
    document.trim(),
    "",
    "## Snapshot verification metadata",
    `- Product: ${PRODUCT_KEY}`,
    `- Source version: ${version}`,
    `- SHA-256: ${sourceHash}`,
    "",
    "## Included repository sources",
    ...sourceContents.map((source) => `- ${source.path} (${source.bytes} bytes)`),
  ].join("\n");

  if (content.length > 200000) {
    throw new Error("Product knowledge snapshot exceeds the database limit.");
  }

  const supabaseUrl = process.env.SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey) {
    throw new Error("Required Supabase GitHub Actions secrets are missing.");
  }

  const response = await fetch(
    `${supabaseUrl.replace(/\/$/, "")}/rest/v1/rpc/enqueue_appigen_product_knowledge_refresh`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        p_idempotency_key: `${PRODUCT_KEY}:${version}`,
        p_payload: {
          product_key: PRODUCT_KEY,
          version,
          content,
          source_paths: SOURCE_PATHS,
          source_hash: sourceHash,
        },
      }),
    },
  );

  if (!response.ok) {
    const error = await response.text();
    throw new Error(`Product knowledge enqueue failed: ${error}`);
  }

  const jobId = await response.json();

  if (typeof jobId !== "string" || !jobId) {
    throw new Error("Supabase did not return a valid refresh job ID.");
  }

  console.log("Product knowledge refresh queued.");
  console.log(`Version: ${version}`);
  console.log(`Source hash: ${sourceHash}`);
  console.log(`Job ID: ${jobId}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
