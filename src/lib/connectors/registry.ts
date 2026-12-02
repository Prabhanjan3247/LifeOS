import type {
  ConnectorAvailabilityStatus,
  ConnectorDefinition,
  IntegrationConnection,
  PublicConnectorSummary,
} from "@/lib/connectors/types";
import { hasConfiguredEncryptionKey } from "@/lib/security/crypto";

export const CONNECTOR_REGISTRY: ConnectorDefinition[] = [
  {
    providerId: "google_calendar",
    name: "Google Calendar",
    tagline: "Two-way & one-way class, exam, and event sync",
    description:
      "Read authorized calendars into TimeOS, detect overlaps cleanly, create a dedicated LifeOS calendar, and export classes & exams.",
    category: "Calendar & Scheduling",
    authMethod: "oauth2_pkce",
    envRequirement: "google",
    availablePermissions: [
      {
        scope: "https://www.googleapis.com/auth/calendar.readonly",
        label: "Read authorized calendars & event schedules",
        mode: "read",
        defaultSelected: true,
      },
      {
        scope: "https://www.googleapis.com/auth/calendar.events",
        label: "Create & update LifeOS classes/exams in a dedicated calendar",
        mode: "write",
      },
      {
        scope: "openid email profile",
        label: "Verify Google account email & identity",
        mode: "read",
        defaultSelected: true,
      },
    ],
    supportedTools: [
      "google_calendar_list_events",
      "google_calendar_find_free_slots",
      "google_calendar_propose_event",
    ],
    supportedActions: ["Read calendars", "Import external events", "Export classes & exams", "Free-slot finder"],
    connectedModules: ["TimeOS", "AcademicOS", "LifeAI"],
    readCapabilities: ["Calendars list", "Recurring events & exceptions", "Incremental syncToken cursors"],
    writeCapabilities: ["Create dedicated LifeOS calendar", "Approval-gated event export"],
    supportedSyncModes: ["read_only", "import_only", "export_only", "two_way"],
    defaultSyncMode: "import_only",
    syncStrategy: "Incremental syncToken cursor with external ID deduplication; preserves unrelated Google events.",
    tokenLifecycle: "Short-lived access token refreshed automatically via encrypted AES-256-GCM refresh token; supports instant revocation.",
    rateLimits: "Google Calendar API quota with exponential backoff on HTTP 429 / 503.",
    errorHandling: "Stops sync on 401 revoked token, marks connection expired, logs sanitized audit trail.",
    complianceNote: "Standard Google Calendar scopes require OAuth consent screen review for public verification beyond 100 test users.",
    implemented: true,
  },
  {
    providerId: "google_drive",
    name: "Google Drive",
    tagline: "Explicit file-selected notes, PDFs & resumes (drive.file)",
    description:
      "Use narrow drive.file authorization with explicit file selection to import lecture notes, resumes, and certificates into VaultOS & BrainOS.",
    category: "Cloud Storage",
    authMethod: "oauth2_pkce",
    envRequirement: "google",
    availablePermissions: [
      {
        scope: "https://www.googleapis.com/auth/drive.file",
        label: "Access only files you explicitly select or create in LifeOS",
        mode: "read",
        defaultSelected: true,
      },
      {
        scope: "openid email profile",
        label: "Verify Google account email",
        mode: "read",
        defaultSelected: true,
      },
    ],
    supportedTools: [
      "google_drive_search_selected_files",
      "google_drive_read_selected_document",
    ],
    supportedActions: ["Select specific Drive files", "Import notes/PDFs to VaultOS & BrainOS", "Export revision summaries"],
    connectedModules: ["VaultOS", "BrainOS", "LifeAI"],
    readCapabilities: ["Metadata & text export of user-selected files only (never full Drive)"],
    writeCapabilities: ["Export LifeOS revision summaries with explicit approval"],
    supportedSyncModes: ["read_only", "import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "User-initiated file selection via Drive Picker / selected file IDs; checksum-verified idempotent import.",
    tokenLifecycle: "AES-256-GCM encrypted OAuth 2.0 tokens; server-side only.",
    rateLimits: "Drive API per-user quota with capped file sizes and exponential backoff.",
    errorHandling: "Rejects unchosen files cleanly and surfaces partial import errors.",
    complianceNote: "Uses non-sensitive drive.file scope whenever possible to avoid restricted full-Drive verification.",
    implemented: true,
  },
  {
    providerId: "google_tasks",
    name: "Google Tasks",
    tagline: "Sync authorized task lists & assignment due dates",
    description:
      "Import selected Google Task lists into TimeOS Kanban with due dates and completion tracking without duplicate task loops.",
    category: "Productivity",
    authMethod: "oauth2_pkce",
    envRequirement: "google",
    availablePermissions: [
      {
        scope: "https://www.googleapis.com/auth/tasks.readonly",
        label: "Read task lists, due dates & completion status",
        mode: "read",
        defaultSelected: true,
      },
      {
        scope: "https://www.googleapis.com/auth/tasks",
        label: "Create & complete tasks via Approval Inbox",
        mode: "write",
      },
      {
        scope: "openid email profile",
        label: "Verify Google account email",
        mode: "read",
        defaultSelected: true,
      },
    ],
    supportedTools: ["google_tasks_list", "google_tasks_propose_task"],
    supportedActions: ["Select task lists", "Import assignments & todos", "Approval-gated task creation"],
    connectedModules: ["TimeOS", "AcademicOS", "LifeAI"],
    readCapabilities: ["Authorized task lists", "Due timestamps & completion states"],
    writeCapabilities: ["Approval-gated task insertion & completion updates"],
    supportedSyncModes: ["read_only", "import_only", "two_way"],
    defaultSyncMode: "import_only",
    syncStrategy: "External ID checksum mapping in integration_external_mappings prevents sync loops.",
    tokenLifecycle: "AES-256-GCM encrypted OAuth tokens with refresh & revoke.",
    rateLimits: "Google Tasks API quotas with rate-limit guards.",
    errorHandling: "Preserves local edits and reports external validation errors clearly.",
    complianceNote: "Non-sensitive Google Tasks scope subject to standard OAuth consent review.",
    implemented: true,
  },
  {
    providerId: "google_docs_sheets",
    name: "Google Docs & Sheets",
    tagline: "Import study docs & export expenses, attendance & marks",
    description:
      "Import selected Google Docs study notes into BrainOS and export FinanceOS monthly reports or AcademicOS performance sheets.",
    category: "Productivity",
    authMethod: "oauth2_pkce",
    envRequirement: "google",
    availablePermissions: [
      {
        scope: "https://www.googleapis.com/auth/drive.file",
        label: "Create & read user-selected Docs/Sheets owned or opened by LifeOS",
        mode: "write",
        defaultSelected: true,
      },
      {
        scope: "https://www.googleapis.com/auth/spreadsheets",
        label: "Export structured FinanceOS / AcademicOS reports to Sheets",
        mode: "write",
      },
      {
        scope: "openid email profile",
        label: "Verify Google account email",
        mode: "read",
        defaultSelected: true,
      },
    ],
    supportedTools: ["google_drive_read_selected_document"],
    supportedActions: [
      "Import selected Google Docs to BrainOS",
      "Export FinanceOS monthly expense sheet",
      "Export AcademicOS attendance & marks summary",
    ],
    connectedModules: ["BrainOS", "FinanceOS", "AcademicOS"],
    readCapabilities: ["Selected study notes text extraction"],
    writeCapabilities: ["Create formatted expense & academic reports with explicit confirmation"],
    supportedSyncModes: ["import_only", "export_only"],
    defaultSyncMode: "export_only",
    syncStrategy: "File-specific drive.file export; never scans unrelated Docs/Sheets.",
    tokenLifecycle: "AES-256-GCM encrypted OAuth tokens with instant disconnect.",
    rateLimits: "Google Docs/Sheets write throttling & retry backoff.",
    errorHandling: "Validates export payloads before creating remote sheets.",
    complianceNote: "Requires OAuth verification for broad release if spreadsheets scope is requested.",
    implemented: true,
  },
  {
    providerId: "gmail",
    name: "Gmail (Phase 2 — Selective Scan)",
    tagline: "Stage internship interviews, exam notices & receipts",
    description:
      "Selectively scan authorized messages matching placement/exam/receipt queries and stage records for approval — never bulk-ingested or sent automatically.",
    category: "Communication",
    authMethod: "oauth2_pkce",
    envRequirement: "google",
    availablePermissions: [
      {
        scope: "https://www.googleapis.com/auth/gmail.readonly",
        label: "Read-only selective search (never sends, deletes, or bulk-ingests mailbox)",
        mode: "read",
        sensitive: true,
        defaultSelected: true,
      },
      {
        scope: "openid email profile",
        label: "Verify Google account email",
        mode: "read",
        defaultSelected: true,
      },
    ],
    supportedTools: ["gmail_find_authorized_messages", "gmail_extract_interview_details"],
    supportedActions: [
      "Find placement & interview emails",
      "Detect exam announcements",
      "Extract travel/purchase receipts into Approval Inbox",
    ],
    connectedModules: ["Smart Capture", "CareerOS", "FinanceOS", "LifeAI"],
    readCapabilities: ["Query-scoped selective headers & snippets (interview, exam, receipt)"],
    writeCapabilities: ["None external — all LifeOS actions enter Approval Inbox first"],
    supportedSyncModes: ["read_only"],
    defaultSyncMode: "read_only",
    syncStrategy: "Targeted query filter only; raw email content is isolated from Gemini unless explicitly permitted.",
    tokenLifecycle: "AES-256-GCM encrypted tokens; disconnect revokes immediately.",
    rateLimits: "Gmail quota per-user/sec with max 15 results per query.",
    errorHandling: "Surfaces Google Restricted Scope CASA verification requirements cleanly.",
    complianceNote:
      "Restricted Google OAuth Scope: requires Google OAuth verification & Google API Services User Data Policy (Limited Use) compliance before public production use.",
    implemented: true,
  },
  {
    providerId: "github",
    name: "GitHub",
    tagline: "Sync repositories, READMEs, issues & project milestones",
    description:
      "Connect selected repositories via GitHub OAuth / App to track CareerOS portfolio projects, README docs, and convert open issues/milestones into TimeOS tasks.",
    category: "Developer Tools",
    authMethod: "github_app_oauth",
    envRequirement: "github",
    availablePermissions: [
      {
        scope: "read:user user:email",
        label: "Read GitHub profile identity",
        mode: "read",
        defaultSelected: true,
      },
      {
        scope: "public_repo",
        label: "Read selected public repositories, READMEs, issues & milestones",
        mode: "read",
        defaultSelected: true,
      },
      {
        scope: "repo",
        label: "Access selected private repositories (optional)",
        mode: "read",
        sensitive: true,
      },
    ],
    supportedTools: [
      "github_list_repositories",
      "github_list_issues",
      "github_get_project_summary",
    ],
    supportedActions: [
      "Import repositories to CareerOS Portfolio",
      "Import open issues & milestones to TimeOS",
      "Suggest portfolio & README improvements via LifeAI",
    ],
    connectedModules: ["CareerOS", "TimeOS", "LifeAI"],
    readCapabilities: ["Repository metadata", "README markdown", "Open issues & milestones"],
    writeCapabilities: ["Approval-gated CareerOS portfolio & TimeOS task imports (no unapproved pushes)"],
    supportedSyncModes: ["read_only", "import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "Selected repositories list + ETag conditional fetch & mapping deduplication.",
    tokenLifecycle: "AES-256-GCM encrypted GitHub OAuth / installation token; server-side only.",
    rateLimits: "5,000 req/hr authenticated GitHub REST API limit with X-RateLimit-Remaining tracking.",
    errorHandling: "Handles 403 rate limits and revoked tokens cleanly.",
    complianceNote: "Prefer fine-grained GitHub App repository installation in production rather than classic broad PATs.",
    implemented: true,
  },
  {
    providerId: "notion",
    name: "Notion",
    tagline: "Import selected knowledge pages & study databases",
    description:
      "Synchronize selected Notion study pages and databases into BrainOS Markdown notes.",
    category: "Productivity",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "read_content", label: "Read explicitly shared Notion pages", mode: "read" }],
    supportedTools: [],
    supportedActions: ["Coming soon — schema & adapter interface prepared"],
    connectedModules: ["BrainOS", "TimeOS"],
    readCapabilities: ["Explicitly shared pages"],
    writeCapabilities: [],
    supportedSyncModes: ["import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "Incremental last_edited_time cursor",
    tokenLifecycle: "OAuth 2.0 token encrypted at rest",
    rateLimits: "3 req/s",
    errorHandling: "Retry-After header backoff",
    complianceNote: "Planned incremental adapter (v2.5 roadmap).",
    implemented: false,
  },
  {
    providerId: "todoist",
    name: "Todoist",
    tagline: "Two-way personal task & deadline sync",
    description: "Sync Todoist projects and due dates with TimeOS Kanban boards.",
    category: "Productivity",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "data:read_write", label: "Read & update Todoist tasks", mode: "write" }],
    supportedTools: [],
    supportedActions: ["Coming soon — adapter documented"],
    connectedModules: ["TimeOS"],
    readCapabilities: ["Active tasks & projects"],
    writeCapabilities: ["Approval-gated completion sync"],
    supportedSyncModes: ["import_only", "two_way"],
    defaultSyncMode: "import_only",
    syncStrategy: "Sync API token cursor",
    tokenLifecycle: "OAuth 2.0 encrypted at rest",
    rateLimits: "Standard Sync API limits",
    errorHandling: "Graceful backoff on 429",
    complianceNote: "Planned incremental adapter.",
    implemented: false,
  },
  {
    providerId: "microsoft_outlook",
    name: "Microsoft Outlook & Calendar",
    tagline: "Microsoft Graph calendar events & deadline notices",
    description: "Connect Outlook / M365 calendars and campus mail via Microsoft Graph OAuth.",
    category: "Calendar & Scheduling",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "Calendars.Read", label: "Read Outlook calendar events", mode: "read" }],
    supportedTools: [],
    supportedActions: ["Coming soon — Graph adapter documented"],
    connectedModules: ["TimeOS", "LifeAI"],
    readCapabilities: ["Calendars & events"],
    writeCapabilities: [],
    supportedSyncModes: ["read_only", "import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "Microsoft Graph delta queries",
    tokenLifecycle: "OAuth 2.0 refresh tokens encrypted at rest",
    rateLimits: "Graph throttling backoff",
    errorHandling: "Delta token reset on 410 Gone",
    complianceNote: "Requires Azure Entra ID App registration.",
    implemented: false,
  },
  {
    providerId: "onedrive",
    name: "Microsoft OneDrive",
    tagline: "Cloud file backup & document import for VaultOS",
    description: "Import selected PDFs, certificates, and study decks from OneDrive.",
    category: "Cloud Storage",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "Files.Read", label: "Read selected OneDrive files", mode: "read" }],
    supportedTools: [],
    supportedActions: ["Coming soon — adapter documented"],
    connectedModules: ["VaultOS"],
    readCapabilities: ["Selected files"],
    writeCapabilities: [],
    supportedSyncModes: ["import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "Graph drive delta",
    tokenLifecycle: "OAuth 2.0 encrypted at rest",
    rateLimits: "Graph limits",
    errorHandling: "Retry-After handling",
    complianceNote: "Planned incremental adapter.",
    implemented: false,
  },
  {
    providerId: "dropbox",
    name: "Dropbox",
    tagline: "Selective folder sync for VaultOS records",
    description: "Import selected study documents & invoices from Dropbox App folders.",
    category: "Cloud Storage",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "files.content.read", label: "Read App-folder files", mode: "read" }],
    supportedTools: [],
    supportedActions: ["Coming soon — adapter documented"],
    connectedModules: ["VaultOS"],
    readCapabilities: ["App folder files"],
    writeCapabilities: [],
    supportedSyncModes: ["import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "list_folder/continue cursor",
    tokenLifecycle: "OAuth 2.0 short-lived token + refresh",
    rateLimits: "Dropbox API limits",
    errorHandling: "Rate-limit backoff",
    complianceNote: "Planned incremental adapter.",
    implemented: false,
  },
  {
    providerId: "trello",
    name: "Trello",
    tagline: "Import team project boards & cards into TimeOS",
    description: "Pull selected Trello board cards and due dates into LifeOS tasks.",
    category: "Productivity",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "read", label: "Read selected Trello boards", mode: "read" }],
    supportedTools: [],
    supportedActions: ["Coming soon — adapter documented"],
    connectedModules: ["TimeOS"],
    readCapabilities: ["Boards, lists & cards"],
    writeCapabilities: [],
    supportedSyncModes: ["import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "Webhook + poll cursor",
    tokenLifecycle: "Encrypted OAuth token",
    rateLimits: "100 req/10s per token",
    errorHandling: "Graceful backoff",
    complianceNote: "Planned incremental adapter.",
    implemented: false,
  },
  {
    providerId: "telegram",
    name: "Telegram Bot",
    tagline: "Class reminders & quick mobile expense/note capture",
    description: "Receive upcoming class & exam alerts and forward receipts to Smart Capture via webhook.",
    category: "Communication",
    authMethod: "bot_token",
    envRequirement: "planned",
    availablePermissions: [{ scope: "webhook_messages", label: "Receive forwarded notes & send reminders", mode: "write" }],
    supportedTools: [],
    supportedActions: ["Coming soon — webhook verification documented"],
    connectedModules: ["Smart Capture", "Notifications"],
    readCapabilities: ["Verified chat messages"],
    writeCapabilities: ["Opt-in reminders"],
    supportedSyncModes: ["two_way"],
    defaultSyncMode: "read_only",
    syncStrategy: "Signed X-Telegram-Bot-Api-Secret-Token webhook",
    tokenLifecycle: "Server-side bot token + pairing code",
    rateLimits: "30 msg/s",
    errorHandling: "Webhook signature verification",
    complianceNote: "Requires Telegram BotFather token.",
    implemented: false,
  },
  {
    providerId: "google_classroom",
    name: "Google Classroom",
    tagline: "Import authorized coursework & assignment deadlines",
    description: "Read authorized Classroom courses & assignment due dates into AcademicOS & TimeOS.",
    category: "Education",
    authMethod: "oauth2_planned",
    envRequirement: "planned",
    availablePermissions: [{ scope: "classroom.coursework.me.readonly", label: "Read coursework & due dates", mode: "read" }],
    supportedTools: [],
    supportedActions: ["Coming soon — Classroom adapter documented"],
    connectedModules: ["AcademicOS", "TimeOS"],
    readCapabilities: ["Authorized courses & coursework"],
    writeCapabilities: [],
    supportedSyncModes: ["import_only"],
    defaultSyncMode: "import_only",
    syncStrategy: "Coursework modifiedTime sync",
    tokenLifecycle: "Google OAuth 2.0 encrypted tokens",
    rateLimits: "Google Classroom API quota",
    errorHandling: "Handles institutional Workspace admin restrictions cleanly",
    complianceNote: "Planned after primary Google Workspace rollout (PESU continues to use privacy-first screenshot Smart Import).",
    implemented: false,
  },
];

