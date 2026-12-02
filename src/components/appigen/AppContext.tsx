import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";import type { Session, User as SupaUser } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import {
  applyAppPreferences,
  readAppPreferences,
  readGenerationSettings,
  saveAppPreferences,
  saveGenerationSettings,
} from "@/lib/appPreferences";
import {
  acceptRemoteAccountSettings,
  loadAccountSettings,
  saveAccountSettings,
  subscribeToAccountSettings,
} from "@/lib/accountSettingsSync";
import { NOTIFICATION_RETENTION_MS, retainRecentNotifications } from "@/lib/notifications";

export type User = { name: string; email: string; avatarUrl?: string | null };

export type AppNotification = {
  id: string;
  title: string;
  description: string;
  read: boolean;
  createdAt: number;
  kind: "build" | "credits" | "github" | "system";
};

export type AccentTheme = {
  key: string;
  label: string;
  hue: number; // base hue for primary
};

export const ACCENT_THEMES: AccentTheme[] = [
  { key: "purple", label: "Purple", hue: 258 },
  { key: "blue", label: "Blue", hue: 217 },
  { key: "emerald", label: "Emerald", hue: 152 },
  { key: "rose", label: "Rose", hue: 340 },
];

interface AppContextValue {
  user: User | null;
  session: Session | null;
  authReady: boolean;
  recoveryPending: boolean;
  clearRecoveryPending: () => void;
  signOut: () => Promise<void>;

  notifications: AppNotification[];
  unreadCount: number;
  addNotification: (n: Omit<AppNotification, "id" | "read" | "createdAt">) => void;
  markAllRead: () => void;
  clearNotifications: () => void;

