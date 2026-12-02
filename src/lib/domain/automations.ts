import { computeAttendanceStats } from "@/lib/domain/academic";
import { computeMonthlySummary } from "@/lib/domain/finance";
import { getCurrentMonthKey } from "@/lib/utils";
import type { UserDataSnapshot } from "@/lib/ai/tools";
import type {
  ApprovalRequest,
  AutomationRule,
  AutomationRun,
  NotificationItem,
} from "@/types/lifeos";

export interface AutomationEvaluationOutput {
  runs: AutomationRun[];
  notifications: NotificationItem[];
  proposals: ApprovalRequest[];
}

export function evaluateAutomationRules(options: {
  userId: string;
  rules: AutomationRule[];
  existingRuns: AutomationRun[];
  snapshot: UserDataSnapshot;
  now?: Date;
}): AutomationEvaluationOutput {
  const { userId, rules, existingRuns, snapshot, now = new Date() } = options;
  const tz = snapshot.profile.timezone || "Asia/Kolkata";
  const seenKeys = new Set(existingRuns.map((r) => `${r.rule_id}::${r.evaluation_key}`));

  const runs: AutomationRun[] = [];
  const notifications: NotificationItem[] = [];
  const proposals: ApprovalRequest[] = [];

  for (const rule of rules) {
    if (!rule.is_enabled) continue;

    if (rule.trigger_type === "attendance_below_threshold") {
      for (const course of snapshot.courses) {
        const recs = snapshot.attendanceRecords.filter((r) => r.course_id === course.id);
        const snap =
          snapshot.courseAttendanceSnapshots
            ?.filter((s) => s.course_id === course.id)
            .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0] ?? null;
        const stats = computeAttendanceStats(recs, course.min_attendance_pct, snap);
        if (!stats.isShortage || stats.percentage === null) continue;

        const evalKey = `att:${course.id}:${stats.present}/${stats.conducted}`;
        if (seenKeys.has(`${rule.id}::${evalKey}`)) continue;
        seenKeys.add(`${rule.id}::${evalKey}`);

        const msg = `${course.code} attendance is ${stats.percentage}% (${stats.present}/${stats.conducted}), below ${stats.minRequiredPct}% threshold. Attend next ${stats.classesNeededToRecover} class(es).`;
        notifications.push({
          id: crypto.randomUUID(),
          user_id: userId,
          title: `Attendance Warning: ${course.code}`,
          body: msg,
          severity: "warning",
          module: "academics",
          action_url: `/academics?courseId=${encodeURIComponent(course.id)}`,
          is_read: false,
          created_at: now.toISOString(),
        });
        runs.push({
          id: crypto.randomUUID(),
          user_id: userId,
          rule_id: rule.id,
          evaluation_key: evalKey,
          status: "executed",
          message: msg,
          created_at: now.toISOString(),
        });
      }
    } else if (rule.trigger_type === "subscription_renewal_soon") {
      const withinDays = Number(rule.condition_config?.daysBefore ?? 5);
      for (const sub of snapshot.subscriptions.filter((s) => s.is_active)) {
        const diffDays = Math.ceil(
          (new Date(`${sub.next_renewal_date}T00:00:00Z`).getTime() - now.getTime()) / 86_400_000
        );
        if (diffDays < 0 || diffDays > withinDays) continue;

        const evalKey = `sub:${sub.id}:${sub.next_renewal_date}`;
        if (seenKeys.has(`${rule.id}::${evalKey}`)) continue;
        seenKeys.add(`${rule.id}::${evalKey}`);

        const msg = `${sub.name} renews on ${sub.next_renewal_date} (${diffDays} day(s)).`;
        notifications.push({
          id: crypto.randomUUID(),
          user_id: userId,
          title: `Subscription Renewal: ${sub.name}`,
          body: msg,
          severity: "info",
          module: "finance",
          action_url: "/finance",
          is_read: false,
          created_at: now.toISOString(),
        });
        runs.push({
          id: crypto.randomUUID(),
          user_id: userId,
          rule_id: rule.id,
          evaluation_key: evalKey,
          status: "executed",
          message: msg,
          created_at: now.toISOString(),
        });
      }
    } else if (rule.trigger_type === "budget_near_limit") {
      const thresholdPct = Number(rule.condition_config?.thresholdPct ?? 80);
      const monthKey = getCurrentMonthKey(now, tz);
      const summary = computeMonthlySummary(snapshot.transactions, snapshot.budgets, monthKey, now, tz);
      if (
        summary.budgetUtilizationPct !== null &&
        summary.budgetUtilizationPct >= thresholdPct
      ) {
        const evalKey = `budget:${monthKey}:${thresholdPct}`;
        if (!seenKeys.has(`${rule.id}::${evalKey}`)) {
          seenKeys.add(`${rule.id}::${evalKey}`);
          const msg = `Monthly budget utilization reached ${summary.budgetUtilizationPct}% in ${monthKey}.`;
          notifications.push({
            id: crypto.randomUUID(),
            user_id: userId,
            title: `Budget Alert (${monthKey})`,
            body: msg,
            severity: "warning",
            module: "finance",
            action_url: "/finance",
            is_read: false,
            created_at: now.toISOString(),
          });
          runs.push({
            id: crypto.randomUUID(),
            user_id: userId,
            rule_id: rule.id,
            evaluation_key: evalKey,
            status: "executed",
            message: msg,
            created_at: now.toISOString(),
          });
        }
      }
    } else if (rule.trigger_type === "document_expiring_soon") {
      const withinDays = Number(rule.condition_config?.daysBefore ?? 30);
      for (const doc of snapshot.documents) {
        if (!doc.expiry_date) continue;
        const diffDays = Math.ceil(
          (new Date(`${doc.expiry_date}T00:00:00Z`).getTime() - now.getTime()) / 86_400_000
        );
        if (diffDays < 0 || diffDays > withinDays) continue;
        const evalKey = `doc:${doc.id}:${doc.expiry_date}`;
        if (seenKeys.has(`${rule.id}::${evalKey}`)) continue;
        seenKeys.add(`${rule.id}::${evalKey}`);
        const msg = `${doc.title} expires on ${doc.expiry_date}.`;
        notifications.push({
          id: crypto.randomUUID(),
          user_id: userId,
          title: `Document Expiry: ${doc.title}`,
          body: msg,
          severity: "warning",
          module: "vault",
          action_url: `/vault?docId=${encodeURIComponent(doc.id)}`,
          is_read: false,
          created_at: now.toISOString(),
        });
        runs.push({
          id: crypto.randomUUID(),
          user_id: userId,
          rule_id: rule.id,
          evaluation_key: evalKey,
          status: "executed",
          message: msg,
          created_at: now.toISOString(),
        });
      }
    } else if (rule.trigger_type === "interview_scheduled") {
      for (const app of snapshot.jobApplications.filter((j) => j.stage === "interview")) {
        const evalKey = `interview:${app.id}`;
        if (seenKeys.has(`${rule.id}::${evalKey}`)) continue;
        seenKeys.add(`${rule.id}::${evalKey}`);
        const msg = `Proposed interview preparation checklist task for ${app.company} (${app.role}).`;
        proposals.push({
          id: crypto.randomUUID(),
          user_id: userId,
          source: "life_ai",
          action_type: "create_task",
          title: `Prepare for ${app.company} interview`,
          summary: msg,
          payload: {
            title: `Interview prep: ${app.company} (${app.role})`,
            priority: "high",
            due_at: app.deadline_at ?? null,
            description: `Generated by Automation Rule: ${rule.name}`,
          },
          proposed_links: [{ target_type: "job_application", target_id: app.id }],
          status: "pending",
          idempotency_key: `auto-${rule.id}-${evalKey}`,
          created_at: now.toISOString(),
        });
        runs.push({
          id: crypto.randomUUID(),
          user_id: userId,
          rule_id: rule.id,
          evaluation_key: evalKey,
          status: "executed",
          message: msg,
          created_at: now.toISOString(),
        });
      }
    } else if (rule.trigger_type === "exam_upcoming") {
      const horizonMs = now.getTime() + 14 * 86_400_000;
      for (const ev of snapshot.calendarEvents.filter(
        (e) =>
          e.category === "exam" &&
          new Date(e.start_at).getTime() >= now.getTime() &&
          new Date(e.start_at).getTime() <= horizonMs
      )) {
        const evalKey = `exam:${ev.id}:${ev.start_at.slice(0, 10)}`;
        if (seenKeys.has(`${rule.id}::${evalKey}`)) continue;
        seenKeys.add(`${rule.id}::${evalKey}`);
        const msg = `Proposed revision block for upcoming exam ${ev.title}.`;
        proposals.push({
          id: crypto.randomUUID(),
          user_id: userId,
          source: "life_ai",
          action_type: "create_task",
          title: `Revision plan: ${ev.title}`,
          summary: msg,
          payload: {
            title: `Revise syllabus for ${ev.title}`,
            priority: "high",
            due_at: ev.start_at,
            description: `Generated by Automation Rule: ${rule.name}`,
          },
          proposed_links: [],
          status: "pending",
          idempotency_key: `auto-${rule.id}-${evalKey}`,
          created_at: now.toISOString(),
        });
        runs.push({
          id: crypto.randomUUID(),
          user_id: userId,
          rule_id: rule.id,
          evaluation_key: evalKey,
          status: "executed",
          message: msg,
          created_at: now.toISOString(),
        });
      }
    }
  }

  return { runs, notifications, proposals };
}
