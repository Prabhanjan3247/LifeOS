"use client";

import * as React from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Activity,
  ArrowUpDown,
  Bot,
  Briefcase,
  Calendar,
  CheckCircle2,
  CreditCard,
  FileText,
  Flame,
  GraduationCap,
  SlidersHorizontal,
  TrendingDown,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrencyMinor, formatRelativeDate } from "@/lib/utils";
import type {
  Assessment,
  AuditLogItem,
  CalendarEvent,
  Subscription,
  TaskItem,
  UserProfile,
  VaultDocument,
} from "@/types/lifeos";

interface DashboardData {
  isDemo: boolean;
  profile: UserProfile;
  financeSummary: {
    monthKey: string;
    incomeMinor: number;
    netExpenseMinor: number;
    remainingBudgetMinor: number | null;
    budgetUtilizationPct: number | null;
    savingsRatePct: number;
  };
  accountsTotalMinor: number;
  todayTasks: TaskItem[];
  upcomingEvents: CalendarEvent[];
  upcomingAssessments: Assessment[];
  habitProgress: Array<{
    id: string;
    name: string;
    color: string;
    completedToday: boolean;
    currentStreak: number;
    consistency30Pct: number;
  }>;
  upcomingSubscriptions: Subscription[];
  recentDocuments: VaultDocument[];
  careerStats: {
    total: number;
    applied: number;
    assessment: number;
    interview: number;
    selected: number;
  };
  dailyBriefing: string[];
  activityFeed: AuditLogItem[];
  pendingApprovalsCount: number;
  entityLinksCount: number;
}

const WIDGET_LABELS: Record<string, string> = {
  ai_briefing: "AI Daily Briefing",
  finance_summary: "Finance & Budget",
  today_tasks: "Today's Tasks",
  upcoming_events: "Upcoming Events",
  academic_deadlines: "Academic Deadlines",
  habits_progress: "Habit Progress",
  subscriptions: "Upcoming Subscriptions",
  recent_documents: "Recent Documents",
  career_pipeline: "Job Application Progress",
  activity_feed: "Cross-Module Activity Feed",
};

