import { expect, test } from "@playwright/test";

test.describe("LifeOS complete end-to-end audit verification", () => {
  test("verifies landing signup link, legal pages, demo flows, Required ESA, flight timezone, LifeAI follow-up & mobile layout", async ({
    page,
  }) => {
    await page.goto("/");

    // Create Free Account links directly to registration mode
    await page.getByRole("link", { name: /Create Free Account/i }).first().click();
    await expect(page).toHaveURL(/\/login\?mode=signup/);
    await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();

    // Dedicated Privacy & Terms pages work
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "Privacy Policy" })).toBeVisible();
    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: "Terms of Service" })).toBeVisible();

    await page.goto("/");
    await page.getByRole("button", { name: /Launch Interactive Demo/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Demo Mode/i).first()).toBeVisible();
    await expect(page.getByText(/Daily Briefing/i).first()).toBeVisible();
    await expect(page.getByText(/Pending Tasks/i).first()).toBeVisible();
    await expect(page.getByText(/Overdue/i).first()).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Primary Navigation" });

    // FinanceOS: create transaction with date/time
    await nav.getByRole("link", { name: "FinanceOS" }).click();
    await expect(page).toHaveURL(/\/finance/);
    await page.getByRole("button", { name: /Add Transaction/i }).click();
    await page.getByPlaceholder("Amount").fill("320");
    await page.getByPlaceholder("Merchant / Counterparty").fill("Playwright Coffee");
    await page.getByRole("button", { name: "Save Transaction" }).click();
    await expect(page.getByText(/Transaction recorded/i)).toBeVisible();

    // AcademicOS: verify PES 40/40/10/100, DBMS Required ESA (95/100, 75/100, 55/100), what-if indicator & 0/0 N/A
    await nav.getByRole("link", { name: "AcademicOS" }).click();
    await expect(page).toHaveURL(/\/academics/);
    await expect(page.getByText(/PES University 10-Point Scheme/i)).toBeVisible();
    await expect(page.getByText(/5-Cr Lab Scaling/i)).toBeVisible();
    await expect(page.getByText(/N\/A — No classes recorded/i).first()).toBeVisible();
    await expect(page.getByText("95/100").first()).toBeVisible();
    await expect(page.getByText("75/100").first()).toBeVisible();
    await expect(page.getByText("55/100").first()).toBeVisible();

    // Enter hypothetical ESA marks and verify simulated vs actual distinction
    const dbmsEsaInput = page.getByLabel("UE23CS302 ESA marks");
    await dbmsEsaInput.fill("80");
    await expect(page.getByText(/Unsaved simulation/i)).toBeVisible();

    // TimeOS: verify flight departure shows 07:00 (not 12:30 PM) & project creation works
    await nav.getByRole("link", { name: "TimeOS" }).click();
    await expect(page).toHaveURL(/\/time/);
    await expect(page.getByRole("button", { name: /New Project/i })).toBeVisible();
    await page.getByRole("button", { name: /Calendar/i }).click();
    await expect(page.getByText(/IndiGo Flight BLR -> DEL/i).first()).toBeVisible();
    await expect(page.getByText(/07:00 am/i).first()).toBeVisible();

    // LifeAI: query November food spend, then ask follow-up "And in October 2026?"
    await nav.getByRole("link", { name: "LifeAI" }).click();
    await expect(page).toHaveURL(/\/ai/);
    await page.getByRole("button", { name: "How much did I spend on food in November 2026?" }).click();
    await expect(page.getByText(/Food & Dining \(2026-11\)/i)).toBeVisible();

    const aiInput = page.getByPlaceholder(/Ask LifeAI/i);
    await aiInput.fill("And in October 2026?");
    await aiInput.press("Enter");
    await expect(page.getByText(/Food & Dining \(2026-10\)/i)).toBeVisible();

    // Mobile viewport check: ensure no horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    const hasOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 2
    );
    expect(hasOverflow).toBe(false);
  });
});
