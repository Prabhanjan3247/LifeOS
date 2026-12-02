import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { loadDashboardBundle } from "@/lib/data/repository";
import { getAuthoritativeTimetableSnapshot } from "@/lib/data/timetable";
import {
  computeActualAndProjectedCgpa,
  computeAttendanceStats,
  computeSemesterSgpa,
} from "@/lib/domain/academic";
import { computeDailySpendingSeries, computeMonthlySummary } from "@/lib/domain/finance";
import { computeHabitStreak } from "@/lib/domain/habits";
import { formatCurrencyMinor, formatDateKeyInTz, getCurrentMonthKey, humanizeAuditAction } from "@/lib/utils";

export const dynamic = "force-dynamic";

function resolveEntityTarget(
  entityType: string,
  entityId: string | null | undefined,
  bundle: Awaited<ReturnType<typeof loadDashboardBundle>>
): { label: string; href: string } {
  if (!entityId) return { label: entityType, href: "/timeline" };
  if (entityType === "document") {
    const doc = bundle.documents.find((d) => d.id === entityId);
    return {
      label: doc?.title || "Document",
      href: `/vault?docId=${encodeURIComponent(entityId)}`,
    };
  }
  if (entityType === "transaction") {
    const tx = bundle.transactions.find((t) => t.id === entityId);
    return {
      label: tx?.merchant || "Transaction",
      href: `/finance?tab=transactions&txId=${encodeURIComponent(entityId)}`,
    };
  }
  if (entityType === "calendar_event") {
    const ev = bundle.calendarEvents.find((e) => e.id === entityId);
    return {
      label: ev?.title || "Calendar Event",
      href: `/time?tab=calendar&eventId=${encodeURIComponent(entityId)}`,
    };
  }
  if (entityType === "task") {
    const t = bundle.tasks.find((x) => x.id === entityId);
    return {
      label: t?.title || "Task",
      href: `/time?tab=kanban&taskId=${encodeURIComponent(entityId)}`,
    };
  }
  if (entityType === "skill") {
    return { label: "Career Skill", href: "/career?tab=skills" };
  }
  if (entityType === "job_application") {
    return { label: "Job Application", href: `/career?jobId=${encodeURIComponent(entityId)}` };
  }
  return { label: entityType, href: "/timeline" };
}

