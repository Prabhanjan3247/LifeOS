-- LifeOS Connected Apps, OAuth Token Storage, External Mappings, Sync Cursors & Jobs

CREATE TABLE IF NOT EXISTS public.integration_connections (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'connected' CHECK (status IN ('connected', 'expired', 'revoked', 'error', 'disconnected')),
  account_email TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  account_avatar_url TEXT NOT NULL DEFAULT '',
  external_account_id TEXT NOT NULL DEFAULT '',
  granted_scopes TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  sync_mode TEXT NOT NULL DEFAULT 'import_only' CHECK (sync_mode IN ('read_only', 'import_only', 'export_only', 'two_way')),
  auto_sync_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  sync_interval_minutes INTEGER NOT NULL DEFAULT 60 CHECK (sync_interval_minutes >= 5),
  allow_ai_access BOOLEAN NOT NULL DEFAULT FALSE,
  selected_resources JSONB NOT NULL DEFAULT '[]'::jsonb,
  retention_policy TEXT NOT NULL DEFAULT 'keep_on_disconnect' CHECK (retention_policy IN ('keep_on_disconnect', 'remove_imported_on_disconnect')),
  last_synced_at TIMESTAMPTZ,
  last_error TEXT,
  expires_at TIMESTAMPTZ,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider_id, external_account_id)
);

CREATE INDEX IF NOT EXISTS idx_integration_connections_user
  ON public.integration_connections (user_id, provider_id);

ALTER TABLE public.integration_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own integration connections" ON public.integration_connections;
CREATE POLICY "Users manage own integration connections"
  ON public.integration_connections
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.integration_credentials (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.integration_connections(id) ON DELETE CASCADE,
  encrypted_access_token TEXT NOT NULL,
  encrypted_refresh_token TEXT,
  token_type TEXT NOT NULL DEFAULT 'Bearer',
  scope TEXT NOT NULL DEFAULT '',
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (connection_id)
);

ALTER TABLE public.integration_credentials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own integration credentials" ON public.integration_credentials;
CREATE POLICY "Users manage own integration credentials"
  ON public.integration_credentials
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.integration_sync_cursors (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.integration_connections(id) ON DELETE CASCADE,
  resource_type TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  cursor_token TEXT NOT NULL DEFAULT '',
  etag TEXT NOT NULL DEFAULT '',
  last_synced_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (connection_id, resource_type, resource_id)
);

ALTER TABLE public.integration_sync_cursors ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own integration sync cursors" ON public.integration_sync_cursors;
CREATE POLICY "Users manage own integration sync cursors"
  ON public.integration_sync_cursors
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.integration_external_mappings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.integration_connections(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  external_id TEXT NOT NULL,
  external_type TEXT NOT NULL,
  local_table TEXT NOT NULL,
  local_id TEXT NOT NULL,
  external_updated_at TIMESTAMPTZ,
  checksum TEXT NOT NULL DEFAULT '',
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, provider_id, external_type, external_id)
);

CREATE INDEX IF NOT EXISTS idx_integration_external_mappings_local
  ON public.integration_external_mappings (user_id, local_table, local_id);

ALTER TABLE public.integration_external_mappings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own integration external mappings" ON public.integration_external_mappings;
CREATE POLICY "Users manage own integration external mappings"
  ON public.integration_external_mappings
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.integration_sync_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID NOT NULL REFERENCES public.integration_connections(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL,
  trigger_type TEXT NOT NULL DEFAULT 'manual' CHECK (trigger_type IN ('manual', 'cron', 'webhook', 'ai')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('queued', 'running', 'completed', 'partial', 'failed')),
  items_read INTEGER NOT NULL DEFAULT 0,
  items_created INTEGER NOT NULL DEFAULT 0,
  items_updated INTEGER NOT NULL DEFAULT 0,
  items_skipped INTEGER NOT NULL DEFAULT 0,
  conflicts_count INTEGER NOT NULL DEFAULT 0,
  error_message TEXT,
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_integration_sync_jobs_user
  ON public.integration_sync_jobs (user_id, started_at DESC);

ALTER TABLE public.integration_sync_jobs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own integration sync jobs" ON public.integration_sync_jobs;
CREATE POLICY "Users manage own integration sync jobs"
  ON public.integration_sync_jobs
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.integration_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  connection_id UUID,
  provider_id TEXT NOT NULL,
  action TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'success' CHECK (status IN ('success', 'warning', 'error')),
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_integration_audit_logs_user
  ON public.integration_audit_logs (user_id, created_at DESC);

ALTER TABLE public.integration_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own integration audit logs" ON public.integration_audit_logs;
CREATE POLICY "Users manage own integration audit logs"
  ON public.integration_audit_logs
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
