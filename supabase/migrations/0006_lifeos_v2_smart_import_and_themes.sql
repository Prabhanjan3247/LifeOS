-- LifeOS v2.1: Complete Appearance Customization & Academic Smart Import Foundations
-- Safe, idempotent migration preserving all existing data and backward compatibility.

-- 1. Profiles: rich appearance preferences JSONB
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS appearance_preferences JSONB NOT NULL DEFAULT '{
    "mode": "system",
    "lightTheme": "horizon",
    "darkTheme": "obsidian",
    "lightAccent": "default",
    "darkAccent": "default",
    "lightCustomAccent": "#635BEB",
    "darkCustomAccent": "#A78BFA",
    "scheduledSwitch": { "enabled": false, "lightStart": "07:00", "darkStart": "19:00" },
    "density": "comfortable",
    "fontScale": "md",
    "reducedMotion": false,
    "sidebarCollapsed": false,
    "sidebarLabels": true
  }'::jsonb;

-- 2. Academic courses metadata for screenshot import matching & elective verification
ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS has_lab BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS course_type TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS enrollment_status TEXT NOT NULL DEFAULT 'Enrolled',
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';

-- 3. Assessments metadata for NA / TAL / Provisional vs Final tracking
ALTER TABLE public.assessments
  ADD COLUMN IF NOT EXISTS scaling_group TEXT,
  ADD COLUMN IF NOT EXISTS group_weight_pct NUMERIC(5,2),
  ADD COLUMN IF NOT EXISTS result_status TEXT NOT NULL DEFAULT 'published'
    CHECK (result_status IN ('published', 'unavailable', 'provisional', 'placeholder')),
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual';

-- 4. Semesters historical SGPA / credits
ALTER TABLE public.semesters
  ADD COLUMN IF NOT EXISTS recorded_sgpa NUMERIC(4,2),
  ADD COLUMN IF NOT EXISTS recorded_credits NUMERIC(5,2);

-- 5. Calendar events metadata for imported timetable tracking & safe updates
ALTER TABLE public.calendar_events
  ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'manual',
  ADD COLUMN IF NOT EXISTS semester_id UUID REFERENCES public.semesters(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS course_code TEXT,
  ADD COLUMN IF NOT EXISTS timetable_slot_key TEXT,
  ADD COLUMN IF NOT EXISTS is_cancelled BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX IF NOT EXISTS idx_calendar_events_user_slot
  ON public.calendar_events (user_id, timetable_slot_key);

-- 6. Aggregate Attendance Snapshots (portal baseline distinct from manual logs)
CREATE TABLE IF NOT EXISTS public.course_attendance_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  course_id UUID NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  semester_id UUID REFERENCES public.semesters(id) ON DELETE CASCADE,
  attended_classes INT NOT NULL CHECK (attended_classes >= 0),
  conducted_classes INT NOT NULL CHECK (conducted_classes >= 0 AND attended_classes <= conducted_classes),
  portal_percentage NUMERIC(5,2),
  calculated_percentage NUMERIC(5,2),
  effective_date DATE NOT NULL,
  source TEXT NOT NULL DEFAULT 'smart_import',
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_attendance_snapshots_user_course
  ON public.course_attendance_snapshots (user_id, course_id, effective_date DESC);

ALTER TABLE public.course_attendance_snapshots ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own attendance snapshots" ON public.course_attendance_snapshots;
CREATE POLICY "Users manage own attendance snapshots"
  ON public.course_attendance_snapshots
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 7. Academic Import History (structured metadata & safe undo; never stores raw screenshots)
CREATE TABLE IF NOT EXISTS public.academic_import_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  semester_id UUID REFERENCES public.semesters(id) ON DELETE SET NULL,
  doc_types TEXT[] NOT NULL DEFAULT '{}',
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  undo_snapshot JSONB NOT NULL DEFAULT '{}'::jsonb,
  undone_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_academic_import_history_user_created
  ON public.academic_import_history (user_id, created_at DESC);

ALTER TABLE public.academic_import_history ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users manage own academic import history" ON public.academic_import_history;
CREATE POLICY "Users manage own academic import history"
  ON public.academic_import_history
  FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);
