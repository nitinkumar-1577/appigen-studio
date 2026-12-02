export type IndexedMessage = {
  id?: unknown;
  role?: unknown;
  content?: unknown;
  timestamp?: unknown;
  kind?: unknown;
  superseded?: unknown;
};

export function parseMarkedFiles(source: string, supplied?: unknown): Record<string, string> {
  if (supplied && typeof supplied === "object" && !Array.isArray(supplied)) {
    return Object.fromEntries(Object.entries(supplied as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
  }
  const files: Record<string, string> = {};
  const marker = /^\s*\/\/\s*FILE:\s*([^\n]+)\n([\s\S]*?)(?=^\s*\/\/\s*FILE:\s*[^\n]+\n|\s*$)/gm;
  for (const match of source.matchAll(marker)) {
    const path = match[1].trim().replace(/^["'`]|["'`]$/g, "");
    if (path && !path.includes("..")) files[path] = match[2].trim();
  }
  if (!Object.keys(files).length && source.trim()) files["src/App.tsx"] = source;
  return files;
}

const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

export function buildProjectInventory(input: {
  title: string;
  prompt: string;
  code: string;
  files?: unknown;
  updatedAt: string;
}) {
  const files = parseMarkedFiles(input.code, input.files);
  const paths = Object.keys(files).sort();
  const allCode = Object.values(files).join("\n");
  const routes = unique([
    ...[...allCode.matchAll(/<Route\b[^>]*\bpath\s*=\s*["']([^"']+)["']/g)].map((item) => item[1]),
    ...[...allCode.matchAll(/(?:path|route)\s*:\s*["']([^"']+)["']/g)].map((item) => item[1]),
  ]).slice(0, 100);
  const components = unique([
    ...[...allCode.matchAll(/export\s+(?:default\s+)?function\s+([A-Z][\w$]*)/g)].map((item) => item[1]),
    ...[...allCode.matchAll(/export\s+const\s+([A-Z][\w$]*)\s*=/g)].map((item) => item[1]),
  ]).slice(0, 150);
  const interactions = unique([
    ...(/<form\b/i.test(allCode) ? ["forms"] : []),
    ...(/<button\b/i.test(allCode) ? ["buttons"] : []),
    ...(/useState\s*\(|useReducer\s*\(/.test(allCode) ? ["client state"] : []),
    ...(/fetch\s*\(|\.functions\.invoke\s*\(/.test(allCode) ? ["API calls"] : []),
    ...(/localStorage|sessionStorage/.test(allCode) ? ["browser persistence"] : []),
    ...(/\b(search|filter)\b/i.test(allCode) ? ["search or filtering"] : []),
  ]);
  const apiRefs = unique([...allCode.matchAll(/(?:fetch\s*\(|\.functions\.invoke\s*\(|from\s*\(\s*["'])([^"')]+)/g)].map((item) => item[1])).slice(0, 60);
  const styling = paths.filter((path) => /\.(?:css|scss)$/.test(path));
  const inventory = {
    filePaths: paths,
    routes,
    components,
    interactions,
    apiReferences: apiRefs,
    styleFiles: styling,
    fileCount: paths.length,
    indexedAt: input.updatedAt,
  };
  const summary = [
    `Project: ${input.title}`,
    `Original purpose/request: ${input.prompt.slice(0, 1200)}`,
    `Saved files (${paths.length}): ${paths.join(", ")}`,
    routes.length ? `Routes: ${routes.join(", ")}` : "Routes: no explicit route registrations detected",
    components.length ? `Exported components: ${components.join(", ")}` : "Exported component declarations were not detected",
    interactions.length ? `Code-evidenced interactions: ${interactions.join(", ")}` : "No common interaction patterns were detected in the saved source",
  ].join("\n");
  return { inventory, summary, files };
}
export function normalizeIndexedMessages(value: unknown): Array<{
  ordinal: number;
  id: string;
  syntheticId: boolean;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  timestamp: string | null;
}> {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return [];
    const message = item as IndexedMessage;
    if (typeof message.content !== "string" || !message.content.trim() || message.kind === "activity" || message.superseded === true) return [];
    if (!["user", "assistant", "system", "tool"].includes(String(message.role))) return [];

    const timestamp = typeof message.timestamp === "number" && Number.isFinite(message.timestamp)
      ? new Date(message.timestamp).toISOString()
      : typeof message.timestamp === "string" && Number.isFinite(Date.parse(message.timestamp))
        ? new Date(message.timestamp).toISOString()
        : null;

    const hasSourceId = typeof message.id === "string" && message.id.trim().length > 0;
    const stableId = hasSourceId
      ? (message.id as string).trim()
      : `${timestamp ?? "undated"}:${index + 1}`;

    return [{
      ordinal: index + 1,
      id: stableId,
      syntheticId: !hasSourceId,
      role: message.role as "user" | "assistant" | "system" | "tool",
      content: message.content,
      timestamp,
    }];
  });
}

export function summarizeConversation(messages: ReturnType<typeof normalizeIndexedMessages>) {
  const users = messages.filter((message) => message.role === "user");
  const assistants = messages.filter((message) => message.role === "assistant");
  const decisions = users.filter((message) => /\b(prefer|decided|must|should|keep|don't|do not|use|choose|require|chahiye|pasand|mat|zaroor)\b/i.test(message.content)).slice(-12).map((message) => ({ text: message.content.slice(0, 500), sourceMessageId: message.id, at: message.timestamp }));
  const unresolved = users.filter((message) => /\?\s*$/.test(message.content.trim())).slice(-8).map((message) => ({ text: message.content.slice(0, 400), sourceMessageId: message.id, at: message.timestamp }));
  const summary = [
    users.length ? `User topics and requests: ${users.slice(-12).map((message) => message.content.slice(0, 260)).join(" | ")}` : "No user messages are indexed.",
    assistants.length ? `Recent assistant responses: ${assistants.slice(-4).map((message) => message.content.slice(0, 180)).join(" | ")}` : "",
  ].filter(Boolean).join("\n").slice(0, 5000);
  const watermark = messages.map((message) => message.timestamp).filter((value): value is string => Boolean(value)).sort().at(-1) ?? null;
  return { summary, decisions, unresolved, sourceMessageCount: messages.length, sourceWatermark: watermark };
}

export function extractExplicitPreferences(messages: ReturnType<typeof normalizeIndexedMessages>) {
  const output: Array<{ category: string; key: string; value: string; sourceMessageId: string; confidence: number }> = [];
  for (const message of messages) {
    if (message.role !== "user") continue;
    const content = message.content.trim().slice(0, 1200);
    const language = content.match(/\b(?:please )?(?:reply|respond|answer|baat)(?: to me)? in (english|hindi|hinglish|roman hindi)\b/i);

let languageValue = language?.[1]?.toLowerCase();

if (!languageValue) {
  if (/\b(?:mujhe|mujhko)\s+hindi\s+(?:me|mein)\s+(?:jawab|reply|answer)\s+(?:dena|dena hai|karna)\b/i.test(content)) {
    languageValue = "hindi";
  } else if (/\bhinglish\s+(?:me|mein)\s+(?:baat|reply|jawab)\s+(?:karo|karna|karna hai)\b/i.test(content)) {
    languageValue = "hinglish";
  } else if (/\broman hindi\s+(?:me|mein)\s+(?:reply|jawab|baat)\s+(?:karna|karo|dena)\b/i.test(content)) {
    languageValue = "roman hindi";
  }
}

if (languageValue) {
  output.push({
    category: "communication",
    key: "response_language",
    value: languageValue,
    sourceMessageId: message.id,
    confidence: 0.98,
  });
}
    const style = content.match(/\b(?:i prefer|i like|please use|use) (dark mode|light mode|compact layout|simple language|short answers|detailed answers)\b/i);
    if (style) output.push({ category: "preference", key: style[1].toLowerCase().replace(/\s+/g, "_"), value: style[1], sourceMessageId: message.id, confidence: 0.92 });
  }
  return output;
}
