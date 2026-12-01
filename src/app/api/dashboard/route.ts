import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { loadDashboardBundle } from "@/lib/data/repository";
import { computeActualAndProjectedCgpa, computeSemesterSgpa } from "@/lib/domain/academic";
import { computeDailySpendingSeries, computeMonthlySummary } from "@/lib/domain/finance";
import { computeHabitStreak } from "@/lib/domain/habits";
import { formatCurrencyMinor, getCurrentMonthKey, humanizeAuditAction } from "@/lib/utils";

export async function GET() {
  try {
    const ctx = await requireAuthContext("dashboard:get");
    const bundle = await loadDashboardBundle(ctx);
    const tz = bundle.profile.timezone || "Asia/Kolkata";
    const monthKey = getCurrentMonthKey(new Date(), tz);

    const financeSummary = computeMonthlySummary(bundle.transactions, bundle.budgets, monthKey);
    const dailySeries = computeDailySpendingSeries(bundle.transactions, monthKey);
    const sgpa = computeSemesterSgpa(bundle.courses, bundle.assessments, bundle.gradingScheme);
    const cgpaSummary = computeActualAndProjectedCgpa(
      bundle.semesters,
      bundle.courses,
      bundle.assessments,
      bundle.gradingScheme
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayTasks = bundle.tasks
      .filter((t) => t.status !== "done")
      .sort((a, b) => (a.due_at || "9999").localeCompare(b.due_at || "9999"))
      .slice(0, 6);

    const upcomingEvents = [...bundle.calendarEvents]
      .filter((e) => new Date(e.end_at).getTime() >= Date.now())
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
      .slice(0, 5);

    const upcomingAssessments = bundle.assessments
      .filter((a) => a.status === "upcoming")
      .sort((a, b) => (a.due_at || "9999").localeCompare(b.due_at || "9999"))
      .slice(0, 5);

    const habitProgress = bundle.habits.map((h) => {
      const logs = bundle.habitLogs.filter((l) => l.habit_id === h.id);
      const completedToday = logs.some((l) => l.log_date.slice(0, 10) === todayStr && l.completed);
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
      `${todayTasks.length} active task(s) and ${upcomingEvents.length} upcoming event(s) on your schedule.`,
      bundle.courses.length > 0
        ? `Actual Cumulative CGPA: ${cgpaSummary.actualCgpa !== null ? cgpaSummary.actualCgpa.toFixed(2) : "N/A"} • Projected Semester SGPA: ${sgpa.sgpa.toFixed(2)}.`
        : `${habitProgress.filter((h) => h.completedToday).length}/${habitProgress.length} habits checked off today.`,
    ];

    const availableBalanceMinor = bundle.accounts.reduce((acc, a) => acc + a.balance_minor, 0);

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
      upcomingEvents,
      upcomingAssessments,
      habitProgress,
      upcomingSubscriptions,
      recentDocuments,
      careerStats,
      dailyBriefing,
      unreadNotificationsCount: bundle.notifications.filter((n) => !n.is_read).length,
      notifications: bundle.notifications.slice(0, 8),
      pendingApprovalsCount: bundle.approvalRequests.filter((a) => a.status === "pending").length,
      activityFeed: bundle.auditLogs.slice(0, 8).map((log) => ({
        ...log,
        humanDescription: humanizeAuditAction(log.action),
      })),
      entityLinksCount: bundle.entityLinks.length,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
