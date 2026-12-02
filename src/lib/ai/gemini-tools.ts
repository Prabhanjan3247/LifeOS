import type { FunctionDeclaration } from "@google/genai";
import {
  computeActualAndProjectedCgpa,
  computeAttendanceStats,
  computeCourseScore,
  computeRequiredEsaMarks,
  computeSemesterSgpa,
} from "@/lib/domain/academic";
import { analyzeJobRequirements } from "@/lib/domain/career";
import {
  computeCategoryBreakdown,
  computeMonthlySummary,
  getPreviousMonthKey,
} from "@/lib/domain/finance";
import { computeHabitStreak } from "@/lib/domain/habits";
import { getAuthoritativeTimetableSnapshot } from "@/lib/data/timetable";
import {
  computeKeywordRelevance,
  extractContentKeywords,
  MIN_RAG_RELEVANCE_THRESHOLD,
} from "@/lib/domain/rag";
import {
  ProposeCalendarEventSchema,
  ProposeHabitLogSchema,
  ProposeNoteSchema,
  ProposeRecordUpdateSchema,
  ProposeStudyScheduleSchema,
  ProposeTaskSchema,
  ProposeTransactionSchema,
  type DocumentCitation,
  type ProposedWriteAction,
  type ToolInvocationRecord,
  type UserDataSnapshot,
} from "@/lib/ai/tools";
import {
  formatCurrencyMinor,
  formatDateKeyInTz,
  formatTimeInTz,
  getCurrentMonthKey,
  parseToMinorUnits,
} from "@/lib/utils";
import { wrapUntrustedDocumentForPrompt } from "@/lib/security/sanitize";
import {
  CONNECTOR_GEMINI_DECLARATIONS,
  CONNECTOR_TOOL_NAMES,
  runConnectorToolCall,
  type ConnectorAiRuntime,
} from "@/lib/ai/connector-tools";
import type { ConnectorProviderId } from "@/lib/connectors/types";
import type { AiModulePermissions, KnowledgeNote, VaultDocument } from "@/types/lifeos";

export function isSimpleGreetingOrGeneralChat(prompt: string): boolean {
  const clean = prompt.trim();
  if (!clean) return false;
  if (clean.length > 60) return false;
  return /^(hi|hello|hey|yo|sup|hola|namaste|good\s+(morning|afternoon|evening)|how are you|thanks|thank you|ok|okay|cool|who are you|what can you do|help)[!.?,\s]*$/i.test(
    clean
  );
}

const TOOL_MODULE_MAP: Record<string, keyof AiModulePermissions> = {
  get_expense_summary: "finance",
  compare_monthly_expenses: "finance",
  get_budget_status: "finance",
  get_savings_and_cashflow: "finance",
  get_upcoming_subscriptions: "finance",
  propose_transaction: "finance",
  calculate_academic_snapshot: "academics",
  calculate_required_esa: "academics",
  simulate_academic_whatif: "academics",
  calculate_attendance_recovery: "academics",
  propose_study_schedule: "academics",
  get_tasks_and_events: "time",
  propose_task: "time",
  propose_calendar_event: "time",
  propose_record_update: "time",
  check_career_eligibility: "career",
  analyze_habits: "habits",
  propose_habit_log: "habits",
  search_vault_and_notes: "notes",
  propose_note: "notes",
  google_calendar_list_events: "time",
  google_calendar_find_free_slots: "time",
  google_calendar_propose_event: "time",
  google_tasks_list: "time",
  google_tasks_propose_task: "time",
  google_drive_search_selected_files: "notes",
  google_drive_read_selected_document: "notes",
  github_list_repositories: "career",
  github_list_issues: "career",
  github_get_project_summary: "career",
  gmail_find_authorized_messages: "career",
  gmail_extract_interview_details: "career",
};

const TOOL_CONNECTOR_PROVIDER_MAP: Record<string, ConnectorProviderId[]> = {
  google_calendar_list_events: ["google_calendar"],
  google_calendar_propose_event: ["google_calendar"],
  google_tasks_list: ["google_tasks"],
  google_tasks_propose_task: ["google_tasks"],
  google_drive_search_selected_files: ["google_drive", "google_docs_sheets"],
  google_drive_read_selected_document: ["google_drive", "google_docs_sheets"],
  github_list_repositories: ["github"],
  github_list_issues: ["github"],
  github_get_project_summary: ["github"],
  gmail_find_authorized_messages: ["gmail"],
  gmail_extract_interview_details: ["gmail"],
};

/**
 * Selects only the subset of Gemini FunctionDeclarations matching the user's intent and enabled
 * privacy permissions. Greetings & general chat get ZERO tools to avoid ~8k token schema bloat.
 */
