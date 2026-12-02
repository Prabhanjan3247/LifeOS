-- LifeOS v2.2: Opt-In Personal Automation Rules & Idempotent Execution History

CREATE TABLE IF NOT EXISTS public.user_automation_rules (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(name) BETWEEN 1 AND 120),
  trigger_type TEXT NOT NULL CHECK (
    trigger_type IN (
      'attendance_below_threshold',
      'budget_near_limit',
      'subscription_renewal_soon',
      'document_expiring_soon',
      'exam_upcoming',
      'interview_scheduled'
    )
  ),
  condition_config JSONB NOT NULL DEFAULT '{}'::jsonb,
  action_type TEXT NOT NULL CHECK (
    action_type IN (
      'in_app_warning',
      'propose_revision_task',
      'propose_interview_prep'
    )
  ),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  last_triggered_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_automation_rules_user
  ON public.user_automation_rules (user_id, created_at DESC);

ALTER TABLE public.user_automation_rules ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own automation rules" ON public.user_automation_rules;
CREATE POLICY "Users manage own automation rules"
  ON public.user_automation_rules
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE TABLE IF NOT EXISTS public.user_automation_runs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  rule_id UUID NOT NULL REFERENCES public.user_automation_rules(id) ON DELETE CASCADE,
  evaluation_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'executed' CHECK (status IN ('executed', 'skipped_duplicate', 'error')),
  message TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, rule_id, evaluation_key)
);

CREATE INDEX IF NOT EXISTS idx_user_automation_runs_user
  ON public.user_automation_runs (user_id, created_at DESC);

ALTER TABLE public.user_automation_runs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own automation runs" ON public.user_automation_runs;
CREATE POLICY "Users manage own automation runs"
  ON public.user_automation_runs
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
