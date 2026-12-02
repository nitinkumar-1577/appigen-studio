import {
  isNewerBuildJobRevision,
  type BuildFileProgress,
} from "@/lib/projects/buildWorkflow";
import type { Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
import {
  asAppigenRuntimeClient,
  type AppigenRuntimeDatabase,
} from "@/lib/backend/types";
import type { ActivityEntry } from "@/lib/appPreferences";
import { formatFileMarkers, parseFileMarkers } from "@/lib/preview/parseFileMarkers";
import {
  discardProjectDraft,
  readProjectDraft,
  readLocalVersionsForProject,
  writeProjectDraft,
  type ChatMessage,
  type LocalProjectVersion,
} from "./projectStorage";
import { normalizeProjectMemory, type ProjectMemory } from "./projectMemory";
import { hasGeneratedAppSource } from "./workspaceState";
import {
  mergeProjectMessages,
  ProjectRevisionConflictError,
  ProjectUnavailableError,
  reconcileProjectWrite,
  serializeProjectWrite,
} from "./projectWriteCoordinator";

const appigenSupabase = asAppigenRuntimeClient(supabase);

export interface StoredProject {
  id: string;
  user_id: string;
  title: string;
  prompt: string;
  code: string;
  files: Record<string, string>;
  messages: ChatMessage[];
  project_memory: Json;
  thumbnail: string | null;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export type ProjectSummary = Pick<
  StoredProject,
  "id" | "user_id" | "title" | "prompt" | "code" | "thumbnail" | "created_at" | "updated_at" | "deleted_at"
>;

export const toJson = (value: unknown): Json => value as Json;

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

const normalizeChatMessages = (value: unknown): ChatMessage[] =>
  Array.isArray(value) ? value.filter(isChatMessage) : [];

export class ActiveBuildConflictError extends Error {
  constructor() {
    super(
      "A different build is already active for this account. Wait for it to finish before starting another.",
    );
    this.name = "ActiveBuildConflictError";
  }
}

const isSameBuildSubmission = (
  activeJob: DurableBuildJob,
  input: { projectId: string; requestPayload: Record<string, unknown> },
) => {
  if (activeJob.project_id !== input.projectId) return false;
  const activePayload = activeJob.request_payload;
  if (
    typeof activePayload !== "object" ||
    activePayload === null ||
    Array.isArray(activePayload)
  ) {
    return false;
  }
  const active = activePayload as Record<string, unknown>;
  const identityFields = [
    "prompt",
    "code",
    "existingProject",
    "provider",
    "model",
    "intent",
    "system",
    "projectUnderstanding",
    "projectMemory",
    "changeSummary",
    "responseLanguage",
    "followUp",
    "temperature",
    "topP",
  ] as const;
  return identityFields.every((field) =>
    Object.is(active[field], input.requestPayload[field]),
  ) &&
    ["conversation", "safety"].every((field) =>
      JSON.stringify(active[field]) === JSON.stringify(input.requestPayload[field]),
    );
};

export const enqueueBuildJob = async (input: {
  userId: string;
  projectId: string;
  requestPayload: Record<string, unknown>;
}) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .insert({
      user_id: input.userId,
      project_id: input.projectId,
      request_payload: toJson(input.requestPayload),
    })
    .select("*")
    .single();

  if (error) {
    if (error.code !== "23505") throw error;
    const activeJob = await loadLatestActiveBuildJob(input.userId);
    if (activeJob && isSameBuildSubmission(activeJob, input)) return activeJob;
    if (activeJob) throw new ActiveBuildConflictError();
    throw error;
  }
  return rememberBuildJob(data);
};
export type DurableBuildJob =
  AppigenRuntimeDatabase["public"]["Tables"]["build_jobs"]["Row"];

const buildJobSnapshots = new Map<string, DurableBuildJob>();

const rememberBuildJob = (job: DurableBuildJob) => {
  const previous = buildJobSnapshots.get(job.id);
  if (previous && !isNewerBuildJobRevision(previous, job)) {
    return previous;
  }

  buildJobSnapshots.set(job.id, job);
  if (buildJobSnapshots.size > 256) {
    const oldestJobId = buildJobSnapshots.keys().next().value;
    if (oldestJobId) buildJobSnapshots.delete(oldestJobId);
  }
  return job;
};

let durableBuildJobChannelCounter = 0;
let studioSessionChannelCounter = 0;
export const loadLatestBuildJob = async (projectId: string, userId: string) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .select("*")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data ? rememberBuildJob(data) : null;
};

