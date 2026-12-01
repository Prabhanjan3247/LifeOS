# LifeOS API Reference

All API endpoints under `/api/*` validate payloads with **Zod**, enforce authentication via `requireAuthContext()` (returning `401 UNAUTHORIZED` when unauthenticated), apply sliding-window rate limiting, and return a uniform envelope:

```json
{ "ok": true, "data": { ... } }
```
or
```json
{ "ok": false, "error": { "code": "VALIDATION_ERROR", "message": "..." } }
```

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| `GET` | `/api/health` | Health, Supabase config status & active AI provider |
| `POST` / `DELETE` | `/api/auth/demo` | Enter or exit the isolated Demo Sandbox (`lifeos_demo_mode` cookie) |
| `GET` | `/api/auth/callback` | Supabase OAuth / email verification code exchange |
| `GET` / `PATCH` / `DELETE` | `/api/profile` | Profile preferences, `?export=1` JSON archive download, permanent account deletion |
| `GET` | `/api/dashboard` | Real-time aggregated dashboard metrics across all modules |
| `GET` | `/api/search?q=...` | Global search across FinanceOS, TimeOS, AcademicOS, CareerOS, VaultOS & BrainOS |
| `GET` / `PATCH` | `/api/notifications` | List notifications or mark single/all as read |
| `GET` / `POST` | `/api/finance` | Ledger summary, analytics, forecast (`?month=YYYY-MM`); create accounts, transactions, budgets, goals, subscriptions |
| `PATCH` / `DELETE` | `/api/finance/transactions/[id]` | Approve flagged duplicate or delete transaction |
| `POST` | `/api/finance/import` | Preview (`commit: false`) or import (`commit: true`) CSV bank statements with duplicate detection |
| `GET` | `/api/finance/export` | Download transactions as CSV |
| `GET` / `POST` | `/api/time` | List/create projects, tasks, conflict-checked calendar events, and focus sessions |
| `GET` / `POST` | `/api/academics` | Semesters, courses, assessments, attendance stats, SGPA/CGPA computation |
| `GET` / `POST` | `/api/career` | Job applications, skills, portfolio projects, JD skill-gap & CGPA eligibility check |
| `GET` / `POST` | `/api/vault` | Upload documents to private storage, generate 120s signed URLs (`?sign=docId`), enqueue OCR/embedding jobs |
| `GET` / `POST` | `/api/habits` | Habits, daily log toggles, personal goals & routine journals |
| `GET` / `POST` | `/api/brain` | Markdown notes, bookmarks & strictly user-isolated RAG Q&A (`kind: "ask"`) |
| `POST` | `/api/capture` | Universal Smart Capture classification, extraction, duplicate check & approval queue creation |
| `GET` / `POST` | `/api/approvals` | List or idempotently approve/reject pending Smart Capture & LifeAI actions |
| `GET` / `POST` | `/api/ai` | LifeAI assistant with deterministic read tools, RAG citations & approval-gated write proposals |
| `GET` / `POST` | `/api/timeline` | Cross-module `entity_links` & sanitized `audit_logs` timeline |
