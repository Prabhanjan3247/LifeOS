-- LifeOS LifeAI BYOK Credentials, Privacy Flags, and Token Usage Schema
-- Backward-compatible migration: safe to run on existing Supabase deployments.

CREATE TABLE IF NOT EXISTS public.user_ai_credentials (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL DEFAULT 'none' CHECK (provider IN ('none', 'gemini', 'openai', 'anthropic')),
  encrypted_api_key TEXT,
  key_last4 TEXT,
  selected_model TEXT NOT NULL DEFAULT 'gemini-3.5-flash-lite',
  allow_external_ai BOOLEAN NOT NULL DEFAULT FALSE,
  share_sensitive_context BOOLEAN NOT NULL DEFAULT FALSE,
  is_verified BOOLEAN NOT NULL DEFAULT FALSE,
  last_tested_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_ai_usage (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  conversation_id UUID REFERENCES public.ai_conversations(id) ON DELETE SET NULL,
  provider TEXT NOT NULL DEFAULT 'none',
  model TEXT NOT NULL DEFAULT 'deterministic',
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  total_tokens INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.ai_messages
  ADD COLUMN IF NOT EXISTS provider_used TEXT,
  ADD COLUMN IF NOT EXISTS model_used TEXT,
  ADD COLUMN IF NOT EXISTS token_usage JSONB;

CREATE INDEX IF NOT EXISTS idx_user_ai_usage_user_created
  ON public.user_ai_usage(user_id, created_at DESC);

ALTER TABLE public.user_ai_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_ai_credentials_own" ON public.user_ai_credentials;
CREATE POLICY "user_ai_credentials_own" ON public.user_ai_credentials
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "user_ai_usage_own" ON public.user_ai_usage;
CREATE POLICY "user_ai_usage_own" ON public.user_ai_usage
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

DROP TRIGGER IF EXISTS trg_user_ai_credentials_updated ON public.user_ai_credentials;
CREATE TRIGGER trg_user_ai_credentials_updated
  BEFORE UPDATE ON public.user_ai_credentials
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