export const loadLatestActiveBuildJob = async (userId: string) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .select("*")
    .eq("user_id", userId)
    .in("status", ["queued", "running", "retrying"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data ? rememberBuildJob(data) : null;
};
export const pauseBuildJob = async (jobId: string, userId: string) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .update({
      status: "paused",
      lease_until: null,
      heartbeat_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("user_id", userId)
    .in("status", ["queued", "running", "retrying"])
    .select("*")
    .maybeSingle();

  if (error) throw error;
  return data ? rememberBuildJob(data) : null;
};

export const resumeBuildJob = async (jobId: string, userId: string) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .update({
      status: "queued",
      next_run_at: new Date().toISOString(),
      lease_until: null,
      heartbeat_at: new Date().toISOString(),
      completed_at: null,
      error: null,
    })
    .eq("id", jobId)
    .eq("user_id", userId)
    .eq("status", "paused")
    .select("*")
    .maybeSingle();

  if (error) throw error;
  return data ? rememberBuildJob(data) : null;
};
export const saveBuildCheckpoint = async (
  jobId: string,
  userId: string,
  checkpoint: {
    workingCode: string;
    buildFiles: BuildFileProgress[];
    buildTimeline: string[];
    currentStage: string;
  },
) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .update({
      working_code: checkpoint.workingCode,
      build_files: toJson(checkpoint.buildFiles),
      build_timeline: toJson(checkpoint.buildTimeline),
      current_stage: checkpoint.currentStage,
      heartbeat_at: new Date().toISOString(),
    })
    .eq("id", jobId)
    .eq("user_id", userId)
    .eq("status", "paused")
    .select("*")
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new Error("Build checkpoint could not be saved.");
  }
  rememberBuildJob(data);
};
export const loadLatestAccountBuildJob = async (userId: string) => {
  const { data, error } = await appigenSupabase
    .from("build_jobs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data ? rememberBuildJob(data) : null;
};

export const subscribeToActiveBuildJobs = (
  userId: string,
  onChange: (job: DurableBuildJob) => void,
) => {
  const channel = supabase
    .channel(`account-build-jobs-${userId}-${++durableBuildJobChannelCounter}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "build_jobs",
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        const job = payload.new as DurableBuildJob;
        if (job?.id && job.user_id === userId) {
          onChange(rememberBuildJob(job));
        }
      },
    )
    .subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      void loadLatestAccountBuildJob(userId)
        .then((job) => {
          if (job) onChange(job);
        })
        .catch((error) => {
          console.error("Could not refresh build status after reconnect", error);
        });
    });

  return () => {
    void supabase.removeChannel(channel);
  };
};

export const subscribeToBuildJob = (
  projectId: string,
  userId: string,
  onChange: (job: DurableBuildJob) => void,
) => {
  const channel = supabase
    .channel(`build-job-${projectId}-${++durableBuildJobChannelCounter}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "build_jobs",
        filter: `project_id=eq.${projectId}`,
      },
      (payload) => {
        const job = payload.new as DurableBuildJob;
        if (job?.id && job.user_id === userId) {
          onChange(rememberBuildJob(job));
        }
      },
    )
    .subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      void loadLatestBuildJob(projectId, userId)
        .then((job) => {
          if (job) onChange(job);
        })
        .catch((error) => {
          console.error("Could not refresh project build status after reconnect", error);
        });
    });

  return () => {
    void supabase.removeChannel(channel);
  };
};
export const extractProjectFiles = (code: string): Record<string, string> => {
  const parsed = parseFileMarkers(code);
  return parsed?.files ?? { "src/App.tsx": code };
};

