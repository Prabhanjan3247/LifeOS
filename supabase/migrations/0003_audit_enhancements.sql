-- LifeOS Backward-Compatible Schema Enhancements
-- Safe to run on existing Supabase deployments without losing user data

ALTER TABLE public.transactions
  ADD COLUMN IF NOT EXISTS parent_transaction_id UUID REFERENCES public.transactions(id) ON DELETE SET NULL;

ALTER TABLE public.projects
  ADD COLUMN IF NOT EXISTS milestones JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS subtasks JSONB NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.semesters
  ADD COLUMN IF NOT EXISTS recorded_sgpa NUMERIC(4,2),
  ADD COLUMN IF NOT EXISTS recorded_credits NUMERIC(5,2);

ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS has_lab BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS scaling_group TEXT,
  ADD COLUMN IF NOT EXISTS group_weight_pct NUMERIC(5,2);

ALTER TABLE public.job_applications
  ADD COLUMN IF NOT EXISTS follow_up_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS recruiter_name TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS recruiter_email TEXT NOT NULL DEFAULT '';

ALTER TABLE public.documents
  ADD COLUMN IF NOT EXISTS folder TEXT NOT NULL DEFAULT 'General',
  ADD COLUMN IF NOT EXISTS file_hash TEXT;

-- Update default PES University grading scheme for newly provisioned users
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
    'PES University 10-Point Scheme',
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
      {"title":"ISA 1","kind":"isa","max_marks":40,"weight_pct":20},
      {"title":"ISA 2","kind":"isa","max_marks":40,"weight_pct":20},
      {"title":"Assignments","kind":"assignment","max_marks":10,"weight_pct":10},
      {"title":"ESA","kind":"esa","max_marks":100,"weight_pct":50}
    ]'::jsonb,
    TRUE
  )
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;
