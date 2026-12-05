
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ImperativePanelGroupHandle } from "react-resizable-panels";
import { Sidebar, type ViewKey } from "@/components/appigen/Sidebar";
import { PromptPanel } from "@/components/appigen/PromptPanel";
import { PreviewPanel } from "@/components/appigen/PreviewPanel";
import { DashboardPage } from "@/components/appigen/pages/DashboardPage";
import { MyAppsPage } from "@/components/appigen/pages/MyAppsPage";
import { TemplatesPage } from "@/components/appigen/pages/TemplatesPage";
import { ApiSettingsPage } from "@/components/appigen/pages/ApiSettingsPage";
import { PricingPage } from "@/components/appigen/pages/PricingPage";
import { BackendDeployPage } from "@/components/appigen/pages/BackendDeployPage";
import { AuthModal } from "@/components/appigen/AuthModal";
import { PricingModal } from "@/components/appigen/PricingModal";
import { SettingsPanel } from "@/components/appigen/SettingsPanel";
import { NotificationsMenu } from "@/components/appigen/NotificationsMenu";
import { GithubModal } from "@/components/appigen/GithubModal";
import { useApp } from "@/components/appigen/AppContext";
import { Sparkles,Menu, MessageSquare, Eye, Github as GithubIcon,Plus,ArrowLeft } from "lucide-react";import { toast } from "@/hooks/use-toast";
import { assertSupabaseFunctionAccess, supabase } from "@/integrations/supabase/client";
import { asAppigenRuntimeClient } from "@/lib/backend/types";
import { cn } from "@/lib/utils";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { buildDocFromPrompt } from "@/lib/preview/buildDocFromPrompt";
import { normalizeFileMarkers } from "@/lib/preview/parseFileMarkers";
import { validateGeneratedCode, validateGeneratedFile } from "@/lib/preview/validateGeneratedCode";
import { getFunctionErrorMessage } from "@/lib/supabase/functionError";
import { createRunnableProjectZip } from "@/lib/projects/exportProject";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "@/integrations/supabase/client";
import { readGeneratedBackendState } from "@/lib/backend/generatedAppBackendStorage";
import { isNewAppPrompt, isProjectConversation } from "@/lib/projects/promptIntent";
import { formatImplementationPlan } from "@/lib/projects/implementationPlan";
import { mergeGeneratedFile, normalizeBuildFileProgress, orderBuildFiles, runSequentialFileBuild, selectFilesForEdit, shouldAppendPromptToActiveBuild, validateBuildFileResponse, validateFileTree, type BuildFileProgress } from "@/lib/projects/buildWorkflow";
import { clearLocalVersions, clearProjectChangeRecords, clearProjectMemory, deleteLocalVersion, discardProjectDraft, preparePromptHistoryBranch, readProjectChangeRecords, readProjectDraft, readLocalVersionsForProject, readProjectMemory, readWorkspaceNavigation, writeLocalVersion, writeProjectChangeRecord, writeProjectDraft, writeProjectMemory, writeProjectMessages, writeWorkspaceNavigation, type ChatMessage, type LocalProjectVersion } from "@/lib/projects/projectStorage";
import { computeChangeRecord, formatChangeRecord } from "@/lib/projects/changeTracking";
import { formatUnderstandingForPrompt, understandProject } from "@/lib/projects/projectUnderstanding";
import { detectConflicts, formatMemoryForPrompt, normalizeProjectMemory, updateProjectMemory } from "@/lib/projects/projectMemory";
import type { ProjectMemory } from "@/lib/projects/projectMemory";
import { clearProjectVersions,saveProjectMemory, createProjectVersion, deleteProject, deleteProjectVersion, enqueueBuildJob, loadLatestBuildJob, loadProject, loadProjectMemory, loadProjectVersions, pauseBuildJob, persistActivity, persistProject as persistProjectWithBase, persistProjectThumbnail, resumeBuildJob, saveBuildCheckpoint, subscribeToBuildJob, subscribeToProjectSync, toJson, type DurableBuildJob,type StoredProject, } from "@/lib/projects/projectRepository";
import {acceptRemoteStudioSession, isNewerStudioSession, loadLatestAccountBuildJob, loadLatestActiveBuildJob, subscribeToActiveBuildJobs, loadStudioSession, saveStudioSession, StudioSessionConflictError, subscribeToStudioSession, loadAccountConversationArchive } from "@/lib/projects/projectRepository";
import { readAppPreferences, readGenerationSettings, recordActivity } from "@/lib/appPreferences";
import { trackAnonymousUsage } from "@/lib/telemetry";
import { analyzeIntent, asksAboutArchivedConversation,normalizeConversationSearchTerm, intentSummary,normalizeHinglishRecallPrompt,  isVagueNewAppPrompt, resolveFollowUp, responseLanguageInstruction, shouldAllowResolvedBuild } from "@/lib/projects/conversationIntelligence";
import {
  createActivityId,
  createBuildActivityEvent,
  updateBuildActivityEvent,
  type BuildActivity,
  type BuildActivityEvent,
} from "@/lib/projects/conversationActivity";

import { attemptsForIssue, buildQualityState, canAttemptRepair, createRepairAttempt, emptyQualityState, finalizeRepairAttempt, MAX_REPAIR_ATTEMPTS_PER_ISSUE, mergeRuntimeError, normalizeReviewFindings, type CheckStatus, type QualityState, type RepairAttempt, type RuntimeIssue } from "@/lib/projects/qualityEngine";
import { hasGeneratedAppSource, hasMeaningfulStudioWork, initialMobileTabForSavedProject, resolveWorkspacePreviewState } from "@/lib/projects/workspaceState";
import { DEFAULT_SPLIT_RATIO, getWorkspaceCreateId, resolveStoredSplitRatio, shouldMountMyAppsPage, shouldRestoreActiveBuild } from "@/lib/projects/workspaceNavigation";
import { mergeProjectMessages } from "@/lib/projects/projectWriteCoordinator";
import { APPIGEN_PRODUCT_CAPABILITIES, APPIGEN_PRODUCT_IDENTITY, classifyAssistantIntent, formatRecallContext, rankMemoryMessages, resolveProjectReference } from "@/lib/projects/assistantAwareness";
import { formatProjectKnowledgeContext, formatUserMemoryContext, loadOwnedProjectCandidates, loadProductKnowledge, loadProjectKnowledge, loadSafeAccountSettings, loadUserMemories, searchHistoricalMessages, selectRelevantUserMemories } from "@/lib/projects/memoryRepository";
import {

  indexPendingSemanticMemoryMessages,
  cancelSemanticMemoryIndexing,
} from "@/lib/projects/semanticMemory";
const SPLIT_STORAGE_KEY = "appigen.studio.split.v1";
const appigenSupabase = asAppigenRuntimeClient(supabase);
const openProjectRequests = new Map<string, Promise<void>>();
const clampSplitRatio = (value: number) => Math.min(45, Math.max(20, Math.round(value)));
export const shouldAutoHideSidebar = (isGenerating: boolean, wasGenerating: boolean) => isGenerating && !wasGenerating;
export const shouldShowSavedProjectBackButton = (
  view: ViewKey,
  hasViewedSavedProject: boolean,
) => view === "apps" && hasViewedSavedProject;

export const requiresClarification = (prompt: string, hasExistingCode: boolean) => !hasExistingCode && isVagueNewAppPrompt(prompt);

const CLARIFY_NEW_APP = "I can build that, but I need one more detail first: what should the app or page be? For example a todo app, an expense tracker, or a landing page, and who it is for. Tell me that and I will start building.";

export function resolveSplitDrop(layout: number[], startLayout: number[], lastRatio: number): number[] {
  const [chat, preview] = layout;
  if (chat <= 6) return [0, 100];
  if (preview <= 6) return [100, 0];
  const ratio = clampSplitRatio(chat);
  if (startLayout.length === 2 && (startLayout[0] <= 6 || startLayout[1] <= 6)) {
    const restored = clampSplitRatio(lastRatio);
    return [restored, 100 - restored];
  }
  return [ratio, 100 - ratio];
}

const readSplitRatio = () => {
  try {
    return resolveStoredSplitRatio(localStorage.getItem(SPLIT_STORAGE_KEY));
  } catch {
    // Storage may be unavailable; fall back to the default split.
  }
  return DEFAULT_SPLIT_RATIO;
};

const VIEW_TITLES: Record<ViewKey, string> = {
  studio: "",
  dashboard: "Dashboard",
  apps: "My Apps",
  templates: "Templates",
  api: "API Settings",
  backend: "Backend & Deploy",
  pricing: "Pricing & Credits",
};

const slugify = (s: string) =>
  s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "untitled";

export const getValidationSummary = (reviewSkipped: boolean, fileCount: number) =>
  reviewSkipped
    ? `AI review was skipped to save tokens, but local project validation passed for ${fileCount} source file${fileCount === 1 ? "" : "s"}, its app structure, and local imports.`
    : `Review complete: the project was checked against the prompt and plan. Validation passed for ${fileCount} source file${fileCount === 1 ? "" : "s"}, its app structure, and local imports.`;

export const createInitialStudioState = () => ({
  prompt: "",
  title: "Untitled Project",
  code: null as string | null,
  projectId: null as string | null,
  messages: [] as ChatMessage[],
  versions: [] as LocalProjectVersion[],
  mobileTab: "chat" as const,
});

export const removePromptConversationBlocks = (messages: ChatMessage[], promptText: string) => {
  const result: ChatMessage[] = [];
  let removing = false;
  for (const message of messages) {
    if (message.role === "user") {
      removing = message.content === promptText;
      if (removing) continue;
    }
    if (!removing) result.push(message);
  }
  return result;
};

export const resolveProjectTitle = (options: { editMode: boolean; planTitle?: string; fallback: string; currentTitle: string }) => {
  if (options.editMode) return options.currentTitle && options.currentTitle !== "Untitled Project" ? options.currentTitle : options.fallback;
  return options.planTitle?.trim() || options.fallback;
};

