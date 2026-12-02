import crypto from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockCookies = new Map<string, string>();

vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      mockCookies.has(name) ? { name, value: mockCookies.get(name)! } : undefined,
    set: (name: string, val: string) => {
      mockCookies.set(name, val);
    },
    delete: (name: string) => {
      mockCookies.delete(name);
    },
    getAll: () => [],
  }),
}));

import { POST as demoAuthPost } from "@/app/api/auth/demo/route";
import { GET as connectorsGet, POST as connectorsPost } from "@/app/api/connectors/route";
import { GET as oauthStartGet } from "@/app/api/connectors/oauth/[provider]/start/route";
import { POST as cronSyncPost } from "@/app/api/connectors/sync/route";
import { POST as webhookPost } from "@/app/api/connectors/webhook/route";
import { POST as aiPost } from "@/app/api/ai/route";
import { listConnectionsWithSchemaStatus, listSyncJobsForUser } from "@/lib/connectors/sync-engine";
import { DEMO_SESSION_COOKIE_NAME } from "@/lib/auth/constants";
import { getDemoStore, resetDemoStore } from "@/lib/data/demo-store";

function currentDemoStore() {
  return getDemoStore(mockCookies.get(DEMO_SESSION_COOKIE_NAME));
}

describe("Connected Apps API, Idempotent Sync, AI Permissions & Security Isolation", () => {
  beforeEach(async () => {
    mockCookies.clear();
    resetDemoStore();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects unauthenticated connector requests and invalid webhook/cron credentials", async () => {
    const resGet = await connectorsGet();
    expect(resGet.status).toBe(401);

    const resCron = await cronSyncPost(
      new Request("http://localhost/api/connectors/sync", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-secret" },
      })
    );
    expect(resCron.status).toBe(401);

    vi.stubEnv("GITHUB_WEBHOOK_SECRET", "gh-sec-123");
    const resHook = await webhookPost(
      new Request("http://localhost/api/connectors/webhook", {
        method: "POST",
        headers: { "x-hub-signature-256": "sha256=invalid" },
        body: "{}",
      })
    );
    expect(resHook.status).toBe(401);

    const goodBody = JSON.stringify({ zen: "keep learning" });
    const goodSig = `sha256=${crypto.createHmac("sha256", "gh-sec-123").update(goodBody).digest("hex")}`;
    const validHook = await webhookPost(
      new Request("http://localhost/api/connectors/webhook", {
        method: "POST",
        headers: { "x-hub-signature-256": goodSig, "x-github-event": "push" },
        body: goodBody,
      })
    );
    expect(validHook.status).toBe(200);
  });

  it("blocks live OAuth initiation in Demo Mode and connects/syncs/deduplicates Demo fixtures cleanly", async () => {
    await demoAuthPost(new Request("http://localhost/api/auth/demo", { method: "POST", body: "{}" }));

    const oauthRes = await oauthStartGet(
      new Request("http://localhost/api/connectors/oauth/google_calendar/start"),
      { params: Promise.resolve({ provider: "google_calendar" }) }
    );
    expect(oauthRes.status).toBe(403);

    // Connect Google Calendar demo fixture
    const calRes = await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({ action: "connect_demo", providerId: "google_calendar" }),
      })
    );
    expect(calRes.status).toBe(200);
    const calJson = await calRes.json();
    expect(calJson.data.job.items_created).toBeGreaterThanOrEqual(2);

    const store = currentDemoStore();
    expect(
      store.calendarEvents.some((e) => e.external_provider === "google_calendar")
    ).toBe(true);

    // Re-sync must not duplicate imported events
    const countBefore = store.calendarEvents.length;
    const resyncRes = await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({ action: "sync_now", providerId: "google_calendar" }),
      })
    );
    const resyncJson = await resyncRes.json();
    expect(resyncJson.data.job.items_created).toBe(0);
    expect(resyncJson.data.job.items_skipped).toBeGreaterThanOrEqual(2);
    expect(store.calendarEvents.length).toBe(countBefore);

    // Connect Gmail & verify it creates pending approval requests instead of mutating live data directly
    const approvalsBefore = store.approvalRequests.length;
    const gmailRes = await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({ action: "connect_demo", providerId: "gmail" }),
      })
    );
    expect(gmailRes.status).toBe(200);
    expect(store.approvalRequests.length).toBeGreaterThan(approvalsBefore);
    expect(store.approvalRequests[0].status).toBe("pending");
  });

  it("enforces per-connector allow_ai_access flag in LifeAI and clean disconnect retention policies", async () => {
    await demoAuthPost(new Request("http://localhost/api/auth/demo", { method: "POST", body: "{}" }));

    await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({ action: "connect_demo", providerId: "google_drive" }),
      })
    );
    await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({ action: "connect_demo", providerId: "github" }),
      })
    );

    const store = currentDemoStore();
    const initialTasksCount = store.tasks.length;
    expect(store.portfolioProjects.some((p) => p.repo_url.includes("github.com"))).toBe(true);

    // Turn OFF AI access on Google Drive
    await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({
          action: "update_settings",
          providerId: "google_drive",
          allowAiAccess: false,
        }),
      })
    );

    const blockedAiRes = await aiPost(
      new Request("http://localhost/api/ai", {
        method: "POST",
        body: JSON.stringify({
          message: "Read my authorized Google Drive lecture notes and summarize",
          newConversation: true,
          stream: false,
        }),
      })
    );
    const blockedAiJson = await blockedAiRes.json();
    expect(blockedAiJson.data.reply).toContain("AI access is disabled");
    expect(blockedAiJson.data.createdConversation.id).toBeTruthy();

    // Turn ON AI access and query GitHub + Free slot
    const ghAiRes = await aiPost(
      new Request("http://localhost/api/ai", {
        method: "POST",
        body: JSON.stringify({
          message: "Review my GitHub portfolio and find a free two-hour slot for studying this week and propose it",
          newConversation: true,
          stream: false,
        }),
      })
    );
    const ghAiJson = await ghAiRes.json();
    expect(ghAiJson.data.reply).toContain("GitHub Portfolio Review");
    expect(ghAiJson.data.reply).toContain("Free 2-Hour Study Slots");
    expect(ghAiJson.data.proposals.length).toBeGreaterThanOrEqual(1);

    // Disconnect GitHub keeping imported items vs removing them
    const keepRes = await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({
          action: "disconnect",
          providerId: "github",
          retention: "keep_on_disconnect",
        }),
      })
    );
    const keepJson = await keepRes.json();
    expect(keepJson.data.removedImportedCount).toBe(0);

    // Connect google_tasks then disconnect removing imported records
    await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({ action: "connect_demo", providerId: "google_tasks" }),
      })
    );
    expect(store.tasks.length).toBeGreaterThan(initialTasksCount);

    const rmRes = await connectorsPost(
      new Request("http://localhost/api/connectors", {
        method: "POST",
        body: JSON.stringify({
          action: "disconnect",
          providerId: "google_tasks",
          retention: "remove_imported_on_disconnect",
        }),
      })
    );
    const rmJson = await rmRes.json();
    expect(rmJson.data.removedImportedCount).toBeGreaterThan(0);
  });

  it("gracefully degrades when live Supabase migration 0008 has not been run yet so plugins catalog stays visible", async () => {
    const fakeQuery: {
      select: () => typeof fakeQuery;
      eq: () => typeof fakeQuery;
      order: () => typeof fakeQuery;
      limit: () => Promise<{ data: null; error: { code: string; message: string } }>;
      then: (resolve: (v: unknown) => void) => void;
    } = {
      select: () => fakeQuery,
      eq: () => fakeQuery,
      order: () => fakeQuery,
      limit: async () => ({
        data: null,
        error: { code: "PGRST205", message: "Could not find the table 'public.integration_connections' in the schema cache" },
      }),
      then: (resolve: (v: unknown) => void) =>
        resolve({
          data: null,
          error: { code: "PGRST205", message: "Could not find the table 'public.integration_connections' in the schema cache" },
        }),
    };
    const mockSupabase = { from: () => fakeQuery } as never;
    const fakeCtx = {
      userId: "live-user-1",
      email: "user@example.com",
      isDemo: false,
      supabase: mockSupabase,
    };

    const res = await listConnectionsWithSchemaStatus(fakeCtx);
    expect(res.schemaPending).toBe(true);
    expect(res.connections).toEqual([]);
    const jobs = await listSyncJobsForUser(fakeCtx);
    expect(jobs).toEqual([]);
  });
});
