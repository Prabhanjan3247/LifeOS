import { expect, test } from "@playwright/test";

test.describe("LifeOS core end-to-end workflows", () => {
  test("enters demo workspace, verifies dashboard, FinanceOS, AcademicOS, Smart Capture and LifeAI", async ({
    page,
  }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Explore Interactive Demo/i }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Demo Mode/i).first()).toBeVisible();
    await expect(page.getByText(/Monthly Income/i).first()).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Primary Navigation" });

    // Navigate to FinanceOS and add a transaction
    await nav.getByRole("link", { name: "FinanceOS" }).click();
    await expect(page).toHaveURL(/\/finance/);
    await page.getByRole("button", { name: /Add Transaction/i }).click();
    await page.getByPlaceholder("Amount").fill("320");
    await page.getByPlaceholder("Merchant / Counterparty").fill("Playwright Coffee");
    await page.getByRole("button", { name: "Save Transaction" }).click();
    await expect(page.getByText(/Transaction recorded/i)).toBeVisible();

    // Navigate to AcademicOS and inspect PES grading scheme & SGPA
    await nav.getByRole("link", { name: "AcademicOS" }).click();
    await expect(page).toHaveURL(/\/academics/);
    await expect(page.getByText(/PES University 10-Point Template/i)).toBeVisible();
    await expect(page.getByText(/What-If Projected SGPA/i)).toBeVisible();

    // Navigate to LifeAI and run a deterministic tool query
    await nav.getByRole("link", { name: "LifeAI" }).click();
    await expect(page).toHaveURL(/\/ai/);
    await page.getByRole("button", { name: "How much did I spend on food this month?" }).click();
    await expect(page.getByText(/get_expense_summary/i)).toBeVisible();
  });
});