export const loadProject = async (projectId: string, userId: string): Promise<StoredProject> => {
  const { data, error } = await supabase
    .from("projects")
    .select("id, user_id, title, prompt, code, files, messages, project_memory, thumbnail, created_at, updated_at, deleted_at")
    .eq("id", projectId)
.eq("user_id", userId)
.is("deleted_at", null)
.single();
  if (error) throw error;
  const fileMap = typeof data.files === "object" && data.files !== null && !Array.isArray(data.files)
    ? Object.fromEntries(Object.entries(data.files).filter((entry): entry is [string, string] => typeof entry[1] === "string"))
    : {};
  const storedCode = typeof data.code === "string" ? data.code : "";
  const parsedCode = parseFileMarkers(storedCode);
  const fileMapCode = Object.keys(fileMap).length ? formatFileMarkers(fileMap) : null;
  const fileMapContainsApp = hasGeneratedAppSource(fileMapCode);
  const useStoredFiles = Boolean(fileMapCode && fileMapContainsApp && (
    !hasGeneratedAppSource(storedCode) || !parsedCode
  ));
  const code = useStoredFiles ? fileMapCode! : storedCode;
  const files = Object.keys(fileMap).length ? fileMap : parseFileMarkers(code)?.files ?? extractProjectFiles(code);
  return {
    ...data,
    code,
    files,
    project_memory: toJson(
      normalizeProjectMemory(data.project_memory, data.id, data.id),
    ),
    messages: Array.isArray(data.messages)
      ? (data.messages as unknown[]).filter((entry): entry is ChatMessage => {
        if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return false;
        const message = entry as Record<string, unknown>;
        return (message.role === "user" || message.role === "assistant")
          && typeof message.content === "string" && typeof message.timestamp === "number";
      })
      : [],
  };
};

export const loadProjectMemory = async (
  projectId: string,
  userId: string,
): Promise<ProjectMemory> => {
  const { data, error } = await supabase
    .from("projects")
    .select("project_memory")
    .eq("id", projectId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .maybeSingle();

  if (error) throw error;
  return normalizeProjectMemory(
    data?.project_memory,
    projectId,
    projectId,
  );
};

export const saveProjectMemory = async (
  projectId: string,
  userId: string,
  memory: unknown,
): Promise<void> => {
  const normalizedMemory = normalizeProjectMemory(
    memory,
    projectId,
    projectId,
  );
  await updateActiveProjectRow(projectId, userId, (current) => {
    const storedMemory =
      typeof current.project_memory === "object" &&
      current.project_memory !== null &&
      !Array.isArray(current.project_memory)
        ? current.project_memory
        : null;
    const currentMemory = normalizeProjectMemory(
      current.project_memory,
      projectId,
      projectId,
    );
    const currentMemoryHasTimestamp =
      typeof storedMemory?.updatedAt === "number" &&
      Number.isFinite(storedMemory.updatedAt);
    if (
      JSON.stringify(currentMemory) !== JSON.stringify(normalizedMemory) &&
      currentMemoryHasTimestamp &&
      currentMemory.updatedAt >= normalizedMemory.updatedAt
    ) {
      throw new ProjectRevisionConflictError();
    }
    return { project_memory: toJson(normalizedMemory) };
  });
};

export const loadMostRecentProject = async (userId: string): Promise<StoredProject | null> => {
  const { data, error } = await supabase
    .from("projects")
    .select("id, user_id, title, prompt, code, files, messages, thumbnail, created_at, updated_at, deleted_at")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return loadProject(data.id, userId);
};

export const loadProjects = async (userId: string): Promise<ProjectSummary[]> => {
  const { data, error } = await supabase
    .from("projects")
    .select("id, user_id, title, prompt, code, thumbnail, created_at, updated_at, deleted_at")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return data ?? [];
};
export type AccountConversationArchive = {
  projectId: string;
  title: string;
  prompt: string;
  updatedAt: string;
  messages: ChatMessage[];
};

export const loadAccountConversationArchive = async (
  userId: string,
  limit = 40,
): Promise<AccountConversationArchive[]> => {
  const { data, error } = await supabase
    .from("projects")
    .select("id, title, prompt, messages, updated_at")
    .eq("user_id", userId)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(Math.max(1, Math.min(limit, 100)));

  if (error) throw error;


  return (data ?? []).map((project) => {
        const messages = Array.isArray(project.messages)
      ? (project.messages as unknown[]).flatMap((entry, index): ChatMessage[] => {
          if (typeof entry !== "object" || entry === null || Array.isArray(entry)) {
            return [];
          }

          const message = entry as Record<string, unknown>;

          if (
            (message.role !== "user" && message.role !== "assistant") ||
            typeof message.content !== "string"
          ) {
            return [];
          }

          const projectTimestamp = new Date(project.updated_at).getTime();
          const timestamp =
            typeof message.timestamp === "number" &&
            Number.isFinite(message.timestamp)
              ? message.timestamp
              : (Number.isFinite(projectTimestamp) ? projectTimestamp : 0) + index;

          return [
            {
              ...message,
              role: message.role,
              content: message.content,
              timestamp,
            } as ChatMessage,
          ];
        })
      : [];
  
    const savedMessages = messages.length > 0
      ? messages
      : project.prompt
        ? [{
            role: "user" as const,
            content: project.prompt,
            timestamp: new Date(project.updated_at).getTime(),
          }]
        : [];

    return {
      projectId: project.id,
      title: project.title,
      prompt: project.prompt,
      updatedAt: project.updated_at,
      messages: savedMessages,
    };
  });

};
type ActiveProjectRow = {
  id: string;
  title: string;
  updated_at: string;
  deleted_at: string | null;
  project_memory: Json;
};

const updateActiveProjectRow = async (
  projectId: string,
  userId: string,
  getChanges: (current: ActiveProjectRow) => Record<string, unknown> | null,
): Promise<void> =>
  serializeProjectWrite(projectId, async () => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const currentResult = await supabase
        .from("projects")
        .select("id, title, updated_at, deleted_at, project_memory")
        .eq("id", projectId)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .maybeSingle();
      if (currentResult.error) throw currentResult.error;
      const current = currentResult.data as ActiveProjectRow | null;
      if (!current) {
        const lookup = await supabase
          .from("projects")
          .select("id, deleted_at")
          .eq("id", projectId)
          .eq("user_id", userId)
          .maybeSingle();
        if (lookup.error) throw lookup.error;
        throw new ProjectUnavailableError(
          lookup.data?.deleted_at ? "deleted" : "not-found",
        );
      }

      const changes = getChanges(current);
      if (!changes) return;
      const currentUpdatedAt = Date.parse(current.updated_at);
      const updatedAt = new Date(
        Number.isFinite(currentUpdatedAt)
          ? Math.max(Date.now(), currentUpdatedAt + 1)
          : Date.now(),
      ).toISOString();
      const updated = await supabase
        .from("projects")
        .update({ ...changes, updated_at: updatedAt })
        .eq("id", projectId)
        .eq("user_id", userId)
        .is("deleted_at", null)
        .eq("updated_at", current.updated_at)
        .select("id")
        .maybeSingle();
      if (updated.error) throw updated.error;
      if (updated.data) return;
      if (attempt === 1) throw new ProjectRevisionConflictError();
    }
  });

