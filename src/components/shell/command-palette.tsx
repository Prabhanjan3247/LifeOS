"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Command } from "cmdk";
import {
  BookOpen,
  Bot,
  Briefcase,
  CheckSquare,
  FileText,
  Flame,
  GraduationCap,
  LayoutDashboard,
  Link2,
  Loader2,
  Plus,
  Search,
  Settings,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenQuickAdd: () => void;
  onOpenCapture: () => void;
}

interface SearchResult {
  id: string;
  module: string;
  title: string;
  subtitle: string;
  href: string;
}

const MODULES = [
  { label: "Dashboard", href: "/dashboard", icon: LayoutDashboard },
  { label: "FinanceOS — Expenses & Budgets", href: "/finance", icon: Wallet },
  { label: "TimeOS — Tasks, Calendar & Focus", href: "/time", icon: CheckSquare },
  { label: "AcademicOS — SGPA & Attendance", href: "/academics", icon: GraduationCap },
  { label: "CareerOS — Jobs, Skills & Portfolio", href: "/career", icon: Briefcase },
  { label: "VaultOS — Secure Documents", href: "/vault", icon: FileText },
  { label: "HabitOS — Habits & Routines", href: "/habits", icon: Flame },
  { label: "BrainOS — Notes & Knowledge RAG", href: "/brain", icon: BookOpen },
  { label: "Smart Capture — Universal Inbox", href: "/capture", icon: Sparkles },
  { label: "LifeAI — Intelligent Assistant", href: "/ai", icon: Bot },
  { label: "Cross-Module Timeline & Links", href: "/timeline", icon: Link2 },
  { label: "Settings & Preferences", href: "/settings", icon: Settings },
];

export function CommandPalette({
  open,
  onOpenChange,
  onOpenQuickAdd,
  onOpenCapture,
}: CommandPaletteProps) {
  const router = useRouter();
  const [query, setQuery] = React.useState("");
  const [settledQuery, setSettledQuery] = React.useState("");
  const [searching, setSearching] = React.useState(false);
  const [results, setResults] = React.useState<SearchResult[]>([]);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onOpenChange]);

  React.useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setSettledQuery("");
      setSearching(false);
      return;
    }

    const controller = new AbortController();
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
          signal: controller.signal,
        });
        const json = await res.json();
        if (json.ok) {
          setResults(json.data.results || []);
        }
      } catch {
        // ignore abort or transient errors
      } finally {
        setSettledQuery(trimmed);
        setSearching(false);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  function navigate(href: string) {
    onOpenChange(false);
    router.push(href);
  }

  const isLoadingQuery = Boolean(query.trim()) && (searching || query.trim() !== settledQuery);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl p-0 overflow-hidden">
        <DialogTitle className="sr-only">LifeOS Command Palette</DialogTitle>
        <Command className="w-full bg-card text-foreground">
          <div className="flex items-center border-b border-border px-3">
            <Search className="mr-2 h-4 w-4 text-muted-foreground" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search records, classes, or jump to modules..."
              className="flex h-11 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
            {isLoadingQuery && (
              <Loader2 className="ml-2 h-4 w-4 animate-spin text-muted-foreground" />
            )}
          </div>

          <Command.List className="max-h-80 overflow-y-auto p-2 space-y-2">
            {isLoadingQuery ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                Searching workspace...
              </div>
            ) : (
              <Command.Empty className="py-6 text-center text-xs text-muted-foreground">
                No matching commands or records.
              </Command.Empty>
            )}

            <Command.Group heading="Quick Actions" className="text-[11px] font-medium text-muted-foreground px-2">
              <Command.Item
                onSelect={() => {
                  onOpenChange(false);
                  onOpenQuickAdd();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-foreground aria-selected:bg-muted"
              >
                <Plus className="h-4 w-4 text-indigo-500" />
                Quick Add Transaction / Task / Event / Note
              </Command.Item>
              <Command.Item
                onSelect={() => {
                  onOpenChange(false);
                  onOpenCapture();
                }}
                className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-foreground aria-selected:bg-muted"
              >
                <Sparkles className="h-4 w-4 text-indigo-500" />
                Open Universal Smart Capture
              </Command.Item>
            </Command.Group>

            {results.length > 0 && (
              <Command.Group heading="Workspace Results" className="text-[11px] font-medium text-muted-foreground px-2">
                {results.map((r) => (
                  <Command.Item
                    key={`${r.module}-${r.id}`}
                    value={`${r.title} ${r.subtitle} ${r.module} ${query}`}
                    onSelect={() => navigate(r.href)}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-2 text-sm text-foreground aria-selected:bg-muted"
                  >
                    <div className="min-w-0">
                      <div className="font-medium truncate">{r.title}</div>
                      <div className="text-xs text-muted-foreground truncate">{r.subtitle}</div>
                    </div>
                    <span className="text-[11px] text-primary shrink-0">{r.module}</span>
                  </Command.Item>
                ))}
              </Command.Group>
            )}

            <Command.Group heading="Modules" className="text-[11px] font-medium text-muted-foreground px-2">
              {MODULES.map((m) => (
                <Command.Item
                  key={m.href}
                  onSelect={() => navigate(m.href)}
                  className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm text-foreground aria-selected:bg-muted"
                >
                  <m.icon className="h-4 w-4 text-muted-foreground" />
                  {m.label}
                </Command.Item>
              ))}
            </Command.Group>
          </Command.List>
        </Command>
      </DialogContent>
    </Dialog>
  );
}
