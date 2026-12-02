import type { AuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import {
  DEFAULT_PES_ASSESSMENT_TEMPLATE,
  DEFAULT_PES_GRADE_BOUNDARIES,
} from "@/lib/domain/academic";
import type { UserDataSnapshot } from "@/lib/ai/tools";
import type {
  AiConversation,
  AiMessage,
  ApprovalRequest,
  Assessment,
  AttendanceRecord,
  AuditLogItem,
  BookmarkItem,
  Budget,
  CalendarEvent,
  Category,
  Course,
  CourseAttendanceSnapshot,
  EntityLink,
  FinancialAccount,
  FocusSession,
  GradingScheme,
  Habit,
  HabitLog,
  JobApplication,
  KnowledgeNote,
  NotificationItem,
  PersonalGoal,
  PortfolioProject,
  Project,
  RoutineJournal,
  SavingsGoal,
  Semester,
  Skill,
  Subscription,
  TaskItem,
  Transaction,
  UserProfile,
  VaultDocument,
} from "@/types/lifeos";

export async function getProfile(ctx: AuthContext): Promise<UserProfile> {
  if (ctx.isDemo || !ctx.supabase) {
    return getDemoStore(ctx).profile;
  }
  const { data } = await ctx.supabase
    .from("profiles")
    .select("*")
    .eq("id", ctx.userId)
    .maybeSingle();

  if (data) return data as UserProfile;

  return {
    id: ctx.userId,
    email: ctx.email,
    full_name: "",
    mode: "student",
    currency: "INR",
    locale: "en-IN",
    timezone: "Asia/Kolkata",
    notification_preferences: {
      in_app: true,
      email: false,
      push: false,
      subscription_reminders: true,
      deadline_reminders: true,
      daily_briefing: true,
    },
    dashboard_layout: {
      widgets: [
        "finance_summary",
        "today_tasks",
        "upcoming_events",
        "academic_deadlines",
        "habits_progress",
        "subscriptions",
        "recent_documents",
        "career_pipeline",
        "ai_briefing",
        "activity_feed",
      ],
    },
    ai_provider: "none",
    onboarding_completed: false,
  };
}

export async function recordAuditLog(
  ctx: AuthContext,
  entry: {
    actor?: "user" | "ai_approved" | "worker" | "system";
    action: string;
    entity_type: string;
    entity_id?: string | null;
    metadata?: Record<string, unknown>;
  }
) {
  const payload = {
    id: crypto.randomUUID(),
    user_id: ctx.userId,
    actor: entry.actor ?? "user",
    action: entry.action,
    entity_type: entry.entity_type,
    entity_id: entry.entity_id ?? null,
    metadata: entry.metadata ?? {},
    created_at: new Date().toISOString(),
  };

  if (ctx.isDemo || !ctx.supabase) {
    getDemoStore(ctx).auditLogs.unshift(payload);
    return;
  }

  await ctx.supabase.from("audit_logs").insert({
    user_id: ctx.userId,
    actor: payload.actor,
    action: payload.action,
    entity_type: payload.entity_type,
    entity_id: payload.entity_id,
    metadata: payload.metadata,
  });
}

export async function listTable<T>(
  ctx: AuthContext,
  table: string,
  demoSelector: (store: ReturnType<typeof getDemoStore>) => T[],
  orderBy?: { column: string; ascending?: boolean }
): Promise<T[]> {
  if (ctx.isDemo || !ctx.supabase) {
    return demoSelector(getDemoStore(ctx));
  }
  let query = ctx.supabase.from(table).select("*").eq("user_id", ctx.userId);
  if (orderBy) {
    query = query.order(orderBy.column, { ascending: orderBy.ascending ?? false });
  }
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as T[];
}

export async function loadFullSnapshot(ctx: AuthContext): Promise<UserDataSnapshot> {
  if (ctx.isDemo || !ctx.supabase) {
    const s = getDemoStore(ctx);
    return {
      profile: s.profile,
      transactions: s.transactions,
      categories: s.categories,
      budgets: s.budgets,
      subscriptions: s.subscriptions,
      tasks: s.tasks,
      calendarEvents: [...s.calendarEvents].sort(
        (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
      ),
      semesters: s.semesters,
      courses: s.courses,
      assessments: s.assessments,
      attendanceRecords: s.attendanceRecords,
      courseAttendanceSnapshots: s.courseAttendanceSnapshots ?? [],
      gradingScheme: s.gradingSchemes[0] ?? { grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES },
      habits: s.habits,
      habitLogs: s.habitLogs,
      documents: s.documents,
      notes: s.notes,
      skills: s.skills,
      jobApplications: s.jobApplications,
    };
  }

  const [
    profile,
    transactions,
    categories,
    budgets,
    subscriptions,
    tasks,
    calendarEvents,
    semesters,
    courses,
    assessments,
    attendanceRecords,
    courseAttendanceSnapshots,
    schemes,
    habits,
    habitLogs,
    documents,
    notes,
    skills,
    jobApplications,
  ] = await Promise.all([
    getProfile(ctx),
    listTable<Transaction>(ctx, "transactions", (s) => s.transactions, { column: "occurred_at" }),
    listTable<Category>(ctx, "categories", (s) => s.categories),
    listTable<Budget>(ctx, "budgets", (s) => s.budgets),
    listTable<Subscription>(ctx, "subscriptions", (s) => s.subscriptions),
    listTable<TaskItem>(ctx, "tasks", (s) => s.tasks, { column: "created_at" }),
    listTable<CalendarEvent>(ctx, "calendar_events", (s) => s.calendarEvents, { column: "start_at", ascending: true }),
    listTable<Semester>(ctx, "semesters", (s) => s.semesters, { column: "term_number", ascending: false }),
    listTable<Course>(ctx, "courses", (s) => s.courses),
    listTable<Assessment>(ctx, "assessments", (s) => s.assessments),
    listTable<AttendanceRecord>(ctx, "attendance_records", (s) => s.attendanceRecords),
    listTable<CourseAttendanceSnapshot>(ctx, "course_attendance_snapshots", (s) => s.courseAttendanceSnapshots ?? []).catch(() => []),
    listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
    listTable<Habit>(ctx, "habits", (s) => s.habits),
    listTable<HabitLog>(ctx, "habit_logs", (s) => s.habitLogs),
    listTable<VaultDocument>(ctx, "documents", (s) => s.documents, { column: "created_at" }),
    listTable<KnowledgeNote>(ctx, "notes", (s) => s.notes, { column: "updated_at" }),
    listTable<Skill>(ctx, "skills", (s) => s.skills),
    listTable<JobApplication>(ctx, "job_applications", (s) => s.jobApplications, { column: "created_at" }),
  ]);

  return {
    profile,
    transactions,
    categories,
    budgets,
    subscriptions,
    tasks,
    calendarEvents: [...calendarEvents].sort(
      (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
    ),
    semesters,
    courses,
    assessments,
    attendanceRecords,
    courseAttendanceSnapshots,
    gradingScheme: schemes.find((g) => g.is_default) ??
      schemes[0] ?? {
        grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES,
        assessment_template: DEFAULT_PES_ASSESSMENT_TEMPLATE,
      },
    habits,
    habitLogs,
    documents,
    notes,
    skills,
    jobApplications,
  };
}

export async function loadDashboardBundle(ctx: AuthContext) {
  const [
    snapshot,
    accounts,
    savingsGoals,
    projects,
    focusSessions,
    semesters,
    gradingSchemes,
    portfolioProjects,
    bookmarks,
    personalGoals,
    routineJournals,
    entityLinks,
    approvalRequests,
    notifications,
    auditLogs,
    aiConversations,
    aiMessages,
  ] = await Promise.all([
    loadFullSnapshot(ctx),
    listTable<FinancialAccount>(ctx, "financial_accounts", (s) => s.accounts),
    listTable<SavingsGoal>(ctx, "savings_goals", (s) => s.savingsGoals),
    listTable<Project>(ctx, "projects", (s) => s.projects),
    listTable<FocusSession>(ctx, "focus_sessions", (s) => s.focusSessions, { column: "started_at" }),
    listTable<Semester>(ctx, "semesters", (s) => s.semesters),
    listTable<GradingScheme>(ctx, "grading_schemes", (s) => s.gradingSchemes),
    listTable<PortfolioProject>(ctx, "portfolio_projects", (s) => s.portfolioProjects),
    listTable<BookmarkItem>(ctx, "bookmarks", (s) => s.bookmarks),
    listTable<PersonalGoal>(ctx, "personal_goals", (s) => s.personalGoals),
    listTable<RoutineJournal>(ctx, "routine_journals", (s) => s.routineJournals),
    listTable<EntityLink>(ctx, "entity_links", (s) => s.entityLinks, { column: "created_at" }),
    listTable<ApprovalRequest>(ctx, "approval_requests", (s) => s.approvalRequests, { column: "created_at" }),
    listTable<NotificationItem>(ctx, "notifications", (s) => s.notifications, { column: "created_at" }),
    listTable<AuditLogItem>(ctx, "audit_logs", (s) => s.auditLogs, { column: "created_at" }),
    listTable<AiConversation>(ctx, "ai_conversations", (s) => s.aiConversations, { column: "updated_at" }),
    listTable<AiMessage>(ctx, "ai_messages", (s) => s.aiMessages, { column: "created_at", ascending: true }),
  ]);

  return {
    ...snapshot,
    accounts,
    savingsGoals,
    projects,
    focusSessions,
    semesters,
    gradingSchemes,
    portfolioProjects,
    bookmarks,
    personalGoals,
    routineJournals,
    entityLinks,
    approvalRequests,
    notifications,
    auditLogs,
    aiConversations,
    aiMessages,
  };
}
