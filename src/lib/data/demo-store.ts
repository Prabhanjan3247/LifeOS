import { DEMO_USER_ID } from "@/lib/auth/session";
import {
  DEFAULT_PES_ASSESSMENT_TEMPLATE,
  DEFAULT_PES_GRADE_BOUNDARIES,
} from "@/lib/domain/academic";
import { getCurrentMonthKey } from "@/lib/utils";
import type {
  ApprovalRequest,
  Assessment,
  AttendanceRecord,
  AuditLogItem,
  BookmarkItem,
  Budget,
  CalendarEvent,
  Category,
  Course,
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

export interface DemoStoreState {
  profile: UserProfile;
  accounts: FinancialAccount[];
  categories: Category[];
  transactions: Transaction[];
  budgets: Budget[];
  savingsGoals: SavingsGoal[];
  subscriptions: Subscription[];
  projects: Project[];
  tasks: TaskItem[];
  calendarEvents: CalendarEvent[];
  focusSessions: FocusSession[];
  gradingSchemes: GradingScheme[];
  semesters: Semester[];
  courses: Course[];
  assessments: Assessment[];
  attendanceRecords: AttendanceRecord[];
  jobApplications: JobApplication[];
  skills: Skill[];
  portfolioProjects: PortfolioProject[];
  documents: VaultDocument[];
  notes: KnowledgeNote[];
  bookmarks: BookmarkItem[];
  habits: Habit[];
  habitLogs: HabitLog[];
  personalGoals: PersonalGoal[];
  routineJournals: RoutineJournal[];
  entityLinks: EntityLink[];
  approvalRequests: ApprovalRequest[];
  notifications: NotificationItem[];
  auditLogs: AuditLogItem[];
}

function daysFromNowIso(days: number, hour = 10): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
}

function dateOnlyDaysFromNow(days: number): string {
  return daysFromNowIso(days).slice(0, 10);
}

