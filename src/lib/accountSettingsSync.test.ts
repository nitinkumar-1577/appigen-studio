import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AppPreferences,
  GenerationSettings,
} from "@/lib/appPreferences";
import {
  acceptRemoteAccountSettings,
  AccountSettingsConflictError,
  getAccountSettingsRevision,
  loadAccountSettings,
  saveAccountSettings,
  subscribeToAccountSettings,
} from "./accountSettingsSync";

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  channel: vi.fn(),
  removeChannel: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: mocks.from,
    channel: mocks.channel,
    removeChannel: mocks.removeChannel,
  },
}));

const settings = {
  app_preferences: {} as AppPreferences,
  generation_settings: {} as GenerationSettings,
  accent_color: "purple",
};

const createQuery = (result: { data?: unknown; error: unknown }) => {
  const query = {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
    single: vi.fn(),
    insert: vi.fn(),
    update: vi.fn(),
    upsert: vi.fn(),
  };
  query.select.mockReturnValue(query);
  query.eq.mockReturnValue(query);
  query.insert.mockReturnValue(query);
  query.update.mockReturnValue(query);
  query.maybeSingle.mockResolvedValue(result);
  query.single.mockResolvedValue(result);
  return query;
};

describe("account settings revision safety", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("inserts new settings and conditionally updates the loaded revision", async () => {
    const userId = "settings-create-cas-user";
    const initial = {
      user_id: userId,
      ...settings,
      updated_at: new Date().toISOString(),
    };
    const insertQuery = createQuery({ data: initial, error: null });
    const updated = {
      ...initial,
      updated_at: new Date(Date.parse(initial.updated_at) + 1).toISOString(),
    };
    const updateQuery = createQuery({ data: updated, error: null });
    mocks.from.mockReturnValueOnce(insertQuery).mockReturnValueOnce(updateQuery);

    await saveAccountSettings(userId, settings);
    await saveAccountSettings(userId, settings);

    expect(insertQuery.insert).toHaveBeenCalledWith(
      expect.objectContaining({ user_id: userId }),
    );
    expect(insertQuery.upsert).not.toHaveBeenCalled();
    expect(updateQuery.eq).toHaveBeenCalledWith(
      "updated_at",
      initial.updated_at,
    );
    const updatedValues = updateQuery.update.mock.calls[0][0] as {
      updated_at: string;
    };
    expect(Date.parse(updatedValues.updated_at)).toBeGreaterThan(
      Date.parse(initial.updated_at),
    );
  });

  it("rejects stale account-settings writes without replacing the draft", async () => {
    const userId = "settings-stale-cas-user";
    const current = {
      user_id: userId,
      ...settings,
      updated_at: "2026-01-02T00:00:00.000Z",
    };
    const loadQuery = createQuery({ data: current, error: null });
    const updateQuery = createQuery({ data: null, error: null });
    mocks.from.mockReturnValueOnce(loadQuery).mockReturnValueOnce(updateQuery);

    await loadAccountSettings(userId);
    await expect(
      saveAccountSettings(
        userId,
        { ...settings, accent_color: "blue" },
        current.updated_at,
      ),
    ).rejects.toBeInstanceOf(AccountSettingsConflictError);

    expect(updateQuery.eq).toHaveBeenCalledWith(
      "updated_at",
      current.updated_at,
    );
  });

  it("retains the newest settings revision and refetches after Realtime reconnect", async () => {
    const userId = "settings-reconnect-user";
    const latest = {
      user_id: userId,
      ...settings,
      updated_at: "2026-01-03T00:00:00.000Z",
    };
    const stale = {
      ...latest,
      updated_at: "2026-01-02T00:00:00.000Z",
    };
    acceptRemoteAccountSettings(latest);
    acceptRemoteAccountSettings(stale);
    expect(getAccountSettingsRevision(userId)).toBe(latest.updated_at);

    let statusListener: ((status: string) => void) | undefined;
    const channel = {
      on: vi.fn().mockReturnThis(),
      subscribe: vi.fn((listener: (status: string) => void) => {
        statusListener = listener;
        return channel;
      }),
    };
    mocks.channel.mockReturnValue(channel);
    mocks.from.mockReturnValueOnce(
      createQuery({ data: latest, error: null }),
    );
    const onChange = vi.fn();

    const unsubscribe = subscribeToAccountSettings(userId, onChange);
    statusListener?.("SUBSCRIBED");
    await vi.waitFor(() => expect(onChange).toHaveBeenCalledWith(latest));
    unsubscribe();

    expect(mocks.removeChannel).toHaveBeenCalledWith(channel);
  });
});