export const renameProject = async (
  projectId: string,
  userId: string,
  title: string,
): Promise<void> => {
  await updateActiveProjectRow(projectId, userId, (current) =>
    current.title === title ? null : { title },
  );
};

export const persistProject = async (input: {
  projectId: string | null;
  createId?: string;
  userId: string;
  title: string;
  prompt: string;
  code: string;
  messages: ChatMessage[];
  expectedUpdatedAt?: string;
  baseTitle?: string;
  basePrompt?: string;
  baseCode?: string;
  conversationOnly?: boolean;
}): Promise<string> => {
  const targetId = input.projectId ?? input.createId ?? crypto.randomUUID();
  return serializeProjectWrite(targetId, async () => {
    try {
      if (!input.projectId) {
        const values = {
          title: input.title,
          prompt: input.prompt,
          code: input.code,
          files: toJson(extractProjectFiles(input.code)),
          messages: toJson(input.messages),
        };
        const inserted = await supabase
          .from("projects")
          .insert({
            ...values,
            id: targetId,
            user_id: input.userId,
            deleted_at: null,
          })
          .select("id")
          .single();
        if (inserted.error) {
          if (input.createId) {
            const existing = await supabase
              .from("projects")
              .select("id, title, prompt, code, messages, deleted_at")
              .eq("id", targetId)
              .eq("user_id", input.userId)
              .is("deleted_at", null)
              .maybeSingle();
            if (existing.error) throw existing.error;
            const data = existing.data as {
              id: string;
              title: string;
              prompt: string;
              code: string;
              messages: Json;
              deleted_at: string | null;
            } | null;
            if (
              data?.title === values.title &&
              data.prompt === values.prompt &&
              data.code === values.code &&
              JSON.stringify(data.messages) === JSON.stringify(values.messages)
            ) {
              return targetId;
            }
          }
          throw inserted.error;
        }

        const pendingDraft = readProjectDraft();
        if (
          pendingDraft?.ownerId === input.userId &&
          pendingDraft.projectId === targetId &&
          pendingDraft.code === input.code &&
          pendingDraft.prompt === input.prompt &&
          JSON.stringify(pendingDraft.messages) === JSON.stringify(input.messages)
        ) {
          discardProjectDraft();
        }
        return inserted.data.id;
      }

      for (let attempt = 0; attempt < 2; attempt += 1) {
        const result = await supabase
          .from("projects")
          .select("id, updated_at, deleted_at, title, prompt, code, messages")
          .eq("id", targetId)
          .eq("user_id", input.userId)
          .is("deleted_at", null)
          .maybeSingle();
        if (result.error) throw result.error;

        if (!result.data) {
          const lookup = await supabase
            .from("projects")
            .select("id, title, prompt, code, messages, deleted_at")
            .eq("id", targetId)
            .eq("user_id", input.userId)
            .maybeSingle();
          if (lookup.error) throw lookup.error;
          if (lookup.data && !lookup.data.deleted_at) {
            const reconciled = input.conversationOnly
              ? {
                  ...lookup.data,
                  messages: mergeProjectMessages(
                    lookup.data.messages,
                    input.messages,
                  ),
                }
              : reconcileProjectWrite({
                  current: lookup.data,
                  incoming: input,
                  baseTitle: input.baseTitle,
                  basePrompt: input.basePrompt,
                  baseCode: input.baseCode,
                });
            if (
              reconciled.title === lookup.data.title &&
              reconciled.prompt === lookup.data.prompt &&
              reconciled.code === lookup.data.code &&
              JSON.stringify(reconciled.messages) ===
                JSON.stringify(lookup.data.messages)
            ) {
              return targetId;
            }
            if (attempt === 0) continue;
          } else {
            throw new ProjectUnavailableError(
              lookup.data?.deleted_at ? "deleted" : "not-found",
            );
          }
        }

        const current = result.data;
        const reconciled = input.conversationOnly
          ? {
              title: current.title,
              prompt: current.prompt,
              code: current.code,
              messages: mergeProjectMessages(
                current.messages,
                input.messages,
              ),
            }
          : reconcileProjectWrite({
              current: {
                title: current.title,
                prompt: current.prompt,
                code: current.code,
                messages: current.messages,
              },
              incoming: input,
              baseTitle:
                input.baseTitle ??
                (input.expectedUpdatedAt === current.updated_at
                  ? current.title
                  : undefined),
              basePrompt:
                input.basePrompt ??
                (input.expectedUpdatedAt === current.updated_at
                  ? current.prompt
                  : undefined),
              baseCode:
                input.baseCode ??
                (input.expectedUpdatedAt === current.updated_at
                  ? current.code
                  : undefined),
            });
        const currentUpdatedAt = Date.parse(current.updated_at);
        const nextUpdatedAt = new Date(
          Number.isFinite(currentUpdatedAt)
            ? Math.max(Date.now(), currentUpdatedAt + 1)
            : Date.now(),
        ).toISOString();
        const updateValues = input.conversationOnly
          ? {
              messages: toJson(reconciled.messages),
              updated_at: nextUpdatedAt,
            }
          : {
              ...reconciled,
              files: toJson(extractProjectFiles(reconciled.code)),
              messages: toJson(reconciled.messages),
              updated_at: nextUpdatedAt,
            };
        const updated = await supabase
          .from("projects")
          .update(updateValues)
          .eq("id", targetId)
          .eq("user_id", input.userId)
          .is("deleted_at", null)
          .eq("updated_at", current.updated_at)
          .select("id, updated_at")
          .maybeSingle();

        if (updated.error) throw updated.error;
        if (updated.data) {
          const pendingDraft = readProjectDraft();
          if (
            pendingDraft?.ownerId === input.userId &&
            pendingDraft.projectId === targetId &&
            pendingDraft.code === reconciled.code &&
            pendingDraft.prompt === reconciled.prompt &&
            JSON.stringify(pendingDraft.messages) ===
              JSON.stringify(reconciled.messages)
          ) {
            discardProjectDraft();
          }
          return targetId;
        }

        if (attempt === 1) throw new ProjectRevisionConflictError();
      }

      throw new ProjectRevisionConflictError();
    } catch (error) {
      writeProjectDraft({
        projectId: targetId,
        ownerId: input.userId,
        title: input.title,
        prompt: input.prompt,
        code: input.code,
        messages: input.messages,
        versions: readLocalVersionsForProject(targetId),
        updatedAt: Date.now(),
      });
      throw error;
    }
  });
};

