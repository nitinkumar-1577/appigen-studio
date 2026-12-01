
import { useEffect, useState } from "react";
import type { StoredProject, DurableBuildJob } from "@/lib/projects/projectRepository";
import type { LocalProjectVersion, ChatMessage } from "@/lib/projects/projectStorage";
import type { BuildFileProgress } from "@/lib/projects/buildWorkflow";
import type { BuildActivity } from "@/lib/projects/conversationActivity";
import { buildDocFromPrompt } from "@/lib/preview/buildDocFromPrompt";
import { PromptPanel } from "@/components/appigen/PromptPanel";
import { PreviewPanel } from "@/components/appigen/PreviewPanel";
import { ArrowLeft } from "lucide-react";

interface SavedProjectPageProps {
  project: StoredProject;
  versions?: LocalProjectVersion[];
  activeJob?: DurableBuildJob | null;
  onBack: () => void;
  onSubmitPrompt?: (prompt: string) => void;
  onSaveCode?: (code: string) => void;
  onRestoreVersion?: (version: LocalProjectVersion) => void;
  onDeleteVersion?: (version: LocalProjectVersion) => void;
  onClearVersions?: () => void;
  onManualFix?: (issue?: string) => void;
  onStopBuild?: () => void;
  onDownload?: () => void;
  onMessageFeedback?: (
    timestamp: number,
    feedback: "up" | "down" | null,
  ) => void;
  onToggleBookmark?: (timestamp: number) => void;
  onPreviewRuntime?: (event: {
    kind: "ready" | "error";
    message?: string;
    stack?: string;
    errorKind?: string;
  }) => void;
}

export const SavedProjectPage = ({
  project,
  versions = [],
  activeJob = null,
  onBack,
  onSubmitPrompt,
  onSaveCode,
  onRestoreVersion,
  onDeleteVersion,
  onClearVersions,
  onManualFix,
  onStopBuild,
  onDownload,
  onMessageFeedback,
  onToggleBookmark,
  onPreviewRuntime,
}: SavedProjectPageProps) => {
  const [draftPrompt, setDraftPrompt] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>(project.messages);
  const [chatPanelCollapsed, setChatPanelCollapsed] = useState(false);
const [activityPreviewCode, setActivityPreviewCode] = useState<string | null>(null);
  useEffect(() => {
    setDraftPrompt("");
    setMessages(project.messages);
  }, [project.id, project.updated_at]);
  useEffect(() => {
    setChatPanelCollapsed(false);
  }, [project.id]);

  const isBuilding = Boolean(
    activeJob &&
    ["queued", "running", "retrying", "paused"].includes(activeJob.status),
  );

  const code = project.code || "";
  const workingCode = activeJob?.working_code || code;

  const buildFiles = Array.isArray(activeJob?.build_files)
    ? activeJob.build_files as unknown as BuildFileProgress[]
    : [];

  const buildTimeline = Array.isArray(activeJob?.build_timeline)
    ? activeJob.build_timeline as unknown as string[]
    : [];

  const resolveActivityCode = (versionId: string) =>
    versions.find((version) => version.id === versionId)?.code ?? null;

  const previewActivity = (activity: BuildActivity) => {
    const activityCode = activity.versionId
      ? resolveActivityCode(activity.versionId)
      : null;

    if (activityCode) {
      setActivityPreviewCode(activityCode);
    }
  };
  const restoreActivity = (versionId: string) => {
    const version = versions.find((item) => item.id === versionId);
    if (version) onRestoreVersion?.(version);
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-sm font-medium hover:bg-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back
        </button>

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">
            {project.title}
          </h2>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        {!chatPanelCollapsed && (
        <section className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-border/60 lg:w-[40%] lg:flex-none lg:border-b-0 lg:border-r">
          <PromptPanel
            prompt={draftPrompt}
            onPromptChange={setDraftPrompt}
            onBuild={() => {
              const submitted = draftPrompt.trim();
              if (submitted) onSubmitPrompt?.(submitted);
            }}
            onDownload={() => onDownload?.()}
            onStop={() => onStopBuild?.()}
            onNewProject={() => {}}
            isBuilding={isBuilding}
            isChatThinking={false}
            progressStage={activeJob?.current_stage || "Planning"}
            buildFiles={buildFiles}
            buildTimeline={buildTimeline}
            messages={messages}
            hasCode={Boolean(code.trim())}
            workingCode={workingCode}
            resolveActivityCode={resolveActivityCode}
            onPreviewActivity={previewActivity}
            onRestoreActivity={restoreActivity}
            onMessageFeedback={onMessageFeedback}
            onToggleBookmark={onToggleBookmark}
            onRetryBuild={() => {
              const submitted = draftPrompt.trim();
              if (submitted) onSubmitPrompt?.(submitted);
            }}
          />
        </section>
        )}

        <section className={`flex min-h-0 min-w-0 flex-1 flex-col ${chatPanelCollapsed ? "lg:w-full" : "lg:w-[60%]"}`}>
          <PreviewPanel
            isBuilding={isBuilding}
        doc={buildDocFromPrompt(project.prompt, activityPreviewCode ?? workingCode)}
code={activityPreviewCode ?? code}
workingCode={activityPreviewCode ?? workingCode}         
            versions={versions}
            onRestoreVersion={(version) => onRestoreVersion?.(version)}
            onDeleteVersion={(version) => onDeleteVersion?.(version)}
            onClearVersions={() => onClearVersions?.()}
            onManualFix={(issue) => onManualFix?.(issue)}
            fixing={false}
            onPreviewRuntime={onPreviewRuntime}
            onCodeChange={(newCode) => onSaveCode?.(newCode)}
            onDownload={onDownload}
            onToggleChatPanel={() => setChatPanelCollapsed((collapsed) => !collapsed)}
            chatPanelCollapsed={chatPanelCollapsed}
          />
        </section>
      </div>
    </div>
  );
};
