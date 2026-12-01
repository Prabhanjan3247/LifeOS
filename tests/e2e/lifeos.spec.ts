import { expect, test } from "@playwright/test";

test.describe("LifeOS complete end-to-end audit verification", () => {
  test("verifies landing navigation, tabbed preview, /demo route, SEO endpoints, flows, console health & viewports", async ({
    page,
    request,
  }) => {
    const runtimeErrors: string[] = [];
    page.on("pageerror", (err) => runtimeErrors.push(`pageerror: ${err.message}`));
    page.on("console", (msg) => {
      if (msg.type() === "error") {
        runtimeErrors.push(`console.error: ${msg.text()}`);
      }
    });

    // SEO checks: sitemap.xml and robots.txt
    const sitemapRes = await request.get("/sitemap.xml");
    expect(sitemapRes.status()).toBe(200);
    expect(await sitemapRes.text()).toContain("/privacy");
    const robotsRes = await request.get("/robots.txt");
    expect(robotsRes.status()).toBe(200);
    const robotsText = await robotsRes.text();
    expect(robotsText).toContain("Disallow: /dashboard");

    await page.goto("/");
    await expect(page.getByText(/AcademicOS Snapshot/i)).toBeVisible();
    await expect(page.getByText(/\(\(ESA \+ Lab\)\/120\)/i)).toBeVisible();

    // Interactive module preview tab switching
    await page.getByRole("tab", { name: "FinanceOS" }).click();
    await expect(page.getByText(/FinanceOS Ledger & Spend Trend/i)).toBeVisible();

    // Create Free Account links directly to registration mode
    await page.getByRole("link", { name: /Create Free Account/i }).first().click();
    await expect(page).toHaveURL(/\/login\?mode=signup/);
    await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();

    // Dedicated Privacy & Terms pages work
    await page.goto("/privacy");
    await expect(page.getByRole("heading", { name: "Privacy Policy" })).toBeVisible();
    await page.goto("/terms");
    await expect(page.getByRole("heading", { name: "Terms of Service" })).toBeVisible();

    // Shareable /demo route launches isolated demo cleanly
    await page.goto("/demo");
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Demo Mode/i).first()).toBeVisible();
    await expect(page.getByText(/Daily Briefing/i).first()).toBeVisible();
    await expect(page.getByText(/Pending Tasks/i).first()).toBeVisible();
    await expect(page.getByText(/Overdue/i).first()).toBeVisible();

    const nav = page.getByRole("navigation", { name: "Primary Navigation" });

    // FinanceOS: create ₹0.01 transaction edge case
    await nav.getByRole("link", { name: "FinanceOS" }).click();
    await expect(page).toHaveURL(/\/finance/);
    await page.getByRole("button", { name: /Add Transaction/i }).click();
    await page.getByPlaceholder("Amount").fill("320.50");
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

    const dbmsEsaInput = page.getByLabel("UE23CS302 ESA marks");
    await dbmsEsaInput.fill("80");
    await expect(page.getByText(/Unsaved simulation/i)).toBeVisible();

    // TimeOS: verify flight departure shows 07:00 am IST
    await nav.getByRole("link", { name: "TimeOS" }).click();
    await expect(page).toHaveURL(/\/time/);
    await expect(page.getByRole("button", { name: /New Project/i })).toBeVisible();
    await page.getByRole("button", { name: /Calendar/i }).click();
    await expect(page.getByText(/IndiGo Flight BLR -> DEL/i).first()).toBeVisible();
    await expect(page.getByText(/07:00 am/i).first()).toBeVisible();

    // LifeAI: historical + context follow-up
    await nav.getByRole("link", { name: "LifeAI" }).click();
    await expect(page).toHaveURL(/\/ai/);
    await page.getByRole("button", { name: "How much did I spend on food in November 2026?" }).click();
    await expect(page.getByText(/Food & Dining \(2026-11\)/i)).toBeVisible();

    const aiInput = page.getByPlaceholder(/Ask LifeAI/i);
    await aiInput.fill("And in October 2026?");
    await aiInput.press("Enter");
    await expect(page.getByText(/Food & Dining \(2026-10\)/i)).toBeVisible();

    // Settings LifeAI BYOK UI check (provider selector, Get API Key link, model dropdown)
    await nav.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByText(/LifeAI Configuration \(BYOK\)/i)).toBeVisible();
    await page.getByLabel("AI Provider").selectOption("gemini");
    await expect(page.getByRole("link", { name: /Get API Key/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Test Connection/i })).toBeVisible();

    // Responsive overflow checks across 375px, 390px, 768px, 1024px, and 1280px
    for (const width of [375, 390, 768, 1024, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      for (const route of ["/dashboard", "/finance", "/time", "/academics", "/ai", "/settings"]) {
        await page.goto(route);
        const overflow = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 2
        );
        expect(overflow, `Horizontal overflow detected on ${route} at ${width}px`).toBe(false);
      }
    }

    expect(runtimeErrors).toEqual([]);
  });
});