export const persistActivity = async (userId: string, entry: ActivityEntry): Promise<void> => {
  const { error } = await appigenSupabase.from("user_activity").insert({
    id: entry.id,
    user_id: userId,
    kind: entry.kind,
    title: entry.title,
    detail: entry.detail,
    duration_ms: entry.durationMs ?? null,
    prompt_characters: entry.promptCharacters ?? null,
    created_at: new Date(entry.createdAt).toISOString(),
  });
  if (error) throw error;
};

export const loadProjectActivity = async (userId: string): Promise<ActivityEntry[]> => {
  const { data, error } = await appigenSupabase
    .from("user_activity")
    .select("id, kind, title, detail, created_at, duration_ms, prompt_characters")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  return (data ?? []).map((entry) => ({
    id: entry.id,
    kind: entry.kind as ActivityEntry["kind"],
    title: entry.title,
    detail: entry.detail,
    createdAt: new Date(entry.created_at).getTime(),
    ...(entry.duration_ms === null ? {} : { durationMs: entry.duration_ms }),
    ...(entry.prompt_characters === null ? {} : { promptCharacters: entry.prompt_characters }),
  }));
};

export const persistProjectThumbnail = async (
  projectId: string,
  userId: string,
  thumbnail: string,
): Promise<void> => {
  await updateActiveProjectRow(projectId, userId, () => ({ thumbnail }));
};