const suggestProjectTitle = (promptText: string) => {
  const normalized = promptText.replace(/\s+/g, " ").trim();
  if (normalized.length < 8) return "Untitled Project";

  const withoutInstruction = normalized
    .replace(/^(please\s+)?(build|create|make|design|generate|develop|มुझे|बनाओ)\s+(me\s+)?/i, "")
    .replace(/^(a|an|the|एक|एक\s+ऐसा)\s+/i, "");
  const core = withoutInstruction
    .split(/\s+(?:with|including|featuring|that|which|using|for|and|जिसमें|जिसके)\s+/i)[0]
    .replace(/[.,!?;:]+$/g, "");
  const ignored = new Set(["app", "application", "website", "web", "project", "page", "screen", "simple", "modern", "beautiful"]);
  const words = core.split(/\s+/).filter((word) => !ignored.has(word.toLowerCase()));
  const detectedType = [
    "ludo game", "game", "dashboard", "tracker", "planner", "manager",
    "marketplace", "portfolio", "blog", "chat", "ecommerce", "shop",
    "booking", "calendar", "quiz", "forum", "social network",
  ].find((type) => normalized.toLowerCase().includes(type));
  if (detectedType && !core.toLowerCase().includes(detectedType)) words.push(detectedType);

  const title = words
    .slice(0, 6)
    .join(" ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase())
    .trim();
  return title || "Untitled Project";
};

const Index = () => {
  const { user, session, authReady, recoveryPending, clearRecoveryPending, addNotification } = useApp();
    useEffect(() => {
    const userId = authReady ? session?.user.id : null;

    if (!userId) return;

    let active = true;

    const indexPending = () => {
      if (!active) return;

      void indexPendingSemanticMemoryMessages(userId, 1).catch((error) => {
        console.warn("AppiGen automatic semantic indexing failed:", error);
      });
    };


    // Automatically index messages added or updated later.
    const channel = supabase
      .channel(`semantic-memory-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "appigen_memory_messages",
          filter: `user_id=eq.${userId}`,
        },
        () => indexPending(),
      )
      .subscribe();

    // Fallback in case realtime events are missed.
    const intervalId = window.setInterval(indexPending, 60000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      void supabase.removeChannel(channel);
      cancelSemanticMemoryIndexing();
    };
  }, [authReady, session?.user.id]);
  const [initialState] = useState(createInitialStudioState);
  const [isBuilding, setIsBuilding] = useState(false);
  const [isChatThinking, setIsChatThinking] = useState(false);
  const [isGeneratingApp, setIsGeneratingApp] = useState(false);
  const [prompt, setPrompt] = useState(initialState.prompt);
  const [doc, setDoc] = useState<string>(() => buildDocFromPrompt(initialState.prompt));
  const [view, setView] = useState<ViewKey>("studio");
  const [viewedSavedProject, setViewedSavedProject] = useState<{
    project: StoredProject;
    versions: LocalProjectVersion[];
    activeJob: DurableBuildJob | null;
  } | null>(null);
  const [openingSavedProjectId, setOpeningSavedProjectId] = useState<string | null>(null);
  const [sidebarActiveView, setSidebarActiveView] = useState<ViewKey>("studio");
  const [authOpen, setAuthOpen] = useState(false);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [githubOpen, setGithubOpen] = useState(false);
  const [projectTitle, setProjectTitle] = useState(initialState.title);
  const [titleManuallyEdited, setTitleManuallyEdited] = useState(false);
  const [lastCode, setLastCode] = useState<string | null>(initialState.code);
  const [workingCode, setWorkingCode] = useState<string | null>(initialState.code);
  const [changeBaseCode, setChangeBaseCode] = useState<string | null>(null);
  const [projectId, setProjectId] = useState<string | null>(initialState.projectId);
  const [projectUpdatedAt, setProjectUpdatedAt] = useState<string | null>(null);
  const [projectThumbnail, setProjectThumbnail] = useState<string | null>(null);
  const handleThumbnailCapture = (thumbnail: string) => {
    setProjectThumbnail((current) => current ?? thumbnail);
    if (projectId && session?.user?.id) {
      void persistProjectThumbnail(projectId, session.user.id, thumbnail).catch((error) => {
        console.warn("Project thumbnail could not be saved", error);
      });
    }
  };
  const [lastSyncedCode, setLastSyncedCode] = useState<string | null>(null);
  const lastSyncedPromptRef = useRef<string | null>(null);
  const lastSyncedTitleRef = useRef<string | null>(null);
  const lastSyncedMessagesRef = useRef<string | null>(null);
  const promptDirtyRef = useRef(false);
  const [messages, setMessages] = useState<ChatMessage[]>(initialState.messages);
  const [editingMessageTimestamp, setEditingMessageTimestamp] = useState<number | null>(null);
  const pendingPromptActionRef = useRef<{
    type: "edit" | "regenerate";
    targetTimestamp: number;
  } | null>(null);
  const currentPromptRef = useRef(prompt);
  const currentTitleRef = useRef(projectTitle);
  const currentMessagesRef = useRef(messages);
  const currentProjectIdRef = useRef(projectId);
  currentPromptRef.current = prompt;
  currentTitleRef.current = projectTitle;
  currentMessagesRef.current = messages;
  currentProjectIdRef.current = projectId;
  const studioSessionHydratingRef = useRef(false);
  const lastStudioSessionSerializedRef = useRef<string | null>(null);
  const lastRemoteSessionConflictRef = useRef<string | null>(null);
  const activeBuildJobIdRef = useRef<string | null>(null);
  const saveStudioSessionState = useCallback(
    async (input: Parameters<typeof saveStudioSession>[0]) => {
      try {
        const saved = await saveStudioSession(input);
        const canonical = acceptRemoteStudioSession(input.userId, saved) ?? saved;
        lastStudioSessionSerializedRef.current = JSON.stringify({
          project_id: canonical.project_id,
          title: canonical.title,
          prompt: canonical.prompt,
          messages: canonical.messages,
          active_build_job_id: canonical.active_build_job_id,
        });
        return saved;
      } catch (error) {
        if (error instanceof StudioSessionConflictError) {
          toast({
            title: "Studio changed in another session",
            description: error.message,
            variant: "destructive",
          });
        }
        throw error;
      }
    },
    [],
  );
  const [versions, setVersions] = useState<LocalProjectVersion[]>(initialState.versions);
  const openedSavedProjectRef = useRef(false);
const pendingSavedProjectRef = useRef<{
  project: Awaited<ReturnType<typeof loadProject>>;
  versions: LocalProjectVersion[];
  activeJob: Awaited<ReturnType<typeof loadLatestBuildJob>>;
  selectionId: number;
} | null>(null);
const workspaceSaveInFlightRef = useRef<{
  snapshot: NonNullable<typeof studioWorkspaceSnapshotRef.current>;
  promise: Promise<void>;
} | null>(null);
const workspaceCreateIdsRef = useRef(new Map<string, string>());
const workspaceIdentityRef = useRef<string | null>(null);
const projectSelectionRequestRef = useRef(0);
const viewNavigationRequestRef = useRef(0);
const requestSequenceRef = useRef(0);
const newProjectInFlightRef = useRef(false);
const [resumePendingProjectBuild, setResumePendingProjectBuild] = useState(false);
const deferredSelectedProjectBuildRef = useRef(false);
  const pendingBuildPromptRef = useRef<string | null>(null);
  const handleBuildRef = useRef<((stage?: string) => Promise<void>) | null>(null);
const studioWorkspaceSnapshotRef = useRef<{
  prompt: string;
  doc: string;
  projectTitle: string;
  titleManuallyEdited: boolean;
  lastCode: string | null;
  workingCode: string | null;
  changeBaseCode: string | null;
  projectId: string | null;
  projectUpdatedAt: string | null;
  projectThumbnail: string | null;
  activeBuildJobId: string | null;
  lastSyncedCode: string | null;
  lastSyncedPrompt: string | null;
  lastSyncedTitle: string | null;
  lastSyncedMessages: string | null;
  messages: ChatMessage[];
  versions: LocalProjectVersion[];
  qualityState: QualityState;
  progressStage: string;
  buildFiles: BuildFileProgress[];
  buildTimeline: string[];
  isBuilding: boolean;
  isGeneratingApp: boolean;
  isChatThinking: boolean;
  activityStartedAt: number | undefined;
  activityExplanation: string | undefined;
  partialBuild: { prompt: string; code: string; completedPaths: string[] } | null;
  durableQueueAccepted: boolean;
  workspaceIdentity: string;
} | null>(null);

const [progressStage, setProgressStage] = useState("Planning");
const [buildFiles, setBuildFiles] = useState<BuildFileProgress[]>([]);
const [buildTimeline, setBuildTimeline] = useState<string[]>([]);
const partialBuildRef = useRef<{ prompt: string; code: string; completedPaths: string[] } | null>(null);

const guestDraftHydratedRef = useRef(false);
const [versionMenuOpen, setVersionMenuOpen] = useState(false);
const [previewRuntime, setPreviewRuntime] = useState<{ status: "idle" | "pending" | "mounted" | "error"; message?: string; errorKind?: string }>({ status: "idle" });
const abortRef = useRef<AbortController | null>(null);
const activeRequestModeRef = useRef<"chat" | "build" | null>(null);
const durableQueueAcceptedRef = useRef(false);
const promptInputRef = useRef<HTMLTextAreaElement>(null);
const previousUserRef = useRef(false);
const [sidebarPinned, setSidebarPinned] = useState(true);
const [sidebarHidden, setSidebarHidden] = useState(false);
const [sidebarOverlayOpen, setSidebarOverlayOpen] = useState(false);
const [splitRatio, setSplitRatio] = useState(readSplitRatio);
const [chatPanelCollapsed, setChatPanelCollapsed] = useState(false);
const splitGroupRef = useRef<ImperativePanelGroupHandle>(null);
const lastSplitRatioRef = useRef(splitRatio);
const dragStartLayoutRef = useRef<number[]>([]);
const [activityStartedAt, setActivityStartedAt] = useState<number | undefined>(undefined);
const [activityExplanation, setActivityExplanation] = useState<string | undefined>(undefined);
const buildFilesRef = useRef<BuildFileProgress[]>([]);
const buildTimelineRef = useRef<string[]>([]);
const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
const savedProjectPreviewState = resolveWorkspacePreviewState({
  code: lastCode,
  isGenerating: isGeneratingApp,
  openingSavedProjectId,
});
const hasGeneratedAppCode = hasGeneratedAppSource(lastCode);
  const previewSource = useMemo(() => {
  if (
    isGeneratingApp &&
    workingCode?.trim() &&
    !validateGeneratedCode(workingCode, false)
  ) {
    return workingCode;
  }

  return lastCode;
}, [isGeneratingApp, workingCode, lastCode]);

useEffect(() => {
  if (!isGeneratingApp || !previewSource) return;
  if (previewSource === lastCode) return;

  setDoc(buildDocFromPrompt(prompt, previewSource));
}, [isGeneratingApp, previewSource, prompt, lastCode]);
const previewSource = useMemo(() => {
  if (
    isGeneratingApp &&
    workingCode?.trim() &&
    !validateGeneratedCode(workingCode, false)
  ) {
    return workingCode;
  }

  return lastCode;
}, [isGeneratingApp, workingCode, lastCode]);

useEffect(() => {
  if (!isGeneratingApp || !previewSource) return;
  if (previewSource === lastCode) return;

  setDoc(buildDocFromPrompt(prompt, previewSource));
}, [isGeneratingApp, previewSource, prompt, lastCode]);
  const showPreview = savedProjectPreviewState.showPreview;
const hasAppWorkspace = hasGeneratedAppCode || isGeneratingApp;

const hasStartedProject =
  Boolean(projectId) ||
  Boolean(lastCode) ||
  isGeneratingApp ||
  messages.length > 0;

useEffect(() => {
  if (view === "studio" && !hasAppWorkspace) {
    setSidebarHidden(false);
    setSidebarPinned(true);
    setSidebarOverlayOpen(false);
  }
}, [view, hasAppWorkspace]);

const [mobileStudioTab, setMobileStudioTab] = useState<"chat" | "preview">(initialState.mobileTab);

  // Restore the existing desktop layout state and listener.
  const [isDesktopLayout, setIsDesktopLayout] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches
  );

  useEffect(() => {
    const mediaQuery = window.matchMedia("(min-width: 1024px)");

    const updateLayout = () => {
      setIsDesktopLayout(mediaQuery.matches);
    };

    updateLayout();
    mediaQuery.addEventListener("change", updateLayout);

    return () => {
      mediaQuery.removeEventListener("change", updateLayout);
    };
  }, []);

  const [qualityState, setQualityState] = useState<QualityState>(emptyQualityState());
  const [manualFixing, setManualFixing] = useState(false);
  const runtimeIssuesRef = useRef<RuntimeIssue[]>([]);
const pendingBuildRef = useRef<{ title: string; provider: string; editMode: boolean; validationSummary: string; changeSummary?: string; memoryNote?: string } | null>(null);
  const repairAttemptsRefState = useRef<RepairAttempt[]>([]);
  const promptActivityTimer = useRef<number | undefined>(undefined);
  const wasGeneratingRef = useRef(false);

  useEffect(() => {
    // Only an actual build/edit steps the sidebar aside.
    if (shouldAutoHideSidebar(isGeneratingApp, wasGeneratingRef.current)) {
      setSidebarPinned(false);
      setSidebarHidden(true);
      setSidebarOverlayOpen(false);
    }

    wasGeneratingRef.current = isGeneratingApp;
  }, [isGeneratingApp]);

const captureStudioWorkspaceSnapshot = () => ({
    workspaceIdentity:
      workspaceIdentityRef.current ??
      (workspaceIdentityRef.current = crypto.randomUUID()),
    prompt,
    doc,
    projectTitle,
    titleManuallyEdited,
    lastCode,
    workingCode,
    changeBaseCode,
    projectId,
    projectUpdatedAt,
    projectThumbnail,
    activeBuildJobId: activeBuildJobIdRef.current,
    lastSyncedCode,
    lastSyncedPrompt: lastSyncedPromptRef.current,
    lastSyncedTitle: lastSyncedTitleRef.current,
    lastSyncedMessages: lastSyncedMessagesRef.current,
    messages: [...messages],
    versions: [...versions],
    qualityState,
    progressStage,
    buildFiles: [...buildFiles],
    buildTimeline: [...buildTimeline],
    isBuilding,
    isGeneratingApp,
    isChatThinking,
    activityStartedAt,
    activityExplanation,
    partialBuild: partialBuildRef.current
      ? {
          ...partialBuildRef.current,
          completedPaths: [...partialBuildRef.current.completedPaths],
        }
      : null,
    durableQueueAccepted: durableQueueAcceptedRef.current,
  });

const persistWorkspaceNavigation = (
  page: "studio" | "apps",
  selectedProjectId: string | null = null,
  studioProjectId = studioWorkspaceSnapshotRef.current?.projectId ?? null,
) => {
  if (!session?.user.id) return;
  writeWorkspaceNavigation({
    userId: session.user.id,
    page,
    selectedProjectId,
    studioProjectId,
  });
};

const createWorkspaceSnapshotFromProject = useCallback((
  project: StoredProject,
  projectVersions: LocalProjectVersion[],
  latestJob: DurableBuildJob | null,
) => {
  const isActive = Boolean(
    latestJob && ["queued", "running", "retrying"].includes(latestJob.status),
  );
  const buildFiles = Array.isArray(latestJob?.build_files)
    ? latestJob.build_files as unknown as BuildFileProgress[]
    : [];
  const buildTimeline = Array.isArray(latestJob?.build_timeline)
    ? latestJob.build_timeline.filter((item): item is string => typeof item === "string")
    : [];

  return {
    workspaceIdentity: project.id,
    prompt: isActive ? "" : project.prompt,
    doc: buildDocFromPrompt(project.prompt, project.code),
    projectTitle: project.title,
    titleManuallyEdited: project.title !== "Untitled Project",
    lastCode: project.code,
    workingCode: latestJob?.working_code || project.code,
    changeBaseCode: null,
    projectId: project.id,
    projectUpdatedAt: project.updated_at,
    projectThumbnail: project.thumbnail,
    activeBuildJobId: isActive ? latestJob?.id ?? null : null,
    lastSyncedCode: project.code,
    lastSyncedPrompt: project.prompt,
    lastSyncedTitle: project.title,
    lastSyncedMessages: JSON.stringify(project.messages),
    messages: [...project.messages],
    versions: [...projectVersions],
    qualityState: emptyQualityState(),
    progressStage: latestJob?.current_stage || "Planning",
    buildFiles,
    buildTimeline,
    isBuilding: isActive,
    isGeneratingApp: isActive,
    isChatThinking: false,
    activityStartedAt: latestJob ? Date.parse(latestJob.created_at) : undefined,
    activityExplanation: undefined,
    partialBuild: null,
    durableQueueAccepted: isActive,
  };
}, []);

const persistProject = (
  input: Parameters<typeof persistProjectWithBase>[0],
) =>
  persistProjectWithBase({
    ...input,
    baseTitle:
      input.baseTitle ?? lastSyncedTitleRef.current ?? undefined,
    basePrompt:
      input.basePrompt ?? lastSyncedPromptRef.current ?? undefined,
    baseCode: input.baseCode ?? lastSyncedCode ?? undefined,
  });

const syncOpenedSavedProject = (project: StoredProject) => {
  const pending = pendingSavedProjectRef.current;
  if (pending?.project.id === project.id) {
    pendingSavedProjectRef.current = { ...pending, project };
  }
  setViewedSavedProject((current) =>
    current?.project.id === project.id ? { ...current, project } : current,
  );
};

const persistWorkspaceSnapshot = async (snapshot: NonNullable<typeof studioWorkspaceSnapshotRef.current>) => {
  const userId = session?.user.id;
  const code = snapshot.workingCode ?? snapshot.lastCode ?? snapshot.partialBuild?.code ?? "";
  const meaningful = hasMeaningfulStudioWork({
    prompt: snapshot.prompt,
    code,
    messages: snapshot.messages,
    hasUserContent: snapshot.titleManuallyEdited,
    hasActiveBuild:
      snapshot.isBuilding ||
      snapshot.isGeneratingApp ||
      snapshot.durableQueueAccepted ||
      Boolean(snapshot.partialBuild),
  });

  if (!meaningful) return;
  if (!userId) throw new Error("Sign in to save this Studio workspace before switching projects.");

  const inFlight = workspaceSaveInFlightRef.current;
  if (inFlight) {
    await inFlight.promise;
    if (inFlight.snapshot === snapshot) return;
    if (inFlight.snapshot.workspaceIdentity === snapshot.workspaceIdentity) {
      snapshot.projectId = inFlight.snapshot.projectId;
      snapshot.projectUpdatedAt = inFlight.snapshot.projectUpdatedAt;
      snapshot.lastSyncedCode = inFlight.snapshot.lastSyncedCode;
      snapshot.lastSyncedPrompt = inFlight.snapshot.lastSyncedPrompt;
      snapshot.lastSyncedTitle = inFlight.snapshot.lastSyncedTitle;
      snapshot.lastSyncedMessages = inFlight.snapshot.lastSyncedMessages;
    }
    return persistWorkspaceSnapshot(snapshot);
  }

  const pending = (async () => {
    let createId: string | undefined;
    if (!snapshot.projectId) {
      createId = getWorkspaceCreateId(
        workspaceCreateIdsRef.current,
        snapshot.workspaceIdentity,
      );
    }
    const savedId = await persistProject({
      projectId: snapshot.projectId,
      createId,
      userId,
      title: snapshot.projectTitle,
      prompt: snapshot.prompt,
      code,
      messages: snapshot.messages,
      expectedUpdatedAt: snapshot.projectUpdatedAt ?? undefined,
    });

    snapshot.projectId = savedId;
    const savedProject = await loadProject(savedId, userId);
    const savedVersions = await loadProjectVersions(savedId, userId);
    const savedVersionIds = new Set(savedVersions.map((version) => version.id));
    for (const version of snapshot.versions) {
      if (savedVersionIds.has(version.id)) continue;
      await createProjectVersion({
        projectId: savedId,
        userId,
        code: version.code,
        prompt: version.prompt,
        id: version.id,
      });
    }
    snapshot.projectUpdatedAt = savedProject.updated_at;
    snapshot.lastSyncedCode = savedProject.code;
    snapshot.lastSyncedPrompt = savedProject.prompt;
    snapshot.lastSyncedTitle = savedProject.title;
    snapshot.lastSyncedMessages = JSON.stringify(savedProject.messages);
  })();
  workspaceSaveInFlightRef.current = { snapshot, promise: pending };

  try {
    await pending;
  } finally {
    if (workspaceSaveInFlightRef.current?.promise === pending) {
      workspaceSaveInFlightRef.current = null;
    }
  }
};

const applyStudioWorkspaceSnapshot = useCallback((
  snapshot: NonNullable<typeof studioWorkspaceSnapshotRef.current>,
) => {
  setPrompt(snapshot.prompt);
  setDoc(snapshot.doc);
  setProjectTitle(snapshot.projectTitle);
  setTitleManuallyEdited(snapshot.titleManuallyEdited);
  setLastCode(snapshot.lastCode);
  setWorkingCode(snapshot.workingCode);
  setChangeBaseCode(snapshot.changeBaseCode);
  setProjectId(snapshot.projectId);
  setProjectUpdatedAt(snapshot.projectUpdatedAt);
  setProjectThumbnail(snapshot.projectThumbnail);
  activeBuildJobIdRef.current = snapshot.activeBuildJobId;
  setLastSyncedCode(snapshot.lastSyncedCode);

  lastSyncedPromptRef.current = snapshot.lastSyncedPrompt;
  lastSyncedTitleRef.current = snapshot.lastSyncedTitle;
  lastSyncedMessagesRef.current = snapshot.lastSyncedMessages;
  promptDirtyRef.current = false;

  setMessages([...snapshot.messages]);
  setVersions([...snapshot.versions]);
  setQualityState(snapshot.qualityState);

  setProgressStage(snapshot.progressStage);
  setBuildFiles([...snapshot.buildFiles]);
  buildFilesRef.current = [...snapshot.buildFiles];
  setBuildTimeline([...snapshot.buildTimeline]);
  buildTimelineRef.current = [...snapshot.buildTimeline];

  setIsBuilding(snapshot.isBuilding);
  setIsGeneratingApp(snapshot.isGeneratingApp);
  setIsChatThinking(snapshot.isChatThinking);
  setActivityStartedAt(snapshot.activityStartedAt);
  setActivityExplanation(snapshot.activityExplanation);

  partialBuildRef.current = snapshot.partialBuild
    ? {
        ...snapshot.partialBuild,
        completedPaths: [...snapshot.partialBuild.completedPaths],
      }
    : null;

  durableQueueAcceptedRef.current = snapshot.durableQueueAccepted;
  workspaceIdentityRef.current = snapshot.workspaceIdentity;
}, []);

const activateSavedProject = useCallback((
  project: StoredProject,
  projectVersions: LocalProjectVersion[],
  latestJob: DurableBuildJob | null,
  selectionId: number,
) => {
  const activeJob =
    latestJob &&
    ["paused", "queued", "running", "retrying"].includes(latestJob.status)
      ? latestJob
      : null;
  const snapshot = createWorkspaceSnapshotFromProject(
    project,
    projectVersions,
    latestJob,
  );

  applyStudioWorkspaceSnapshot(snapshot);
  openedSavedProjectRef.current = true;
  pendingSavedProjectRef.current = {
    project,
    versions: projectVersions,
    activeJob,
    selectionId,
  };
  setViewedSavedProject({ project, versions: projectVersions, activeJob });
  setMobileStudioTab(
    initialMobileTabForSavedProject(project.code, Boolean(activeJob)),
  );
  setView("apps");
  setSidebarActiveView("apps");
  setSidebarPinned(true);
  setSidebarHidden(false);
  setSidebarOverlayOpen(false);
  setMobileSidebarOpen(false);
}, [applyStudioWorkspaceSnapshot, createWorkspaceSnapshotFromProject]);

const restoreStudioWorkspaceSnapshot = () => {
  const snapshot = studioWorkspaceSnapshotRef.current;
  if (!snapshot) return;

  applyStudioWorkspaceSnapshot(snapshot);
  openedSavedProjectRef.current = false;
  studioWorkspaceSnapshotRef.current = null;
};

const navigateView = async (next: ViewKey) => {
  const navigationRequest = ++viewNavigationRequestRef.current;
  const returningToSavedWorkspace =
    next === "studio" && view === "apps" && Boolean(viewedSavedProject);
  const restoringPreviousStudioWorkspace =
    next === "studio" &&
    view === "apps" &&
    Boolean(studioWorkspaceSnapshotRef.current);

  if (
    next === "apps" &&
    view === "studio" &&
    !openedSavedProjectRef.current
  ) {
    const snapshot = captureStudioWorkspaceSnapshot();
    const code = snapshot.workingCode ?? snapshot.lastCode ?? snapshot.partialBuild?.code ?? "";
    const meaningful = hasMeaningfulStudioWork({
      prompt: snapshot.prompt,
      code,
      messages: snapshot.messages,
      hasUserContent: snapshot.titleManuallyEdited,
      hasActiveBuild:
        snapshot.isBuilding ||
        snapshot.isGeneratingApp ||
        snapshot.durableQueueAccepted ||
        Boolean(snapshot.partialBuild),
    });

    if (meaningful && session?.user.id) {
      try {
        await persistWorkspaceSnapshot(snapshot);
        if (snapshot.projectId) {
          await saveStudioSessionState({
            userId: session.user.id,
            projectId: snapshot.projectId,
            title: snapshot.projectTitle,
            prompt: snapshot.prompt,
            messages: snapshot.messages,
            activeBuildJobId: snapshot.activeBuildJobId,
          });
        }
      } catch (error) {
        toast({
          title: "Studio workspace could not be saved",
          description: error instanceof Error ? error.message : "Please retry before switching projects.",
          variant: "destructive",
        });
        return;
      }
    }
    if (navigationRequest !== viewNavigationRequestRef.current) return;

    studioWorkspaceSnapshotRef.current = snapshot;
  }

  if (viewedSavedProject && next !== "studio") {
    setViewedSavedProject(null);
  }
  const workspaceToRestore = studioWorkspaceSnapshotRef.current;
  if (restoringPreviousStudioWorkspace && workspaceToRestore) {
    if (session?.user.id) {
      try {
        await saveStudioSessionState({
          userId: session.user.id,
          projectId: workspaceToRestore.projectId,
          title: workspaceToRestore.projectTitle,
          prompt: workspaceToRestore.prompt,
          messages: workspaceToRestore.messages,
          activeBuildJobId: workspaceToRestore.activeBuildJobId,
        });
      } catch (error) {
        toast({
          title: "Studio session could not be synced",
          description: error instanceof Error ? error.message : "The restored workspace remains available on this device.",
          variant: "destructive",
        });
      }
    }
    if (navigationRequest !== viewNavigationRequestRef.current) return;
    restoreStudioWorkspaceSnapshot();
  }
  if (navigationRequest !== viewNavigationRequestRef.current) return;

  if (returningToSavedWorkspace) setViewedSavedProject(null);

  setSidebarHidden(false);
  setSidebarPinned(true);

  setView(next);
  setSidebarActiveView(next);
  setSidebarOverlayOpen(false);
  setMobileSidebarOpen(false);

  if (next === "studio" || next === "apps") {
    persistWorkspaceNavigation(
      next,
      next === "apps" && !returningToSavedWorkspace
        ? viewedSavedProject?.project.id ?? null
        : null,
    );
  }
};
  useEffect(() => {
    if (!isBuilding && !partialBuildRef.current) setWorkingCode(lastCode);
  }, [isBuilding, lastCode]);

  useEffect(() => {
    if (session?.provider_token && sessionStorage.getItem("appigen.github.connect.pending")) {
      sessionStorage.removeItem("appigen.github.connect.pending");
      setGithubOpen(true);
    }
  }, [session]);

  useEffect(() => {
    if (recoveryPending) setAuthOpen(true);
  }, [recoveryPending]);
useEffect(() => {
  if (!authReady) return;

  if (user) {
    guestDraftHydratedRef.current = false;
    return;
  }

  if (guestDraftHydratedRef.current) return;
  guestDraftHydratedRef.current = true;

  if (!readAppPreferences().autoDraft) return;

  const draft = readProjectDraft();
  const recovery = draft?.buildRecovery;

  if (!draft || draft.ownerId || !recovery || !draft.code) return;

  setProjectId(draft.projectId);
  setProjectTitle(draft.title || "Untitled Project");
  setPrompt(recovery.prompt);
  setLastCode(draft.code);
  setWorkingCode(draft.code);
  setDoc(buildDocFromPrompt(recovery.prompt));
  setMessages(draft.messages ?? []);
  setVersions(draft.versions ?? []);
  setBuildFiles(
    recovery.buildFiles.map((file) => ({
      ...file,
      status: file.status as BuildFileProgress["status"],
    }))
  );
 setBuildTimeline(recovery.buildTimeline ?? []);
buildFilesRef.current = recovery.buildFiles.map((file) => ({
  ...file,
  status: file.status as BuildFileProgress["status"],
}));
buildTimelineRef.current = recovery.buildTimeline ?? [];
setProgressStage(recovery.currentStage || "Paused");
  partialBuildRef.current = {
    prompt: recovery.prompt,
    code: draft.code,
    completedPaths: recovery.completedPaths ?? [],
  };

  setMobileStudioTab("chat");

  toast({
    title: "Build recovery available",
    description: "Completed files have been restored. Resend the same prompt to continue.",
  });
}, [authReady, user]);
  const chatKey = projectId || "local:current";
  useEffect(() => {
    if (authReady && !user) writeProjectMessages(chatKey, messages);
  }, [authReady, chatKey, messages, user]);
  useEffect(() => {
    if (!authReady || user) return;
    if (!readAppPreferences().autoDraft) {
      const existingDraft = readProjectDraft();
    if (existingDraft?.code) writeProjectDraft({ ...existingDraft, prompt: "", buildRecovery: null, updatedAt: Date.now() });
      else discardProjectDraft();
      return;
    }
   const existingDraft = readProjectDraft();
if (existingDraft?.ownerId || existingDraft?.buildRecovery) return;
    writeProjectDraft({ projectId, title: projectTitle, prompt, code: lastCode, messages, versions, updatedAt: Date.now() });
  }, [authReady, user, projectId, projectTitle, prompt, lastCode, messages, versions]);
  const [accountProjectLoading, setAccountProjectLoading] = useState(false);
  useEffect(() => {
    if (!authReady) return;
      workspaceIdentityRef.current = crypto.randomUUID();
      workspaceCreateIdsRef.current.clear();
    projectSelectionRequestRef.current += 1;
    viewNavigationRequestRef.current += 1;
    openedSavedProjectRef.current = false;
    pendingSavedProjectRef.current = null;
    studioWorkspaceSnapshotRef.current = null;
    activeBuildJobIdRef.current = null;
    setOpeningSavedProjectId(null);
    setViewedSavedProject(null);
    if (!user || !session?.user.id) {
      if (previousUserRef.current) {
        setProjectId(null);
        setProjectUpdatedAt(null);
        setLastSyncedCode(null);
        setProjectTitle("Untitled Project");
        setTitleManuallyEdited(false);
        setPrompt("");
        setLastCode(null);
        setMessages([]);
        setVersions([]);
        setDoc(buildDocFromPrompt(""));
      }
      setView("studio");
      setSidebarActiveView("studio");
      previousUserRef.current = false;
      setAccountProjectLoading(false);
      return;
    }
    setProjectId(null);
    setProjectUpdatedAt(null);
    setLastSyncedCode(null);
    setProjectTitle("Untitled Project");
    setTitleManuallyEdited(false);
    setPrompt("");
    setLastCode(null);
    setMessages([]);
    setVersions([]);
    setDoc(buildDocFromPrompt(""));
    previousUserRef.current = true;
    // Start signed-in users with a clean Studio. Saved projects are opened explicitly from My Apps.
    setAccountProjectLoading(false);
  }, [authReady, session?.user.id]);
  useEffect(() => {
    if (!authReady || !session?.user.id) return;

    let disposed = false;
    const userId = session.user.id;

    const restoreStudioSession = async () => {
      studioSessionHydratingRef.current = true;
      const restoreRequestId = projectSelectionRequestRef.current;

      try {
        const navigation = readWorkspaceNavigation(userId);
        const saved = await loadStudioSession(userId);
        if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;

        if (saved) {
          lastStudioSessionSerializedRef.current = JSON.stringify({
            project_id: saved.project_id,
            title: saved.title,
            prompt: saved.prompt,
            messages: saved.messages,
            active_build_job_id: saved.active_build_job_id,
          });
          activeBuildJobIdRef.current = saved.active_build_job_id;

          setProjectTitle(saved.title || "Untitled Project");
          setTitleManuallyEdited(Boolean(saved.title && saved.title !== "Untitled Project"));
          setPrompt(saved.prompt || "");
          setMessages(saved.messages || []);

          if (saved.project_id) {
            const project = await loadProject(saved.project_id, userId);
            if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;
            writeProjectMemory(
              project.id,
              normalizeProjectMemory(project.project_memory, project.id, project.id),
            );

            const projectVersions = await loadProjectVersions(project.id, userId);
            if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;

            const latestJob = await loadLatestBuildJob(project.id, userId);
            if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;

            const matchingJob =
              latestJob &&
              ["queued", "running", "retrying"].includes(latestJob.status) &&
              saved.active_build_job_id !== latestJob.id
                ? null
                : latestJob;
            const snapshot = createWorkspaceSnapshotFromProject(project, projectVersions, matchingJob);
            applyStudioWorkspaceSnapshot(snapshot);
            setProjectThumbnail(project.thumbnail);
          } else {
            activeBuildJobIdRef.current = null;
            setProjectId(null);
            setLastCode(null);
            setWorkingCode(null);
            setVersions([]);
            setDoc(buildDocFromPrompt(saved.prompt || ""));
          }

          promptDirtyRef.current = false;
        }

        if (
          navigation?.studioProjectId &&
          navigation.studioProjectId !== saved?.project_id &&
          navigation.studioProjectId !== navigation.selectedProjectId
        ) {
          const [studioProject, studioVersions, studioJob] = await Promise.all([
            loadProject(navigation.studioProjectId, userId),
            loadProjectVersions(navigation.studioProjectId, userId),
            loadLatestBuildJob(navigation.studioProjectId, userId),
          ]);
          if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;
          studioWorkspaceSnapshotRef.current = createWorkspaceSnapshotFromProject(
            studioProject,
            studioVersions,
            studioJob,
          );
        }

        if (navigation?.page === "apps" && navigation.selectedProjectId) {
          const [selectedProject, selectedVersions, selectedJob] = await Promise.all([
            loadProject(navigation.selectedProjectId, userId),
            loadProjectVersions(navigation.selectedProjectId, userId),
            loadLatestBuildJob(navigation.selectedProjectId, userId),
          ]);
          if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;
          const projectMemory = await loadProjectMemory(selectedProject.id, userId);
          if (disposed || restoreRequestId !== projectSelectionRequestRef.current || openedSavedProjectRef.current) return;
          writeProjectMemory(selectedProject.id, projectMemory);
          setProjectThumbnail(selectedProject.thumbnail);
          activateSavedProject(
            selectedProject,
            selectedVersions,
            selectedJob,
            restoreRequestId,
          );
        } else if (navigation) {
          setView(navigation.page);
          setSidebarActiveView(navigation.page);
        }
      } catch (error) {
        console.warn("Could not restore Studio session", error);
      } finally {
        studioSessionHydratingRef.current = false;
      }
    };

    void restoreStudioSession();

    return () => {
      disposed = true;
      studioSessionHydratingRef.current = false;
   
    };
  }, [
    authReady,
    session?.user.id,
    activateSavedProject,
    applyStudioWorkspaceSnapshot,
    createWorkspaceSnapshotFromProject,
  ]);
    useEffect(() => {
    if (!authReady || !session?.user.id) return;

    let disposed = false;
    const userId = session.user.id;

    const unsubscribe = subscribeToStudioSession(userId, (remote) => {
      void (async () => {
        if (!isNewerStudioSession(userId, remote)) return;
        const remoteMessages = Array.isArray(remote.messages) ? remote.messages : [];
        
        const remoteSnapshot = JSON.stringify({
          project_id: remote.project_id,
          title: remote.title,
          prompt: remote.prompt,
          messages: remoteMessages,
          active_build_job_id: remote.active_build_job_id,
        });

        if (remoteSnapshot === lastStudioSessionSerializedRef.current) {
          acceptRemoteStudioSession(userId, remote);
          return;
        }
        if (studioSessionHydratingRef.current) return;

const wasViewingSavedProject = openedSavedProjectRef.current;
const studioSnapshot = wasViewingSavedProject
  ? studioWorkspaceSnapshotRef.current
  : null;

// Preserve the previous Studio workspace in My Apps before switching tabs.
if (studioSnapshot && !studioSnapshot.projectId) {
  const hasStudioContent = Boolean(
    studioSnapshot.lastCode?.trim() ||
    studioSnapshot.workingCode?.trim() ||
    studioSnapshot.prompt.trim() ||
    studioSnapshot.messages.some(
      (message) => message.role === "user" && message.content.trim()
    ) ||
    studioSnapshot.isBuilding ||
    studioSnapshot.isGeneratingApp ||
    studioSnapshot.partialBuild
  );

  if (hasStudioContent) {
    try {
      const savedStudioId = await persistProject({
        projectId: null,
        userId,
        title: studioSnapshot.projectTitle,
        prompt: studioSnapshot.prompt,
        code:
          studioSnapshot.workingCode ??
          studioSnapshot.lastCode ??
          studioSnapshot.partialBuild?.code ??
          "",
        messages: studioSnapshot.messages,
      });

      const savedStudioProject = await loadProject(savedStudioId, userId);

      studioSnapshot.projectId = savedStudioId;
      studioSnapshot.projectUpdatedAt = savedStudioProject.updated_at;
      studioSnapshot.lastSyncedCode = savedStudioProject.code;
      studioSnapshot.lastSyncedPrompt = savedStudioProject.prompt;
      studioSnapshot.lastSyncedTitle = savedStudioProject.title;
      studioSnapshot.lastSyncedMessages = JSON.stringify(
        savedStudioProject.messages
      );
    } catch (error) {
      toast({
        title: "Studio workspace could not be saved",
        description:
          error instanceof Error
            ? error.message
            : "Please retry. Your existing workspace is still open.",
        variant: "destructive",
      });
      return;
    }
  }
}

const activateStudioView = () => {
  if (!wasViewingSavedProject) return;

  openedSavedProjectRef.current = false;
  studioWorkspaceSnapshotRef.current = null;

  setViewedSavedProject(null);
  setView("studio");
  setSidebarActiveView("studio");
  setSidebarPinned(true);
  setSidebarHidden(false);
  setSidebarOverlayOpen(false);
  setMobileSidebarOpen(false);
};

const isRemoteStudioReset =
  !remote.project_id &&
  remote.title === "Untitled Project" &&
  !remote.prompt?.trim() &&
  remoteMessages.length === 0;

if (isRemoteStudioReset && projectId && !wasViewingSavedProject) {
  const canonical = acceptRemoteStudioSession(userId, remote) ?? remote;
  lastStudioSessionSerializedRef.current = JSON.stringify({
    project_id: canonical.project_id,
    title: canonical.title,
    prompt: canonical.prompt,
    messages: canonical.messages,
    active_build_job_id: canonical.active_build_job_id,
  });
  resetDeletedProject();
  return;
}

const localSnapshot = JSON.stringify({
  project_id: projectId,
  title: currentTitleRef.current,
  prompt: currentPromptRef.current,
  messages: currentMessagesRef.current,
  active_build_job_id: activeBuildJobIdRef.current,
});

if (
  !wasViewingSavedProject &&
  lastStudioSessionSerializedRef.current !== null &&
  localSnapshot !== lastStudioSessionSerializedRef.current
) {
  if (lastRemoteSessionConflictRef.current !== remote.updated_at) {
    lastRemoteSessionConflictRef.current = remote.updated_at;
    toast({
      title: "Studio changed in another session",
      description:
        "Your local workspace is preserved. Review the latest session before continuing to avoid replacing newer changes.",
      variant: "destructive",
    });
  }
  return;
}
        activateStudioView();
   
        try {
          if (remote.project_id) {
            const project = await loadProject(remote.project_id, userId);
            if (disposed || openedSavedProjectRef.current) return;

            writeProjectMemory(
              project.id,
              normalizeProjectMemory(project.project_memory, project.id, project.id),
            );

            const projectVersions = await loadProjectVersions(project.id, userId);

            if (
              disposed ||
              openedSavedProjectRef.current ||
              !isNewerStudioSession(userId, remote)
            ) {
              return;
            }
            setProjectId(project.id);
            setProjectUpdatedAt(project.updated_at);
            setProjectTitle(project.title);
            setPrompt(remote.prompt || "");
            setLastCode(project.code);
            setWorkingCode(project.code);
            setMessages(project.messages);
            setVersions(projectVersions);
            setDoc(buildDocFromPrompt(project.prompt, project.code));

            setLastSyncedCode(project.code);
            lastSyncedPromptRef.current = project.prompt;
            lastSyncedTitleRef.current = project.title;
            lastSyncedMessagesRef.current = JSON.stringify(project.messages);
          } else {
            setProjectId(null);
            setProjectUpdatedAt(null);
            setProjectTitle(remote.title || "Untitled Project");
            setPrompt(remote.prompt || "");
            setLastCode(null);
            setWorkingCode(null);
            setMessages(remoteMessages);
            setVersions([]);
            setDoc(buildDocFromPrompt(remote.prompt || ""));
            setLastSyncedCode(null);
            lastSyncedPromptRef.current = remote.prompt || "";
            lastSyncedTitleRef.current = remote.title || "Untitled Project";
            lastSyncedMessagesRef.current = JSON.stringify(remoteMessages);
          }

          activeBuildJobIdRef.current = remote.active_build_job_id;
          const canonical = acceptRemoteStudioSession(userId, remote) ?? remote;
          lastStudioSessionSerializedRef.current = JSON.stringify({
            project_id: canonical.project_id,
            title: canonical.title,
            prompt: canonical.prompt,
            messages: canonical.messages,
            active_build_job_id: canonical.active_build_job_id,
          });
          promptDirtyRef.current = false;
        } catch (error) {
          console.warn("Could not apply remote Studio session", error);
        }
      })();
    });

    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [authReady, session?.user.id, projectId]);
  
  useEffect(() => {
  if (!authReady || !session?.user.id) return;
  if (studioSessionHydratingRef.current || openedSavedProjectRef.current) return;

  const userId = session.user.id;

  const snapshot = JSON.stringify({
    project_id: projectId,
    title: projectTitle,
    prompt,
    messages,
    active_build_job_id: activeBuildJobIdRef.current,
  });

  if (snapshot === lastStudioSessionSerializedRef.current) return;

  const timeoutId = window.setTimeout(() => {
    if (studioSessionHydratingRef.current || openedSavedProjectRef.current) return;

    void saveStudioSessionState({
      userId,
      projectId,
      title: projectTitle,
      prompt,
      messages,
      activeBuildJobId: activeBuildJobIdRef.current,
    })
      .then(() => {
        lastStudioSessionSerializedRef.current = snapshot;
      })
      .catch((error) => {
        console.warn("Could not auto-save Studio session", error);
      if (!(error instanceof StudioSessionConflictError)) {
        toast({
          title: "Studio session could not be synced",
          description:
            error instanceof Error ? error.message : "Your local workspace is preserved. Retry after reconnecting.",
          variant: "destructive",
        });
      }
      });
  }, 600);

  return () => window.clearTimeout(timeoutId);
}, [
  authReady,
  session?.user.id,
  projectId,
  projectTitle,
  prompt,
  messages,
  saveStudioSessionState,
]);

  useEffect(() => {
    if (!authReady || !session?.user.id) return;

    let disposed = false;
    const restoringJobs = new Set<string>();

    const restoreActiveBuild = async (job: DurableBuildJob) => {
      if (disposed || job.user_id !== session.user.id || openedSavedProjectRef.current) return;
      if (restoringJobs.has(job.id)) return;
      restoringJobs.add(job.id);

      let restored = false;
      try {
        const savedSession = await loadStudioSession(session.user.id);
        if (disposed) return;
        if (!savedSession || !shouldRestoreActiveBuild(job, {
          userId: session.user.id,
          activeJobId: savedSession.active_build_job_id,
          currentProjectId: currentProjectIdRef.current,
          isSavedProjectOpen: openedSavedProjectRef.current,
        })) return;

        const project = await loadProject(job.project_id, session.user.id);
        if (disposed || openedSavedProjectRef.current) return;

        writeProjectMemory(
          project.id,
          normalizeProjectMemory(project.project_memory, project.id, project.id),
        );

        const projectVersions = await loadProjectVersions(
          job.project_id,
          session.user.id,
        );
        if (disposed || openedSavedProjectRef.current) return;

        setProjectId(project.id);
        setProjectUpdatedAt(project.updated_at);
        setProjectTitle(project.title);
        setTitleManuallyEdited(true);
        setProjectThumbnail(project.thumbnail);
        setPrompt(savedSession.prompt || "");
        setLastCode(project.code);
        setWorkingCode(job.working_code || project.code);
        setMessages(project.messages);
        setVersions(projectVersions);
        setDoc(buildDocFromPrompt(project.prompt, project.code));

        setLastSyncedCode(project.code);
        lastSyncedPromptRef.current = project.prompt;
        lastSyncedTitleRef.current = project.title;
        lastSyncedMessagesRef.current = JSON.stringify(project.messages);
        promptDirtyRef.current = false;

        activeBuildJobIdRef.current = job.id;
        durableQueueAcceptedRef.current = true;
        setIsBuilding(true);
        setIsGeneratingApp(true);
        setProgressStage(job.current_stage || "Building");
setActivityStartedAt(Date.parse(job.created_at));
        setBuildFiles(
          Array.isArray(job.build_files)
            ? job.build_files as unknown as BuildFileProgress[]
            : [],
        );

        setBuildTimeline(
          Array.isArray(job.build_timeline)
            ? job.build_timeline.filter(
                (item): item is string => typeof item === "string",
              )
            : [],
        );
        restored = true;
      } catch (error) {
        console.warn("Could not restore active build on this device", error);
      } finally {
        if (!restored) restoringJobs.delete(job.id);
      }
    };

    const unsubscribe = subscribeToActiveBuildJobs(
      session.user.id,
      (job) => {
        void restoreActiveBuild(job);
      },
    );
const unsubscribeSession = subscribeToStudioSession(
  session.user.id,
  (studio) => {
    if (!studio.active_build_job_id) return;

    void loadLatestActiveBuildJob(session.user.id)
      .then((job) => {
        if (job?.id === studio.active_build_job_id) {
          return restoreActiveBuild(job);
        }
      })
      .catch((error) => {
        console.warn("Could not restore build after session update", error);
      });
  },
);
    void loadLatestActiveBuildJob(session.user.id)
      .then((job) => {
        if (job) void restoreActiveBuild(job);
      })
      .catch((error) => {
        console.warn("Could not find an active account build", error);
      });

   return () => {
  disposed = true;
  unsubscribe();
  unsubscribeSession();
};
  }, [authReady, session?.user.id]);


  useEffect(() => {
    if (!authReady || !session?.user.id) return;
    let disposed = false;
    const refreshActiveProject = async (changedProjectId?: string) => {
      if (!projectId || (changedProjectId && changedProjectId !== projectId)) return;
      if (document.activeElement?.id === "app-prompt") return;
      try {
        const remote = await loadProject(projectId, session.user.id);
        if (disposed) return;
        const remoteChanged = remote.code !== lastSyncedCode;
        const localAlsoChanged = lastCode !== lastSyncedCode;
        const remotePromptChanged = remote.prompt !== lastSyncedPromptRef.current;
   const localPromptChanged = promptDirtyRef.current;
        const remoteTitleChanged = remote.title !== lastSyncedTitleRef.current;
        const localTitleChanged = currentTitleRef.current !== lastSyncedTitleRef.current;
        const remoteMessagesChanged = JSON.stringify(remote.messages) !== lastSyncedMessagesRef.current;
        const localMessagesChanged = JSON.stringify(currentMessagesRef.current) !== lastSyncedMessagesRef.current;
        if (promptDirtyRef.current && remote.prompt !== currentPromptRef.current) return;
        if (
          (remoteChanged && localAlsoChanged && remote.code !== lastCode) ||
          (remotePromptChanged && localPromptChanged && remote.prompt !== currentPromptRef.current) ||
          (remoteTitleChanged && localTitleChanged && remote.title !== currentTitleRef.current) ||
          (remoteMessagesChanged && localMessagesChanged && JSON.stringify(remote.messages) !== JSON.stringify(currentMessagesRef.current))
        ) {
          toast({ title: "Project updated elsewhere", description: "Another session saved changes. Your local unsaved work was kept; reload the project to compare.", variant: "destructive" });
          return;
        }
        setProjectTitle(remote.title);
        setTitleManuallyEdited(remote.title !== "Untitled Project");
      
        setLastCode(remote.code);
        setLastSyncedCode(remote.code);
        setProjectUpdatedAt(remote.updated_at);
        lastSyncedPromptRef.current = remote.prompt;
        lastSyncedTitleRef.current = remote.title;
        lastSyncedMessagesRef.current = JSON.stringify(remote.messages);
        setMessages(remote.messages);
        setDoc(buildDocFromPrompt(remote.prompt, remote.code));
        const remoteVersions = await loadProjectVersions(remote.id, session.user.id);
        if (disposed) return;
        setVersions(remoteVersions);
      } catch (error) {
        if (disposed) return;
        if (
          (typeof error === "object" && error !== null && "code" in error && error.code === "PGRST116") ||
          (error instanceof Error && /not found|deleted|changed|json object requested|0 rows/i.test(error.message))
        ) {
          setProjectId(null);
          setProjectTitle("Untitled Project");
          setPrompt("");
          setLastCode(null);
          setLastSyncedCode(null);
          setProjectUpdatedAt(null);
          setMessages([]);
          setVersions([]);
          setDoc(buildDocFromPrompt(""));
          toast({ title: "Project deleted elsewhere", description: "This project was removed from your workspace." });
        }
      }
    };
    const refreshOnFocus = () => {
      if (document.visibilityState === "visible") void refreshActiveProject();
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshOnFocus);
    const unsubscribe = subscribeToProjectSync(session.user.id, {
      refreshProjects: async () => {},
      refreshProject: refreshActiveProject,
      refreshVersions: async (changedProjectId) => {
        if (changedProjectId !== projectId) return;
        const remoteVersions = await loadProjectVersions(changedProjectId, session.user.id);
        if (!disposed) setVersions(remoteVersions);
      },
      onDisconnected: () => { void refreshActiveProject(); },
    });
    return () => {
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshOnFocus);
      disposed = true;
      unsubscribe();
    };
  }, [authReady, session?.user.id, projectId, lastCode, lastSyncedCode]);
  useEffect(() => {
    if (!authReady || !session?.user.id || !projectId) return;

    let disposed = false;

    const applyDurableJob = async (job: DurableBuildJob) => {
      if (disposed) return;

      const active = ["queued", "running", "retrying"].includes(job.status);
      if (job.user_id !== session.user.id || job.project_id !== projectId) return;
      if (activeBuildJobIdRef.current && activeBuildJobIdRef.current !== job.id) return;
      if (active && activeBuildJobIdRef.current !== job.id) return;
      activeBuildJobIdRef.current = active ? job.id : null;

      if (active) {
        durableQueueAcceptedRef.current = true;
        setIsBuilding(true);
        setIsGeneratingApp(true);
        setActivityStartedAt(Date.parse(job.created_at));
        setProgressStage(job.current_stage || "Building");

        setBuildFiles(
          Array.isArray(job.build_files)
            ? job.build_files as unknown as BuildFileProgress[]
            : []
        );

        setBuildTimeline(
          Array.isArray(job.build_timeline)
            ? job.build_timeline.filter((item): item is string => typeof item === "string")
            : []
        );

        if (job.working_code) {
          setWorkingCode(job.working_code);
        }

        return;
      }

      if (job.status === "completed") {
        durableQueueAcceptedRef.current = false;
        setIsBuilding(false);
        setIsGeneratingApp(false);
        setProgressStage("Completed");

        try {
          const remote = await loadProject(projectId, session!.user.id);
          if (disposed) return;

          setProjectTitle(remote.title);
          setTitleManuallyEdited(true);
        
          setLastCode(remote.code);
          setWorkingCode(remote.code);
          setLastSyncedCode(remote.code);
          setProjectUpdatedAt(remote.updated_at);
          lastSyncedPromptRef.current = remote.prompt;
          lastSyncedTitleRef.current = remote.title;
          lastSyncedMessagesRef.current = JSON.stringify(remote.messages);
          setMessages(remote.messages);
          setDoc(buildDocFromPrompt(remote.prompt, remote.code));

          const remoteVersions = await loadProjectVersions(remote.id, session!.user.id);
          if (!disposed) setVersions(remoteVersions);
        } catch (error) {
          if (!disposed) {
            toast({
              title: "Build completed, but project refresh failed",
              description: error instanceof Error ? error.message : "Reload the project to see the final result.",
              variant: "destructive",
            });
          }
        }

        return;
      }

      if (job.status === "failed" || job.status === "cancelled") {
        durableQueueAcceptedRef.current = false;
        setIsBuilding(false);
        setIsGeneratingApp(false);
        setProgressStage(job.status === "failed" ? "Failed" : "Stopped");

        if (job.error) {
          toast({
            title: job.status === "failed" ? "Build failed" : "Build stopped",
            description: job.error,
            variant: "destructive",
          });
        }
      }
    };

    const unsubscribe = subscribeToBuildJob(projectId, session.user.id, (job) => {
      void applyDurableJob(job);
    });

    void loadLatestBuildJob(projectId, session.user.id)
      .then((job) => {
        if (job) void applyDurableJob(job);
      })
      .catch((error: unknown) => {
        console.warn("Could not load the latest durable build job", error);
      });

  return () => {
  disposed = true;
  unsubscribe();
};
  }, [authReady, session?.user.id, projectId]);
  useEffect(() => {
   if (!authReady || !user || !session?.user.id || !projectId || lastCode === null || durableQueueAcceptedRef.current) return;
       const hasUnsyncedChanges =
      projectTitle !== lastSyncedTitleRef.current ||
      prompt !== lastSyncedPromptRef.current ||
      lastCode !== lastSyncedCode ||
      JSON.stringify(messages) !== lastSyncedMessagesRef.current;

    if (!hasUnsyncedChanges) return;
    let disposed = false;
    const timeout = window.setTimeout(() => {
void persistProject({ projectId, userId: session.user.id, title: projectTitle, prompt, code: lastCode, messages, expectedUpdatedAt: projectUpdatedAt ?? undefined, baseTitle: lastSyncedTitleRef.current, basePrompt: lastSyncedPromptRef.current, baseCode: lastSyncedCode })        .then(async (savedId) => {
          if (disposed || savedId !== projectId) return;
          const authoritative = await loadProject(savedId, session.user.id);
          if (disposed) return;
          setProjectUpdatedAt(authoritative.updated_at);
          setLastSyncedCode(authoritative.code);
          lastSyncedPromptRef.current = authoritative.prompt;
          lastSyncedTitleRef.current = authoritative.title;
          lastSyncedMessagesRef.current = JSON.stringify(authoritative.messages);
          promptDirtyRef.current = false;
        })
        .catch((error: unknown) => {
          if (!disposed) toast({ title: "Project auto-save failed", description: error instanceof Error ? error.message : "Your latest changes could not be saved.", variant: "destructive" });
        });
    }, 650);
    return () => {
      disposed = true;
      window.clearTimeout(timeout);
    };
}, [authReady, user, session?.user.id, projectId, projectTitle, prompt, lastCode, lastSyncedCode, messages, projectUpdatedAt]);  const refreshQuality = (overrides: { code?: string | null; reviewFindings?: QualityState["reviewFindings"]; runtimeErrors?: RuntimeIssue[]; repairAttempts?: RepairAttempt[]; previewStatus?: "idle" | "pending" | "mounted" | "error"; previewSummary?: string } = {}) => {
    const code = overrides.code ?? lastCode ?? "";
    const runtimeErrors = overrides.runtimeErrors ?? runtimeIssuesRef.current;
    const repairAttempts = overrides.repairAttempts ?? repairAttemptsRefState.current;
    const status = overrides.previewStatus ?? previewRuntime.status;
    let previewSummary = overrides.previewSummary ?? "";
    if (!previewSummary) {
      if (status === "mounted") previewSummary = "Preview mounted successfully (live runtime mount verified).";
      else if (status === "error") previewSummary = "Preview runtime error reported (live verification failed).";
      else if (status === "pending") previewSummary = "Static/project validation passed. Live preview mount/runtime verification pending.";
      else previewSummary = "Live preview verification not started.";
    }
    const previewCheckStatus: CheckStatus = status === "mounted" ? "passed" : status === "error" ? "failed" : status === "pending" ? "running" : "idle";
    const next = buildQualityState({ code, prompt, reviewFindings: overrides.reviewFindings ?? qualityState.reviewFindings, runtimeErrors, repairAttempts, previewHealth: { status: previewCheckStatus, summary: previewSummary } });
    setQualityState(next);
    return next;
  };

  const runQualityChecks = async () => {
    if (!lastCode) {
      toast({ title: "No project to check", description: "Build or load a project first." });
      return;
    }
    // Deterministic/static checks run in-browser; build/TS/full test execution are reported as unsupported where no toolchain exists.
    refreshQuality({ code: lastCode });
    toast({ title: "Quality checks updated", description: "Static validation, structure analysis, and preview/runtime signals evaluated." });
  };

  const rollbackRepairAttempt = async (attempt: RepairAttempt) => {
    if (!attempt.beforeCode) return;
    try {
      await snapshotCode(lastCode, `Before rollback of repair: ${attempt.issue}`);
    } catch {
      // best effort snapshot; user already confirmed rollback
    }
    const rolled = repairAttemptsRefState.current.map((a) => a.id === attempt.id ? { ...a, rolledBack: true, summary: `${a.summary} Rolled back by user.` } : a);
    repairAttemptsRefState.current = rolled;
    setLastCode(attempt.beforeCode);
    setWorkingCode(attempt.beforeCode);
    setDoc(buildDocFromPrompt(prompt, attempt.beforeCode));
    refreshQuality({ code: attempt.beforeCode, repairAttempts: rolled });
    toast({ title: "Rolled back", description: "Restored the previous working version for this repair attempt." });
  };

  const performRepair = async (issue: string, source: "manual" | "auto" | "preview") => {
    if (!lastCode) return { ok: false as const, reason: "no-code" };
    if (!canAttemptRepair(repairAttemptsRefState.current, issue)) {
      const msg = `Repair stopped after ${MAX_REPAIR_ATTEMPTS_PER_ISSUE} attempts for this issue: ${issue}`;
      const stopped: RepairAttempt = { id: `repair-stop-${Date.now()}`, issue, attempt: MAX_REPAIR_ATTEMPTS_PER_ISSUE, maxAttempts: MAX_REPAIR_ATTEMPTS_PER_ISSUE, at: Date.now(), status: "stopped", changedPaths: [], summary: msg, beforeCode: lastCode };
      repairAttemptsRefState.current = [...repairAttemptsRefState.current, stopped];
      refreshQuality({ repairAttempts: repairAttemptsRefState.current });
      return { ok: false as const, reason: "limit" };
    }
    const attemptNo = attemptsForIssue(repairAttemptsRefState.current, issue) + 1;
    const started = createRepairAttempt(issue, attemptNo, lastCode);
    repairAttemptsRefState.current = [...repairAttemptsRefState.current, started];
    refreshQuality({ repairAttempts: repairAttemptsRefState.current });
    const generationSettings = readGenerationSettings();
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 70_000);
    try {
      // Likely root cause (evidence-based hint) to guide targeted repair without speculative claims.
      const rootCause = issue.toLowerCase().includes("blank") ? "Likely render/mount failure or runtime error preventing output." : issue.toLowerCase().includes("import") ? "Likely broken/missing import or unresolved module reference." : issue.toLowerCase().includes("type") || issue.toLowerCase().includes("undefined") ? "Likely null/undefined access or typing/runtime contract mismatch." : "Likely localized implementation defect related to the reported error.";
      const projectKey = chatKey;
      const understanding = lastCode ? understandProject(lastCode, projectId) : null;
      const memory = readProjectMemory(projectKey);
      const { data, error } = await supabase.functions.invoke("Appigen", {
        body: {
          mode: "repair",
          provider: generationSettings.provider,
          model: generationSettings.model,
          code: lastCode,
          error: `${issue}\nLikely root cause (hypothesis): ${rootCause}\nRepair constraints: make the smallest targeted fix in affected files only, preserve unrelated working files/features/architecture, do not silently overwrite unrelated files.`,
          projectUnderstanding: understanding ? formatUnderstandingForPrompt(understanding) : undefined,
          projectMemory: memory ? formatMemoryForPrompt(memory, understanding) : undefined,
        },
        signal: controller.signal,
      });
      if (error) throw error;
      if (typeof data?.code !== "string" || !data.code.trim()) throw new Error("The repair function returned no updated project code.");
      const repairedCode = normalizeFileMarkers(data.code);
      const validationError = validateGeneratedCode(repairedCode);
      if (validationError) throw new Error(`Repair returned an invalid project: ${validationError}`);
      const changed = computeChangeRecord({ projectKey, before: started.beforeCode || "", after: repairedCode, prompt, reason: `Repair: ${issue}` }).changedPaths;
      await snapshotCode(started.beforeCode, `Before ${source} repair attempt ${attemptNo}: ${issue}`);
      const finalized = finalizeRepairAttempt(started, { success: true, afterCode: repairedCode, projectKey, prompt, reason: `Repair (${source}): ${issue}` });
      repairAttemptsRefState.current = repairAttemptsRefState.current.map((a) => a.id === started.id ? finalized : a);
setLastCode(repairedCode);
setWorkingCode(repairedCode);
setDoc(buildDocFromPrompt(prompt, repairedCode));

if (source === "preview" || source === "auto") {
  runtimeIssuesRef.current = [];
  setPreviewRuntime({ status: "pending" });
  refreshQuality({
    code: repairedCode,
    repairAttempts: repairAttemptsRefState.current,
    runtimeErrors: [],
    previewStatus: "pending",
    previewSummary: "Repair applied. Waiting for live preview verification.",
  });
} else {
  refreshQuality({
    code: repairedCode,
    repairAttempts: repairAttemptsRefState.current,
    runtimeErrors: runtimeIssuesRef.current,
  });
}
      toast({ title: "Repair applied", description: `Attempt ${attemptNo}/${MAX_REPAIR_ATTEMPTS_PER_ISSUE} updated ${changed.length ? changed.join(", ") : "project"} (validated).` });
      return { ok: true as const, changedPaths: changed };
    } catch (e: unknown) {
      const message = controller.signal.aborted ? "Repair timed out." : await getFunctionErrorMessage(e, "Repair failed.");
      const finalized = finalizeRepairAttempt(started, { success: false, afterCode: started.beforeCode, projectKey: chatKey, prompt, reason: `Repair failed: ${issue}`, error: message, rolledBack: false });
      // stop if limit reached (finalizeRepairAttempt marks stopped on last failed attempt)
      if (finalized.status === "stopped") {
        finalized.summary = `${finalized.summary} No further attempts for this issue.`;
      }
      repairAttemptsRefState.current = repairAttemptsRefState.current.map((a) => a.id === started.id ? finalized : a);
      refreshQuality({ repairAttempts: repairAttemptsRefState.current });
      toast({ title: finalized.status === "stopped" ? "Repair stopped" : "Repair attempt failed", description: finalized.status === "stopped" ? `Unresolved after ${MAX_REPAIR_ATTEMPTS_PER_ISSUE} attempts: ${message}` : message, variant: "destructive" });
      return { ok: false as const, reason: finalized.status };
    } finally {
      window.clearTimeout(timeout);
    }
  };

  // Phase 9/5: autonomous repair loop with per-issue tracking (max 3), safety and quality updates.
  const lastReportedRef = useRef<string>("");
  const isRepairingRef = useRef(false);

  const handlePreviewRuntime = (event: { kind: "ready" | "error"; message?: string; stack?: string; errorKind?: string }) => {
    if (event.kind === "ready") {
      setPreviewRuntime({ status: "mounted" });
      const hadErrors = runtimeIssuesRef.current.some((e) => ["error", "promise", "compile", "render", "blank"].includes(e.kind));
      refreshQuality({ runtimeErrors: runtimeIssuesRef.current, previewStatus: hadErrors ? "error" : "mounted", previewSummary: hadErrors ? "Preview mounted but runtime issues were reported." : "Preview mounted successfully (live runtime mount verified)." });
      const pending = pendingBuildRef.current;
      if (pending) {
        pendingBuildRef.current = null;
        setBuildTimeline((current) => [...current, "Live preview mounted successfully"]);
       setMessages((current) => {
  const idx = [...current].reverse().findIndex(
    (message) =>
      message.role === "assistant" &&
      message.content.includes("Live preview verification: pending"),
  );
  const real = idx === -1 ? -1 : current.length - 1 - idx;

  return current.map((message, index) => {
    let updated = message;

    if (message.events) {
      updated = {
        ...updated,
        events: message.events.map((activityEvent) =>
          activityEvent.title === "Waiting for live preview"
            ? updateBuildActivityEvent(activityEvent, {
                status: "success",
                detail: "Preview mounted successfully. Live runtime verification passed.",
                endedAt: Date.now(),
              })
            : activityEvent,
        ),
      };
    }

    if (index === real) {
      updated = {
        ...updated,
        content: updated.content.replace(
          /\n\nLive preview verification: pending[^\n]*/g,
          "\n\nLive preview verification: mounted successfully.",
        ),
      };
    }

    return updated;
  });
});
        toast({ title: pending.editMode ? "Preview verified" : "App ready", description: `${pending.title} mounted in preview.` });
      }
      return;
    }
    const kind = event.errorKind || "error";
    const msg = String(event.message || "Preview runtime error");
    runtimeIssuesRef.current = mergeRuntimeError(runtimeIssuesRef.current, { kind, message: msg, stack: event.stack });
    setPreviewRuntime({ status: "error", message: msg, errorKind: kind });
    refreshQuality({ runtimeErrors: runtimeIssuesRef.current, previewStatus: "error", previewSummary: `Preview runtime ${kind}: ${msg}` });
    if (["error", "promise", "compile", "render", "blank"].includes(kind)) {
      setBuildTimeline((current) => [...current, `Preview ${kind}: ${msg.slice(0, 120)}`]);
      if (pendingBuildRef.current) {
      setMessages((current) => {
  const idx = [...current].reverse().findIndex(
    (message) =>
      message.role === "assistant" &&
      message.content.includes("Live preview verification: pending"),
  );
  const real = idx === -1 ? -1 : current.length - 1 - idx;

  return current.map((message, index) => {
    let updated = message;

    if (message.events) {
      updated = {
        ...updated,
        events: message.events.map((activityEvent) =>
          activityEvent.title === "Waiting for live preview"
            ? updateBuildActivityEvent(activityEvent, {
                status: "error",
                detail: `Preview verification failed (${kind}): ${msg}`,
                endedAt: Date.now(),
              })
            : activityEvent,
        ),
      };
    }

    if (index === real) {
      updated = {
        ...updated,
        content: updated.content.replace(
          /Live preview verification: pending[^\n]*/g,
          `Live preview verification: failed (${kind}: ${msg.slice(0, 160)}).`,
        ),
      };
    }

    return updated;
  });
});
      }
    }
  };

  // Autonomous targeted repair on preview/runtime failures (max 3 attempts per issue). Runtime state is reported via handlePreviewRuntime.
  useEffect(() => {
    const onMsg = async (ev: MessageEvent) => {
      const previewWindow = document.querySelector<HTMLIFrameElement>('iframe[title="AppiGen Sandbox Preview"]')?.contentWindow;
      if (!previewWindow || ev.source !== previewWindow) return;
      const m = ev.data as { __appigen?: boolean; kind?: string; message?: string; stack?: string } | null;
      if (!m || typeof m !== "object" || !m.__appigen) return;
      const kind = String(m.kind || "");
      if (!["error", "compile", "promise", "blank", "render"].includes(kind)) return;
      if (!lastCode || isRepairingRef.current) return;
      const issue = `${kind}: ${String(m.message || "Preview failure").slice(0, 400)}`;
      const sig = `${kind}::${m.message}`;
      if (sig === lastReportedRef.current) return;
      lastReportedRef.current = sig;
      if (!canAttemptRepair(repairAttemptsRefState.current, issue)) return;
      isRepairingRef.current = true;
      try {
        await performRepair(issue, "preview");
      } finally {
        isRepairingRef.current = false;
        lastReportedRef.current = "";
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastCode, prompt, projectId, chatKey]);

  const handleDownload = async () => {
    try {
      const backendState = readGeneratedBackendState(chatKey);
      const publicEnv: Record<string, string> = {};
      for (const v of backendState?.envVars ?? []) {
        if (!v.isSecret && v.publicValue) publicEnv[v.key] = v.publicValue;
      }
      const blob = await createRunnableProjectZip({
        title: projectTitle,
        prompt: prompt || messages.filter((m) => m.role === "user").at(-1)?.content || "",
        code: lastCode || "",
        backend: {
          mode: backendState?.mode ?? "shared",
          generatedAppId: backendState?.generatedAppId ?? (projectId || chatKey),
          supabaseUrl: SUPABASE_URL || undefined,
          supabaseAnonKey: SUPABASE_PUBLISHABLE_KEY || undefined,
          publicEnv,
        },
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `${slugify(projectTitle)}.zip`;
      document.body.appendChild(a); a.click(); a.remove();
      URL.revokeObjectURL(url);
      toast({ title: "📦 ZIP ready", description: `${slugify(projectTitle)}.zip` });
    } catch (error: unknown) {
      toast({ title: "Download failed", description: error instanceof Error ? error.message : "Unknown error", variant: "destructive" });
    }
  };

  const saveActivity = (entry: Parameters<typeof recordActivity>[1]) => {
    if (!session?.user.id) return;
    const activity = recordActivity(session.user.id, entry);
    void persistActivity(session.user.id, activity).catch((error: unknown) => {
      toast({ title: "Activity was not synced", description: error instanceof Error ? error.message : "Your activity could not be saved to your account.", variant: "destructive" });
    });
  };

  const handleBuild = async (stage?: string, promptOverride?: string) => {
    let planMessageTimestamp: number | null = null;
    const pendingPromptAction = pendingPromptActionRef.current;
    const promptHistoryBranch = preparePromptHistoryBranch(messages, pendingPromptAction);
    if (!promptHistoryBranch) {
      pendingPromptActionRef.current = null;
      setEditingMessageTimestamp(null);
      toast({
        title: "Conversation action unavailable",
        description: "That message is no longer in the active conversation.",
        variant: "destructive",
      });
      return;
    }
    const branchStartIndex = promptHistoryBranch.branchStartIndex;
    const forceConversationOnly = promptHistoryBranch.forceConversationOnly;
    const isDeferredSelectedProjectBuild =
      deferredSelectedProjectBuildRef.current;
    deferredSelectedProjectBuildRef.current = false;

    const selectedProjectAtSubmit = pendingSavedProjectRef.current;
    const trimmed = (promptOverride ?? prompt).trim();
    if (!trimmed) {
      toast({ title: "Prompt is empty", description: "Describe the app you want to build first.", variant: "destructive" });
      return;
    }
    if (openedSavedProjectRef.current && viewedSavedProject) {
      setView("studio");
      setSidebarActiveView("studio");
      setSidebarPinned(true);
      setSidebarHidden(false);
      persistWorkspaceNavigation("studio");
    }
    const assistantCategory = classifyAssistantIntent(trimmed);
    const requestSequence = ++requestSequenceRef.current;
    
    // Show the submitted message immediately, before memory, project lookup,
    // persistence, or AI intent analysis can add network latency.
    const optimisticSubmittedMessage: ChatMessage = {
      role: "user",
      content: trimmed,
      timestamp: Date.now(),
      ...(pendingPromptAction?.type === "edit"
        ? { editedFromTimestamp: pendingPromptAction.targetTimestamp }
        : {}),
    };
    setMessages([...promptHistoryBranch.preservedMessages, optimisticSubmittedMessage]);
    setPrompt("");
    promptDirtyRef.current = false;
if ([
  "general_conversation",
  "general_knowledge",
  "programming_help",
  "settings_question",
  "conversation_recall",
  "project_question",
  "appigen_product_question",
].includes(assistantCategory)) {
  setIsChatThinking(true);
}
    let chatSaveUpdatedAt = projectUpdatedAt;
    lastReportedRef.current = "";
    isRepairingRef.current = false;
const understandingStartedAt = Date.now();
     const conversationBase = promptHistoryBranch.conversationMessages;
     let conversationContext = conversationBase
  .filter((message) => message.kind !== "activity")
  .slice(-200)
  .map(({ role, content }) => ({ role, content }));
const recallPrompt = normalizeHinglishRecallPrompt(trimmed, conversationContext);
let archiveRecallStatus = "";
const shouldLoadArchivedConversation = asksAboutArchivedConversation(trimmed);

let assistantAwarenessContext = "";
let assistantContextCode = lastCode ?? "";
let indexedRecallFound = false;
let projectReferenceNeedsClarification = false;
const memoryContextParts: string[] = [];

if (session?.user?.id) {
  const userId = session.user.id;
  if (!["general_conversation", "general_knowledge", "programming_help"].includes(assistantCategory)) {
    try {
      const userMemories = selectRelevantUserMemories(trimmed, await loadUserMemories(userId, 100), 12);
      if (userMemories.length) memoryContextParts.push(formatUserMemoryContext(userMemories));
    } catch (error) {
      console.warn("Long-term user memory retrieval failed; continuing with current chat:", error);
      memoryContextParts.push("Long-term memory retrieval was unavailable for this message. Do not claim that a memory was retrieved.");
    }
  }

if (shouldLoadArchivedConversation || assistantCategory === "conversation_recall") {
  try {
      const historical = rankMemoryMessages(
        recallPrompt,
        await searchHistoricalMessages(userId, recallPrompt, null, 12),
        8,
      );
      indexedRecallFound = historical.length > 0;
      memoryContextParts.push(formatRecallContext(historical));
    } catch (error) {
      console.warn("Indexed conversation recall failed; using the legacy archive fallback:", error);
    }
  }

  if (assistantCategory === "settings_question") {
    try {
      const safeSettings = await loadSafeAccountSettings(userId);
      memoryContextParts.push(safeSettings
        ? `Authenticated account settings (credential fields removed):\n${JSON.stringify(safeSettings).slice(0, 3000)}`
        : "No synchronized account settings record was found. Do not infer which provider is configured.");
    } catch (error) {
      console.warn("Account settings retrieval failed:", error);
      memoryContextParts.push("Account settings could not be retrieved. Do not guess configured providers or settings.");
    }
  }

const needsProjectInventory =
  ["project_question", "project_modification", "troubleshooting"].includes(assistantCategory) ||
  Boolean(selectedProjectAtSubmit?.project?.id);  if (needsProjectInventory) {
    try {
      const candidates = await loadOwnedProjectCandidates(userId);
      const currentProjectId = selectedProjectAtSubmit?.project.id ?? projectId ?? null;
      const resolution = resolveProjectReference(trimmed, candidates.map((candidate) => ({
        ...candidate,
        current: candidate.id === currentProjectId,
      })), currentProjectId);
      const askingCount = /\b(how many|kitne|number of)\b/i.test(trimmed);
      if (askingCount) {
        memoryContextParts.push(`Authenticated My Apps inventory: ${candidates.length} active saved projects.\n${candidates.map((candidate) => `- ${candidate.title}; id ${candidate.id}; created ${candidate.createdAt}; updated ${candidate.updatedAt}`).join("\n")}`);
      } else if (resolution.status === "clarify") {
        projectReferenceNeedsClarification = assistantCategory === "project_modification" || assistantCategory === "troubleshooting";
        memoryContextParts.push(`PROJECT IDENTIFICATION REQUIRED: Multiple owned projects match this request. Ask the user which project they mean before describing project-specific facts or starting/modifying a build.\n${resolution.matches.map((candidate) => `- ${candidate.title}; id ${candidate.id}; created ${candidate.createdAt}; updated ${candidate.updatedAt}; original request: ${candidate.prompt.slice(0, 300)}`).join("\n")}`);
      } else if (resolution.status === "resolved" && resolution.project) {
        const project = resolution.project;
        const knowledge = await loadProjectKnowledge(userId, project.id).catch((error) => {
          console.warn("Project knowledge index retrieval failed; source files remain authoritative:", error);
          return null;
        });
        memoryContextParts.push(`Selected owned project: ${project.title}; id ${project.id}; created ${project.createdAt}; updated ${project.updatedAt}. Original prompt: ${project.prompt.slice(0, 600)}\n${formatProjectKnowledgeContext(knowledge)}`);
        if (project.id !== currentProjectId) {
          const stored = await loadProject(project.id, userId);
          assistantContextCode = stored.code;
          memoryContextParts.push(`Project files were loaded from the selected saved project ${project.id}. Treat these current saved files as authoritative.`);
        }
      } else if (candidates.length) {
        memoryContextParts.push(`The user has ${candidates.length} saved projects. No specific project was confidently identified. Ask which project they mean before making a project-specific claim.`);
      } else {
        memoryContextParts.push("The authenticated account has no active saved projects.");
      }
    } catch (error) {
      console.warn("Project inventory retrieval failed:", error);
      memoryContextParts.push("Project inventory could not be retrieved. Do not guess project counts or features.");
    }
  }
}
if (assistantCategory === "appigen_product_question") {
  memoryContextParts.push(`Verified AppiGen identity:\n${APPIGEN_PRODUCT_IDENTITY}`);
  memoryContextParts.push(`Implemented product capabilities:\n${APPIGEN_PRODUCT_CAPABILITIES}`);
  if (session?.user?.id) {
    try {
      const productDocs = await loadProductKnowledge(trimmed, 4);
      if (productDocs.length) memoryContextParts.push(`Versioned product knowledge:\n${productDocs.map((doc) => `${doc.product_key} (${doc.version}, verified ${doc.verified_at}): ${doc.content}`).join("\n")}`);
    } catch (error) {
      console.warn("Versioned product knowledge is unavailable; using source-derived capability notes:", error);
    }
  }
}
assistantAwarenessContext = memoryContextParts.join("\n\n").slice(0, 12000);
if (indexedRecallFound) archiveRecallStatus = "ARCHIVE_RECALL: Matching original messages were retrieved from the authenticated account memory index. Their source conversation and message references are included; answer only from retrieved evidence.";

if (session?.user?.id && shouldLoadArchivedConversation && !indexedRecallFound) {
  try {
    const archivedChats = await loadAccountConversationArchive(
      session.user.id,
      100,
    );

    const ignoredTerms = new Set([
      "the", "and", "for", "that", "this", "with", "from",
      "what", "when", "where", "which", "who", "how",
      "did", "does", "was", "were", "have", "had",
      "you", "your", "our", "we", "i", "me", "my",
      "kya", "kyu", "kaise", "kab", "kahan", "kaun",
      "mene", "maine", "humne", "tumne",
      "tha", "thi", "hai", "hain", "ho",
      "bhi", "aur", "ko", "ka", "ki", "ke",
      "pichli", "pichle", "purani", "purane", "pehle",
      "wala", "wali", "wale", "waala", "waali", "waale",
      "mein", "mai", "mera", "meri", "mere",
      "tum", "tumhe", "tumko", "hum", "aap", "apne", "apni",
      "phle", "yaad", "batao", "bolo", "bola",
      "kha", "khaa", "kaha", "btaaya", "bataya", "bta", "puchha", 
      "puch", "pucha", "poocha", "asked", "told", "said",
      "discuss", "discussed", "talked",
      "chat", "baat", "baatein", "conversation",
      "previous", "earlier", "last", "remember", "recall",
    ]);

    const queryTerms = [
      ...new Set(
recallPrompt
          .toLocaleLowerCase()
          .normalize("NFKC")
        .match(/[\p{L}\p{N}]{3,}/gu)
?.map((term) => normalizeConversationSearchTerm(term))
.filter((term) => term.length >= 3 && !ignoredTerms.has(term)) ?? [],
      ),
    ];

    const rankedChats = archivedChats
      .filter((chat) => chat.projectId !== projectId)
      .map((chat) => {
        const searchableText = [
          chat.title,
          chat.prompt,
          ...chat.messages.map((message) => message.content),
        ]
          .join(" ")
          .toLocaleLowerCase()
          .normalize("NFKC");
const searchableTerms = (
  searchableText.match(/[\p{L}\p{N}]{3,}/gu) ?? []
).map((term) => normalizeConversationSearchTerm(term));

        const termCounts = new Map<string, number>();

        for (const term of searchableTerms) {
          termCounts.set(term, (termCounts.get(term) ?? 0) + 1);
        }

        const score = queryTerms.reduce(
          (total, term) => total + Math.min(termCounts.get(term) ?? 0, 5),
          0,
        );

        return { chat, score };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          new Date(b.chat.updatedAt).getTime() -
            new Date(a.chat.updatedAt).getTime(),
      );
          
const selectedChats = rankedChats
  .filter((item) => queryTerms.length === 0 || item.score > 0)
  .slice(0, queryTerms.length === 0 ? 1 : 4);

  const archiveTurns = selectedChats.flatMap(({ chat }) => {
  const messages = chat.messages;

  if (queryTerms.length === 0) {
    return messages.slice(-12).map(({ role, content, timestamp }) => ({
      role,
      content: `[Previous chat: ${chat.title}] ${content}`,
      timestamp,
    }));
  }

  const messageScores = messages.map((message, index) => {
   const terms = (
  message.content
    .toLocaleLowerCase()
    .normalize("NFKC")
    .match(/[\p{L}\p{N}]{3,}/gu) ?? []
).map((term) => normalizeConversationSearchTerm(term));
    const counts = new Map<string, number>();

    for (const term of terms) {
      counts.set(term, (counts.get(term) ?? 0) + 1);
    }

    const score = queryTerms.reduce(
      (total, term) => total + Math.min(counts.get(term) ?? 0, 5),
      0,
    );

    return { index, score };
  });

  const matchingIndexes = messageScores
    .filter((item) => item.score > 0)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.index - a.index,
    )
    .slice(0, 4);

  const selectedIndexes = new Set<number>();

  for (const match of matchingIndexes) {
    for (
      let index = Math.max(0, match.index - 1);
      index <= Math.min(messages.length - 1, match.index + 1);
      index++
    ) {
      selectedIndexes.add(index);
    }
  }

  return [...selectedIndexes]
    .sort((a, b) => a - b)
    .slice(0,12)
    .map((index) => {
      const { role, content, timestamp } = messages[index];

      return {
        role,
        content: `[Previous chat: ${chat.title}] ${content}`,
        timestamp,
      };
    });
});
    const archivedTurns = archiveTurns;
    archiveRecallStatus = archivedTurns.length > 0
  ? `ARCHIVE_RECALL: Found ${archivedTurns.length} relevant messages in previous chats. Use these messages as evidence.`
  : "ARCHIVE_RECALL: No matching previous messages were found. Do not guess what the user said; honestly explain that the available archive has no matching details and ask one short clarification if needed.";
    conversationContext = [
      ...archivedTurns.map(({ role, content }) => ({ role, content })),
      ...conversationContext.slice(-24),
    ];
  } catch (error) {
    archiveRecallStatus = "ARCHIVE_RECALL: Previous chat history could not be loaded. Do not guess or claim to remember unavailable details.";
    console.warn("Could not load previous conversation archive:", error);
  }
}


  const fallbackIntent = analyzeIntent(recallPrompt, {
hasExistingProject: Boolean(selectedProjectAtSubmit?.project.code || lastCode),  conversation: conversationContext,
});
    const generationSettings = readGenerationSettings();
      let intent = fallbackIntent;
    let effectivePrompt =recallPrompt;
let understandingFallbackUsed = false;
let conversationUnderstandingText = "";

const canUseLocalChatFastPath =
  ["general_conversation", "general_knowledge", "programming_help"].includes(assistantCategory) &&
  fallbackIntent.confidence >= 0.8 &&
  !fallbackIntent.shouldBuild &&
  !fallbackIntent.needsClarification;

if (canUseLocalChatFastPath) {
  intent = fallbackIntent;
  conversationUnderstandingText = `Fast chat path: locally classified as ${fallbackIntent.intent}; no build was requested.`;
} else try {
  const { data, error } = await supabase.functions.invoke("Appigen", {
        body: {
          mode: "understand",
          provider: generationSettings.provider,
          model: generationSettings.model,
         prompt: effectivePrompt,
       code: selectedProjectAtSubmit?.project.code ?? lastCode ?? "",
        conversation: conversationContext,
        },
      });

      if (error) throw error;

      const result = data?.understanding;
            if (
        result?.needsArchiveRecall === true &&
        session?.user?.id &&
        !indexedRecallFound &&
        !shouldLoadArchivedConversation &&
        assistantCategory !== "conversation_recall"
      ) {
        try {
          const historical = rankMemoryMessages(
            recallPrompt,
            await searchHistoricalMessages(
              session.user.id,
              recallPrompt,
              null,
              12,
            ),
            8,
          );

          if (historical.length > 0) {
            indexedRecallFound = true;

            assistantAwarenessContext = [
              assistantAwarenessContext,
              formatRecallContext(historical),
            ]
              .filter(Boolean)
              .join("\n\n")
              .slice(0, 12000);

            archiveRecallStatus =
              `ARCHIVE_RECALL: Found ${historical.length} relevant messages in previous chats. Use these messages as evidence.`;
          } else {
            archiveRecallStatus =
              "ARCHIVE_RECALL: No matching previous messages were found. Do not guess what the user said.";
          }
        } catch (error) {
          console.warn(
            "AI-detected archived conversation recall failed:",
            error,
          );
        }
      }
      if (result && typeof result.shouldBuild === "boolean") {
  conversationUnderstandingText = [
    `Detected intent: ${String(result.intent ?? "unknown")}`,
    `Confidence: ${String(result.confidence ?? 0)}`,
    `Needs clarification: ${String(result.needsClarification === true)}`,
    `Interpreted meaning: ${String(result.resolvedPrompt ?? "")}`,
    `Reason: ${String(result.reason ?? "")}`,
  ].join("\n");
}
    if (result && typeof result.shouldBuild === "boolean") {
        const allowedIntents = [
          "general_conversation",
          "question",
          "explanation",
          "app_planning",
          "new_app_creation",
          "existing_project_edit",
          "follow_up_modification",
          "bug_fixing",
          "clarification",
          "undo_revert",
          "feature_discussion",
        ] as const;

      

 const resolvedBuildAllowed = shouldAllowResolvedBuild(
  fallbackIntent,
  {
    intent: result.intent,
    shouldBuild: result.shouldBuild === true,
    isQuestion: result.isQuestion === true,
    needsClarification: result.needsClarification === true,
    confidence:
      typeof result.confidence === "number" ? result.confidence : 0,
  },
  effectivePrompt,
);


const buildIntents = [
  "new_app_creation",
  "existing_project_edit",
  "follow_up_modification",
  "bug_fixing",
  "undo_revert",
] as const;
const needsBuildClarification =
  result.needsClarification === true &&
  (fallbackIntent.shouldBuild || fallbackIntent.needsClarification) &&
  (
    buildIntents.includes(result.intent) ||
    result.intent === "clarification"
  );

intent = {
  ...fallbackIntent,
  intent: allowedIntents.includes(result.intent)
    ? result.intent
    : fallbackIntent.intent,
  shouldBuild: resolvedBuildAllowed,
  isQuestion: fallbackIntent.isQuestion || result.isQuestion === true,
  needsClarification: needsBuildClarification,
};
      


if (
  resolvedBuildAllowed &&
  typeof result.resolvedPrompt === "string" &&
  result.resolvedPrompt.trim()
) {
  effectivePrompt = result.resolvedPrompt.trim();
}
      } else {
        understandingFallbackUsed = true;
      }
    } catch (error) {
      understandingFallbackUsed = true;
      console.warn(
        "AI conversation understanding unavailable; using local fallback:",
        error,
      );
    }
    if (projectReferenceNeedsClarification) {
      intent = {
        ...intent,
        shouldBuild: false,
        isQuestion: true,
        needsClarification: true,
        confidence: 1,
        reasons: [...intent.reasons, "multiple-saved-projects-match; require-project-selection"],
      };
      conversationUnderstandingText = [conversationUnderstandingText, "The account contains multiple plausible target projects. Ask which project before changing files or enqueuing a build."].filter(Boolean).join("\n");
    }
    if (archiveRecallStatus) {
  conversationUnderstandingText = [
    conversationUnderstandingText,
    archiveRecallStatus,
  ].filter(Boolean).join("\n");
}
    if (forceConversationOnly) {
      intent = {
        ...fallbackIntent,
        intent: "question",
        shouldBuild: false,
        isQuestion: false,
        needsClarification: false,
        confidence: 1,
        reasons: [...fallbackIntent.reasons, "response-regeneration-chat-only"],
      };
      conversationUnderstandingText = [
        conversationUnderstandingText,
        "RESPONSE_REGENERATION: Rewrite the previous response using the existing project and conversation context. Do not start or claim a new build.",
      ].filter(Boolean).join("\n");
    }
   const understandingEndedAt = Date.now();

    const editMode =
  (openedSavedProjectRef.current && Boolean(projectId)) ||
  (Boolean(lastCode) && !isNewAppPrompt(trimmed));
    const clarifyFirst = intent.needsClarification;
    const questionMode = forceConversationOnly || !intent.shouldBuild || clarifyFirst;
    if (
      isDeferredSelectedProjectBuild &&
      !questionMode &&
      session?.user.id &&
      projectId
    ) {
      try {
        const selectedJob = await loadLatestBuildJob(projectId, session.user.id);
        if (requestSequence !== requestSequenceRef.current) return;

        if (
          selectedJob &&
          ["queued", "running", "retrying"].includes(selectedJob.status)
        ) {
          const submitted: ChatMessage = {
            role: "user",
            content: trimmed,
            timestamp: Date.now(),
          };
          const payload = (selectedJob.request_payload ?? {}) as Record<
            string,
            unknown
          >;
          const updatedMessages = mergeProjectMessages(
            Array.isArray(payload.messages) ? payload.messages : [],
            [...messages, submitted],
          );
          const { error } = await appigenSupabase.rpc(
            "submit_appigen_build_prompt_update",
            {
              p_job_id: selectedJob.id,
              p_prompt: trimmed,
              p_messages: toJson(updatedMessages),
            },
          );
          if (error) throw error;

          setMessages(updatedMessages);
          setPrompt("");
          activeBuildJobIdRef.current = selectedJob.id;
          setIsBuilding(true);
          setIsGeneratingApp(true);
          setView("studio");
          setSidebarActiveView("studio");
          persistWorkspaceNavigation("studio");
          setMobileStudioTab("chat");
          void saveStudioSessionState({
            userId: session.user.id,
            projectId,
            title:
              typeof payload.title === "string" ? payload.title : projectTitle,
            prompt: "",
            messages: updatedMessages,
            activeBuildJobId: selectedJob.id,
          }).catch((error) => {
            console.warn("Studio session sync failed:", error);
          });
          toast({
            title: "Prompt added",
            description:
              "Your prompt has been added to this project's active build.",
          });
          return;
        }
      } catch (error) {
        toast({
          title: "Could not update the selected project's build",
          description:
            error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        });
        return;
      }
    }

    if (
      !selectedProjectAtSubmit &&
      !isDeferredSelectedProjectBuild &&
      session?.user.id &&
      projectId &&
      !questionMode
    ) {
      try {
        const activeJob = await loadLatestActiveBuildJob(session.user.id);
        if (
          requestSequence !== requestSequenceRef.current
        ) return;

        if (
          activeJob &&
          shouldAppendPromptToActiveBuild(
            questionMode,
            projectId,
            activeJob.project_id,
          )
        ) {
          const submitted: ChatMessage = {
            role: "user",
            content: trimmed,
            timestamp: Date.now(),
          };
          const payload = (activeJob.request_payload ?? {}) as Record<string, unknown>;
          const storedMessages = Array.isArray(payload.messages)
            ? payload.messages as ChatMessage[]
            : messages;
          const updatedMessages = [...storedMessages, submitted];
          const { error } = await appigenSupabase.rpc(
            "submit_appigen_build_prompt_update",
            {
              p_job_id: activeJob.id,
              p_prompt: trimmed,
              p_messages: toJson(updatedMessages),
            },
          );
          if (error) throw error;

          setMessages(updatedMessages);
          setPrompt("");
          activeBuildJobIdRef.current = activeJob.id;
          setIsBuilding(true);
          setIsGeneratingApp(true);
          setMobileStudioTab("chat");
          void saveStudioSessionState({
            userId: session.user.id,
            projectId,
            title:
              typeof payload.title === "string" ? payload.title : projectTitle,
            prompt: "",
            messages: updatedMessages,
            activeBuildJobId: activeJob.id,
          }).catch((error) => {
            console.warn("Studio session sync failed:", error);
          });
          toast({
            title: "Prompt added",
            description: "Your change will be applied to the current build.",
          });
          return;
        }
      } catch (error) {
        toast({
          title: "Could not add prompt",
          description:
            error instanceof Error ? error.message : "Please try again.",
          variant: "destructive",
        });
        return;
      }
    }

    if (selectedProjectAtSubmit && !questionMode) {
      if (
        openedSavedProjectRef.current &&
        selectedProjectAtSubmit.project.id === projectId
      ) {
        try {
          const latestJob = await loadLatestBuildJob(
            projectId,
            session.user.id,
          );
          if (requestSequence !== requestSequenceRef.current) return;
          if (
            latestJob &&
            "status" in latestJob &&
            latestJob.status === "paused"
          ) {
            const resumedJob = await resumeBuildJob(
              latestJob.id,
              session.user.id,
            );
            if (!resumedJob) {
              throw new Error("The saved project's paused build could not be resumed.");
            }
            activeBuildJobIdRef.current = resumedJob.id;
          } else if (
            latestJob &&
            ["queued", "running", "retrying"].includes(latestJob.status)
          ) {
            activeBuildJobIdRef.current = latestJob.id;
          }
          if (requestSequence !== requestSequenceRef.current) return;
          pendingSavedProjectRef.current = null;
          deferredSelectedProjectBuildRef.current = true;
          pendingBuildPromptRef.current = trimmed;
          setPrompt(trimmed);
          setResumePendingProjectBuild(true);
          return;
        } catch (error) {
          toast({
            title: "Saved project build could not be resumed",
            description:
              error instanceof Error ? error.message : "Please try again.",
            variant: "destructive",
          });
          return;
        }
      }

      const studioSnapshot = openedSavedProjectRef.current
        ? captureStudioWorkspaceSnapshot()
        : studioWorkspaceSnapshotRef.current ?? captureStudioWorkspaceSnapshot();
      if (!openedSavedProjectRef.current && !studioWorkspaceSnapshotRef.current) {
        studioWorkspaceSnapshotRef.current = studioSnapshot;
      }

      try {
        await persistWorkspaceSnapshot(studioSnapshot);
      } catch (error) {
        toast({
          title: "Studio workspace could not be saved",
          description:
            error instanceof Error
              ? error.message
              : "Please try again before switching projects.",
          variant: "destructive",
        });
        return;
      }
      if (
        pendingSavedProjectRef.current !== selectedProjectAtSubmit ||
        selectedProjectAtSubmit.selectionId !== projectSelectionRequestRef.current
      ) return;

    const selectedProject = selectedProjectAtSubmit.project;
    let selectedActiveJob = selectedProjectAtSubmit.activeJob;

    try {
      if (selectedActiveJob?.status === "paused") {
        const resumedJob = await resumeBuildJob(
          selectedActiveJob.id,
          session.user.id
        );

        if (!resumedJob) {
          throw new Error("The saved project's paused build could not be resumed.");
        }

        selectedActiveJob = resumedJob;
      }
      if (
        pendingSavedProjectRef.current !== selectedProjectAtSubmit ||
        selectedProjectAtSubmit.selectionId !== projectSelectionRequestRef.current
      ) return;

      openedSavedProjectRef.current = true;
      pendingSavedProjectRef.current = null;

      setProjectId(selectedProject.id);
      setProjectUpdatedAt(selectedProject.updated_at);
      setLastSyncedCode(selectedProject.code);
      lastSyncedPromptRef.current = selectedProject.prompt;
      lastSyncedTitleRef.current = selectedProject.title;
      lastSyncedMessagesRef.current = JSON.stringify(selectedProject.messages);
      promptDirtyRef.current = false;

      setProjectTitle(selectedProject.title);
      setTitleManuallyEdited(true);
      setLastCode(selectedProject.code);
      setWorkingCode(selectedActiveJob?.working_code || selectedProject.code);
      setMessages(selectedProject.messages);
      setVersions(selectedProjectAtSubmit.versions);
      setDoc(buildDocFromPrompt(selectedProject.prompt, selectedProject.code));

      setQualityState(emptyQualityState());
      setChangeBaseCode(null);

      const restoredFiles = Array.isArray(selectedActiveJob?.build_files)
        ? normalizeBuildFileProgress(selectedActiveJob.build_files)
        : [];
      const restoredTimeline = Array.isArray(selectedActiveJob?.build_timeline)
        ? selectedActiveJob.build_timeline as string[]
        : [];

      setBuildFiles(restoredFiles);
      buildFilesRef.current = restoredFiles;
      setBuildTimeline(restoredTimeline);
      buildTimelineRef.current = restoredTimeline;

      partialBuildRef.current = null;
      durableQueueAcceptedRef.current = Boolean(selectedActiveJob);

      setProgressStage(selectedActiveJob?.current_stage || "Planning");
      setActivityStartedAt(
        selectedActiveJob
          ? Date.parse(selectedActiveJob.created_at)
          : undefined
      );
      setActivityExplanation(undefined);

      setIsBuilding(Boolean(selectedActiveJob));
      setIsGeneratingApp(Boolean(selectedActiveJob));
      setIsChatThinking(false);

      activeBuildJobIdRef.current =
        selectedActiveJob &&
        ["queued", "running", "retrying"].includes(selectedActiveJob.status)
          ? selectedActiveJob.id
          : null;
      setView("studio");
      setSidebarActiveView("studio");
      persistWorkspaceNavigation("studio");
      setSidebarPinned(true);
      setSidebarHidden(false);
      setSidebarOverlayOpen(false);
      setMobileSidebarOpen(false);
      setMobileStudioTab(
        initialMobileTabForSavedProject(selectedProject.code, Boolean(selectedActiveJob))
      );

      setPrompt(trimmed);
       pendingBuildPromptRef.current = trimmed;
      deferredSelectedProjectBuildRef.current = true;
      setResumePendingProjectBuild(true);
      return;
    } catch (error) {
      toast({
        title: "Saved project could not be activated",
        description:
          error instanceof Error
            ? error.message
            : "Please retry. Your Studio workspace has been preserved.",
        variant: "destructive",
      });
      return;
    }
    }
    const buildStartedAt = Date.now();


    // Prevent duplicate account-level builds.
if (
  !selectedProjectAtSubmit &&
  !isDeferredSelectedProjectBuild &&
  !questionMode &&
  session?.user?.id
) {    const activeJob = await loadLatestActiveBuildJob(session.user.id);
      if (activeJob) {
        setIsBuilding(false);
        setIsGeneratingApp(false);
        toast({
          title: "A build is already active",
          description: "Your existing build is running on this account. Open that project or wait for it to finish before starting another build.",
          variant: "destructive",
        });
        return;
      }
    }

    const activityId = createActivityId(); 
    let planTitleApplied = "";
    setActivityStartedAt(buildStartedAt);
    const explanationText = intentSummary(intent.intent);
    setActivityExplanation(explanationText);
    let resolvedExplanation = explanationText;
    buildFilesRef.current = [];
    buildTimelineRef.current = [];
   const baseMessages = promptHistoryBranch.preservedMessages;
    const submitted: ChatMessage = {
      role: "user",
      content: trimmed,
      timestamp: Date.now(),
      ...(pendingPromptAction?.type === "edit"
        ? { editedFromTimestamp: pendingPromptAction.targetTimestamp }
        : {}),
    };
    const nextMessages = [...baseMessages, submitted];
    pendingPromptActionRef.current = null;
    setEditingMessageTimestamp(null);
    let buildMessages = nextMessages;
    let versionsAfterBuild = versions;
    setMessages(nextMessages);
    setPrompt("");
    promptDirtyRef.current = false;
  
if (clarifyFirst) {
  const clarificationMessages = [
    ...nextMessages,
    {
      role: "assistant" as const,
      content: CLARIFY_NEW_APP,
      timestamp: Date.now(),
    },
  ];

  setMessages(clarificationMessages);
  setPrompt("");

  if (openedSavedProjectRef.current && session?.user.id && projectId) {
    try {
      const savedId = await persistProject({
        projectId,
        userId: session.user.id,
        title: projectTitle,
        prompt: prompt || trimmed,
        code: lastCode ?? "",
        messages: clarificationMessages,
        expectedUpdatedAt: projectUpdatedAt ?? undefined,
        conversationOnly: true,
      });

      const savedProject = await loadProject(savedId, session.user.id);
      setProjectUpdatedAt(savedProject.updated_at);
      setLastSyncedCode(savedProject.code);
      lastSyncedPromptRef.current = savedProject.prompt;
      lastSyncedTitleRef.current = savedProject.title;
      lastSyncedMessagesRef.current = JSON.stringify(savedProject.messages);
    } catch (saveError) {
      console.error("Could not save project clarification:", saveError);
      toast({
        title: "Chat save failed",
        description: "Your clarification is visible, but could not be saved to this project yet.",
        variant: "destructive",
      });
    }
  }

  setActivityStartedAt(undefined);
  setActivityExplanation(undefined);
  setBuildTimeline([]);
  toast({
    title: "Add a little detail",
    description: "Name the app or page you want and I will start building.",
  });
  return;
}

    promptDirtyRef.current = false;
    if (!editMode) {
      versionsAfterBuild = [];
      setVersions([]);
      setProjectTitle(suggestProjectTitle(trimmed));
      setTitleManuallyEdited(false);
    }
    if (!questionMode) {
  setView("studio");
  setSidebarActiveView("studio");
      persistWorkspaceNavigation("studio");
}
    setMobileStudioTab(questionMode ? "chat" : "preview");
    setProgressStage("Planning");
    setBuildTimeline(["Planning implementation", `Request type: ${intent.intent}`]);
    const projectKey = chatKey;
    const baseCodeForEdit = lastCode;
    const understanding = (editMode || Boolean(baseCodeForEdit)) && baseCodeForEdit ? understandProject(baseCodeForEdit, projectId) : null;
    const existingMemory = (editMode || Boolean(baseCodeForEdit)) ? readProjectMemory(projectKey) : null;
    const recentChanges = (editMode || Boolean(baseCodeForEdit)) ? readProjectChangeRecords(projectKey) : [];
    const recentChangeSummary = recentChanges[0] ? formatChangeRecord(recentChanges[0]) : "";
    const followUp = resolveFollowUp(effectivePrompt, {
      hasExistingProject: Boolean(baseCodeForEdit),
      recentFiles: recentChanges.flatMap((record) => record.changedPaths),
      lastAssistantMessage: [...messages].reverse().find((message) => message.role === "assistant" && message.kind !== "activity")?.content,
    });
    const followUpText = followUp.referencesPrevious
      ? `Follow-up references: ${followUp.undo ? "revert the previous change; " : ""}${followUp.mentionedFiles.length ? `target files: ${followUp.mentionedFiles.join(", ")}` : "the previous change"}${followUp.previousFileContext ? `\nPrevious assistant summary: ${followUp.previousFileContext}` : ""}`
      : "";
    const memoryPreview = (editMode || Boolean(baseCodeForEdit)) ? updateProjectMemory({ existing: existingMemory, projectKey, projectId, title: projectTitle, understanding, messages: nextMessages,prompt: effectivePrompt }) : null;
    if (understanding) setBuildTimeline((current) => [...current, `Understood project: ${understanding.architectureSummary}`]);
    if (memoryPreview?.conflicts.length) setBuildTimeline((current) => [...current, `Potential conflicts detected: ${memoryPreview.conflicts[0]}`]);
    const clarificationNeeded = (memoryPreview?.clarifications ?? []).filter((item) => !/too ambiguous/i.test(item) || trimmed.split(/\s+/).length < 4);
    if (questionMode && intent.needsClarification) clarificationNeeded.push("Please clarify what should change and where in the current project.");
    if (!questionMode && clarificationNeeded.length) {
      setMessages((current) => [...current, { role: "assistant", content: `I need clarification before making targeted changes:\n${clarificationNeeded.map((c) => `- ${c}`).join("\n")}\n\nPlease specify the target behavior/file or confirm the intended change so I can preserve unrelated functionality.`, timestamp: Date.now() }]);
      toast({ title: "Clarification needed", description: clarificationNeeded[0] });
     setIsBuilding(false);
setIsGeneratingApp(false);
      return;
    }
    const understandingText = understanding ? formatUnderstandingForPrompt(understanding) : "";
    const memoryText = memoryPreview ? formatMemoryForPrompt(memoryPreview, understanding) : "";
  durableQueueAcceptedRef.current = false;
setIsBuilding(!questionMode);
setIsGeneratingApp(!questionMode);
    let generatedPreview = false;
 const controller = new AbortController();
abortRef.current = controller;
activeRequestModeRef.current = questionMode ? "chat" : "build";
    setBuildFiles([]);
    setChangeBaseCode(baseCodeForEdit);
    setWorkingCode(partialBuildRef.current?.prompt === effectivePrompt ? partialBuildRef.current.code : baseCodeForEdit);
    let buildProvider: string = generationSettings.provider;
    try {
      assertSupabaseFunctionAccess();
            if (!questionMode && session?.user?.id) {
        const durableTitle = editMode
          ? projectTitle
          : titleManuallyEdited
            ? projectTitle
            : suggestProjectTitle(trimmed);

        const durableProjectId = await persistProject({
          projectId: editMode ? projectId : null,
          userId: session.user.id,
          title: durableTitle,
        prompt: effectivePrompt,
          code: baseCodeForEdit ?? "",
          messages: nextMessages,
        });

        setProjectId(durableProjectId);

              const queuedMessage: ChatMessage = {
          role: "assistant",
          content: "Build accepted and queued. The background worker will continue generation.",
          timestamp: Date.now(),
         events: [
  createBuildActivityEvent({
    kind: "understanding",
    status: understandingFallbackUsed ? "warning" : "success",
    title: "Understanding your request",
    detail: understandingFallbackUsed
      ? "AI understanding was unavailable. Local intent analysis was used."
      : `Request understood successfully. Intent: ${intent.intent}.`,
    startedAt: understandingStartedAt,
    endedAt: understandingEndedAt,
  }),
  ...(baseCodeForEdit
    ? [
        (() => {
          const inspectedAt = Date.now();

          return createBuildActivityEvent({
            kind: "review",
            status: "success",
            title: "Inspecting existing project",
            detail:
              "Existing project source, architecture context, and recent change history were analyzed before applying updates.",
            startedAt: inspectedAt,
            endedAt: inspectedAt,
          });
        })(),
      ]
    : []),
],
        };

        const queuedMessages = [...nextMessages, queuedMessage];

    const queuedJob = await enqueueBuildJob({
          userId: session.user.id,
          projectId: durableProjectId,
          requestPayload: {
          prompt: effectivePrompt,
            provider: generationSettings.provider,
            model: generationSettings.model,
            existingProject: editMode,
            code: baseCodeForEdit ?? "",
            conversation: conversationContext,
            projectUnderstanding: understandingText,
            projectMemory: memoryText,
            changeSummary: recentChangeSummary,
            responseLanguage: intent.responseLanguage,
            intent: intent.intent,
            followUp: followUpText,
            system: [
              generationSettings.systemInstructions,
              responseLanguageInstruction(intent.responseLanguage),
            ].filter(Boolean).join("\n\n"),
            temperature: generationSettings.temperature,
            topP: generationSettings.topP,
            safety: generationSettings.safety,
            title: durableTitle,
            messages: queuedMessages,
          },
        });
              setActivityStartedAt(Date.parse(queuedJob.created_at));
activeBuildJobIdRef.current = queuedJob.id;
durableQueueAcceptedRef.current = true;
setMessages(queuedMessages);

await saveStudioSessionState({
  userId: session.user.id,
  projectId: durableProjectId,
  title: durableTitle,
  prompt: "",
  messages: queuedMessages,
  activeBuildJobId: queuedJob.id,
});

setPrompt("");
        setProgressStage("Queued");
        setBuildTimeline(["Build successfully added to background queue"]);
        toast({
          title: "Build queued",
          description: "Your project is saved. Background generation has been started.",
        });
        return;
      }
      if (questionMode) {
        setProgressStage("Planning");
        setIsChatThinking(true);

        if (user && session?.user.id && projectId) {
          const savedId = await persistProject({
            projectId,
            userId: session.user.id,
            title: projectTitle,
            prompt: trimmed,
            code: lastCode ?? "",
            messages: nextMessages,
            expectedUpdatedAt: chatSaveUpdatedAt ?? undefined,
            conversationOnly: true,
          });
          if (requestSequence !== requestSequenceRef.current) return;
          const savedProject = await loadProject(savedId, session.user.id);
          if (requestSequence !== requestSequenceRef.current) return;
          syncOpenedSavedProject(savedProject);
          chatSaveUpdatedAt = savedProject.updated_at;
          setProjectUpdatedAt(savedProject.updated_at);
          setLastSyncedCode(savedProject.code);
          lastSyncedPromptRef.current = savedProject.prompt;
          lastSyncedTitleRef.current = savedProject.title;
          lastSyncedMessagesRef.current = JSON.stringify(savedProject.messages);
        }
        
        const { data: authData } = await supabase.auth.getSession();
        const accessToken = authData.session?.access_token ?? SUPABASE_PUBLISHABLE_KEY;

        const chatResponse = await fetch(`${SUPABASE_URL}/functions/v1/Appigen`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            apikey: SUPABASE_PUBLISHABLE_KEY,
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            mode: "chat",
            provider: generationSettings.provider,
          prompt: effectivePrompt,
            code: assistantContextCode,
            conversation: conversationContext,
            model: generationSettings.model,
            system: [
              generationSettings.systemInstructions,
              responseLanguageInstruction(intent.responseLanguage),
            ].filter(Boolean).join("\n\n"),
            projectUnderstanding: understandingText,
            projectMemory: memoryText,
            changeSummary: recentChangeSummary,
            responseLanguage: intent.responseLanguage,
            intent: intent.intent,
            conversationUnderstanding: conversationUnderstandingText,
            assistantAwarenessContext,
            responseRegeneration: pendingPromptAction?.type === "regenerate",
          }),
          signal: controller.signal,
        });

        if (!chatResponse.ok) {
          const errorText = await chatResponse.text();
          throw new Error(errorText || `Chat request failed (${chatResponse.status}).`);
        }

        if (!chatResponse.body) {
          throw new Error("The conversation route returned no streaming response.");
        }

        const reader = chatResponse.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
       let streamedAnswer = "";
let streamProvider = "";
let streamCompleted = false;
        let streamSearchEvents: BuildActivityEvent[] = [];
const assistantTimestamp = Date.now();

        const processStreamLine = (line: string) => {
          if (!line.startsWith("data:")) return;

          const payload = line.slice(5).trim();
          if (!payload) return;
          if (requestSequence !== requestSequenceRef.current) return;

          const event = JSON.parse(payload) as {
            type?: string;
            text?: string;
            provider?: string;
            error?: string;
            tool?: string;
sources?: Array<{ title?: string; url?: string }>;
            status?: "success" | "warning" | "error";
message?: string;
          };

          if (event.type === "meta" && typeof event.provider === "string") {
            streamProvider = event.provider;
          }
if (event.type === "tool_result" && event.tool === "web_search") {
  const eventTime = Date.now();

streamSearchEvents = (Array.isArray(event.sources) ? event.sources : [])    .filter(
      (source): source is { title: string; url: string } =>
        typeof source.title === "string" &&
        typeof source.url === "string"
    )
    .map((source, index) => ({
      id: createActivityId(),
      kind: "tool",
      status: "success",
      title: `Web search source ${index + 1}`,
      detail: source.title,
      startedAt: eventTime,
      endedAt: eventTime,
      source: {
        name: source.title,
        url: source.url,
      },
    }));

  if (streamSearchEvents.length === 0) {
    streamSearchEvents = [{
      id: createActivityId(),
      kind: "tool",
      status: event.status === "error" ? "error" : "warning",
      title: event.status === "error" ? "Web search failed" : "Web search unavailable",
      detail: typeof event.message === "string"
        ? event.message
        : "No web search sources were returned.",
      startedAt: eventTime,
      endedAt: eventTime,
    }];
  }
}
          if (event.type === "delta" && typeof event.text === "string") {
            streamedAnswer += event.text;
            setMessages([
              ...nextMessages,
              {
                role: "assistant",
                content: streamedAnswer,
                timestamp: assistantTimestamp,
              },
            ]);
          }

if (event.type === "done") {
  streamCompleted = true;
}

if (event.type === "error") {
  throw new Error(event.error || "The streaming response failed.");
}
        };

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split("\n");
          buffer = lines.pop() ?? "";

          for (const line of lines) {
            processStreamLine(line.replace(/\r$/, ""));
          }
        }

        buffer += decoder.decode();
        if (buffer.trim()) {
          processStreamLine(buffer.replace(/\r$/, ""));
        }
if (!streamCompleted) {
  throw new Error("The conversation stream ended before completion.");
}

if (!streamedAnswer.trim()) {
  throw new Error("The conversation route returned no answer.");
}
if (requestSequence !== requestSequenceRef.current) return;

        const completedMessages = [
          ...nextMessages,
          {
            role: "assistant" as const,
            content: streamedAnswer.trim(),
            timestamp: assistantTimestamp,
            events: streamSearchEvents,
            ...(pendingPromptAction?.type === "regenerate"
              ? { editedFromTimestamp: pendingPromptAction.targetTimestamp }
              : {}),
          },
        ];

        setMessages(completedMessages);
        setPrompt("");

      
if (user && session?.user.id && projectId) {
  try {
    const savedId = await persistProject({
      projectId,
      userId: session.user.id,
      title: projectTitle,
      prompt: trimmed,
      code: lastCode ?? "",
      messages: completedMessages,
      expectedUpdatedAt: chatSaveUpdatedAt ?? undefined,
      conversationOnly: true,
    });
    if (requestSequence !== requestSequenceRef.current) return;

    const savedProject = await loadProject(savedId, session.user.id);
    if (requestSequence !== requestSequenceRef.current) return;
    syncOpenedSavedProject(savedProject);
    setProjectUpdatedAt(savedProject.updated_at);
    setLastSyncedCode(savedProject.code);
    lastSyncedPromptRef.current = savedProject.prompt;
    lastSyncedTitleRef.current = savedProject.title;
    lastSyncedMessagesRef.current = JSON.stringify(savedProject.messages);
  } catch (saveError) {
    console.error("Could not save project conversation:", saveError);
    toast({
      title: "Chat save failed",
      description: "The answer is visible, but could not be saved to this project yet.",
      variant: "destructive",
    });
  }
} else if (!user && lastCode) {

          writeProjectDraft({
            projectId: null,
            title: projectTitle,
            prompt,
            code: lastCode,
            messages: completedMessages,
            versions,
            updatedAt: Date.now(),
          });
        }

        toast({
          title: "Answer ready",
          description: streamProvider ? `Completed by ${streamProvider}.` : undefined,
        });
        return;

 
      }
      setProgressStage("Inspecting existing files");
      setBuildTimeline((current) => [...current, "Inspecting existing files"]);
      setProgressStage("Planning");
      setBuildTimeline((current) => [...current, "Creating the implementation plan"]);
      const { data: planData, error: planError } = await supabase.functions.invoke("Appigen", {
        body: {
          mode: "plan",
          provider: generationSettings.provider,
          prompt: effectivePrompt,
          stage,
          model: generationSettings.model,
          system: [generationSettings.systemInstructions, responseLanguageInstruction(intent.responseLanguage)].filter(Boolean).join("\n\n"),
          safety: generationSettings.safety,
          temperature: generationSettings.temperature,
          topP: generationSettings.topP,
          existingProject: editMode,
          ...(editMode ? { code: lastCode } : {}),
          conversation: conversationContext,
          projectUnderstanding: understandingText,
          projectMemory: memoryText,
          changeSummary: recentChangeSummary,
          responseLanguage: intent.responseLanguage,
          intent: intent.intent,
          followUp: followUpText,
        },
        signal: controller.signal,
      });
      if (planError) throw planError;
      const implementationPlan = planData?.plan?.implementationPlan as Record<string, unknown> | undefined;
      const planSummary = formatImplementationPlan(implementationPlan);
      if (!planSummary) throw new Error("The deployed Appigen Edge Function does not support the planning route.");
      const planDetails = planData?.plan?.implementationPlan as { title?: unknown; explanation?: unknown } | undefined;
      const planTitle = typeof planDetails?.title === "string" ? planDetails.title.trim().slice(0, 80) : "";
      const planExplanation = typeof planDetails?.explanation === "string" ? planDetails.explanation.trim().slice(0, 400) : "";
      if (planExplanation) { resolvedExplanation = planExplanation; setActivityExplanation(planExplanation); }
      if (!editMode && planTitle && !titleManuallyEdited) { planTitleApplied = planTitle; setProjectTitle(planTitle); }

planMessageTimestamp = Date.now();

buildMessages = [
  ...nextMessages,
  {
    role: "assistant",
    content: planSummary,
    timestamp: planMessageTimestamp,
    events: [],
  },
];

setMessages(buildMessages);
      
      setBuildTimeline((current) => [...current, "Implementation plan ready"]);
      let liveBuildEvents: BuildActivityEvent[] = [];

const publishBuildEvents = (nextEvents: BuildActivityEvent[]) => {
  liveBuildEvents = nextEvents;

  setMessages((current) =>
    current.map((message) =>
      message.timestamp === planMessageTimestamp
        ? { ...message, events: nextEvents }
        : message,
    ),
  );
};
const understandingEvent = createBuildActivityEvent({
  kind: "understanding",
  status: understandingFallbackUsed ? "warning" : "success",
  title: "Understanding your request",
  detail: understandingFallbackUsed
    ? "AI understanding was unavailable. Local intent analysis was used."
    : `Request understood successfully. Intent: ${intent.intent}.`,
  startedAt: understandingStartedAt,
  endedAt: understandingEndedAt,
});

const initialActivityEvents: BuildActivityEvent[] = [understandingEvent];

if (baseCodeForEdit) {
  const inspectedAt = Date.now();

  initialActivityEvents.push(
    createBuildActivityEvent({
      kind: "review",
      status: "success",
      title: "Inspecting existing project",
      detail:
        "Existing project source, architecture context, and recent change history were analyzed before applying updates.",
      startedAt: inspectedAt,
      endedAt: inspectedAt,
    }),
  );
}

publishBuildEvents(initialActivityEvents);
const addPlanEvent = (
  event: Omit<BuildActivityEvent, "id" | "startedAt">,
) => {
  const nextEvent = createBuildActivityEvent(event);
  publishBuildEvents([...liveBuildEvents, nextEvent]);
  return nextEvent.id;
};

const patchPlanEvent = (
  eventId: string,
  patch: Parameters<typeof updateBuildActivityEvent>[1],
) => {
  publishBuildEvents(
    liveBuildEvents.map((event) =>
      event.id === eventId
        ? updateBuildActivityEvent(event, patch)
        : event,
    ),
  );
};
      addPlanEvent({
  kind: "planning",
  status: "success",
  title: "Implementation plan ready",
  detail: "The requested changes have been organized into a file-by-file build plan.",
});
      const canResume = partialBuildRef.current?.prompt === effectivePrompt;
      let generatedCode = canResume
        ? partialBuildRef.current?.code ?? ""
        : editMode && lastCode ? normalizeFileMarkers(lastCode) : "";
      const blueprint = Array.isArray(implementationPlan?.fileBlueprint) ? implementationPlan.fileBlueprint as Array<{ path: string; purpose: string }> : [];
      if (!blueprint.length) throw new Error("The implementation plan did not include a file blueprint.");
      const recentlyChangedPaths = recentChanges.flatMap((record) => record.changedPaths).slice(0, 12);
      const plannedFiles = editMode && generatedCode
        ? selectFilesForEdit(generatedCode, effectivePrompt, { understanding, recentlyChanged: recentlyChangedPaths }).map((path) => blueprint.find((file) => file.path === path) ?? ({ path, purpose: `Apply the requested change to ${path}` }))
        : blueprint;
      if (editMode) setBuildTimeline((current) => [...current, `Targeted files: ${plannedFiles.map((f) => f.path).join(", ")}`]);
      const uniqueFiles = orderBuildFiles([...new Map(plannedFiles.map((file) => [file.path, file])).values()], { understanding: understanding ?? undefined });
      if (!uniqueFiles.length) throw new Error("The plan did not select any files to generate.");
      if (uniqueFiles.length > 1) setBuildTimeline((current) => [...current, `Build order: ${uniqueFiles.map((f) => f.path).join(" -> ")}`]);
      setBuildFiles(uniqueFiles.map(({ path, purpose }) => ({ path, purpose, status: "queued" })));
      const requiredPaths = editMode
        ? [...(generatedCode.matchAll(/^\s*\/\/\s*FILE:\s*([^\n]+)/gm))].map((match) => match[1].trim())
        : uniqueFiles.filter((file) => file.path === "src/App.tsx" || file.path === "src/App.jsx" || file.path === "src/styles.css").map((file) => file.path);

      const previouslyCompleted = new Set(canResume ? partialBuildRef.current?.completedPaths ?? [] : []);
      setBuildFiles(uniqueFiles.map(({ path, purpose }) => ({ path, purpose, status: previouslyCompleted.has(path) ? "completed" : "queued" })));
     const fileEventIds = new Map<string, string>();
      const buildResult = await runSequentialFileBuild({
        files: uniqueFiles,
        initialSource: generatedCode,
        completedPaths: [...previouslyCompleted],
        signal: controller.signal,
        retries: 1,
       generate: async (file) => {
  setProgressStage(`Generating ${file.path}`);

  const providerEventId = addPlanEvent({
    kind: "tool",
    status: "running",
    title: `AI is generating ${file.path}`,
    detail: `Sending generation request to ${generationSettings.provider}.`,
    source: {
      name: generationSettings.provider,
    },
  });

  try {
    const { data: fileData, error: fileError } =
      await supabase.functions.invoke("Appigen", {
        body: {
          mode: "build_file",
          prompt: effectivePrompt,
          file,
          requirements: Array.isArray(implementationPlan?.requirements)
            ? implementationPlan.requirements
            : [effectivePrompt],
          specification: implementationPlan?.specification ?? null,
          requirementTrace: Array.isArray(implementationPlan?.requirementTrace)
            ? implementationPlan.requirementTrace
            : [],
          fileTree: [...new Set([
            ...requiredPaths,
            ...uniqueFiles.map(({ path }) => path),
          ])],
          existingSource: editMode ? (lastCode ?? "").slice(0, 22000) : "",
          implementationContext: generatedCode.slice(-14000),
          architecture: `${planSummary}\nArchitecture strategy: ${
            typeof (implementationPlan?.architecture as { strategy?: string } | undefined)?.strategy === "string"
              ? (implementationPlan?.architecture as { strategy?: string }).strategy
              : "adaptive"
          }\nUser architecture instructions: ${generationSettings.systemInstructions ?? ""}\nResponse language: ${intent.responseLanguage}`,
          projectUnderstanding: understandingText,
          projectMemory: memoryText,
          changeSummary: recentChangeSummary,
          provider: generationSettings.provider,
          model: generationSettings.model,
          temperature: generationSettings.temperature,
          topP: generationSettings.topP,
          responseLanguage: intent.responseLanguage,
          intent: intent.intent,
          followUp: followUpText,
        },
        signal: controller.signal,
      });

    if (fileError) throw fileError;

    const validatedResult = validateBuildFileResponse(fileData, file.path);
    const providerName = validatedResult.provider ?? generationSettings.provider;

    patchPlanEvent(providerEventId, {
      status: "success",
      detail: `${providerName} successfully generated ${file.path}.`,
      source: { name: providerName },
    });

    return validatedResult;
  } catch (error) {
    patchPlanEvent(providerEventId, {
      status: "error",
      detail: error instanceof Error ? error.message : "AI generation failed.",
    });
    throw error;
  }
},
 
        validate: (file, result) => {
          const fileValidationError = validateGeneratedFile(result.path, result.content, [...new Set([...requiredPaths, ...uniqueFiles.map(({ path }) => path)])]);
          if (fileValidationError) throw new Error(fileValidationError);
          buildProvider = result.provider ?? buildProvider;
          setProgressStage(`Validating ${file.path}`);
        },
        merge: (source, file, result) => mergeGeneratedFile(source, file.path, result.content),
        onProgress: (event, source, completedPaths) => {
        const nextBuildFiles = buildFilesRef.current.map((item) =>
  item.path === event.path ? { ...item, ...event } : item
);
buildFilesRef.current = nextBuildFiles;
setBuildFiles(nextBuildFiles);
          if (event.status === "generating") {
            setBuildTimeline((current) => [...current, `Creating ${event.path}`]);
            setProgressStage(`Generating ${event.path}`);
            const existingFileEventId = fileEventIds.get(event.path);

if (existingFileEventId) {
  patchPlanEvent(existingFileEventId, {
    status: "running",
    detail: "Generating file content.",
  });
} else {
  const fileEventId = addPlanEvent({
    kind: "file",
    status: "running",
    title: `Creating ${event.path}`,
    detail: "Generating file content.",
    filePath: event.path,
  });

  fileEventIds.set(event.path, fileEventId);
}
          } else if (event.status === "validating") {
            setBuildTimeline((current) => [...current, `Validating ${event.path}`]);
            setProgressStage(`Validating ${event.path}`);
          const existingValidationId = fileEventIds.get(
  `${event.path}:validation`,
);

if (existingValidationId) {
  patchPlanEvent(existingValidationId, {
    status: "running",
    detail: "Validating generated file structure and content.",
    endedAt: undefined,
  });
} else {
  const validationEventId = addPlanEvent({
    kind: "validation",
    status: "running",
    title: `Checking ${event.path}`,
    detail: "Validating generated file structure and content.",
    filePath: event.path,
  });
  fileEventIds.set(`${event.path}:validation`, validationEventId);
}
          } else if (event.status === "retrying") {
            setBuildTimeline((current) => [...current, `Retrying ${event.path}${event.error ? `: ${event.error}` : ""}`]);
            setProgressStage(`Retrying ${event.path}`);
            const retryFileEventId = fileEventIds.get(event.path);

if (retryFileEventId) {
  patchPlanEvent(retryFileEventId, {
    status: "running",
    detail: `Retrying file generation. ${event.error ?? ""}`,
    endedAt: undefined,
  });
}

const retryValidationId = fileEventIds.get(
  `${event.path}:validation`,
);

if (retryValidationId) {
  patchPlanEvent(retryValidationId, {
    status: "warning",
    detail: "Previous validation attempt needs another check.",
  });
}
          } else if (event.status === "failed") {
            setBuildTimeline((current) => [...current, `Failed ${event.path}: ${event.error ?? "unknown error"}`]);
            const failedFileEventId = fileEventIds.get(event.path);

if (failedFileEventId) {
  patchPlanEvent(failedFileEventId, {
    status: "error",
    detail: event.error ?? "File generation failed.",
    endedAt: Date.now(),
  });
}

const failedValidationId = fileEventIds.get(
  `${event.path}:validation`,
);

if (failedValidationId) {
  patchPlanEvent(failedValidationId, {
    status: "error",
    detail: event.error ?? "File validation failed.",
    endedAt: Date.now(),
  });
}
          }
          if (event.status === "completed") {
            const completedFileEventId = fileEventIds.get(event.path);

if (completedFileEventId) {
  patchPlanEvent(completedFileEventId, {
    status: "success",
    detail: "File generated successfully.",
    endedAt: Date.now(),
  });
}
           const completedValidationId = fileEventIds.get(
  `${event.path}:validation`,
);

if (completedValidationId) {
  patchPlanEvent(completedValidationId, {
    status: "success",
    detail: "Validation completed successfully.",
    endedAt: Date.now(),
  });
} 
            setBuildTimeline((current) => [...current, `Completed ${event.path}`]);
            partialBuildRef.current = { prompt: trimmed, code: source, completedPaths };
            generatedCode = source;
            setWorkingCode(source);
            if (!user && readAppPreferences().autoDraft && !readProjectDraft()?.ownerId) {
  const checkpointFiles = buildFilesRef.current.map((item) =>
    item.path === event.path ? { ...item, ...event } : item
  );

  writeProjectDraft({
    projectId: null,
    title: projectTitle,
    prompt: trimmed,
    code: source,
    messages: currentMessagesRef.current,
    versions,
    updatedAt: Date.now(),
    buildRecovery: {
      prompt: trimmed,
      completedPaths: [...completedPaths],
      buildFiles: checkpointFiles,
      buildTimeline: [...buildTimeline, `Completed ${event.path}`],
      currentStage: `Completed ${event.path}`,
    },
  });
}
            const count = completedPaths.length;
            setMessages((current) => current.map((message, messageIndex) => messageIndex === current.length - 1 && message.role === "assistant" && message.content.startsWith("Implementation plan")
              ? { ...message, content: `${planSummary}\n\nFiles completed: ${count}/${uniqueFiles.length}` }
              : message));
          }
        },
      });
      generatedCode = buildResult.source;
      const generatedValidationError = validateFileTree(generatedCode, requiredPaths) || validateGeneratedCode(generatedCode, !editMode);
      if (generatedValidationError) throw new Error(`The generated project is invalid: ${generatedValidationError}`);
const reviewEventId = addPlanEvent({
  kind: "review",
  status: "running",
  title: "Reviewing generated project",
  detail: "Checking the complete project for structural and implementation issues.",
});
      setProgressStage("Reviewing");
      setBuildTimeline((current) => [...current, "Reviewing the complete project"]);
      const reviewProviderEventId = addPlanEvent({
  kind: "tool",
  status: "running",
  title: "AI provider is reviewing the project",
  detail: `Sending project review request to ${buildProvider}.`,
  source: {
    name: buildProvider,
  },
});
      const { data: reviewData, error: reviewError } = await supabase.functions.invoke("Appigen", {
        body: {
          mode: "review",
          prompt: trimmed,
          code: generatedCode,
          plan: implementationPlan,
          existingProject: editMode,
          provider: buildProvider.split(":")[0],
          model: generationSettings.model,
          safety: generationSettings.safety,
        },
        signal: controller.signal,
      });
      if (reviewError) throw reviewError;
      if (typeof reviewData?.code !== "string" || !reviewData.code.trim()) throw new Error("The review stage returned no project source.");
    patchPlanEvent(reviewProviderEventId, {
  status: "success",
  detail: `${buildProvider} completed the project review.`,
});
      const aiReviewFindings = normalizeReviewFindings(reviewData?.findings);
      if (aiReviewFindings.length) setBuildTimeline((current) => [...current, ...aiReviewFindings.map((finding) => `Review finding — ${finding.path}: ${finding.issue}`)]);
      if (reviewData?.repairAttempted && Array.isArray(reviewData?.changedPaths)) setBuildTimeline((current) => [...current, ...reviewData.changedPaths.filter((path: unknown): path is string => typeof path === "string").map((path: string) => `Repaired ${path}`)]);
      generatedCode = normalizeFileMarkers(reviewData.code);
patchPlanEvent(reviewEventId, {
  status: "success",
  detail: aiReviewFindings.length
    ? `Review completed with ${aiReviewFindings.length} finding(s).`
    : "Project review completed successfully.",
  endedAt: Date.now(),
});
      const finalValidationEventId = addPlanEvent({
  kind: "validation",
  status: "running",
  title: "Running final project validation",
  detail: "Checking the reviewed project structure and generated code.",
});
      setProgressStage("Validating");
      setBuildTimeline((current) => [...current, "Running final project validation"]);
      const validationError = validateFileTree(generatedCode, requiredPaths) || validateGeneratedCode(generatedCode, !editMode);
  if (validationError) {
  patchPlanEvent(finalValidationEventId, {
    status: "error",
    detail: validationError,
    endedAt: Date.now(),
  });

  throw new Error(`The reviewed project is invalid: ${validationError}`);
}
      patchPlanEvent(finalValidationEventId, {
  status: "success",
  detail: "Final project validation passed successfully.",
  endedAt: Date.now(),
});
      partialBuildRef.current = null;
      let activityVersionId: string | undefined;
      if (editMode && lastCode) {
        const snapshot: LocalProjectVersion = { id: crypto.randomUUID(), code: lastCode, prompt: trimmed, createdAt: Date.now() };
        const nextVersion: LocalProjectVersion = { id: crypto.randomUUID(), code: generatedCode, prompt: trimmed, createdAt: Date.now() };
        versionsAfterBuild = [nextVersion, snapshot, ...versions].slice(0, 50);
        setVersions(versionsAfterBuild);
        writeLocalVersion(chatKey, snapshot);
        writeLocalVersion(chatKey, nextVersion);
        activityVersionId = nextVersion.id;
        if (user && projectId) {
          const { data: auth } = await supabase.auth.getUser();
          if (auth.user) {
            try {
              await createProjectVersion({ projectId, userId: auth.user.id, code: lastCode, prompt: trimmed, id: snapshot.id });
              await createProjectVersion({ projectId, userId: auth.user.id, code: generatedCode, prompt: trimmed, id: nextVersion.id });
            } catch (versionError) {
              toast({
                title: "Version saved locally",
                description: `Cloud version history could not be updated: ${versionError instanceof Error ? versionError.message : "Unknown error"}`,
                variant: "destructive",
              });
            }
          }
        }
      }
      setProgressStage("Updating preview");
      setBuildTimeline((current) => [...current, "Validation passed; updating preview"]);
      generatedPreview = true;
      runtimeIssuesRef.current = [];
      repairAttemptsRefState.current = [];
      const fileCount = [...generatedCode.matchAll(/^\s*\/\/\s*FILE:/gm)].length || 1;
      const validationSummary = getValidationSummary(Boolean(reviewData?.reviewSkipped), fileCount);
      const finalTitle = resolveProjectTitle({ editMode, planTitle: planTitleApplied, fallback: suggestProjectTitle(trimmed), currentTitle: projectTitle });
      if (finalTitle !== projectTitle) setProjectTitle(finalTitle);

      const changeRecord = (editMode || baseCodeForEdit)
        ? computeChangeRecord({ projectKey, before: baseCodeForEdit, after: generatedCode, prompt: trimmed, reason: editMode ? "Follow-up edit" : "Project update" })
        : null;
      if (changeRecord) {
        setBuildTimeline((current) => [...current, `Change tracking: ${changeRecord.summary}`]);
        writeProjectChangeRecord(projectKey, changeRecord);
      }
      const updatedMemory = updateProjectMemory({
        existing: readProjectMemory(projectKey),
        projectKey,
        projectId,
        title: finalTitle,
        understanding: understandProject(generatedCode, projectId),
        messages: buildMessages,
        prompt: trimmed,
        changedFiles: changeRecord?.changedPaths ?? [],
        changeSummary: changeRecord ? formatChangeRecord(changeRecord) : undefined,
      });
      writeProjectMemory(projectKey, updatedMemory);
      const memoryNote = updatedMemory.conflicts.length ? `\n\nPotential decision conflicts detected (preserved for review): ${updatedMemory.conflicts.join("; ")}` : "";
      pendingBuildRef.current = { title: finalTitle, provider: buildProvider, editMode, validationSummary, ...(changeRecord ? { changeSummary: formatChangeRecord(changeRecord) } : {}), ...(memoryNote ? { memoryNote } : {}) };
      const initialQuality = buildQualityState({
        code: generatedCode,
        prompt: trimmed,
        reviewFindings: aiReviewFindings,
        runtimeErrors: [],
        repairAttempts: [],
        previewHealth: { status: "running", summary: "Static/project validation passed. Awaiting live preview mount/runtime verification (pending)." },
      });
      setQualityState(initialQuality);
      setPreviewRuntime({ status: "pending" });
      setLastCode(generatedCode);
      setWorkingCode(generatedCode);
      setDoc(buildDocFromPrompt(trimmed, generatedCode));
      if (!editMode) {
        const initialVersion: LocalProjectVersion = { id: crypto.randomUUID(), code: generatedCode, prompt: trimmed, createdAt: Date.now() };
        versionsAfterBuild = [initialVersion];
        setVersions(versionsAfterBuild);
        activityVersionId = initialVersion.id;
      }
      const activityFiles = buildFilesRef.current.length ? buildFilesRef.current : uniqueFiles.map((file) => ({ path: file.path, purpose: file.purpose, status: "completed" as const }));
      const activityTimeline = buildTimelineRef.current;
      addPlanEvent({
  kind: "complete",
  status: "success",
  title: "Project generation completed",
  detail: "All generated files passed final validation. Live preview verification is still pending.",
});
    addPlanEvent({
  kind: "preview",
  status: "running",
  title: "Waiting for live preview",
  detail: "Generated project is ready. Waiting for the preview to mount and report runtime status.",
});
    
      const finalActivity: BuildActivity = {
        id: activityId,
        status: "success",
        title: editMode ? "Updated your project" : "Built your project",
        stage: validationSummary,
        files: activityFiles,
        timeline: activityTimeline,
        startedAt: buildStartedAt,
        endedAt: Date.now(),
        versionId: activityVersionId,
        provider: buildProvider,
        validation: [validationSummary, `Validation passed for ${fileCount} source file${fileCount === 1 ? "" : "s"}`],
        errors: [],
      };
      const activityMessage: ChatMessage = { role: "assistant", content: finalActivity.title, kind: "activity", title: finalActivity.title, explanation: resolvedExplanation, activity: finalActivity, timestamp: Date.now() };
      const savingEventId = addPlanEvent({
        kind: "saving",
        status: "running",
        title: "Saving project",
        detail: "Saving generated files, conversation, and project version.",
      });

      const messagesWithBuildEvents = buildMessages.map((message) =>
        message.timestamp === planMessageTimestamp
          ? { ...message, events: liveBuildEvents }
          : message
      );

      const completedMessages = [
        ...messagesWithBuildEvents,
        {
          role: "assistant" as const,
          content: editMode
            ? `Project updated. ${validationSummary}${changeRecord ? `\n\n${formatChangeRecord(changeRecord)}` : ""}${memoryNote}\n\nLive preview verification: pending (awaiting successful mount). I will report runtime errors if detected. Your previous version is available to restore.`
            : `Project generated. ${validationSummary}\n\nLive preview verification: pending (awaiting successful mount). I will report runtime errors if detected.`,
          timestamp: Date.now(),
        },
        activityMessage,
      ];

      const getFinalSaveMessages = () =>
        completedMessages.map((message) =>
          message.timestamp === planMessageTimestamp
            ? { ...message, events: liveBuildEvents }
            : message
        );

      setPrompt("");

      if (user) {
        setProgressStage("Saving");
        setBuildTimeline((current) => [...current, "Saving project and version"]);

        const uid = session?.user.id;

        if (uid) {
          try {
            const savedId = await persistProject({
              projectId: editMode ? projectId : null,
              userId: uid,
              title: finalTitle,
              prompt: trimmed,
              code: generatedCode,
              messages: completedMessages,
              expectedUpdatedAt: editMode ? projectUpdatedAt ?? undefined : undefined,
            });

            setProjectId(savedId);
            setLastSyncedCode(generatedCode);

            const authoritative = await loadProject(savedId, uid);
            setProjectUpdatedAt(authoritative.updated_at);
        const persistedMemory: ProjectMemory = {
  ...updatedMemory,
  projectId: savedId,
  projectKey: savedId,
};

writeProjectMemory(savedId, persistedMemory);
await saveProjectMemory(savedId, uid, persistedMemory);
            const memorySavedProject = await loadProject(savedId, uid);
            setProjectUpdatedAt(memorySavedProject.updated_at);
            syncOpenedSavedProject(memorySavedProject);
            if (!editMode) {
              const initialVersion = await createProjectVersion({
                projectId: savedId,
                userId: uid,
                code: generatedCode,
                prompt: trimmed,
                id: activityVersionId,
              });
              setVersions([initialVersion]);
              writeLocalVersion(savedId, initialVersion);
            }

            const finalizedMessages = getFinalSaveMessages();

            await persistProject({
              projectId: savedId,
              userId: uid,
              title: finalTitle,
              prompt: trimmed,
              code: generatedCode,
              messages: finalizedMessages,
              expectedUpdatedAt: authoritative.updated_at,
            });

            const finalProject = await loadProject(savedId, uid);
            setProjectUpdatedAt(finalProject.updated_at);
            syncOpenedSavedProject(finalProject);
            discardProjectDraft();

            patchPlanEvent(savingEventId, {
              status: "success",
              detail: "Project, version, and final conversation saved successfully.",
              endedAt: Date.now(),
            });
          } catch (saveError) {
            patchPlanEvent(savingEventId, {
              status: "warning",
              detail: `Cloud save could not be fully confirmed: ${saveError instanceof Error ? saveError.message : "Unknown save error"}. Recovery draft was preserved.`,
              endedAt: Date.now(),
            });

            const finalizedMessages = getFinalSaveMessages();
            const recoveryDraft = readProjectDraft();

            writeProjectDraft({
              projectId:
                recoveryDraft?.code === generatedCode
                  ? recoveryDraft.projectId
                  : editMode ? projectId : null,
              ownerId: uid,
              title: finalTitle,
              prompt: trimmed,
              code: generatedCode,
              messages: finalizedMessages,
              versions: versionsAfterBuild,
              updatedAt: Date.now(),
            });

            toast({
              title: "Build complete, cloud save needs attention",
              description: saveError instanceof Error
                ? saveError.message
                : "Your recovery draft was preserved. Retry saving when possible.",
              variant: "destructive",
            });
          }
        } else {
          patchPlanEvent(savingEventId, {
            status: "warning",
            detail: "Account session was unavailable. Project could not be confirmed as saved.",
            endedAt: Date.now(),
          });
        }
      } else {
        setProgressStage("Saving");

        if (!editMode && activityVersionId) {
          const initialVersion: LocalProjectVersion = {
            id: activityVersionId,
            code: generatedCode,
            prompt: trimmed,
            createdAt: Date.now(),
          };
          versionsAfterBuild = [initialVersion];
          setVersions(versionsAfterBuild);
          writeLocalVersion(chatKey, initialVersion);
        }

        writeProjectDraft({
          projectId: null,
          title: finalTitle,
          prompt: trimmed,
          code: generatedCode,
          messages: getFinalSaveMessages(),
          versions: versionsAfterBuild,
          buildRecovery: null,
          updatedAt: Date.now(),
        });

        patchPlanEvent(savingEventId, {
          status: "success",
          detail: "Project draft and conversation saved locally.",
          endedAt: Date.now(),
        });

        setBuildTimeline((current) => [...current, "Saved local project draft"]);
      }
                 addNotification({ kind: "build", title: editMode ? "Project updated" : "Project generated", description: `${finalTitle} · preview verification pending` });
      void trackAnonymousUsage("build_completed").catch((error: unknown) => console.warn("Anonymous usage telemetry could not be recorded:", error));
      saveActivity({
        kind: editMode ? "edit" : "build",
        title: editMode ? "Project updated (verification pending)" : "Project generated (verification pending)",
        detail: `${finalTitle} · ${buildProvider}`,
        durationMs: Date.now() - buildStartedAt,
        promptCharacters: trimmed.length,
      });
      toast({
        title: editMode ? "Project updated" : "Project generated",
        description: "Static/project validation passed. Awaiting live preview verification; errors will be reported if detected.",
      });
    } catch (err: unknown) {
            if (requestSequence !== requestSequenceRef.current) return;
            if (questionMode) {
        const wasAborted =
          (err instanceof Error && err.name === "AbortError") ||
          controller.signal.aborted;

        console.error("Chat response failed:", err);

        const message = wasAborted
          ? "Response stopped. You can send another message."
          : await getFunctionErrorMessage(
              err,
              "I couldn't complete that response."
            );

        const failedMessages: ChatMessage[] = [
          ...nextMessages,
          {
            role: "assistant",
            content: message,
            timestamp: Date.now(),
          },
        ];
        setMessages(failedMessages);

        if (user && session?.user.id && projectId) {
          try {
            const savedId = await persistProject({
              projectId,
              userId: session.user.id,
              title: projectTitle,
              prompt: trimmed,
              code: lastCode ?? "",
              messages: failedMessages,
              expectedUpdatedAt: chatSaveUpdatedAt ?? undefined,
            });
            if (requestSequence !== requestSequenceRef.current) return;
            const savedProject = await loadProject(savedId, session.user.id);
            if (requestSequence !== requestSequenceRef.current) return;
            setProjectUpdatedAt(savedProject.updated_at);
            setLastSyncedCode(savedProject.code);
            lastSyncedPromptRef.current = savedProject.prompt;
            lastSyncedTitleRef.current = savedProject.title;
            lastSyncedMessagesRef.current = JSON.stringify(savedProject.messages);
          } catch (saveError) {
            toast({
              title: "Chat save failed",
              description: saveError instanceof Error
                ? saveError.message
                : "The failed response could not be saved to this project.",
              variant: "destructive",
            });
          }
        }

        toast({
          title: wasAborted ? "Response stopped" : "Chat response failed",
          description: message,
        });

        return;
      }
      setSidebarHidden(false);
setSidebarPinned(true);
setSidebarOverlayOpen(false); 
      if ((err instanceof Error && err.name === "AbortError") || controller.signal.aborted) {
        const stoppedFiles = buildFilesRef.current.map((file) => file.status === "generating" || file.status === "validating" || file.status === "queued" || file.status === "retrying" ? { ...file, status: "failed" as const, error: "Stopped by user" } : file);
        buildFilesRef.current = stoppedFiles;
        setBuildFiles(stoppedFiles);
        const stoppedSummary = `${stoppedFiles.filter((file) => file.status === "completed").length}/${stoppedFiles.length} files completed`;
        const stoppedActivity: BuildActivity = {
          id: activityId,
          status: "stopped",
          title: "Stopped by user",
          stage: `${stoppedSummary}; remaining files were not generated.`,
          files: stoppedFiles,
          timeline: [...buildTimelineRef.current, "Stopped by user"],
          startedAt: buildStartedAt,
          endedAt: Date.now(),
          provider: buildProvider,
          validation: [],
          errors: [],
        };
   

setMessages((current) => {
  const nextMessages = [
    ...current.map((message) =>
      message.timestamp === planMessageTimestamp && message.events
        ? {
            ...message,
            events: [
              ...message.events.map((event) =>
                event.status === "running" || event.status === "pending"
                  ? {
                      ...event,
                      status: "warning" as const,
                      detail: "Build stopped by user.",
                      endedAt: Date.now(),
                    }
                  : event,
              ),
              createBuildActivityEvent({
                kind: "complete",
                status: "warning",
                title: "Build stopped",
                detail: `${stoppedSummary}. Completed files have been kept.`,
              }),
            ],
          }
        : message,
    ),
    {
      role: "assistant" as const,
      content: `Build stopped by you. ${stoppedSummary}. Completed files are kept and this prompt can resume safely.`,
      timestamp: Date.now(),
    },
    {
      role: "assistant" as const,
      content: stoppedActivity.title,
      kind: "activity" as const,
      title: stoppedActivity.title,
      explanation: resolvedExplanation,
      activity: stoppedActivity,
      timestamp: Date.now(),
    },
  ];

  const partial = partialBuildRef.current;
  const existingDraft = readProjectDraft();

  if (
    !user &&
    partial &&
    readAppPreferences().autoDraft &&
    !existingDraft?.ownerId
  ) {
    writeProjectDraft({
      projectId: null,
      title: projectTitle,
      prompt: partial.prompt,
      code: partial.code,
      messages: nextMessages,
      versions,
      updatedAt: Date.now(),
      buildRecovery: {
        prompt: partial.prompt,
        completedPaths: [...partial.completedPaths],
        buildFiles: stoppedFiles,
        buildTimeline: [...buildTimelineRef.current, "Stopped by user"],
        currentStage: "Paused",
      },
    });
  }

  return nextMessages;
});
        toast({ title: "Build stopped", description: `Stopped after ${stoppedSummary}. Your prompt is still here; you can try again.` });
        return;
      }
      setBuildFiles((current) => current.map((file) => file.status === "generating" || file.status === "validating" ? { ...file, status: "failed", error: err instanceof Error ? err.message : "Generation failed" } : file));
      console.error("Build failed:", err);
      const errorMessage = await getFunctionErrorMessage(err, "Something went wrong calling the AI.");
      const staleGenerator =
        errorMessage.includes("does not support the planning route") ||
        errorMessage.includes("generic sample") ||
        (errorMessage.includes("generated project is invalid") &&
          /missing src\/styles\.css|missing a focused screen|missing reusable UI|must import its app-specific|must compose a page|reusable component from src\/components/i.test(errorMessage));
      const msg = staleGenerator
        ? `The deployed Appigen Edge Function is outdated or returned a generic project. Deploy the latest function before building again. Your prompt and current preview were kept unchanged.${errorMessage.includes("generated project is invalid") ? ` Validation: ${errorMessage.replace("The generated project is invalid: ", "")}` : ""}`
        : errorMessage;
      const failedFiles = buildFilesRef.current.map((file) => file.status === "generating" || file.status === "validating" || file.status === "queued" || file.status === "retrying" ? { ...file, status: "failed" as const, error: file.error ?? msg } : file);
      buildFilesRef.current = failedFiles;
      setBuildFiles(failedFiles);
      const failedActivity: BuildActivity = {
        id: activityId,
        status: "error",
        title: "Build unsuccessful",
        stage: msg,
        files: failedFiles,
        timeline: [...buildTimelineRef.current, `Failed: ${msg}`],
        startedAt: buildStartedAt,
        endedAt: Date.now(),
        provider: buildProvider,
        validation: [],
        errors: [msg],
      };
 setMessages((current) => {
  const nextMessages = [
    ...current.map((message) =>
      message.timestamp === planMessageTimestamp && message.events
        ? {
            ...message,
            events: [
              ...message.events.map((event) =>
                event.status === "running" || event.status === "pending"
                  ? {
                      ...event,
                      status: "error" as const,
                      detail: msg,
                      endedAt: Date.now(),
                    }
                  : event,
              ),
              createBuildActivityEvent({
                kind: "error",
                status: "error",
                title: "Build failed",
                detail: msg,
              }),
            ],
          }
        : message,
    ),
    {
      role: "assistant" as const,
      content: `Build failed: ${msg}`,
      timestamp: Date.now(),
    },
    {
      role: "assistant" as const,
      content: failedActivity.title,
      kind: "activity" as const,
      title: failedActivity.title,
      explanation: resolvedExplanation,
      activity: failedActivity,
      timestamp: Date.now(),
    },
  ];

  const partial = partialBuildRef.current;
  const existingDraft = readProjectDraft();

  if (
    !user &&
    partial &&
    readAppPreferences().autoDraft &&
    !existingDraft?.ownerId
  ) {
    writeProjectDraft({
      projectId: null,
      title: projectTitle,
      prompt: partial.prompt,
      code: partial.code,
      messages: nextMessages,
      versions,
      updatedAt: Date.now(),
      buildRecovery: {
        prompt: partial.prompt,
        completedPaths: [...partial.completedPaths],
        buildFiles: failedFiles,
        buildTimeline: [...buildTimelineRef.current, `Failed: ${msg}`],
        currentStage: "Failed",
      },
    });
  }

  return nextMessages;
});
         } finally {
      if (requestSequence === requestSequenceRef.current && !durableQueueAcceptedRef.current) {
        setIsChatThinking(false);
       abortRef.current = null;
activeRequestModeRef.current = null;
setIsBuilding(false);
        setIsGeneratingApp(false);
        setProgressStage("Planning");

        if (!generatedPreview && !lastCode) setMobileStudioTab("chat");

        window.setTimeout(() => {
          const desktop = window.matchMedia("(min-width: 768px)").matches;
          if (desktop || mobileStudioTab === "chat") promptInputRef.current?.focus();
        }, 0);
      }
    }
  };

  const editMessage = (timestamp: number) => {
    if (isBuilding || isChatThinking) return;
    const message = messages.find(
      (item) => item.role === "user" && item.timestamp === timestamp,
    );
    if (!message) return;
    pendingPromptActionRef.current = { type: "edit", targetTimestamp: timestamp };
    setEditingMessageTimestamp(timestamp);
    setPrompt(message.content);
    promptInputRef.current?.focus();
  };

  const regenerateResponse = (timestamp: number) => {
    if (isBuilding || isChatThinking) return;
    const response = messages.find(
      (item) => item.role === "assistant" && item.timestamp === timestamp,
    );
    const responseIndex = messages.findIndex((item) => item === response);
    if (!response || responseIndex < 0 || response.kind === "activity") return;
    let userMessage: ChatMessage | undefined;
    for (let index = responseIndex - 1; index >= 0; index--) {
      if (messages[index].role === "user" && messages[index].kind !== "activity") {
        userMessage = messages[index];
        break;
      }
    }
    if (!userMessage) {
      toast({
        title: "Cannot regenerate this response",
        description: "The original prompt is not available in this conversation.",
        variant: "destructive",
      });
      return;
    }

    pendingPromptActionRef.current = {
      type: "regenerate",
      targetTimestamp: timestamp,
    };
    setEditingMessageTimestamp(null);
    setPrompt(userMessage.content);
    void handleBuild(undefined, userMessage.content);
  };

  const cancelMessageEdit = () => {
    pendingPromptActionRef.current = null;
    setEditingMessageTimestamp(null);
    setPrompt("");
  };

  useEffect(() => {
    if (!resumePendingProjectBuild) return;

    const promptToResume = pendingBuildPromptRef.current;
    if (!promptToResume) {
      setResumePendingProjectBuild(false);
      return;
    }

    pendingBuildPromptRef.current = null;
    setResumePendingProjectBuild(false);
    void handleBuild();
  }, [resumePendingProjectBuild]);

  const stopBuild = async () => {
  // Stop any local generation immediately.
abortRef.current?.abort();

if (activeRequestModeRef.current === "chat") {
  return;
}

const userId = session?.user.id;
  if (!userId) return;

  try {
    const activeJob = projectId
      ? await loadLatestBuildJob(projectId, userId)
      : await loadLatestActiveBuildJob(userId);
    if (!activeJob || !["queued", "running", "retrying"].includes(activeJob.status)) return;

    const { data, error } = await appigenSupabase.rpc(
      "cancel_appigen_build_job",
      { p_job_id: activeJob.id }
    );

    if (error) throw error;

    if (!data) {
      toast({
        title: "Build already finished",
        description: "There is no active build left to stop.",
      });
    } else {
      activeBuildJobIdRef.current = null;
    }
  } catch (error) {
    toast({
      title: "Could not stop build",
      description: error instanceof Error ? error.message : "Please try again.",
      variant: "destructive",
    });
  }
};
  const handlePromptChange = (value: string) => {
    promptDirtyRef.current = true;
    setPrompt(value);
    if (!titleManuallyEdited) setProjectTitle(suggestProjectTitle(value));
    if (promptActivityTimer.current !== undefined) window.clearTimeout(promptActivityTimer.current);
    if (session?.user.id && value.trim()) {
      promptActivityTimer.current = window.setTimeout(() => {
        saveActivity({ kind: "prompt", title: "Prompt modified", detail: "Updated a build prompt" });
      }, 1400);
    }
  };
     const newProject = async () => {
    if (newProjectInFlightRef.current) return;
    newProjectInFlightRef.current = true;
       viewNavigationRequestRef.current += 1;
    const userId = session?.user.id;

    try {
      let savedProjectId = projectId;

      const workspaceToPreserve = captureStudioWorkspaceSnapshot();
      if (!openedSavedProjectRef.current) {
        studioWorkspaceSnapshotRef.current = workspaceToPreserve;
      }
      const preservedCode =
        workspaceToPreserve.workingCode ??
        workspaceToPreserve.lastCode ??
        workspaceToPreserve.partialBuild?.code ??
        "";
      const hasMeaningfulWork = hasMeaningfulStudioWork({
        prompt: workspaceToPreserve.prompt,
        code: preservedCode,
        messages: workspaceToPreserve.messages,
        hasUserContent: workspaceToPreserve.titleManuallyEdited,
        hasActiveBuild:
          workspaceToPreserve.isBuilding ||
          workspaceToPreserve.isGeneratingApp ||
          workspaceToPreserve.durableQueueAccepted ||
          Boolean(workspaceToPreserve.partialBuild),
      });
      const hasProjectContent = Boolean(workspaceToPreserve.projectId || hasMeaningfulWork);

      if (hasMeaningfulWork && !userId) {
        throw new Error("Sign in to save this workspace before starting a new project.");
      }

      if (abortRef.current && !durableQueueAcceptedRef.current) {
        requestSequenceRef.current += 1;
        abortRef.current.abort();
        abortRef.current = null;
        activeRequestModeRef.current = null;
        setIsBuilding(false);
        setIsGeneratingApp(false);
        setIsChatThinking(false);
      }

      if (userId && hasProjectContent) {
        await persistWorkspaceSnapshot(workspaceToPreserve);
        savedProjectId = workspaceToPreserve.projectId;
        if (!savedProjectId) {
          throw new Error("The current workspace could not be saved.");
        }

        // Pause only the build belonging to this project.
      const latestJob = await loadLatestBuildJob(savedProjectId, userId);

if (latestJob) {
  let pausedJob = latestJob;

  if (["queued", "running", "retrying"].includes(latestJob.status)) {
    const result = await pauseBuildJob(latestJob.id, userId);

    if (!result) {
      throw new Error(
        "The build status changed while saving. Please try New Project again."
      );
    }

    pausedJob = result;
  }

  // Save the latest incomplete build state before leaving this project.
  if (pausedJob.status === "paused") {
    await saveBuildCheckpoint(pausedJob.id, userId, {
      workingCode: preservedCode,
      buildFiles: workspaceToPreserve.buildFiles,
      buildTimeline: workspaceToPreserve.buildTimeline,
      currentStage: workspaceToPreserve.progressStage,
    });
  }
}
      }

      // Detach the old project only after preservation succeeds.
      if (userId) {
        await saveStudioSessionState({
          userId,
          projectId: null,
          title: "Untitled Project",
          prompt: "",
          messages: [],
          activeBuildJobId: null,
        });
      }

      abortRef.current?.abort();
      abortRef.current = null;
      activeRequestModeRef.current = null;
      durableQueueAcceptedRef.current = false;
      activeBuildJobIdRef.current = null;
      requestSequenceRef.current += 1;
      projectSelectionRequestRef.current += 1;
      pendingSavedProjectRef.current = null;
      setOpeningSavedProjectId(null);
      deferredSelectedProjectBuildRef.current = false;
      pendingBuildPromptRef.current = null;
      studioWorkspaceSnapshotRef.current = null;
      workspaceIdentityRef.current = crypto.randomUUID();
      workspaceCreateIdsRef.current.clear();
      openedSavedProjectRef.current = false;
      setViewedSavedProject(null);
      setResumePendingProjectBuild(false);

      if (chatKey === "local:current") clearLocalVersions(chatKey);

      partialBuildRef.current = null;
      buildFilesRef.current = [];
      buildTimelineRef.current = [];
      runtimeIssuesRef.current = [];
      repairAttemptsRefState.current = [];

      setProjectId(null);
      setProjectUpdatedAt(null);
      setLastSyncedCode(null);
      lastSyncedPromptRef.current = null;
      lastSyncedTitleRef.current = null;
      lastSyncedMessagesRef.current = null;
      lastStudioSessionSerializedRef.current = null;
      promptDirtyRef.current = false;

      setProjectTitle("Untitled Project");
      setTitleManuallyEdited(false);
      setProjectThumbnail(null);
      setPrompt("");
      setLastCode(null);
      setWorkingCode(null);
      setChangeBaseCode(null);
      setBuildFiles([]);
      setBuildTimeline([]);
      setMessages([]);
      setVersions([]);
      setQualityState(emptyQualityState());
      setDoc(buildDocFromPrompt(""));
      setActivityStartedAt(undefined);
      setActivityExplanation(undefined);
      setProgressStage("Planning");

      setIsBuilding(false);
      setIsChatThinking(false);
      setIsGeneratingApp(false);

      setPreviewRuntime({ status: "idle" });
      setView("studio");
      setSidebarActiveView("studio");
      setMobileStudioTab("chat");
      setSidebarPinned(true);
      setSidebarHidden(false);
      setSidebarOverlayOpen(false);
      setMobileSidebarOpen(false);
      persistWorkspaceNavigation("studio", null, null);

      discardProjectDraft();
    } catch (error) {
      toast({
        title: "Project could not be safely saved",
        description:
          error instanceof Error
            ? error.message
            : "Your current project is still open. Please try again.",
        variant: "destructive",
      });
    } finally {
      newProjectInFlightRef.current = false;
    }
  };
  const snapshotCode = async (code: string | null, action: string) => {
    if (!code || versions.some((version) => version.code === code)) return;
    const snapshot: LocalProjectVersion = { id: crypto.randomUUID(), code, prompt: action, createdAt: Date.now() };
    setVersions((current) => [snapshot, ...current].slice(0, 50));
    writeLocalVersion(chatKey, snapshot);
    if (user && projectId && session?.user.id) {
      const { error } = await supabase.from("project_versions").insert({
        id: snapshot.id,
        project_id: projectId,
        user_id: session.user.id,
        code: snapshot.code,
        prompt: snapshot.prompt,
      });
      if (error) throw error;
    }
  };

  const restoreVersion = (version: LocalProjectVersion) => {
    if (!(projectId && session?.user.id)) {
      void snapshotCode(lastCode, `Before restoring: ${version.prompt}`).catch((error: unknown) => {
        toast({ title: "Version snapshot failed", description: error instanceof Error ? error.message : "Could not preserve the current version.", variant: "destructive" });
      });
    }
    setLastCode(version.code); setWorkingCode(version.code); setPrompt(version.prompt); runtimeIssuesRef.current = []; repairAttemptsRefState.current = []; setQualityState(buildQualityState({ code: version.code, prompt: version.prompt })); setDoc(buildDocFromPrompt(version.prompt, version.code)); setVersionMenuOpen(false);
    if (projectId && session?.user.id) {
      void persistProject({ projectId, userId: session.user.id, title: projectTitle, prompt: version.prompt, code: version.code, messages, expectedUpdatedAt: projectUpdatedAt ?? undefined })
        .then(async (savedId) => {
          const authoritative = await loadProject(savedId, session.user.id);
          setProjectUpdatedAt(authoritative.updated_at);
          setLastSyncedCode(authoritative.code);
          lastSyncedPromptRef.current = authoritative.prompt;
          lastSyncedTitleRef.current = authoritative.title;
          lastSyncedMessagesRef.current = JSON.stringify(authoritative.messages);
          setVersions(await loadProjectVersions(savedId, session.user.id));
        })
        .catch((error: unknown) => toast({ title: "Version restored, save failed", description: error instanceof Error ? error.message : "Could not save the restored version.", variant: "destructive" }));
    }
    toast({ title: "Version restored" });
  };

  const resolveActivityCode = useCallback((versionId: string) =>
    versions.find((version) => version.id === versionId)?.code
    ?? readLocalVersionsForProject(chatKey).find((version) => version.id === versionId)?.code
    ?? null, [versions, chatKey]);

  const previewActivity = (activity: BuildActivity) => {
    const code = activity.versionId ? resolveActivityCode(activity.versionId) : null;
    if (!code) {
      toast({ title: "Preview unavailable", description: "The source snapshot for this activity is no longer stored.", variant: "destructive" });
      return;
    }
    setDoc(buildDocFromPrompt(activity.stage || projectTitle, code));
    setMobileStudioTab("preview");
  };

  const restoreActivityVersion = (versionId: string) => {
    const version = versions.find((item) => item.id === versionId)
      ?? readLocalVersionsForProject(chatKey).find((item) => item.id === versionId);
    if (!version) {
      toast({ title: "Version not found", description: "This activity's snapshot is no longer available.", variant: "destructive" });
      return;
    }
    restoreVersion(version);
  };

  const updateMessage = (timestamp: number, patch: Partial<ChatMessage>) =>
    setMessages((current) => current.map((message) => message.timestamp === timestamp ? { ...message, ...patch } : message));

 const resetDeletedProject = () => {
    // Stop any ongoing generation for the deleted project.
    abortRef.current?.abort();
    abortRef.current = null;
    partialBuildRef.current = null;

    clearLocalVersions(chatKey);
    writeProjectMessages(chatKey, []);
    discardProjectDraft();

    setProjectId(null);
    setProjectUpdatedAt(null);
    setLastSyncedCode(null);
    lastSyncedPromptRef.current = null;
    lastSyncedTitleRef.current = null;
    lastSyncedMessagesRef.current = null;
    promptDirtyRef.current = false;

    setProjectTitle("Untitled Project");
    setTitleManuallyEdited(false);
    setPrompt("");
    setLastCode(null);
    setWorkingCode(null);
    setChangeBaseCode(null);
    setBuildFiles([]);
    setBuildTimeline([]);
    buildFilesRef.current = [];
    buildTimelineRef.current = [];

    setMessages([]);
    setVersions([]);
    setDoc(buildDocFromPrompt(""));
    setActivityStartedAt(undefined);
    setActivityExplanation(undefined);
    setProgressStage("Planning");
    setIsBuilding(false);
    setIsGeneratingApp(false);

    setView("studio");
    setSidebarActiveView("studio");
    setMobileStudioTab("chat");
};
   
  
  const deleteVersion = async (version: LocalProjectVersion) => {
    const deletesLastVersion = versions.length === 1;
    if (!window.confirm(deletesLastVersion
      ? "Delete the last version? This will remove the app and reset Studio to Untitled Project."
      : "Delete this version and remove its prompt from the chat?")) return;
    const nextVersions = versions.filter((current) => current.id !== version.id);
    const nextMessages = removePromptConversationBlocks(messages, version.prompt);
    setVersionMenuOpen(false);
    let versionDeleted = false;
    try {
      if (user && projectId && session?.user.id) {
        await deleteProjectVersion(version.id, session.user.id);
        versionDeleted = true;
        if (nextVersions.length > 0) {
          await persistProject({ projectId, userId: session.user.id, title: projectTitle, prompt, code: lastCode, messages: nextMessages, expectedUpdatedAt: projectUpdatedAt ?? undefined });
          const authoritative = await loadProject(projectId, session.user.id);
          setProjectUpdatedAt(authoritative.updated_at);
          setLastSyncedCode(authoritative.code);
          lastSyncedPromptRef.current = authoritative.prompt;
          lastSyncedTitleRef.current = authoritative.title;
          lastSyncedMessagesRef.current = JSON.stringify(authoritative.messages);
        } else {
          await deleteProject(projectId, session.user.id);
        }
      }
      deleteLocalVersion(chatKey, version.id);
      if (nextVersions.length === 0) resetDeletedProject();
      else {
        setVersions(nextVersions);
        setMessages(nextMessages);
      }
      toast({ title: "Version deleted" });
    } catch (error) {
      if (versionDeleted) {
        deleteLocalVersion(chatKey, version.id);
        setVersions(nextVersions);
        setMessages(nextMessages);
        toast({ title: "Version deleted; project cleanup failed", description: error instanceof Error ? error.message : "The version is gone, but the app could not be archived.", variant: "destructive" });
      } else {
        writeLocalVersion(chatKey, version);
        setVersions(versions);
        setMessages(messages);
        toast({ title: "Version delete failed", description: error instanceof Error ? error.message : "Could not delete this version.", variant: "destructive" });
      }
    }
  };

  const clearVersions = async () => {
    if (!versions.length || !window.confirm("Delete all versions and remove this app? Studio will reset to Untitled Project.")) return;
    const previousVersions = versions;
    setVersionMenuOpen(false);
    let historyDeleted = false;
    try {
      if (user && projectId && session?.user.id) {
        await clearProjectVersions(projectId, session.user.id);
        historyDeleted = true;
        await deleteProject(projectId, session.user.id);
      }
      resetDeletedProject();
      toast({ title: "App and versions deleted", description: "Studio is ready for a new Untitled Project." });
    } catch (error) {
      if (historyDeleted) {
        clearLocalVersions(chatKey);
        setVersions([]);
        toast({ title: "Versions deleted; app cleanup failed", description: error instanceof Error ? error.message : "The versions are gone, but the app could not be archived.", variant: "destructive" });
      } else {
        setVersions(previousVersions);
        toast({ title: "Could not delete app versions", description: error instanceof Error ? error.message : "The app and its version history could not be deleted.", variant: "destructive" });
      }
    }
  };

  const manualFix = async (issue?: string) => {
    if (!lastCode || manualFixing) return;
    const repairIssue = (issue && issue.trim()) || "Manual Fix requested: inspect for actual syntax, import, runtime, responsive-layout, and interaction defects. Preserve requested features and design; fix only affected source files.";
    setManualFixing(true);
    try {
      const result = await performRepair(repairIssue, "manual");
      if (result.ok && user && projectId && session?.user.id && lastCode) {
        try {
          const authoritativeAfter = await loadProject(projectId, session.user.id).catch(() => null);
          await persistProject({ projectId, userId: session.user.id, title: projectTitle, prompt, code: (readProjectDraft()?.code as string | null) ?? lastCode, messages, expectedUpdatedAt: authoritativeAfter?.updated_at ?? projectUpdatedAt ?? undefined });
        } catch {
          // persistence is best-effort; local/preview state already reflects validated repair
        }
      }
    } finally {
      setManualFixing(false);
    }
  };

  const isDesktop = () => typeof window !== "undefined" && window.matchMedia("(min-width: 768px)").matches;

  const toggleSidebar = () => {
    if (!isDesktop()) {
      setMobileSidebarOpen((open) => !open);
      return;
    }
    if (hasAppWorkspace) {
      setSidebarOverlayOpen((open) => !open);
      return;
    }
    if (sidebarHidden) {
      setSidebarHidden(false);
      setSidebarPinned(true);
      return;
    }
    setSidebarHidden(true);
  };

  const persistSplitRatio = (value: number) => {
    const clamped = clampSplitRatio(value);
    lastSplitRatioRef.current = clamped;
    setSplitRatio(clamped);
    try {
      localStorage.setItem(SPLIT_STORAGE_KEY, String(clamped));
    } catch {
      // Split persistence is best-effort when storage is unavailable.
    }
  };

  const handleSplitLayout = (layout: number[]) => {
    const [chat, preview] = layout;
    if (chat > 6 && preview > 6) persistSplitRatio(chat);
    setChatPanelCollapsed(chat <= 0.5);
  };

  const toggleStudioChatPanel = () => {
    const group = splitGroupRef.current;
    if (!group) return;

    const [chatSize] = group.getLayout();
    if (chatSize <= 0.5) {
      const restoredChatSize = lastSplitRatioRef.current;
      group.setLayout([restoredChatSize, 100 - restoredChatSize]);
      setChatPanelCollapsed(false);
      return;
    }

    persistSplitRatio(chatSize);
    group.setLayout([0, 100]);
    setChatPanelCollapsed(true);
  };

  const handleSplitDragging = (dragging: boolean) => {
    const group = splitGroupRef.current;
    if (!group) return;
    if (dragging) {
      dragStartLayoutRef.current = group.getLayout();
      return;
    }
    group.setLayout(resolveSplitDrop(group.getLayout(), dragStartLayoutRef.current, lastSplitRatioRef.current));
  };


  useEffect(() => { buildFilesRef.current = buildFiles; }, [buildFiles]);
  useEffect(() => { buildTimelineRef.current = buildTimeline; }, [buildTimeline]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "[") return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      const isTypingTarget = tag === "input" || tag === "textarea" || tag === "select" || Boolean(target?.isContentEditable);
      if (isTypingTarget) return;
      e.preventDefault();
      if (!isDesktop()) {
        setMobileSidebarOpen((open) => !open);
      } else if (hasAppWorkspace) {
        setSidebarOverlayOpen((open) => !open);
      } else if (sidebarHidden) {
        setSidebarHidden(false);
        setSidebarPinned(true);
      } else {
        setSidebarHidden(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [hasAppWorkspace, sidebarHidden]);
const openSavedProject = (selected: { id: string }): Promise<void> => {
  if (!session?.user.id) {
    toast({
      title: "Sign in required",
      description: "Sign in to open your saved project.",
      variant: "destructive",
    });
    return Promise.resolve();
  }

  const requestKey = `${session.user.id}:${selected.id}`;
  const existingRequest = openProjectRequests.get(requestKey);
  if (existingRequest) return existingRequest;

  const navigationRequest = ++viewNavigationRequestRef.current;
  const requestId = ++projectSelectionRequestRef.current;
  setOpeningSavedProjectId(selected.id);
  const request = (async () => {
    try {
      const userId = session.user.id;
      const workspaceToPreserve = captureStudioWorkspaceSnapshot();

      if (!openedSavedProjectRef.current) {
        studioWorkspaceSnapshotRef.current = workspaceToPreserve;
      }

      if (abortRef.current && !durableQueueAcceptedRef.current) {
        requestSequenceRef.current += 1;
        abortRef.current.abort();
        abortRef.current = null;
        activeRequestModeRef.current = null;
        setIsBuilding(false);
        setIsGeneratingApp(false);
        setIsChatThinking(false);
      }

      await persistWorkspaceSnapshot(workspaceToPreserve);
      if (
        requestId !== projectSelectionRequestRef.current ||
        navigationRequest !== viewNavigationRequestRef.current
      ) return;

      const [project, projectVersions, latestJob] = await Promise.all([
        loadProject(selected.id, userId),
        loadProjectVersions(selected.id, userId),
        loadLatestBuildJob(selected.id, userId),
      ]);
      if (
        requestId !== projectSelectionRequestRef.current ||
        navigationRequest !== viewNavigationRequestRef.current
      ) return;
      const projectMemory = await loadProjectMemory(project.id, userId);
      if (
        requestId !== projectSelectionRequestRef.current ||
        navigationRequest !== viewNavigationRequestRef.current
      ) return;
      writeProjectMemory(project.id, projectMemory);

      const activeJob =
        latestJob &&
        ["paused", "queued", "running", "retrying"].includes(latestJob.status)
          ? latestJob
          : null;

      const selectedSessionSnapshot = JSON.stringify({
        project_id: project.id,
        title: project.title,
        prompt: project.prompt,
        messages: project.messages,
      });
      const previousSessionSnapshot = lastStudioSessionSerializedRef.current;
      lastStudioSessionSerializedRef.current = selectedSessionSnapshot;
      try {
        await saveStudioSessionState({
          userId,
          projectId: project.id,
          title: project.title,
          prompt: project.prompt,
          messages: project.messages,
          activeBuildJobId:
            activeJob && ["queued", "running", "retrying"].includes(activeJob.status)
              ? activeJob.id
              : null,
        });
      } catch (error) {
        lastStudioSessionSerializedRef.current = previousSessionSnapshot;
        throw error;
      }
      if (
        requestId !== projectSelectionRequestRef.current ||
        navigationRequest !== viewNavigationRequestRef.current
      ) return;

      requestSequenceRef.current += 1;
      if (!durableQueueAcceptedRef.current) {
        abortRef.current?.abort();
        abortRef.current = null;
        activeRequestModeRef.current = null;
      }

      setProjectThumbnail(project.thumbnail);
      activateSavedProject(project, projectVersions, latestJob, requestId);
      persistWorkspaceNavigation("apps", project.id);
    } catch (error) {
      if (
        requestId !== projectSelectionRequestRef.current ||
        navigationRequest !== viewNavigationRequestRef.current
      ) return;
      toast({
        title: "Could not open project",
        description:
          error instanceof Error
            ? error.message
            : "Please retry after checking your connection.",
        variant: "destructive",
      });
    } finally {
      if (requestId === projectSelectionRequestRef.current) {
        setOpeningSavedProjectId(null);
      }
    }
  })();
  openProjectRequests.set(requestKey, request);
  void request.then(() => {
    if (openProjectRequests.get(requestKey) === request) {
      openProjectRequests.delete(requestKey);
    }
  });
  return request;
};

const showStudioWorkspace =
  view === "studio" || Boolean(viewedSavedProject);
const isBrowsingSavedProject = shouldShowSavedProjectBackButton(
  view,
  Boolean(viewedSavedProject),
);
  if (!authReady || (user && accountProjectLoading)) {
    return (
      <div className="flex h-dvh items-center justify-center bg-background text-sm text-muted-foreground">
        Restoring your workspace…
      </div>
    );
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden bg-background text-foreground">
      <div className="relative flex flex-1 overflow-hidden">
       <Sidebar
  active={sidebarActiveView}
workspaceActive={(view === "studio" && hasAppWorkspace) || Boolean(viewedSavedProject)}  onChange={navigateView}
  onOpenSettings={() => setSettingsOpen(true)}
  onOpenSignIn={() => setAuthOpen(true)}
  onOpenPricing={() => setPricingOpen(true)}
  pinned={sidebarPinned}
  hidden={sidebarHidden}
  overlayOpen={sidebarOverlayOpen}
  onOverlayOpenChange={setSidebarOverlayOpen}
  mobileOpen={mobileSidebarOpen}
  onMobileOpenChange={setMobileSidebarOpen}
/>

        <div className="flex flex-1 flex-col overflow-hidden min-w-0">
          <header className="relative z-30 flex h-14 sm:h-16 shrink-0 items-center justify-between gap-2 border-b border-border/60 bg-background/40 px-3 sm:px-6 backdrop-blur-xl">
            <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
{((view === "studio" && hasAppWorkspace) || Boolean(viewedSavedProject)) && (
  <button
    type="button"
    onMouseEnter={() => setSidebarOverlayOpen(true)}
    onFocus={() => setSidebarOverlayOpen(true)}
    onClick={() => setSidebarOverlayOpen(true)}
    aria-label="Open workspace sidebar"
    title="Open sidebar"
    className="hidden h-9 w-9 shrink-0 items-center justify-center border-0 bg-transparent p-0 text-muted-foreground md:flex"
  >
    <Menu className="h-5 w-5" />
  </button>
)}
         {isBrowsingSavedProject && (
  <button
    type="button"
    onClick={() => {
      pendingSavedProjectRef.current = null;
      const studioProjectId = studioWorkspaceSnapshotRef.current?.projectId ?? null;
      setViewedSavedProject(null);
      restoreStudioWorkspaceSnapshot();
      setView("apps");
      setSidebarActiveView("apps");
      persistWorkspaceNavigation("apps", null, studioProjectId);
    }}
    aria-label="Back to My Apps"
    className="flex shrink-0 items-center gap-1 text-sm font-medium text-muted-foreground hover:text-foreground"
  >
    <ArrowLeft className="h-4 w-4" />
    <span className="hidden sm:inline">Back to My Apps</span>
  </button>
)}
         {view === "studio" ? (
  <h1 className="w-fit min-w-0 max-w-[18ch] shrink truncate font-display text-sm sm:max-w-[40ch] sm:text-base font-semibold text-foreground">
    {projectTitle}
  </h1>
) : (
  <h1 className="min-w-0 flex-1 truncate font-display text-sm sm:text-base font-semibold text-foreground">
    {isBrowsingSavedProject ? projectTitle : VIEW_TITLES[view]}
  </h1>
)}
{view === "studio" && (
  <span className="hidden rounded-md border border-primary/30 bg-primary/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wider text-primary sm:inline">
    {titleManuallyEdited && projectTitle !== "Untitled Project" ? "Draft" : "Auto title"}
  </span>
)}
          
            </div>
            <div className="flex shrink-0 items-center gap-1 sm:gap-2">
{(view === "studio" || viewedSavedProject) && hasStartedProject && (  <button
    onClick={newProject}
className="flex h-9 items-center gap-1.5 rounded-lg border border-primary bg-primary px-2.5 text-xs font-semibold text-primary-foreground transition hover:bg-primary/90"
  >
    <Plus className="h-4 w-4" />
    <span className="hidden sm:inline">New Project</span>
  </button>
)}
{(view === "studio" || viewedSavedProject) && lastCode && (                <button onClick={() => setGithubOpen(true)} className="flex h-9 items-center gap-1.5 rounded-lg border border-border bg-secondary/40 px-2.5 text-xs font-semibold text-foreground transition hover:border-primary/40 hover:bg-secondary">
                  <GithubIcon className="h-4 w-4" /><span className="hidden sm:inline">Connect to GitHub</span>
                </button>
              )}
              <NotificationsMenu />
              <button
                onClick={() => setPricingOpen(true)}
                className="flex h-9 items-center gap-1.5 rounded-lg bg-gradient-primary px-2.5 sm:px-3.5 text-xs font-semibold text-primary-foreground shadow-glow transition-smooth hover:brightness-110"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Upgrade</span>
              </button>
            </div>
          </header>

          <main className="relative z-0 flex flex-1 flex-col overflow-hidden">
{showStudioWorkspace && (              <>
                {/* Mobile tab switcher */}
       {showPreview && !isDesktopLayout && <div className="flex shrink-0 items-center gap-1 border-b border-border/60 bg-background/60 p-1.5">
                  <button
                    onClick={() => setMobileStudioTab("chat")}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-smooth",
                      mobileStudioTab === "chat"
                        ? "bg-primary text-primary-foreground shadow-soft"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Prompt
                  </button>
                  <button
                    onClick={() => setMobileStudioTab("preview")}
                    className={cn(
                      "flex flex-1 items-center justify-center gap-1.5 rounded-md px-3 py-2 text-xs font-semibold transition-smooth",
                      mobileStudioTab === "preview"
                        ? "bg-primary text-primary-foreground shadow-soft"
                        : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview
                  </button>
                </div>}

                <div className={cn("flex min-h-0 flex-1 flex-col lg:flex-row", !showPreview && "justify-center")}>
                  {!showPreview ? (
                    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto lg:flex lg:w-full">
                      <PromptPanel
                        prompt={prompt}
                        onPromptChange={handlePromptChange}
                        onBuild={handleBuild}
                        onDownload={handleDownload}
                        onStop={stopBuild}
                        onNewProject={newProject}
                        isBuilding={isBuilding}
                        isChatThinking={isChatThinking}
                        progressStage={progressStage}
                        buildFiles={buildFiles}
                        buildTimeline={buildTimeline}
                        messages={messages}
                        hasCode={Boolean(lastCode)}
                        workingCode={workingCode}
                        inputRef={promptInputRef}
                        activityStartedAt={activityStartedAt}
                        activityExplanation={activityExplanation}
                        resolveActivityCode={resolveActivityCode}
                        onPreviewActivity={previewActivity}
                        onRestoreActivity={restoreActivityVersion}
                        onMessageFeedback={(timestamp, feedback) => updateMessage(timestamp, { feedback })}
                        onToggleBookmark={(timestamp) => setMessages((current) => current.map((message) => message.timestamp === timestamp ? { ...message, bookmarked: !message.bookmarked } : message))}
                        onEditMessage={editMessage}
                        onRegenerateResponse={regenerateResponse}
                        isEditingMessage={editingMessageTimestamp !== null}
                        onCancelEdit={cancelMessageEdit}
                        onRetryBuild={() => void handleBuild()}
                      />
                    </section>
                  ) : (
                    <>
{isDesktopLayout ? (
  <ResizablePanelGroup ref={splitGroupRef} direction="horizontal" className="flex min-h-0 flex-1" onLayout={handleSplitLayout}>
                        <ResizablePanel id="studio-chat" order={1} defaultSize={splitRatio} minSize={0} collapsedSize={0} collapsible className="min-w-0 overflow-hidden">
                          <section className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden border-r border-border/60">
                            <PromptPanel
                              prompt={prompt}
                              onPromptChange={handlePromptChange}
                              onBuild={handleBuild}
                              onDownload={handleDownload}
                              onStop={stopBuild}
                              onNewProject={newProject}
                              isBuilding={isBuilding}
                            isChatThinking={isChatThinking}
                              progressStage={progressStage}
                              buildFiles={buildFiles}
                              buildTimeline={buildTimeline}
                              messages={messages}
                              hasCode={Boolean(lastCode)}
                              workingCode={workingCode}
                              inputRef={promptInputRef}
                              activityStartedAt={activityStartedAt}
                              activityExplanation={activityExplanation}
                              resolveActivityCode={resolveActivityCode}
                              onPreviewActivity={previewActivity}
                              onRestoreActivity={restoreActivityVersion}
                              onMessageFeedback={(timestamp, feedback) => updateMessage(timestamp, { feedback })}
                              onToggleBookmark={(timestamp) => setMessages((current) => current.map((message) => message.timestamp === timestamp ? { ...message, bookmarked: !message.bookmarked } : message))}
                              onEditMessage={editMessage}
                              onRegenerateResponse={regenerateResponse}
                              isEditingMessage={editingMessageTimestamp !== null}
                              onCancelEdit={cancelMessageEdit}
                              onRetryBuild={() => void handleBuild()}
                            />
                          </section>
                        </ResizablePanel>
                        <ResizableHandle
                          withHandle
                          onDragging={handleSplitDragging}
                          aria-hidden={chatPanelCollapsed}
                          tabIndex={chatPanelCollapsed ? -1 : undefined}
                          className={cn(
                            "transition-colors hover:bg-primary/50",
                            chatPanelCollapsed
                              ? "pointer-events-none w-0 opacity-0"
                              : "w-1.5 bg-border/70",
                          )}
                        />
                        <ResizablePanel id="studio-preview" order={2} defaultSize={100 - splitRatio} minSize={0} collapsedSize={0} collapsible className="min-w-0">
                          <section className="flex h-full min-h-0 min-w-0 flex-1">
                            <PreviewPanel
                              key={projectId ?? "studio"}
                              isBuilding={isBuilding}
                              doc={doc}
                           code={openingSavedProjectId ? null : previewSource}
                              workingCode={workingCode}
                              baseCode={changeBaseCode}
                              versions={versions}
                              onRestoreVersion={restoreVersion}
                              onDeleteVersion={deleteVersion}
                              onClearVersions={() => void clearVersions()}
                              onManualFix={manualFix}
                              fixing={manualFixing}
                              onPreviewRuntime={handlePreviewRuntime}
                              onThumbnailCapture={handleThumbnailCapture}
                              onDownload={handleDownload}
                              onToggleChatPanel={toggleStudioChatPanel}
                              chatPanelCollapsed={chatPanelCollapsed}
                              onCodeChange={(newCode) => {
                                lastReportedRef.current = "";
                                isRepairingRef.current = false;
                                runtimeIssuesRef.current = [];
                                refreshQuality({ code: newCode, runtimeErrors: [] });
                                void (async () => {
                                  try {
                                    await snapshotCode(lastCode, `Before code editor save: ${prompt || "manual edit"}`);
                                  } catch (error) {
                                    toast({ title: "Version snapshot failed", description: error instanceof Error ? error.message : "Could not preserve the current version.", variant: "destructive" });
                                  }
                                  setLastCode(newCode);
                                  setWorkingCode(newCode);
                                  setDoc(buildDocFromPrompt(prompt, newCode));
                                  if (user && session?.user.id && projectId) {
                                    try {
                                      await persistProject({ projectId, userId: session.user.id, title: projectTitle, prompt, code: newCode, messages, expectedUpdatedAt: projectUpdatedAt ?? undefined });
                                      const authoritative = await loadProject(projectId, session.user.id);
                                      setProjectUpdatedAt(authoritative.updated_at);
                                      setLastSyncedCode(authoritative.code);
                                      lastSyncedPromptRef.current = authoritative.prompt;
                                      lastSyncedTitleRef.current = authoritative.title;
                                      lastSyncedMessagesRef.current = JSON.stringify(authoritative.messages);
                                    } catch (error) {
                                      toast({ title: "Cloud save failed", description: error instanceof Error ? error.message : "Could not save the project to your account.", variant: "destructive" });
                                    }
                                  }
                                })();
                              }}
                            />
                          </section>
                        </ResizablePanel>
                                          </ResizablePanelGroup>
                    ) : (
                      <div className="flex min-h-0 flex-1 flex-col">
                        <section className={cn("min-h-0 min-w-0 overflow-hidden border-b border-border/60", mobileStudioTab === "chat" ? "flex flex-1 flex-col" : "hidden")}>
                          <PromptPanel
                            prompt={prompt}
                            onPromptChange={handlePromptChange}
                            onBuild={handleBuild}
                            onDownload={handleDownload}
                            onStop={stopBuild}
                            onNewProject={newProject}
                            isBuilding={isBuilding}
                            isChatThinking={isChatThinking}
                            progressStage={progressStage}
                            buildFiles={buildFiles}
                            buildTimeline={buildTimeline}
                            messages={messages}
                            hasCode={Boolean(lastCode)}
                            workingCode={workingCode}
                            inputRef={promptInputRef}
                            activityStartedAt={activityStartedAt}
                            activityExplanation={activityExplanation}
                            resolveActivityCode={resolveActivityCode}
                            onPreviewActivity={previewActivity}
                            onRestoreActivity={restoreActivityVersion}
                            onMessageFeedback={(timestamp, feedback) => updateMessage(timestamp, { feedback })}
                            onToggleBookmark={(timestamp) => setMessages((current) => current.map((message) => message.timestamp === timestamp ? { ...message, bookmarked: !message.bookmarked } : message))}
                            onEditMessage={editMessage}
                            onRegenerateResponse={regenerateResponse}
                            isEditingMessage={editingMessageTimestamp !== null}
                            onCancelEdit={cancelMessageEdit}
                            onRetryBuild={() => void handleBuild()}
                          />
                        </section>
                        <section className={cn("min-h-0 min-w-0 flex-1", mobileStudioTab === "preview" ? "flex" : "hidden")}>
                          <PreviewPanel
                            key={projectId ?? "studio"}
                            isBuilding={isBuilding}
                            doc={doc}
                         code={openingSavedProjectId ? null : previewSource}
                            workingCode={workingCode}
                            baseCode={changeBaseCode}
                            versions={versions}
                            onRestoreVersion={restoreVersion}
                            onDeleteVersion={deleteVersion}
                            onClearVersions={() => void clearVersions()}
                            onManualFix={manualFix}
                            fixing={manualFixing}
                            onPreviewRuntime={handlePreviewRuntime}
                            onThumbnailCapture={handleThumbnailCapture}
                            onDownload={handleDownload}
                            onToggleChatPanel={() => setMobileStudioTab("chat")}
                            chatPanelCollapsed={mobileStudioTab === "preview"}
                            onCodeChange={(newCode) => {
                              lastReportedRef.current = "";
                              isRepairingRef.current = false;
                              runtimeIssuesRef.current = [];
                              refreshQuality({ code: newCode, runtimeErrors: [] });
                              void (async () => {
                                try {
                                  await snapshotCode(lastCode, `Before code editor save: ${prompt || "manual edit"}`);
                                } catch (error) {
                                  toast({ title: "Version snapshot failed", description: error instanceof Error ? error.message : "Could not preserve the current version.", variant: "destructive" });
                                }
                                setLastCode(newCode);
                                setWorkingCode(newCode);
                                setDoc(buildDocFromPrompt(prompt, newCode));
                                if (user && session?.user.id && projectId) {
                                  try {
                                    await persistProject({ projectId, userId: session.user.id, title: projectTitle, prompt, code: newCode, messages, expectedUpdatedAt: projectUpdatedAt ?? undefined });
                                    const authoritative = await loadProject(projectId, session.user.id);
                                    setProjectUpdatedAt(authoritative.updated_at);
                                    setLastSyncedCode(authoritative.code);
                                    lastSyncedPromptRef.current = authoritative.prompt;
                                    lastSyncedTitleRef.current = authoritative.title;
                                    lastSyncedMessagesRef.current = JSON.stringify(authoritative.messages);
                                  } catch (error) {
                                    toast({ title: "Cloud save failed", description: error instanceof Error ? error.message : "Could not save the project to your account.", variant: "destructive" });
                                  }
                                }
                              })();
                            }}
                          />
                        </section>
                                         </div>
                    )}
                    </>
                  )}
                </div>
              </>
            )}
            {view === "dashboard" && <DashboardPage userId={session?.user.id ?? null} activeProjectTitle={projectId ? projectTitle : null} onNavigate={navigateView} onOpenSignIn={() => setAuthOpen(true)} />}

    

{shouldMountMyAppsPage(view, Boolean(viewedSavedProject)) && (
  <div className="flex min-h-0 flex-1 flex-col">
    <MyAppsPage
                onNavigate={navigateView}
                onNewProject={() => void newProject()}
onViewProject={openSavedProject}
                onOpenSignIn={() => setAuthOpen(true)}
                      
onOpenProject={openSavedProject}
    />
  </div>
)}
{view === "templates" && (
  <TemplatesPage
    onNavigate={navigateView}
    onUseTemplate={(templatePrompt) => {
      handlePromptChange(templatePrompt);
      setView("studio");
      setSidebarActiveView("studio");
      persistWorkspaceNavigation("studio");

      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const textarea = promptInputRef.current;
          if (!textarea) return;

          textarea.focus();
          const end = textarea.value.length;
          textarea.setSelectionRange(end, end);
        });
      });
    }}
  />
)}
            {view === "api" && <ApiSettingsPage />}
            {view === "backend" && <BackendDeployPage projectId={projectId} projectTitle={projectTitle} />}
            {view === "pricing" && <PricingPage />}
          </main>
        </div>
      </div>

      <AuthModal
        open={authOpen}
        recoveryPending={recoveryPending}
        onRecoveryHandled={clearRecoveryPending}
        onClose={() => setAuthOpen(false)}
      />
      <PricingModal open={pricingOpen} onClose={() => setPricingOpen(false)} />
      <SettingsPanel open={settingsOpen} onClose={() => setSettingsOpen(false)} />
      <GithubModal open={githubOpen} onClose={() => setGithubOpen(false)} code={lastCode} projectTitle={projectTitle} projectKey={chatKey} />

      <footer className="flex h-9 shrink-0 items-center justify-between border-t border-border/60 bg-background/60 px-6 text-[11px] text-muted-foreground backdrop-blur-xl">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-success shadow-glow" />
            All systems operational
          </span>
          <span className="hidden sm:inline opacity-60">·</span>
          <span className="hidden font-mono opacity-70 sm:inline"></span>
        </div>
        <div className="font-light tracking-wide">
          © 2026 <span className="font-semibold text-foreground/80">AppiGen</span>
          <span className="mx-1.5 opacity-50">|</span>
          Powered by <span className="gradient-text font-semibold">NK</span>
        </div>
      </footer>
    </div>
  );
};

export default Index;
