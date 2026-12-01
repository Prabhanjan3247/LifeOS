-- LifeOS Row Level Security Policies, Triggers, Storage & Worker RPCs

-- ============================================================================
-- 1. AUTOMATIC updated_at TRIGGER
-- ============================================================================
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'profiles', 'financial_accounts', 'transactions', 'budgets', 'savings_goals',
    'subscriptions', 'projects', 'tasks', 'calendar_events', 'semesters',
    'courses', 'assessments', 'job_applications', 'skills', 'portfolio_projects',
    'documents', 'notes', 'habits', 'personal_goals', 'ai_conversations', 'background_jobs'
  ] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS trg_%s_updated_at ON public.%I;', tbl, tbl);
    EXECUTE format('CREATE TRIGGER trg_%s_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();', tbl, tbl);
  END LOOP;
END;
$$;

-- ============================================================================
-- 2. AUTO-PROVISION PROFILE & DEFAULT CATEGORIES ON SIGNUP
-- ============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, email, full_name)
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', '')
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.categories (user_id, name, kind, color, icon, is_system) VALUES
    (NEW.id, 'Food & Dining', 'expense', '#f97316', 'utensils', TRUE),
    (NEW.id, 'Groceries', 'expense', '#84cc16', 'shopping-basket', TRUE),
    (NEW.id, 'Transport & Travel', 'expense', '#06b6d4', 'car', TRUE),
    (NEW.id, 'Housing & Utilities', 'expense', '#8b5cf6', 'home', TRUE),
    (NEW.id, 'Education & Books', 'expense', '#3b82f6', 'graduation-cap', TRUE),
    (NEW.id, 'Subscriptions', 'expense', '#ec4899', 'repeat', TRUE),
    (NEW.id, 'Shopping', 'expense', '#eab308', 'shopping-bag', TRUE),
    (NEW.id, 'Health & Fitness', 'expense', '#10b981', 'heart-pulse', TRUE),
    (NEW.id, 'Salary & Stipend', 'income', '#22c55e', 'wallet', TRUE),
    (NEW.id, 'Allowance & Transfers', 'income', '#14b8a6', 'landmark', TRUE)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.grading_schemes (user_id, name, scale_max, grade_boundaries, assessment_template, is_default)
  VALUES (
    NEW.id,
    'PES University 10-Point Template',
    10.00,
    '[
      {"grade":"S","min_percentage":90,"grade_points":10},
      {"grade":"A","min_percentage":80,"grade_points":9},
      {"grade":"B","min_percentage":70,"grade_points":8},
      {"grade":"C","min_percentage":60,"grade_points":7},
      {"grade":"D","min_percentage":50,"grade_points":6},
      {"grade":"E","min_percentage":40,"grade_points":4},
      {"grade":"F","min_percentage":0,"grade_points":0}
    ]'::jsonb,
    '[
      {"title":"ISA 1","kind":"isa","max_marks":50,"weight_pct":25},
      {"title":"ISA 2","kind":"isa","max_marks":50,"weight_pct":25},
      {"title":"Assignments & Lab","kind":"assignment","max_marks":20,"weight_pct":10},
      {"title":"ESA","kind":"esa","max_marks":100,"weight_pct":40}
    ]'::jsonb,
    TRUE
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- 3. ENABLE ROW LEVEL SECURITY ON EVERY USER TABLE
-- ============================================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "profiles_self_select" ON public.profiles;
CREATE POLICY "profiles_self_select" ON public.profiles FOR SELECT USING (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_self_insert" ON public.profiles;
CREATE POLICY "profiles_self_insert" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_self_update" ON public.profiles;
CREATE POLICY "profiles_self_update" ON public.profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);
DROP POLICY IF EXISTS "profiles_self_delete" ON public.profiles;
CREATE POLICY "profiles_self_delete" ON public.profiles FOR DELETE USING (auth.uid() = id);

