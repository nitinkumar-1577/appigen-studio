import type { ChatMessage } from "./projectStorage.ts";

export type AssistantIntent =
  | "general_conversation"
  | "general_knowledge"
  | "programming_help"
  | "appigen_product_question"
  | "project_question"
  | "conversation_recall"
  | "project_modification"
  | "new_app_generation"
  | "troubleshooting"
  | "settings_question"
  | "ambiguous_request";

export interface ProjectCandidate {
  id: string;
  title: string;
  prompt: string;
  createdAt: string;
  updatedAt: string;
  code?: string;
  current?: boolean;
}

export interface MemorySearchResult {
  id: string;
  projectId: string | null;
  conversationKey: string;
  role: string;
  content: string;
  timestamp: string | null;
  sourceMessageId: string;
  relevance: number;
}

const normalize = (value: string) => value.toLocaleLowerCase().normalize("NFKC");
const STOP_WORDS = new Set(["the", "and", "for", "with", "that", "this", "what", "which", "have", "has", "about", "tell", "me", "my", "app", "apps", "website", "websites", "project", "projects", "is", "are", "was", "were", "did", "do", "does", "you", "i", "in", "on", "to", "a", "an", "ko", "kisne", "kya", "kaun", "mein", "meri", "mera", "mere", "tumne", "banaya", "develop", "created", "made"]);
const terms = (value: string) => (normalize(value).match(/[\p{L}\p{N}]{2,}/gu) ?? []).filter((term) => !STOP_WORDS.has(term));

export function classifyAssistantIntent(prompt: string): AssistantIntent {
  const text = normalize(prompt).trim();
  if (!text) return "ambiguous_request";
  if (/\b(api settings|settings|configured|configuration|which provider|kaunsa provider|meri settings)\b/.test(text)) return "settings_question";
  if (/\b(who are you|tum kon ho|tum kaun ho|appigen kisne banaya|appigen ko kisne (?:banaya|develop)|who made appigen|who developed appigen|what features does appigen|appigen mein kaun|studio aur my apps)\b/.test(text)) return "appigen_product_question";
  if (/\b(what did i (?:say|ask)|what did you (?:say|answer)|kal kya pucha|maine kya pucha|pichhli baar|pichli chat|previous conversation|older conversation|remember when|what was the problem last time)\b/.test(text)) return "conversation_recall";
  if (/\b(in my app|in this project|my project|my app|mere app|is project|is app|kitne apps|how many apps|features.*app|pages.*project)\b/.test(text)) return "project_question";
  if (/\b(error|bug|broken|not working|fails|issue|problem|debug|troubleshoot)\b/.test(text)) return "troubleshooting";
  if (/\b(explain|what is|how does|why does|compare|teach me|samjhao|kya hota)\b/.test(text) && /\b(code|javascript|typescript|python|react|api|database|recursion|function|programming|algorithm)\b/.test(text)) return "programming_help";
  if (/\b(add|change|update|modify|edit|fix|remove|delete|implement|improve|isko|usme|isme)\b/.test(text) && /\b(app|project|page|feature|website|button|login|payment|design|code)\b/.test(text)) return "project_modification";
  if (/\b(i have an idea|idea for|thinking about|considering)\b/.test(text) && /\b(app|application|website|site)\b/.test(text)) return "ambiguous_request";
  if (/\b(build|create|generate|make|banao|bnao|banado)\b/.test(text) && /\b(app|application|website|dashboard|tracker|portal|store|site)\b/.test(text)) return "new_app_generation";
  if (/\b(what is|how|why|when|where|who|kya|kaise|kyun|kab|kahan|kaun)\b/.test(text) || text.endsWith("?")) return "general_knowledge";
  if (/\b(hello|hi|hey|thanks|thank you|good morning|good night|namaste|shukriya)\b/.test(text)) return "general_conversation";
    if (text.endsWith("?") || text.endsWith("？") || text.endsWith("؟") || text.endsWith("。")) {
    return "general_knowledge";
  }
  return "ambiguous_request";
}

