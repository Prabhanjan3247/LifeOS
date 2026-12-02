import type { AppearancePreferences } from "@/lib/theme/themes";

export type UserMode = "student" | "professional";
export type AIProvider = "none" | "openai" | "gemini" | "anthropic";

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  avatar_url?: string | null;
  mode: UserMode;
  currency: string;
  locale: string;
  timezone: string;
  notification_preferences: {
    in_app: boolean;
    email: boolean;
    push: boolean;
    subscription_reminders: boolean;
    deadline_reminders: boolean;
    daily_briefing: boolean;
  };
  dashboard_layout: {
    widgets: string[];
  };
  ai_provider: AIProvider;
  theme_preference?: "light" | "dark" | "system";
  appearance_preferences?: Partial<AppearancePreferences> | null;
  enabled_modules?: string[];
  onboarding_completed: boolean;
  created_at?: string;
}

export interface FinancialAccount {
  id: string;
  user_id: string;
  name: string;
  account_type: "cash" | "upi" | "bank" | "card" | "wallet";
  institution: string;
  currency: string;
  balance_minor: number;
  is_archived: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  user_id: string;
  name: string;
  kind: "expense" | "income" | "both";
  color: string;
  icon: string;
  is_system: boolean;
}

export type TransactionType = "expense" | "income" | "refund" | "transfer";

export interface Transaction {
  id: string;
  user_id: string;
  account_id: string;
  to_account_id?: string | null;
  category_id?: string | null;
  parent_transaction_id?: string | null;
  type: TransactionType;
  amount_minor: number;
  currency: string;
  merchant: string;
  description: string;
  occurred_at: string;
  payment_method: string;
  status: "cleared" | "pending" | "flagged_duplicate";
  source: "manual" | "csv" | "smart_capture" | "recurring";
  external_hash?: string | null;
  is_shared: boolean;
  split_metadata?: {
    total_people: number;
    my_share_minor: number;
    participants?: string[];
    settled?: boolean;
    settled_at?: string | null;
  } | null;
  tags: string[];
  created_at: string;
}

export interface Budget {
  id: string;
  user_id: string;
  category_id: string | null;
  month_key: string;
  limit_minor: number;
  alert_threshold_pct: number;
}

export interface SavingsGoal {
  id: string;
  user_id: string;
  name: string;
  target_minor: number;
  current_minor: number;
  target_date?: string | null;
  notes: string;
}

export interface Subscription {
  id: string;
  user_id: string;
  account_id?: string | null;
  category_id?: string | null;
  name: string;
  amount_minor: number;
  currency: string;
  billing_cycle: "weekly" | "monthly" | "quarterly" | "yearly";
  next_renewal_date: string;
  reminder_days_before: number;
  is_active: boolean;
  auto_create_transaction: boolean;
}

export interface Project {
  id: string;
  user_id: string;
  name: string;
  description: string;
  domain: "general" | "academic" | "career" | "finance" | "personal";
  status: "active" | "completed" | "archived";
  color: string;
  target_date?: string | null;
  milestones?: Array<{ id: string; title: string; done: boolean }>;
}

export interface TaskItem {
  id: string;
  user_id: string;
  project_id?: string | null;
  parent_task_id?: string | null;
  title: string;
  description: string;
  status: "todo" | "in_progress" | "blocked" | "done";
  priority: "low" | "medium" | "high" | "urgent";
  due_at?: string | null;
  estimated_minutes?: number | null;
  tags: string[];
  recurrence_rule?: string | null;
  subtasks?: Array<{ id: string; title: string; done: boolean }>;
  completed_at?: string | null;
  created_at: string;
}

export interface CalendarEvent {
  id: string;
  user_id: string;
  title: string;
  description: string;
  start_at: string;
  end_at: string;
  all_day: boolean;
  location: string;
  category: "general" | "exam" | "deadline" | "interview" | "travel" | "study" | "personal";
  recurrence_rule?: string | null;
  external_provider?: string | null;
  external_event_id?: string | null;
  source?: string | null;
  semester_id?: string | null;
  course_code?: string | null;
  timetable_slot_key?: string | null;
  is_cancelled?: boolean;
}

export interface FocusSession {
  id: string;
  user_id: string;
  task_id?: string | null;
  project_id?: string | null;
  mode: "pomodoro" | "deep_work" | "custom";
  duration_minutes: number;
  started_at: string;
  ended_at: string;
  notes: string;
}

export interface GradeBoundary {
  grade: string;
  min_percentage: number;
  grade_points: number;
}

export interface AssessmentTemplateItem {
  title: string;
  kind: "isa" | "esa" | "assignment" | "lab" | "quiz" | "project" | "other";
  max_marks: number;
  weight_pct: number;
  scaling_group?: string | null;
  group_weight_pct?: number | null;
}

