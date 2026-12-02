# LifeOS 2.0 — Horizon Personal Operating System

LifeOS is a full-stack personal operating system unifying **FinanceOS**, **TimeOS**, **AcademicOS**, **CareerOS**, **VaultOS**, **HabitOS**, **BrainOS**, **Universal Smart Capture**, and **Hybrid LifeAI** under strict PostgreSQL Row-Level Security (RLS), deterministic domain math, the **LifeOS Horizon** design system, and optional **Google Gemini BYOK** via `@google/genai`.

## System Architecture

```mermaid
flowchart LR
  User["Browser / PWA (Horizon UI + Offline Draft Queue)"] --> App["Next.js 15 App Router + API Routes (Vercel)"]
  App --> Auth["Supabase Auth (Email, Google OAuth, Safe returnTo)"]
  App --> DB["Supabase PostgreSQL + pgvector (RLS across 0001-0005)"]
  App --> Storage["Private Supabase Storage ('vault' bucket, 120s signed URLs)"]
  App --> Crypto["AES-256-GCM BYOK Vault (user_ai_credentials / HTTP-only Cookie)"]
  App --> AI["Intent-Routed AI Adapter (Deterministic Engine + @google/genai)"]
  Worker["Optional Worker (Render: npm run worker)"] --> DB
```

## Core Modules & Flagship Features

1. **Today Dashboard**: Timezone-aware greeting, **Today at a Glance** (`Pending Tasks`, `Remaining Budget`, `Next Milestone`, `Habits Today`), Quick Actions, Daily Briefing, customizable widget layout, and smart empty states.
2. **FinanceOS**: Integer minor-unit (`BIGINT`) ledger across Cash, UPI, Bank, and Card accounts; hideable split-expense fields; scoped CSV export (selected month or all transactions); CSV/UPI statement import with duplicate checks; budgets; `N/A` savings rate when income is zero; subscriptions; and forecasts.
3. **TimeOS & AI Daily Planner**: Overdue-prioritized Kanban, interactive timezone-aware Calendar, Pomodoro focus timer, **AI Daily Planner** (conflict-free time blocking staged for approval), and RFC-5545 **`.ics` Calendar Export & Approval-Gated Import**.
4. **AcademicOS, Smart Import & Study Copilot**: Semesters, configurable PES University grading templates including `((ESA + Lab) / 120) * 50`, incomplete assessment scheme validation (`< 100%` warnings), separate Actual Marks vs What-If Simulation, Required ESA calculator, `0/0 -> N/A` attendance recovery, **Study Copilot** (source-grounded flashcards & active-recall quizzes), and **Academic Smart Import** (on-device Tesseract OCR & bounding-box table parser for voluntarily uploaded PESU Academy screenshots: *My Courses*, *Class Timetable* with elective filtering & bounded TimeOS weekly events, *My Attendance* numerator/denominator snapshots, *ISA/ESA Results* preserving `NA`/`TAL`/placeholder `Final ISA: 0`, and *Exam Timetables*, with zero university credential collection or portal scraping).
5. **CareerOS**: Responsive Kanban/card pipeline, required-vs-optional skill analysis paired strictly with `actualCgpa`, and clickable linked resumes.
6. **VaultOS**: Private document storage (25 MB/file limit) with 120-second signed URLs, Tesseract.js OCR, and expiry alerts.
7. **HabitOS**: Timezone-consistent 14/30-day calendars (`Asia/Kolkata` safe), accurate streaks, personal goals, and hydrated daily routine journals.
8. **BrainOS**: Markdown notes, clickable linked notes, bookmarks, and keyword-relevance Q&A with qualitative relevance badges.
9. **Universal Inbox & Smart Capture**: Extracts carrier, route, dates, and highlights missing purchase dates / departure times with explicit opt-in VaultOS archival (`false` by default) and idempotent transactional approvals.
10. **Hybrid LifeAI & Voice Quick Capture**:
    - **Token Optimization**: Zero-tool greeting fast-path, intent-based dynamic tool selection, compact instructions, older-turn summarization, input/output/total + cost badges, daily token budget limit, streaming SSE, Stop, Regenerate, conversation search/rename/delete, and **Weekly Life Review**.
    - **Granular Privacy Controls**: External AI starts **disabled by default** with per-module permissions (`finance`, `academics`, `time`, `career`, `habits`, `notes`, `vault`).
    - **Optional Voice Input**: Web Speech API mic capture with text fallback feeding into approval-gated proposals.
