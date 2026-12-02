
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { asAppigenRuntimeClient } from "@/lib/backend/types";
import type {
  AppPreferences,
  GenerationSettings,
} from "@/lib/appPreferences";

export interface AccountSettings {
  user_id: string;
  app_preferences: AppPreferences;
  generation_settings: GenerationSettings;
  accent_color: string | null;
  updated_at: string;
}

export interface AccountSettingsInput {
  app_preferences: AppPreferences;
  generation_settings: GenerationSettings;
  accent_color?: string | null;
}

const appigenSupabase = asAppigenRuntimeClient(supabase);
const accountSettingsSnapshots = new Map<string, AccountSettings | null>();
const settingsWriteQueues = new Map<string, Promise<void>>();

export class AccountSettingsConflictError extends Error {
  constructor() {
    super(
      "Account settings changed in another session. Your local edits are preserved; load the latest settings before saving again.",
    );
    this.name = "AccountSettingsConflictError";
  }
}

function rememberAccountSettings(
  userId: string,
  settings: AccountSettings | null,
) {
  const current = accountSettingsSnapshots.get(userId);
  if (!settings || settings.user_id !== userId) {
    if (!accountSettingsSnapshots.has(userId)) {
      accountSettingsSnapshots.set(userId, null);
    }
    return;
  }

  const currentAt = current ? Date.parse(current.updated_at) : Number.NEGATIVE_INFINITY;
  const incomingAt = Date.parse(settings.updated_at);
  if (!current || !Number.isFinite(currentAt) || incomingAt > currentAt) {
    accountSettingsSnapshots.set(userId, settings);
  }
}

export function getAccountSettingsRevision(userId: string): string | null {
  return accountSettingsSnapshots.get(userId)?.updated_at ?? null;
}

export function acceptRemoteAccountSettings(settings: AccountSettings) {
  rememberAccountSettings(settings.user_id, settings);
}

function serializeAccountSettingsWrite<T>(
  userId: string,
  operation: () => Promise<T>,
): Promise<T> {
  const previous = settingsWriteQueues.get(userId) ?? Promise.resolve();
  const current = previous.then(operation, operation);
  settingsWriteQueues.set(
    userId,
    current.then(
      () => undefined,
      () => undefined,
    ),
  );
  return current;
}

export async function loadAccountSettings(
  userId: string
): Promise<AccountSettings | null> {
  const { data, error } = await appigenSupabase
    .from("user_settings")
    .select(
      "user_id, app_preferences, generation_settings, accent_color, updated_at"
    )
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  const settings = (data as unknown as AccountSettings | null) ?? null;
  rememberAccountSettings(userId, settings);
  return settings;
}

export async function saveAccountSettings(
  userId: string,
  settings: AccountSettingsInput,
  expectedUpdatedAt?: string | null,
): Promise<AccountSettings> {
  return serializeAccountSettingsWrite(userId, async () => {
    const snapshotKnown = accountSettingsSnapshots.has(userId);
    const expected =
      expectedUpdatedAt === undefined
        ? accountSettingsSnapshots.get(userId)?.updated_at ?? null
        : expectedUpdatedAt;
    const expectedTime = expected ? Date.parse(expected) : Number.NaN;
    const values = {
      app_preferences: settings.app_preferences as unknown as Json,
      generation_settings: settings.generation_settings as unknown as Json,
      accent_color: settings.accent_color ?? null,
      updated_at: new Date(
        Number.isFinite(expectedTime)
          ? Math.max(Date.now(), expectedTime + 1)
          : Date.now(),
      ).toISOString(),
    };

    if (expected) {
      const { data, error } = await appigenSupabase
        .from("user_settings")
        .update(values)
        .eq("user_id", userId)
        .eq("updated_at", expected)
        .select("user_id, app_preferences, generation_settings, accent_color, updated_at")
        .maybeSingle();
      if (error) throw error;
      if (!data) throw new AccountSettingsConflictError();

      const saved = data as unknown as AccountSettings;
      rememberAccountSettings(userId, saved);
      return saved;
    }

    if (snapshotKnown && accountSettingsSnapshots.get(userId) !== null) {
      throw new AccountSettingsConflictError();
    }

    const { data, error } = await appigenSupabase
      .from("user_settings")
      .insert({
        user_id: userId,
        ...values,
      })
      .select("user_id, app_preferences, generation_settings, accent_color, updated_at")
      .single();
    if (error) {
      if (error.code === "23505") throw new AccountSettingsConflictError();
      throw error;
    }

    const saved = data as unknown as AccountSettings;
    rememberAccountSettings(userId, saved);
    return saved;
  });
}

export function subscribeToAccountSettings(
  userId: string,
  onChange: (settings: AccountSettings) => void
) {
  const channel = supabase
    .channel(`account-settings-${userId}`)
    .on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "user_settings",
        filter: `user_id=eq.${userId}`,
      },
      (payload) => {
        if (payload.new && Object.keys(payload.new).length > 0) {
          onChange(payload.new as AccountSettings);
        }
      }
    )
    .subscribe((status) => {
      if (status !== "SUBSCRIBED") return;
      void loadAccountSettings(userId)
        .then((settings) => {
          if (settings) onChange(settings);
        })
        .catch((error) => {
          console.error("Could not refresh account settings after reconnect", error);
        });
    });

  return () => {
    void supabase.removeChannel(channel);
  };
}
