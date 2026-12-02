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
  Wallet,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  computeTimetableInsights,
  extractFacultyFromEventDescription,
} from "@/components/academics/timetable-insights";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrencyMinor, formatRelativeDate, formatTimeInTz } from "@/lib/utils";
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
    scheduledIncomeMinor: number;
    netExpenseMinor: number;
    remainingBudgetMinor: number | null;
    budgetUtilizationPct: number | null;
    savingsRatePct: number | null;
  };
  dailySeries: Array<{ day: string; expenseMinor: number; incomeMinor: number }>;
  accountsTotalMinor: number;
  projectedBalanceMinor: number;
  todayTasks: TaskItem[];
  overdueTasks: TaskItem[];
  dueTodayTasks: TaskItem[];
  upcomingTasks: TaskItem[];
  upcomingEvents: CalendarEvent[];
  allCalendarEvents?: CalendarEvent[];
  attendanceWarnings?: Array<{
    courseId: string;
    code: string;
    title: string;
    percentage: number | null;
    present: number;
    conducted: number;
    minRequiredPct: number;
    classesNeededToRecover: number;
  }>;
  upcomingAssessments: Array<Assessment & { courseCode?: string; courseTitle?: string }>;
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
  activityFeed: Array<AuditLogItem & { humanDescription?: string; href?: string }>;
  connectedRecords?: Array<{
    id: string;
    source_type: string;
    sourceLabel: string;
    sourceHref: string;
    target_type: string;
    targetLabel: string;
    targetHref: string;
    relationship: string;
  }>;
  pendingApprovalsCount: number;
  entityLinksCount: number;
}

const WIDGET_LABELS: Record<string, string> = {
  ai_briefing: "Daily Briefing",
  today_classes: "Today's Classes & Free Periods",
  spending_trend: "Spending Trend Chart",
  finance_summary: "Finance Snapshot",
  today_tasks: "Pending Tasks (Overdue / Today / Upcoming)",
  upcoming_events: "Upcoming Events",
  academic_deadlines: "Academic Deadlines",
  habits_progress: "Habit Progress",
  subscriptions: "Upcoming Subscriptions",
  recent_documents: "Recent Documents",
  career_pipeline: "Job Application Progress",
  activity_feed: "Recent Activity & Connected Records",
};

const STUDENT_PRESET_WIDGETS = [
  "ai_briefing",
  "today_classes",
  "today_tasks",
  "academic_deadlines",
  "finance_summary",
  "spending_trend",
  "habits_progress",
  "upcoming_events",
  "career_pipeline",
];

const PROFESSIONAL_PRESET_WIDGETS = [
  "ai_briefing",
  "today_tasks",
  "upcoming_events",
  "finance_summary",
  "spending_trend",
  "subscriptions",
  "habits_progress",
  "career_pipeline",
  "recent_documents",
];

