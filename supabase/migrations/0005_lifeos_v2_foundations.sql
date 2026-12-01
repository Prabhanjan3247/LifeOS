-- LifeOS 2.0 Backward-Compatible Foundations Migration
-- Adds granular AI privacy permissions, daily token budgets, and Horizon personalization preferences.

ALTER TABLE public.user_ai_credentials
  ADD COLUMN IF NOT EXISTS module_permissions JSONB NOT NULL DEFAULT '{
    "finance": false,
    "academics": false,
    "time": false,
    "career": false,
    "habits": false,
    "notes": false,
    "vault": false
  }'::jsonb,
  ADD COLUMN IF NOT EXISTS daily_token_limit INTEGER NOT NULL DEFAULT 50000;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS theme_preference TEXT NOT NULL DEFAULT 'system'
    CHECK (theme_preference IN ('light', 'dark', 'system')),
  ADD COLUMN IF NOT EXISTS enabled_modules JSONB NOT NULL DEFAULT '["dashboard","ai","inbox","finance","time","academics","career","vault","habits","brain","timeline","settings"]'::jsonb;
