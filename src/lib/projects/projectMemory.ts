import type { ChatMessage } from "./projectStorage.ts";
import type { ProjectUnderstanding } from "./projectUnderstanding.ts";
import { formatUnderstandingForPrompt, tokenizeIntent } from "./projectUnderstanding.ts";

export interface ArchitecturalDecision {
  id: string;
  summary: string;
  files: string[];
  prompt: string;
  at: number;
}

export interface ProjectMemory {
  projectId: string | null;
  projectKey: string;
  title?: string;
  architectureSummary: string;
  keyModules: string[];
  decisions: ArchitecturalDecision[];
  requirements: string[];
  changeHistory: Array<{ at: number; prompt: string; summary: string; changed: string[] }>;
  conflicts: string[];
  clarifications: string[];
  updatedAt: number;
}

type MemoryRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is MemoryRecord =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const safeString = (value: unknown, fallback = "") =>
  typeof value === "string" ? value : fallback;

const safeIdentifier = (value: unknown, fallback: string) =>
  typeof value === "string" && value.trim() ? value : fallback;

const safeStringArray = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];

const safeTimestamp = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : fallback;

export function normalizeProjectMemory(
  value: unknown,
  projectKey?: string,
  projectId?: string | null,
): ProjectMemory {
  const source = isRecord(value) ? value : {};
  const normalizedProjectKey = safeIdentifier(
    projectKey,
    safeIdentifier(source.projectKey, "unknown"),
  );
  const normalizedUpdatedAt = safeTimestamp(source.updatedAt, Date.now());
  const sourceProjectId = safeIdentifier(source.projectId, "") || null;
  const normalizedProjectId =
    projectId === undefined
      ? sourceProjectId
      : typeof projectId === "string" && projectId.trim()
        ? projectId
        : null;

  const changeHistory = Array.isArray(source.changeHistory)
    ? source.changeHistory.filter(isRecord).map((entry) => ({
        ...entry,
        at: safeTimestamp(entry.at, normalizedUpdatedAt),
        prompt: safeString(entry.prompt),
        summary: safeString(entry.summary),
        changed: safeStringArray(entry.changed),
      }))
    : [];
  const decisions = Array.isArray(source.decisions)
    ? source.decisions.filter(isRecord).map((entry) => ({
        ...entry,
        id: safeString(entry.id),
        summary: safeString(entry.summary),
        files: safeStringArray(entry.files),
        prompt: safeString(entry.prompt),
        at: safeTimestamp(entry.at, normalizedUpdatedAt),
      }))
    : [];

  return {
    ...source,
    projectId: normalizedProjectId,
    projectKey: normalizedProjectKey,
    title: safeString(source.title, "Untitled Project"),
    architectureSummary: safeString(source.architectureSummary),
    keyModules: safeStringArray(source.keyModules),
    decisions,
    requirements: safeStringArray(source.requirements),
    changeHistory,
    conflicts: safeStringArray(source.conflicts),
    clarifications: safeStringArray(source.clarifications),
    updatedAt: normalizedUpdatedAt,
  } as ProjectMemory;
}

export function emptyProjectMemory(projectKey: string, projectId: string | null = null): ProjectMemory {
  return { projectId, projectKey, architectureSummary: "", keyModules: [], decisions: [], requirements: [], changeHistory: [], conflicts: [], clarifications: [], updatedAt: Date.now() };
}

function uniq(items: string[]) { const s = new Set<string>(); const out: string[] = []; for (const i of items) { const t = i.trim(); if (!t || s.has(t.toLowerCase())) continue; s.add(t.toLowerCase()); out.push(t); } return out; }

export function deriveRequirements(messages: ChatMessage[], limit = 12): string[] {
  const reqs: string[] = [];
  for (const m of messages.filter((m) => m.role === "user")) {
    const text = m.content.trim();
    if (!text) continue;
    reqs.push(text.length > 180 ? `${text.slice(0, 177)}...` : text);
  }
  return uniq(reqs).slice(-limit);
}

export function detectConflicts(prompt: string, memory: unknown): { conflicts: string[]; clarifications: string[] } {
  const safeMemory = normalizeProjectMemory(memory);
  const text = prompt.toLowerCase();
  const conflicts: string[] = [];
  const clarifications: string[] = [];
  const recent = safeMemory.changeHistory.slice(-6).map((c) => c.prompt.toLowerCase()).join(" \n ");
  const decisions = safeMemory.decisions.slice(-8).map((d) => d.summary.toLowerCase()).join(" \n ");
  const corpus = `${recent}\n${decisions}\n${safeMemory.requirements.join("\n").toLowerCase()}`;
  const asksRevert = /revert|undo|go back|restore|previous (design|version|state)|roll ?back|remove (the )?(last|recent) change/.test(text);
  if (asksRevert && !safeMemory.changeHistory.length) clarifications.push("You asked to revert/restore, but no prior change history is available in this project's memory; specify which version or change to restore.");
  if (/remove (auth|login|authentication)/.test(text) && /auth|login|authentication/.test(corpus)) conflicts.push("New instruction may remove or replace previously requested authentication behavior.");
  if (/remove (dark mode|theme|styling)/.test(text) && /dark mode|theme|style/.test(corpus)) conflicts.push("New instruction may remove or replace previously established styling/theme behavior.");
  if (/replace .* with|change .* to .* instead|no longer|stop using/.test(text) && safeMemory.decisions.length) conflicts.push("New instruction may override an earlier architectural or product decision; existing behavior should be preserved unless explicitly replaced.");
  const tokens = tokenizeIntent(prompt);
  if (tokens.length === 0) clarifications.push("The follow-up instruction is too ambiguous to target specific project behavior safely; clarify what should change and where.");
  if (/\b(that|it|this|same one|previous one|earlier)\b/.test(text) && !safeMemory.changeHistory.length && !safeMemory.requirements.length) {
    clarifications.push("The instruction refers to prior context, but this project has little recorded memory; clarify the target feature/file or expected behavior.");
  }
  return { conflicts: uniq(conflicts), clarifications: uniq(clarifications) };
}