export default function DashboardPage() {
  const [data, setData] = React.useState<DashboardData | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [customizing, setCustomizing] = React.useState(false);

  const loadDashboard = React.useCallback(async () => {
    try {
      const res = await fetch("/api/dashboard", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) setData(json.data);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadDashboard();
    const onUpdated = () => void loadDashboard();
    window.addEventListener("lifeos:data-updated", onUpdated);
    return () => window.removeEventListener("lifeos:data-updated", onUpdated);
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

  async function handleCompleteTask(taskId: string) {
    const res = await fetch("/api/time", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind: "update_task", id: taskId, status: "done" }),
    });
    if (res.ok) {
      toast.success("Task completed!");
      void loadDashboard();
    }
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
  const timezone = data.profile.timezone || "Asia/Kolkata";
  const isProfessionalMode = data.profile.mode === "professional";
  const rawWidgets = data.profile.dashboard_layout?.widgets || Object.keys(WIDGET_LABELS);
  const activeWidgets = isProfessionalMode
    ? rawWidgets.filter((w) => w !== "today_classes" && w !== "academic_deadlines")
    : rawWidgets.includes("today_classes")
      ? rawWidgets
      : ["ai_briefing", "today_classes", ...rawWidgets.filter((w) => w !== "ai_briefing")];
  const timetableInsights = computeTimetableInsights(
    data.allCalendarEvents || data.upcomingEvents,
    timezone
  );
  const todayFormatted = formatRelativeDate(new Date().toISOString(), timezone, locale);
  const trendChartData = data.dailySeries.map((d) => ({
    day: d.day,
    Spend: Math.round(d.expenseMinor / 100),
  }));
  const hasSpendingData = trendChartData.some((d) => d.Spend > 0);
  const hourInTz = Number(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "numeric",
      hour12: false,
    }).format(new Date())
  );
  const greeting =
    hourInTz < 12 ? "Good morning" : hourInTz < 17 ? "Good afternoon" : "Good evening";
  const nextExamOrEvent = data.upcomingAssessments[0]
    ? {
        title: `${data.upcomingAssessments[0].courseCode || ""} ${data.upcomingAssessments[0].title}`.trim(),
        date: data.upcomingAssessments[0].due_at,
        href: "/academics",
      }
    : data.upcomingEvents[0]
      ? {
          title: data.upcomingEvents[0].title,
          date: data.upcomingEvents[0].start_at,
          href: "/time",
        }
      : null;
  const completedHabitsToday = data.habitProgress.filter((h) => h.completedToday).length;
  const bestStreak = data.habitProgress.reduce((max, h) => Math.max(max, h.currentStreak), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">
            {greeting}, {data.profile.full_name || "Explorer"}
          </h1>
          <p className="text-xs text-muted-foreground">
            {todayFormatted} ({timezone}) •{" "}
            <Link href="/timeline" className="text-primary hover:underline">
              {data.entityLinksCount} connected records across your LifeOS
            </Link>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {data.pendingApprovalsCount > 0 && (
            <Button size="sm" variant="outline" asChild>
              <Link href="/capture">{data.pendingApprovalsCount} Pending Approval(s)</Link>
            </Button>
          )}
          <Button size="sm" variant="outline" onClick={() => setCustomizing((c) => !c)}>
            <SlidersHorizontal className="h-3.5 w-3.5" /> Customize Today
          </Button>
        </div>
      </div>

      {/* Quick Actions Strip */}
      <div className="flex flex-wrap gap-2">
        {[
          { label: "Add Expense", href: "/finance?action=add" },
          { label: "Add Task", href: "/time?action=add_task" },
          { label: "Add Note", href: "/brain?action=add" },
          { label: "Log Attendance", href: "/academics?tab=attendance" },
          { label: "Upload Document", href: "/vault?action=upload" },
          { label: "Plan My Day", href: "/time?tab=planner" },
          { label: "Weekly Review", href: "/ai?prompt=weekly-review" },
        ].map((qa) => (
          <Button key={qa.label} size="sm" variant="outline" asChild className="h-8 text-xs">
            <Link href={qa.href}>{qa.label}</Link>
          </Button>
        ))}
      </div>

      {/* Guided Onboarding Checklist */}
      {(() => {
        const steps = [
          {
            label: "Profile & Currency",
            done: Boolean(data.profile.currency && data.profile.timezone),
            href: "/settings",
          },
          {
            label: "Finance Ledger Active",
            done: data.financeSummary.netExpenseMinor > 0 || data.financeSummary.incomeMinor > 0,
            href: "/finance?action=add",
          },
          {
            label: isProfessionalMode ? "Calendar Synced" : "Timetable Imported",
            done: isProfessionalMode
              ? data.upcomingEvents.length > 0
              : timetableInsights.hasTimetableImported,
            href: isProfessionalMode ? "/time?tab=calendar" : "/academics?tab=smart_import",
          },
          {
            label: "Tasks & Habits Tracked",
            done: data.dueTodayTasks.length + data.upcomingTasks.length > 0 || data.habitProgress.length > 0,
            href: "/habits",
          },
        ];
        const doneCount = steps.filter((s) => s.done).length;
        if (doneCount === steps.length) return null;
        return (
          <Card className="border-primary/25 bg-primary/5">
            <CardContent className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
              <div className="font-semibold">
                Getting Started Checklist ({doneCount}/{steps.length} complete)
              </div>
              <div className="flex flex-wrap gap-2">
                {steps.map((s) => (
                  <Link
                    key={s.label}
                    href={s.href}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                      s.done
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        : "border-border bg-card text-foreground hover:bg-muted"
                    }`}
                  >
                    <span>{s.done ? "✓" : "○"}</span>
                    <span>{s.label}</span>
                  </Link>
                ))}
              </div>
            </CardContent>
          </Card>
        );
      })()}

      {customizing && (
        <Card className="border-primary/40 bg-primary/5">
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-2">
            <div>
              <CardTitle>Customize Dashboard Widgets</CardTitle>
              <CardDescription>Toggle visibility, apply presets, or reorder widgets on your Today grid.</CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="outline"
                onClick={() => void saveWidgets(STUDENT_PRESET_WIDGETS)}
              >
                Student Preset
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void saveWidgets(PROFESSIONAL_PRESET_WIDGETS)}
              >
                Professional Preset
              </Button>
            </div>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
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
                    <button
                      type="button"
                      aria-label={`Move ${label} earlier`}
                      onClick={() => moveWidget(id, -1)}
                      className="rounded px-1 text-muted-foreground hover:bg-muted"
                    >
                      <ArrowUpDown className="h-3 w-3" />
                    </button>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {/* Daily Briefing Banner near top */}
      {activeWidgets.includes("ai_briefing") && (
        <Card className="border-indigo-500/30 bg-indigo-500/5">
          <CardHeader className="flex-row items-center justify-between pb-2">
            <div className="flex items-center gap-2">
              <Bot className="h-4 w-4 text-indigo-500" />
              <CardTitle>Daily Briefing</CardTitle>
            </div>
            <Link href="/ai" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
              Ask LifeAI →
            </Link>
          </CardHeader>
          <CardContent className="grid gap-2 sm:grid-cols-3">
            {data.dailyBriefing.map((line, i) => (
              <div
                key={i}
                className="rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground"
              >
                {line}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {/* Today at a Glance KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Pending Tasks</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[#0EA5E9]" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {(data.overdueTasks?.length ?? 0) + (data.dueTodayTasks?.length ?? 0) + (data.upcomingTasks?.length ?? 0)} Active
            </div>
            <p className="text-xs mt-1 text-muted-foreground">
              {(data.overdueTasks?.length ?? 0) > 0 ? (
                <span className="font-medium text-rose-600 dark:text-rose-400">
                  {data.overdueTasks.length} overdue
                </span>
              ) : (
                "0 overdue"
              )}{" "}
              • {data.dueTodayTasks?.length ?? 0} due today
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Remaining Budget</CardTitle>
            <Wallet className="h-4 w-4 text-[#10B981]" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {data.financeSummary.remainingBudgetMinor !== null
                ? formatCurrencyMinor(data.financeSummary.remainingBudgetMinor, currency, locale)
                : "Not set"}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              {data.financeSummary.budgetUtilizationPct !== null
                ? `${data.financeSummary.budgetUtilizationPct}% utilized this month`
                : "Configure monthly budget in Finance"}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Next Milestone</CardTitle>
            <GraduationCap className="h-4 w-4 text-[#F59E0B]" />
          </CardHeader>
          <CardContent>
            <Link href={nextExamOrEvent?.href || "/academics"} className="block hover:underline">
              <div className="text-sm font-bold leading-snug">
                {nextExamOrEvent ? nextExamOrEvent.title : "No upcoming exams or events"}
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {nextExamOrEvent?.date
                  ? formatRelativeDate(nextExamOrEvent.date, timezone, locale)
                  : "Schedule looks open"}
              </p>
            </Link>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between pb-1">
            <CardTitle className="text-xs text-muted-foreground">Habits Today</CardTitle>
            <Flame className="h-4 w-4 text-[#EC4899]" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {completedHabitsToday}/{data.habitProgress.length} Done
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Best streak: {bestStreak} day(s)
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Customizable Bento Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {activeWidgets
          .filter((id) => id !== "ai_briefing")
          .map((widgetId) => {
            if (widgetId === "today_classes") {
              const attWarnings = data.attendanceWarnings ?? [];
              return (
                <Card key={widgetId}>
                  <CardHeader className="flex-row items-center justify-between">
                    <div className="flex items-center gap-2">
                      <GraduationCap className="h-4 w-4 text-primary" />
                      <CardTitle>Today&apos;s Classes &amp; Schedule</CardTitle>
                    </div>
                    <Link href="/academics?tab=smart_import" className="text-xs text-primary hover:underline">
                      Smart Import
                    </Link>
                  </CardHeader>
                  <CardContent className="space-y-2.5 text-xs">
                    {timetableInsights.currentClass && (
                      <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1.5 text-[11px]">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-300">LIVE NOW:</span>{" "}
                        {timetableInsights.currentClass.title} (until{" "}
                        {formatTimeInTz(timetableInsights.currentClass.end_at, timezone, locale)})
                      </div>
                    )}
                    {timetableInsights.todaysClasses.length > 0 ? (
                      <div className="space-y-1.5">
                        {timetableInsights.todaysClasses.slice(0, 4).map((cls) => {
                          const faculty = extractFacultyFromEventDescription(cls.description);
                          return (
                            <div key={cls.id} className="flex items-center justify-between gap-2 rounded-lg border border-border px-2.5 py-1.5">
                              <div className="min-w-0">
                                <div className="font-medium truncate">{cls.title}</div>
                                {faculty && (
                                  <div className="text-[10px] text-muted-foreground truncate">{faculty}</div>
                                )}
                              </div>
                              <span className="font-mono text-[11px] text-primary shrink-0">
                                {formatTimeInTz(cls.start_at, timezone, locale)}–{formatTimeInTz(cls.end_at, timezone, locale)}
                              </span>
                            </div>
                          );
                        })}
                        <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted-foreground">
                          <span>
                            {timetableInsights.remainingClassesToday.length} remaining today
                          </span>
                          {timetableInsights.nextClass && (
                            <span>
                              Next: <strong>{timetableInsights.nextClass.title}</strong> (
                              {formatTimeInTz(timetableInsights.nextClass.start_at, timezone, locale)})
                            </span>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-dashed border-border p-3 text-center space-y-1.5">
                        <p className="text-muted-foreground">
                          {timetableInsights.hasTimetableImported ? (
                            <>
                              <strong>No classes today.</strong>
                              {timetableInsights.nextClass
                                ? ` Next class: ${timetableInsights.nextClass.title} (${formatRelativeDate(timetableInsights.nextClass.start_at, timezone, locale)} at ${formatTimeInTz(timetableInsights.nextClass.start_at, timezone, locale)})`
                                : ""}
                            </>
                          ) : (
                            "No timetable screenshots imported yet."
                          )}
                        </p>
                        {!timetableInsights.hasTimetableImported && (
                          <Button size="sm" variant="outline" asChild className="h-7 text-[11px]">
                            <Link href="/academics?tab=smart_import">Import PESU Timetable</Link>
                          </Button>
                        )}
                      </div>
                    )}
                    {timetableInsights.freePeriods.length > 0 && (
                      <div className="text-[11px] text-muted-foreground">
                        Free period: <strong>{timetableInsights.freePeriods[0].start}–{timetableInsights.freePeriods[0].end}</strong> ({timetableInsights.freePeriods[0].minutes}m)
                      </div>
                    )}
                    {attWarnings.length > 0 && (
                      <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-300">
                        Attendance alert: <strong>{attWarnings[0].code}</strong> at {attWarnings[0].percentage}% — attend next {attWarnings[0].classesNeededToRecover} class(es).
                      </div>
                    )}
                  </CardContent>
                </Card>
              );
            }

            if (widgetId === "spending_trend") {
              return (
                <Card key={widgetId} className="md:col-span-2">
                  <CardHeader className="flex-row items-center justify-between pb-1">
                    <div>
                      <CardTitle>Spending Trend ({data.financeSummary.monthKey})</CardTitle>
                      <CardDescription>Daily expenditure pattern</CardDescription>
                    </div>
                    <Link href="/finance" className="text-xs text-primary hover:underline">
                      Finance →
                    </Link>
                  </CardHeader>
                  <CardContent>
                    {hasSpendingData ? (
                      <div className="h-44">
                        <ResponsiveContainer width="100%" height="100%">
                          <AreaChart data={trendChartData}>
                            <CartesianGrid strokeDasharray="3 3" opacity={0.15} />
                            <XAxis dataKey="day" tick={{ fontSize: 10 }} />
                            <YAxis tick={{ fontSize: 10 }} />
                            <Tooltip />
                            <Area
                              type="monotone"
                              dataKey="Spend"
                              stroke="var(--primary)"
                              fill="var(--primary)"
                              fillOpacity={0.2}
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-8 text-center space-y-2">
                        <p className="text-xs text-muted-foreground">
                          No expenses recorded yet for {data.financeSummary.monthKey}.
                        </p>
                        <div className="flex gap-2">
                          <Button size="sm" variant="outline" asChild>
                            <Link href="/finance">Add Expense</Link>
                          </Button>
                          <Button size="sm" variant="ghost" asChild>
                            <Link href="/capture">Smart Capture Receipt</Link>
                          </Button>
                        </div>
                      </div>
                    )}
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
                      <span className="text-muted-foreground">Received Income</span>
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
                      <span className="text-muted-foreground">Available Balance</span>
                      <span className="font-semibold">
                        {formatCurrencyMinor(data.accountsTotalMinor, currency, locale)}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              );
            }

            if (widgetId === "today_tasks") {
              const overdue = data.overdueTasks || [];
              const dueToday = data.dueTodayTasks || [];
              const upcoming = data.upcomingTasks || [];
              const renderTaskRow = (t: TaskItem, isOverdue = false) => (
                <div
                  key={t.id}
                  className={`flex items-center justify-between gap-2 rounded-md px-2 py-1 text-xs ${
                    isOverdue
                      ? "border border-rose-500/30 bg-rose-500/10"
                      : "hover:bg-muted/50"
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <input
                      type="checkbox"
                      aria-label={`Complete task ${t.title}`}
                      checked={t.status === "done"}
                      onChange={() => void handleCompleteTask(t.id)}
                    />
                    <Link
                      href={`/time?tab=kanban&taskId=${encodeURIComponent(t.id)}`}
                      className="truncate font-medium hover:underline"
                    >
                      {t.title}
                    </Link>
                  </div>
                  <span
                    className={`shrink-0 text-[11px] ${
                      isOverdue
                        ? "font-semibold text-rose-600 dark:text-rose-400"
                        : "text-muted-foreground"
                    }`}
                  >
                    {t.due_at ? formatRelativeDate(t.due_at, timezone, locale) : t.priority}
                  </span>
                </div>
              );

              return (
                <Card key={widgetId}>
                  <CardHeader className="flex-row items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="h-4 w-4 text-indigo-500" />
                      <CardTitle>Pending Tasks</CardTitle>
                    </div>
                    <Link href="/time" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                      TimeOS
                    </Link>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {overdue.length === 0 && dueToday.length === 0 && upcoming.length === 0 ? (
                      <p className="text-xs text-muted-foreground">All caught up! No pending tasks.</p>
                    ) : (
                      <>
                        {overdue.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-600 dark:text-rose-400">
                              Overdue ({overdue.length})
                            </div>
                            {overdue.map((t) => renderTaskRow(t, true))}
                          </div>
                        )}
                        {dueToday.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                              Due Today ({dueToday.length})
                            </div>
                            {dueToday.map((t) => renderTaskRow(t, false))}
                          </div>
                        )}
                        {upcoming.length > 0 && (
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                              Upcoming ({upcoming.length})
                            </div>
                            {upcoming.slice(0, 4).map((t) => renderTaskRow(t, false))}
                          </div>
                        )}
                      </>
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
                    <Link href="/time?tab=calendar" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                      Calendar
                    </Link>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {data.upcomingEvents.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No upcoming events.</p>
                    ) : (
                      data.upcomingEvents.map((ev) => (
                        <Link
                          key={ev.id}
                          href={`/time?tab=calendar&eventId=${encodeURIComponent(ev.id)}`}
                          className="block rounded-lg border border-border p-2 text-xs hover:bg-muted/60"
                        >
                          <div className="font-medium">{ev.title}</div>
                          <div className="text-muted-foreground">
                            {formatRelativeDate(ev.start_at, timezone, locale)} • {ev.category}
                          </div>
                        </Link>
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
                        <Link
                          key={a.id}
                          href={`/academics?courseId=${encodeURIComponent(a.course_id)}`}
                          className="flex items-center justify-between gap-2 rounded px-1 py-1 text-xs hover:bg-muted/60"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium">
                              {a.courseCode || a.courseTitle
                                ? `${a.courseCode ? `${a.courseCode} ` : ""}${a.courseTitle || ""} — ${a.title}`
                                : a.title}
                            </div>
                            <div className="text-muted-foreground uppercase text-[10px]">
                              {a.kind} • {a.scaling_group ? "Grouped 50%" : `${a.weight_pct}% weight`}
                            </div>
                          </div>
                          <Badge variant="outline" className="shrink-0">
                            {a.due_at ? formatRelativeDate(a.due_at, timezone, locale) : "Scheduled"}
                          </Badge>
                        </Link>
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
                    <Link href="/finance?tab=subscriptions" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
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
                            <div className="text-muted-foreground">Renews {sub.next_renewal_date}</div>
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
                        <Link
                          key={doc.id}
                          href={`/vault?docId=${encodeURIComponent(doc.id)}`}
                          className="flex items-center justify-between gap-2 rounded px-1 py-0.5 text-xs hover:bg-muted/60"
                        >
                          <span className="truncate font-medium">{doc.title}</span>
                          <Badge variant="secondary">{doc.category}</Badge>
                        </Link>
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
                      <CardTitle>Recent Activity</CardTitle>
                    </div>
                    <Link href="/timeline" className="text-xs text-indigo-600 hover:underline dark:text-indigo-400">
                      Timeline
                    </Link>
                  </CardHeader>
                  <CardContent className="space-y-2.5">
                    {data.connectedRecords && data.connectedRecords.length > 0 && (
                      <div className="space-y-1 border-b border-border pb-2">
                        <div className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                          Connected Records
                        </div>
                        {data.connectedRecords.slice(0, 3).map((link) => (
                          <div key={link.id} className="flex flex-wrap items-center gap-1 text-[11px]">
                            <Link
                              href={link.sourceHref}
                              className="truncate max-w-[44%] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              {link.sourceLabel}
                            </Link>
                            <span className="text-muted-foreground">→</span>
                            <Link
                              href={link.targetHref}
                              className="truncate max-w-[44%] font-medium text-indigo-600 hover:underline dark:text-indigo-400"
                            >
                              {link.targetLabel}
                            </Link>
                          </div>
                        ))}
                      </div>
                    )}
                    {data.activityFeed.length === 0 ? (
                      <p className="text-xs text-muted-foreground">No activity recorded yet.</p>
                    ) : (
                      data.activityFeed.slice(0, 4).map((log) => (
                        <Link
                          key={log.id}
                          href={log.href || "/timeline"}
                          className="flex items-center justify-between gap-2 rounded px-1 py-0.5 text-xs hover:bg-muted/60"
                        >
                          <span className="truncate font-medium">
                            {log.humanDescription || log.action}
                          </span>
                          <Badge variant="outline" className="text-[10px] shrink-0">
                            {log.actor}
                          </Badge>
                        </Link>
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