11. **PWA & Offline Draft Queue**: Web App Manifest + Service Worker (`/sw.js`) shell caching (strictly excluding `/api/*`, keys, and auth tokens) + automatic reconnect draft flushing cleared cleanly on sign-out.

12. **Complete Theme & Appearance System**: Zero-flash SSR theme hydration across **5 Light Themes** (Horizon Light, Porcelain, Ivory, Mint, Arctic), **7 Dark Themes** (Obsidian, Midnight, Nordic, Graphite, Emerald Noir, Mocha, AMOLED), **12 Accent Presets** + custom HEX picker with automatic WCAG contrast foregrounds, scheduled Light/Dark switching, density, font scale, reduced motion, and sidebar controls.

## Academic Smart Import Architecture

- **Privacy Model:** Never requests PESU Academy credentials, never runs automated browser scraping, and never calls university servers. Screenshots are preprocessed & OCR-parsed on-device (`tesseract.js` + canvas banner cropping) and discarded after structured extraction unless explicitly saved by the user.
- **Modular Pipeline (`src/lib/academic-import/`):**
  1. `classify.ts` — Strips noisy portal headers & classifies *My Courses*, *Class Timetable*, *My Attendance*, *Final/Provisional Results*, or *Exam Timetable*.
  2. `courses-parser.ts` — Resolves course codes, types (`CC`, `EC`), and enrollment status without guessing missing credits.
  3. `timetable-parser.ts` — Reconstructs weekday × slot cells using OCR word bounding boxes or table grids, handles `Break`/`No Schedule`/multi-faculty/consecutive lab blocks, and filters non-enrolled electives against *My Courses*.
  4. `attendance-parser.ts` — Extracts independent `attended/conducted` counts, computes exact percentage alongside portal-rounded display %, and reconciles future manual logs after `effective_date` without double-counting.
  5. `results-parser.ts` — Supports decimals (`13.5/40`, `19.5/40`, `24.5/40`), preserves `NA`/`TAL`/placeholder `Final ISA: 0`, and protects confirmed final grades from provisional overwrites.
  6. `reconcile.ts` + `/api/academics/import` — Enforces course-first batch execution, prevents duplicate imports, protects unshown rows in cropped screenshots, creates semester-bounded recurring events in TimeOS, and provides **Safe Undo**.

## Local Setup & Database Migrations

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables** (copy `.env.example` to `.env.local`):
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`
   - `LIFEAI_ENCRYPTION_KEY` (required in production for AES-256-GCM persistent BYOK storage)
   - `GEMINI_MODEL` (default `gemini-3.5-flash-lite`)
   - `GEMINI_API_KEY` (optional developer key; strictly gated by `ALLOW_SHARED_GEMINI_KEY` / `LIFEAI_AUTHORIZED_EMAILS`, never exposed to public demo quota)
3. **Apply Supabase SQL Migrations in order**:
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_functions.sql`
   - `supabase/migrations/0003_audit_enhancements.sql`
   - `supabase/migrations/0004_lifeai_byok_and_usage.sql`
   - `supabase/migrations/0005_lifeos_v2_foundations.sql`
   - `supabase/migrations/0006_lifeos_v2_smart_import_and_themes.sql`
   - `supabase/migrations/0007_lifeos_v2_2_automations.sql`
4. **Run locally**:
   ```bash
   npm run dev
   ```

## Testing

```bash
npm run typecheck   # TypeScript verification
npm run lint        # ESLint
npm test            # Vitest unit & integration suites
npm run build       # Production Next.js build
npm run test:e2e    # Playwright E2E across desktop + mobile (320px - 1920px)
```

## Further Documentation

- [API Reference](docs/API.md)
- [Database ER Diagram & Security](docs/DATABASE_ER.md)
