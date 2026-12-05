import { useEffect, useState } from "react";
import {
  cancelSemanticMemoryIndexing,
  type SemanticMemoryProgress,
} from "@/lib/projects/semanticMemory";

export function SemanticMemoryProgressPanel() {
  const [progress, setProgress] =
    useState<SemanticMemoryProgress | null>(null);

  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const handleProgress = (event: Event) => {
      const customEvent =
        event as CustomEvent<SemanticMemoryProgress>;

      setProgress(customEvent.detail);
      setDismissed(false);
    };

    window.addEventListener(
      "appigen:semantic-memory-progress",
      handleProgress,
    );

    return () => {
      window.removeEventListener(
        "appigen:semantic-memory-progress",
        handleProgress,
      );
    };
  }, []);

  if (!progress || dismissed) return null;

  const percentage =
    typeof progress.percentage === "number"
      ? Math.max(0, Math.min(100, progress.percentage))
      : null;

  const isActive =
    progress.status === "loading" ||
    progress.status === "indexing";

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-12 left-4 z-50 w-[min(360px,calc(100vw-2rem))] rounded-xl border border-border bg-background p-4 shadow-xl"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold">
            Semantic Memory
          </p>

          <p className="mt-1 break-words text-xs text-muted-foreground">
            {progress.message}
          </p>
        </div>

        <button
          type="button"
          onClick={() => setDismissed(true)}
          className="text-xs text-muted-foreground hover:text-foreground"
          aria-label="Dismiss semantic memory status"
        >
          ✕
        </button>
      </div>

      {percentage !== null && (
        <div className="mt-3">
          <div className="mb-1 flex justify-between text-xs text-muted-foreground">
            <span>Model download</span>
            <span>{percentage}%</span>
          </div>

          <div className="h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${percentage}%` }}
            />
          </div>
        </div>
      )}

      {progress.status === "indexing" && (
        <p className="mt-3 text-xs text-muted-foreground">
          Indexed in this batch: {progress.completed ?? 0}
        </p>
      )}

      {isActive && (
        <button
          type="button"
          onClick={cancelSemanticMemoryIndexing}
          className="mt-3 text-xs font-medium text-destructive hover:underline"
        >
          Stop indexing
        </button>
      )}
    </div>
  );
}