export const loadProjectVersions = async (projectId: string, userId: string): Promise<LocalProjectVersion[]> => {
  const { data, error } = await supabase
    .from("project_versions")
    .select("id, code, prompt, created_at")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw error;
  const cloudVersions = (data ?? []).map((version) => ({
    id: version.id,
    code: version.code,
    prompt: version.prompt,
    createdAt: new Date(version.created_at).getTime(),
  }));
  return cloudVersions;
};

export const createProjectVersion = async (input: {
  projectId: string;
  userId: string;
  code: string;
  prompt: string;
  id?: string;
}): Promise<LocalProjectVersion> => {
  const version = {
    id: input.id ?? crypto.randomUUID(),
    code: input.code,
    prompt: input.prompt,
    createdAt: Date.now(),
  } satisfies LocalProjectVersion;
  const { error } = await supabase.from("project_versions").insert({
    id: version.id,
    project_id: input.projectId,
    user_id: input.userId,
    code: version.code,
    prompt: version.prompt,
  });
  if (error) throw error;
  return version;
};

export const deleteProjectVersion = async (versionId: string, userId: string) => {
  const { data, error } = await supabase
    .from("project_versions")
    .delete()
    .eq("id", versionId)
    .eq("user_id", userId)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This version no longer exists in your account. Refresh the project and try again.");
};

export const clearProjectVersions = async (projectId: string, userId: string) => {
  const { error } = await supabase
    .from("project_versions")
    .delete()
    .eq("project_id", projectId)
    .eq("user_id", userId);
  if (error) throw error;
  const remaining = await loadProjectVersions(projectId, userId);
  if (remaining.length) throw new Error("Some saved versions could not be deleted. Check your connection and try again.");
};

export const deleteProject = async (projectId: string, userId: string) => {
  await updateActiveProjectRow(projectId, userId, () => ({
    deleted_at: new Date().toISOString(),
  }));
};

export const softDeleteProject = deleteProject;
export interface StudioSession {
  user_id: string;
  project_id: string | null;
  title: string;
  prompt: string;
  messages: ChatMessage[];
  active_build_job_id: string | null;
  updated_at: string;
}