export function updateProjectMemory(params: {
  existing: unknown;
  projectKey: string;
  projectId: string | null;
  title?: string;
  understanding: ProjectUnderstanding | null;
  messages: ChatMessage[];
  prompt: string;
  changedFiles?: string[];
  changeSummary?: string;
}): ProjectMemory {
  const existingProjectKey = isRecord(params.existing)
    ? params.existing.projectKey
    : undefined;
  const existingMemory =
    params.existing &&
    (typeof existingProjectKey !== "string" || existingProjectKey === params.projectKey)
      ? normalizeProjectMemory(params.existing, params.projectKey, params.projectId)
      : null;
  const base = existingMemory ?? emptyProjectMemory(params.projectKey, params.projectId);
  base.projectId = params.projectId;
  if (params.title) base.title = params.title;
  if (params.understanding) {
    const architectureSummary = safeString(
      params.understanding.architectureSummary,
    );
    const keyModules = safeStringArray(params.understanding.keyModules);
    if (architectureSummary) base.architectureSummary = architectureSummary;
    if (keyModules.length) base.keyModules = keyModules;
  }
  const requirements = deriveRequirements(params.messages);
  if (requirements.length) {
    base.requirements = uniq([...base.requirements, ...requirements]).slice(-12);
  }
  const changed = safeStringArray(params.changedFiles);
  if (params.changeSummary || changed.length) {
    base.changeHistory = [...base.changeHistory, {
      at: Date.now(),
      prompt: params.prompt.slice(0, 240),
      summary: (params.changeSummary || `Updated ${changed.join(", ") || "project files"}`).slice(0, 400),
      changed,
    }].slice(-30);
    if (params.understanding && changed.length) {
      const impacted = params.understanding.files.filter((f) => changed.includes(f.path)).map((f) => `${f.role}:${f.path.split("/").pop()}`);
      base.decisions = [...base.decisions, {
        id: `decision-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        summary: (params.changeSummary || `Adjusted ${impacted.join(", ") || changed.join(", ")}`).slice(0, 220),
        files: changed.slice(0, 12),
        prompt: params.prompt.slice(0, 220),
        at: Date.now(),
      }].slice(-20);
    }
  }
  const detected = detectConflicts(params.prompt, base);
  base.conflicts = detected.conflicts;
  base.clarifications = detected.clarifications;
  base.updatedAt = Date.now();
  return base;
}

export function formatMemoryForPrompt(memory: unknown, understanding: ProjectUnderstanding | null): string {
  const safeMemory = normalizeProjectMemory(memory);
  const parts: string[] = [`Project memory (project-scoped, do not mix with other projects):`];
  if (safeMemory.architectureSummary) parts.push(`Architecture: ${safeMemory.architectureSummary}`);
  if (safeMemory.keyModules.length) parts.push(`Key modules: ${safeMemory.keyModules.join(", ")}`);
  if (safeMemory.requirements.length) parts.push(`Known requirements/context: ${safeMemory.requirements.slice(-6).map((r) => `- ${r}`).join("\n")}`);
  if (safeMemory.decisions.length) parts.push(`Recent decisions: ${safeMemory.decisions.slice(-5).map((d) => `- ${d.summary} (${d.files.join(", ")})`).join("\n")}`);
  if (safeMemory.changeHistory.length) parts.push(`Recent changes: ${safeMemory.changeHistory.slice(-5).map((c) => `- ${c.summary} [${c.changed.join(", ")}]`).join("\n")}`);
  if (safeMemory.conflicts.length) parts.push(`Potential conflicts to preserve/resolve: ${safeMemory.conflicts.map((c) => `- ${c}`).join("\n")}`);
  if (safeMemory.clarifications.length) parts.push(`Clarifications needed before risky assumptions: ${safeMemory.clarifications.map((c) => `- ${c}`).join("\n")}`);
  if (understanding) parts.push(formatUnderstandingForPrompt(understanding));
  parts.push("Preserve unrelated files and existing working behavior unless the user explicitly asked to change them.");
  return parts.join("\n");
}
