import { z } from "zod";
import { computeAttendanceStats, computeSemesterSgpa } from "@/lib/domain/academic";
import { analyzeJobRequirements } from "@/lib/domain/career";
import {
  computeCategoryBreakdown,
  computeMonthlySummary,
} from "@/lib/domain/finance";
import { computeHabitStreak } from "@/lib/domain/habits";
import { computeKeywordRelevance } from "@/lib/domain/rag";
import { wrapUntrustedDocumentForPrompt } from "@/lib/security/sanitize";
import { formatCurrencyMinor, getCurrentMonthKey, parseToMinorUnits } from "@/lib/utils";
import type {
  Assessment,
  AttendanceRecord,
  Budget,
  CalendarEvent,
  Category,
  Course,
  GradingScheme,
  Habit,
  HabitLog,
  JobApplication,
  KnowledgeNote,
  Skill,
  Subscription,
  TaskItem,
  Transaction,
  UserProfile,
  VaultDocument,
} from "@/types/lifeos";

export interface UserDataSnapshot {
  profile: UserProfile;
  transactions: Transaction[];
  categories: Category[];
  budgets: Budget[];
  subscriptions: Subscription[];
  tasks: TaskItem[];
  calendarEvents: CalendarEvent[];
  courses: Course[];
  assessments: Assessment[];
  attendanceRecords: AttendanceRecord[];
  gradingScheme: Pick<GradingScheme, "grade_boundaries">;
  habits: Habit[];
  habitLogs: HabitLog[];
  documents: VaultDocument[];
  notes: KnowledgeNote[];
  skills: Skill[];
  jobApplications: JobApplication[];
}

export interface ToolInvocationRecord {
  tool: string;
  mode: "read_only" | "write_proposal";
  input: Record<string, unknown>;
  outputSummary: string;
}

export interface DocumentCitation {
  sourceType: "document" | "note";
  id: string;
  title: string;
  excerpt: string;
  score: number;
}

export interface ProposedWriteAction {
  action_type: "create_transaction" | "create_task" | "create_calendar_event";
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  idempotency_key: string;
}

export const READ_ONLY_TOOL_NAMES = [
  "get_expense_summary",
  "get_budget_status",
  "get_upcoming_events",
  "get_pending_tasks",
  "calculate_sgpa",
  "calculate_attendance",
  "search_documents",
  "get_habit_statistics",
  "analyze_job_requirements",
] as const;

export const WRITE_PROPOSAL_TOOL_NAMES = [
  "propose_transaction",
  "propose_task",
  "propose_calendar_event",
] as const;

export const ProposeTransactionSchema = z.object({
  type: z.enum(["expense", "income", "refund"]),
  amount_minor: z.number().int().positive(),
  merchant: z.string().min(1).max(100),
  payment_method: z.string().default("upi"),
  category_name: z.string().optional(),
  occurred_at: z.string().optional(),
});

export const ProposeTaskSchema = z.object({
  title: z.string().min(1).max(200),
  priority: z.enum(["low", "medium", "high", "urgent"]).default("medium"),
  due_at: z.string().optional(),
  tags: z.array(z.string()).default([]),
});

export const ProposeCalendarEventSchema = z.object({
  title: z.string().min(1).max(200),
  start_at: z.string(),
  end_at: z.string(),
  category: z.enum(["general", "exam", "deadline", "interview", "travel", "study", "personal"]).default("general"),
  location: z.string().default(""),
});

/**
 * Executes strictly scoped, read-only deterministic backend tools and/or
 * creates validated write proposals requiring explicit user approval.
 */
