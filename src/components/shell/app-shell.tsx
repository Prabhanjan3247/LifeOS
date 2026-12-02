"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Activity,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Flame,
  GraduationCap,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sun,
  Wallet,
  X,
} from "lucide-react";
import { CommandPalette } from "@/components/shell/command-palette";
import { QuickAddModal } from "@/components/shell/quick-add-modal";
import { SmartCaptureModal } from "@/components/shell/smart-capture-modal";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LifeOsLogo } from "@/components/ui/logo";
import { useAppearance } from "@/components/theme-provider";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { flushOfflineQueue, loadOfflineQueue } from "@/lib/pwa/offline-queue";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { cn } from "@/lib/utils";
import type { NotificationItem, UserProfile } from "@/types/lifeos";

interface AppShellProps {
  children: React.ReactNode;
  profile: UserProfile;
  isDemo: boolean;
}

interface NavItemConfig {
  id: string;
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  alwaysVisible?: boolean;
  accentClass?: string;
}

interface NavGroup {
  id: string;
  title: string;
  items: NavItemConfig[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: "main",
    title: "MAIN",
    items: [
      { id: "dashboard", href: "/dashboard", label: "Today", icon: LayoutDashboard, alwaysVisible: true },
      { id: "ai", href: "/ai", label: "LifeAI", icon: Bot },
      { id: "inbox", href: "/capture", label: "Inbox", icon: Inbox, alwaysVisible: true, accentClass: "text-amber-500" },
    ],
  },
  {
    id: "manage",
    title: "MANAGE",
    items: [
      { id: "finance", href: "/finance", label: "Finance", icon: Wallet, accentClass: "text-[#10B981]" },
      { id: "time", href: "/time", label: "Calendar & Tasks", icon: CalendarDays, accentClass: "text-[#0EA5E9]" },
      { id: "academics", href: "/academics", label: "Academics", icon: GraduationCap, accentClass: "text-[#F59E0B]" },
      { id: "career", href: "/career", label: "Career", icon: Briefcase, accentClass: "text-[#8B5CF6]" },
    ],
  },
  {
    id: "personal",
    title: "PERSONAL",
    items: [
      { id: "vault", href: "/vault", label: "Documents", icon: FileText, accentClass: "text-[#64748B]" },
      { id: "habits", href: "/habits", label: "Habits", icon: Flame, accentClass: "text-[#EC4899]" },
      { id: "brain", href: "/brain", label: "Notes", icon: BookOpen, accentClass: "text-[#14B8A6]" },
    ],
  },
  {
    id: "system",
    title: "SYSTEM",
    items: [
      { id: "timeline", href: "/timeline", label: "Activity", icon: Activity, accentClass: "text-[#0EA5E9]" },
      { id: "settings", href: "/settings", label: "Settings", icon: Settings, alwaysVisible: true },
    ],
  },
];

