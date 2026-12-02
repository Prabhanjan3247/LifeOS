import { z } from "zod";
import { handleApiError, ok } from "@/lib/api/http";
import { requireAuthContext } from "@/lib/auth/session";
import { getDemoStore } from "@/lib/data/demo-store";
import { loadFullSnapshot, recordAuditLog } from "@/lib/data/repository";
import { computeAttendanceStats, computeCourseScore } from "@/lib/domain/academic";
import { computeMonthlySummary, getPreviousMonthKey } from "@/lib/domain/finance";
import { computeHabitStreak } from "@/lib/domain/habits";
import { computeKeywordRelevance } from "@/lib/domain/rag";
import {
  formatCurrencyMinor,
  formatDateKeyInTz,
  getCurrentMonthKey,
  zonedDateTimeToUtcIso,
} from "@/lib/utils";
import type { ApprovalRequest } from "@/types/lifeos";

const PlannerActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("daily_plan"),
    targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    workStartHour: z.number().int().min(5).max(20).optional(),
    workEndHour: z.number().int().min(10).max(23).optional(),
    stageApproval: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("weekly_plan"),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    workStartHour: z.number().int().min(5).max(20).optional(),
    workEndHour: z.number().int().min(10).max(23).optional(),
    stageApproval: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("reschedule_overdue"),
    targetDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    stageApproval: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("study_copilot"),
    courseId: z.string().min(1),
    unitTitle: z.string().max(160).optional(),
    hoursAvailable: z.number().min(1).max(12).default(2),
    stageSchedule: z.boolean().optional(),
  }),
]);

