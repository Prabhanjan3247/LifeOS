"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  FileText,
  Flame,
  GraduationCap,
  LayoutDashboard,
  Link2,
  LogOut,
  Menu,
  Moon,
  Plus,
  RotateCcw,
  Search,
  Settings,
  Sparkles,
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
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { cn } from "@/lib/utils";
import type { NotificationItem, UserProfile } from "@/types/lifeos";

interface AppShellProps {
  children: React.ReactNode;
  profile: UserProfile;
  isDemo: boolean;
}

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/finance", label: "FinanceOS", icon: Wallet },
  { href: "/time", label: "TimeOS", icon: CheckSquare },
  { href: "/academics", label: "AcademicOS", icon: GraduationCap, studentPriority: true },
  { href: "/career", label: "CareerOS", icon: Briefcase },
  { href: "/vault", label: "VaultOS", icon: FileText },
  { href: "/habits", label: "HabitOS", icon: Flame },
  { href: "/brain", label: "BrainOS", icon: BookOpen },
  { href: "/capture", label: "Smart Capture", icon: Sparkles },
  { href: "/ai", label: "LifeAI", icon: Bot },
  { href: "/timeline", label: "Timeline & Links", icon: Link2 },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children, profile, isDemo }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [collapsed, setCollapsed] = React.useState(false);
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const [cmdOpen, setCmdOpen] = React.useState(false);
  const [quickAddOpen, setQuickAddOpen] = React.useState(false);
  const [captureOpen, setCaptureOpen] = React.useState(false);
  const [notifOpen, setNotifOpen] = React.useState(false);
  const [notifications, setNotifications] = React.useState<NotificationItem[]>([]);

  const loadNotifications = React.useCallback(async () => {
    try {
      const res = await fetch("/api/notifications");
      const json = await res.json();
      if (json.ok) setNotifications(json.data.notifications || []);
    } catch {
      // ignore
    }
  }, []);

  React.useEffect(() => {
    void loadNotifications();
  }, [loadNotifications]);

  async function markAllRead() {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    void loadNotifications();
  }

  async function handleResetDemo() {
    const res = await fetch("/api/auth/demo", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reset: true }),
    });
    if (res.ok) {
      toast.success("Demo data reset to original sample state!");
      window.location.reload();
    }
  }

  async function handleSignOut() {
    try {
      for (const key of Object.keys(localStorage)) {
        if (key.startsWith("lifeos_pomodoro_state_")) {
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

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-14 items-center justify-between border-b border-border px-3">
          <Link href="/dashboard" className="flex items-center gap-2.5 font-semibold tracking-tight">
            <LifeOsLogo className="h-8 w-8" />
            {!collapsed && (
              <div className="flex flex-col leading-none">
                <span className="text-sm font-semibold">LifeOS</span>
                <span className="text-[10px] font-normal text-muted-foreground capitalize">
                  {profile.mode} mode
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

        <nav className="space-y-1 p-2" aria-label="Primary Navigation">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            const mutedInProf = profile.mode === "professional" && item.studentPriority;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                  active
                    ? "bg-indigo-600/10 text-indigo-600 dark:text-indigo-400"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground",
                  mutedInProf && "opacity-75"
                )}
              >
                <item.icon className="h-4 w-4 shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-border p-3 space-y-2">
        {!collapsed && (
          <div className="rounded-lg bg-muted/60 px-2.5 py-2 text-xs">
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
          "hidden shrink-0 border-r border-border bg-card transition-all duration-200 lg:block",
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
              className="flex h-9 items-center gap-2 rounded-lg border border-border bg-background px-3 text-xs text-muted-foreground hover:bg-muted sm:w-64"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search or jump...</span>
              <kbd className="ml-auto hidden rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-mono sm:inline">
                Ctrl K
              </kbd>
            </button>

            {isDemo && (
              <Badge variant="warning" className="hidden sm:inline-flex">
                Demo Mode — Sample Data
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setCaptureOpen(true)}
              className="hidden sm:inline-flex"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              Smart Capture
            </Button>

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
                <div className="absolute right-0 mt-2 w-80 rounded-xl border border-border bg-card p-3 shadow-xl z-40">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold">
                      Notifications ({unreadCount} unread)
                    </span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => void markAllRead()}
                        className="text-xs text-indigo-600 hover:underline dark:text-indigo-400"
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
                            "block rounded-lg border border-border p-2.5 text-xs hover:bg-muted/60",
                            !n.is_read && "bg-indigo-500/5 border-indigo-500/30"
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
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
            >
              <Sun className="h-4 w-4 rotate-0 scale-100 transition-all dark:-rotate-90 dark:scale-0" />
              <Moon className="absolute h-4 w-4 rotate-90 scale-0 transition-all dark:rotate-0 dark:scale-100" />
            </Button>
          </div>
        </header>

        {isDemo && (
          <div className="border-b border-amber-500/30 bg-amber-500/10 px-4 py-1.5 text-center text-xs text-amber-800 dark:text-amber-300 sm:hidden">
            Demo Mode — Viewing sample data
          </div>
        )}

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">{children}</main>
      </div>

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
        onCompleted={() => router.refresh()}
      />
    </div>
  );
}