export interface GradingScheme {
  id: string;
  user_id: string;
  name: string;
  scale_max: number;
  grade_boundaries: GradeBoundary[];
  assessment_template: AssessmentTemplateItem[];
  is_default: boolean;
}

export interface Semester {
  id: string;
  user_id: string;
  grading_scheme_id?: string | null;
  name: string;
  term_number: number;
  start_date?: string | null;
  end_date?: string | null;
  is_current: boolean;
  recorded_sgpa?: number | null;
  recorded_credits?: number | null;
}

export interface SyllabusUnit {
  unit: number;
  title: string;
  completed: boolean;
}

export interface Course {
  id: string;
  user_id: string;
  semester_id: string;
  code: string;
  title: string;
  credits: number;
  has_lab?: boolean;
  course_type?: string;
  enrollment_status?: string;
  source?: string;
  instructor: string;
  min_attendance_pct: number;
  syllabus_units: SyllabusUnit[];
  target_grade?: string | null;
}

export interface Assessment {
  id: string;
  user_id: string;
  course_id: string;
  title: string;
  kind: "isa" | "esa" | "assignment" | "lab" | "quiz" | "project" | "other";
  max_marks: number;
  obtained_marks: number | null;
  weight_pct: number;
  scaling_group?: string | null;
  group_weight_pct?: number | null;
  due_at?: string | null;
  status: "upcoming" | "completed" | "missed";
  result_status?: "published" | "unavailable" | "provisional" | "placeholder";
  source?: string;
}

export interface CourseAttendanceSnapshot {
  id: string;
  user_id: string;
  course_id: string;
  semester_id?: string | null;
  attended_classes: number;
  conducted_classes: number;
  portal_percentage?: number | null;
  calculated_percentage?: number | null;
  effective_date: string;
  source: string;
  notes?: string;
  created_at: string;
}

export interface AcademicImportHistoryItem {
  id: string;
  user_id: string;
  semester_id?: string | null;
  doc_types: string[];
  summary: Record<string, unknown>;
  undo_snapshot: Record<string, unknown>;
  undone_at?: string | null;
  created_at: string;
}

export interface AttendanceRecord {
  id: string;
  user_id: string;
  course_id: string;
  session_date: string;
  status: "present" | "absent" | "excused" | "cancelled";
  topic: string;
}

export interface JobApplication {
  id: string;
  user_id: string;
  company: string;
  role: string;
  location: string;
  stage: "wishlist" | "applied" | "assessment" | "interview" | "selected" | "rejected";
  job_type: "internship" | "full_time" | "part_time" | "contract";
  compensation_text: string;
  deadline_at?: string | null;
  applied_at?: string | null;
  follow_up_at?: string | null;
  recruiter_name?: string;
  recruiter_email?: string;
  job_url: string;
  job_description: string;
  min_cgpa?: number | null;
  resume_document_id?: string | null;
  checklist: { id: string; label: string; done: boolean }[];
  notes: string;
  created_at: string;
}

export interface Skill {
  id: string;
  user_id: string;
  name: string;
  category: string;
  proficiency: "beginner" | "intermediate" | "advanced" | "expert";
  years_experience: number;
  verified_by_document_id?: string | null;
}

export interface PortfolioProject {
  id: string;
  user_id: string;
  title: string;
  summary: string;
  tech_stack: string[];
  repo_url: string;
  live_url: string;
  highlights: string[];
  status: "idea" | "building" | "shipped";
}

export interface VaultDocument {
  id: string;
  user_id: string;
  title: string;
  category:
    | "certificate"
    | "receipt"
    | "invoice"
    | "travel_ticket"
    | "academic"
    | "resume"
    | "warranty"
    | "personal"
    | "other";
  folder?: string;
  storage_path: string;
  mime_type: string;
  size_bytes: number;
  file_hash?: string | null;
  ocr_status: "pending" | "processing" | "completed" | "failed";
  extracted_text: string;
  summary: string;
  structured_metadata: Record<string, unknown>;
  tags: string[];
  expiry_date?: string | null;
  is_archived: boolean;
  created_at: string;
}

export interface KnowledgeNote {
  id: string;
  user_id: string;
  title: string;
  content_md: string;
  folder: string;
  tags: string[];
  linked_note_ids: string[];
  is_pinned: boolean;
  updated_at: string;
}

export interface BookmarkItem {
  id: string;
  user_id: string;
  title: string;
  url: string;
  description: string;
  folder: string;
  tags: string[];
  created_at: string;
}

export interface Habit {
  id: string;
  user_id: string;
  name: string;
  description: string;
  frequency: "daily" | "weekly" | "custom";
  target_days_per_week: number;
  custom_days: number[];
  reminder_time?: string | null;
  color: string;
  is_active: boolean;
}

