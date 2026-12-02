import type { ProjectMemory } from "./projectMemory.ts";
import { normalizeProjectMemory } from "./projectMemory.ts";
import type { ChangeRecord } from "./changeTracking.ts";
import type { BuildActivity, BuildActivityEvent } from "./conversationActivity.ts";

export type MessageFeedback = "up" | "down" | null;

export type ChatMessage = {
  id?: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
  /** text = plain chat bubble, activity = build/edit activity, result = final build result. */
  kind?: "text" | "activity" | "result";
  title?: string;
  explanation?: string;
  activity?: BuildActivity;
  events?: BuildActivityEvent[];
  previewCode?: string;
  versionId?: string;
  editedFromTimestamp?: number;
  feedback?: MessageFeedback;
  bookmarked?: boolean;
  superseded?: boolean;
};

export type PromptHistoryAction = {
  type: "edit" | "regenerate";
  targetTimestamp: number;
};

export function preparePromptHistoryBranch(
  messages: ChatMessage[],
  action?: PromptHistoryAction | null,
): {
  branchStartIndex: number;
  conversationMessages: ChatMessage[];
  preservedMessages: ChatMessage[];
  forceConversationOnly: boolean;
} | null {
  let branchStartIndex = -1;

  if (action?.type === "edit") {
    branchStartIndex = messages.findIndex(
      (message) =>
        message.role === "user" &&
        message.timestamp === action.targetTimestamp,
    );
  } else if (action?.type === "regenerate") {
    const responseIndex = messages.findIndex(
      (message) =>
        message.role === "assistant" &&
        message.timestamp === action.targetTimestamp,
    );
    if (responseIndex >= 0) {
      for (let index = responseIndex - 1; index >= 0; index--) {
        if (messages[index].role === "user" && messages[index].kind !== "activity") {
          branchStartIndex = index;
          break;
        }
      }
    }
  }

  if (action && branchStartIndex < 0) return null;

  const conversationMessages = (branchStartIndex >= 0
    ? messages.slice(0, branchStartIndex)
    : messages
  ).filter((message) => !message.superseded && message.kind !== "activity");

  const preservedMessages = branchStartIndex >= 0
    ? messages.map((message, index) =>
        index >= branchStartIndex ? { ...message, superseded: true } : message,
      )
    : messages;

  return {
    branchStartIndex,
    conversationMessages,
    preservedMessages,
    forceConversationOnly: action?.type === "regenerate",
  };
}


export type LocalProjectDraft = {
  projectId: string | null;
  ownerId?: string | null;
  title: string;
  prompt: string;
  code: string | null;
  messages: ChatMessage[];
  versions: LocalProjectVersion[];
  updatedAt: number;
  buildRecovery?: {
    prompt: string;
    completedPaths: string[];
    buildFiles: Array<{
      path: string;
      purpose: string;
      status: string;
      attempts?: number;
      error?: string;
    }>;
    buildTimeline: string[];
    currentStage: string;
  } | null;
};


export type LocalProjectVersion = {
  id: string;
  code: string;
  prompt: string;
  createdAt: number;
};

const DRAFT_KEY = "appigen.project-draft.v1";
const VERSION_KEY = "appigen.project-versions.v1";
const CHAT_KEY = "appigen.project-chats.v1";
const MEMORY_KEY = "appigen.project-memory.v1";
const CHANGES_KEY = "appigen.project-changes.v1";
const WORKSPACE_NAVIGATION_KEY = "appigen.workspace-navigation.v1";