export function selectRelevantGeminiTools(
  prompt: string,
  recentUserTurns: string[],
  permissions: AiModulePermissions,
  authorizedConnectorProviders?: Set<ConnectorProviderId>
): FunctionDeclaration[] {
  if (isSimpleGreetingOrGeneralChat(prompt)) {
    return [];
  }

  const combined = `${recentUserTurns.slice(-1).join(" ")} ${prompt}`.toLowerCase();
  const wantsFinance =
    /(spend|spent|expense|food|grocer|travel|subscription|budget|income|saving|money|paid|₹|rs|inr|log|cost|compare|month)/.test(
      combined
    );
  const wantsAcademics =
    /(sgpa|cgpa|esa|isa|lab|grade|mark|attendance|class|miss|skip|shortage|exam|course|credit|study|what-if)/.test(
      combined
    );
  const wantsTime =
    /(task|todo|event|meeting|calendar|schedule|deadline|conflict|free|remind|plan|today|week)/.test(
      combined
    );
  const wantsCareer =
    /(job|career|intern|company|skill|resume|eligib|interview|razorpay|atlassian|apply)/.test(
      combined
    );
  const wantsHabits = /(habit|streak|sleep|exercise|journal|routine)/.test(combined);
  const wantsKnowledge =
    /(note|document|vault|pdf|cert|search|find|banker|postgres|summarize|receipt|ticket)/.test(
      combined
    );

  const selectedNames = new Set<string>();
  if (wantsFinance) {
    [
      "get_expense_summary",
      "compare_monthly_expenses",
      "get_budget_status",
      "get_savings_and_cashflow",
      "propose_transaction",
    ].forEach((n) => selectedNames.add(n));
  }
  if (wantsAcademics) {
    [
      "calculate_academic_snapshot",
      "calculate_required_esa",
      "simulate_academic_whatif",
      "calculate_attendance_recovery",
      "propose_study_schedule",
    ].forEach((n) => selectedNames.add(n));
  }
  if (wantsTime) {
    [
      "get_tasks_and_events",
      "propose_task",
      "propose_calendar_event",
      "propose_record_update",
      "google_calendar_list_events",
      "google_calendar_find_free_slots",
      "google_calendar_propose_event",
      "google_tasks_list",
      "google_tasks_propose_task",
    ].forEach((n) => selectedNames.add(n));
  }
  if (wantsCareer) {
    [
      "check_career_eligibility",
      "calculate_academic_snapshot",
      "github_list_repositories",
      "github_list_issues",
      "github_get_project_summary",
      "gmail_find_authorized_messages",
      "gmail_extract_interview_details",
    ].forEach((n) => selectedNames.add(n));
  }
  if (wantsHabits) {
    selectedNames.add("analyze_habits");
    selectedNames.add("propose_habit_log");
  }
  if (wantsKnowledge) {
    [
      "search_vault_and_notes",
      "propose_note",
      "google_drive_search_selected_files",
      "google_drive_read_selected_document",
    ].forEach((n) => selectedNames.add(n));
  }

  // Fallback compact read set for broad daily planning / review prompts
  if (selectedNames.size === 0) {
    ["get_tasks_and_events", "get_budget_status", "calculate_academic_snapshot", "search_vault_and_notes"].forEach(
      (n) => selectedNames.add(n)
    );
  }

  return GEMINI_FUNCTION_DECLARATIONS.filter((decl) => {
    if (!decl.name || !selectedNames.has(decl.name)) return false;
    const requiredProviders = TOOL_CONNECTOR_PROVIDER_MAP[decl.name];
    if (requiredProviders) {
      if (!authorizedConnectorProviders) return false;
      if (!requiredProviders.some((p) => authorizedConnectorProviders.has(p))) {
        return false;
      }
    }
    const mod = TOOL_MODULE_MAP[decl.name];
    if (!mod) return true;
    if (decl.name === "search_vault_and_notes") {
      return permissions.notes || permissions.vault;
    }
    return Boolean(permissions[mod]);
  });
}

