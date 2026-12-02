
import { useApp } from "@/components/appigen/AppContext";
import {
  getAccountSettingsRevision,
  saveAccountSettings,
} from "@/lib/accountSettingsSync";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { X, Moon, Sun, Monitor, Sliders, Save, Trash2, Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { toast } from "@/hooks/use-toast";
import {
  applyAppPreferences,
  AI_PROVIDERS,
  modelsForProvider,
  providerLabel,
  readAppPreferences,
  readGenerationSettings,
  saveAppPreferences,
  saveGenerationSettings,
  type AppPreferences,
} from "@/lib/appPreferences";
import { correctUserMemory, deleteUserMemory, loadUserMemories, type UserMemory } from "@/lib/projects/memoryRepository";

interface SettingsPanelProps {
  open: boolean;
  onClose: () => void;
}

const MemorySettingsSection = ({ userId, enabled }: { userId?: string; enabled: boolean }) => {
  const [memories, setMemories] = useState<UserMemory[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (!enabled || !userId) {
      setMemories([]);
      return;
    }
    setLoading(true);
    setError("");
    void loadUserMemories(userId, 100)
      .then((items) => { if (active) setMemories(items); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : "Memories could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [enabled, userId]);

  const saveMemory = async (memory: UserMemory) => {
    const value = (drafts[memory.id] ?? memory.memory_value).trim();
    if (!userId || !value) return;
    setBusyId(memory.id);
    setError("");
    try {
      const saved = await correctUserMemory(userId, memory.id, value);
      if (!saved) throw new Error("This memory is no longer available on your account.");
      setMemories((current) => current.map((item) => item.id === memory.id ? { ...item, memory_value: value, confidence: 1, last_confirmed_at: new Date().toISOString() } : item));
      setDrafts((current) => { const next = { ...current }; delete next[memory.id]; return next; });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Memory could not be updated.");
    } finally {
      setBusyId(null);
    }
  };

  const removeMemory = async (memory: UserMemory) => {
    if (!userId) return;
    setBusyId(memory.id);
    setError("");
    try {
      await deleteUserMemory(userId, memory.id);
      setMemories((current) => current.filter((item) => item.id !== memory.id));
      setDrafts((current) => { const next = { ...current }; delete next[memory.id]; return next; });
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Memory could not be deleted.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Section title="AppiGen Memory" hint="Review, correct, or remove facts remembered from your account.">
      {!userId ? <p className="text-xs text-muted-foreground">Sign in to manage account memories.</p> : null}
      {loading ? <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading your memories…</p> : null}
      {userId && !loading && memories.length === 0 && !error ? <p className="text-xs text-muted-foreground">No long-term memories are stored yet.</p> : null}
      {error ? <p role="alert" className="text-xs text-destructive">{error}</p> : null}
      <ul className="max-h-64 space-y-3 overflow-auto pr-1">
        {memories.map((memory) => (
          <li key={memory.id} className="rounded-xl border border-border/70 bg-background/50 p-3">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{memory.category} · {memory.memory_key}</span>
              <button type="button" onClick={() => void removeMemory(memory)} disabled={busyId === memory.id} aria-label={`Delete memory ${memory.memory_key}`} className="rounded-md p-1.5 text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
            <textarea aria-label={`Memory value ${memory.memory_key}`} value={drafts[memory.id] ?? memory.memory_value} onChange={(event) => setDrafts((current) => ({ ...current, [memory.id]: event.target.value }))} rows={2} maxLength={1200} className="w-full resize-y rounded-lg border border-border bg-background px-2.5 py-2 text-xs text-foreground focus:border-primary focus:outline-none" />
            {drafts[memory.id] !== undefined && drafts[memory.id] !== memory.memory_value ? <button type="button" onClick={() => void saveMemory(memory)} disabled={busyId === memory.id || !drafts[memory.id]?.trim()} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-primary px-2.5 py-1.5 text-xs font-medium text-primary-foreground disabled:opacity-50"><Save className="h-3 w-3" /> Save correction</button> : null}
          </li>
        ))}
      </ul>
      <p className="text-[11px] text-muted-foreground">Memories are private to your account. Source message history remains separate and is not replaced by these notes.</p>
    </Section>
  );
};

export const SettingsPanel = ({ open, onClose }: SettingsPanelProps) => {
  const { session, accent } = useApp();
  const [preferences, setPreferences] = useState<AppPreferences>(() => readAppPreferences());

  const hasUnsavedChangesRef = useRef(false);
  const editRevisionRef = useRef(0);
  const accountSettingsRevisionRef = useRef<string | null>(null);
  const savingSettingsRef = useRef(false);

  useEffect(() => {
    if (open) {
      hasUnsavedChangesRef.current = false;
      accountSettingsRevisionRef.current = session?.user?.id
        ? getAccountSettingsRevision(session.user.id)
        : null;
      setPreferences(readAppPreferences());
    }
  }, [open, session?.user?.id]);

  useEffect(() => {
    applyAppPreferences(preferences);
  }, [preferences]);

  // Apply remote account changes without overwriting a local draft.
  useEffect(() => {
    if (!open) return;

    const handleRemoteSettingsUpdate = () => {
      if (savingSettingsRef.current) return;
      if (hasUnsavedChangesRef.current) {
        toast({
          title: "Settings changed on another device",
          description:
        "Your unsaved changes are preserved. Save your changes or cancel to use the latest account settings."
        });
        return;
      }

      const latestPreferences = readAppPreferences();
      setPreferences(latestPreferences);
      applyAppPreferences(latestPreferences);
    };

    window.addEventListener(
      "appigen:account-settings-updated",
      handleRemoteSettingsUpdate
    );

    return () => {
      window.removeEventListener(
        "appigen:account-settings-updated",
        handleRemoteSettingsUpdate
      );
    };
  }, [open]);

  const update = (next: Partial<AppPreferences>) => {
    editRevisionRef.current += 1;
    hasUnsavedChangesRef.current = true;

    setPreferences((current) => ({
      ...current,
      ...next,
    }));
  };

  const cancel = useCallback(() => {
    editRevisionRef.current += 1;
    hasUnsavedChangesRef.current = false;

    const saved = readAppPreferences();
    setPreferences(saved);
    applyAppPreferences(saved);
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") cancel();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, cancel]);

  const save = async () => {
    if (savingSettingsRef.current) return;
    savingSettingsRef.current = true;
    const savingRevision = editRevisionRef.current;

    try {
      saveAppPreferences(preferences);

      const generation = readGenerationSettings();

      const defaultModelChanged =
        generation.provider !== preferences.provider ||
        generation.model !== preferences.model;

      const nextGeneration = {
        ...generation,
        provider: preferences.provider,
        model: preferences.model,
        ...(defaultModelChanged
          ? {
              logicProvider: preferences.provider,
              logicModel: preferences.model,
            }
          : {}),
      };

      saveGenerationSettings(nextGeneration);

      if (session?.user?.id) {
        try {
          const saved = await saveAccountSettings(session.user.id, {
            app_preferences: preferences,
            generation_settings: nextGeneration,
            accent_color: accent,
          }, accountSettingsRevisionRef.current);
          accountSettingsRevisionRef.current = saved.updated_at;
        } catch (error) {
          hasUnsavedChangesRef.current = true;
          throw error;
        }
      }

      applyAppPreferences(preferences);

      const newerEditsExist =
        editRevisionRef.current !== savingRevision;

      if (newerEditsExist) {
        hasUnsavedChangesRef.current = true;

        toast({
          title: "Settings saved",
          description:
            "Your latest draft is still open and has not been synced yet.",
        });
        return;
      }

      hasUnsavedChangesRef.current = false;
      onClose();

      toast({
        title: "Settings saved",
        description: session?.user?.id
          ? "Your account settings have been synced."
          : "Your settings have been saved locally.",
      });
    } catch (error) {
      hasUnsavedChangesRef.current = true;

      toast({
        title: "Settings could not be synced",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      savingSettingsRef.current = false;
    }
  };

  return (
    <>
      <div
        onClick={cancel}
        className={cn(
          "fixed inset-0 z-[75] bg-background/70 backdrop-blur-sm transition-opacity",
          open ? "opacity-100" : "pointer-events-none opacity-0"
        )}
      />

      <aside
        className={cn(
          "fixed right-0 top-0 z-[80] flex h-full w-[420px] max-w-[95vw] flex-col border-l border-border bg-surface shadow-elevated transition-transform duration-300",
          open ? "translate-x-0" : "translate-x-full"
        )}
      >
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-border/60 px-5">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-primary" />
            <h2 className="font-display text-sm font-semibold">
              General Settings
            </h2>
          </div>

          <button
            onClick={cancel}
            aria-label="Close settings"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 space-y-6 overflow-auto p-5">
          <Section
            title="Appearance"
            hint="System and default follow AppiGen's dark theme"
          >
            <div className="grid grid-cols-3 gap-2">
              {([
                { v: "dark" as const, icon: Moon, label: "Dark" },
                { v: "light" as const, icon: Sun, label: "Light" },
                { v: "system" as const, icon: Monitor, label: "System" },
              ]).map((o) => (
                <button
                  key={o.v}
                  onClick={() => update({ theme: o.v })}
                  className={cn(
                    "flex flex-col items-center gap-1.5 rounded-xl border p-3 text-xs font-medium transition-smooth",
                    preferences.theme === o.v
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                  )}
                >
                  <o.icon className="h-4 w-4" /> {o.label}
                </button>
              ))}
            </div>
          </Section>

          <Section
            title="Default Model"
            hint="The model selected for new builds"
          >
            <select
              value={preferences.provider}
              onChange={(e) => {
                const provider = e.target.value as AppPreferences["provider"];
                update({
                  provider,
                  model: modelsForProvider(provider)[0],
                });
              }}
              className="w-full rounded-xl border border-border bg-background/60 px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              {AI_PROVIDERS.map((provider) => (
                <option key={provider} value={provider}>
                  {providerLabel(provider)}
                </option>
              ))}
            </select>

            <select
              value={
                modelsForProvider(preferences.provider).includes(
                  preferences.model
                )
                  ? preferences.model
                  : modelsForProvider(preferences.provider)[0]
              }
              onChange={(e) =>
                update({
                  model: e.target.value as AppPreferences["model"],
                })
              }
              className="w-full rounded-xl border border-border bg-background/60 px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
            >
              {modelsForProvider(preferences.provider).map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </Section>

          <Section
            title="UI Density"
            hint="Adjust card spacing across the workspace"
          >
            <div className="grid grid-cols-3 gap-2">
              {(["Comfortable", "Compact", "Spacious"] as const).map(
                (density) => (
                  <button
                    key={density}
                    onClick={() => update({ density })}
                    className={cn(
                      "rounded-xl border px-3 py-2 text-xs font-medium transition-smooth",
                      preferences.density === density
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
                    )}
                  >
                    {density}
                  </button>
                )
              )}
            </div>
          </Section>

          <Section title="Workspace">
            <Toggle
              label="Autodraft"
              desc="Save prompts locally while you type"
              value={preferences.autoDraft}
              onChange={(autoDraft) => update({ autoDraft })}
            />

            <Toggle
              label="Anonymous telemetry"
              desc="Share anonymous usage data to improve AppiGen"
              value={preferences.telemetry}
              onChange={(telemetry) => update({ telemetry })}
            />
          </Section>

          <MemorySettingsSection userId={session?.user?.id} enabled={open} />

          <p className="text-[11px] text-muted-foreground">
            Model behavior and content safety are configured in{" "}
            <span className="font-semibold text-foreground">
              API Settings
            </span>.
          </p>
        </div>

        <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border/60 p-4">
          <button
            onClick={cancel}
            className="rounded-lg border border-border bg-secondary/40 px-3.5 py-2 text-xs font-medium text-foreground hover:bg-secondary"
          >
            Cancel
          </button>

          <button
            onClick={save}
            className="rounded-lg bg-gradient-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground shadow-glow hover:brightness-110"
          >
            Save changes
          </button>
        </footer>
      </aside>
    </>
  );
};

const Section = ({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) => (
  <section className="space-y-3">
    <div>
      <div className="text-sm font-semibold text-foreground">{title}</div>
      {hint && (
        <div className="text-[11px] text-muted-foreground">{hint}</div>
      )}
    </div>
    <div className="space-y-2">{children}</div>
  </section>
);

const Toggle = ({
  label,
  desc,
  value,
  onChange,
}: {
  label: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
}) => (
  <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-secondary/30 p-3">
    <div className="min-w-0">
      <div className="text-xs font-medium text-foreground">{label}</div>
      <div className="text-[11px] text-muted-foreground">{desc}</div>
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-label={label}
      onClick={() => onChange(!value)}
      className={cn(
        "relative h-5 w-9 shrink-0 rounded-full transition-smooth",
        value ? "bg-primary" : "bg-secondary"
      )}
    >
      <span
        className={cn(
          "absolute top-0.5 h-4 w-4 rounded-full bg-primary-foreground transition-transform",
          value ? "translate-x-4" : "translate-x-0.5"
        )}
      />
    </button>
  </div>
);