export class StudioSessionConflictError extends Error {
  constructor() {
    super(
      "Studio was updated in another session. Your local messages are preserved; reload or retry after reviewing the latest workspace.",
    );
    this.name = "StudioSessionConflictError";
  }
}

const studioSessionSnapshots = new Map<string, StudioSession>();

const normalizeStudioSession = (
  session: AppigenRuntimeDatabase["public"]["Tables"]["studio_sessions"]["Row"],
): StudioSession => ({
  ...session,
  messages: normalizeChatMessages(session.messages),
});

export const acceptRemoteStudioSession = (
  userId: string,
  session: StudioSession,
): StudioSession | null => {
  const current = studioSessionSnapshots.get(userId);
  const currentAt = current ? Date.parse(current.updated_at) : Number.NEGATIVE_INFINITY;
  const incomingAt = Date.parse(session.updated_at);
  if (
    session.user_id === userId &&
    (!current ||
      (Number.isFinite(incomingAt) &&
        (!Number.isFinite(currentAt) || incomingAt >= currentAt)))
  ) {
    studioSessionSnapshots.set(userId, {
      ...session,
      messages: [...session.messages],
    });
  }
  return studioSessionSnapshots.get(userId) ?? null;
};

export const isNewerStudioSession = (
  userId: string,
  session: StudioSession,
): boolean => {
  const saved = studioSessionSnapshots.get(userId);
  if (!saved) return true;
  const savedAt = Date.parse(saved.updated_at);
  const remoteAt = Date.parse(session.updated_at);
  return Number.isFinite(remoteAt) && (!Number.isFinite(savedAt) || remoteAt > savedAt);
};

const reconcileStudioSession = (
  base: StudioSession,
  current: StudioSession,
  incoming: StudioSession,
): StudioSession => {
  const reconcileField = <T>(baseline: T, remote: T, local: T): T => {
    if (Object.is(remote, local) || Object.is(local, baseline)) return remote;
    if (Object.is(remote, baseline)) return local;
    throw new StudioSessionConflictError();
  };

  return {
    ...current,
    project_id: reconcileField(base.project_id, current.project_id, incoming.project_id),
    title: reconcileField(base.title, current.title, incoming.title),
    prompt: reconcileField(base.prompt, current.prompt, incoming.prompt),
    active_build_job_id: reconcileField(
      base.active_build_job_id,
      current.active_build_job_id,
      incoming.active_build_job_id,
    ),
    messages: mergeProjectMessages(current.messages, incoming.messages),
  };
};

const fetchStudioSession = async (
  userId: string,
): Promise<StudioSession | null> => {
  const { data, error } = await appigenSupabase
   .from("studio_sessions")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;
  return normalizeStudioSession(data);
};

export const loadStudioSession = async (
  userId: string,
): Promise<StudioSession | null> => {
  const session = await fetchStudioSession(userId);
  if (session) {
  acceptRemoteStudioSession(userId, session);
  }
  return session;
};