export const GEMINI_FUNCTION_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: "get_expense_summary",
    description:
      "Get deterministic FinanceOS monthly summary including income, net expenses, refunds, net savings, savings rate (null/N/A if income is zero), and top category breakdown.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        monthKey: {
          type: "string",
          description: "Month in YYYY-MM format (e.g. 2026-11). Defaults to current month.",
        },
        categoryFilter: {
          type: "string",
          description: "Optional category name filter (e.g. Food, Groceries).",
        },
      },
    },
  },
  {
    name: "compare_monthly_expenses",
    description: "Compare expenses, income, net savings, and category shifts between two months (YYYY-MM).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        monthA: { type: "string", description: "First month YYYY-MM" },
        monthB: { type: "string", description: "Second month YYYY-MM" },
      },
      required: ["monthA", "monthB"],
    },
  },
  {
    name: "get_budget_status",
    description: "Check overall and category budget limits, actual spent, and remaining balance for a month.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        monthKey: { type: "string", description: "Month in YYYY-MM format" },
      },
    },
  },
  {
    name: "get_savings_and_cashflow",
    description: "Inspect accounts, liquid cash reserves, recent cashflow summary, and recurring subscriptions.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "get_upcoming_subscriptions",
    description: "List active recurring subscriptions and renewals due within a day window.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        daysAhead: { type: "number", description: "Lookahead window in days (default 30)" },
      },
    },
  },
  {
    name: "calculate_academic_snapshot",
    description:
      "Get actual CGPA, projected SGPA, course marks breakdowns (using PES 4-credit and 5-credit ((ESA + Lab) / 120) * 50 formulas), attendance %, and exam dates.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "calculate_required_esa",
    description: "Calculate exact required ESA marks (0..100) for a target grade (S, A, B, C, D, E) on a course.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        courseQuery: { type: "string", description: "Course code or partial title (e.g. DBMS, CS301, ML)" },
        targetGrade: { type: "string", description: "Target letter grade S, A, B, C, D, or E" },
      },
      required: ["courseQuery"],
    },
  },
  {
    name: "simulate_academic_whatif",
    description:
      "Run a non-destructive hypothetical marks simulation for a course without changing actual stored CGPA.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        courseQuery: { type: "string", description: "Course code or title" },
        esaMarks: { type: "number", description: "Hypothetical ESA score out of 100" },
        labMarks: { type: "number", description: "Hypothetical Lab score out of 20 (5-credit lab courses)" },
        isa1Marks: { type: "number", description: "Hypothetical ISA 1 score" },
        isa2Marks: { type: "number", description: "Hypothetical ISA 2 score" },
        assignmentMarks: { type: "number", description: "Hypothetical assignment score" },
      },
      required: ["courseQuery"],
    },
  },
  {
    name: "calculate_attendance_recovery",
    description:
      "Compute attendance percentage ('N/A' if 0/0 classes) and exact classes required to reach target threshold or safe-to-skip buffer.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        courseQuery: { type: "string", description: "Optional course code or title" },
        targetPct: { type: "number", description: "Target attendance % (default uses course minimum, usually 75)" },
      },
    },
  },
  {
    name: "get_tasks_and_events",
    description:
      "Get pending tasks, deadlines, chronologically ordered calendar events in user's timezone, and detected schedule overlaps.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        daysAhead: { type: "number", description: "Number of upcoming days to inspect (default 14)" },
      },
    },
  },
  {
    name: "check_career_eligibility",
    description:
      "Evaluate CareerOS job applications against user's verified skills and actual CGPA (keeping optional skills separated from required skills).",
    parametersJsonSchema: {
      type: "object",
      properties: {
        companyOrRole: { type: "string", description: "Optional company or role keyword" },
      },
    },
  },
  {
    name: "search_vault_and_notes",
    description:
      "Search BrainOS notes and VaultOS OCR documents using relevance-thresholded retrieval. Returns citations and excerpt context.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        query: { type: "string", description: "Search query terms" },
      },
      required: ["query"],
    },
  },
  {
    name: "analyze_habits",
    description: "Analyze HabitOS streaks, 30-day consistency, and active habit targets.",
    parametersJsonSchema: { type: "object", properties: {} },
  },
  {
    name: "propose_transaction",
    description:
      "Propose creating a new FinanceOS transaction in the approval inbox. Does NOT execute directly; user must approve.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["expense", "income", "refund"] },
        amount: { type: "number", description: "Amount in main currency units (e.g. 450 for ₹450)" },
        merchant: { type: "string" },
        categoryName: { type: "string" },
        paymentMethod: { type: "string" },
        occurredAt: { type: "string", description: "ISO timestamp" },
      },
      required: ["type", "amount", "merchant"],
    },
  },
  {
    name: "propose_task",
    description:
      "Propose adding a new TimeOS task in the approval inbox. Does NOT mutate directly; user must approve.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
        dueAt: { type: "string", description: "ISO timestamp" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["title"],
    },
  },
  {
    name: "propose_calendar_event",
    description:
      "Propose scheduling a Calendar event in the approval inbox. Does NOT mutate directly; user must approve.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        startAt: { type: "string" },
        endAt: { type: "string" },
        category: {
          type: "string",
          enum: ["general", "exam", "deadline", "interview", "travel", "study", "personal"],
        },
        location: { type: "string" },
      },
      required: ["title", "startAt", "endAt"],
    },
  },
  {
    name: "propose_note",
    description:
      "Propose creating a new BrainOS Markdown knowledge note in the approval inbox.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        contentMd: { type: "string" },
        folder: { type: "string" },
        tags: { type: "array", items: { type: "string" } },
      },
      required: ["title", "contentMd"],
    },
  },
  {
    name: "propose_study_schedule",
    description:
      "Propose a multi-session study plan / calendar schedule for AcademicOS/TimeOS in the approval inbox.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        title: { type: "string" },
        courseCode: { type: "string" },
        sessions: {
          type: "array",
          items: {
            type: "object",
            properties: {
              title: { type: "string" },
              startAt: { type: "string" },
              endAt: { type: "string" },
              location: { type: "string" },
            },
            required: ["title", "startAt", "endAt"],
          },
        },
      },
      required: ["title", "sessions"],
    },
  },
  {
    name: "propose_habit_log",
    description:
      "Propose logging a HabitOS completion entry in the approval inbox.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        habitName: { type: "string" },
        logDate: { type: "string", description: "YYYY-MM-DD" },
        completed: { type: "boolean" },
        notes: { type: "string" },
      },
      required: ["habitName"],
    },
  },
  {
    name: "propose_record_update",
    description:
      "Propose updating an existing task, note, or calendar event status/title in the approval inbox.",
    parametersJsonSchema: {
      type: "object",
      properties: {
        entityType: { type: "string", enum: ["task", "note", "calendar_event"] },
        entityId: { type: "string" },
        summaryLabel: { type: "string" },
        title: { type: "string" },
        status: { type: "string", enum: ["todo", "in_progress", "done", "cancelled"] },
        priority: { type: "string", enum: ["low", "medium", "high", "urgent"] },
      },
      required: ["entityType", "entityId"],
    },
  },
  ...CONNECTOR_GEMINI_DECLARATIONS,
];

function formatDateTimeInTimezone(iso: string, tz: string, locale: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat(locale || "en-IN", {
      timeZone: tz || "Asia/Kolkata",
      dateStyle: "medium",
      timeStyle: "short",
    }).format(d);
  } catch {
    return iso;
  }
}

