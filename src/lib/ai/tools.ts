import { z } from "zod";
import {
  getAuthoritativeTimetableSnapshot,
  isTimetableClassEvent,
} from "@/lib/data/timetable";
import {
  computeActualAndProjectedCgpa,
  computeAttendanceStats,
  computeSemesterSgpa,
} from "@/lib/domain/academic";
import { analyzeJobRequirements } from "@/lib/domain/career";
import {
  computeCategoryBreakdown,
  computeMonthlySummary,
  filterTransactions,
  getPreviousMonthKey,
} from "@/lib/domain/finance";
import { computeHabitStreak } from "@/lib/domain/habits";
import {
  computeKeywordRelevance,
  MIN_RAG_RELEVANCE_THRESHOLD,
} from "@/lib/domain/rag";
import { wrapUntrustedDocumentForPrompt } from "@/lib/security/sanitize";
import {
  formatCurrencyMinor,
  formatDateKeyInTz,
  formatTimeInTz,
  getCurrentMonthKey,
  parseToMinorUnits,
} from "@/lib/utils";
import type {
  Assessment,
  AttendanceRecord,
  Budget,
  CalendarEvent,
  Category,
  Course,
  CourseAttendanceSnapshot,
  GradingScheme,
  Habit,
  HabitLog,
  JobApplication,
  KnowledgeNote,
  Semester,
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
  semesters?: Semester[];
  courses: Course[];
  assessments: Assessment[];
  attendanceRecords: AttendanceRecord[];
  courseAttendanceSnapshots?: CourseAttendanceSnapshot[];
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

export type LifeAiActionType =
  | "create_transaction"
  | "create_task"
  | "create_calendar_event"
  | "create_note"
  | "create_study_schedule"
  | "create_habit_log"
  | "update_record";

export interface ProposedWriteAction {
  action_type: LifeAiActionType;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  idempotency_key: string;
}

export const READ_ONLY_TOOL_NAMES = [
  "get_expense_summary",
  "compare_monthly_expenses",
  "get_budget_status",
  "get_savings_and_cashflow",
  "get_upcoming_events",
  "get_pending_tasks",
  "calculate_sgpa",
  "calculate_required_esa",
  "calculate_attendance",
  "search_documents",
  "get_habit_statistics",
  "analyze_job_requirements",
] as const;

export const WRITE_PROPOSAL_TOOL_NAMES = [
  "propose_transaction",
  "propose_task",
  "propose_calendar_event",
  "propose_note",
  "propose_study_schedule",
  "propose_habit_log",
  "propose_record_update",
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

export const ProposeNoteSchema = z.object({
  title: z.string().min(1).max(200),
  content_md: z.string().min(1).max(12000),
  folder: z.string().max(60).default("General"),
  tags: z.array(z.string()).default(["lifeai"]),
});

export const ProposeStudyScheduleSchema = z.object({
  title: z.string().min(1).max(200),
  course_code: z.string().max(30).default(""),
  sessions: z
    .array(
      z.object({
        title: z.string().min(1).max(160),
        start_at: z.string(),
        end_at: z.string(),
        location: z.string().default("Study Desk"),
      })
    )
    .min(1)
    .max(10),
});

export const ProposeHabitLogSchema = z.object({
  habit_id: z.string().optional(),
  habit_name: z.string().min(1).max(120),
  log_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  completed: z.boolean().default(true),
  notes: z.string().max(400).default(""),
});

export const ProposeRecordUpdateSchema = z.object({
  entity_type: z.enum(["task", "note", "calendar_event"]),
  entity_id: z.string().min(1),
  updates: z.object({
    title: z.string().min(1).max(200).optional(),
    status: z.enum(["todo", "in_progress", "done", "cancelled"]).optional(),
    priority: z.enum(["low", "medium", "high", "urgent"]).optional(),
    content_md: z.string().max(12000).optional(),
    tags: z.array(z.string()).optional(),
  }),
});

const MONTH_NAMES: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

/**
 * Extracts all YYYY-MM month keys referenced in a text string (in appearance order).
 */
export function extractAllMonthKeysFromQuery(
  query: string,
  referenceDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): string[] {
  const currentMonthKey = getCurrentMonthKey(referenceDate, timezone);
  const currentYear = Number(currentMonthKey.split("-")[0]);
  const currentMonth = Number(currentMonthKey.split("-")[1]);
  const lower = query.toLowerCase();
  const found: string[] = [];
  const pushUnique = (k: string) => {
    if (!found.includes(k)) found.push(k);
  };

  if (/\b(last|previous)\s+month\b/.test(lower)) {
    pushUnique(getPreviousMonthKey(currentMonthKey));
  }
  if (/\b(this|current)\s+month\b/.test(lower)) {
    pushUnique(currentMonthKey);
  }

  for (const m of lower.matchAll(/\b(20\d{2})-(0[1-9]|1[0-2])\b/g)) {
    pushUnique(`${m[1]}-${m[2]}`);
  }

  const monthRegex =
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\b(?:\s*(?:,|\s)?\s*(20\d{2}))?/gi;
  for (const mMatch of lower.matchAll(monthRegex)) {
    const monthNum = MONTH_NAMES[mMatch[1].toLowerCase()];
    let yearNum = mMatch[2] ? Number(mMatch[2]) : currentYear;
    if (!mMatch[2] && monthNum > currentMonth) {
      yearNum = currentYear - 1;
    }
    pushUnique(`${yearNum}-${String(monthNum).padStart(2, "0")}`);
  }

  return found;
}

/**
 * Extracts a YYYY-MM month key from natural language queries such as
 * "November 2026", "Nov 26", "2026-11", "last month", or "this month".
 */
export function extractMonthKeyFromQuery(
  query: string,
  referenceDate: Date = new Date(),
  timezone: string = "Asia/Kolkata"
): string {
  const keys = extractAllMonthKeysFromQuery(query, referenceDate, timezone);
  return keys[0] ?? getCurrentMonthKey(referenceDate, timezone);
}

const WEEKDAY_NUM_MAP: Record<string, number> = {
  sunday: 0, sun: 0,
  monday: 1, mon: 1,
  tuesday: 2, tue: 2, tues: 2,
  wednesday: 3, wed: 3,
  thursday: 4, thu: 4, thurs: 4,
  friday: 5, fri: 5,
  saturday: 6, sat: 6,
};

export function addDaysToYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

export function getWeekdayIndexFromYmd(ymd: string): number {
  const [y, m, d] = ymd.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function resolveScheduleQueryDateRange(
  query: string,
  timezone: string = "Asia/Kolkata",
  referenceDate: Date = new Date()
): {
  kind: "single_day" | "range" | "general";
  startYmd: string;
  endYmd: string;
  label: string;
  explicitDateMentioned: boolean;
} {
  const todayYmd = formatDateKeyInTz(referenceDate, timezone);
  const lower = query.toLowerCase();
  const currentYear = Number(todayYmd.slice(0, 4));

  if (/\byesterday\b/.test(lower)) {
    const d = addDaysToYmd(todayYmd, -1);
    return { kind: "single_day", startYmd: d, endYmd: d, label: "Yesterday", explicitDateMentioned: true };
  }
  if (/\btomorrow\b/.test(lower)) {
    const d = addDaysToYmd(todayYmd, 1);
    return { kind: "single_day", startYmd: d, endYmd: d, label: "Tomorrow", explicitDateMentioned: true };
  }
  if (/\bnext\s+week\b/.test(lower)) {
    const dow = getWeekdayIndexFromYmd(todayYmd);
    const daysUntilNextMon = dow === 0 ? 1 : 8 - dow;
    const startYmd = addDaysToYmd(todayYmd, daysUntilNextMon);
    const endYmd = addDaysToYmd(startYmd, 6);
    return { kind: "range", startYmd, endYmd, label: "Next Week", explicitDateMentioned: true };
  }
  if (/\bthis\s+week\b/.test(lower)) {
    const dow = getWeekdayIndexFromYmd(todayYmd);
    const daysSinceMon = dow === 0 ? 6 : dow - 1;
    const startYmd = addDaysToYmd(todayYmd, -daysSinceMon);
    const endYmd = addDaysToYmd(startYmd, 6);
    return { kind: "range", startYmd, endYmd, label: "This Week", explicitDateMentioned: true };
  }

  // Explicit ISO date (YYYY-MM-DD)
  const isoMatch = lower.match(/\b(20\d{2})-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
  if (isoMatch) {
    const d = `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
    return { kind: "single_day", startYmd: d, endYmd: d, label: d, explicitDateMentioned: true };
  }

  // Day Month or Month Day (e.g. "5 Dec 2026", "December 5")
  const dmyMatch = lower.match(
    /\b(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?\s+(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)(?:\s*,?\s*(20\d{2}))?\b/i
  );
  if (dmyMatch) {
    const monthNum = MONTH_NAMES[dmyMatch[2].toLowerCase()];
    const yearNum = dmyMatch[3] ? Number(dmyMatch[3]) : currentYear;
    const d = `${yearNum}-${String(monthNum).padStart(2, "0")}-${String(Number(dmyMatch[1])).padStart(2, "0")}`;
    return { kind: "single_day", startYmd: d, endYmd: d, label: d, explicitDateMentioned: true };
  }
  const mdyMatch = lower.match(
    /\b(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)\s+(0?[1-9]|[12]\d|3[01])(?:st|nd|rd|th)?(?:\s*,?\s*(20\d{2}))?\b/i
  );
  if (mdyMatch) {
    const monthNum = MONTH_NAMES[mdyMatch[1].toLowerCase()];
    const yearNum = mdyMatch[3] ? Number(mdyMatch[3]) : currentYear;
    const d = `${yearNum}-${String(monthNum).padStart(2, "0")}-${String(Number(mdyMatch[2])).padStart(2, "0")}`;
    return { kind: "single_day", startYmd: d, endYmd: d, label: d, explicitDateMentioned: true };
  }

  // Named weekday ("next Monday", "on Wednesday", "this Friday")
  const wdMatch = lower.match(
    /\b(?:(next|this|on)\s+)?(monday|mon|tuesday|tues|tue|wednesday|wed|thursday|thurs|thu|friday|fri|saturday|sat|sunday|sun)\b/i
  );
  if (wdMatch) {
    const targetDow = WEEKDAY_NUM_MAP[wdMatch[2].toLowerCase()];
    if (targetDow !== undefined) {
      const todayDow = getWeekdayIndexFromYmd(todayYmd);
      let delta = (targetDow - todayDow + 7) % 7;
      if (wdMatch[1]?.toLowerCase() === "next" && delta === 0) {
        delta = 7;
      }
      const d = addDaysToYmd(todayYmd, delta);
      const dayLabel = wdMatch[2].charAt(0).toUpperCase() + wdMatch[2].slice(1);
      return {
        kind: "single_day",
        startYmd: d,
        endYmd: d,
        label: wdMatch[1] ? `${wdMatch[1]} ${dayLabel}` : dayLabel,
        explicitDateMentioned: true,
      };
    }
  }

  if (/\btoday\b/.test(lower)) {
    return { kind: "single_day", startYmd: todayYmd, endYmd: todayYmd, label: "Today", explicitDateMentioned: true };
  }

  return { kind: "general", startYmd: todayYmd, endYmd: todayYmd, label: "Today", explicitDateMentioned: false };
}

function detectCategoryFilter(text: string): { key: "food" | "grocer" | "travel" | "education" | "subscription"; label: string; matchWord: string } | null {
  const l = text.toLowerCase();
  if (/\b(food|dining|restaurant|swiggy|zomato|cafe|mess|meal|lunch|dinner)\b/.test(l)) {
    return { key: "food", label: "Food & Dining", matchWord: "food" };
  }
  if (/\b(grocer|groceries|blinkit|zepto|instamart|supermarket)\b/.test(l)) {
    return { key: "grocer", label: "Groceries", matchWord: "grocer" };
  }
  if (/\b(travel|transport|flight|train|ticket|uber|ola|metro|cab)\b/.test(l)) {
    return { key: "travel", label: "Transport & Travel", matchWord: "travel" };
  }
  if (/\b(book|books|education|tuition|course|exam fee)\b/.test(l)) {
    return { key: "education", label: "Education & Books", matchWord: "education" };
  }
  if (/\b(subscription|subscriptions|spotify|netflix|copilot)\b/.test(l)) {
    return { key: "subscription", label: "Subscriptions", matchWord: "subscription" };
  }
  return null;
}

/**
 * Executes strictly scoped, read-only deterministic backend tools and/or
 * creates validated write proposals requiring explicit user approval.
 */
export function runDeterministicLifeAiQuery(
  prompt: string,
  snapshot: UserDataSnapshot,
  historyContext?: string | string[]
): {
  answer: string;
  toolsUsed: ToolInvocationRecord[];
  citations: DocumentCitation[];
  proposals: ProposedWriteAction[];
  calculationsExplanation: string[];
  untrustedContextForLlm: string;
} {
  const promptLower = prompt.toLowerCase().trim();
  const prevTurns = Array.isArray(historyContext)
    ? historyContext.filter(Boolean)
    : historyContext
      ? [historyContext]
      : [];
  const latestPrevTurn = prevTurns[prevTurns.length - 1] ?? "";
  const prevLower = latestPrevTurn.toLowerCase();

  const tz = snapshot.profile.timezone || "Asia/Kolkata";
  const currentMonthKey = getCurrentMonthKey(new Date(), tz);
  const currency = snapshot.profile.currency || "INR";
  const locale = snapshot.profile.locale || "en-IN";
  const toolsUsed: ToolInvocationRecord[] = [];
  const citations: DocumentCitation[] = [];
  const proposals: ProposedWriteAction[] = [];
  const sections: string[] = [];
  const calculationsExplanation: string[] = [];
  const contextBlocks: string[] = [];

  // Unsupported external action check (never pretend to execute external actions)
  if (
    /\b(transfer\s+money|send\s+(?:₹|\$|rs|inr|money)|wire\s+funds|auto[-\s]?apply|submit\s+my\s+application|weather|stock\s+price|bitcoin|btc\s+price|send\s+email)\b/.test(
      promptLower
    )
  ) {
    return {
      answer:
        "I cannot execute live external actions (such as banking transfers, external email/job submissions, or live market/weather feeds). LifeAI operates strictly on your LifeOS workspace via read-only tools and staged approval proposals.",
      toolsUsed,
      citations,
      proposals,
      calculationsExplanation: ["Blocked unsupported external capability request."],
      untrustedContextForLlm: "",
    };
  }

  // Month resolution: prioritize explicit months in the current prompt first!
  const promptMonths = extractAllMonthKeysFromQuery(prompt, new Date(), tz);
  const prevMonths = latestPrevTurn ? extractAllMonthKeysFromQuery(latestPrevTurn, new Date(), tz) : [];

  const isComparison = /\b(compare|versus|vs\.?|difference\s+between|trend)\b/.test(promptLower);
  const isFollowUpPhrase =
    /^(and|what about|how about|same for|also|instead|now for|versus|vs\b|or\s+in)\b/i.test(promptLower) ||
    (promptMonths.length > 0 && prompt.split(/\s+/).length <= 7);

  // Domain intent detection (prompt first, inheriting from prior turn on follow-up)
  const financeRegex = /spend|spent|expense|food|grocer|travel|budget|income|savings|money|subscription|renew|how much/;
  const scheduleRegex =
    /deadline|task|event|schedule|upcoming|study|plan|week|calendar|exam(?:ination)?|class|classes|timetable|free\s*period|am\s+i\s+free|lecture|lab(?:oratory)?|faculty|tomorrow|today|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|overlap|conflict|clash|classes?\s+(?:are\s+)?left|remaining\s+classes/;
  const academicRegex = /sgpa|cgpa|grade|marks|attendance|course|isa|esa/;
  const habitRegex = /habit|streak|weekly|progress|routine/;
  const careerRegex = /resume|job|jd|skill|career|interview|eligibility/;
  const docsRegex = /find|receipt|document|note|vault|brain|ticket|certificate|laptop|where is|algorithm|deadlock/;
  const writeRegex = /\b(log|add|create|record|schedule|remind)\b/;

  const promptHasExplicitDomain =
    financeRegex.test(promptLower) ||
    scheduleRegex.test(promptLower) ||
    academicRegex.test(promptLower) ||
    habitRegex.test(promptLower) ||
    careerRegex.test(promptLower) ||
    docsRegex.test(promptLower) ||
    writeRegex.test(promptLower);

  // Clarification guard for genuinely ambiguous short queries without prior topic
  const categoryInPrompt = detectCategoryFilter(promptLower);
  const categoryInPrev = prevLower ? detectCategoryFilter(prevLower) : null;

  if (
    (/\b(compare\s+(those|them|it)|check\s+it|how\s+much\??$)\b/.test(promptLower) && !latestPrevTurn) ||
    (isFollowUpPhrase && !promptHasExplicitDomain && !latestPrevTurn)
  ) {
    return {
      answer:
        'Could you clarify what you would like me to check? For example, ask about an expense category and month (e.g., *"How much did I spend on food in November 2026?"*), **SGPA & attendance**, **upcoming deadlines**, or **VaultOS documents**.',
      toolsUsed,
      citations,
      proposals,
      calculationsExplanation: ["Requested user clarification for ambiguous query without prior context."],
      untrustedContextForLlm: "",
    };
  }

  const effectiveIsFollowUp = isFollowUpPhrase || (!promptHasExplicitDomain && Boolean(latestPrevTurn));
  const isExplicitWriteOnly =
    /\b(log|add|create|record|schedule|remind)\b/.test(promptLower) &&
    !/\b(how much|total|compare|summary|spent|budget|status|remaining|report|list|show|what|why|analyze|check)\b/.test(
      promptLower
    );
  const useFinance =
    (!isExplicitWriteOnly &&
      (financeRegex.test(promptLower) || Boolean(categoryInPrompt) || isComparison)) ||
    (effectiveIsFollowUp && financeRegex.test(prevLower));
  const useSchedule =
    scheduleRegex.test(promptLower) ||
    (effectiveIsFollowUp && !useFinance && scheduleRegex.test(prevLower));
  const useAcademic =
    academicRegex.test(promptLower) ||
    (effectiveIsFollowUp && !useFinance && academicRegex.test(prevLower));
  const useHabit =
    habitRegex.test(promptLower) ||
    (effectiveIsFollowUp && !useFinance && habitRegex.test(prevLower));
  const useCareer =
    careerRegex.test(promptLower) ||
    (effectiveIsFollowUp && !useFinance && careerRegex.test(prevLower));

  // Active month(s): prompt months first; else inherit prior turn month (not silent current month!)
  let activeMonths: string[] =
    promptMonths.length > 0
      ? promptMonths
      : effectiveIsFollowUp && prevMonths.length > 0
        ? prevMonths
        : [currentMonthKey];

  if (isComparison && activeMonths.length === 1) {
    activeMonths = [activeMonths[0], getPreviousMonthKey(activeMonths[0])];
  }
  const primaryMonthKey = activeMonths[0] ?? currentMonthKey;

  // Active category: prompt category first; else inherit from previous turn if following up on finance
  const activeCategory = categoryInPrompt ?? (effectiveIsFollowUp ? categoryInPrev : null);

  // 1. Finance & Subscriptions (single month + multi-month comparisons + zero-record clarity)
  if (useFinance) {
    if (isComparison && activeMonths.length >= 2) {
      const [mA, mB] = activeMonths;
      const sumA = computeMonthlySummary(snapshot.transactions, snapshot.budgets, mA, new Date(), tz);
      const sumB = computeMonthlySummary(snapshot.transactions, snapshot.budgets, mB, new Date(), tz);

      if (activeCategory) {
        const catsA = computeCategoryBreakdown(snapshot.transactions, snapshot.categories, snapshot.budgets, mA, new Date(), tz);
        const catsB = computeCategoryBreakdown(snapshot.transactions, snapshot.categories, snapshot.budgets, mB, new Date(), tz);
        const valA = catsA.find((c) => c.name.toLowerCase().includes(activeCategory.matchWord))?.spentMinor ?? 0;
        const valB = catsB.find((c) => c.name.toLowerCase().includes(activeCategory.matchWord))?.spentMinor ?? 0;
        const delta = valA - valB;
        sections.push(
          `**${activeCategory.label} Comparison (${mA} vs ${mB}):**\n` +
            `- **${mA}:** **${formatCurrencyMinor(valA, currency, locale)}**\n` +
            `- **${mB}:** **${formatCurrencyMinor(valB, currency, locale)}**\n` +
            `- **Difference:** ${delta >= 0 ? "+" : "-"}${formatCurrencyMinor(Math.abs(delta), currency, locale)}`
        );
      } else {
        const delta = sumA.netExpenseMinor - sumB.netExpenseMinor;
        sections.push(
          `**Monthly Spend Comparison (${mA} vs ${mB}):**\n` +
            `- **${mA}:** Net Expenses **${formatCurrencyMinor(sumA.netExpenseMinor, currency, locale)}**, Income **${formatCurrencyMinor(sumA.incomeMinor, currency, locale)}**\n` +
            `- **${mB}:** Net Expenses **${formatCurrencyMinor(sumB.netExpenseMinor, currency, locale)}**, Income **${formatCurrencyMinor(sumB.incomeMinor, currency, locale)}**\n` +
            `- **Spend Delta:** ${delta >= 0 ? "+" : "-"}${formatCurrencyMinor(Math.abs(delta), currency, locale)}`
        );
      }

      toolsUsed.push({
        tool: "get_expense_summary",
        mode: "read_only",
        input: { compareMonths: [mA, mB], category: activeCategory?.label ?? "all" },
        outputSummary: `Compared ${mA} vs ${mB}`,
      });
      calculationsExplanation.push(
        `Compared cleared, non-duplicate minor-unit totals between ${mA} and ${mB}.`
      );
    } else {
      const summary = computeMonthlySummary(snapshot.transactions, snapshot.budgets, primaryMonthKey, new Date(), tz);
      const categories = computeCategoryBreakdown(
        snapshot.transactions,
        snapshot.categories,
        snapshot.budgets,
        primaryMonthKey,
        new Date(),
        tz
      );

      toolsUsed.push({
        tool: "get_expense_summary",
        mode: "read_only",
        input: { monthKey: primaryMonthKey, category: activeCategory?.label ?? "all" },
        outputSummary: `Net spend ${formatCurrencyMinor(summary.netExpenseMinor, currency, locale)}, Received income ${formatCurrencyMinor(summary.incomeMinor, currency, locale)}`,
      });
      toolsUsed.push({
        tool: "get_budget_status",
        mode: "read_only",
        input: { monthKey: primaryMonthKey },
        outputSummary: `Remaining budget: ${summary.remainingBudgetMinor !== null ? formatCurrencyMinor(summary.remainingBudgetMinor, currency, locale) : "No budget set"}`,
      });

      calculationsExplanation.push(
        `Filtered cleared transactions with occurred_at in ${primaryMonthKey} (excluding future-dated scheduled items and flagged duplicates), summing integer minor units.`
      );

      if (activeCategory) {
        const matchedCat = categories.find((c) =>
          c.name.toLowerCase().includes(activeCategory.matchWord)
        );
        const catDef = snapshot.categories.find((c) =>
          c.name.toLowerCase().includes(activeCategory.matchWord)
        );
        const spent = matchedCat?.spentMinor ?? 0;
        const txCount = catDef
          ? filterTransactions(
              snapshot.transactions,
              {
                monthKey: primaryMonthKey,
                categoryId: catDef.id,
                type: "expense",
              },
              tz
            ).length
          : 0;
        const budgetNote = matchedCat?.budgetLimitMinor
          ? ` out of your ${formatCurrencyMinor(matchedCat.budgetLimitMinor, currency, locale)} budget (${matchedCat.utilizationPct}% used)`
          : "";
        if (txCount === 0 && spent === 0) {
          sections.push(
            `**${activeCategory.label} (${primaryMonthKey}):** **${formatCurrencyMinor(0, currency, locale)}** — no matching cleared ${activeCategory.label.toLowerCase()} transactions were recorded in ${primaryMonthKey}.`
          );
        } else {
          sections.push(
            `**${activeCategory.label} (${primaryMonthKey}):** You spent **${formatCurrencyMinor(spent, currency, locale)}** across ${txCount} transaction(s)${budgetNote}.`
          );
        }
      }

      sections.push(
        `**Monthly Finance Summary (${primaryMonthKey}):** Received Income **${formatCurrencyMinor(summary.incomeMinor, currency, locale)}**` +
          (summary.scheduledIncomeMinor > 0
            ? ` (+ ${formatCurrencyMinor(summary.scheduledIncomeMinor, currency, locale)} scheduled)`
            : "") +
          `, Net Expenses **${formatCurrencyMinor(summary.netExpenseMinor, currency, locale)}**, Savings Rate **${summary.savingsRatePct !== null ? `${summary.savingsRatePct}%` : "N/A"}**` +
          (summary.remainingBudgetMinor !== null
            ? `, Remaining Budget **${formatCurrencyMinor(summary.remainingBudgetMinor, currency, locale)}**.`
            : ".")
      );
    }

    if (/subscription|renew/.test(promptLower) || (effectiveIsFollowUp && /subscription|renew/.test(prevLower))) {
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

  // 2. Tasks, Deadlines, Class Timetable, Labs, Free Periods, Conflicts & Exams
  if (useSchedule) {
    const nowDate = new Date();
    const now = nowDate.getTime();
    const todayYmd = formatDateKeyInTz(nowDate, tz);
    const activeCalendarEvents = snapshot.calendarEvents.filter((e) => !e.is_cancelled);
    const timetableSnap = getAuthoritativeTimetableSnapshot(activeCalendarEvents, tz, nowDate);
    const dateResolution = resolveScheduleQueryDateRange(prompt, tz, nowDate);

    const wantsNextClass = /\bnext\s+class\b|\bupcoming\s+class\b|\bwhat(?:'s|\s+is)\s+next\b/i.test(promptLower);
    const wantsClassesLeft = /\bclasses?\s+(?:are\s+)?left\b|\bremaining\s+classes?\b/i.test(promptLower);
    const wantsNextLab = /\bnext\s+lab(?:oratory)?\b|\bupcoming\s+lab\b|\bwhen\s+is\s+(?:my\s+)?next\s+lab\b/i.test(promptLower);
    const wantsFreePeriods = /\bfree\s*(?:period|slot|time|gap)|when\s+am\s+i\s+free\b/i.test(promptLower);
    const wantsConflicts = /\boverlap(?:ping|s)?\b|\bconflict(?:ing|s)?\b|\bclash\b|\bdouble\s*booked\b/i.test(promptLower);
    const wantsNextExam = /\bnext\s+exam(?:ination)?\b|\bupcoming\s+exam|\bwhen\s+is\s+(?:my\s+)?(?:next\s+)?exam(?:ination)?\b/i.test(promptLower);
    const wantsClassOrTimetable = /\bclass(?:es)?\b|\btimetable\b|\bschedule\b|\bfree\b|\blab\b/i.test(promptLower);

    const activeImportedClasses = activeCalendarEvents
      .filter(isTimetableClassEvent)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

    const formatClassLine = (c: CalendarEvent) =>
      `- **${c.title}** — ${formatTimeInTz(c.start_at, tz, locale)}–${formatTimeInTz(c.end_at, tz, locale)}` +
      (c.location ? ` @ ${c.location}` : "");

    const computeGapsForEvents = (dayClasses: CalendarEvent[]) => {
      const sorted = [...dayClasses].sort(
        (a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime()
      );
      const gaps: string[] = [];
      for (let i = 0; i + 1 < sorted.length; i += 1) {
        const endA = new Date(sorted[i].end_at).getTime();
        const startB = new Date(sorted[i + 1].start_at).getTime();
        const diffMins = Math.round((startB - endA) / 60_000);
        if (diffMins >= 25) {
          gaps.push(
            `${formatTimeInTz(sorted[i].end_at, tz, locale)}–${formatTimeInTz(sorted[i + 1].start_at, tz, locale)} (${diffMins}m)`
          );
        }
      }
      return gaps;
    };

    const upcomingEvents = activeCalendarEvents
      .filter((e) => new Date(e.end_at).getTime() >= now)
      .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime())
      .slice(0, 8);

    const pendingTasks = snapshot.tasks
      .filter((t) => t.status !== "done")
      .sort((a, b) => (a.due_at || "9999").localeCompare(b.due_at || "9999"))
      .slice(0, 6);

    toolsUsed.push({
      tool: "get_upcoming_events",
      mode: "read_only",
      input: {
        dateFilter: dateResolution.kind,
        startYmd: dateResolution.startYmd,
        endYmd: dateResolution.endYmd,
        timezone: tz,
      },
      outputSummary: `${activeImportedClasses.length} active class occurrence(s), query window ${dateResolution.startYmd}..${dateResolution.endYmd}`,
    });
    calculationsExplanation.push(
      `Resolved date intent (${dateResolution.label}: ${dateResolution.startYmd}${dateResolution.endYmd !== dateResolution.startYmd ? ` to ${dateResolution.endYmd}` : ""}) in timezone ${tz} over non-cancelled calendar events.`
    );

    if (wantsConflicts) {
      if (timetableSnap.overlappingPairCount === 0) {
        sections.push(
          `**Overlapping Classes Check (${tz}):** You have **0 overlapping classes or calendar conflicts** across the next 28 days (adjacent periods like 09:00–10:00 and 10:00–11:00 are cleanly separated).`
        );
      } else {
        const previewPairs = timetableSnap.conflicts
          .slice(0, 5)
          .map((c) => `- **${c.day}** (${c.timeRange}): **${c.a}** overlaps **${c.b}**`)
          .join("\n");
        sections.push(
          `**Overlapping Classes Detected (${tz}):**\n` +
            `- Conflicting events: **${timetableSnap.conflictingEventCount}**\n` +
            `- Overlapping pairs: **${timetableSnap.overlappingPairCount}**\n` +
            `- Recurring series conflicts: **${timetableSnap.recurringConflictCount}**\n` +
            previewPairs
        );
      }
    }

    if (wantsNextExam) {
      const examEvents = activeCalendarEvents
        .filter((e) => e.category === "exam" && new Date(e.end_at).getTime() >= now)
        .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());
      const examAssessments = snapshot.assessments
        .filter((a) => a.due_at && a.status !== "completed" && new Date(a.due_at).getTime() >= now)
        .sort((a, b) => new Date(a.due_at!).getTime() - new Date(b.due_at!).getTime());

      if (examEvents.length > 0) {
        const nextEx = examEvents[0];
        sections.push(
          `**Next Examination:** **${nextEx.title}** on **${formatDateKeyInTz(nextEx.start_at, tz)}** at **${formatTimeInTz(nextEx.start_at, tz, locale)}–${formatTimeInTz(nextEx.end_at, tz, locale)}**` +
            (nextEx.location ? ` (${nextEx.location})` : "") +
            (examEvents.length > 1
              ? `\n\n**Following Examinations:**\n${examEvents
                  .slice(1, 5)
                  .map((e) => `- **${e.title}** — ${formatDateKeyInTz(e.start_at, tz)} ${formatTimeInTz(e.start_at, tz, locale)}${e.location ? ` (${e.location})` : ""}`)
                  .join("\n")}`
              : "")
        );
      } else if (examAssessments.length > 0) {
        const a0 = examAssessments[0];
        const course = snapshot.courses.find((c) => c.id === a0.course_id);
        sections.push(
          `**Next Examination / Assessment:** **${course ? `${course.code} — ` : ""}${a0.title}** scheduled for **${formatDateKeyInTz(a0.due_at!, tz)}** (${formatTimeInTz(a0.due_at!, tz, locale)}).`
        );
      } else {
        sections.push(
          "**Next Examination:** No upcoming examination dates are currently scheduled in AcademicOS or TimeOS."
        );
      }
    }

    if (wantsNextLab) {
      const nextLab = timetableSnap.upcomingLabs[0] ?? null;
      if (!nextLab) {
        sections.push(
          `**Upcoming Laboratory Sessions (${tz}):** No upcoming lab sessions found in your imported timetable.`
        );
      } else {
        const labDay = formatDateKeyInTz(nextLab.start_at, tz);
        const sameDayLabs = timetableSnap.upcomingLabs.filter(
          (l) => formatDateKeyInTz(l.start_at, tz) === labDay
        );
        sections.push(
          `**Next Laboratory Session (${labDay}, ${tz}):**\n${sameDayLabs.map(formatClassLine).join("\n")}`
        );
      }
    }

    if (wantsClassesLeft) {
      if (activeImportedClasses.length === 0) {
        sections.push("**Classes Left Today:** No class timetable has been imported yet.");
      } else {
        const remaining = timetableSnap.remainingClassesToday;
        sections.push(
          remaining.length > 0
            ? `**Classes Left Today (${todayYmd}, ${tz}):** **${remaining.length}** remaining class(es):\n${remaining.map(formatClassLine).join("\n")}`
            : `**Classes Left Today (${todayYmd}, ${tz}):** **0** classes remaining today.` +
                (timetableSnap.nextClass
                  ? ` Next upcoming class is **${timetableSnap.nextClass.title}** on **${formatDateKeyInTz(timetableSnap.nextClass.start_at, tz)}** at **${formatTimeInTz(timetableSnap.nextClass.start_at, tz, locale)}**.`
                  : "")
        );
      }
    }

    if (wantsNextClass && !wantsNextLab) {
      if (timetableSnap.currentClass) {
        sections.push(
          `**Current Class (Live Now):** **${timetableSnap.currentClass.title}** (${formatTimeInTz(timetableSnap.currentClass.start_at, tz, locale)}–${formatTimeInTz(timetableSnap.currentClass.end_at, tz, locale)})` +
            (timetableSnap.nextClass && timetableSnap.nextClass.id !== timetableSnap.currentClass.id
              ? `\n- **Next Class:** **${timetableSnap.nextClass.title}** on **${formatDateKeyInTz(timetableSnap.nextClass.start_at, tz)}** at **${formatTimeInTz(timetableSnap.nextClass.start_at, tz, locale)}**`
              : "")
        );
      } else if (timetableSnap.nextClass) {
        sections.push(
          `**Next Class (${tz}):** **${timetableSnap.nextClass.title}** on **${formatDateKeyInTz(timetableSnap.nextClass.start_at, tz)}** at **${formatTimeInTz(timetableSnap.nextClass.start_at, tz, locale)}–${formatTimeInTz(timetableSnap.nextClass.end_at, tz, locale)}**` +
            (timetableSnap.nextClass.location ? ` @ ${timetableSnap.nextClass.location}` : "")
        );
      } else {
        sections.push("**Next Class:** No upcoming classes found in your timetable.");
      }
    }

    if (wantsFreePeriods) {
      if (dateResolution.kind === "range") {
        const dayLines: string[] = [];
        for (let d = dateResolution.startYmd; d <= dateResolution.endYmd; d = addDaysToYmd(d, 1)) {
          const dow = getWeekdayIndexFromYmd(d);
          if (dow === 0) continue; // skip Sunday unless scheduled
          const dayClasses = activeImportedClasses.filter(
            (c) => formatDateKeyInTz(c.start_at, tz) === d
          );
          const gaps = computeGapsForEvents(dayClasses);
          const dayName = new Intl.DateTimeFormat("en-US", {
            timeZone: "UTC",
            weekday: "short",
          }).format(new Date(`${d}T12:00:00Z`));
          if (dayClasses.length === 0) {
            dayLines.push(`- **${dayName} (${d}):** Entire day free (no scheduled classes)`);
          } else if (gaps.length > 0) {
            dayLines.push(`- **${dayName} (${d}):** ${gaps.join(", ")}`);
          } else {
            dayLines.push(`- **${dayName} (${d}):** Back-to-back classes (no gaps between sessions)`);
          }
        }
        sections.push(`**Free Periods (${dateResolution.label}: ${dateResolution.startYmd} to ${dateResolution.endYmd}, ${tz}):**\n${dayLines.join("\n")}`);
      } else {
        const targetYmd = dateResolution.startYmd;
        const dayClasses = activeImportedClasses.filter(
          (c) => formatDateKeyInTz(c.start_at, tz) === targetYmd
        );
        const gaps = computeGapsForEvents(dayClasses);
        sections.push(
          dayClasses.length === 0
            ? `**Free Periods (${dateResolution.label}, ${targetYmd}, ${tz}):** No classes scheduled — entire day is free.`
            : gaps.length > 0
              ? `**Free Periods (${dateResolution.label}, ${targetYmd}, ${tz}):** ${gaps.join(", ")}`
              : `**Free Periods (${dateResolution.label}, ${targetYmd}, ${tz}):** No free gaps between today's ${dayClasses.length} classes.`
        );
      }
    }

    // Specific date or range timetable lookup ("What classes do I have tomorrow?" / "Monday" / "This week" / explicit date)
    if (
      dateResolution.explicitDateMentioned &&
      !wantsFreePeriods &&
      !wantsNextLab &&
      !wantsNextExam &&
      !wantsConflicts &&
      !wantsClassesLeft
    ) {
      if (dateResolution.kind === "single_day") {
        const targetYmd = dateResolution.startYmd;
        const dayClasses = activeImportedClasses.filter(
          (c) => formatDateKeyInTz(c.start_at, tz) === targetYmd
        );
        const dayNonClassEvents = activeCalendarEvents.filter(
          (e) => !isTimetableClassEvent(e) && formatDateKeyInTz(e.start_at, tz) === targetYmd
        );
        if (dayClasses.length > 0) {
          const gaps = computeGapsForEvents(dayClasses);
          sections.push(
            `**Class Timetable for ${dateResolution.label} (${targetYmd}, ${tz}):**\n${dayClasses
              .map(formatClassLine)
              .join("\n")}` +
              (gaps.length > 0 ? `\n- **Free Periods:** ${gaps.join(", ")}` : "")
          );
        } else if (dayNonClassEvents.length > 0) {
          sections.push(
            `**${dateResolution.label} (${targetYmd}, ${tz}):** No classes scheduled, with ${dayNonClassEvents.length} calendar event(s):\n${dayNonClassEvents
              .map((e) => `- **${e.title}** — ${formatTimeInTz(e.start_at, tz, locale)}`)
              .join("\n")}`
          );
        } else {
          sections.push(
            `**Class Timetable for ${dateResolution.label} (${targetYmd}, ${tz}):** No classes scheduled on ${targetYmd}.`
          );
        }
      } else {
        // Week range ("this week" / "next week")
        const rangeClasses = activeImportedClasses.filter((c) => {
          const d = formatDateKeyInTz(c.start_at, tz);
          return d >= dateResolution.startYmd && d <= dateResolution.endYmd;
        });
        if (rangeClasses.length === 0) {
          sections.push(
            `**Class Timetable (${dateResolution.label}: ${dateResolution.startYmd} to ${dateResolution.endYmd}, ${tz}):** No classes scheduled in this range.`
          );
        } else {
          sections.push(
            `**Class Timetable (${dateResolution.label}: ${dateResolution.startYmd} to ${dateResolution.endYmd}, ${tz}):**\n${rangeClasses
              .slice(0, 20)
              .map((c) => `- **${formatDateKeyInTz(c.start_at, tz)}** | **${c.title}** — ${formatTimeInTz(c.start_at, tz, locale)}–${formatTimeInTz(c.end_at, tz, locale)}${c.location ? ` @ ${c.location}` : ""}`)
              .join("\n")}`
          );
        }
      }
    } else if (
      sections.length === 0 &&
      wantsClassOrTimetable &&
      activeImportedClasses.length > 0
    ) {
      // General "What is my timetable/schedule?" without explicit non-today date -> Today's classes + Next class
      if (timetableSnap.todaysClasses.length > 0) {
        const gaps = computeGapsForEvents(timetableSnap.todaysClasses);
        sections.push(
          `**Today's Class Timetable (${todayYmd}, ${tz}):**\n${timetableSnap.todaysClasses
            .map(formatClassLine)
            .join("\n")}` +
            (gaps.length > 0 ? `\n- **Free Periods Today:** ${gaps.join(", ")}` : "")
        );
      } else {
        sections.push(
          `**Class Timetable:** No classes scheduled today (${todayYmd}).` +
            (timetableSnap.nextClass
              ? ` Next upcoming class is **${timetableSnap.nextClass.title}** on ${formatDateKeyInTz(timetableSnap.nextClass.start_at, tz)} at ${formatTimeInTz(timetableSnap.nextClass.start_at, tz, locale)}.`
              : "")
        );
      }
    }

    // Only append general Upcoming Events & Pending Tasks when user asked broadly (not a specific date/lab/free/conflict/exam lookup)
    const isSpecificScheduleQuestion =
      dateResolution.explicitDateMentioned ||
      wantsNextLab ||
      wantsNextClass ||
      wantsClassesLeft ||
      wantsFreePeriods ||
      wantsConflicts ||
      wantsNextExam;

    if (!isSpecificScheduleQuestion || /\b(task|todo|deadline|event|calendar)\b/i.test(promptLower)) {
      toolsUsed.push({
        tool: "get_pending_tasks",
        mode: "read_only",
        input: { limit: 6 },
        outputSummary: `${pendingTasks.length} pending tasks`,
      });
      if (upcomingEvents.length > 0 && !dateResolution.explicitDateMentioned) {
        sections.push(
          `**Upcoming Calendar Events:**\n${upcomingEvents
            .map(
              (e) =>
                `- **${e.title}** (${e.source === "smart_import" ? "Class" : e.category}) — ${formatDateKeyInTz(e.start_at, tz)} ${formatTimeInTz(e.start_at, tz, locale)}${e.location ? ` @ ${e.location}` : ""}`
            )
            .join("\n")}`
        );
      }
      if (pendingTasks.length > 0 && /\b(task|todo|deadline|plan|upcoming|schedule)\b/i.test(promptLower) && !dateResolution.explicitDateMentioned) {
        sections.push(
          `**Pending Tasks & Deadlines:**\n${pendingTasks
            .map((t) => `- [${t.priority.toUpperCase()}] **${t.title}**${t.due_at ? ` (due ${t.due_at.slice(0, 10)})` : ""}`)
            .join("\n")}`
        );
      }
    }
  }

  // 3. AcademicOS SGPA & Attendance
  if (useAcademic) {
    const sgpa = computeSemesterSgpa(
      snapshot.courses,
      snapshot.assessments,
      snapshot.gradingScheme
    );
    const cgpaSummary = computeActualAndProjectedCgpa(
      snapshot.semesters ?? [],
      snapshot.courses,
      snapshot.assessments,
      snapshot.gradingScheme
    );

    toolsUsed.push({
      tool: "calculate_sgpa",
      mode: "read_only",
      input: { courses: snapshot.courses.length },
      outputSummary: `Projected SGPA ${sgpa.sgpa.toFixed(2)}, Actual CGPA ${cgpaSummary.actualCgpa?.toFixed(2) ?? "N/A"}`,
    });

    calculationsExplanation.push(
      `Computed SGPA using configured PES-style weights (standard 40/40/10/100 and combined (ESA+Lab)/120*50 for lab-inclusive courses).`
    );

    const attSummaries = snapshot.courses.map((course) => {
      const records = snapshot.attendanceRecords.filter((r) => r.course_id === course.id);
      const latestSnapshot =
        snapshot.courseAttendanceSnapshots
          ?.filter((s) => s.course_id === course.id)
          .sort((a, b) => b.effective_date.localeCompare(a.effective_date))[0] ?? null;
      const stats = computeAttendanceStats(records, course.min_attendance_pct, latestSnapshot);
      return { course, stats };
    });

    toolsUsed.push({
      tool: "calculate_attendance",
      mode: "read_only",
      input: { courses: snapshot.courses.length },
      outputSummary: `Evaluated attendance for ${attSummaries.length} courses`,
    });

    sections.push(
      `**AcademicOS Summary:** Actual Cumulative CGPA is **${cgpaSummary.actualCgpa !== null ? cgpaSummary.actualCgpa.toFixed(2) : "N/A"}** | Current Projected Semester SGPA is **${sgpa.sgpa.toFixed(2)}**.\n` +
        sgpa.courseResults
          .map((cr) => `- **${cr.code} ${cr.title}**: ${cr.projectedPercentage.toFixed(2)}% (${cr.grade})`)
          .join("\n")
    );

    const shortages = attSummaries.filter((a) => a.stats.isShortage);
    if (shortages.length > 0 || promptLower.includes("attendance")) {
      sections.push(
        `**Attendance Status:**\n${attSummaries
          .map(({ course, stats }) => {
            if (stats.percentage === null) {
              return `- **${course.code}**: N/A — No classes recorded`;
            }
            return `- **${course.code}**: ${stats.percentage}% (${stats.present + stats.excused}/${stats.conducted}) — ${
              stats.isShortage
                ? `Needs ${stats.classesNeededToRecover} consecutive classes for ${stats.minRequiredPct}%`
                : `Safe to skip ${stats.safeToSkipClasses} class(es)`
            }`;
          })
          .join("\n")}`
      );
    }
  }

  // 4. Habits & Weekly Summary
  if (useHabit) {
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

  // 5. CareerOS JD / Resume Comparison (uses ACTUAL CGPA, never projected!)
  if (useCareer) {
    const cgpaSummary = computeActualAndProjectedCgpa(
      snapshot.semesters ?? [],
      snapshot.courses,
      snapshot.assessments,
      snapshot.gradingScheme
    );
    const targetApp = snapshot.jobApplications[0];
    const jdText = targetApp?.job_description || prompt;
    const analysis = analyzeJobRequirements(
      jdText,
      snapshot.skills,
      cgpaSummary.actualCgpa,
      targetApp?.min_cgpa ?? null
    );

    toolsUsed.push({
      tool: "analyze_job_requirements",
      mode: "read_only",
      input: { application: targetApp?.company ?? "custom_text", actualCgpa: cgpaSummary.actualCgpa },
      outputSummary: `${analysis.matchScorePct}% mandatory skill match`,
    });

    sections.push(
      `**CareerOS Skill-Gap Analysis${targetApp ? ` (${targetApp.company} — ${targetApp.role})` : ""}:**\n` +
        `- Mandatory Skill Match: **${analysis.matchScorePct}%** (Matched: ${analysis.matchedSkills.join(", ") || "None"} | Missing: ${analysis.missingSkills.join(", ") || "None"})\n` +
        (analysis.preferredSkills.length > 0
          ? `- Optional / Preferred Match: **${analysis.preferredMatchScorePct}%** (${analysis.preferredMatchedSkills.join(", ") || "None"})\n`
          : "") +
        `- Eligibility: ${analysis.eligibilityNote}`
    );
  }

  // 6. Document & Note Search (RAG) with strict relevance threshold
  if (/find|receipt|document|note|vault|brain|ticket|certificate|laptop|where is|algorithm|deadlock/.test(promptLower) || sections.length === 0) {
    const docMatches = snapshot.documents
      .map((d) => ({
        sourceType: "document" as const,
        id: d.id,
        title: d.title,
        excerpt: d.summary || d.extracted_text.slice(0, 220),
        fullText: `${d.title}\n${d.summary}\n${d.extracted_text}`,
        score: computeKeywordRelevance(
          prompt,
          `${d.title} ${d.category} ${d.tags.join(" ")} ${d.summary} ${d.extracted_text}`,
          d.title
        ),
      }))
      .filter((m) => m.score >= MIN_RAG_RELEVANCE_THRESHOLD);

    const noteMatches = snapshot.notes
      .map((n) => ({
        sourceType: "note" as const,
        id: n.id,
        title: n.title,
        excerpt: n.content_md.slice(0, 220),
        fullText: `${n.title}\n${n.content_md}`,
        score: computeKeywordRelevance(
          prompt,
          `${n.title} ${n.tags.join(" ")} ${n.content_md}`,
          n.title
        ),
      }))
      .filter((m) => m.score >= MIN_RAG_RELEVANCE_THRESHOLD);

    const combined = [...docMatches, ...noteMatches]
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    toolsUsed.push({
      tool: "search_documents",
      mode: "read_only",
      input: { query: prompt.slice(0, 80), threshold: MIN_RAG_RELEVANCE_THRESHOLD },
      outputSummary: `${combined.length} relevant source(s)`,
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
          .map((c) => {
            const href =
              c.sourceType === "document"
                ? `/vault?docId=${encodeURIComponent(c.id)}`
                : `/brain?noteId=${encodeURIComponent(c.id)}`;
            return `- [${c.sourceType.toUpperCase()}] [**${c.title}**](${href}) (${Math.round(c.score * 100)}% relevance) — ${c.excerpt.slice(0, 140)}`;
          })
          .join("\n")}`
      );
    }
  }

  // 7. Write Proposals (strictly require explicit user approval!)
  if (/\b(log|add|create|record|schedule|remind)\b/.test(promptLower)) {
    const amountMatch = prompt.match(/(?:₹|rs\.?|inr|\$)?\s*([0-9]+(?:\.[0-9]{1,2})?)/i);
    if (/(expense|spent|paid|transaction|coffee|lunch|dinner|uber)/.test(promptLower) && amountMatch?.[1]) {
      try {
        const amountMinor = parseToMinorUnits(amountMatch[1], currency);
        const merchant = prompt.replace(/.*?\b(?:at|to|for|on)\b\s+/i, "").slice(0, 60).trim() || "Quick Expense";
        const guessedCat =
          snapshot.categories.find((c) =>
            /(coffee|cafe|food|lunch|dinner|breakfast|swiggy|zomato|restaurant)/i.test(promptLower)
              ? c.name.toLowerCase().includes("food")
              : /(uber|ola|metro|flight|train|cab|bus)/i.test(promptLower)
                ? c.name.toLowerCase().includes("transport")
                : false
          ) ?? snapshot.categories.find((c) => c.kind === "expense");
        const validated = ProposeTransactionSchema.parse({
          type: "expense",
          amount_minor: amountMinor,
          merchant,
          payment_method: "upi",
          category_name: guessedCat?.name,
          occurred_at: new Date().toISOString(),
        });
        proposals.push({
          action_type: "create_transaction",
          title: `Log expense: ${validated.merchant} (${formatCurrencyMinor(validated.amount_minor, currency, locale)})`,
          summary: "Pending your explicit approval before committing to FinanceOS ledger.",
          payload: {
            ...validated,
            currency,
            category_id: guessedCat?.id ?? "",
            category_name: guessedCat?.name ?? "General Expense",
            description: `Staged by LifeAI from prompt`,
          },
          idempotency_key: `ai-tx-${Date.now()}-${validated.amount_minor}`,
        });
        sections.push(
          `Prepared an editable expense proposal for **${validated.merchant}** (**${formatCurrencyMinor(validated.amount_minor, currency, locale)}**). Review category, account, date, payment method, and notes below before approving.`
        );
        toolsUsed.push({
          tool: "propose_transaction",
          mode: "write_proposal",
          input: validated,
          outputSummary: "Created pending approval request",
        });
      } catch {
        // Ignore invalid proposal parse
      }
    } else if (/(task|todo|remind me|assignment)/.test(promptLower)) {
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
    } else if (/(event|meeting|calendar|exam)/.test(promptLower)) {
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
      : "I checked your LifeOS workspace using read-only tools and could not find matching records for that request. Try asking about a specific month's expenses (e.g., \"November 2026\"), upcoming deadlines, SGPA, attendance, subscriptions, habits, or documents.";

  return {
    answer,
    toolsUsed,
    citations,
    proposals,
    calculationsExplanation,
    untrustedContextForLlm: contextBlocks.join("\n\n"),
  };
}
