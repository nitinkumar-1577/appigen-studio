import type { StoredProject } from "@/lib/projects/projectRepository";
import { buildDocFromPrompt } from "@/lib/preview/buildDocFromPrompt";
import { ArrowLeft, MessageSquare, Eye } from "lucide-react";

interface SavedProjectPageProps {
  project: StoredProject;
  onBack: () => void;
}

export const SavedProjectPage = ({
  project,
  onBack,
}: SavedProjectPageProps) => {
  const previewDoc = buildDocFromPrompt(project.prompt, project.code);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-3 border-b border-border/60 px-4 py-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-sm font-medium hover:bg-secondary"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Apps
        </button>

        <div className="min-w-0 flex-1">
          <h2 className="truncate text-sm font-semibold">{project.title}</h2>
          <p className="text-xs text-muted-foreground">Saved project preview</p>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-auto p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <section className="flex min-h-[220px] min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
            <MessageSquare className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">Project conversation</h3>
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
            {project.messages.length > 0 ? (
              project.messages.map((message, index) => (
                <div
                  key={`${message.timestamp}-${index}`}
                  className={`rounded-xl p-3 text-sm ${
                    message.role === "user"
                      ? "ml-5 bg-primary/10"
                      : "mr-5 bg-secondary/60"
                  }`}
                >
                  <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {message.role === "user" ? "You" : "AppiGen"}
                  </div>
                  <div className="whitespace-pre-wrap break-words">
                    {message.content}
                  </div>
                </div>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">
                {project.prompt || "No conversation is saved for this project."}
              </p>
            )}
          </div>
        </section>

        <section className="flex min-h-[320px] min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
            <Eye className="h-4 w-4 text-primary" />
            <h3 className="text-sm font-semibold">App preview</h3>
          </div>

          {project.code?.trim() ? (
            <iframe
              title={`${project.title} preview`}
              srcDoc={previewDoc}
              sandbox="allow-scripts"
              className="min-h-0 flex-1 border-0 bg-white"
            />
          ) : (
            <div className="flex flex-1 items-center justify-center p-6 text-sm text-muted-foreground">
              This project does not have generated preview code yet.
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
