import type { ChatMessage } from "./projectStorage";

export const hasGeneratedAppSource = (code: string | null | undefined) => {
  if (!code?.trim()) return false;

  const source = code
    .replace(/^\s*\/\/\s*FILE:[^\n]*(?:\n|$)/gim, "")
    .trim();

  if (!source) return false;

  const normalized = source.replace(/\s+/g, " ").trim();
  const isDefaultStarter =
    /^(?:import React from ['"]react['"]; )?const App = \(\) => \{ return \( <div> <h1>Hello, World!<\/h1> <\/div> \); \}; export default App;$/.test(normalized);
  const isBuildPlaceholder = normalized
    .toLowerCase()
    .includes("describe an app and build it to see your preview here");

  return !isDefaultStarter && !isBuildPlaceholder;
};

export const resolveWorkspacePreviewState = (input: {
  code: string | null | undefined;
  isGenerating: boolean;
  openingSavedProjectId?: string | null;
}) => {
  const switchingSavedProject = Boolean(input.openingSavedProjectId);
  const previewCode = switchingSavedProject ? null : (input.code ?? null);
  const hasPreviewSource = hasGeneratedAppSource(previewCode);
  return {
    switchingSavedProject,
    previewCode,
    showPreview: !switchingSavedProject && (hasPreviewSource || input.isGenerating),
  };
};

export const initialMobileTabForSavedProject = (code: string | null | undefined, hasActiveBuild: boolean) =>
  hasGeneratedAppSource(code) || hasActiveBuild ? "preview" as const : "chat" as const;

export const hasMeaningfulStudioWork = (workspace: {
  prompt: string;
  code: string | null;
  messages: ChatMessage[];
  hasActiveBuild?: boolean;
  hasUserContent?: boolean;
}) =>
  Boolean(
    workspace.prompt.trim() ||
    workspace.messages.some((message) => message.content.trim()) ||
    hasGeneratedAppSource(workspace.code) ||
    workspace.hasActiveBuild ||
    workspace.hasUserContent,
  );
