import type { BuildFileProgress } from "@/lib/projects/buildWorkflow";
import type { Database, Json } from "@/integrations/supabase/types";
import { supabase } from "@/integrations/supabase/client";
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

const toJson = (value: unknown): Json => value as Json;
export const enqueueBuildJob = async (input: {
  userId: string;
  projectId: string;
  requestPayload: Record<string, unknown>;
}) => {
  const { data, error } = await supabase
    .from("build_jobs")
    .insert({
      user_id: input.userId,
      project_id: input.projectId,
      request_payload: toJson(input.requestPayload),
    })
    .select("*")
    .single();

  if (error) throw error;
  return data;
};
export type DurableBuildJob = Database["public"]["Tables"]["build_jobs"]["Row"];

let durableBuildJobChannelCounter = 0;
let studioSessionChannelCounter = 0;
export const loadLatestBuildJob = async (projectId: string, userId: string) => {
  const { data, error } = await supabase
    .from("build_jobs")
    .select("*")
    .eq("project_id", projectId)
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
};

export const loadLatestActiveBuildJob = async (userId: string) => {
  const { data, error } = await supabase
    .from("build_jobs")
    .select("*")
    .eq("user_id", userId)
    .in("status", ["queued", "running", "retrying"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
};
export const pauseBuildJob = async (jobId: string, userId: string) => {
  const { data, error } = await supabase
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
  return data;
};

export const resumeBuildJob = async (jobId: string, userId: string) => {
  const { data, error } = await supabase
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
  return data;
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
  const { data, error } = await supabase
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
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new Error("Build checkpoint could not be saved.");
  }
};
export const loadLatestAccountBuildJob = async (userId: string) => {
  const { data, error } = await supabase
    .from("build_jobs")
    .select("*")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error) throw error;
  return data;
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
          onChange(job);
        }
      },
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
};

export const subscribeToBuildJob = (
  projectId: string,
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
        if (job?.id) onChange(job);
      },
    )
    .subscribe();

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
  const parsedCode = parseFileMarkers(data.code);
  const files = Object.keys(fileMap).length ? fileMap : parsedCode?.files ?? extractProjectFiles(data.code);
  return {
    ...data,
    code: Object.keys(fileMap).length && !parsedCode ? formatFileMarkers(fileMap) : data.code,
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
  const { data, error } = await supabase
    .from("projects")
    .update({ project_memory: toJson(normalizedMemory) })
    .eq("id", projectId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();

  if (error) throw error;
  if (!data) {
    throw new Error("This project could not be found in your workspace.");
  }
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
export const renameProject = async (projectId: string, userId: string, title: string): Promise<void> => {
  const { data, error } = await supabase
    .from("projects")
    .update({ title })
    .eq("id", projectId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This project could not be found in your workspace.");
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
}): Promise<string> => {
  const targetId = input.projectId ?? input.createId ?? crypto.randomUUID();
  const values = {
    title: input.title,
    prompt: input.prompt,
    code: input.code,
    files: toJson(extractProjectFiles(input.code)),
    messages: toJson(input.messages),
  };
  try {
    let data: { id: string } | null = null;
    let error: Error | null = null;
    if (input.projectId) {
      let existingQuery = supabase.from("projects")
        .select("id, updated_at, deleted_at")
        .eq("id", targetId)
        .eq("user_id", input.userId)
        .is("deleted_at", null);
      if (input.expectedUpdatedAt) existingQuery = existingQuery.eq("updated_at", input.expectedUpdatedAt);
      const result = await existingQuery.maybeSingle();
      if (result.error) throw result.error;
      if (!result.data) {
        const latest = await supabase.from("projects")
          .select("id, title, prompt, code, messages, deleted_at")
          .eq("id", targetId)
          .eq("user_id", input.userId)
          .is("deleted_at", null)
          .maybeSingle();
        if (latest.error) throw latest.error;
        const latestData = latest.data as {
          id: string;
          title: string;
          prompt: string;
          code: string;
          messages: Json;
          deleted_at: string | null;
        } | null;
        const sameContent = latestData &&
          latestData.title === values.title &&
          latestData.prompt === values.prompt &&
          latestData.code === values.code &&
          JSON.stringify(latestData.messages) === JSON.stringify(values.messages);
        if (sameContent) return targetId;
        throw new Error("This project changed or was deleted in another session. Refresh before saving.");
      }
      let updateQuery = supabase.from("projects")
        .update(values)
        .eq("id", targetId)
        .eq("user_id", input.userId)
        .is("deleted_at", null);
      if (input.expectedUpdatedAt) updateQuery = updateQuery.eq("updated_at", input.expectedUpdatedAt);
      const updated = await updateQuery.select("id").maybeSingle();
      data = updated.data;
      error = updated.error;
      if (!data && !error) throw new Error("This project changed or was deleted in another session. Refresh before saving.");
    } else {
      const inserted = await supabase.from("projects")
        .insert({ ...values, id: targetId, user_id: input.userId, deleted_at: null })
        .select("id")
        .single();
      data = inserted.data;
      error = inserted.error;
      if (error && input.createId) {
        const existing = await supabase.from("projects")
          .select("id, title, prompt, code, messages, deleted_at")
          .eq("id", targetId)
          .eq("user_id", input.userId)
          .is("deleted_at", null)
          .maybeSingle();
        if (existing.error) throw existing.error;
        const existingData = existing.data as {
          id: string;
          title: string;
          prompt: string;
          code: string;
          messages: Json;
          deleted_at: string | null;
        } | null;
        const sameContent = existingData &&
          existingData.title === values.title &&
          existingData.prompt === values.prompt &&
          existingData.code === values.code &&
          JSON.stringify(existingData.messages) === JSON.stringify(values.messages);
        if (sameContent) {
          data = { id: targetId };
          error = null;
        }
      }
    }
    if (error) throw error;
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
    return data?.id ?? targetId;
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
};

export const persistActivity = async (userId: string, entry: ActivityEntry): Promise<void> => {
  const { error } = await supabase.from("user_activity").insert({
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
  const { data, error } = await supabase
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

export const persistProjectThumbnail = async (projectId: string, userId: string, thumbnail: string): Promise<void> => {
  const { error } = await supabase.from("projects")
    .update({ thumbnail })
    .eq("id", projectId)
    .eq("user_id", userId)
    .is("deleted_at", null);
  if (error) throw error;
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
  const { data, error } = await supabase
    .from("projects")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", projectId)
    .eq("user_id", userId)
    .is("deleted_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error("This project was already deleted or is no longer available.");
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

export const loadStudioSession = async (
  userId: string,
): Promise<StudioSession | null> => {
  const { data, error } = await supabase
   .from("studio_sessions")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  if (!data) return null;

  return {
    ...data,
    messages: Array.isArray(data.messages) ? data.messages : [],
  } as StudioSession;
};

export const saveStudioSession = async (input: {
  userId: string;
  projectId: string | null;
  title: string;
  prompt: string;
  messages: ChatMessage[];
  activeBuildJobId?: string | null;
}): Promise<void> => {
  const { error } = await supabase
.from("studio_sessions")
    .upsert(
      {
        user_id: input.userId,
        project_id: input.projectId,
        title: input.title,
        prompt: input.prompt,
        messages: toJson(input.messages),
       ...(Object.prototype.hasOwnProperty.call(input, "activeBuildJobId")
  ? { active_build_job_id: input.activeBuildJobId }
  : {}),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );

  if (error) throw error;
};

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
    .subscribe();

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
