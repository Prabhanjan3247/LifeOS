# LifeOS Database Architecture & ER Diagram

All tables reside in PostgreSQL (Supabase) with explicit `user_id` ownership, foreign-key constraints, validation `CHECK` constraints, and strict Row-Level Security (`auth.uid() = user_id`).

## Entity Relationship Diagram

```mermaid
erDiagram
  PROFILES ||--o{ FINANCIAL_ACCOUNTS : owns
  PROFILES ||--o{ TRANSACTIONS : owns
  FINANCIAL_ACCOUNTS ||--o{ TRANSACTIONS : debits_credits
  CATEGORIES ||--o{ TRANSACTIONS : categorizes
  CATEGORIES ||--o{ BUDGETS : limits
  PROFILES ||--o{ SAVINGS_GOALS : tracks
  PROFILES ||--o{ SUBSCRIPTIONS : tracks

  PROFILES ||--o{ PROJECTS : owns
  PROJECTS ||--o{ TASKS : contains
  PROFILES ||--o{ CALENDAR_EVENTS : schedules
  TASKS ||--o{ FOCUS_SESSIONS : logs

  GRADING_SCHEMES ||--o{ SEMESTERS : configures
  SEMESTERS ||--o{ COURSES : includes
  COURSES ||--o{ ASSESSMENTS : evaluates
  COURSES ||--o{ ATTENDANCE_RECORDS : tracks

  PROFILES ||--o{ JOB_APPLICATIONS : tracks
  PROFILES ||--o{ SKILLS : lists
  PROFILES ||--o{ PORTFOLIO_PROJECTS : showcases

  DOCUMENTS ||--o{ DOCUMENT_CHUNKS : chunks_into
  NOTES ||--o{ DOCUMENT_CHUNKS : chunks_into
  HABITS ||--o{ HABIT_LOGS : records

  PROFILES ||--o{ ENTITY_LINKS : connects
  PROFILES ||--o{ APPROVAL_REQUESTS : reviews
  PROFILES ||--o{ BACKGROUND_JOBS : queues
  PROFILES ||--o{ AUDIT_LOGS : audits
```

## Key Security & Performance Guarantees

- **Monetary Precision**: `transactions.amount_minor`, `financial_accounts.balance_minor`, `budgets.limit_minor`, `savings_goals.*_minor`, and `subscriptions.amount_minor` are all `BIGINT` minor units.
- **pgvector Isolation**: `match_document_chunks` runs as `SECURITY INVOKER` and explicitly filters `dc.user_id = auth.uid()`.
- **Worker Concurrency**: `claim_background_jobs` uses `FOR UPDATE SKIP LOCKED` so multiple Render workers never double-claim a job.
- **Private Storage**: `storage.buckets` `'vault'` is `public = FALSE` with folder prefix policies enforcing `auth.uid()::text = (storage.foldername(name))[1]`.