export function rankProjects(
  query: string,
  projects: ProjectCandidate[],
  currentProjectId?: string | null,
): Array<ProjectCandidate & { score: number }> {
  const queryTerms = new Set(terms(query));
  return projects.map((project) => {
    const titleTerms = new Set(terms(project.title));
    const promptTerms = new Set(terms(project.prompt));
    const codeTerms = new Set(terms(project.code ?? ""));
    let score = 0;
    for (const term of queryTerms) {
      if (titleTerms.has(term)) score += 5;
      if (promptTerms.has(term)) score += 3;
      if (codeTerms.has(term)) score += 0.5;
    }
    if (normalize(project.title).includes(normalize(query).trim())) score += 8;
    if (currentProjectId === project.id || project.current) score += 0.5;
    return { ...project, score };
  }).sort((a, b) => b.score - a.score || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
}

export function resolveProjectReference(
  query: string,
  projects: ProjectCandidate[],
  currentProjectId?: string | null,
): { status: "none" | "resolved" | "clarify"; project?: ProjectCandidate; matches: ProjectCandidate[] } {
  if (!projects.length) return { status: "none", matches: [] };
  const openProject = projects.find((item) => item.id === currentProjectId || item.current);
  if (openProject && /\b(this|current|open|selected|ye|is|isi|iss)\s+(?:my\s+)?(?:project|app|website|site)\b/i.test(query)) {
    return { status: "resolved", project: openProject, matches: [openProject] };
  }
  const ranked = rankProjects(query, projects, currentProjectId);
  const plausible = ranked.filter((item) => item.score >= 2);
  if (!plausible.length) {
    const current = ranked.find((item) => item.id === currentProjectId);
    return current ? { status: "resolved", project: current, matches: [current] } : { status: "none", matches: [] };
  }
  if (plausible.length > 1 && plausible[0].score - plausible[1].score <= 1) {
    const orderedMatches = plausible.slice(0, 5).sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
    return { status: "clarify", matches: orderedMatches };
  }
  const { score: _score, ...project } = plausible[0];
  return { status: "resolved", project, matches: [project] };
}

export function rankMemoryMessages(
  query: string,
  results: MemorySearchResult[],
  limit = 8,
): MemorySearchResult[] {
  const queryTerms = new Set(terms(query));
  return results.map((item) => {
    const contentTerms = new Set(terms(item.content));
    const lexical = [...queryTerms].reduce((score, term) => score + (contentTerms.has(term) ? 1 : 0), 0);
    const ageDays = item.timestamp ? Math.max(0, (Date.now() - Date.parse(item.timestamp)) / 86_400_000) : 365;
    const freshness = 1 / (1 + ageDays / 365);
    return { item, score: item.relevance + lexical * 0.15 + freshness * 0.02 };
  }).sort((a, b) => b.score - a.score || (b.item.timestamp ?? "").localeCompare(a.item.timestamp ?? ""))
    .slice(0, Math.max(1, Math.min(limit, 20)))
    .map(({ item }) => item);
}

export function formatRecallContext(results: MemorySearchResult[], maxChars = 6000): string {
  const bounded = Math.max(500, Math.min(maxChars, 12000));
  const lines: string[] = ["Retrieved historical messages (source-backed; never infer details absent here):"];
  for (const result of results) {
    const stamp = result.timestamp ? new Date(result.timestamp).toISOString() : "date unavailable";
    const line = `- [${stamp}; conversation ${result.conversationKey}; message ${result.sourceMessageId}; ${result.role}] ${result.content}`;
    if (lines.join("\n").length + line.length > bounded) break;
    lines.push(line);
  }
  return results.length ? lines.join("\n") : "No matching historical messages were found in the available memory index. Do not claim to remember the requested detail.";
}

export const APPIGEN_PRODUCT_IDENTITY =
  "I am AppiGen, an AI-powered application builder developed by NK Group. I help users plan and generate websites and applications, edit saved projects, inspect project code, and explain software topics. I am not ChatGPT and was not developed by OpenAI.";

export const APPIGEN_PRODUCT_CAPABILITIES = [
  "Studio: prompt-driven chat, project planning, multi-file generation, editing, preview, and build progress/cancellation.",
  "My Apps: saved user-owned projects, project switching, versions, project conversations, and restoration.",
  "Preview: sandboxed iframe rendering with package shims and static/runtime validation; browser preview does not execute a full TypeScript or production build.",
  "Providers: Groq, NVIDIA NIM, and Gemini are supported through AppiGen Edge Functions; configured provider names may be described, but secret values must never be returned.",
  "Account settings and Studio session sync across signed-in devices through Supabase; exact settings require reading the authenticated account record.",
  "Generated-app deployment and backend setup are separate integrations and must only be described as configured when saved project records confirm them.",
].join("\n");

export const toRecentMessages = (messages: ChatMessage[], limit = 24) =>
  messages.filter((message) => !message.superseded && message.kind !== "activity").slice(-limit);