export function createGeminiToolRunner(params: {
  snapshot: UserDataSnapshot;
  shareSensitiveContext: boolean;
  modulePermissions?: AiModulePermissions;
  connectorRuntime?: ConnectorAiRuntime;
}) {
  const { snapshot, shareSensitiveContext, modulePermissions, connectorRuntime } = params;
  const effectivePermissions: AiModulePermissions = modulePermissions ?? {
    finance: true,
    academics: true,
    time: true,
    career: true,
    habits: true,
    notes: true,
    vault: shareSensitiveContext,
  };
  const currency = snapshot.profile.currency || "INR";
  const locale = snapshot.profile.locale || "en-IN";
  const tz = snapshot.profile.timezone || "Asia/Kolkata";
  const now = new Date();
  const currentMonth = getCurrentMonthKey(now, tz);

  const toolsUsed: ToolInvocationRecord[] = [];
  const citations: DocumentCitation[] = [];
  const proposals: ProposedWriteAction[] = [];

  const findCourse = (q: string) => {
    const clean = q.trim().toLowerCase();
    return snapshot.courses.find(
      (c) =>
        c.code.toLowerCase().includes(clean) ||
        c.title.toLowerCase().includes(clean) ||
        clean.includes(c.code.toLowerCase())
    );
  };

  const executeTool = async (
    name: string,
    args: Record<string, unknown>
  ): Promise<{ result: Record<string, unknown> }> => {
    let result: Record<string, unknown> = { ok: false, error: `Unknown tool '${name}'.` };
    let mode: "read_only" | "write_proposal" = "read_only";
    let outputSummary = "";

    const permModule = TOOL_MODULE_MAP[name];
    if (
      permModule &&
      name !== "search_vault_and_notes" &&
      !effectivePermissions[permModule]
    ) {
      return {
        result: {
          permissionDenied: true,
          module: permModule,
          message: `Access to ${permModule} data for external AI is disabled in Settings -> LifeAI & Privacy.`,
        },
      };
    }

    switch (name) {
      case "get_expense_summary": {
        const monthKey =
          typeof args.monthKey === "string" && /^\d{4}-\d{2}$/.test(args.monthKey)
            ? args.monthKey
            : currentMonth;
        const summary = computeMonthlySummary(
          snapshot.transactions,
          snapshot.budgets,
          monthKey,
          now,
          tz
        );
        const categories = computeCategoryBreakdown(
          snapshot.transactions,
          snapshot.categories,
          snapshot.budgets,
          monthKey,
          now,
          tz
        );
        const filterText =
          typeof args.categoryFilter === "string" ? args.categoryFilter.toLowerCase() : "";
        const filteredCategories = filterText
          ? categories.filter((c) => c.name.toLowerCase().includes(filterText))
          : categories;
        result = {
          monthKey,
          income: formatCurrencyMinor(summary.incomeMinor, currency, locale),
          netExpense: formatCurrencyMinor(summary.netExpenseMinor, currency, locale),
          netSavings: formatCurrencyMinor(summary.netSavingsMinor, currency, locale),
          savingsRateDisplay:
            summary.savingsRatePct !== null
              ? `${summary.savingsRatePct}%`
              : "N/A (no income recorded)",
          categories: filteredCategories.map((c) => ({
            name: c.name,
            total: formatCurrencyMinor(c.spentMinor, currency, locale),
            utilizationPct: c.utilizationPct,
          })),
        };
        outputSummary = `Summary for ${monthKey}`;
        break;
      }

      case "compare_monthly_expenses": {
        const monthA = String(args.monthA || getPreviousMonthKey(currentMonth));
        const monthB = String(args.monthB || currentMonth);
        const sumA = computeMonthlySummary(snapshot.transactions, snapshot.budgets, monthA, now, tz);
        const sumB = computeMonthlySummary(snapshot.transactions, snapshot.budgets, monthB, now, tz);
        const deltaMinor = sumB.netExpenseMinor - sumA.netExpenseMinor;
        result = {
          monthA,
          monthAExpense: formatCurrencyMinor(sumA.netExpenseMinor, currency, locale),
          monthAIncome: formatCurrencyMinor(sumA.incomeMinor, currency, locale),
          monthB,
          monthBExpense: formatCurrencyMinor(sumB.netExpenseMinor, currency, locale),
          monthBIncome: formatCurrencyMinor(sumB.incomeMinor, currency, locale),
          expenseDelta: formatCurrencyMinor(Math.abs(deltaMinor), currency, locale),
          direction: deltaMinor >= 0 ? "higher" : "lower",
        };
        outputSummary = `Compared ${monthA} vs ${monthB}`;
        break;
      }

      case "get_budget_status": {
        const monthKey =
          typeof args.monthKey === "string" && /^\d{4}-\d{2}$/.test(args.monthKey)
            ? args.monthKey
            : currentMonth;
        const summary = computeMonthlySummary(
          snapshot.transactions,
          snapshot.budgets,
          monthKey,
          now,
          tz
        );
        const breakdown = computeCategoryBreakdown(
          snapshot.transactions,
          snapshot.categories,
          snapshot.budgets,
          monthKey,
          now,
          tz
        );
        const monthBudgets = snapshot.budgets.filter((b) => b.month_key === monthKey);
        result = {
          monthKey,
          overallLimit:
            summary.overallBudgetLimitMinor !== null
              ? formatCurrencyMinor(summary.overallBudgetLimitMinor, currency, locale)
              : null,
          remainingBudget:
            summary.remainingBudgetMinor !== null
              ? formatCurrencyMinor(summary.remainingBudgetMinor, currency, locale)
              : null,
          utilizationPct: summary.budgetUtilizationPct,
          categoryBudgets: monthBudgets.map((b) => {
            const cat = snapshot.categories.find((c) => c.id === b.category_id);
            const spent = breakdown.find((x) => x.categoryId === b.category_id)?.spentMinor ?? 0;
            return {
              category: cat?.name ?? "Overall",
              limit: formatCurrencyMinor(b.limit_minor, currency, locale),
              spent: formatCurrencyMinor(spent, currency, locale),
              remaining: formatCurrencyMinor(b.limit_minor - spent, currency, locale),
            };
          }),
        };
        outputSummary = `Budget check for ${monthKey}`;
        break;
      }

      case "get_savings_and_cashflow": {
        const current = computeMonthlySummary(
          snapshot.transactions,
          snapshot.budgets,
          currentMonth,
          now,
          tz
        );
        const monthlySubTotal = snapshot.subscriptions
          .filter((s) => s.is_active)
          .reduce(
            (acc, s) =>
              acc +
              (s.billing_cycle === "yearly"
                ? Math.round(s.amount_minor / 12)
                : s.billing_cycle === "weekly"
                  ? Math.round((s.amount_minor * 52) / 12)
                  : s.amount_minor),
            0
          );
        result = {
          currentMonth,
          netSavingsThisMonth: formatCurrencyMinor(current.netSavingsMinor, currency, locale),
          savingsRateDisplay:
            current.savingsRatePct !== null ? `${current.savingsRatePct}%` : "N/A",
          monthlyRecurringSubscriptions: formatCurrencyMinor(monthlySubTotal, currency, locale),
          activeSubscriptionCount: snapshot.subscriptions.filter((s) => s.is_active).length,
        };
        outputSummary = "Cashflow & subscription overview";
        break;
      }

      case "get_upcoming_subscriptions": {
        const days = typeof args.daysAhead === "number" ? Math.max(1, args.daysAhead) : 30;
        const limit = Date.now() + days * 86400_000;
        const upcoming = snapshot.subscriptions
          .filter((s) => s.is_active && new Date(s.next_renewal_date).getTime() <= limit)
          .map((s) => ({
            name: s.name,
            amount: formatCurrencyMinor(s.amount_minor, currency, locale),
            billingCycle: s.billing_cycle,
            nextRenewalDate: s.next_renewal_date,
          }));
        result = { daysAhead: days, upcoming };
        outputSummary = `Found ${upcoming.length} renewals`;
        break;
      }

      case "calculate_academic_snapshot": {
        const cgpa = computeActualAndProjectedCgpa(
          snapshot.semesters ?? [],
          snapshot.courses,
          snapshot.assessments,
          snapshot.gradingScheme
        );
        const currentSem = computeSemesterSgpa(
          snapshot.courses,
          snapshot.assessments,
          snapshot.gradingScheme
        );
        result = {
          actualCgpa: cgpa.actualCgpa,
          projectedCgpa: cgpa.projectedCgpa,
          projectedSgpa: currentSem.sgpa,
          completedCredits: currentSem.actualCompletedCredits,
          standardFormula: "ISA1/2 + ISA2/2 + Assignment + ESA/2",
          labCourseFormula: "ISA1/2 + ISA2/2 + Assignment + ((ESA + Lab) / 120) * 50",
          courses: snapshot.courses.map((c) => {
            const score = computeCourseScore(
              c,
              snapshot.assessments,
              snapshot.gradingScheme.grade_boundaries
            );
            const att = computeAttendanceStats(
              snapshot.attendanceRecords.filter((r) => r.course_id === c.id),
              c.min_attendance_pct
            );
            const esaDue =
              snapshot.assessments.find((a) => a.course_id === c.id && a.kind === "esa")?.due_at ??
              null;
            return {
              code: c.code,
              title: c.title,
              credits: c.credits,
              hasLab: c.has_lab ?? c.credits >= 5,
              actualPct: score.actualPercentage,
              projectedPct: score.projectedPercentage,
              projectedGrade: score.grade,
              attendanceDisplay: att.displayPercentage,
              attended: att.present + att.excused,
              conducted: att.conducted,
              classesNeededToRecover: att.classesNeededToRecover,
              examDate: esaDue,
            };
          }),
        };
        outputSummary = `CGPA ${cgpa.actualCgpa ?? "N/A"}, Projected SGPA ${currentSem.sgpa}`;
        break;
      }

      case "calculate_required_esa": {
        const course = findCourse(String(args.courseQuery || ""));
        if (!course) {
          result = { found: false, error: `No matching course for '${args.courseQuery}'.` };
          outputSummary = "Course not found";
          break;
        }
        const grades = args.targetGrade
          ? [String(args.targetGrade).toUpperCase()]
          : ["S", "A", "B", "C"];
        const targets = grades.map((g) =>
          computeRequiredEsaMarks(
            course,
            snapshot.assessments,
            snapshot.gradingScheme.grade_boundaries,
            g
          )
        );
        result = {
          found: true,
          course: `${course.code} — ${course.title}`,
          hasLab: course.has_lab ?? course.credits >= 5,
          targets,
        };
        outputSummary = `Required ESA computed for ${course.code}`;
        break;
      }

      case "simulate_academic_whatif": {
        const course = findCourse(String(args.courseQuery || ""));
        if (!course) {
          result = { found: false, error: `No matching course for '${args.courseQuery}'.` };
          outputSummary = "Course not found";
          break;
        }
        const courseAssessments = snapshot.assessments.filter((a) => a.course_id === course.id);
        const overrides: Record<string, number> = {};
        for (const a of courseAssessments) {
          const titleLower = a.title.toLowerCase();
          if (a.kind === "esa" && typeof args.esaMarks === "number") overrides[a.id] = args.esaMarks;
          if (a.kind === "lab" && typeof args.labMarks === "number") overrides[a.id] = args.labMarks;
          if (titleLower.includes("isa 1") && typeof args.isa1Marks === "number")
            overrides[a.id] = args.isa1Marks;
          if (titleLower.includes("isa 2") && typeof args.isa2Marks === "number")
            overrides[a.id] = args.isa2Marks;
          if (a.kind === "assignment" && typeof args.assignmentMarks === "number")
            overrides[a.id] = args.assignmentMarks;
        }
        const sim = computeCourseScore(
          course,
          snapshot.assessments,
          snapshot.gradingScheme.grade_boundaries,
          overrides
        );
        result = {
          found: true,
          isHypotheticalOnly: true,
          doesNotModifyActualCgpa: true,
          course: `${course.code} — ${course.title}`,
          actualPercentage: sim.actualPercentage,
          simulatedFinalPercentage: sim.projectedPercentage,
          simulatedGrade: sim.grade,
          gradePoints: sim.gradePoints,
        };
        outputSummary = `What-if simulation for ${course.code}: ${sim.projectedPercentage}/100`;
        break;
      }

      case "calculate_attendance_recovery": {
        const query = typeof args.courseQuery === "string" ? args.courseQuery.trim() : "";
        const filtered = query
          ? snapshot.courses.filter((c) => findCourse(query)?.id === c.id)
          : snapshot.courses;
        result = {
          courses: filtered.map((c) => {
            const targetPct =
              typeof args.targetPct === "number" ? args.targetPct : c.min_attendance_pct;
            const stats = computeAttendanceStats(
              snapshot.attendanceRecords.filter((r) => r.course_id === c.id),
              targetPct
            );
            return {
              code: c.code,
              title: c.title,
              thresholdPct: targetPct,
              attended: stats.present + stats.excused,
              conducted: stats.conducted,
              displayPercentage: stats.displayPercentage,
              isShortage: stats.isShortage,
              classesNeededToRecover: stats.classesNeededToRecover,
              safeToSkipClasses: stats.safeToSkipClasses,
            };
          }),
        };
        outputSummary = `Checked attendance for ${filtered.length} course(s)`;
        break;
      }

      case "get_tasks_and_events": {
        const daysAhead = typeof args.daysAhead === "number" ? Math.max(1, args.daysAhead) : 28;
        const limitTs = Date.now() + daysAhead * 86400_000;
        const activeEvents = snapshot.calendarEvents.filter((e) => !e.is_cancelled);
        const sortedEvents = [...activeEvents]
          .filter((e) => {
            const ts = new Date(e.start_at).getTime();
            return ts >= Date.now() - 86400_000 && ts <= limitTs;
          })
          .sort((a, b) => new Date(a.start_at).getTime() - new Date(b.start_at).getTime());

        const timetableSnap = getAuthoritativeTimetableSnapshot(activeEvents, tz, now);

        const pendingTasks = snapshot.tasks
          .filter((t) => t.status !== "done")
          .sort((a, b) => {
            const da = a.due_at ? new Date(a.due_at).getTime() : Number.MAX_SAFE_INTEGER;
            const db = b.due_at ? new Date(b.due_at).getTime() : Number.MAX_SAFE_INTEGER;
            return da - db;
          });

        result = {
          timezone: tz,
          todayYmd: timetableSnap.todayKey,
          events: sortedEvents.map((e) => ({
            id: e.id,
            title: e.title,
            category: e.category,
            source: e.source,
            dateYmd: formatDateKeyInTz(e.start_at, tz),
            startTime: formatTimeInTz(e.start_at, tz, locale),
            endTime: formatTimeInTz(e.end_at, tz, locale),
            when: formatDateTimeInTimezone(e.start_at, tz, locale),
            location: e.location,
          })),
          timetableSummary: {
            hasTimetableImported: timetableSnap.hasTimetableImported,
            todaysClassCount: timetableSnap.dailyClassCount,
            remainingClassesToday: timetableSnap.remainingClassesToday.length,
            nextClass: timetableSnap.nextClass
              ? `${timetableSnap.nextClass.title} on ${formatDateKeyInTz(timetableSnap.nextClass.start_at, tz)} at ${formatTimeInTz(timetableSnap.nextClass.start_at, tz, locale)}`
              : null,
            upcomingLabs: timetableSnap.upcomingLabs.map((l) => ({
              title: l.title,
              dateYmd: formatDateKeyInTz(l.start_at, tz),
              startTime: formatTimeInTz(l.start_at, tz, locale),
              endTime: formatTimeInTz(l.end_at, tz, locale),
            })),
            freePeriodsToday: timetableSnap.freePeriods,
            conflictingEventCount: timetableSnap.conflictingEventCount,
            overlappingPairCount: timetableSnap.overlappingPairCount,
            recurringConflictCount: timetableSnap.recurringConflictCount,
          },
          conflicts: timetableSnap.conflicts.slice(0, 10),
          pendingTasks: pendingTasks.slice(0, 15).map((t) => ({
            id: t.id,
            title: t.title,
            priority: t.priority,
            status: t.status,
            due: t.due_at ? formatDateTimeInTimezone(t.due_at, tz, locale) : "No due date",
          })),
        };
        outputSummary = `${sortedEvents.length} events, ${pendingTasks.length} pending tasks`;
        break;
      }

      case "check_career_eligibility": {
        const cgpa = computeActualAndProjectedCgpa(
          snapshot.semesters ?? [],
          snapshot.courses,
          snapshot.assessments,
          snapshot.gradingScheme
        ).actualCgpa;
        const query =
          typeof args.companyOrRole === "string" ? args.companyOrRole.toLowerCase() : "";
        const jobs = query
          ? snapshot.jobApplications.filter(
              (j) =>
                j.company.toLowerCase().includes(query) ||
                j.role.toLowerCase().includes(query)
            )
          : snapshot.jobApplications;
        result = {
          userActualCgpa: cgpa,
          evaluations: jobs.map((job) => {
            const gap = analyzeJobRequirements(job.job_description, snapshot.skills, cgpa);
            return {
              company: job.company,
              role: job.role,
              stage: job.stage,
              matchScorePct: gap.matchScorePct,
              matchedRequiredSkills: gap.matchedSkills,
              missingRequiredSkills: gap.missingSkills,
              missingPreferredSkills: gap.preferredMissingSkills,
              requiredCgpa: gap.effectiveMinCgpa,
              meetsCgpaRequirement: gap.cgpaEligible,
              eligibilityNote: gap.eligibilityNote,
            };
          }),
        };
        outputSummary = `Evaluated ${jobs.length} career role(s)`;
        break;
      }

      case "search_vault_and_notes": {
        const query = String(args.query || "").trim();
        const keywords = extractContentKeywords(query);
        const docs: Array<{
          sourceType: "document" | "note";
          item: VaultDocument | KnowledgeNote;
          title: string;
          rawText: string;
          score: number;
          matchedTerms: string[];
        }> = [];

        if (effectivePermissions.vault) {
          for (const doc of snapshot.documents) {
            const text = `${doc.summary}\n${doc.extracted_text}\n${doc.tags.join(" ")}`;
            const score = computeKeywordRelevance(query, text, doc.title);
            if (score >= MIN_RAG_RELEVANCE_THRESHOLD) {
              const matchedTerms = keywords.filter((kw) =>
                `${doc.title} ${text}`.toLowerCase().includes(kw)
              );
              docs.push({
                sourceType: "document",
                item: doc,
                title: doc.title,
                rawText: `${doc.summary}\n${doc.extracted_text}`,
                score,
                matchedTerms,
              });
            }
          }
        }
        if (effectivePermissions.notes) {
          for (const note of snapshot.notes) {
            const text = `${note.content_md}\n${note.tags.join(" ")}`;
            const score = computeKeywordRelevance(query, text, note.title);
            if (score >= MIN_RAG_RELEVANCE_THRESHOLD) {
              const matchedTerms = keywords.filter((kw) =>
                `${note.title} ${text}`.toLowerCase().includes(kw)
              );
              docs.push({
                sourceType: "note",
                item: note,
                title: note.title,
                rawText: note.content_md,
                score,
                matchedTerms,
              });
            }
          }
        }
        docs.sort((a, b) => b.score - a.score);
        const top = docs.slice(0, 4);
        for (const match of top) {
          citations.push({
            sourceType: match.sourceType,
            id: match.item.id,
            title: match.title,
            excerpt: shareSensitiveContext
              ? match.rawText.slice(0, 180)
              : "[Vault/Note excerpt redacted by Privacy setting: shareSensitiveContext=false]",
            score: Math.round(match.score * 100) / 100,
          });
        }
        result = {
          sensitiveContextAllowed: shareSensitiveContext,
          matches: top.map((m) => ({
            sourceType: m.sourceType,
            title: m.title,
            relevance: Math.round(m.score * 100),
            matchedTerms: m.matchedTerms,
            content:
              m.sourceType === "document" && !shareSensitiveContext
                ? "[VaultOS OCR text withheld because 'Share sensitive Vault content with external AI' is disabled in Settings.]"
                : wrapUntrustedDocumentForPrompt(m.title, m.rawText.slice(0, 700)),
          })),
        };
        outputSummary = `Matched ${top.length} document/note record(s)`;
        break;
      }

      case "analyze_habits": {
        result = {
          habits: snapshot.habits
            .filter((h) => h.is_active)
            .map((h) => {
              const logs = snapshot.habitLogs.filter((l) => l.habit_id === h.id);
              const streak = computeHabitStreak(logs, now);
              return {
                id: h.id,
                name: h.name,
                frequency: h.frequency,
                targetDaysPerWeek: h.target_days_per_week,
                currentStreakDays: streak.currentStreak,
                longestStreakDays: streak.longestStreak,
                last30DaysCompleted: streak.last30DaysCompleted,
                consistency30Pct: streak.consistency30Pct,
              };
            }),
        };
        outputSummary = `Analyzed ${snapshot.habits.length} habit(s)`;
        break;
      }

      case "propose_transaction": {
        mode = "write_proposal";
        const amountMinor = parseToMinorUnits(String(args.amount ?? 0), currency);
        const catNameArg = typeof args.categoryName === "string" ? args.categoryName : "";
        const matchedCat =
          snapshot.categories.find((c) => c.name.toLowerCase().includes(catNameArg.toLowerCase())) ??
          snapshot.categories.find((c) => c.kind === (args.type === "income" ? "income" : "expense"));
        const parsed = ProposeTransactionSchema.parse({
          type: args.type ?? "expense",
          amount_minor: Math.max(1, amountMinor),
          merchant: String(args.merchant || "Manual Entry"),
          category_name: matchedCat?.name || catNameArg || undefined,
          payment_method: typeof args.paymentMethod === "string" ? args.paymentMethod : "upi",
          occurred_at:
            typeof args.occurredAt === "string" ? args.occurredAt : new Date().toISOString(),
        });
        proposals.push({
          action_type: "create_transaction",
          title: `Log ${parsed.type}: ${parsed.merchant} (${formatCurrencyMinor(parsed.amount_minor, currency, locale)})`,
          summary: "Pending your explicit approval before committing to FinanceOS ledger.",
          payload: {
            ...parsed,
            currency,
            category_id: matchedCat?.id ?? "",
            category_name: matchedCat?.name ?? parsed.category_name ?? "General Expense",
            description: `Staged via LifeAI`,
          },
          idempotency_key: `ai-tx-${Date.now()}-${parsed.amount_minor}`,
        });
        result = { proposed: true, status: "pending_approval", title: parsed.merchant };
        outputSummary = "Created transaction proposal for approval";
        break;
      }

      case "propose_task": {
        mode = "write_proposal";
        const parsed = ProposeTaskSchema.parse({
          title: String(args.title || "Follow-up Task"),
          priority: args.priority ?? "medium",
          due_at:
            typeof args.dueAt === "string"
              ? args.dueAt
              : new Date(Date.now() + 86400_000).toISOString(),
          tags: Array.isArray(args.tags) ? args.tags : ["lifeai"],
        });
        proposals.push({
          action_type: "create_task",
          title: `Create task: ${parsed.title}`,
          summary: "Pending your explicit approval before adding to TimeOS.",
          payload: parsed,
          idempotency_key: `ai-task-${Date.now()}`,
        });
        result = { proposed: true, status: "pending_approval", title: parsed.title };
        outputSummary = "Created task proposal for approval";
        break;
      }

      case "propose_calendar_event": {
        mode = "write_proposal";
        const parsed = ProposeCalendarEventSchema.parse({
          title: String(args.title || "Scheduled Event"),
          start_at: String(args.startAt || new Date(Date.now() + 86400_000).toISOString()),
          end_at: String(args.endAt || new Date(Date.now() + 90000_000).toISOString()),
          category: args.category ?? "general",
          location: typeof args.location === "string" ? args.location : "",
        });
        proposals.push({
          action_type: "create_calendar_event",
          title: `Schedule event: ${parsed.title}`,
          summary: "Pending your explicit approval before adding to Calendar.",
          payload: parsed,
          idempotency_key: `ai-ev-${Date.now()}`,
        });
        result = { proposed: true, status: "pending_approval", title: parsed.title };
        outputSummary = "Created calendar event proposal for approval";
        break;
      }

      case "propose_note": {
        mode = "write_proposal";
        const parsed = ProposeNoteSchema.parse({
          title: String(args.title || "LifeAI Draft Note"),
          content_md: String(args.contentMd || ""),
          folder: typeof args.folder === "string" ? args.folder : "General",
          tags: Array.isArray(args.tags) ? args.tags : ["lifeai"],
        });
        proposals.push({
          action_type: "create_note",
          title: `Save note: ${parsed.title}`,
          summary: "Pending your explicit approval before saving to BrainOS.",
          payload: parsed,
          idempotency_key: `ai-note-${Date.now()}`,
        });
        result = { proposed: true, status: "pending_approval", title: parsed.title };
        outputSummary = "Created BrainOS note proposal for approval";
        break;
      }

      case "propose_study_schedule": {
        mode = "write_proposal";
        const rawSessions = Array.isArray(args.sessions) ? args.sessions : [];
        const parsed = ProposeStudyScheduleSchema.parse({
          title: String(args.title || "Study Plan"),
          course_code: typeof args.courseCode === "string" ? args.courseCode : "",
          sessions: rawSessions.map((s: Record<string, unknown>) => ({
            title: String(s.title || "Study Session"),
            start_at: String(s.startAt || new Date(Date.now() + 86400_000).toISOString()),
            end_at: String(s.endAt || new Date(Date.now() + 90000_000).toISOString()),
            location: typeof s.location === "string" ? s.location : "Study Desk",
          })),
        });
        proposals.push({
          action_type: "create_study_schedule",
          title: `Add study schedule: ${parsed.title} (${parsed.sessions.length} session(s))`,
          summary: "Pending your explicit approval before adding study sessions to TimeOS.",
          payload: parsed,
          idempotency_key: `ai-study-${Date.now()}`,
        });
        result = {
          proposed: true,
          status: "pending_approval",
          sessionCount: parsed.sessions.length,
        };
        outputSummary = "Created study schedule proposal for approval";
        break;
      }

      case "propose_habit_log": {
        mode = "write_proposal";
        const habitName = String(args.habitName || "");
        const matchedHabit = snapshot.habits.find((h) =>
          h.name.toLowerCase().includes(habitName.toLowerCase())
        );
        const parsed = ProposeHabitLogSchema.parse({
          habit_id: matchedHabit?.id,
          habit_name: matchedHabit?.name || habitName,
          log_date:
            typeof args.logDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(args.logDate)
              ? args.logDate
              : new Date().toISOString().slice(0, 10),
          completed: args.completed !== false,
          notes: typeof args.notes === "string" ? args.notes : "",
        });
        proposals.push({
          action_type: "create_habit_log",
          title: `Log habit: ${parsed.habit_name} (${parsed.log_date})`,
          summary: "Pending your explicit approval before updating HabitOS streak.",
          payload: parsed,
          idempotency_key: `ai-habit-${Date.now()}`,
        });
        result = { proposed: true, status: "pending_approval", habit: parsed.habit_name };
        outputSummary = "Created habit log proposal for approval";
        break;
      }

      case "propose_record_update": {
        mode = "write_proposal";
        const parsed = ProposeRecordUpdateSchema.parse({
          entity_type: args.entityType,
          entity_id: String(args.entityId || ""),
          updates: {
            ...(typeof args.title === "string" ? { title: args.title } : {}),
            ...(typeof args.status === "string" ? { status: args.status } : {}),
            ...(typeof args.priority === "string" ? { priority: args.priority } : {}),
          },
        });
        proposals.push({
          action_type: "update_record",
          title: `Update ${parsed.entity_type}: ${String(args.summaryLabel || parsed.entity_id)}`,
          summary: "Pending your explicit approval before modifying the existing record.",
          payload: parsed,
          idempotency_key: `ai-upd-${Date.now()}`,
        });
        result = { proposed: true, status: "pending_approval", entityId: parsed.entity_id };
        outputSummary = "Created record update proposal for approval";
        break;
      }

      default: {
        if (CONNECTOR_TOOL_NAMES.has(name) && connectorRuntime) {
          const out = await runConnectorToolCall({
            name,
            args,
            runtime: connectorRuntime,
            proposals,
            toolsUsed,
            citations,
          });
          result = out.result;
          mode = out.mode;
          outputSummary = out.outputSummary;
        }
        break;
      }
    }

    toolsUsed.push({
      tool: name,
      mode,
      input: args,
      outputSummary,
    });

    return { result };
  };

  return {
    executeTool,
    toolsUsed,
    citations,
    proposals,
  };
}