export async function GET() {
  try {
    const ctx = await requireAuthContext("planner:get");
    const snap = await loadFullSnapshot(ctx);
    const tz = snap.profile.timezone || "Asia/Kolkata";
    const currency = snap.profile.currency || "INR";
    const locale = snap.profile.locale || "en-IN";
    const now = new Date();
    const monthKey = getCurrentMonthKey(now, tz);

    const finance = computeMonthlySummary(snap.transactions, snap.budgets, monthKey, now, tz);
    const prevMonthKey = getPreviousMonthKey(monthKey);
    const prevFinance = computeMonthlySummary(snap.transactions, snap.budgets, prevMonthKey, now, tz);
    const completedTasksWeek = snap.tasks.filter(
      (t) =>
        t.status === "done" &&
        t.completed_at &&
        new Date(t.completed_at).getTime() >= Date.now() - 7 * 86400_000
    ).length;
    const totalTasksCount = snap.tasks.length;
    const overdueTasks = snap.tasks.filter(
      (t) => t.status !== "done" && t.due_at && new Date(t.due_at).getTime() < Date.now()
    );
    const upcomingExams = snap.assessments
      .filter((a) => a.due_at && new Date(a.due_at).getTime() >= Date.now() && new Date(a.due_at).getTime() <= Date.now() + 14 * 86400_000)
      .map((a) => {
        const course = snap.courses.find((c) => c.id === a.course_id);
        return {
          courseCode: course?.code ?? "",
          courseTitle: course?.title ?? "",
          title: a.title,
          dueAt: a.due_at,
        };
      });

    const habitSummaries = snap.habits
      .filter((h) => h.is_active)
      .map((h) => ({
        name: h.name,
        ...computeHabitStreak(
          snap.habitLogs.filter((l) => l.habit_id === h.id),
          now,
          tz
        ),
      }));

    const courseAttList = snap.courses
      .map((c) => {
        const latestSnap =
          snap.courseAttendanceSnapshots
            ?.filter((s) => s.course_id === c.id)
            .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0] ?? null;
        return computeAttendanceStats(
          snap.attendanceRecords.filter((r) => r.course_id === c.id),
          c.min_attendance_pct,
          latestSnap
        );
      })
      .filter((a) => a.percentage !== null);
    const avgAttendancePct =
      courseAttList.length > 0
        ? Math.round(
            (courseAttList.reduce((acc, a) => acc + (a.percentage ?? 0), 0) /
              courseAttList.length) *
              10
          ) / 10
        : null;
    const syllabusTotal = snap.courses.reduce((s, c) => s + c.syllabus_units.length, 0);
    const syllabusDone = snap.courses.reduce(
      (s, c) => s + c.syllabus_units.filter((u) => u.completed).length,
      0
    );
    const syllabusProgressPct =
      syllabusTotal > 0 ? Math.round((syllabusDone / syllabusTotal) * 100) : null;

    const weeklyFocusMinutes = (ctx.isDemo ? getDemoStore(ctx).focusSessions : [])
      .filter((fs) => new Date(fs.started_at).getTime() >= Date.now() - 7 * 86400_000)
      .reduce((acc, fs) => acc + fs.duration_minutes, 0);

    return ok({
      generatedAt: now.toISOString(),
      timezone: tz,
      weeklyReview: {
        monthKey,
        prevMonthKey,
        monthlySpendFormatted: formatCurrencyMinor(finance.netExpenseMinor, currency, locale),
        prevMonthSpendFormatted: formatCurrencyMinor(prevFinance.netExpenseMinor, currency, locale),
        budgetUtilizationPct: finance.budgetUtilizationPct,
        remainingBudgetFormatted:
          finance.remainingBudgetMinor !== null
            ? formatCurrencyMinor(finance.remainingBudgetMinor, currency, locale)
            : "Not configured",
        completedTasksLast7Days: completedTasksWeek,
        totalTasksCount,
        overdueTasksCount: overdueTasks.length,
        upcomingExamsNext14Days: upcomingExams,
        activeHabitsCount: habitSummaries.length,
        avgHabitConsistencyPct:
          habitSummaries.length > 0
            ? Math.round(
                habitSummaries.reduce((acc, h) => acc + h.consistency30Pct, 0) /
                  habitSummaries.length
              )
            : null,
        topHabitStreak: habitSummaries.reduce((m, h) => Math.max(m, h.currentStreak), 0),
        avgAttendancePct,
        syllabusProgressPct,
        careerApplicationsCount: snap.jobApplications.length,
        weeklyFocusMinutes,
        highlights: [
          `Spent ${formatCurrencyMinor(finance.netExpenseMinor, currency, locale)} in ${monthKey} vs ${formatCurrencyMinor(prevFinance.netExpenseMinor, currency, locale)} in ${prevMonthKey}${finance.remainingBudgetMinor !== null ? ` (${formatCurrencyMinor(finance.remainingBudgetMinor, currency, locale)} budget remaining)` : ""}.`,
          `${completedTasksWeek} task(s) completed in the last 7 days (${overdueTasks.length} overdue) • ${weeklyFocusMinutes} focus minutes logged.`,
          avgAttendancePct !== null
            ? `Measured average attendance: ${avgAttendancePct}% • Syllabus completion: ${syllabusProgressPct ?? 0}%.`
            : upcomingExams.length > 0
              ? `Next academic deadline: ${upcomingExams[0].courseCode} ${upcomingExams[0].title}.`
              : "No academic assessments due in the next 14 days.",
        ],
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const ctx = await requireAuthContext("planner:post");
    const body = PlannerActionSchema.parse(await req.json());
    const snap = await loadFullSnapshot(ctx);
    const tz = snap.profile.timezone || "Asia/Kolkata";
    const now = new Date();

    if (body.action === "daily_plan" || body.action === "reschedule_overdue") {
      const targetDate = body.targetDate || formatDateKeyInTz(now, tz);
      const dayEvents = snap.calendarEvents
        .filter((e) => !e.is_cancelled && formatDateKeyInTz(e.start_at, tz) === targetDate)
        .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

      const busyRanges = dayEvents.map((e) => ({
        startMs: new Date(e.start_at).getTime(),
        endMs: new Date(e.end_at).getTime(),
        title: e.title,
      }));

      const candidateTasks = snap.tasks
        .filter((t) => {
          if (t.status === "done") return false;
          if (body.action === "reschedule_overdue") {
            return Boolean(t.due_at && new Date(t.due_at).getTime() < now.getTime());
          }
          return true;
        })
        .sort((a, b) => {
          const scoreP = (p: string) => (p === "urgent" ? 0 : p === "high" ? 1 : p === "medium" ? 2 : 3);
          return scoreP(a.priority) - scoreP(b.priority);
        })
        .slice(0, 4);

      const slots: Array<{ title: string; start_at: string; end_at: string; reason: string; location: string }> = [];
      let cursorHour = body.action === "daily_plan" ? (body.workStartHour ?? 9) : 9;
      const endHour = body.action === "daily_plan" ? (body.workEndHour ?? 20) : 20;

      for (const task of candidateTasks) {
        while (cursorHour <= endHour) {
          const startIso = zonedDateTimeToUtcIso(targetDate, `${String(cursorHour).padStart(2, "0")}:00`, tz);
          const endIso = new Date(new Date(startIso).getTime() + 60 * 60_000).toISOString();
          const sMs = new Date(startIso).getTime();
          const eMs = new Date(endIso).getTime();
          const overlaps = busyRanges.some((b) => sMs < b.endMs && eMs > b.startMs);
          cursorHour += 2;
          if (!overlaps) {
            slots.push({
              title: body.action === "reschedule_overdue" ? `Catch-up: ${task.title}` : `Focus: ${task.title}`,
              start_at: startIso,
              end_at: endIso,
              reason: `${task.priority.toUpperCase()} priority`,
              location: "Focus Block",
            });
            break;
          }
        }
      }

      let approval: ApprovalRequest | null = null;
      if (body.stageApproval && slots.length > 0) {
        approval = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          source: "life_ai",
          action_type: "create_study_schedule",
          title: `${body.action === "reschedule_overdue" ? "Reschedule Overdue" : "Daily Plan"} for ${targetDate} (${slots.length} block(s))`,
          summary: "Approve to commit conflict-free focus blocks to TimeOS calendar.",
          payload: {
            title: `${body.action === "reschedule_overdue" ? "Catch-up Plan" : "Daily Plan"} (${targetDate})`,
            sessions: slots,
          },
          proposed_links: [],
          status: "pending",
          idempotency_key: `${body.action}-${targetDate}-${Date.now()}`,
          created_at: now.toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).approvalRequests.unshift(approval);
        } else {
          await ctx.supabase.from("approval_requests").insert(approval);
        }
      }

      await recordAuditLog(ctx, {
        action: `planner.${body.action}`,
        entity_type: "calendar_event",
        entity_id: approval?.id ?? targetDate,
        metadata: { blocks: slots.length, staged: Boolean(approval) },
      });

      return ok({ targetDate, existingEvents: dayEvents, suggestedBlocks: slots, approval });
    }

    if (body.action === "weekly_plan") {
      const startDate = body.startDate || formatDateKeyInTz(now, tz);
      const startHour = body.workStartHour ?? 9;
      const endHour = body.workEndHour ?? 20;
      const pendingTasks = snap.tasks
        .filter((t) => t.status !== "done")
        .slice(0, 5);

      const slots: Array<{ title: string; start_at: string; end_at: string; reason: string; location: string }> = [];
      const [sy, sm, sd] = startDate.split("-").map(Number);

      pendingTasks.forEach((task, idx) => {
        const dStr = new Date(Date.UTC(sy, sm - 1, sd + (idx % 5), 12, 0, 0)).toISOString().slice(0, 10);
        const dayBusy = snap.calendarEvents.filter(
          (e) => !e.is_cancelled && formatDateKeyInTz(e.start_at, tz) === dStr
        );
        for (let h = startHour; h <= endHour; h += 2) {
          const startIso = zonedDateTimeToUtcIso(dStr, `${String(h).padStart(2, "0")}:00`, tz);
          const endIso = new Date(new Date(startIso).getTime() + 60 * 60_000).toISOString();
          const sMs = new Date(startIso).getTime();
          const eMs = new Date(endIso).getTime();
          if (!dayBusy.some((b) => sMs < new Date(b.end_at).getTime() && eMs > new Date(b.start_at).getTime())) {
            slots.push({
              title: `Weekly Focus: ${task.title}`,
              start_at: startIso,
              end_at: endIso,
              reason: `${task.priority.toUpperCase()} priority`,
              location: "Study / Focus",
            });
            break;
          }
        }
      });

      let approval: ApprovalRequest | null = null;
      if (body.stageApproval && slots.length > 0) {
        approval = {
          id: crypto.randomUUID(),
          user_id: ctx.userId,
          source: "life_ai",
          action_type: "create_study_schedule",
          title: `Weekly Plan starting ${startDate} (${slots.length} focus block(s))`,
          summary: "Approve to commit conflict-free weekly focus blocks to TimeOS calendar.",
          payload: { title: `Weekly Plan (${startDate})`, sessions: slots },
          proposed_links: [],
          status: "pending",
          idempotency_key: `weekly-plan-${startDate}-${Date.now()}`,
          created_at: now.toISOString(),
        };
        if (ctx.isDemo || !ctx.supabase) {
          getDemoStore(ctx).approvalRequests.unshift(approval);
        } else {
          await ctx.supabase.from("approval_requests").insert(approval);
        }
      }

      return ok({ targetDate: startDate, suggestedBlocks: slots, approval });
    }

    // Study Copilot grounded strictly in course units, assessments, attendance, and relevant notes/docs
    const course = snap.courses.find((c) => c.id === body.courseId);
    if (!course) {
      return ok({ error: "Course not found" }, 404);
    }

    const score = computeCourseScore(
      course,
      snap.assessments,
      snap.gradingScheme.grade_boundaries
    );
    const att = computeAttendanceStats(
      snap.attendanceRecords.filter((r) => r.course_id === course.id),
      course.min_attendance_pct
    );

    const searchTerms = `${course.code} ${course.title} ${body.unitTitle || ""}`;
    const groundedNotes = snap.notes
      .map((n) => ({
        note: n,
        rel: computeKeywordRelevance(searchTerms, n.content_md, n.title),
      }))
      .filter((x) => x.rel >= 0.2 || x.note.tags.some((t) => course.code.toLowerCase().includes(t.toLowerCase())))
      .sort((a, b) => b.rel - a.rel)
      .slice(0, 3);

    const flashcards: Array<{ front: string; back: string; sourceTitle: string }> = [];
    for (const { note } of groundedNotes) {
      const bullets = note.content_md
        .split("\n")
        .map((l) => l.replace(/^[-*#]\s*/, "").trim())
        .filter((l) => l.length > 15);
      for (const line of bullets.slice(0, 3)) {
        flashcards.push({
          front: `Key concept from "${note.title}" (${course.code}) — explain:`,
          back: line,
          sourceTitle: note.title,
        });
      }
    }

    if (flashcards.length === 0) {
      for (const u of course.syllabus_units.filter((x) => !x.completed).slice(0, 3)) {
        flashcards.push({
          front: `${course.code} Unit ${u.unit}: What are the core definitions and problem patterns for "${u.title}"?`,
          back: `Pending syllabus unit (${u.title}). Add detailed BrainOS notes tagged with "${course.code}" to ground specific answers.`,
          sourceTitle: `${course.code} Syllabus`,
        });
      }
    }

    const practiceQuestions = course.syllabus_units.slice(0, 3).map((u, idx) => ({
      id: `pq-${idx}`,
      question: `Explain "${u.title}" (${course.code} Unit ${u.unit}) and work through one numerical or design example.`,
      status: u.completed ? "Review / Active Recall" : "Priority Study",
    }));

    const studySessions = [
      {
        title: `${course.code}: ${body.unitTitle || course.syllabus_units.find((u) => !u.completed)?.title || "Core Revision"}`,
        start_at: new Date(Date.now() + 86400_000).toISOString(),
        end_at: new Date(Date.now() + (86400 + body.hoursAvailable * 3600) * 1000).toISOString(),
        location: "Study Desk",
      },
    ];

    let approval: ApprovalRequest | null = null;
    if (body.stageSchedule) {
      approval = {
        id: crypto.randomUUID(),
        user_id: ctx.userId,
        source: "life_ai",
        action_type: "create_study_schedule",
        title: `Study Copilot Schedule: ${course.code}`,
        summary: `Approve ${studySessions.length} grounded revision session for ${course.title}.`,
        payload: {
          title: `${course.code} Revision Plan`,
          course_code: course.code,
          sessions: studySessions,
        },
        proposed_links: [],
        status: "pending",
        idempotency_key: `copilot-${course.id}-${Date.now()}`,
        created_at: now.toISOString(),
      };
      if (ctx.isDemo || !ctx.supabase) {
        getDemoStore(ctx).approvalRequests.unshift(approval);
      } else {
        await ctx.supabase.from("approval_requests").insert(approval);
      }
    }

    return ok({
      course: `${course.code} — ${course.title}`,
      currentGradeEstimate: score.grade,
      attendanceNote: att.displayPercentage,
      groundedSources: groundedNotes.map((g) => ({ id: g.note.id, title: g.note.title })),
      flashcards,
      practiceQuestions,
      suggestedSessions: studySessions,
      approval,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
