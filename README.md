# LifeOS — AI-Powered Personal Life Operating System

LifeOS is a full-stack personal operating system unifying **FinanceOS**, **TimeOS**, **AcademicOS**, **CareerOS**, **VaultOS**, **HabitOS**, **BrainOS**, **Universal Smart Capture**, and **LifeAI** under strict PostgreSQL Row-Level Security (RLS), deterministic domain math, and optional **Google Gemini BYOK** via `@google/genai`.

## System Architecture

```mermaid
flowchart LR
  User["Browser / PWA (Next.js Client)"] --> App["Next.js App Router + API Routes (Vercel)"]
  App --> Auth["Supabase Auth (Email, Google OAuth, SSR Cookies)"]
  App --> DB["Supabase PostgreSQL + pgvector (Strict RLS)"]
  App --> Storage["Private Supabase Storage ('vault' bucket, signed URLs)"]
  App --> Crypto["AES-256-GCM Server Key Encryption (user_ai_credentials / HTTP-only Cookie)"]
  App --> AI["Modular AI Adapter (Deterministic Engine + Google Gemini @google/genai)"]
  Worker["Persistent Worker (Render: npm run worker)"] -->|claim_background_jobs FOR UPDATE SKIP LOCKED| DB
  Worker --> Storage
```

## Core Modules

1. **Dashboard**: Real-time Bento grid aggregating FinanceOS, TimeOS, AcademicOS, HabitOS, CareerOS, VaultOS, Daily Briefing, and Cross-Module Activity Feed with customizable widgets.
2. **FinanceOS**: Integer minor-unit (`BIGINT`) ledger across Cash, UPI, Bank, and Card accounts; monthly & category budgets; savings rate (`N/A` when income is zero); future-dated transaction separation; CSV import/export; subscriptions; Recharts analytics; and run-rate forecasts.
3. **TimeOS**: Kanban task board, projects & milestones, timezone-aware conflict-detecting calendar (`daily`/`weekly`/`monthly`), and persistent Pomodoro focus timer.
4. **AcademicOS**: Semesters, courses, configurable PES University grading templates including 5-credit lab formula `ISA1/2 + ISA2/2 + Assignment + ((ESA + Lab) / 120) * 50`, Required ESA calculator, separate Actual CGPA / Projected SGPA / non-destructive What-If simulations, attendance tracking (`N/A` for `0/0`), and exam schedules.
5. **CareerOS**: Job & internship application pipeline, skills inventory, portfolio projects, and deterministic JD skill-gap analysis separating required vs optional skills alongside actual CGPA cutoffs.
6. **VaultOS**: Private document storage (up to 25 MB per file) with 120-second signed URLs, client-side & worker OCR (`tesseract.js`), expiry alerts, and keyword-thresholded search.
7. **HabitOS**: Daily/weekly/custom habits, streak & consistency analytics, personal goals, and routine journals.
8. **BrainOS**: Markdown notes, linked ideas, bookmarks, and source-cited RAG retrieval.
9. **Universal Smart Capture & Hybrid LifeAI**:
   - **Deterministic Mode (Default)**: Answers queries across all modules and parses write proposals locally without requiring any external API key.
   - **Google Gemini BYOK (`@google/genai`)**: Server-side official SDK integration supporting `gemini-3.5-flash-lite`, `gemini-3.8-flash`, `gemini-4-hydrogen`, plus dynamic live model discovery (`models.list()`), SSE streaming, Stop generation, Gemini function calling across all LifeOS modules, automatic fallback on invalid/429/timeout/unavailable models, and per-user token tracking.
   - **Approval Gate**: Every proposed transaction, task, calendar event, BrainOS note, study schedule, habit log, or record update enters `approval_requests` and executes idempotently only after explicit user review and approval.

## BYOK Security & Privacy Model

- **AES-256-GCM at Rest**: Persistent BYOK Gemini keys stored in `user_ai_credentials` are encrypted server-side using `LIFEAI_ENCRYPTION_KEY` with a unique 96-bit random IV and authentication tag per payload.
- **Session-Only Mode**: Temporary keys use an encrypted `HttpOnly`, `SameSite=Lax` cookie — never `localStorage` and never exposed to client JavaScript.
- **Zero Leakage**: Decrypted keys are never returned to the browser, excluded from JSON data exports, redacted in diagnostics/logs, and never sent in AI prompts.
- **Privacy Opt-In Controls**: Fine-grained toggles in **Settings &rarr; LifeAI Configuration** govern whether data can be sent to Google Gemini and whether VaultOS OCR text is withheld.

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and set Supabase credentials plus optional Gemini & encryption variables:
   - `GEMINI_API_KEY` (optional developer key; gated from public demo quota)
   - `GEMINI_MODEL` (default: `gemini-3.5-flash-lite`)
   - `LIFEAI_ENCRYPTION_KEY` (required in production for AES-256-GCM persistent BYOK encryption)
   - `ALLOW_SHARED_GEMINI_KEY` (`false` by default)
3. **Apply Supabase database migrations** (in order in Supabase SQL Editor or CLI):
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_functions.sql`
   - `supabase/migrations/0003_audit_enhancements.sql`
   - `supabase/migrations/0004_lifeai_byok_and_usage.sql`
4. **Run the web app & optional worker**:
   ```bash
   npm run dev
   npm run worker
   ```

## Testing

```bash
npm run typecheck   # TypeScript verification
npm run lint        # ESLint
npm test            # Vitest unit & integration suites
npm run build       # Production Next.js build
npm run test:e2e    # Playwright desktop + mobile end-to-end tests
```

## Deployment (Vercel + Supabase + Optional Render Worker)

- **Supabase**: PostgreSQL (`pgvector`), Auth (Email + Google OAuth), RLS policies across `0001`–`0004`, and private `vault` Storage bucket.
- **Vercel**: Deploy root Next.js app with `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_MODEL`, and `LIFEAI_ENCRYPTION_KEY` (plus optional controlled `GEMINI_API_KEY`).
- **Demo Sandbox**: Accessible at `/demo`, completely isolated from registered Supabase accounts.

## Further Documentation

- [API Reference](docs/API.md)
- [Database ER Diagram & Security](docs/DATABASE_ER.md)
