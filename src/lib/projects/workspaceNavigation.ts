export type ActiveBuildReference = {
  id: string;
  user_id: string;
  project_id: string;
  status: string;
};

export const DEFAULT_SPLIT_RATIO = 40;

export const getWorkspaceCreateId = (
  createIds: Map<string, string>,
  workspaceId: string,
  createId: () => string = () => crypto.randomUUID(),
) => {
  const existingId = createIds.get(workspaceId);
  if (existingId) return existingId;

  const id = createId();
  createIds.set(workspaceId, id);
  return id;
};

export const resolveStoredSplitRatio = (value: string | null) => {
  const ratio = Number(value);
  return Number.isFinite(ratio) && ratio >= 20 && ratio <= 45
    ? ratio
    : DEFAULT_SPLIT_RATIO;
};

export const shouldMountMyAppsPage = (
  view: string,
  hasViewedSavedProject: boolean,
) => view === "apps" && !hasViewedSavedProject;

export const shouldRestoreActiveBuild = (
  job: ActiveBuildReference,
  context: {
    userId: string;
    activeJobId: string | null;
    currentProjectId: string | null;
    isSavedProjectOpen: boolean;
  },
) =>
  job.user_id === context.userId &&
  job.id === context.activeJobId &&
  job.project_id !== context.currentProjectId &&
  !context.isSavedProjectOpen &&
  ["queued", "running", "retrying"].includes(job.status);