export interface HabitLog {
  id: string;
  user_id: string;
  habit_id: string;
  log_date: string;
  completed: boolean;
  value_numeric?: number | null;
  notes: string;
}

export interface PersonalGoal {
  id: string;
  user_id: string;
  title: string;
  category: string;
  target_date?: string | null;
  progress_pct: number;
  milestones: { id: string; title: string; done: boolean }[];
  status: "active" | "completed" | "paused";
}

export interface RoutineJournal {
  id: string;
  user_id: string;
  entry_date: string;
  sleep_hours?: number | null;
  exercise_minutes?: number | null;
  energy_level?: number | null;
  reflection: string;
}

export interface EntityLink {
  id: string;
  user_id: string;
  source_type: string;
  source_id: string;
  target_type: string;
  target_id: string;
  relationship: string;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface ApprovalRequest {
  id: string;
  user_id: string;
  source: "smart_capture" | "life_ai";
  action_type: string;
  title: string;
  summary: string;
  payload: Record<string, unknown>;
  proposed_links: Array<Record<string, unknown>>;
  status: "pending" | "approved" | "rejected" | "executed" | "failed";
  idempotency_key: string;
  executed_result?: Record<string, unknown> | null;
  created_at: string;
}

export interface AiTokenUsage {
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  estimated_cost_usd?: number | null;
}

export interface AiModulePermissions {
  finance: boolean;
  academics: boolean;
  time: boolean;
  career: boolean;
  habits: boolean;
  notes: boolean;
  vault: boolean;
}

export interface AiModelOption {
  id: string;
  label: string;
  description: string;
  tier: "efficient" | "reasoning" | "advanced" | "discovered";
  available?: boolean;
  deprecated?: boolean;
  supportsChat?: boolean;
  supportsFunctionCalling?: boolean;
}

export interface UserAiConfigSummary {
  provider: AIProvider;
  selectedModel: string;
  keyConfigured: boolean;
  keySource: "saved" | "session" | "env_dev" | "none";
  keyLast4: string | null;
  maskedKey: string | null;
  isVerified: boolean;
  credentialValidity: "unconfigured" | "valid" | "unverified" | "invalid";
  providerAvailable: boolean;
  activeReason: string;
  lastTestedAt: string | null;
  allowExternalAi: boolean;
  shareSensitiveContext: boolean;
  modulePermissions: AiModulePermissions;
  dailyTokenLimit: number;
  encryptionConfigured: boolean;
  sharedDevKeyAvailable: boolean;
  tokenUsage: {
    sessionPromptTokens: number;
    sessionCompletionTokens: number;
    sessionTotalTokens: number;
    lifetimePromptTokens: number;
    lifetimeCompletionTokens: number;
    lifetimeTotalTokens: number;
    requestsCount: number;
    estimatedCostUsd: number;
  };
  models: AiModelOption[];
}

export interface AiConversation {
  id: string;
  user_id: string;
  title: string;
  provider: string;
  created_at: string;
  updated_at: string;
}

export interface AiMessage {
  id: string;
  user_id: string;
  conversation_id: string;
  role: "user" | "assistant" | "tool";
  content: string;
  tool_calls?: Array<Record<string, unknown>> | null;
  citations?: Array<Record<string, unknown>> | null;
  provider_used?: string | null;
  model_used?: string | null;
  token_usage?: AiTokenUsage | null;
  created_at: string;
}

export interface NotificationItem {
  id: string;
  user_id: string;
  title: string;
  body: string;
  severity: "info" | "warning" | "success" | "urgent";
  module: string;
  action_url?: string | null;
  is_read: boolean;
  created_at: string;
}

export interface AuditLogItem {
  id: string;
  user_id: string;
  actor: "user" | "ai_approved" | "worker" | "system";
  action: string;
  entity_type: string;
  entity_id?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export type AutomationTriggerType =
  | "attendance_below_threshold"
  | "budget_near_limit"
  | "subscription_renewal_soon"
  | "document_expiring_soon"
  | "exam_upcoming"
  | "interview_scheduled";

export type AutomationActionType =
  | "in_app_warning"
  | "propose_revision_task"
  | "propose_interview_prep";

export interface AutomationRule {
  id: string;
  user_id: string;
  name: string;
  trigger_type: AutomationTriggerType;
  condition_config: Record<string, unknown>;
  action_type: AutomationActionType;
  is_enabled: boolean;
  last_triggered_at?: string | null;
  created_at: string;
}

export interface AutomationRun {
  id: string;
  user_id: string;
  rule_id: string;
  evaluation_key: string;
  status: "executed" | "skipped_duplicate" | "error";
  message: string;
  created_at: string;
}
