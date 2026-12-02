
import { useApp } from "@/components/appigen/AppContext";
import {
  getAccountSettingsRevision,
  saveAccountSettings,
} from "@/lib/accountSettingsSync";
import { useEffect, useRef, useState } from "react";
import { Save, Wand2 } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import {
  AI_PROVIDERS,
  modelsForProvider,
  providerLabel,
  readAppPreferences,
  readGenerationSettings,
  saveAppPreferences,
  saveGenerationSettings,
  type GenerationSettings,
} from "@/lib/appPreferences";

const SAFETY: { key: keyof GenerationSettings["safety"]; label: string }[] = [
  { key: "harassment", label: "Harassment" },
  { key: "hate", label: "Hate Speech" },
  { key: "explicit", label: "Sexually Explicit" },
  { key: "dangerous", label: "Dangerous Content" },
];

const LEVELS = ["Block none", "Block few", "Block some", "Block most"];

export const healthStatusLabel = (status?: string) => {
  switch (status) {
    case "working": return "Working";
    case "missing": return "Not configured";
    case "invalid_key": return "Invalid key";
    case "permission_denied": return "Permission denied";
    case "quota_exhausted": return "Quota exhausted";
    case "rate_limited": return "Rate limited";
    case "model_unavailable": return "Model unavailable";
    case "timeout": return "Timed out";
    case "network_error": return "Network error";
    case "request_error": return "Request error";
    default: return status || "Unknown";
  }
};