export function AppShell({ children, profile, isDemo }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { setTheme } = useTheme();
  const { appearance, setAppearance } = useAppearance();
  const [collapsed, setCollapsed] = React.useState(appearance.sidebarCollapsed);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [collapsedGroups, setCollapsedGroups] = React.useState<Record<string, boolean>>({});
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [quickAddOpen, setQuickAddOpen] = React.useState(false);
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [notifications, setNotifications] = React.useState<NotificationItem[]>([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = React.useState(0);
  const [isOnline, setIsOnline] = React.useState(true);
  const [queuedOfflineCount, setQueuedOfflineCount] = React.useState(0);
  const [syncingOffline, setSyncingOffline] = React.useState(false);

  // Sync saved theme/appearance preference across sessions when present
  React.useEffect(() => {
    if (profile.appearance_preferences) {
      setAppearance(profile.appearance_preferences, false);
      if (profile.appearance_preferences.sidebarCollapsed !== undefined) {
        setCollapsed(profile.appearance_preferences.sidebarCollapsed);
      }
    } else if (profile.theme_preference) {
      setAppearance({ mode: profile.theme_preference }, false);
      setTheme(profile.theme_preference);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.theme_preference, profile.appearance_preferences]);

  React.useEffect(() => {
    setCollapsed(appearance.sidebarCollapsed);
  }, [appearance.sidebarCollapsed]);

  const loadShellBadges = React.useCallback(async () => {
    try {
      const [notifRes, appRes] = await Promise.all([
        fetch("/api/notifications"),
        fetch("/api/approvals"),
      ]);
      const notifJson = await notifRes.json();
      if (notifJson.ok) setNotifications(notifJson.data.notifications || []);
      const appJson = await appRes.json();
      if (appJson.ok) {
        const list = (appJson.data.approvals || []) as Array<{ status: string }>;
        setPendingApprovalsCount(list.filter((a) => a.status === "pending").length);
      }
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    void loadShellBadges();
  }, [loadShellBadges, pathname]);

  React.useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    setQueuedOfflineCount(loadOfflineQueue().length);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
    const handleOnline = async () => {
      setIsOnline(true);
      const pending = loadOfflineQueue().length;
      if (pending > 0) {
        setSyncingOffline(true);
        const res = await flushOfflineQueue();
        setSyncingOffline(false);
        setQueuedOfflineCount(res.remaining);
        if (res.synced > 0) {
          toast.success(`Synced ${res.synced} queued offline draft(s).`);
          window.dispatchEvent(new Event("lifeos:data-updated"));
          router.refresh();
        }
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
      setQueuedOfflineCount(loadOfflineQueue().length);
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [router]);

  async function markAllRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    void loadShellBadges();
  }

  async function handleToggleTheme() {
    const isCurrentlyDark =
      typeof document !== "undefined" && document.documentElement.classList.contains("dark");
    const next = isCurrentlyDark ? "light" : "dark";
    setTheme(next);
    setAppearance({ mode: next, scheduledSwitch: { ...appearance.scheduledSwitch, enabled: false } }, true);
  }

  async function handleResetDemo() {
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset: true }),
    });
    if (res.ok) {
      toast.success("Demo workspace reset to initial sample state.");
      window.location.reload();
    }
  }

  async function handleSignOut() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("lifeos_pomodoro_state_") || key.startsWith("lifeos_offline_queue")) {
          localStorage.removeItem(key);
        }
      }
    } catch {
      // ignore
    }
    await fetch("/api/auth/demo", { method: "DELETE" }).catch(() => undefined);
    if (!isDemo && isSupabaseConfigured()) {
      const sb = createSupabaseBrowserClient();
      await sb.auth.signOut();
    }
    router.push("/login");
    router.refresh();
  }

  const enabledModulesSet = React.useMemo(
    () =>
      profile.enabled_modules && profile.enabled_modules.length > 0
        ? new Set(profile.enabled_modules)
        : null,
    [profile.enabled_modules]
  );

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between overflow-y-auto">
      <div>
        <div className="flex h-14 items-center justify-between border-b border-border px-3.5">
          <Link href="/dashboard" className="flex items-center gap-2.5 font-semibold">
            <LifeOsLogo className="h-7 w-7 shrink-0" />
            {!collapsed && (
              <div className="flex flex-col leading-none">
                <span className="text-sm font-semibold">LifeOS</span>
                <span className="text-[10px] font-normal text-muted-foreground capitalize">
                  {profile.mode}
                </span>
              </div>
            )}
          </Link>
          <button
            type="button"
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded-md p-1 text-muted-foreground hover:bg-muted lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>
        </div>

        <nav className="space-y-4 p-2.5" aria-label="Primary Navigation">
          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter(
              (item) =>
                item.alwaysVisible || !enabledModulesSet || enabledModulesSet.has(item.id)
            );
            if (visibleItems.length === 0) return null;
            const isGroupCollapsed = Boolean(collapsedGroups[group.id]);

            return (
              <div key={group.id} className="space-y-1">
                {!collapsed && appearance.sidebarLabels && (
                  <button
                    type="button"
                    onClick={() =>
                      setCollapsedGroups((prev) => ({
                        ...prev,
                        [group.id]: !prev[group.id],
                      }))
                    }
                    className="flex w-full items-center justify-between px-2 py-1 text-[10px] font-semibold tracking-wider text-muted-foreground hover:text-foreground"
                  >
                    <span>{group.title}</span>
                    {isGroupCollapsed ? (
                      <ChevronRight className="h-3 w-3" />
                    ) : (
                      <ChevronDown className="h-3 w-3" />
                    )}
                  </button>
                )}

                {(!isGroupCollapsed || collapsed) &&
                  visibleItems.map((item) => {
                    const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMobileOpen(false)}
                        className={cn(
                          "flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-sm font-medium transition-colors",
                          active
                            ? "bg-primary/10 text-primary"
                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                        )}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <item.icon
                            className={cn(
                              "h-4 w-4 shrink-0",
                              active ? "text-primary" : item.accentClass
                            )}
                          />
                          {!collapsed && appearance.sidebarLabels && (
                            <span className="truncate">{item.label}</span>
                          )}
                        </div>
                        {!collapsed && item.id === "inbox" && pendingApprovalsCount > 0 && (
                          <Badge variant="warning" className="h-5 px-1.5 text-[10px]">
                            {pendingApprovalsCount}
                          </Badge>
                        )}
                      </Link>
                    );
                  })}
              </div>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border p-3 space-y-2">
        {!collapsed && (
          <div className="rounded-xl bg-muted/60 px-2.5 py-2 text-xs">
            <div className="font-medium truncate">{profile.full_name || profile.email}</div>
            <div className="text-[11px] text-muted-foreground truncate">
              {profile.currency} • {profile.timezone}
            </div>
          </div>
        )}
        {isDemo && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleResetDemo()}
            className="w-full justify-start text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
            {!collapsed && <span>Reset Demo Data</span>}
          </Button>
        )}
        <Button
          variant="ghost"
          size="sm"
          onClick={() => void handleSignOut()}
          className="w-full justify-start text-muted-foreground hover:text-foreground"
        >
          <LogOut className="h-4 w-4 shrink-0" />
          {!collapsed && <span>{isDemo ? "Exit Demo" : "Sign out"}</span>}
        </Button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-background">
      <aside
        className={cn(
          "hidden shrink-0 border-r border-border bg-[var(--sidebar)] transition-all duration-200 lg:block",
          collapsed ? "w-16" : "w-60"
        )}
      >
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileOpen(false)} />
          <aside className="relative z-10 w-64 border-r border-border bg-card">
            <button
              type="button"
              aria-label="Close menu"
              onClick={() => setMobileOpen(false)}
              className="absolute right-3 top-3 rounded-md p-1 text-muted-foreground hover:bg-muted"
            >
              <X className="h-4 w-4" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col overflow-x-hidden">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-border bg-card/90 px-4 backdrop-blur-md">
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-1.5 text-muted-foreground hover:bg-muted lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <button
              type="button"
              onClick={() => setCmdOpen(true)}
              className="flex h-9 items-center gap-2 rounded-xl border border-border bg-background px-3 text-xs text-muted-foreground hover:bg-muted sm:w-64"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search anything...</span>
              <kbd className="ml-auto hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-mono sm:inline">
                Ctrl K
              </kbd>
            </button>

            {isDemo && (
              <Badge variant="warning" className="hidden sm:inline-flex">
                Demo Mode — Sample Data
              </Badge>
            )}
            {!isOnline && (
              <Badge variant="destructive" className="text-[10px]">
                Offline{queuedOfflineCount > 0 ? ` (${queuedOfflineCount} queued)` : ""}
              </Badge>
            )}
            {isOnline && syncingOffline && (
              <Badge variant="secondary" className="text-[10px]">
                Syncing offline drafts...
              </Badge>
            )}
            {isOnline && !syncingOffline && queuedOfflineCount > 0 && (
              <Badge variant="warning" className="text-[10px]">
                {queuedOfflineCount} draft(s) queued for sync
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setQuickAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Quick Add</span>
            </Button>

            <div className="relative">
              <Button
                variant="ghost"
                size="icon"
                aria-label="Notifications"
                onClick={() => setNotifOpen((o) => !o)}
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute right-1.5 top-1.5 flex h-2 w-2 rounded-full bg-red-500" />
                )}
              </Button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-border bg-card p-3 shadow-xl z-40">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllRead()}
                        className="text-xs text-primary hover:underline"
                      >
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="py-4 text-center text-xs text-muted-foreground">All caught up.</p>
                    ) : (
                      notifications.map((n) => (
                        <Link
                          key={n.id}
                          href={n.action_url || "/dashboard"}
                          onClick={() => setNotifOpen(false)}
                          className={cn(
                            "block rounded-xl border border-border p-2.5 text-xs hover:bg-muted/60",
                            !n.is_read && "bg-primary/5 border-primary/30"
                          )}
                        >
                          <div className="font-medium text-foreground">{n.title}</div>
                          <div className="mt-0.5 text-muted-foreground">{n.body}</div>
                        </Link>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <Button
              variant="ghost"
              size="icon"
              aria-label="Toggle theme"
              onClick={() => void handleToggleTheme()}
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>
          </div>
        </header>

        {isDemo && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1 text-center text-xs text-amber-800 dark:text-amber-300 sm:hidden">
            Demo Mode — Viewing sample data
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 pb-24 sm:p-6 lg:pb-6">{children}</main>
      </div>

      {/* Compact Mobile Bottom Bar: Today, Calendar, LifeAI, Inbox and More */}
      <nav
        aria-label="Mobile Bottom Navigation"
        className="fixed bottom-0 inset-x-0 z-40 flex h-16 items-center justify-around border-t border-border bg-card/95 px-2 backdrop-blur-md lg:hidden"
      >
        <Link
          href="/dashboard"
          className={cn(
            "flex flex-col items-center gap-0.5 text-[11px] font-medium",
            pathname === "/dashboard" ? "text-primary" : "text-muted-foreground"
          )}
        >
          <LayoutDashboard className="h-4 w-4" />
          <span>Today</span>
        </Link>
        <Link
          href="/time"
          className={cn(
            "flex flex-col items-center gap-0.5 text-[11px] font-medium",
            pathname === "/time" ? "text-primary" : "text-muted-foreground"
          )}
        >
          <CalendarDays className="h-4 w-4" />
          <span>Calendar</span>
        </Link>
        <Link
          href="/ai"
          className={cn(
            "flex flex-col items-center gap-0.5 text-[11px] font-medium",
            pathname === "/ai" ? "text-primary" : "text-muted-foreground"
          )}
        >
          <Bot className="h-4 w-4" />
          <span>LifeAI</span>
        </Link>
        <Link
          href="/capture"
          className={cn(
            "relative flex flex-col items-center gap-0.5 text-[11px] font-medium",
            pathname === "/capture" ? "text-primary" : "text-muted-foreground"
          )}
        >
          <Inbox className="h-4 w-4" />
          <span>Inbox</span>
          {pendingApprovalsCount > 0 && (
            <span className="absolute -right-2 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold text-white">
              {pendingApprovalsCount}
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="flex flex-col items-center gap-0.5 text-[11px] font-medium text-muted-foreground"
        >
          <Menu className="h-4 w-4" />
          <span>More</span>
        </button>
      </nav>

      <CommandPalette
        open={cmdOpen}
        onOpenChange={setCmdOpen}
        onOpenQuickAdd={() => setQuickAddOpen(true)}
        onOpenCapture={() => setCaptureOpen(true)}
      />
      <QuickAddModal
        open={quickAddOpen}
        onOpenChange={setQuickAddOpen}
        onCreated={() => router.refresh()}
      />
      <SmartCaptureModal
        open={captureOpen}
        onOpenChange={setCaptureOpen}
        onCompleted={() => {
          void loadShellBadges();
          router.refresh();
        }}
      />
    </div>
  );
}
