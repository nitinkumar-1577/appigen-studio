import type { ChatMessage } from "./projectStorage";

const writeQueues = new Map<string, Promise<void>>();

export async function serializeProjectWrite<T>(
  projectId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = writeQueues.get(projectId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const queued = previous.then(() => current);
  writeQueues.set(projectId, queued);

  await previous;
  try {
    return await operation();
  } finally {
    release();
    if (writeQueues.get(projectId) === queued) {
      writeQueues.delete(projectId);
    }
  }
}

const isChatMessage = (value: unknown): value is ChatMessage => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const message = value as Record<string, unknown>;
  return (
    (message.role === "user" || message.role === "assistant") &&
    typeof message.content === "string" &&
    typeof message.timestamp === "number" &&
    Number.isFinite(message.timestamp)
  );
};

const messageKey = (message: ChatMessage) =>
  JSON.stringify([
    message.role,
    message.timestamp,
    message.content,
    message.kind ?? "",
    message.title ?? "",
    message.versionId ?? "",
  ]);

export function mergeProjectMessages(
  authoritative: unknown,
  incoming: unknown,
): ChatMessage[] {
  const existingMessages = Array.isArray(authoritative)
    ? authoritative.filter(isChatMessage)
    : [];
  const incomingMessages = Array.isArray(incoming)
    ? incoming.filter(isChatMessage)
    : [];
  const merged = new Map<string, ChatMessage>();

  for (const message of [...existingMessages, ...incomingMessages]) {
    merged.set(messageKey(message), message);
  }

  return [...merged.values()].sort(
    (left, right) => left.timestamp - right.timestamp,
  );
}

export class ProjectRevisionConflictError extends Error {
  constructor() {
    super(
      "This project has newer conflicting changes. Your local edits are preserved; reload or compare the current project before retrying.",
    );
    this.name = "ProjectRevisionConflictError";
  }
}

export class ProjectUnavailableError extends Error {
  constructor(reason: "deleted" | "not-found") {
    super(
      reason === "deleted"
        ? "This project was deleted. Your unsaved workspace has been preserved for recovery."
        : "This project could not be found in your workspace. Your unsaved workspace has been preserved for recovery.",
    );
    this.name = reason === "deleted" ? "ProjectDeletedError" : "ProjectNotFoundError";
  }
}

export function reconcileProjectWrite(input: {
  current: {
    title: string;
    prompt: string;
    code: string;
    messages: unknown;
  };
  incoming: {
    title: string;
    prompt: string;
    code: string;
    messages: unknown;
  };
  baseTitle?: string;
  basePrompt?: string;
  baseCode?: string;
}): {
  title: string;
  prompt: string;
  code: string;
  messages: ChatMessage[];
} {
  const reconcileField = (
    current: string,
    incoming: string,
    base: string | undefined,
  ) => {
    if (incoming === current || incoming === base) return current;
    if (base !== undefined && current === base) return incoming;
    throw new ProjectRevisionConflictError();
  };

  let code = input.incoming.code;
  if (code !== input.current.code) {
    if (code === input.baseCode) {
      code = input.current.code;
    } else if (
      input.baseCode === undefined ||
      input.current.code !== input.baseCode
    ) {
      throw new ProjectRevisionConflictError();
    }
  }

  return {
    title: reconcileField(
      input.current.title,
      input.incoming.title,
      input.baseTitle,
    ),
    prompt: reconcileField(
      input.current.prompt,
      input.incoming.prompt,
      input.basePrompt,
    ),
    code,
    messages: mergeProjectMessages(
      input.current.messages,
      input.incoming.messages,
    ),
  };
}
