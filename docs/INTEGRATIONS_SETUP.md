# LifeOS Connected Apps Setup Guide

LifeOS supports external integrations through OAuth 2.0 + PKCE and AES-256-GCM server-side token encryption, alongside screenshot-based Academic Smart Import (never requesting university portal credentials).

---

## 1. Required Encryption & Cron Environment Variables

Add these variables in `.env.local` (development) and **Vercel Project Settings -> Environment Variables** (production):

| Variable | Purpose | Required For |
| --- | --- | --- |
| `LIFEAI_ENCRYPTION_KEY` | 32-byte base64/hex key used for AES-256-GCM token & BYOK key encryption | Persistent OAuth tokens & BYOK keys |
| `NEXT_PUBLIC_APP_URL` | Canonical origin (e.g. `https://lifeosly.vercel.app`) | OAuth redirect URIs |
| `CRON_SECRET` | Bearer token validating scheduled `/api/connectors/sync` calls | Automated scheduled syncs |

Generate a 32-byte key in PowerShell / Node:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

---

## 2. Database Migration

Run [`supabase/migrations/0008_lifeos_connected_apps.sql`](../supabase/migrations/0008_lifeos_connected_apps.sql) against your Supabase Postgres project before enabling live OAuth connectors. All tables enforce Row-Level Security (`auth.uid() = user_id`).

---

## 3. Google Workspace Setup (Calendar, Drive, Tasks, Docs/Sheets, Gmail)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create/select your LifeOS project.
2. Enable **only** the APIs you want to use:
   - Google Calendar API
   - Google Drive API (plus Google Picker API optionally for `NEXT_PUBLIC_GOOGLE_PICKER_API_KEY`)
   - Google Tasks API
   - Gmail API (optional Phase 2 read-only placement/exam alert triage)
3. Configure the **OAuth Consent Screen**:
   - Start in **Testing** mode and add your own email + QA accounts under **Test Users**.
   - Request least-privilege scopes (LifeOS requests `calendar.readonly` / `calendar.events`, `drive.file`, `tasks.readonly` / `tasks`, and `gmail.readonly` only per connector).
4. Create an **OAuth Client ID (Web Application)** and register authorized redirect URIs:
   - `http://localhost:3000/api/connectors/oauth/google_calendar/callback`
   - `http://localhost:3000/api/connectors/oauth/google_drive/callback`
   - `http://localhost:3000/api/connectors/oauth/google_tasks/callback`
   - `http://localhost:3000/api/connectors/oauth/google_docs_sheets/callback`
   - `http://localhost:3000/api/connectors/oauth/gmail/callback`
   - Replace `http://localhost:3000` with `https://lifeosly.vercel.app` for production.
5. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` (and optionally `GOOGLE_WEBHOOK_TOKEN`).
6. Before opening Google Drive (`drive.readonly`) or Gmail (`gmail.readonly`) publicly to unverified users, complete Google OAuth App Verification & Limited Use compliance. Keeping `drive.file` avoids restricted-scope verification for user-picked files/sheets.

---

## 4. GitHub Setup

1. Create a GitHub OAuth App or GitHub App in **GitHub Settings -> Developer Settings**.
2. Set Authorization callback URL:
   - `http://localhost:3000/api/connectors/oauth/github/callback`
   - `https://lifeosly.vercel.app/api/connectors/oauth/github/callback`
3. Set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, and `GITHUB_WEBHOOK_SECRET` (for `X-Hub-Signature-256` verification on `/api/connectors/webhook`).

---

## 5. PESU Academy Policy

LifeOS **never** asks for, stores, or automates university/PESU Academy logins, passwords, or scraping requests. Academic records remain imported strictly via user-volunteered screenshots in **AcademicOS -> Smart Import**.