function createInitialDemoState(): DemoStoreState {
  const monthKey = getCurrentMonthKey();
  const prevMonthDate = new Date();
  prevMonthDate.setMonth(prevMonthDate.getMonth() - 1);
  const prevMonthIso = prevMonthDate.toISOString();

  const catFoodId = "11111111-1111-4111-8111-000000000001";
  const catGrocId = "11111111-1111-4111-8111-000000000002";
  const catTravelId = "11111111-1111-4111-8111-000000000003";
  const catEduId = "11111111-1111-4111-8111-000000000004";
  const catSubId = "11111111-1111-4111-8111-000000000005";
  const catSalId = "11111111-1111-4111-8111-000000000006";

  const accHdfcId = "22222222-2222-4222-8222-000000000001";
  const accUpiId = "22222222-2222-4222-8222-000000000002";
  const accCashId = "22222222-2222-4222-8222-000000000003";

  const schemeId = "33333333-3333-4333-8333-000000000001";
  const sem5Id = "44444444-4444-4444-8444-000000000001";
  const courseOsId = "55555555-5555-4555-8555-000000000001";
  const courseDbmsId = "55555555-5555-4555-8555-000000000002";
  const courseCnId = "55555555-5555-4555-8555-000000000003";

  const docFlightId = "66666666-6666-4666-8666-000000000001";
  const docResumeId = "66666666-6666-4666-8666-000000000002";
  const docCertId = "66666666-6666-4666-8666-000000000003";

  const txFlightId = "77777777-7777-4777-8777-000000000004";
  const evFlightId = "88888888-8888-4888-8888-000000000002";
  const projCareerId = "99999999-9999-4999-8999-000000000001";
  const projExamId = "99999999-9999-4999-8999-000000000002";
  const appStripeId = "aaaaaaaa-aaaa-4aaa-8aaa-000000000001";
  const habitCodeId = "bbbbbbbb-bbbb-4bbb-8bbb-000000000001";
  const habitRunId = "bbbbbbbb-bbbb-4bbb-8bbb-000000000002";
  const habitReadId = "bbbbbbbb-bbbb-4bbb-8bbb-000000000003";

  const habitLogs: HabitLog[] = [];
  for (let i = 0; i < 12; i += 1) {
    habitLogs.push({
      id: `hl-code-${i}`,
      user_id: DEMO_USER_ID,
      habit_id: habitCodeId,
      log_date: dateOnlyDaysFromNow(-i),
      completed: true,
      notes: "",
    });
    if (i % 2 === 0) {
      habitLogs.push({
        id: `hl-run-${i}`,
        user_id: DEMO_USER_ID,
        habit_id: habitRunId,
        log_date: dateOnlyDaysFromNow(-i),
        completed: true,
        notes: "5km morning pace",
      });
    }
    if (i < 6) {
      habitLogs.push({
        id: `hl-read-${i}`,
        user_id: DEMO_USER_ID,
        habit_id: habitReadId,
        log_date: dateOnlyDaysFromNow(-i),
        completed: true,
        notes: "",
      });
    }
  }

  return {
    profile: {
      id: DEMO_USER_ID,
      email: "aarav.sharma@demo.lifeos",
      full_name: "Aarav Sharma (Demo)",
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
      onboarding_completed: true,
    },
    accounts: [
      {
        id: accHdfcId,
        user_id: DEMO_USER_ID,
        name: "HDFC Savings",
        account_type: "bank",
        institution: "HDFC Bank",
        currency: "INR",
        balance_minor: 6425000, // ₹64,250
        is_archived: false,
        created_at: daysFromNowIso(-60),
      },
      {
        id: accUpiId,
        user_id: DEMO_USER_ID,
        name: "GPay UPI Lite",
        account_type: "upi",
        institution: "UPI",
        currency: "INR",
        balance_minor: 485000, // ₹4,850
        is_archived: false,
        created_at: daysFromNowIso(-45),
      },
      {
        id: accCashId,
        user_id: DEMO_USER_ID,
        name: "Cash Wallet",
        account_type: "cash",
        institution: "Physical",
        currency: "INR",
        balance_minor: 180000, // ₹1,800
        is_archived: false,
        created_at: daysFromNowIso(-45),
      },
    ],
    categories: [
      { id: catFoodId, user_id: DEMO_USER_ID, name: "Food & Dining", kind: "expense", color: "#f97316", icon: "utensils", is_system: true },
      { id: catGrocId, user_id: DEMO_USER_ID, name: "Groceries", kind: "expense", color: "#84cc16", icon: "shopping-basket", is_system: true },
      { id: catTravelId, user_id: DEMO_USER_ID, name: "Transport & Travel", kind: "expense", color: "#06b6d4", icon: "plane", is_system: true },
      { id: catEduId, user_id: DEMO_USER_ID, name: "Education & Books", kind: "expense", color: "#3b82f6", icon: "graduation-cap", is_system: true },
      { id: catSubId, user_id: DEMO_USER_ID, name: "Subscriptions", kind: "expense", color: "#ec4899", icon: "repeat", is_system: true },
      { id: catSalId, user_id: DEMO_USER_ID, name: "Salary & Stipend", kind: "income", color: "#22c55e", icon: "wallet", is_system: true },
    ],
    transactions: [
      {
        id: "77777777-7777-4777-8777-000000000001",
        user_id: DEMO_USER_ID,
        account_id: accHdfcId,
        category_id: catSalId,
        type: "income",
        amount_minor: 3500000, // ₹35,000 stipend
        currency: "INR",
        merchant: "TechCorp Internship Stipend",
        description: "Monthly engineering internship stipend",
        occurred_at: `${monthKey}-02T09:30:00.000Z`,
        payment_method: "bank",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: ["stipend"],
        created_at: daysFromNowIso(-10),
      },
      {
        id: "77777777-7777-4777-8777-000000000002",
        user_id: DEMO_USER_ID,
        account_id: accUpiId,
        category_id: catFoodId,
        type: "expense",
        amount_minor: 42500, // ₹425
        currency: "INR",
        merchant: "Swiggy",
        description: "Dinner bowl order",
        occurred_at: daysFromNowIso(-2, 20),
        payment_method: "upi",
        status: "cleared",
        source: "smart_capture",
        is_shared: false,
        tags: ["food"],
        created_at: daysFromNowIso(-2),
      },
      {
        id: "77777777-7777-4777-8777-000000000003",
        user_id: DEMO_USER_ID,
        account_id: accUpiId,
        category_id: catGrocId,
        type: "expense",
        amount_minor: 148000, // ₹1,480
        currency: "INR",
        merchant: "Blinkit",
        description: "Weekly hostel groceries & coffee",
        occurred_at: daysFromNowIso(-4, 18),
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: true,
        split_metadata: { total_people: 2, my_share_minor: 74000, participants: ["Aarav", "Rohan"] },
        tags: ["shared"],
        created_at: daysFromNowIso(-4),
      },
      {
        id: txFlightId,
        user_id: DEMO_USER_ID,
        account_id: accHdfcId,
        category_id: catTravelId,
        type: "expense",
        amount_minor: 545000, // ₹5,450
        currency: "INR",
        merchant: "IndiGo Airlines",
        description: "BLR -> DEL Hackathon flight ticket",
        occurred_at: daysFromNowIso(-6, 14),
        payment_method: "card",
        status: "cleared",
        source: "smart_capture",
        is_shared: false,
        tags: ["travel", "hackathon"],
        created_at: daysFromNowIso(-6),
      },
      {
        id: "77777777-7777-4777-8777-000000000005",
        user_id: DEMO_USER_ID,
        account_id: accUpiId,
        category_id: catEduId,
        type: "expense",
        amount_minor: 189900, // ₹1,899
        currency: "INR",
        merchant: "O'Reilly / DDIA Book",
        description: "Designing Data-Intensive Applications",
        occurred_at: daysFromNowIso(-8, 11),
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: ["books"],
        created_at: daysFromNowIso(-8),
      },
      {
        id: "77777777-7777-4777-8777-000000000006",
        user_id: DEMO_USER_ID,
        account_id: accHdfcId,
        category_id: catFoodId,
        type: "expense",
        amount_minor: 620000, // ₹6,200 prev month comparison
        currency: "INR",
        merchant: "Mess & Cafes",
        description: "Previous month food spend",
        occurred_at: prevMonthIso,
        payment_method: "upi",
        status: "cleared",
        source: "manual",
        is_shared: false,
        tags: [],
        created_at: prevMonthIso,
      },
    ],
    budgets: [
      { id: "b-overall", user_id: DEMO_USER_ID, category_id: null, month_key: monthKey, limit_minor: 1800000, alert_threshold_pct: 80 },
      { id: "b-food", user_id: DEMO_USER_ID, category_id: catFoodId, month_key: monthKey, limit_minor: 500000, alert_threshold_pct: 80 },
      { id: "b-travel", user_id: DEMO_USER_ID, category_id: catTravelId, month_key: monthKey, limit_minor: 600000, alert_threshold_pct: 85 },
    ],
    savingsGoals: [
      {
        id: "sg-1",
        user_id: DEMO_USER_ID,
        name: "Emergency & Laptop Upgrade Fund",
        target_minor: 12000000, // ₹1,20,000
        current_minor: 6850000, // ₹68,500
        target_date: dateOnlyDaysFromNow(150),
        notes: "Saving 40% of internship stipend monthly.",
      },
    ],
    subscriptions: [
      {
        id: "sub-1",
        user_id: DEMO_USER_ID,
        account_id: accHdfcId,
        category_id: catSubId,
        name: "Spotify Student",
        amount_minor: 5900, // ₹59
        currency: "INR",
        billing_cycle: "monthly",
        next_renewal_date: dateOnlyDaysFromNow(4),
        reminder_days_before: 5,
        is_active: true,
        auto_create_transaction: false,
      },
      {
        id: "sub-2",
        user_id: DEMO_USER_ID,
        account_id: accHdfcId,
        category_id: catSubId,
        name: "GitHub Copilot Pro",
        amount_minor: 83000, // ₹830
        currency: "INR",
        billing_cycle: "monthly",
        next_renewal_date: dateOnlyDaysFromNow(9),
        reminder_days_before: 3,
        is_active: true,
        auto_create_transaction: false,
      },
    ],
    projects: [
      {
        id: projCareerId,
        user_id: DEMO_USER_ID,
        name: "Summer SWE Internship Sprint",
        description: "Resume polish, DSA prep, and system design mocks",
        domain: "career",
        status: "active",
        color: "#6366f1",
        target_date: dateOnlyDaysFromNow(30),
      },
      {
        id: projExamId,
        user_id: DEMO_USER_ID,
        name: "Sem 5 ISA-2 Preparation",
        description: "OS, DBMS & Computer Networks unit revision",
        domain: "academic",
        status: "active",
        color: "#0ea5e9",
        target_date: dateOnlyDaysFromNow(14),
      },
    ],
    tasks: [
      {
        id: "task-1",
        user_id: DEMO_USER_ID,
        project_id: projExamId,
        title: "Revise Operating Systems Deadlock & Virtual Memory",
        description: "Solve past ISA-2 numerical problems",
        status: "in_progress",
        priority: "urgent",
        due_at: daysFromNowIso(1, 18),
        estimated_minutes: 90,
        tags: ["OS", "ISA-2"],
        created_at: daysFromNowIso(-2),
      },
      {
        id: "task-2",
        user_id: DEMO_USER_ID,
        project_id: projCareerId,
        title: "Complete Stripe Backend Take-home Review",
        description: "Verify idempotency tests and edge cases",
        status: "todo",
        priority: "high",
        due_at: daysFromNowIso(2, 21),
        estimated_minutes: 120,
        tags: ["career", "interview"],
        created_at: daysFromNowIso(-1),
      },
      {
        id: "task-3",
        user_id: DEMO_USER_ID,
        project_id: projExamId,
        title: "Submit DBMS Normalization Lab Report",
        description: "Upload PDF to university portal",
        status: "todo",
        priority: "medium",
        due_at: daysFromNowIso(4, 17),
        estimated_minutes: 45,
        tags: ["DBMS", "lab"],
        created_at: daysFromNowIso(-3),
      },
      {
        id: "task-4",
        user_id: DEMO_USER_ID,
        project_id: projCareerId,
        title: "Web check-in & pack ID for BLR -> DEL flight",
        description: "Generated from Smart Capture ticket link",
        status: "done",
        priority: "high",
        due_at: daysFromNowIso(5, 10),
        estimated_minutes: 20,
        tags: ["travel", "checklist"],
        completed_at: daysFromNowIso(-1),
        created_at: daysFromNowIso(-5),
      },
    ],
    calendarEvents: [
      {
        id: "ev-1",
        user_id: DEMO_USER_ID,
        title: "Operating Systems ISA-2 Exam",
        description: "Hall B-204, Units 3 & 4",
        start_at: daysFromNowIso(6, 9),
        end_at: daysFromNowIso(6, 11),
        all_day: false,
        location: "PES Block B-204",
        category: "exam",
      },
      {
        id: evFlightId,
        user_id: DEMO_USER_ID,
        title: "IndiGo Flight BLR -> DEL (Hackathon)",
        description: "PNR K8M4QX — Terminal 1",
        start_at: daysFromNowIso(8, 7),
        end_at: daysFromNowIso(8, 10),
        all_day: false,
        location: "Kempegowda International Airport",
        category: "travel",
      },
      {
        id: "ev-3",
        user_id: DEMO_USER_ID,
        title: "Technical Interview — Razorpay SWE Intern",
        description: "System design + TypeScript round",
        start_at: daysFromNowIso(3, 15),
        end_at: daysFromNowIso(3, 16),
        all_day: false,
        location: "Google Meet",
        category: "interview",
      },
    ],
    focusSessions: [
      {
        id: "fs-1",
        user_id: DEMO_USER_ID,
        task_id: "task-1",
        project_id: projExamId,
        mode: "pomodoro",
        duration_minutes: 50,
        started_at: daysFromNowIso(-1, 19),
        ended_at: daysFromNowIso(-1, 20),
        notes: "Completed page replacement algorithms",
      },
      {
        id: "fs-2",
        user_id: DEMO_USER_ID,
        task_id: "task-2",
        project_id: projCareerId,
        mode: "deep_work",
        duration_minutes: 90,
        started_at: daysFromNowIso(0, 9),
        ended_at: daysFromNowIso(0, 10),
        notes: "Practiced Graph + DP problems",
      },
    ],
    gradingSchemes: [
      {
        id: schemeId,
        user_id: DEMO_USER_ID,
        name: "PES University 10-Point Template",
        scale_max: 10,
        grade_boundaries: DEFAULT_PES_GRADE_BOUNDARIES,
        assessment_template: DEFAULT_PES_ASSESSMENT_TEMPLATE,
        is_default: true,
      },
    ],
    semesters: [
      {
        id: sem5Id,
        user_id: DEMO_USER_ID,
        grading_scheme_id: schemeId,
        name: "Semester 5 (2026)",
        term_number: 5,
        start_date: dateOnlyDaysFromNow(-75),
        end_date: dateOnlyDaysFromNow(45),
        is_current: true,
      },
    ],
    courses: [
      {
        id: courseOsId,
        user_id: DEMO_USER_ID,
        semester_id: sem5Id,
        code: "UE23CS301",
        title: "Operating Systems",
        credits: 4,
        instructor: "Dr. Kavitha R",
        min_attendance_pct: 75,
        syllabus_units: [
          { unit: 1, title: "Process & Thread Scheduling", completed: true },
          { unit: 2, title: "Synchronization & Deadlocks", completed: true },
          { unit: 3, title: "Memory Management & Paging", completed: false },
          { unit: 4, title: "File Systems & I/O", completed: false },
        ],
        target_grade: "S",
      },
      {
        id: courseDbmsId,
        user_id: DEMO_USER_ID,
        semester_id: sem5Id,
        code: "UE23CS302",
        title: "Database Management Systems",
        credits: 4,
        instructor: "Prof. Vikram Rao",
        min_attendance_pct: 75,
        syllabus_units: [
          { unit: 1, title: "ER Model & Relational Algebra", completed: true },
          { unit: 2, title: "SQL & Query Optimization", completed: true },
          { unit: 3, title: "Transactions & Concurrency", completed: true },
          { unit: 4, title: "Indexing & NoSQL", completed: false },
        ],
        target_grade: "A",
      },
      {
        id: courseCnId,
        user_id: DEMO_USER_ID,
        semester_id: sem5Id,
        code: "UE23CS303",
        title: "Computer Networks",
        credits: 4,
        instructor: "Dr. Meera Nair",
        min_attendance_pct: 75,
        syllabus_units: [
          { unit: 1, title: "Application & Transport Layer", completed: true },
          { unit: 2, title: "TCP Congestion Control", completed: false },
          { unit: 3, title: "Network Layer & Routing", completed: false },
          { unit: 4, title: "Link Layer & Security", completed: false },
        ],
        target_grade: "A",
      },
    ],
    assessments: [
      { id: "a-os-1", user_id: DEMO_USER_ID, course_id: courseOsId, title: "ISA 1", kind: "isa", max_marks: 50, obtained_marks: 45, weight_pct: 25, status: "completed" },
      { id: "a-os-2", user_id: DEMO_USER_ID, course_id: courseOsId, title: "ISA 2", kind: "isa", max_marks: 50, obtained_marks: null, weight_pct: 25, due_at: daysFromNowIso(6, 9), status: "upcoming" },
      { id: "a-os-3", user_id: DEMO_USER_ID, course_id: courseOsId, title: "Lab & Assignments", kind: "lab", max_marks: 20, obtained_marks: 18, weight_pct: 10, status: "completed" },
      { id: "a-os-4", user_id: DEMO_USER_ID, course_id: courseOsId, title: "ESA", kind: "esa", max_marks: 100, obtained_marks: null, weight_pct: 40, due_at: daysFromNowIso(35, 9), status: "upcoming" },
      { id: "a-db-1", user_id: DEMO_USER_ID, course_id: courseDbmsId, title: "ISA 1", kind: "isa", max_marks: 50, obtained_marks: 42, weight_pct: 25, status: "completed" },
      { id: "a-db-2", user_id: DEMO_USER_ID, course_id: courseDbmsId, title: "Lab & Assignments", kind: "lab", max_marks: 20, obtained_marks: 19, weight_pct: 10, status: "completed" },
      { id: "a-cn-1", user_id: DEMO_USER_ID, course_id: courseCnId, title: "ISA 1", kind: "isa", max_marks: 50, obtained_marks: 37, weight_pct: 25, status: "completed" },
    ],
    attendanceRecords: [
      ...Array.from({ length: 17 }, (_, idx) => ({
        id: `att-os-p-${idx}`,
        user_id: DEMO_USER_ID,
        course_id: courseOsId,
        session_date: dateOnlyDaysFromNow(-(idx + 1)),
        status: "present" as const,
        topic: `OS Lecture ${idx + 1}`,
      })),
      ...Array.from({ length: 3 }, (_, idx) => ({
        id: `att-os-a-${idx}`,
        user_id: DEMO_USER_ID,
        course_id: courseOsId,
        session_date: dateOnlyDaysFromNow(-(idx + 20)),
        status: "absent" as const,
        topic: "OS Missed Lecture",
      })),
      ...Array.from({ length: 13 }, (_, idx) => ({
        id: `att-cn-p-${idx}`,
        user_id: DEMO_USER_ID,
        course_id: courseCnId,
        session_date: dateOnlyDaysFromNow(-(idx + 1)),
        status: "present" as const,
        topic: `CN Lecture ${idx + 1}`,
      })),
      ...Array.from({ length: 6 }, (_, idx) => ({
        id: `att-cn-a-${idx}`,
        user_id: DEMO_USER_ID,
        course_id: courseCnId,
        session_date: dateOnlyDaysFromNow(-(idx + 15)),
        status: "absent" as const,
        topic: "CN Missed Lecture",
      })),
    ],
    jobApplications: [
      {
        id: appStripeId,
        user_id: DEMO_USER_ID,
        company: "Razorpay",
        role: "Software Engineer Intern",
        location: "Bengaluru",
        stage: "interview",
        job_type: "internship",
        compensation_text: "₹60,000 / month",
        deadline_at: daysFromNowIso(3, 15),
        applied_at: dateOnlyDaysFromNow(-12),
        job_url: "https://razorpay.com/jobs",
        job_description: "Seeking TypeScript, React, Next.js, Node.js, PostgreSQL, REST API, and System Design experience.",
        min_cgpa: 7.5,
        resume_document_id: docResumeId,
        checklist: [
          { id: "c1", label: "Review payment idempotency concepts", done: true },
          { id: "c2", label: "Practice PostgreSQL indexing scenarios", done: false },
        ],
        notes: "Recruiter confirmed round 2 technical interview.",
        created_at: daysFromNowIso(-12),
      },
      {
        id: "aaaaaaaa-aaaa-4aaa-8aaa-000000000002",
        user_id: DEMO_USER_ID,
        company: "Atlassian",
        role: "SDE Intern",
        location: "Bengaluru / Remote",
        stage: "assessment",
        job_type: "internship",
        compensation_text: "₹1,10,000 / month",
        deadline_at: daysFromNowIso(7, 23),
        applied_at: dateOnlyDaysFromNow(-5),
        job_url: "https://atlassian.com/careers",
        job_description: "Java, Python, TypeScript, Data Structures, Algorithms, Docker, AWS, CI/CD.",
        min_cgpa: 8.0,
        resume_document_id: docResumeId,
        checklist: [{ id: "c3", label: "Complete HackerRank OA", done: false }],
        notes: "Online assessment link received.",
        created_at: daysFromNowIso(-5),
      },
    ],
    skills: [
      { id: "sk-1", user_id: DEMO_USER_ID, name: "TypeScript", category: "Language", proficiency: "advanced", years_experience: 2.0 },
      { id: "sk-2", user_id: DEMO_USER_ID, name: "React", category: "Frontend", proficiency: "advanced", years_experience: 2.0 },
      { id: "sk-3", user_id: DEMO_USER_ID, name: "Next.js", category: "Full-Stack", proficiency: "advanced", years_experience: 1.5 },
      { id: "sk-4", user_id: DEMO_USER_ID, name: "PostgreSQL", category: "Database", proficiency: "intermediate", years_experience: 1.5 },
      { id: "sk-5", user_id: DEMO_USER_ID, name: "Python", category: "Language", proficiency: "advanced", years_experience: 2.5 },
      { id: "sk-6", user_id: DEMO_USER_ID, name: "Docker", category: "DevOps", proficiency: "intermediate", years_experience: 1.0, verified_by_document_id: docCertId },
    ],
    portfolioProjects: [
      {
        id: "pp-1",
        user_id: DEMO_USER_ID,
        title: "LifeOS — AI Personal Operating System",
        summary: "Unified full-stack Next.js, Supabase pgvector, and worker platform.",
        tech_stack: ["Next.js", "TypeScript", "PostgreSQL", "pgvector", "Tailwind CSS"],
        repo_url: "https://github.com/example/lifeos",
        live_url: "https://lifeos-demo.vercel.app",
        highlights: ["Integer minor-unit finance engine", "Human-in-the-loop AI tool calling"],
        status: "shipped",
      },
    ],
    documents: [
      {
        id: docFlightId,
        user_id: DEMO_USER_ID,
        title: "IndiGo_BLR_DEL_Ticket.pdf",
        category: "travel_ticket",
        storage_path: `${DEMO_USER_ID}/IndiGo_BLR_DEL_Ticket.pdf`,
        mime_type: "application/pdf",
        size_bytes: 184220,
        ocr_status: "completed",
        extracted_text: "IndiGo E-Ticket PNR K8M4QX BLR -> DEL Fare INR 5450.00 Departure 07:00 Terminal 1",
        summary: "IndiGo flight ticket BLR to DEL (PNR K8M4QX), total fare ₹5,450.",
        structured_metadata: { pnr: "K8M4QX", amount_minor: 545000, route: "BLR -> DEL" },
        tags: ["travel", "indigo", "hackathon"],
        is_archived: false,
        created_at: daysFromNowIso(-6),
      },
      {
        id: docResumeId,
        user_id: DEMO_USER_ID,
        title: "Aarav_Sharma_SWE_Resume_v4.pdf",
        category: "resume",
        storage_path: `${DEMO_USER_ID}/Aarav_Sharma_SWE_Resume_v4.pdf`,
        mime_type: "application/pdf",
        size_bytes: 245100,
        ocr_status: "completed",
        extracted_text: "Aarav Sharma B.Tech CSE CGPA 8.75 Skills: TypeScript, React, Next.js, PostgreSQL, Python, Docker, System Design",
        summary: "SWE Intern Resume v4 highlighting full-stack TypeScript & PostgreSQL projects.",
        structured_metadata: { version: "v4", cgpa: 8.75 },
        tags: ["resume", "swe"],
        is_archived: false,
        created_at: daysFromNowIso(-14),
      },
      {
        id: docCertId,
        user_id: DEMO_USER_ID,
        title: "AWS_Cloud_Practitioner_Cert.pdf",
        category: "certificate",
        storage_path: `${DEMO_USER_ID}/AWS_Cloud_Practitioner_Cert.pdf`,
        mime_type: "application/pdf",
        size_bytes: 312000,
        ocr_status: "completed",
        extracted_text: "Certificate of Completion: AWS & Docker Containerization Fundamentals",
        summary: "Cloud & Docker certification linked to CareerOS skills.",
        structured_metadata: { issuer: "AWS Training" },
        tags: ["certificate", "cloud"],
        expiry_date: dateOnlyDaysFromNow(28),
        is_archived: false,
        created_at: daysFromNowIso(-30),
      },
    ],
    notes: [
      {
        id: "note-1",
        user_id: DEMO_USER_ID,
        title: "PostgreSQL Indexing & Query Plans",
        content_md: "# PostgreSQL B-Tree vs IVFFlat\n\n- Use composite indexes `(user_id, occurred_at DESC)` for ledger scans.\n- Use `pgvector` cosine distance `<=>` with `ivfflat` for semantic RAG chunks.\n- Always verify RLS policies with `auth.uid() = user_id`.",
        folder: "Systems & DB",
        tags: ["postgresql", "dbms", "interview"],
        linked_note_ids: ["note-2"],
        is_pinned: true,
        updated_at: daysFromNowIso(-1),
      },
      {
        id: "note-2",
        user_id: DEMO_USER_ID,
        title: "OS Deadlock Avoidance Notes",
        content_md: "# Banker's Algorithm\n\nNeed = Max - Allocation. Safe sequence exists when every process can satisfy its remaining Need using Work vector.",
        folder: "Sem 5 Academics",
        tags: ["os", "isa-2"],
        linked_note_ids: ["note-1"],
        is_pinned: false,
        updated_at: daysFromNowIso(-2),
      },
    ],
    bookmarks: [
      {
        id: "bm-1",
        user_id: DEMO_USER_ID,
        title: "Supabase Row Level Security Guide",
        url: "https://supabase.com/docs/guides/database/postgres/row-level-security",
        description: "Official RLS patterns for multi-tenant isolation",
        folder: "Engineering",
        tags: ["supabase", "security"],
        created_at: daysFromNowIso(-7),
      },
    ],
    habits: [
      { id: habitCodeId, user_id: DEMO_USER_ID, name: "Solve 2 DSA Problems", description: "Daily interview readiness", frequency: "daily", target_days_per_week: 7, custom_days: [0,1,2,3,4,5,6], color: "#6366f1", is_active: true },
      { id: habitRunId, user_id: DEMO_USER_ID, name: "Morning 5K / Cardio", description: "Keep consistent energy", frequency: "custom", target_days_per_week: 4, custom_days: [1,3,5,0], color: "#10b981", is_active: true },
      { id: habitReadId, user_id: DEMO_USER_ID, name: "Read 20 Pages Technical Book", description: "DDIA / System Design", frequency: "daily", target_days_per_week: 6, custom_days: [1,2,3,4,5,6], color: "#f59e0b", is_active: true },
    ],
    habitLogs,
    personalGoals: [
      {
        id: "pg-1",
        user_id: DEMO_USER_ID,
        title: "Secure Summer 2027 SWE Internship",
        category: "career",
        target_date: dateOnlyDaysFromNow(45),
        progress_pct: 65,
        milestones: [
          { id: "m1", title: "Ship 2 portfolio projects", done: true },
          { id: "m2", title: "Complete 100 LeetCode mediums", done: true },
          { id: "m3", title: "Clear technical interviews", done: false },
        ],
        status: "active",
      },
    ],
    routineJournals: [
      {
        id: "rj-1",
        user_id: DEMO_USER_ID,
        entry_date: dateOnlyDaysFromNow(0),
        sleep_hours: 7.5,
        exercise_minutes: 35,
        energy_level: 4,
        reflection: "Focused morning deep work block before classes.",
      },
    ],
    entityLinks: [
      {
        id: "el-1",
        user_id: DEMO_USER_ID,
        source_type: "document",
        source_id: docFlightId,
        target_type: "transaction",
        target_id: txFlightId,
        relationship: "extracted_expense",
        metadata: { amount_minor: 545000 },
        created_at: daysFromNowIso(-6),
      },
      {
        id: "el-2",
        user_id: DEMO_USER_ID,
        source_type: "document",
        source_id: docFlightId,
        target_type: "calendar_event",
        target_id: evFlightId,
        relationship: "scheduled_itinerary",
        metadata: { pnr: "K8M4QX" },
        created_at: daysFromNowIso(-6),
      },
      {
        id: "el-3",
        user_id: DEMO_USER_ID,
        source_type: "document",
        source_id: docCertId,
        target_type: "skill",
        target_id: "sk-6",
        relationship: "verifies_skill",
        metadata: { skill: "Docker" },
        created_at: daysFromNowIso(-10),
      },
    ],
    approvalRequests: [],
    notifications: [
      {
        id: "notif-1",
        user_id: DEMO_USER_ID,
        title: "CN Attendance Warning (68.4%)",
        body: "Computer Networks attendance is below your 75% target. Attend next 4 classes to recover.",
        severity: "warning",
        module: "academicos",
        action_url: "/academics",
        is_read: false,
        created_at: daysFromNowIso(0, 8),
      },
      {
        id: "notif-2",
        user_id: DEMO_USER_ID,
        title: "Spotify Student renews in 4 days",
        body: "Upcoming subscription charge of ₹59 from HDFC Savings.",
        severity: "info",
        module: "financeos",
        action_url: "/finance",
        is_read: false,
        created_at: daysFromNowIso(-1, 9),
      },
      {
        id: "notif-3",
        user_id: DEMO_USER_ID,
        title: "AWS Certificate expiring in 28 days",
        body: "Review renewal options in VaultOS.",
        severity: "info",
        module: "vaultos",
        action_url: "/vault",
        is_read: false,
        created_at: daysFromNowIso(-1, 14),
      },
    ],
    auditLogs: [
      {
        id: "aud-1",
        user_id: DEMO_USER_ID,
        actor: "ai_approved",
        action: "smart_capture.approved_flight_bundle",
        entity_type: "document",
        entity_id: docFlightId,
        metadata: { created_links: 2, pnr: "K8M4QX" },
        created_at: daysFromNowIso(-6),
      },
      {
        id: "aud-2",
        user_id: DEMO_USER_ID,
        actor: "user",
        action: "finance.transaction_created",
        entity_type: "transaction",
        entity_id: "77777777-7777-4777-8777-000000000003",
        metadata: { merchant: "Blinkit", is_shared: true },
        created_at: daysFromNowIso(-4),
      },
    ],
  };
}

const globalForDemo = globalThis as unknown as {
  __lifeosDemoStore?: DemoStoreState;
};

export function getDemoStore(): DemoStoreState {
  if (!globalForDemo.__lifeosDemoStore) {
    globalForDemo.__lifeosDemoStore = createInitialDemoState();
  }
  return globalForDemo.__lifeosDemoStore;
}

export function resetDemoStore(): DemoStoreState {
  globalForDemo.__lifeosDemoStore = createInitialDemoState();
  return globalForDemo.__lifeosDemoStore;
}