  accent: string;
  setAccent: (k: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

const LS = {
  notif: "appigen.notifications",
  accent: "appigen.accent",
};

const toAppUser = (u: SupaUser | undefined | null): User | null => {
  if (!u) return null;
  const meta = u.user_metadata || {};
  const email = u.email ?? "";
  const name =
    (typeof meta.full_name === "string" ? meta.full_name : "") ||
    (typeof meta.name === "string" ? meta.name : "") ||
    (email ? email.split("@")[0].replace(/[._]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()) : "User");
  return { name, email, avatarUrl: typeof meta.avatar_url === "string" ? meta.avatar_url : null };
};

const applyAccent = (hue: number) => {
  const root = document.documentElement;
  root.style.setProperty("--primary", `${hue} 90% 66%`);
  root.style.setProperty("--primary-glow", `${(hue + 12) % 360} 95% 75%`);
  root.style.setProperty("--accent", `${hue} 90% 66%`);
  root.style.setProperty("--ring", `${hue} 90% 66%`);
  root.style.setProperty("--sidebar-primary", `${hue} 90% 66%`);
  root.style.setProperty("--sidebar-ring", `${hue} 90% 66%`);
  root.style.setProperty(
    "--gradient-primary",
    `linear-gradient(135deg, hsl(${hue} 90% 66%), hsl(${(hue + 22) % 360} 88% 70%))`
  );
  root.style.setProperty("--shadow-glow", `0 0 40px hsl(${hue} 90% 66% / 0.35)`);
  root.style.setProperty(
    "--gradient-glow",
    `radial-gradient(60% 60% at 50% 0%, hsl(${hue} 90% 66% / 0.18), transparent 70%)`
  );
};

export const AppProvider = ({ children }: { children: ReactNode }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [recoveryPending, setRecoveryPending] = useState(false);

  const [notifications, setNotifications] = useState<AppNotification[]>(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(LS.notif) || "[]");
      if (!Array.isArray(stored)) return [];
      const valid = stored.filter((item): item is AppNotification => Boolean(item) && typeof item === "object" &&
        typeof item.id === "string" && typeof item.title === "string" && typeof item.description === "string" &&
        typeof item.read === "boolean" && typeof item.createdAt === "number" && typeof item.kind === "string");
      return retainRecentNotifications(valid);
    } catch { return []; }
  });
  const [accent, setAccentState] = useState<string>(() => {
    
    try { return localStorage.getItem(LS.accent) || "purple"; } catch { return "purple"; }
  });
  const settingsSyncReadyUserId = useRef<string | null>(null);
  useEffect(() => {
    applyAppPreferences(readAppPreferences());
  }, []);
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return;

    let active = true;
    let latestUpdate = 0;
    let unsubscribe: (() => void) | undefined;

    const applyRemoteSettings = (remote: Awaited<ReturnType<typeof loadAccountSettings>>) => {
      if (!active || !remote) return;
      if (remote.user_id !== userId) return;

      const remoteVersion = Date.parse(remote.updated_at) || 0;
      if (remoteVersion < latestUpdate) return;
      latestUpdate = remoteVersion;
      acceptRemoteAccountSettings(remote);
settingsSyncReadyUserId.current = userId;
      saveAppPreferences(remote.app_preferences);
      saveGenerationSettings(remote.generation_settings);

      applyAppPreferences(readAppPreferences());

      const validAccent = ACCENT_THEMES.some(
        (item) => item.key === remote.accent_color
      );

      if (validAccent && remote.accent_color) {
        setAccentState(remote.accent_color);
      }
      window.dispatchEvent(
  new Event("appigen:account-settings-updated")
);
    };

    const startSync = async () => {
      unsubscribe = subscribeToAccountSettings(
        userId,
        applyRemoteSettings
      );

      const remote = await loadAccountSettings(userId);

      if (!active) return;

      if (remote) {
        applyRemoteSettings(remote);
      } else {
        await saveAccountSettings(userId, {
          app_preferences: readAppPreferences(),
          generation_settings: readGenerationSettings(),
          accent_color: accent,
        });
        settingsSyncReadyUserId.current = userId;
      }
    };

    void startSync().catch((error) => {
      console.error("Account settings sync failed:", error);
      if (active) {
        toast({
          title: "Account settings could not be synced",
          description:
            error instanceof Error ? error.message : "Reconnect and try again.",
          variant: "destructive",
        });
      }
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, [session?.user?.id]);
  // Apply accent on mount + change
  useEffect(() => {
    const t = ACCENT_THEMES.find((a) => a.key === accent) ?? ACCENT_THEMES[0];
    applyAccent(t.hue);
    try { localStorage.setItem(LS.accent, accent); } catch (error) { console.warn("Could not save accent preference:", error); }
  }, [accent]);
  const updateAccent = useCallback((nextAccent: string) => {
    setAccentState(nextAccent);

    const userId = session?.user?.id;
    if (!userId || settingsSyncReadyUserId.current !== userId) return;

    void saveAccountSettings(userId, {
      app_preferences: readAppPreferences(),
      generation_settings: readGenerationSettings(),
      accent_color: nextAccent,
    }).catch((error) => {
      console.error("Could not sync accent preference:", error);
      toast({
        title: "Accent preference could not be synced",
        description:
          error instanceof Error ? error.message : "Reconnect and try again.",
        variant: "destructive",
      });
    });
  }, [session?.user?.id]);
  // Auth listener BEFORE getSession
  useEffect(() => {
    let authEventReceived = false;
    let mounted = true;
    const { data: sub } = supabase.auth.onAuthStateChange((event, newSession) => {
      authEventReceived = true;
      setSession(newSession);
      setUser(toAppUser(newSession?.user));
      setAuthReady(true);
      if (event === "PASSWORD_RECOVERY") setRecoveryPending(true);
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!mounted || authEventReceived) return;
      if (error) console.error("Could not restore the Supabase session:", error.message);
      setSession(data.session);
      setUser(toAppUser(data.session?.user));
      setAuthReady(true);
    }).catch((error: unknown) => {
      if (!mounted || authEventReceived) return;
      console.error("Could not restore the Supabase session:", error);
      setAuthReady(true);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => { localStorage.setItem(LS.notif, JSON.stringify(retainRecentNotifications(notifications))); }, [notifications]);
  useEffect(() => {
    if (!notifications.length) return;
    const oldest = notifications.reduce((min, item) => Math.min(min, item.createdAt), Number.POSITIVE_INFINITY);
    const delay = Math.max(0, oldest + NOTIFICATION_RETENTION_MS - Date.now());
    const timer = window.setTimeout(() => setNotifications((current) => retainRecentNotifications(current)), delay + 25);
    return () => window.clearTimeout(timer);
  }, [notifications]);
  const addNotification = useCallback<AppContextValue["addNotification"]>((n) => {
    const now = Date.now();
    setNotifications((prev) => retainRecentNotifications([{ ...n, id: crypto.randomUUID(), read: false, createdAt: now }, ...prev], now));
  }, []);

  const value: AppContextValue = {
    user,
    session,
    authReady,
    recoveryPending,
    clearRecoveryPending: () => setRecoveryPending(false),
    signOut: async () => { await supabase.auth.signOut(); },
    notifications,
    unreadCount: notifications.filter((n) => !n.read).length,
    addNotification,
    markAllRead: () => setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))),
    clearNotifications: () => setNotifications([]),
    accent,
 setAccent: updateAccent,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
};

export const useApp = () => {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error("useApp must be used within AppProvider");
  return ctx;
};
