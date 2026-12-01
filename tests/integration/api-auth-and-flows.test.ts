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
import { POST as postCapture } from "@/app/api/capture/route";
import { POST as postApproval } from "@/app/api/approvals/route";
import { POST as postAi } from "@/app/api/ai/route";
import { DEMO_COOKIE_NAME } from "@/lib/auth/session";
import { resetDemoStore } from "@/lib/data/demo-store";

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

  it("runs Smart Capture -> Approval execution idempotently and links entities", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");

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
    expect(capJson.data.approvals.length).toBeGreaterThanOrEqual(2);

    const firstApprovalId = capJson.data.approvals[0].id;
    const approveRes = await postApproval(
      new Request("http://localhost/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: firstApprovalId, decision: "approve" }),
      })
    );
    expect(approveRes.status).toBe(200);
    const approveJson = await approveRes.json();
    expect(approveJson.data.approval.status).toBe("executed");

    // Re-submitting the same approval is idempotent and does not duplicate records
    const secondRes = await postApproval(
      new Request("http://localhost/api/approvals", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: firstApprovalId, decision: "approve" }),
      })
    );
    const secondJson = await secondRes.json();
    expect(secondJson.data.alreadyProcessed).toBe(true);
  });

  it("runs LifeAI deterministic tool-calling and creates pending write proposals instead of mutating directly", async () => {
    mockCookies.set(DEMO_COOKIE_NAME, "1");
    const res = await postAi(
      new Request("http://localhost/api/ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: "How much did I spend on food this month? Also log ₹180 expense at Cafe",
        }),
      })
    );
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.data.reply).toContain("Food & Dining");
    expect(json.data.toolsUsed.some((t: { tool: string }) => t.tool === "get_expense_summary")).toBe(
      true
    );
    expect(json.data.proposals).toHaveLength(1);
    expect(json.data.proposals[0].status).toBe("pending");
  });
});
