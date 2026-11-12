import { useState } from "react";
import {
  LayoutDashboard,
  AppWindow,
  LayoutTemplate,
  KeyRound,
  Sparkles,
  ChevronLeft,
  Settings,
  Palette,
  LoaderCircle,
  Server,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { ACCENT_THEMES, useApp } from "./AppContext";
import { ProfileMenu } from "./ProfileMenu";

export type ViewKey =
  | "studio"
  | "dashboard"
  | "apps"
  | "templates"
  | "api"
  | "backend"
  | "pricing";

const navItems: { key: ViewKey; icon: LucideIcon; label: string }[] = [
  { key: "studio", icon: Sparkles, label: "Studio" },
  { key: "dashboard", icon: LayoutDashboard, label: "Dashboard" },
  { key: "apps", icon: AppWindow, label: "My Apps" },
  { key: "templates", icon: LayoutTemplate, label: "Templates" },
  { key: "api", icon: KeyRound, label: "API Settings" },
  { key: "backend", icon: Server, label: "Backend & Deploy" },
];

interface SidebarProps {
  active: ViewKey;
  onChange: (v: ViewKey) => void;
  onOpenSettings: () => void;
  onOpenSignIn: () => void;
  onOpenPricing: () => void;
  isBuilding: boolean;
  progressStage: string;
  /** Desktop: user-controlled pinned/expanded state (in-flow). */
  pinned: boolean;
  onPinnedChange: (pinned: boolean) => void;
  /** Desktop: temporary hover reveal (overlay, does not change pinned state). */
  peek: boolean;
  onPeekChange: (peek: boolean) => void;
  onPeekEnter?: () => void;
  onPeekScheduleClose?: () => void;
  /** Mobile: responsive drawer state. */
  mobileOpen: boolean;
  onMobileOpenChange: (open: boolean) => void;
}

export const Sidebar = ({ active, onChange, onOpenSettings, onOpenSignIn, onOpenPricing, isBuilding, progressStage, pinned, onPinnedChange, peek, onPeekChange, onPeekEnter, onPeekScheduleClose, mobileOpen, onMobileOpenChange }: SidebarProps) => {
  const { accent, setAccent } = useApp();

  const handleNav = (v: ViewKey, mobile: boolean) => {
    onChange(v);
    if (mobile) onMobileOpenChange(false);
  };

  const desktopExpanded = pinned || peek;
  const desktopOverlayPeek = !pinned && peek;

  const SidebarBody = ({ mobile }: { mobile: boolean }) => {
    const expanded = mobile ? true : desktopExpanded;
    const compact = !mobile && !expanded;
    const closeMobile = () => onMobileOpenChange(false);
    return (
      <>
        <div className="flex h-16 items-center gap-2.5 px-4">
          <button
            onClick={() => handleNav("studio", mobile)}
            className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-primary shadow-glow"
            aria-label="Open Studio"
          >
            <Sparkles className="h-4 w-4 text-primary-foreground" strokeWidth={2.5} />
          </button>
          {expanded && (
            <span className="font-display text-lg font-bold tracking-tight text-foreground animate-fade-in">
              AppiGen
            </span>
          )}
          {mobile ? (
            <button
              onClick={closeMobile}
              aria-label="Close sidebar"
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-smooth hover:bg-sidebar-accent/60 hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          ) : pinned ? (
            <button
              onClick={() => onPinnedChange(false)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar ([)"
              className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground transition-smooth hover:bg-sidebar-accent/60 hover:text-foreground"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        <nav className="flex-1 px-3 py-4">
          <ul className="space-y-1">
            {navItems.map((item) => {
              const isActive = active === item.key;
              return (
                <li key={item.key}>
                  <button
                    onClick={() => handleNav(item.key, mobile)}
                    className={cn(
                      "group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-smooth",
                      isActive
                        ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-soft"
                        : "text-sidebar-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
                    )}
                    title={compact ? item.label : undefined}
                  >
                    <item.icon
                      className={cn(
                        "h-[18px] w-[18px] shrink-0",
                        isActive && "text-primary"
                      )}
                    />
                    {expanded && <span className="truncate">{item.label}</span>}
                    {isActive && expanded && (
                      <span className="ml-auto h-1.5 w-1.5 rounded-full bg-primary shadow-glow" />
                    )}
                  </button>
                </li>
              );
            })}
          </ul>
          {isBuilding && (
            <div
              role="status"
              aria-live="polite"
              aria-label={`Build progress: ${progressStage}`}
              title={`Build progress: ${progressStage}`}
              className={cn(
                "mt-4 rounded-xl border border-primary/20 bg-primary/[0.07] text-sidebar-foreground shadow-soft",
                compact ? "flex justify-center p-2.5" : "p-3"
              )}
            >
              <div className={cn("flex items-center gap-2", compact && "justify-center")}>
                <LoaderCircle className="h-4 w-4 shrink-0 animate-spin text-primary" />
                {expanded && <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Building your app</span>}
              </div>
              {expanded && <p className="mt-2 truncate text-xs font-semibold text-foreground">{progressStage}</p>}
            </div>
          )}
        </nav>

        {expanded && (
          <div className="px-4 pb-3">
            <div className="mb-2 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              <Palette className="h-3 w-3" /> Accent
            </div>
            <div className="flex items-center gap-2">
              {ACCENT_THEMES.map((t) => (
                <button
                  key={t.key}
                  onClick={() => setAccent(t.key)}
                  title={t.label}
                  aria-label={`Use ${t.label} accent`}
                  className={cn(
                    "h-6 w-6 rounded-full border-2 transition-smooth",
                    accent === t.key ? "border-foreground shadow-glow scale-110" : "border-transparent hover:scale-110"
                  )}
                  style={{ background: `hsl(${t.hue} 90% 66%)` }}
                />
              ))}
            </div>
          </div>
        )}

        <div className="space-y-1.5 border-t border-sidebar-border p-3">
          <div className={cn("flex items-center gap-2", compact && "justify-center")}>
            <ProfileMenu onOpenSignIn={onOpenSignIn} onOpenSettings={onOpenSettings} onOpenPricing={onOpenPricing} compact={compact} />
          </div>
          <button onClick={onOpenSettings} className="flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-sidebar-foreground transition-smooth hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground" title={compact ? "Settings" : undefined}>
            <Settings className="h-[18px] w-[18px]" />
            {expanded && <span>Settings</span>}
          </button>
        </div>

        {!mobile && (
          <button
            onClick={() => onPinnedChange(!pinned)}
            aria-label={pinned ? "Collapse sidebar" : "Pin sidebar open"}
            title={pinned ? "Collapse sidebar ([)" : "Pin sidebar ([)"}
            className="absolute -right-3 top-20 z-10 flex h-6 w-6 items-center justify-center rounded-full border border-border bg-surface-elevated text-muted-foreground shadow-soft transition-smooth hover:text-primary"
          >
            <ChevronLeft
              className={cn("h-3.5 w-3.5 transition-transform", !pinned && "rotate-180")}
            />
          </button>
        )}
      </>
    );
  };

  return (
    <>
      {/* Mobile drawer */}
      {mobileOpen && (
        <div
          onClick={() => onMobileOpenChange(false)}
          className="fixed inset-0 z-40 bg-background/70 backdrop-blur-sm md:hidden animate-fade-in"
          aria-hidden="true"
        />
      )}
      <aside
        aria-label="Workspace navigation"
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex h-full w-64 flex-col border-r border-sidebar-border bg-sidebar shadow-elevated transition-transform duration-300 ease-out md:hidden",
          mobileOpen ? "translate-x-0" : "-translate-x-full pointer-events-none",
        )}
      >
        <SidebarBody mobile />
      </aside>

      {/* Desktop sidebar (user-controlled, no auto hide/collapse based on project/build/message state) */}
      <aside
        aria-label="Workspace navigation"
        onMouseEnter={() => { if (!pinned) { if (onPeekEnter) onPeekEnter(); else onPeekChange(true); } }}
        onMouseLeave={() => { if (!pinned) { if (onPeekScheduleClose) onPeekScheduleClose(); else onPeekChange(false); } }}
        className={cn(
          "hidden md:flex h-full flex-col border-r border-sidebar-border bg-sidebar transition-all duration-200 ease-out",
          desktopOverlayPeek
            ? "fixed inset-y-0 left-0 z-50 w-60 shadow-elevated"
            : "relative z-30 shrink-0",
          !desktopOverlayPeek && (pinned ? "w-60" : "w-[72px]"),
        )}
      >
        <SidebarBody mobile={false} />
      </aside>
    </>
  );
};
