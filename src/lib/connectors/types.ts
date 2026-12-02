export type ConnectorProviderId =
  | "google_calendar"
  | "google_drive"
  | "google_tasks"
  | "google_docs_sheets"
  | "gmail"
  | "github"
  | "notion"
  | "todoist"
  | "microsoft_outlook"
  | "onedrive"
  | "dropbox"
  | "trello"
  | "telegram"
  | "google_classroom";

export type ConnectorCategory =
  | "Productivity"
  | "Calendar & Scheduling"
  | "Cloud Storage"
  | "Communication"
  | "Developer Tools"
  | "Education"
  | "AI Providers";

export type ConnectorAvailabilityStatus =
  | "connected"
  | "available"
  | "setup_required"
  | "coming_soon";

export type ConnectorSyncMode =
  | "read_only"
  | "import_only"
  | "export_only"
  | "two_way";

export interface ConnectorResourceSelection {
  id: string;
  name: string;
  kind: "calendar" | "file" | "folder" | "task_list" | "repository" | "email_label" | "board";
  selected: boolean;
  metadata?: Record<string, unknown>;
}

export interface ConnectorDefinition {
  providerId: ConnectorProviderId;
  name: string;
  tagline: string;
  description: string;
  category: ConnectorCategory;
  authMethod: "oauth2_pkce" | "github_app_oauth" | "bot_token" | "oauth2_planned";
  envRequirement: "google" | "github" | "none" | "planned";
  availablePermissions: Array<{
    scope: string;
    label: string;
    mode: "read" | "write";
    sensitive?: boolean;
    defaultSelected?: boolean;
  }>;
  supportedTools: string[];
  supportedActions: string[];
  connectedModules: string[];
  readCapabilities: string[];
  writeCapabilities: string[];
  supportedSyncModes: ConnectorSyncMode[];
  defaultSyncMode: ConnectorSyncMode;
  syncStrategy: string;
  tokenLifecycle: string;
  rateLimits: string;
  errorHandling: string;
  complianceNote: string;
  implemented: boolean;
}

export interface IntegrationConnection {
  id: string;
  user_id: string;
  provider_id: ConnectorProviderId;
  status: "connected" | "expired" | "revoked" | "error" | "disconnected";
  account_email: string;
  account_name: string;
  account_avatar_url: string;
  external_account_id: string;
  granted_scopes: string[];
  sync_mode: ConnectorSyncMode;
  auto_sync_enabled: boolean;
  sync_interval_minutes: number;
  allow_ai_access: boolean;
  selected_resources: ConnectorResourceSelection[];
  retention_policy: "keep_on_disconnect" | "remove_imported_on_disconnect";
  last_synced_at?: string | null;
  last_error?: string | null;
  expires_at?: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface IntegrationCredentialRecord {
  id: string;
  user_id: string;
  connection_id: string;
  encrypted_access_token: string;
  encrypted_refresh_token?: string | null;
  token_type: string;
  scope: string;
  expires_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrationSyncCursor {
  id: string;
  user_id: string;
  connection_id: string;
  resource_type: string;
  resource_id: string;
  cursor_token: string;
  etag: string;
  last_synced_at: string;
}

export interface IntegrationExternalMapping {
  id: string;
  user_id: string;
  connection_id: string;
  provider_id: ConnectorProviderId;
  external_id: string;
  external_type: string;
  local_table: string;
  local_id: string;
  external_updated_at?: string | null;
  checksum: string;
  metadata: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface IntegrationSyncJob {
  id: string;
  user_id: string;
  connection_id: string;
  provider_id: ConnectorProviderId;
  trigger_type: "manual" | "cron" | "webhook" | "ai";
  status: "queued" | "running" | "completed" | "partial" | "failed";
  items_read: number;
  items_created: number;
  items_updated: number;
  items_skipped: number;
  conflicts_count: number;
  error_message?: string | null;
  summary: Record<string, unknown>;
  started_at: string;
  completed_at?: string | null;
}

export interface IntegrationAuditLog {
  id: string;
  user_id: string;
  connection_id?: string | null;
  provider_id: ConnectorProviderId;
  action: string;
  status: "success" | "warning" | "error";
  details: Record<string, unknown>;
  created_at: string;
}

export interface PublicConnectorSummary {
  definition: ConnectorDefinition;
  availability: ConnectorAvailabilityStatus;
  missingEnvVars: string[];
  connection: IntegrationConnection | null;
}