export type WorkspaceNavigation = {
  userId: string;
  page: "studio" | "apps";
  selectedProjectId: string | null;
  studioProjectId: string | null;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function readJson<T>(key: string, fallback: T): T {
  try {
    const value = localStorage.getItem(key);
    return value ? (JSON.parse(value) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function readProjectDraft(): LocalProjectDraft | null {
  return readJson<LocalProjectDraft | null>(DRAFT_KEY, null);
}

export function writeProjectDraft(draft: LocalProjectDraft) {
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Draft persistence is best-effort when browser storage is unavailable.
  }
}

export function discardProjectDraft() {
  try {
    localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function readLocalVersions(): Record<string, LocalProjectVersion[]> {
  return readJson<Record<string, LocalProjectVersion[]>>(VERSION_KEY, {});
}

export function readLocalVersionsForProject(projectKey: string): LocalProjectVersion[] {
  return readLocalVersions()[projectKey] ?? [];
}

export function writeLocalVersion(projectKey: string, version: LocalProjectVersion) {
  try {
    const all = readLocalVersions();
    all[projectKey] = [version, ...(all[projectKey] ?? [])].slice(0, 50);
    localStorage.setItem(VERSION_KEY, JSON.stringify(all));
  } catch {
    // Version history remains available in memory for the current session.
  }
}

export function deleteLocalVersion(projectKey: string, versionId: string) {
  try {
    const all = readLocalVersions();
    all[projectKey] = (all[projectKey] ?? []).filter((version) => version.id !== versionId);
    localStorage.setItem(VERSION_KEY, JSON.stringify(all));
  } catch {
    // Version history remains available in memory for the current session.
  }
}

export function clearLocalVersions(projectKey: string) {
  try {
    const all = readLocalVersions();
    delete all[projectKey];
    localStorage.setItem(VERSION_KEY, JSON.stringify(all));
  } catch {
    // Version history can remain available in memory for the current session.
  }
}

export function readProjectMessages(projectKey: string): ChatMessage[] {
  const all = readJson<Record<string, ChatMessage[]>>(CHAT_KEY, {});
  return all[projectKey] ?? [];
}

export function writeProjectMessages(projectKey: string, messages: ChatMessage[]) {
  try {
    const all = readJson<Record<string, ChatMessage[]>>(CHAT_KEY, {});
    all[projectKey] = messages;
    localStorage.setItem(CHAT_KEY, JSON.stringify(all));
  } catch {
    // Chat history remains available in memory for the current session.
  }
}

export function readProjectMemory(projectKey: string): ProjectMemory | null {
  const all = readJson<unknown>(MEMORY_KEY, {});
  if (!isRecord(all)) return null;
  const memory = all[projectKey];
  if (!isRecord(memory)) return null;
  const storedProjectKey = memory.projectKey;
  if (typeof storedProjectKey === "string" && storedProjectKey !== projectKey) {
    return null;
  }
  return normalizeProjectMemory(memory, projectKey);
}

export function writeProjectMemory(projectKey: string, memory: unknown) {
  try {
    const stored = readJson<unknown>(MEMORY_KEY, {});
    if (!isRecord(stored)) return;
    const all = stored;
    all[projectKey] = {
      ...normalizeProjectMemory(memory, projectKey),
      updatedAt: Date.now(),
    };
    localStorage.setItem(MEMORY_KEY, JSON.stringify(all));
  } catch {
    // Project memory is best-effort and remains available in memory for the current session.
  }
}

export function clearProjectMemory(projectKey: string) {
  try {
    const all = readJson<Record<string, ProjectMemory>>(MEMORY_KEY, {});
    delete all[projectKey];
    localStorage.setItem(MEMORY_KEY, JSON.stringify(all));
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function readProjectChangeRecords(projectKey: string): ChangeRecord[] {
  const all = readJson<Record<string, ChangeRecord[]>>(CHANGES_KEY, {});
  return Array.isArray(all[projectKey]) ? all[projectKey] : [];
}

export function writeProjectChangeRecord(projectKey: string, record: ChangeRecord) {
  try {
    const all = readJson<Record<string, ChangeRecord[]>>(CHANGES_KEY, {});
    all[projectKey] = [record, ...(all[projectKey] ?? [])].slice(0, 50);
    localStorage.setItem(CHANGES_KEY, JSON.stringify(all));
  } catch {
    // Change tracking is best-effort and remains available in memory for the current session.
  }
}

export function clearProjectChangeRecords(projectKey: string) {
  try {
    const all = readJson<Record<string, ChangeRecord[]>>(CHANGES_KEY, {});
    delete all[projectKey];
    localStorage.setItem(CHANGES_KEY, JSON.stringify(all));
  } catch {
    // Ignore unavailable browser storage.
  }
}

export function readWorkspaceNavigation(userId: string): WorkspaceNavigation | null {
  const value = readJson<unknown>(WORKSPACE_NAVIGATION_KEY, null);
  if (
    !isRecord(value) ||
    value.userId !== userId ||
    (value.page !== "studio" && value.page !== "apps") ||
    (value.selectedProjectId !== null && typeof value.selectedProjectId !== "string") ||
    (value.studioProjectId !== null && typeof value.studioProjectId !== "string")
  ) {
    return null;
  }

  return value as WorkspaceNavigation;
}

export function writeWorkspaceNavigation(navigation: WorkspaceNavigation) {
  try {
    localStorage.setItem(WORKSPACE_NAVIGATION_KEY, JSON.stringify(navigation));
  } catch {
    // Navigation recovery is best-effort when browser storage is unavailable.
  }
}