export function runDeterministicLifeAiQuery(
  prompt: string,
  snapshot: UserDataSnapshot
): {
  answer: string;
  toolsUsed: ToolInvocationRecord[];
  citations: DocumentCitation[];
  proposals: ProposedWriteAction[];
  untrustedContextForLlm: string;
} {
  const lower = prompt.toLowerCase();
  const monthKey = getCurrentMonthKey();
  const currency = snapshot.profile.currency || "INR";
  const locale = snapshot.profile.locale || "en-IN";
  const toolsUsed: ToolInvocationRecord[] = [];
  const citations: DocumentCitation[] = [];
  const proposals: ProposedWriteAction[] = [];
  const sections: string[] = [];
  const contextBlocks: string[] = [];

  // 1. Finance & Subscriptions
  if (/spend|spent|expense|food|budget|income|savings|money|subscription|renew/.test(lower)) {
    const summary = computeMonthlySummary(snapshot.transactions, snapshot.budgets, monthKey);
    const categories = computeCategoryBreakdown(
      snapshot.transactions,
      snapshot.categories,
      snapshot.budgets,
      monthKey
    );

    toolsUsed.push({
      tool: "get_expense_summary",
      mode: "read_only",
      input: { monthKey },
      outputSummary: `Net spend ${formatCurrencyMinor(summary.netExpenseMinor, currency, locale)}, Income ${formatCurrencyMinor(summary.incomeMinor, currency, locale)}`,
    });
    toolsUsed.push({
      tool: "get_budget_status",
      mode: "read_only",
      input: { monthKey },
      outputSummary: `Remaining budget: ${summary.remainingBudgetMinor !== null ? formatCurrencyMinor(summary.remainingBudgetMinor, currency, locale) : "No budget set"}`,
    });

    const foodCat = categories.find((c) => c.name.toLowerCase().includes("food"));
    if (lower.includes("food") && foodCat) {
      const foodBudgetStr = foodCat.budgetLimitMinor
        ? ` out of your ${formatCurrencyMinor(foodCat.budgetLimitMinor, currency, locale)} Food & Dining budget (${foodCat.utilizationPct}% used)`
        : "";
      sections.push(
        `**Food & Dining (${monthKey}):** You spent **${formatCurrencyMinor(foodCat.spentMinor, currency, locale)}**${foodBudgetStr}.`
      );
    }

    sections.push(
      `**Monthly Finance Summary (${monthKey}):** Income **${formatCurrencyMinor(summary.incomeMinor, currency, locale)}**, Net Expenses **${formatCurrencyMinor(summary.netExpenseMinor, currency, locale)}**, Savings Rate **${summary.savingsRatePct}%**` +
        (summary.remainingBudgetMinor !== null
          ? `, Remaining Budget **${formatCurrencyMinor(summary.remainingBudgetMinor, currency, locale)}**.`
          : ".")
    );

    if (/subscription|renew/.test(lower)) {
      const activeSubs = snapshot.subscriptions.filter((s) => s.is_active);
      if (activeSubs.length > 0) {
        const subLines = activeSubs.map(
          (s) =>
            `- **${s.name}**: ${formatCurrencyMinor(s.amount_minor, s.currency, locale)} (${s.billing_cycle}, renews \`${s.next_renewal_date}\`)`
        );
        sections.push(`**Active Subscriptions:**\n${subLines.join("\n")}`);
      } else {
        sections.push("No active subscriptions found.");
      }
    }
  }

  // 2. Tasks, Deadlines & Calendar Events
  if (/deadline|task|event|schedule|upcoming|study|plan|week|calendar|exam/.test(lower)) {
    const now = Date.now();
    const upcomingEvents = snapshot.calendarEvents
      .filter((e) => new Date(e.end_at).getTime() >= now)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
      .slice(0, 5);
    const pendingTasks = snapshot.tasks
      .filter((t) => t.status !== "done")
      .sort((a, b) => (a.due_at || "9999").localeCompare(b.due_at || "9999"))
      .slice(0, 6);

    toolsUsed.push({
      tool: "get_upcoming_events",
      mode: "read_only",
      input: { limit: 5 },
      outputSummary: `${upcomingEvents.length} upcoming events`,
    });
    toolsUsed.push({
      tool: "get_pending_tasks",
      mode: "read_only",
      input: { limit: 6 },
      outputSummary: `${pendingTasks.length} pending tasks`,
    });

    if (upcomingEvents.length > 0) {
      sections.push(
        `**Upcoming Calendar Events:**\n${upcomingEvents
          .map((e) => `- **${e.title}** (${e.category}) — ${e.start_at.slice(0, 10)}${e.location ? ` @ ${e.location}` : ""}`)
          .join("\n")}`
      );
    }
    if (pendingTasks.length > 0) {
      sections.push(
        `**Pending Tasks & Deadlines:**\n${pendingTasks
          .map((t) => `- [${t.priority.toUpperCase()}] **${t.title}**${t.due_at ? ` (due ${t.due_at.slice(0, 10)})` : ""}`)
          .join("\n")}`
      );
    }
  }

  // 3. AcademicOS SGPA & Attendance
  if (/sgpa|cgpa|grade|marks|attendance|course|isa|esa/.test(lower)) {
    const sgpa = computeSemesterSgpa(
      snapshot.courses,
      snapshot.assessments,
      snapshot.gradingScheme
    );
    toolsUsed.push({
      tool: "calculate_sgpa",
      mode: "read_only",
      input: { courses: snapshot.courses.length },
      outputSummary: `Projected SGPA ${sgpa.sgpa} across ${sgpa.totalCredits} credits`,
    });

    const attSummaries = snapshot.courses.map((course) => {
      const records = snapshot.attendanceRecords.filter((r) => r.course_id === course.id);
      const stats = computeAttendanceStats(records, course.min_attendance_pct);
      return { course, stats };
    });

    toolsUsed.push({
      tool: "calculate_attendance",
      mode: "read_only",
      input: { courses: snapshot.courses.length },
      outputSummary: `Evaluated attendance for ${attSummaries.length} courses`,
    });

    sections.push(
      `**AcademicOS Summary:** Projected SGPA is **${sgpa.sgpa.toFixed(2)}** (${sgpa.totalCredits} graded credits).\n` +
        sgpa.courseResults
          .map((cr) => `- **${cr.code} ${cr.title}**: ${cr.projectedPercentage}% (${cr.grade})`)
          .join("\n")
    );

    const shortages = attSummaries.filter((a) => a.stats.isShortage);
    if (shortages.length > 0 || lower.includes("attendance")) {
      sections.push(
        `**Attendance Status:**\n${attSummaries
          .map(
            ({ course, stats }) =>
              `- **${course.code}**: ${stats.percentage}% (${stats.present + stats.excused}/${stats.conducted}) — ${
                stats.isShortage
                  ? `Needs ${stats.classesNeededToRecover} consecutive classes for ${stats.minRequiredPct}%`
                  : `Safe to skip ${stats.safeToSkipClasses} class(es)`
              }`
          )
          .join("\n")}`
      );
    }
  }

  // 4. Habits & Weekly Summary
  if (/habit|streak|weekly|progress|summary|routine/.test(lower)) {
    const habitLines = snapshot.habits.map((h) => {
      const logs = snapshot.habitLogs.filter((l) => l.habit_id === h.id);
      const streak = computeHabitStreak(logs);
      return `- **${h.name}**: ${streak.currentStreak}-day streak (30d consistency: ${streak.consistency30Pct}%)`;
    });

    toolsUsed.push({
      tool: "get_habit_statistics",
      mode: "read_only",
      input: { habitCount: snapshot.habits.length },
      outputSummary: `Computed streaks for ${snapshot.habits.length} habits`,
    });

    sections.push(`**HabitOS Progress:**\n${habitLines.join("\n")}`);
  }

  // 5. CareerOS JD / Resume Comparison
  if (/resume|job|jd|skill|career|interview|eligibility|compare/.test(lower)) {
    const sgpa = computeSemesterSgpa(
      snapshot.courses,
      snapshot.assessments,
      snapshot.gradingScheme
    );
    const targetApp = snapshot.jobApplications[0];
    const jdText = targetApp?.job_description || prompt;
    const analysis = analyzeJobRequirements(
      jdText,
      snapshot.skills,
      sgpa.sgpa || null,
      targetApp?.min_cgpa ?? null
    );

    toolsUsed.push({
      tool: "analyze_job_requirements",
      mode: "read_only",
      input: { application: targetApp?.company ?? "custom_text" },
      outputSummary: `${analysis.matchScorePct}% skill match`,
    });

    sections.push(
      `**CareerOS Skill-Gap Analysis${targetApp ? ` (${targetApp.company} — ${targetApp.role})` : ""}:**\n` +
        `- Skill Match: **${analysis.matchScorePct}%**\n` +
        `- Matched: ${analysis.matchedSkills.join(", ") || "None"}\n` +
        `- Missing: ${analysis.missingSkills.join(", ") || "None"}\n` +
        `- Eligibility: ${analysis.eligibilityNote}`
    );
  }

  // 6. Document & Note Search (RAG)
  if (/find|receipt|document|note|vault|brain|ticket|certificate|laptop|where is/.test(lower) || sections.length === 0) {
    const docMatches = snapshot.documents
      .map((d) => ({
        sourceType: "document" as const,
        id: d.id,
        title: d.title,
        excerpt: d.summary || d.extracted_text.slice(0, 220),
        fullText: `${d.title}\n${d.summary}\n${d.extracted_text}`,
        score: computeKeywordRelevance(prompt, `${d.title} ${d.category} ${d.tags.join(" ")} ${d.summary} ${d.extracted_text}`),
      }))
      .filter((m) => m.score > 0);

    const noteMatches = snapshot.notes
      .map((n) => ({
        sourceType: "note" as const,
        id: n.id,
        title: n.title,
        excerpt: n.content_md.slice(0, 220),
        fullText: `${n.title}\n${n.content_md}`,
        score: computeKeywordRelevance(prompt, `${n.title} ${n.tags.join(" ")} ${n.content_md}`),
      }))
      .filter((m) => m.score > 0);

    const combined = [...docMatches, ...noteMatches]
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    toolsUsed.push({
      tool: "search_documents",
      mode: "read_only",
      input: { query: prompt.slice(0, 80) },
      outputSummary: `${combined.length} matching source(s)`,
    });

    for (const m of combined) {
      citations.push({
        sourceType: m.sourceType,
        id: m.id,
        title: m.title,
        excerpt: m.excerpt,
        score: m.score,
      });
      contextBlocks.push(wrapUntrustedDocumentForPrompt(m.title, m.fullText));
    }

    if (combined.length > 0) {
      sections.push(
        `**Referenced VaultOS & BrainOS Sources:**\n${combined
          .map((c) => `- [${c.sourceType.toUpperCase()}] **${c.title}** — ${c.excerpt.slice(0, 140)}`)
          .join("\n")}`
      );
    }
  }

  // 7. Write Proposals (strictly require explicit user approval!)
  if (/\b(log|add|create|record|schedule|remind)\b/.test(lower)) {
    const amountMatch = prompt.match(/(?:₹|rs\.?|inr|\$)?\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
    if (/(expense|spent|paid|transaction|coffee|lunch|dinner|uber)/.test(lower) && amountMatch?.[1]) {
      try {
        const amountMinor = parseToMinorUnits(amountMatch[1], currency);
        const merchant = prompt.replace(/.*?\b(?:at|to|for|on)\b\s+/i, "").slice(0, 40).trim() || "Quick Expense";
        const validated = ProposeTransactionSchema.parse({
          type: "expense",
          amount_minor: amountMinor,
          merchant,
          payment_method: "upi",
          occurred_at: new Date().toISOString(),
        });
        proposals.push({
          action_type: "create_transaction",
          title: `Log expense: ${validated.merchant} (${formatCurrencyMinor(validated.amount_minor, currency, locale)})`,
          summary: "Pending your approval before committing to FinanceOS ledger.",
          payload: validated,
          idempotency_key: `ai-tx-${Date.now()}-${validated.amount_minor}`,
        });
        toolsUsed.push({
          tool: "propose_transaction",
          mode: "write_proposal",
          input: validated,
          outputSummary: "Created pending approval request",
        });
      } catch {
        // Ignore invalid proposal parse
      }
    } else if (/(task|todo|remind me|assignment)/.test(lower)) {
      const cleanedTitle = prompt.replace(/^(add|create|schedule|remind me to)\s+/i, "").slice(0, 120).trim();
      if (cleanedTitle) {
        const validated = ProposeTaskSchema.parse({
          title: cleanedTitle,
          priority: "medium",
          due_at: new Date(Date.now() + 86400_000).toISOString(),
          tags: ["lifeai"],
        });
        proposals.push({
          action_type: "create_task",
          title: `Create task: ${validated.title}`,
          summary: "Pending your approval before adding to TimeOS.",
          payload: validated,
          idempotency_key: `ai-task-${Date.now()}`,
        });
        toolsUsed.push({
          tool: "propose_task",
          mode: "write_proposal",
          input: validated,
          outputSummary: "Created pending approval request",
        });
      }
    } else if (/(event|meeting|calendar|exam)/.test(lower)) {
      const cleanedTitle = prompt.replace(/^(add|create|schedule)\s+/i, "").slice(0, 120).trim();
      const start = new Date(Date.now() + 86400_000);
      const end = new Date(start.getTime() + 3600_000);
      const validated = ProposeCalendarEventSchema.parse({
        title: cleanedTitle || "Scheduled Event",
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        category: "general",
      });
      proposals.push({
        action_type: "create_calendar_event",
        title: `Schedule event: ${validated.title}`,
        summary: "Pending your approval before adding to Calendar.",
        payload: validated,
        idempotency_key: `ai-ev-${Date.now()}`,
      });
      toolsUsed.push({
        tool: "propose_calendar_event",
        mode: "write_proposal",
        input: validated,
        outputSummary: "Created pending approval request",
      });
    }
  }

  const answer =
    sections.length > 0
      ? sections.join("\n\n")
      : "I checked your LifeOS workspace using read-only tools. Try asking about your monthly spending, upcoming deadlines, semester SGPA, attendance, subscriptions, habits, or documents.";

  return {
    answer,
    toolsUsed,
    citations,
    proposals,
    untrustedContextForLlm: contextBlocks.join("\n\n"),
  };
}