export const saveStudioSession = async (input: {
  userId: string;
  projectId: string | null;
  title: string;
  prompt: string;
  messages: ChatMessage[];
  activeBuildJobId?: string | null;
}): Promise<StudioSession> =>
 serializeProjectWrite(`studio-session:${input.userId}`, async () => {
   const base = studioSessionSnapshots.get(input.userId);
   const desired: StudioSession = {
     user_id: input.userId,
     project_id: input.projectId,
     title: input.title,
     prompt: input.prompt,
     messages: input.messages,
     active_build_job_id: Object.prototype.hasOwnProperty.call(
       input,
       "activeBuildJobId",
     )
       ? input.activeBuildJobId ?? null
       : base?.active_build_job_id ?? null,
     updated_at: base?.updated_at ?? new Date().toISOString(),
   };

   if (!base) {
     const { data, error } = await appigenSupabase
       .from("studio_sessions")
       .insert({ ...desired, messages: toJson(desired.messages) })
       .select("*")
       .single();
     if (error) {
       if (error.code === "23505") throw new StudioSessionConflictError();
       throw error;
     }
     const saved = normalizeStudioSession(data);
     acceptRemoteStudioSession(input.userId, saved);
     return saved;
   }

   let current = base;
   let next = desired;
   for (let attempt = 0; attempt < 2; attempt += 1) {
     const currentTime = Date.parse(current.updated_at);
     const updatedAt = new Date(
       Number.isFinite(currentTime)
         ? Math.max(Date.now(), currentTime + 1)
         : Date.now(),
     ).toISOString();
     const { data, error } = await appigenSupabase
       .from("studio_sessions")
       .update({
         project_id: next.project_id,
         title: next.title,
         prompt: next.prompt,
         messages: toJson(next.messages),
         active_build_job_id: next.active_build_job_id,
         updated_at: updatedAt,
       })
       .eq("user_id", input.userId)
       .eq("updated_at", current.updated_at)
       .select("*")
       .maybeSingle();
     if (error) throw error;
     if (data) {
       const saved = normalizeStudioSession(data);
       acceptRemoteStudioSession(input.userId, saved);
       return saved;
     }

     const latestResult = await appigenSupabase
       .from("studio_sessions")
       .select("*")
       .eq("user_id", input.userId)
       .maybeSingle();
     if (latestResult.error) throw latestResult.error;
     if (!latestResult.data || attempt === 1) {
       throw new StudioSessionConflictError();
     }
     const latest = normalizeStudioSession(latestResult.data);
     next = reconcileStudioSession(base, latest, desired);
     current = latest;
   }

   throw new StudioSessionConflictError();
 });

export const subscribeToStudioSession = (
  userId: string,
  onChange: (session: StudioSession) => void,
) => {
  const channel = supabase
   .channel(`studio-session-${userId}-${++studioSessionChannelCounter}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "studio_sessions",
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        if (payload.new && "user_id" in payload.new) {
          const session = payload.new as StudioSession;
          if (session.user_id === userId) onChange(session);
        }
      },
    )
    .subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      void fetchStudioSession(userId)
        .then((session) => {
          if (session) onChange(session);
        })
        .catch((error) => {
          console.error("Could not refresh Studio session after reconnect", error);
        });
    });

  return () => {
    void supabase.removeChannel(channel);
  };
};
export type ProjectSyncEvent = {
  refreshProjects: () => Promise<void>;
  refreshProject: (projectId: string) => Promise<void>;
  refreshVersions: (projectId: string) => Promise<void>;
  onDisconnected?: () => void;
};

let projectSyncChannelCounter = 0;

export const subscribeToProjectSync = (userId: string, events: ProjectSyncEvent) => {
  let disconnected = false;
  const channel = supabase.channel(`project-sync-${userId}-${++projectSyncChannelCounter}`);
  channel
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "projects", filter: `user_id=eq.${userId}` }, () => void events.refreshProjects())
    .on("postgres_changes", { event: "UPDATE", schema: "public", table: "projects", filter: `user_id=eq.${userId}` }, (payload) => {
      const projectId = typeof payload.new?.id === "string" ? payload.new.id : typeof payload.old?.id === "string" ? payload.old.id : "";
      if (projectId) void events.refreshProject(projectId);
      void events.refreshProjects();
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "projects", filter: `user_id=eq.${userId}` }, (payload) => {
      const projectId = typeof payload.old?.id === "string" ? payload.old.id : "";
      if (projectId) void events.refreshProject(projectId);
      void events.refreshProjects();
    })
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "project_versions", filter: `user_id=eq.${userId}` }, (payload) => {
      const projectId = typeof payload.new?.project_id === "string" ? payload.new.project_id : "";
      if (projectId) void events.refreshVersions(projectId);
    })
    .on("postgres_changes", { event: "DELETE", schema: "public", table: "project_versions", filter: `user_id=eq.${userId}` }, (payload) => {
      const projectId = typeof payload.old?.project_id === "string" ? payload.old.project_id : "";
      if (projectId) void events.refreshVersions(projectId);
    });
  channel.subscribe((status) => {
      disconnected = status !== "SUBSCRIBED";
      if (disconnected) events.onDisconnected?.();
      else void events.refreshProjects();
    });
  const interval = window.setInterval(() => {
    if (disconnected) void events.refreshProjects();
  }, 15000);
  return () => {
    window.clearInterval(interval);
    void supabase.removeChannel(channel);
  };
};