export function getConnectorDefinition(providerId: string): ConnectorDefinition | undefined {
  return CONNECTOR_REGISTRY.find((c) => c.providerId === providerId);
}

export function getMissingEnvVarsForProvider(
  def: ConnectorDefinition,
  isDemo: boolean
): string[] {
  if (!def.implemented) return [];
  if (isDemo) {
    // Demo Mode uses isolated mock connector fixtures cleanly without external secrets
    return [];
  }
  const missing: string[] = [];
  if (def.envRequirement === "google") {
    if (!process.env.GOOGLE_CLIENT_ID?.trim()) missing.push("GOOGLE_CLIENT_ID");
    if (!process.env.GOOGLE_CLIENT_SECRET?.trim()) missing.push("GOOGLE_CLIENT_SECRET");
  } else if (def.envRequirement === "github") {
    if (!process.env.GITHUB_CLIENT_ID?.trim()) missing.push("GITHUB_CLIENT_ID");
    if (!process.env.GITHUB_CLIENT_SECRET?.trim()) missing.push("GITHUB_CLIENT_SECRET");
  }
  if (process.env.NODE_ENV === "production" && !hasConfiguredEncryptionKey()) {
    missing.push("LIFEAI_ENCRYPTION_KEY");
  }
  return missing;
}

export function computeConnectorAvailability(
  def: ConnectorDefinition,
  connection: IntegrationConnection | null,
  isDemo: boolean
): { availability: ConnectorAvailabilityStatus; missingEnvVars: string[] } {
  if (!def.implemented) {
    return { availability: "coming_soon", missingEnvVars: [] };
  }
  if (connection && connection.status === "connected") {
    return { availability: "connected", missingEnvVars: [] };
  }
  const missingEnvVars = getMissingEnvVarsForProvider(def, isDemo);
  if (missingEnvVars.length > 0) {
    return { availability: "setup_required", missingEnvVars };
  }
  return { availability: "available", missingEnvVars: [] };
}

export function listPublicConnectors(
  connections: IntegrationConnection[],
  isDemo: boolean
): PublicConnectorSummary[] {
  return CONNECTOR_REGISTRY.map((definition) => {
    const connection =
      connections.find(
        (c) => c.provider_id === definition.providerId && c.status !== "disconnected"
      ) ?? null;
    const { availability, missingEnvVars } = computeConnectorAvailability(
      definition,
      connection,
      isDemo
    );
    return {
      definition,
      availability,
      missingEnvVars,
      connection,
    };
  });
}