DO $$
DECLARE
  tbl TEXT;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'financial_accounts', 'categories', 'transactions', 'budgets', 'savings_goals',
    'subscriptions', 'recurring_rules', 'projects', 'tasks', 'calendar_events',
    'focus_sessions', 'grading_schemes', 'semesters', 'courses', 'assessments',
    'attendance_records', 'job_applications', 'skills', 'portfolio_projects',
    'documents', 'notes', 'bookmarks', 'document_chunks', 'habits', 'habit_logs',
    'personal_goals', 'routine_journals', 'entity_links', 'approval_requests',
    'ai_conversations', 'ai_messages', 'notifications', 'background_jobs', 'audit_logs'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_owner_all" ON public.%I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY "%s_owner_all" ON public.%I FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);',
      tbl, tbl
    );
  END LOOP;
END;
$$;

-- ============================================================================
-- 4. PRIVATE STORAGE BUCKET ('vault') WITH USER-FOLDER ISOLATION
-- ============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'vault',
  'vault',
  FALSE,
  26214400, -- 25 MB max
  ARRAY['application/pdf', 'image/png', 'image/jpeg', 'image/webp', 'text/plain', 'text/csv', 'text/markdown']
)
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS "vault_user_select" ON storage.objects;
CREATE POLICY "vault_user_select" ON storage.objects
  FOR SELECT USING (bucket_id = 'vault' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "vault_user_insert" ON storage.objects;
CREATE POLICY "vault_user_insert" ON storage.objects
  FOR INSERT WITH CHECK (bucket_id = 'vault' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "vault_user_update" ON storage.objects;
CREATE POLICY "vault_user_update" ON storage.objects
  FOR UPDATE USING (bucket_id = 'vault' AND auth.uid()::text = (storage.foldername(name))[1]);

DROP POLICY IF EXISTS "vault_user_delete" ON storage.objects;
CREATE POLICY "vault_user_delete" ON storage.objects
  FOR DELETE USING (bucket_id = 'vault' AND auth.uid()::text = (storage.foldername(name))[1]);

-- ============================================================================
-- 5. PGVECTOR SEMANTIC SEARCH RPC (STRICTLY USER-ISOLATED)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.match_document_chunks(
  query_embedding vector(1536),
  match_threshold FLOAT DEFAULT 0.65,
  match_count INT DEFAULT 6
)
RETURNS TABLE (
  id UUID,
  document_id UUID,
  note_id UUID,
  chunk_index INT,
  content TEXT,
  metadata JSONB,
  similarity FLOAT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
  SELECT
    dc.id,
    dc.document_id,
    dc.note_id,
    dc.chunk_index,
    dc.content,
    dc.metadata,
    1 - (dc.embedding <=> query_embedding) AS similarity
  FROM public.document_chunks dc
  WHERE dc.user_id = auth.uid()
    AND dc.embedding IS NOT NULL
    AND 1 - (dc.embedding <=> query_embedding) >= match_threshold
  ORDER BY dc.embedding <=> query_embedding
  LIMIT LEAST(match_count, 20);
$$;

-- ============================================================================
-- 6. ATOMIC BACKGROUND JOB CLAIMING FOR PERSISTENT WORKER
-- ============================================================================
CREATE OR REPLACE FUNCTION public.claim_background_jobs(
  worker_id TEXT,
  batch_size INT DEFAULT 5
)
RETURNS SETOF public.background_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH next_jobs AS (
    SELECT bj.id
    FROM public.background_jobs bj
    WHERE bj.status IN ('queued', 'failed')
      AND bj.attempts < bj.max_attempts
      AND bj.run_after <= NOW()
    ORDER BY bj.run_after ASC, bj.created_at ASC
    LIMIT LEAST(batch_size, 25)
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.background_jobs bj
  SET
    status = 'running',
    attempts = bj.attempts + 1,
    locked_at = NOW(),
    locked_by = worker_id,
    updated_at = NOW()
  FROM next_jobs
  WHERE bj.id = next_jobs.id
  RETURNING bj.*;
END;
$$;