export async function GET() {
  try {
    const ctx = await requireAuthContext("dashboard:get");
    const bundle = await loadDashboardBundle(ctx);
    const tz = bundle.profile.timezone || "Asia/Kolkata";
    const monthKey = getCurrentMonthKey(new Date(), tz);

    const financeSummary = computeMonthlySummary(bundle.transactions, bundle.budgets, monthKey, new Date(), tz);
    const dailySeries = computeDailySpendingSeries(bundle.transactions, monthKey, new Date(), tz);
    const sgpa = computeSemesterSgpa(bundle.courses, bundle.assessments, bundle.gradingScheme);
    const cgpaSummary = computeActualAndProjectedCgpa(
      bundle.semesters,
      bundle.courses,
      bundle.assessments,
      bundle.gradingScheme
    );

    const todayStr = formatDateKeyInTz(new Date(), tz);
    const activeTasks = bundle.tasks
      .filter((t) => t.status !== "done")
      .sort((a, b) => (a.due_at || "9999").localeCompare(b.due_at || "9999"));

    const overdueTasks = activeTasks.filter(
      (t) => t.due_at && formatDateKeyInTz(t.due_at, tz) < todayStr
    );
    const dueTodayTasks = activeTasks.filter(
      (t) => t.due_at && formatDateKeyInTz(t.due_at, tz) === todayStr
    );
    const upcomingTasks = activeTasks.filter(
      (t) => !t.due_at || formatDateKeyInTz(t.due_at, tz) > todayStr
    );
    const todayTasks = activeTasks.slice(0, 6);

    const upcomingEvents = [...bundle.calendarEvents]
      .filter((e) => new Date(e.end_at).getTime() >= Date.now())
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
      .slice(0, 5);

    const upcomingAssessments = bundle.assessments
      .filter((a) => a.status === "upcoming")
      .sort((a, b) => (a.due_at || "9999").localeCompare(b.due_at || "9999"))
      .slice(0, 5)
      .map((a) => {
        const course = bundle.courses.find((c) => c.id === a.course_id);
        return {
          ...a,
          courseCode: course?.code ?? "",
          courseTitle: course?.title ?? "",
        };
      });

    const habitProgress = bundle.habits.map((h) => {
      const logs = bundle.habitLogs.filter((l) => l.habit_id === h.id);
      const completedToday = logs.some(
        (l) => formatDateKeyInTz(l.log_date, tz) === todayStr && l.completed
      );
      const streak = computeHabitStreak(logs);
      return {
        id: h.id,
        name: h.name,
        color: h.color,
        completedToday,
        ...streak,
      };
    });

    const upcomingSubscriptions = bundle.subscriptions
      .filter((s) => s.is_active)
      .sort((a, b) => a.next_renewal_date.localeCompare(b.next_renewal_date))
      .slice(0, 5);

    const recentDocuments = bundle.documents.slice(0, 4);

    const careerStats = {
      total: bundle.jobApplications.length,
      applied: bundle.jobApplications.filter((j) => j.stage === "applied").length,
      assessment: bundle.jobApplications.filter((j) => j.stage === "assessment").length,
      interview: bundle.jobApplications.filter((j) => j.stage === "interview").length,
      selected: bundle.jobApplications.filter((j) => j.stage === "selected").length,
    };

    const currency = bundle.profile.currency || "INR";
    const locale = bundle.profile.locale || "en-IN";
    const dailyBriefing = [
      `Received ${formatCurrencyMinor(financeSummary.incomeMinor, currency, locale)} and spent ${formatCurrencyMinor(financeSummary.netExpenseMinor, currency, locale)} in ${monthKey}` +
        (financeSummary.remainingBudgetMinor !== null
          ? ` (${formatCurrencyMinor(financeSummary.remainingBudgetMinor, currency, locale)} remaining in budget).`
          : "."),
      `${overdueTasks.length > 0 ? `${overdueTasks.length} overdue, ` : ""}${dueTodayTasks.length} due today, and ${upcomingEvents.length} upcoming event(s).`,
      bundle.courses.length > 0
        ? `Actual Cumulative CGPA: ${cgpaSummary.actualCgpa !== null ? cgpaSummary.actualCgpa.toFixed(2) : "N/A"} • Projected Semester SGPA: ${sgpa.sgpa.toFixed(2)}.`
        : `${habitProgress.filter((h) => h.completedToday).length}/${habitProgress.length} habits checked off today.`,
    ];

    const availableBalanceMinor = bundle.accounts.reduce((acc, a) => acc + a.balance_minor, 0);

    const connectedRecords = bundle.entityLinks.slice(0, 6).map((link) => {
      const src = resolveEntityTarget(link.source_type, link.source_id, bundle);
      const tgt = resolveEntityTarget(link.target_type, link.target_id, bundle);
      return {
        ...link,
        sourceLabel: src.label,
        sourceHref: src.href,
        targetLabel: tgt.label,
        targetHref: tgt.href,
      };
    });

    const timetableSnapshot = getAuthoritativeTimetableSnapshot(bundle.calendarEvents, tz);

    return ok({
      isDemo: ctx.isDemo,
      profile: bundle.profile,
      financeSummary,
      dailySeries,
      accountsTotalMinor: availableBalanceMinor,
      projectedBalanceMinor:
        availableBalanceMinor +
        financeSummary.scheduledIncomeMinor -
        financeSummary.scheduledExpenseMinor,
      todayTasks,
      overdueTasks,
      dueTodayTasks,
      upcomingTasks: upcomingTasks.slice(0, 6),
      upcomingEvents,
      allCalendarEvents: bundle.calendarEvents,
      timetableSnapshot,
      attendanceWarnings: bundle.courses
        .map((c) => {
          const recs = bundle.attendanceRecords.filter((r) => r.course_id === c.id);
          const snap =
            bundle.courseAttendanceSnapshots
              ?.filter((s) => s.course_id === c.id)
              .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0] ?? null;
          const stats = computeAttendanceStats(recs, c.min_attendance_pct, snap);
          return { courseId: c.id, code: c.code, title: c.title, ...stats };
        })
        .filter((w) => w.isShortage),
      upcomingAssessments,
      habitProgress,
      upcomingSubscriptions,
      recentDocuments,
      careerStats,
      dailyBriefing,
      unreadNotificationsCount: bundle.notifications.filter((n) => !n.is_read).length,
      notifications: bundle.notifications.slice(0, 8),
      pendingApprovalsCount: bundle.approvalRequests.filter((a) => a.status === "pending").length,
      activityFeed: bundle.auditLogs.slice(0, 8).map((log) => {
        const target = resolveEntityTarget(log.entity_type, log.entity_id, bundle);
        return {
          ...log,
          humanDescription: humanizeAuditAction(log.action),
          href: target.href,
        };
      }),
      connectedRecords,
      entityLinksCount: bundle.entityLinks.length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