export const ApiSettingsPage = () => {
  const { session, accent } = useApp();

  const [settings, setSettings] = useState<GenerationSettings>(
    () => readGenerationSettings()
  );
  const [healthLoading, setHealthLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [remoteUpdateAvailable, setRemoteUpdateAvailable] = useState(false);

  const [healthResults, setHealthResults] = useState<Array<{
    provider: string;
    label: string;
    configured: boolean;
    authentication?: { status: string; detail?: string };
    generation?: { model: string; status: string; detail?: string };
  }>>([]);

  const hasUnsavedChangesRef = useRef(false);
  const editRevisionRef = useRef(0);
  const latestSettingsRef = useRef(settings);
  const accountSettingsRevisionRef = useRef<string | null>(null);
  const savingSettingsRef = useRef(false);

  useEffect(() => {
    accountSettingsRevisionRef.current = session?.user?.id
      ? getAccountSettingsRevision(session.user.id)
      : null;
  }, [session?.user?.id]);

  // Receive settings changed by another device or browser.
  useEffect(() => {
    const handleRemoteSettingsUpdate = () => {
      if (savingSettingsRef.current) return;
      const latest = readGenerationSettings();

      if (hasUnsavedChangesRef.current) {
        setRemoteUpdateAvailable(true);

        toast({
          title: "API settings changed on another device",
          description:
            "Your unsaved changes are preserved. Save your draft or load the latest account settings.",
        });

        return;
      }

      accountSettingsRevisionRef.current = session?.user?.id
        ? getAccountSettingsRevision(session.user.id)
        : null;
      latestSettingsRef.current = latest;
      setSettings(latest);
      setRemoteUpdateAvailable(false);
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
  }, [session?.user?.id]);

  // Keep the current local draft without overwriting it with remote changes.
  const update = (values: Partial<GenerationSettings>) => {
    editRevisionRef.current += 1;
    hasUnsavedChangesRef.current = true;

    setSettings((current) => {
      const next = {
        ...current,
        ...values,
      };

      latestSettingsRef.current = next;
      return next;
    });
  };

  // Explicitly load the latest account version when the user chooses.
  const loadLatestAccountSettings = () => {
    const latest = readGenerationSettings();

    editRevisionRef.current += 1;
    latestSettingsRef.current = latest;
    accountSettingsRevisionRef.current = session?.user?.id
      ? getAccountSettingsRevision(session.user.id)
      : null;
    hasUnsavedChangesRef.current = false;

    setSettings(latest);
    setRemoteUpdateAvailable(false);

    toast({
      title: "Latest settings loaded",
      description: "Your account settings are now displayed.",
    });
  };

  const save = async () => {
    if (saving || savingSettingsRef.current) return;
    savingSettingsRef.current = true;

    const settingsToSave = latestSettingsRef.current;
    const savingRevision = editRevisionRef.current;

    setSaving(true);

    try {
      // Preserve the existing local settings behavior.
      saveGenerationSettings(settingsToSave);

      const preferences = {
        ...readAppPreferences(),
        provider: settingsToSave.provider,
        model: settingsToSave.model,
      };

      saveAppPreferences(preferences);

      if (session?.user?.id) {
        const saved = await saveAccountSettings(session.user.id, {
          app_preferences: preferences,
          generation_settings: settingsToSave,
          accent_color: accent,
        }, accountSettingsRevisionRef.current);
        accountSettingsRevisionRef.current = saved.updated_at;
      }

      if (editRevisionRef.current !== savingRevision) {
        hasUnsavedChangesRef.current = true;

        toast({
          title: "Settings saved",
          description:
            "Your newer changes are still in the editor. Save again to sync them.",
        });

        return;
      }

      hasUnsavedChangesRef.current = false;
      setRemoteUpdateAvailable(false);

      toast({
        title: "API settings saved",
        description: session?.user?.id
          ? "Your account settings have been synced."
          : "Your settings have been saved locally.",
      });
    } catch (error) {
      hasUnsavedChangesRef.current = true;

      toast({
        title: "API settings could not be synced",
        description:
          error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      savingSettingsRef.current = false;
      setSaving(false);
    }
  };

  const checkProviders = async () => {
    setHealthLoading(true);

    try {
      const { data, error } = await supabase.functions.invoke("Appigen", {
        body: { mode: "health" },
      });

      if (error) throw error;

      if (!Array.isArray(data?.results)) {
        throw new Error("The health route returned no provider results.");
      }

      setHealthResults(data.results);
    } catch (error) {
      toast({
        title: "Provider health check failed",
        description:
          error instanceof Error ? error.message : "Could not check providers.",
        variant: "destructive",
      });
    } finally {
      setHealthLoading(false);
    }
  };

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-5xl space-y-6 p-8">
        <header className="flex items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-3xl font-bold tracking-tight">
              API Settings
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Configure model behavior and generation safety.
            </p>
          </div>

          <button
            onClick={() => void save()}
            disabled={saving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground shadow-glow transition-smooth hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            {saving ? "Saving..." : "Save Changes"}
          </button>
        </header>

        {remoteUpdateAvailable && (
          <div
            role="status"
            aria-live="polite"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4"
          >
            <p className="text-xs text-foreground">
              Settings changed on another device. Your unsaved changes are preserved.
            </p>

            <button
              type="button"
              onClick={loadLatestAccountSettings}
              className="rounded-lg border border-border bg-background px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary"
            >
              Load latest account settings
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="glass space-y-5 rounded-xl p-5 shadow-soft lg:col-span-2">
            <div>
              <label
                htmlFor="api-provider"
                className="mb-2 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Provider
              </label>

              <select
                id="api-provider"
                value={settings.provider}
                onChange={(e) => {
                  const provider = e.target.value as GenerationSettings["provider"];
                  update({
                    provider,
                    model: modelsForProvider(provider)[0],
                  });
                }}
                className="w-full rounded-lg border border-border bg-background/60 px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                {AI_PROVIDERS.map((provider) => (
                  <option key={provider} value={provider}>
                    {providerLabel(provider)}
                  </option>
                ))}
              </select>

              <label
                htmlFor="api-model"
                className="mb-2 mt-4 block text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                Model
              </label>

              <select
                id="api-model"
                value={
                  modelsForProvider(settings.provider).includes(settings.model)
                    ? settings.model
                    : modelsForProvider(settings.provider)[0]
                }
                onChange={(e) =>
                  update({
                    model: e.target.value as GenerationSettings["model"],
                  })
                }
                className="w-full rounded-lg border border-border bg-background/60 px-3 py-2.5 text-sm text-foreground focus:border-primary focus:outline-none"
              >
                {modelsForProvider(settings.provider).map((model) => (
                  <option key={model} value={model}>
                    {model}
                  </option>
                ))}
              </select>

              <p className="mt-1.5 text-[11px] text-muted-foreground">
                Provider credentials remain server-managed. Health checks never return API keys.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2 rounded-xl border border-border/60 bg-background/30 p-3">
                <h3 className="text-xs font-semibold">Design model</h3>

                <p className="text-[11px] text-muted-foreground">
                  Handles visual layout, components, and styling files.
                </p>

                <select
                  aria-label="Design provider"
                  value={settings.designProvider}
                  onChange={(e) => {
                    const designProvider = e.target.value as GenerationSettings["provider"];
                    update({
                      designProvider,
                      designModel: modelsForProvider(designProvider)[0],
                    });
                  }}
                  className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-xs text-foreground"
                >
                  {AI_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider}>
                      {providerLabel(provider)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Design model"
                  value={settings.designModel}
                  onChange={(e) =>
                    update({
                      designModel: e.target.value as GenerationSettings["model"],
                    })
                  }
                  className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-xs text-foreground"
                >
                  {modelsForProvider(settings.designProvider).map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2 rounded-xl border border-border/60 bg-background/30 p-3">
                <h3 className="text-xs font-semibold">Logic model</h3>

                <p className="text-[11px] text-muted-foreground">
                  Handles data, state, validation, and application logic.
                </p>

                <select
                  aria-label="Logic provider"
                  value={settings.logicProvider}
                  onChange={(e) => {
                    const logicProvider = e.target.value as GenerationSettings["provider"];
                    update({
                      logicProvider,
                      logicModel: modelsForProvider(logicProvider)[0],
                    });
                  }}
                  className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-xs text-foreground"
                >
                  {AI_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider}>
                      {providerLabel(provider)}
                    </option>
                  ))}
                </select>

                <select
                  aria-label="Logic model"
                  value={settings.logicModel}
                  onChange={(e) =>
                    update({
                      logicModel: e.target.value as GenerationSettings["model"],
                    })
                  }
                  className="w-full rounded-lg border border-border bg-background/60 px-3 py-2 text-xs text-foreground"
                >
                  {modelsForProvider(settings.logicProvider).map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="system-instructions"
                className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground"
              >
                <Wand2 className="h-3.5 w-3.5 text-primary" />
                System Instructions
              </label>

              <textarea
                id="system-instructions"
                value={settings.systemInstructions}
                onChange={(e) =>
                  update({
                    systemInstructions: e.target.value.slice(0, 4000),
                  })
                }
                rows={6}
                maxLength={4000}
                className="w-full resize-y rounded-lg border border-border bg-background/60 px-3 py-2.5 text-sm leading-relaxed text-foreground focus:border-primary focus:outline-none"
              />

              <div className="mt-1 text-right text-[10px] text-muted-foreground">
                {settings.systemInstructions.length}/4000
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <Slider
                label="Temperature"
                value={settings.temperature}
                min={0}
                max={2}
                step={0.05}
                onChange={(temperature) => update({ temperature })}
              />

              <Slider
                label="Top-P"
                value={settings.topP}
                min={0}
                max={1}
                step={0.01}
                onChange={(topP) => update({ topP })}
              />
            </div>
          </div>

          <div className="glass space-y-4 rounded-xl p-5 shadow-soft">
            <div>
              <h2 className="text-sm font-semibold">Safety Settings</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                The backend applies these thresholds and always blocks clearly harmful requests.
              </p>
            </div>

            <div className="space-y-4">
              {SAFETY.map(({ key, label }) => (
                <div key={key}>
                  <div className="flex items-center justify-between text-xs">
                    <label
                      htmlFor={`safety-${key}`}
                      className="font-medium text-foreground"
                    >
                      {label}
                    </label>

                    <span className="font-mono text-primary">
                      {LEVELS[settings.safety[key]]}
                    </span>
                  </div>

                  <input
                    id={`safety-${key}`}
                    type="range"
                    min={0}
                    max={3}
                    step={1}
                    value={settings.safety[key]}
                    onChange={(e) =>
                      update({
                        safety: {
                          ...settings.safety,
                          [key]: Number(e.target.value),
                        },
                      })
                    }
                    className="mt-1.5 w-full accent-[hsl(var(--primary))]"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="glass rounded-xl p-5 shadow-soft lg:col-span-3">
            <p className="text-xs text-muted-foreground">
              Provider credentials are managed securely by the server. Changes here are stored in this browser and sent with each new build; secret keys are never shown in the client.
            </p>
          </div>

          <div className="glass space-y-4 rounded-xl p-5 shadow-soft lg:col-span-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Provider health</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Checks configured status, authentication, and a real generation request without exposing secrets.
                </p>
              </div>

              <button
                onClick={() => void checkProviders()}
                disabled={healthLoading}
                className="rounded-lg border border-border px-3 py-2 text-xs font-semibold text-foreground hover:bg-secondary disabled:opacity-50"
              >
                {healthLoading ? "Checking..." : "Check all providers"}
              </button>
            </div>

            {healthResults.length > 0 && (
              <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                {healthResults.map((result) => (
                  <div
                    key={result.provider}
                    className="rounded-lg border border-border/70 bg-background/40 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">
                        {result.label}
                      </span>

                      <span
                        className={
                          result.configured
                            ? "text-xs text-emerald-400"
                            : "text-xs text-muted-foreground"
                        }
                      >
                        {result.configured ? "Key configured" : "Not configured"}
                      </span>
                    </div>

                    <div className="mt-2 space-y-1 text-xs text-muted-foreground">
                      <div>
                        Auth:{" "}
                        <strong className="text-foreground">
                          {healthStatusLabel(result.authentication?.status)}
                        </strong>
                      </div>

                      <div>
                        Generation:{" "}
                        <strong className="text-foreground">
                          {healthStatusLabel(result.generation?.status)}
                        </strong>
                      </div>

                      <div>
                        Model:{" "}
                        <strong className="font-mono text-foreground">
                          {result.generation?.model ?? "—"}
                        </strong>
                      </div>

                      {result.generation?.detail && (
                        <div className="break-words text-destructive">
                          {result.generation.detail}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

function Slider({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-muted-foreground">{label}</span>
        <span className="font-mono text-primary">{value}</span>
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="mt-1.5 w-full accent-[hsl(var(--primary))]"
      />
    </div>
  );
}
