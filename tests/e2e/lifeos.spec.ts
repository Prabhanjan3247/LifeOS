import { expect, test } from "@playwright/test";

test.describe("LifeOS 2.0 Horizon end-to-end verification", () => {
  test("verifies landing, auth URL-sync/returnTo, /demo Horizon flows, LifeAI BYOK, planner/copilot & 320px-1920px viewports", async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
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
    expect(await robotsRes.text()).toContain("Disallow: /dashboard");

    // Protected route redirects cleanly with returnTo visible in URL
    await page.goto("/academics");
    await expect(page).toHaveURL(/\/login\?returnTo=%2Facademics/);

    // Landing page & redesigned hero CTA
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /Your entire life\. Connected\./i })).toBeVisible();
    await expect(page.getByText(/AcademicOS Snapshot/i)).toBeVisible();
    await expect(page.getByText(/Academic Smart Import/i).first()).toBeVisible();
    await expect(page.getByText(/12 Light & Dark Themes/i)).toBeVisible();
    await expect(page.getByText(/\(\(ESA \+ Lab\)\/120\)/i)).toBeVisible();

    await page.getByRole("tab", { name: "FinanceOS" }).click();
    await expect(page.getByText(/FinanceOS Ledger & Spend Trend/i)).toBeVisible();

    // Auth mode URL-sync, 8-char password & legal links
    await page.getByRole("link", { name: /Get Started/i }).first().click();
    await expect(page).toHaveURL(/\/login\?mode=signup/);
    await expect(page.getByRole("heading", { name: "Create account" })).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Password" })).toHaveAttribute("minlength", "8");
    await page.getByRole("button", { name: /Back to sign in/i }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();

    // Dedicated Privacy & Terms pages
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

    // Finance: transaction creation + export links
    await nav.getByRole("link", { name: "Finance" }).click();
    await expect(page).toHaveURL(/\/finance/);
    await page.getByRole("button", { name: /Add Transaction/i }).click();
    await page.getByPlaceholder("Amount").fill("320.50");
    await page.getByPlaceholder("Merchant / Counterparty").fill("Playwright Coffee");
    await page.getByRole("button", { name: "Save Transaction" }).click();
    await expect(page.getByText(/Transaction recorded/i)).toBeVisible();

    // Academics: PES 40/40/10/100, DBMS Required ESA, what-if, N/A attendance & Study Copilot
    await nav.getByRole("link", { name: "Academics" }).click();
    await expect(page).toHaveURL(/\/academics/);
    await expect(page.getByText(/PES University 10-Point Scheme/i)).toBeVisible();
    await expect(page.getByText(/5-Cr Lab Scaling/i)).toBeVisible();
    await expect(page.getByText(/N\/A — No classes recorded/i).first()).toBeVisible();
    await expect(page.getByText("95/100").first()).toBeVisible();

    const dbmsEsaInput = page.getByLabel("UE23CS302 ESA marks");
    await dbmsEsaInput.fill("80");
    await expect(page.getByText(/Unsaved simulation/i)).toBeVisible();

    await page.getByRole("button", { name: /Study Copilot/i }).click();
    await page.getByRole("button", { name: /Generate Study Deck/i }).click();
    await expect(page.getByText(/Practice Recall Questions/i)).toBeVisible();

    // Academics Smart Import preview flow (anonymized synthetic table fallback)
    await page.getByRole("button", { name: /Smart Import \(Screenshots\)/i }).click();
    await page.getByText(/Manual \/ OCR Fallback/i).click();
    await page.getByPlaceholder(/Paste copied portal rows/i).fill(
      "UE24EC341A | Digital Communication | CC | Enrolled\nUE24EC342AB3 | Linear Integrated Circuits | EC | Enrolled"
    );
    await page.getByRole("button", { name: /Add Text to Queue/i }).click();
    await page.getByRole("button", { name: /document\(s\) selected for review/i }).click();
    await expect(page.getByText(/Import Review & Verification/i)).toBeVisible();
    await expect(page.getByText("UE24EC341A")).toBeVisible();

    // Time: flight 07:00 am IST + AI Daily Planner
    await nav.getByRole("link", { name: "Calendar & Tasks" }).click();
    await expect(page).toHaveURL(/\/time/);
    await page.getByRole("button", { name: /Interactive Calendar/i }).click();
    await expect(page.getByText(/IndiGo Flight BLR -> DEL/i).first()).toBeVisible();
    await expect(page.getByText(/07:00 am/i).first()).toBeVisible();
    await page.getByRole("button", { name: /AI Daily Planner/i }).click();
    await page.getByRole("button", { name: /Generate Today's Plan/i }).click();
    await expect(page.getByText(/Stage to Inbox for Approval/i)).toBeVisible();

    // LifeAI: empty-conversation suggestions, greeting fast-path, historical, context follow-up, Weekly Review
    await nav.getByRole("link", { name: "LifeAI" }).click();
    await expect(page).toHaveURL(/\/ai/);
    await page.getByRole("button", { name: /New Chat/i }).click();
    await page.getByRole("button", { name: "How much did I spend on food in November 2026?" }).first().click();
    await expect(page.getByText(/Food & Dining \(2026-11\)/i)).toBeVisible();

    const aiInput = page.getByPlaceholder(/Ask LifeAI/i);
    await aiInput.fill("And in October 2026?");
    await aiInput.press("Enter");
    await expect(page.getByText(/Food & Dining \(2026-10\)/i)).toBeVisible();

    await page.getByRole("button", { name: /Weekly Review/i }).click();
    await expect(page.getByText(/Weekly Life Review/i)).toBeVisible();

    // Settings Appearance 12-theme switcher + LifeAI BYOK UI & privacy default OFF
    await nav.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings/);
    await page.getByTestId("theme-card-nordic").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "nordic");
    await page.getByTestId("theme-card-horizon").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "horizon");
    await expect(page.getByText(/LifeAI Configuration \(BYOK\)/i)).toBeVisible();
    await page.getByLabel("AI Provider").selectOption("gemini");
    await expect(page.getByRole("link", { name: /Get API Key/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Test Connection/i })).toBeVisible();
    const externalToggle = page.getByLabel(/Allow LifeAI to send permitted queries/i);
    await expect(externalToggle).not.toBeChecked();

    // Responsive overflow checks across 320px, 375px, 390px, 768px, 1024px, 1440px, and 1920px
    for (const width of [320, 375, 390, 768, 1024, 1440, 1920]) {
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
