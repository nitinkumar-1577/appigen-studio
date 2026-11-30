
import type { ReactNode } from "react";
import type { StoredProject } from "@/lib/projects/projectRepository";
import { ArrowLeft } from "lucide-react";

interface SavedProjectPageProps {
  project: StoredProject;
  onBack: () => void;
  children?: ReactNode;
}

export const SavedProjectPage = ({
  project,
  onBack,
  children,
}: SavedProjectPageProps) => {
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

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {children}
      </div>
    </div>
  );
};