export default function DashboardPage() {
  const [data, setData] = React.useState<DashboardData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [customizing, setCustomizing] = React.useState(false);

  const loadDashboard = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/dashboard");
      const json = await res.json();
      if (json.ok) setData(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  async function saveWidgets(widgets: string[]) {
    if (!data) return;
    setData({
      ...data,
      profile: { ...data.profile, dashboard_layout: { widgets } },
    });
    const res = await fetch("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dashboard_layout: { widgets } }),
    });
    if (res.ok) toast.success("Dashboard layout saved");
  }

  function toggleWidget(id: string) {
    if (!data) return;
    const current = data.profile.dashboard_layout?.widgets || Object.keys(WIDGET_LABELS);
    const next = current.includes(id)
      ? current.filter((w) => w !== id)
      : [...current, id];
    if (next.length === 0) return;
    void saveWidgets(next);
  }

  function moveWidget(id: string, dir: -1 | 1) {
    if (!data) return;
    const current = [...(data.profile.dashboard_layout?.widgets || Object.keys(WIDGET_LABELS))];
    const idx = current.indexOf(id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= current.length) return;
    [current[idx], current[target]] = [current[target], current[idx]];
    void saveWidgets(current);
  }

  if (loading || !data) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
          <Skeleton className="h-28" />
        </div>
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
          <Skeleton className="h-56" />
        </div>
      </div>
    );
  }

  const currency = data.profile.currency || "INR";
  const locale = data.profile.locale || "en-IN";
  const activeWidgets = data.profile.dashboard_layout?.widgets || Object.keys(WIDGET_LABELS);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            Good day, {data.profile.full_name || "Explorer"}
          </h1>
          <p className="text-xs text-muted-foreground">
            Real-time overview across FinanceOS, TimeOS, AcademicOS, CareerOS, VaultOS &amp; HabitOS
            • {data.entityLinksCount} cross-module link(s)
          </p>
        </div>

        <div className="flex items-center gap-2">
          {data.pendingApprovalsCount > 0 && (
            <Button size="sm" variant="outline" asChild>
              <Link href="/capture">
                {data.pendingApprovalsCount} Pending Approval(s)
              </Link>
            </Button>
          )}
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCustomizing((c) => !c)}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            Customize Widgets
          </Button>
        </div>
      </div>

      {customizing && (
        <Card className="border-indigo-500/40 bg-indigo-500/5">
          <CardHeader className="pb-2">
            <CardTitle>Customize Dashboard Widgets</CardTitle>
            <CardDescription>Toggle visibility or reorder widgets on your Bento grid.</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {Object.entries(WIDGET_LABELS).map(([id, label]) => {
              const enabled = activeWidgets.includes(id);
              return (
                <div
                  key={id}
                  className="flex items-center justify-between rounded-lg border border-border bg-card px-3 py-2 text-xs"
                >
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={() => toggleWidget(id)}
                      className="rounded border-border"
                    />
                    <span className="font-medium">{label}</span>
                  </label>
                  {enabled && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        aria-label={`Move ${label} earlier`}
                        onClick={() => moveWidget(id, -1)}
                        className="rounded px-1 text-muted-foreground hover:bg-muted"
                      >
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Top KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Monthly Income</CardTitle>
            <TrendingUp className="h-4 w-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrencyMinor(data.financeSummary.incomeMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Savings rate: {data.financeSummary.savingsRatePct}%
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Monthly Expenditure</CardTitle>
            <TrendingDown className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {formatCurrencyMinor(data.financeSummary.netExpenseMinor, currency, locale)}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Net balances: {formatCurrencyMinor(data.accountsTotalMinor, currency, locale)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Remaining Budget</CardTitle>
            <Wallet className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {data.financeSummary.remainingBudgetMinor !== null
                ? formatCurrencyMinor(data.financeSummary.remainingBudgetMinor, currency, locale)
                : "Not set"}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {data.financeSummary.budgetUtilizationPct !== null
                ? `${data.financeSummary.budgetUtilizationPct}% utilized`
                : "Configure in FinanceOS"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Today&apos;s Focus</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-indigo-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{data.todayTasks.length} Tasks</div>
            <p className="text-xs text-muted-foreground mt-1">
              {data.upcomingEvents.length} upcoming event(s)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Customizable Bento Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {activeWidgets.map((widgetId) => {
          if (widgetId === "ai_briefing") {
            return (
              <Card key={widgetId} className="lg:col-span-2 border-indigo-500/25">
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-indigo-500" />
                    <CardTitle>Daily Briefing</CardTitle>
                  </div>
                  <Link href="/ai" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    Open LifeAI
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.dailyBriefing.map((line, i) => (
                    <div
                      key={i}
                      className="rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-foreground"
                    >
                      {line}
                    </div>
                  ))}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "finance_summary") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Wallet className="h-4 w-4 text-emerald-500" />
                    <CardTitle>Finance Snapshot</CardTitle>
                  </div>
                  <Link href="/finance" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    FinanceOS
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2 text-xs">
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Month</span>
                    <span className="font-mono font-medium">{data.financeSummary.monthKey}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Income</span>
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      {formatCurrencyMinor(data.financeSummary.incomeMinor, currency, locale)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Net Spend</span>
                    <span className="font-medium">
                      {formatCurrencyMinor(data.financeSummary.netExpenseMinor, currency, locale)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Total Account Balances</span>
                    <span className="font-semibold">
                      {formatCurrencyMinor(data.accountsTotalMinor, currency, locale)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "today_tasks") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="h-4 w-4 text-indigo-500" />
                    <CardTitle>Today&apos;s Tasks</CardTitle>
                  </div>
                  <Link href="/time" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    TimeOS
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.todayTasks.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No pending tasks.</p>
                  ) : (
                    data.todayTasks.map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium">{t.title}</span>
                        <Badge variant={t.priority === "urgent" ? "destructive" : "secondary"}>
                          {t.priority}
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "upcoming_events") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-sky-500" />
                    <CardTitle>Upcoming Events</CardTitle>
                  </div>
                  <Link href="/time" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    Calendar
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.upcomingEvents.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No upcoming events.</p>
                  ) : (
                    data.upcomingEvents.map((ev) => (
                      <div key={ev.id} className="rounded-lg border border-border p-2 text-xs">
                        <div className="font-medium">{ev.title}</div>
                        <div className="text-muted-foreground">
                          {formatRelativeDate(ev.start_at)} • {ev.category}
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "academic_deadlines") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <GraduationCap className="h-4 w-4 text-blue-500" />
                    <CardTitle>Academic Deadlines</CardTitle>
                  </div>
                  <Link href="/academics" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    AcademicOS
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.upcomingAssessments.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No upcoming exams or assessments.</p>
                  ) : (
                    data.upcomingAssessments.map((a) => (
                      <div key={a.id} className="flex items-center justify-between text-xs">
                        <div>
                          <div className="font-medium">{a.title}</div>
                          <div className="text-muted-foreground uppercase text-[10px]">
                            {a.kind} • {a.weight_pct}% weight
                          </div>
                        </div>
                        <Badge variant="outline">
                          {a.due_at ? formatRelativeDate(a.due_at) : "Scheduled"}
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "habits_progress") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Flame className="h-4 w-4 text-amber-500" />
                    <CardTitle>Habit Progress</CardTitle>
                  </div>
                  <Link href="/habits" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    HabitOS
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  {data.habitProgress.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No habits tracked yet.</p>
                  ) : (
                    data.habitProgress.map((h) => (
                      <div key={h.id} className="flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: h.color }}
                          />
                          <span className="font-medium">{h.name}</span>
                        </div>
                        <Badge variant={h.completedToday ? "success" : "secondary"}>
                          {h.currentStreak}d streak • {h.consistency30Pct}%
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "subscriptions") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CreditCard className="h-4 w-4 text-pink-500" />
                    <CardTitle>Upcoming Subscriptions</CardTitle>
                  </div>
                  <Link href="/finance" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    Manage
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.upcomingSubscriptions.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No active subscriptions.</p>
                  ) : (
                    data.upcomingSubscriptions.map((sub) => (
                      <div key={sub.id} className="flex items-center justify-between text-xs">
                        <div>
                          <div className="font-medium">{sub.name}</div>
                          <div className="text-muted-foreground">
                            Renews {sub.next_renewal_date}
                          </div>
                        </div>
                        <span className="font-mono font-medium">
                          {formatCurrencyMinor(sub.amount_minor, sub.currency, locale)}
                        </span>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "recent_documents") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-cyan-500" />
                    <CardTitle>Recent Documents</CardTitle>
                  </div>
                  <Link href="/vault" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    VaultOS
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.recentDocuments.length === 0 ? (
                    <p className="text-xs text-muted-foreground">Vault is empty.</p>
                  ) : (
                    data.recentDocuments.map((doc) => (
                      <div key={doc.id} className="flex items-center justify-between gap-2 text-xs">
                        <span className="truncate font-medium">{doc.title}</span>
                        <Badge variant="secondary">{doc.category}</Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "career_pipeline") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Briefcase className="h-4 w-4 text-violet-500" />
                    <CardTitle>Career Pipeline</CardTitle>
                  </div>
                  <Link href="/career" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    CareerOS
                  </Link>
                </CardHeader>
                <CardContent className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-lg bg-muted/60 p-2.5">
                    <div className="text-muted-foreground">Total Tracked</div>
                    <div className="text-lg font-bold">{data.careerStats.total}</div>
                  </div>
                  <div className="rounded-lg bg-muted/60 p-2.5">
                    <div className="text-muted-foreground">Interviews</div>
                    <div className="text-lg font-bold text-indigo-600 dark:text-indigo-400">
                      {data.careerStats.interview}
                    </div>
                  </div>
                  <div className="rounded-lg bg-muted/60 p-2.5">
                    <div className="text-muted-foreground">Assessments</div>
                    <div className="text-lg font-bold">{data.careerStats.assessment}</div>
                  </div>
                  <div className="rounded-lg bg-muted/60 p-2.5">
                    <div className="text-muted-foreground">Selected</div>
                    <div className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                      {data.careerStats.selected}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          }

          if (widgetId === "activity_feed") {
            return (
              <Card key={widgetId}>
                <CardHeader className="flex-row items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Activity className="h-4 w-4 text-indigo-500" />
                    <CardTitle>Activity Feed</CardTitle>
                  </div>
                  <Link href="/timeline" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                    Timeline
                  </Link>
                </CardHeader>
                <CardContent className="space-y-2">
                  {data.activityFeed.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
                  ) : (
                    data.activityFeed.slice(0, 5).map((log) => (
                      <div key={log.id} className="flex items-center justify-between text-xs">
                        <span className="truncate font-mono text-[11px]">{log.action}</span>
                        <Badge variant="outline" className="text-[10px]">
                          {log.actor}
                        </Badge>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            );
          }

          return null;
        })}
      </div>
    </div>
  );
}
