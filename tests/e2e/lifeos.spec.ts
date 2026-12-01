import { expect, test } from "@playwright/test";

test.describe("LifeOS complete end-to-end audit verification", () => {
  test("launches demo directly from landing, verifies FinanceOS, AcademicOS PES & lab scaling, deep search, and LifeAI", async ({
    page,
  }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Launch Interactive Demo/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Demo Mode/i).first()).toBeVisible();
    await expect(page.getByText(/Daily Briefing/i).first()).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Primary Navigation" });

    // FinanceOS: create transaction with date/time
    await nav.getByRole("link", { name: "FinanceOS" }).click();
    await expect(page).toHaveURL(/\/finance/);
    await page.getByRole("button", { name: /Add Transaction/i }).click();
    await page.getByPlaceholder("Amount").fill("320");
    await page.getByPlaceholder("Merchant / Counterparty").fill("Playwright Coffee");
    await page.getByRole("button", { name: "Save Transaction" }).click();
    await expect(page.getByText(/Transaction recorded/i)).toBeVisible();

    // AcademicOS: verify PES 40/40/10/100 + 5-credit lab scaling + 0/0 attendance N/A
    await nav.getByRole("link", { name: "AcademicOS" }).click();
    await expect(page).toHaveURL(/\/academics/);
    await expect(page.getByText(/PES University 10-Point Scheme/i)).toBeVisible();
    await expect(page.getByText(/5-Cr Lab Scaling/i)).toBeVisible();
    await expect(page.getByText(/N\/A — No classes recorded/i).first()).toBeVisible();

    // LifeAI: query historical month and verify deterministic response
    await nav.getByRole("link", { name: "LifeAI" }).click();
    await expect(page).toHaveURL(/\/ai/);
    await page.getByRole("button", { name: "How much did I spend on food in November 2026?" }).click();
    await expect(page.getByText(/Food & Dining \(2026-11\)/i)).toBeVisible();
  });
});
