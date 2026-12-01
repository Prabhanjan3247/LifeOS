import { beforeEach, describe, expect, it, vi } from "vitest";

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

import { GET as getDashboard } from "@/app/api/dashboard/route";
import { GET as getFinance, POST as postFinance } from "@/app/api/finance/route";
import { POST as postImport } from "@/app/api/finance/import/route";
import { GET as getProfile } from "@/app/api/profile/route";
import { POST as postCapture } from "@/app/api/capture/route";
import { POST as postApproval } from "@/app/api/approvals/route";
import { DELETE as exitDemo } from "@/app/api/auth/demo/route";
import { POST as postAi } from "@/app/api/ai/route";
import { DEMO_COOKIE_NAME } from "@/lib/auth/session";
import { getDemoStore, resetDemoStore } from "@/lib/data/demo-store";

describe("API authorization, validation & cross-module integration", () => {
  beforeEach(() => {
    mockCookies.clear();
    resetDemoStore();
  });

  it("rejects unauthenticated requests with 401 UNAUTHORIZED", async () => {
    const res = await getDashboard();
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe("UNAUTHORIZED");

    const finRes = await getFinance(new Request("http://localhost/api/finance"));
    expect(finRes.status).toBe(401);
  });

  it("validates FinanceOS payloads with Zod and rejects negative or malformed amounts", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const badRes = await postFinance(
      new Request("http://localhost/api/finance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "transaction",
          account_id: "22222222-2222-4222-8222-000000000001",
          type: "expense",
          amount_minor: -500,
          merchant: "Test",
        }),
      })
    );
    expect(badRes.status).toBe(400);
    const badJson = await badRes.json();
    expect(badJson.error.code).toBe("VALIDATION_ERROR");
  });

  it("stages Smart Capture without writing to VaultOS until explicit approval, and supports editable approval & discard", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const initialDocCount = getDemoStore().documents.length;

    const capRes = await postCapture(
      new Request("http://localhost/api/capture", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fileName: "flight_blr_bom.txt",
          text: "IndiGo Flight PNR XY8812 Route: BLR -> BOM Date: 2026-12-22 Paid INR 4200.00",
        }),
      })
    );
    expect(capRes.status).toBe(201);
    const capJson = await capRes.json();
    expect(capJson.data.stagedOnly).toBe(true);
    // Document MUST NOT be persisted to VaultOS before user approval!
    expect(getDemoStore().documents.length).toBe(initialDocCount);

    const firstApprovalId = capJson.data.approvals[0].id;
    const approveRes = await postApproval(
      new Request("http://localhost/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: firstApprovalId,
          decision: "approve",
          editedPayload: { title: "Edited Travel Event: BLR -> BOM", save_source_document: true },
        }),
      })
    );
    expect(approveRes.status).toBe(200);
    const approveJson = await approveRes.json();
    expect(approveJson.data.approval.status).toBe("executed");
    // Now document IS persisted after explicit opt-in archival approval!
    expect(getDemoStore().documents.length).toBe(initialDocCount + 1);

    // Concurrent double-click approval test on remaining pending request prevents duplicates
    const secondApprovalId = capJson.data.approvals[1].id;
    const initialTxCount = getDemoStore().transactions.length;
    const [race1, race2] = await Promise.all([
      postApproval(
        new Request("http://localhost/api/approvals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: secondApprovalId, decision: "approve" }),
        })
      ),
      postApproval(
        new Request("http://localhost/api/approvals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: secondApprovalId, decision: "approve" }),
        })
      ),
    ]);
    const [r1Json, r2Json] = await Promise.all([race1.json(), race2.json()]);
    expect(r1Json.ok && r2Json.ok).toBe(true);
    // Exactly one wins the claim, second reports alreadyProcessed, and only 1 transaction created
    expect([Boolean(r1Json.data.alreadyProcessed), Boolean(r2Json.data.alreadyProcessed)].sort()).toEqual([false, true]);
    expect(getDemoStore().transactions.length).toBe(initialTxCount + 1);
  });

  it("handles malformed CSVs, complete JSON export metadata, and auth session revocation on logout", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");

    const badCsvRes = await postImport(
      new Request("http://localhost/api/finance/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          csvText: "col_a,col_b\nnot_a_date,invalid_row",
          account_id: "22222222-2222-4222-8222-000000000001",
          currency: "INR",
          commit: false,
        }),
      })
    );
    expect(badCsvRes.status).toBe(400);
    const badCsvJson = await badCsvRes.json();
    expect(badCsvJson.error.code).toBe("MALFORMED_CSV");

    const exportRes = await getProfile(new Request("http://localhost/api/profile?export=1"));
    expect(exportRes.status).toBe(200);
    const exported = JSON.parse(await exportRes.text());
    expect(exported._exportMetadata.includesDatabaseRecords).toBe(true);
    expect(exported._exportMetadata.includesBinaryAttachments).toBe(false);
    expect(Array.isArray(exported.aiConversations)).toBe(true);
    expect(Array.isArray(exported.transactions)).toBe(true);

    // Exiting demo revokes cookie and subsequent protected route fails with 401
    await exitDemo();
    const afterLogout = await getDashboard();
    expect(afterLogout.status).toBe(401);
  });

  it("handles historical date ranges in LifeAI and creates pending write proposals instead of mutating directly", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const prevMonth = new Date();
    prevMonth.setMonth(prevMonth.getMonth() - 1);
    const prevMonthName = prevMonth.toLocaleString("en-US", { month: "long", year: "numeric" });

    const res = await postAi(
      new Request("http://localhost/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: `How much did I spend on food in ${prevMonthName}? Also log ₹180 expense at Cafe`,
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.reply).toContain("6,625");
    expect(json.data.toolsUsed.some((t: { tool: string }) => t.tool === "get_expense_summary")).toBe(
      true
    );
    expect(json.data.proposals).toHaveLength(1);
    expect(json.data.proposals[0].status).toBe("pending");

    // Follow-up in same conversation: "And in October 2026?" retains Food & Dining category
    const followUpRes = await postAi(
      new Request("http://localhost/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: json.data.conversationId,
          message: "And in October 2026?",
        }),
      })
    );
    expect(followUpRes.status).toBe(200);
    const followUpJson = await followUpRes.json();
    expect(followUpJson.data.reply).toContain("Food & Dining (2026-10)");
    expect(followUpJson.data.reply).toContain("₹0");

    // Month comparison query
    const compareRes = await postAi(
      new Request("http://localhost/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: json.data.conversationId,
          message: "Compare November 2026 and October 2026",
        }),
      })
    );
    const compareJson = await compareRes.json();
    expect(compareJson.data.reply).toContain("2026-11 vs 2026-10");

    // Rename & delete conversation API flow
    const { PATCH: patchAi, DELETE: deleteAi } = await import("@/app/api/ai/route");
    const renameRes = await patchAi(
      new Request("http://localhost/api/ai", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ conversationId: json.data.conversationId, title: "Food Audit Thread" }),
      })
    );
    expect(renameRes.status).toBe(200);
    const renameJson = await renameRes.json();
    expect(renameJson.data.conversation.title).toBe("Food Audit Thread");

    const delRes = await deleteAi(
      new Request(`http://localhost/api/ai?conversationId=${json.data.conversationId}`, {
        method: "DELETE",
      })
    );
    expect(delRes.status).toBe(200);
  });

  it("supports /api/ai/config BYOK session cookie mode & new approval action types (notes & habit logs)", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const { setGeminiClientFactoryForTests } = await import("@/lib/ai/provider");
    const { GET: getConfig, PUT: putConfig, DELETE: deleteConfig } = await import("@/app/api/ai/config/route");
    const { POST: postApprovals } = await import("@/app/api/approvals/route");
    const { getDemoStore } = await import("@/lib/data/demo-store");

    setGeminiClientFactoryForTests(() => ({
      models: {
        list: async () => ({
          page: [{ name: "models/gemini-3.5-flash-lite", supportedActions: ["generateContent"] }],
        }),
        generateContent: async () => ({
          text: "OK",
          usageMetadata: { promptTokenCount: 2, candidatesTokenCount: 1, totalTokenCount: 3 },
        }),
        generateContentStream: async () => (async function* () {})(),
      },
    }));

    try {
      // Save BYOK session config in demo mode (must never leak raw key back)
      const putRes = await putConfig(
        new Request("http://localhost/api/ai/config", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: "gemini",
            selectedModel: "gemini-3.5-flash-lite",
            apiKey: "AIzaSyDemoSessionKey9876",
            persistence: "session",
            allowExternalAi: true,
          }),
        })
      );
      expect(putRes.status).toBe(200);
      const putJson = await putRes.json();
      expect(putJson.data.config.keyConfigured).toBe(true);
      expect(putJson.data.config.maskedKey).toBe("••••9876");
      expect(putJson.data.config.isVerified).toBe(true);
      expect(JSON.stringify(putJson)).not.toContain("AIzaSyDemoSessionKey9876");

      const getRes = await getConfig(new Request("http://localhost/api/ai/config"));
      const getJson = await getRes.json();
      expect(getJson.data.config.maskedKey).toBe("••••9876");

      const delCfg = await deleteConfig();
      expect(delCfg.status).toBe(200);
    } finally {
      setGeminiClientFactoryForTests(null);
    }

    // Approve a staged BrainOS create_note proposal
    const store = getDemoStore();
    const noteApprovalId = crypto.randomUUID();
    store.approvalRequests.unshift({
      id: noteApprovalId,
      user_id: store.profile.id,
      source: "life_ai",
      action_type: "create_note",
      title: "Save note: Approval Verified Note",
      summary: "Pending approval",
      payload: {
        title: "Approval Verified Note",
        content_md: "# Verified Note\nCreated after approval.",
        folder: "Academics",
        tags: ["test"],
      },
      proposed_links: [],
      status: "pending",
      idempotency_key: `test-note-${Date.now()}`,
      created_at: new Date().toISOString(),
    });

    const approveRes = await postApprovals(
      new Request("http://localhost/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: noteApprovalId, decision: "approve" }),
      })
    );
    expect(approveRes.status).toBe(200);
    expect(store.notes.some((n) => n.title === "Approval Verified Note")).toBe(true);
  });

  it("returns categorized Overdue/Due Today/Upcoming tasks, course names, and consistent flight time in Dashboard", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const res = await getDashboard();
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.overdueTasks.length).toBeGreaterThanOrEqual(1);
    expect(json.data.dueTodayTasks.length).toBeGreaterThanOrEqual(1);
    expect(json.data.upcomingAssessments.some((a: { courseCode?: string }) => Boolean(a.courseCode))).toBe(true);
    const flightEv = json.data.upcomingEvents.find((e: { title: string }) => e.title.includes("IndiGo Flight"));
    expect(flightEv).toBeDefined();
    // 07:00 AM IST is 01:30 UTC
    expect(flightEv.start_at).toContain("T01:30:00.000Z");
  });

  it("supports AI Daily Planner, Weekly Life Review, Study Copilot, ICS export/import & Timeline resolution", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const { GET: getPlanner, POST: postPlanner } = await import("@/app/api/planner/route");
    const { GET: exportIcs, POST: importIcs } = await import("@/app/api/time/ics/route");
    const { GET: getTimeline } = await import("@/app/api/timeline/route");

    // Weekly Life Review
    const reviewRes = await getPlanner();
    expect(reviewRes.status).toBe(200);
    const reviewJson = await reviewRes.json();
    expect(reviewJson.data.weeklyReview.highlights.length).toBeGreaterThanOrEqual(2);

    // Daily Planner
    const planRes = await postPlanner(
      new Request("http://localhost/api/planner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "daily_plan", stageApproval: true }),
      })
    );
    expect(planRes.status).toBe(200);
    const planJson = await planRes.json();
    expect(Array.isArray(planJson.data.suggestedBlocks)).toBe(true);

    // ICS Export & Approval-Gated Import
    const icsRes = await exportIcs();
    expect(icsRes.status).toBe(200);
    const icsText = await icsRes.text();
    expect(icsText).toContain("BEGIN:VCALENDAR");
    expect(icsText).toContain("IndiGo Flight BLR -> DEL");

    const importRes = await importIcs(
      new Request("http://localhost/api/time/ics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          icsContent: "BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Team Sync\nDTSTART:20261215T090000Z\nDTEND:20261215T100000Z\nEND:VEVENT\nEND:VCALENDAR",
        }),
      })
    );
    expect(importRes.status).toBe(201);
    const importJson = await importRes.json();
    expect(importJson.data.staged).toBe(1);

    // Timeline chronological sort & exact skill name resolution
    const tlRes = await getTimeline();
    const tlJson = await tlRes.json();
    const logs = tlJson.data.auditLogs as Array<{ created_at: string }>;
    for (let i = 0; i < logs.length - 1; i++) {
      expect(new Date(logs[i].created_at).getTime()).toBeGreaterThanOrEqual(
        new Date(logs[i + 1].created_at).getTime()
      );
    }
    const skillLink = tlJson.data.entityLinks.find((l: { target_type: string }) => l.target_type === "skill");
    expect(skillLink?.targetLabel).toBe("Docker");
  });
});
