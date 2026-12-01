# LifeOS — AI-Powered Personal Life Operating System

LifeOS is a production-oriented, full-stack personal operating system unifying **FinanceOS**, **TimeOS**, **AcademicOS**, **CareerOS**, **VaultOS**, **HabitOS**, **BrainOS**, **Universal Smart Capture**, and **LifeAI** under strict PostgreSQL Row-Level Security (RLS) and deterministic backend business logic.

## System Architecture

```mermaid
flowchart LR
  User["Browser / PWA (Next.js Client)"] --> App["Next.js App Router + API Routes (Vercel)"]
  App --> Auth["Supabase Auth (Email, Google OAuth, SSR Cookies)"]
  App --> DB["Supabase PostgreSQL + pgvector (Strict RLS)"]
  App --> Storage["Private Supabase Storage ('vault' bucket, signed URLs)"]
  App --> LLM["Configurable LLM Adapter (OpenAI / Gemini / Anthropic / Fallback)"]
  Worker["Persistent Worker (Render: npm run worker)"] -->|claim_background_jobs FOR UPDATE SKIP LOCKED| DB
  Worker --> Storage
```

## Core Modules

1. **Dashboard**: Real-time Bento grid aggregating FinanceOS, TimeOS, AcademicOS, HabitOS, CareerOS, VaultOS, Daily Briefing, and Cross-Module Activity Feed with persistent widget customization.
2. **FinanceOS**: Integer minor-unit (`BIGINT`) ledger across Cash, UPI, Bank, and Card accounts; income/expense/refund/transfer tracking; shared split metadata; CSV bank statement import with duplicate detection; CSV export; monthly & category budgets with overspending alerts; savings goals; subscriptions; Recharts visualizations; and explainable run-rate spending forecasts.
3. **TimeOS**: Kanban task board, projects, conflict-detecting calendar (`daily`/`weekly`/`monthly`), Pomodoro timer, and focus session logging.
4. **AcademicOS**: Semesters, courses, configurable grading schemes (including a configurable PES University-style ISA/ESA/Lab/Assignment template), what-if SGPA calculator, attendance tracking with shortage recovery and safe-skip forecasts, and syllabus unit progress.
5. **CareerOS**: Job & internship application pipeline, skills inventory, portfolio projects, and deterministic Job Description skill-gap + CGPA eligibility analysis.
6. **VaultOS**: Private document storage with signed URLs, client-side Tesseract.js & worker OCR, categorization, expiry reminders, and full-text/semantic chunk indexing.
7. **HabitOS**: Daily/weekly/custom habits, streak & 30-day consistency analytics, personal goals, and routine journals.
8. **BrainOS**: Markdown notes, linked notes, bookmarks, and strictly user-isolated RAG search with source citations.
9. **Universal Smart Capture & LifeAI**: Classifies uploaded receipts, UPI screenshots, flight tickets, university notices, and JDs; sanitizes untrusted document text against prompt injection; proposes cross-module actions (`approval_requests`) with idempotency keys; and commits `entity_links` + `audit_logs` only upon explicit user approval.

## Local Setup

1. **Install dependencies**:
   ```bash
   npm install
   ```
2. **Configure environment variables**:
   Copy `.env.example` to `.env.local` and supply your Supabase URL, anon key, service role key, and optional LLM API key (`OPENAI_API_KEY`, `GEMINI_API_KEY`, or `ANTHROPIC_API_KEY`).
   > **Note**: Core features, deterministic financial/academic math, and LifeAI's deterministic tool router work out of the box even with `LIFEOS_AI_PROVIDER=none`. Without Supabase keys, an explicit **Demo Mode (Sample Data)** sandbox is available from `/login`.
3. **Apply Supabase database migrations**:
   Run `supabase/migrations/0001_initial_schema.sql` and `supabase/migrations/0002_rls_and_functions.sql` in the Supabase SQL Editor or via `supabase db push`.
4. **Run the web app & background worker**:
   ```bash
   npm run dev
   npm run worker
   ```

## Testing

```bash
npm run typecheck   # TypeScript verification
npm test            # Vitest unit & integration tests
npm run lint        # ESLint
npm run test:e2e    # Playwright end-to-end tests
```

## Deployment (Vercel + Render + Supabase)

- **Supabase**: Host PostgreSQL (`pgvector` enabled), Auth, and private `vault` Storage bucket.
- **Vercel**: Deploy the Next.js root project (`npm run build`), setting `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, and optional AI keys.
- **Render**: Create a Background Worker service pointing to the same repository with build command `npm install` and start command `npm run worker`, passing `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and optional `OPENAI_API_KEY`.

## Further Documentation

- [API Reference](docs/API.md)
- [Database ER Diagram & Security](docs/DATABASE_ER.md)
