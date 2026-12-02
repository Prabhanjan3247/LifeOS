import { expect, test } from "@playwright/test";

test.describe("LifeOS 2.0 Horizon end-to-end verification", () => {
  test("verifies landing, auth URL-sync/returnTo, /demo Horizon flows, LifeAI BYOK, planner/copilot & 320px-1920px viewports", async ({
    page,
    request,
  }) => {
    test.setTimeout(150_000);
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
    await expect(page.getByText(/FinanceOS Ledger & Spend Trend/i)).toBeVisible();
    await expect(page.getByText(/Porcelain/i).first()).toBeVisible();
    await expect(page.getByText(/Academic Smart Import/i).first()).toBeVisible();
    await expect(page.getByText(/12 Light & Dark Themes/i)).toBeVisible();
    await expect(page.getByText(/\(\(ESA \+ Lab\)\/120\)/i)).toBeVisible();
    await expect(page.getByText(/proposes three linked actions/i)).toBeVisible();

    await page.getByRole("tab", { name: "AcademicOS" }).click();
    await expect(page.getByText(/AcademicOS Snapshot/i)).toBeVisible();
    await expect(page.getByText(/Examination Timetable/i)).toBeVisible();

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

    // Academics: Compact Course Overview Table, Exam Mode, PES 40/40/10/100, DBMS Required ESA & Smart Import 2.0 validation
    await nav.getByRole("link", { name: "Academics" }).click();
    await expect(page).toHaveURL(/\/academics/);
    await expect(page.getByText(/Course Overview Table/i)).toBeVisible();
    await page.getByRole("button", { name: /Expand All/i }).click();
    await expect(page.getByText(/PES University 10-Point Scheme/i)).toBeVisible();
    await expect(page.getByText(/5-Cr Lab Scaling/i)).toBeVisible();
    await expect(page.getByText(/N\/A — No classes recorded/i).first()).toBeVisible();
    await expect(page.getByText("95/100").first()).toBeVisible();

    const dbmsEsaInput = page.getByLabel("UE23CS302 ESA marks");
    await dbmsEsaInput.fill("80");
    await expect(page.getByText(/Unsaved simulation/i)).toBeVisible();

    await page.getByRole("button", { name: /Exam Mode/i }).click();
    await expect(page.getByText(/Next Exam Countdown/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Conservative \(60%\)/i })).toBeVisible();

    await page.getByRole("button", { name: /Study Copilot/i }).click();
    await page.getByRole("button", { name: /Generate Study Deck/i }).click();
    await expect(page.getByText(/Practice Recall Questions/i)).toBeVisible();

    // Academics Smart Import 2.0 synthetic fixtures & blocking 22/21 + 45.5/40 validation
    await page.getByRole("button", { name: /Smart Import \(Screenshots\)/i }).click();
    await page.getByRole("button", { name: /\+ My Attendance \(Sample Sem-5\)/i }).click();
    await page.getByRole("button", { name: /\+ Results \(ISA Decimals \+ NA \+ Placeholder\)/i }).click();
    await page.getByRole("button", { name: /Review Changes/i }).click();
    await expect(page.getByText(/3\. My Attendance/i)).toBeVisible();

    await page.getByLabel("Attended classes for UE24EC341A").fill("22");
    await page.getByLabel("Conducted classes for UE24EC341A").fill("21");
    await expect(page.getByText(/Invalid attendance/i).first()).toBeVisible();

    await page.getByLabel("Marks obtained UE24EC351A ISA 1").fill("45.5");
    await expect(page.getByText(/cannot exceed maximum marks \(40\)/i).first()).toBeVisible();
    await expect(page.getByRole("button", { name: /Approve & Save Import/i })).toBeDisabled();
    await page.getByRole("button", { name: /Cancel Review/i }).click();

    // Real PNG image OCR + Weekly Timetable Grid + Persistence + Reload + TimeOS Sync
    const pngBase64 = await page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = 1480;
      c.height = 540;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, c.width, c.height);

      ctx.fillStyle = "#111827";
      ctx.font = "bold 24px Arial";
      ctx.fillText("Time Table", 30, 42);
      ctx.font = "18px Arial";
      ctx.fillText("Class Name: Sem-5    Section: Section B", 30, 76);

      const xCols = [30, 190, 560, 930, 1050, 1440];
      const yRows = [100, 160, 340, 510];
      ctx.strokeStyle = "#9ca3af";
      ctx.lineWidth = 2;
      for (const y of yRows) {
        ctx.beginPath();
        ctx.moveTo(xCols[0], y);
        ctx.lineTo(xCols[xCols.length - 1], y);
        ctx.stroke();
      }
      for (const x of xCols) {
        ctx.beginPath();
        ctx.moveTo(x, yRows[0]);
        ctx.lineTo(x, yRows[yRows.length - 1]);
        ctx.stroke();
      }

      ctx.font = "bold 17px Arial";
      ctx.fillText("Day", 55, 136);
      ctx.fillText("08:00 AM-09:00 AM", 220, 136);
      ctx.fillText("09:00 AM-10:00 AM", 590, 136);
      ctx.fillText("Break", 955, 136);
      ctx.fillText("10:30 AM-11:30 AM", 1085, 136);

      ctx.font = "bold 17px Arial";
      ctx.fillText("Monday", 55, 250);
      ctx.fillText("Tuesday", 55, 425);

      ctx.font = "16px Arial";
      // Monday
      ctx.fillText("UE24EC352A-COMPUTER", 205, 200);
      ctx.fillText("ORGANIZATION AND DESIGN", 205, 224);
      ctx.fillText("F : MAHESH A AWATI,", 205, 252);

      ctx.fillText("UE24EC341A-DIGITAL", 575, 200);
      ctx.fillText("COMMUNICATION", 575, 224);
      ctx.fillText("F : SIREESHA B,", 575, 252);

      ctx.fillText("Break", 962, 250);
      ctx.fillText("No Schedule", 1120, 250);

      // Tuesday (with two electives in 08:00 AM slot!)
      ctx.fillText("UE24EC342AB3-LINEAR", 205, 376);
      ctx.fillText("INTEGRATED CIRCUITS", 205, 398);
      ctx.fillText("F : DR. SHASHIDHAR TANTRY,", 205, 420);
      ctx.fillText("UE24EC342AC1-DIGITAL IMAGE", 205, 452);
      ctx.fillText("PROCESSING", 205, 474);
      ctx.fillText("F : DR SUBHASH KULKARNI,", 205, 496);

      ctx.fillText("No Schedule", 630, 425);
      ctx.fillText("Break", 962, 425);
      ctx.fillText("UE24EC351A-COMPUTER", 1068, 396);
      ctx.fillText("COMMUNICATION NETWORKS", 1068, 420);
      ctx.fillText("F : KAILASAM P K,", 1068, 448);

      return c.toDataURL("image/png").split(",")[1];
    });

    await page.getByRole("button", { name: "Remove sample-attendance-sem5.txt" }).click();
    await page.getByRole("button", { name: "Remove sample-results-sem5.txt" }).click();
    await page.getByRole("button", { name: /\+ My Courses \(Sample Sem-5\)/i }).click();
    const fileInput = page.locator('input[type="file"]').first();
    await fileInput.setInputFiles({
      name: "pesu-timetable-test.png",
      mimeType: "image/png",
      buffer: Buffer.from(pngBase64, "base64"),
    });

    const reviewBtn = page.getByRole("button", { name: /^Review Changes/i });
    await expect(reviewBtn).toBeEnabled({ timeout: 45_000 });
    await reviewBtn.click();

    await expect(page.getByText(/2\. Class Timetable Grid & Slot Editor/i)).toBeVisible();
    await expect(page.getByText(/Elective Filtering Applied/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Add Slot/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Add Break/i })).toBeVisible();

    // Fill required credits for imported Sem-5 courses
    for (const code of ["UE24EC341A", "UE24EC342AB3", "UE24EC343AB1", "UE24EC351A", "UE24EC352A"]) {
      const creditInput = page.getByLabel(`Credits for ${code}`);
      if (await creditInput.isVisible()) {
        await creditInput.fill("4");
      }
    }
    await page.getByLabel(/I confirm these are my own academic screenshots/i).check();
    await page.getByRole("button", { name: /Approve & Import Timetable/i }).click();

    await expect(page.getByText(/Academic Import Verified & Synced Across LifeOS/i)).toBeVisible();
    await page.getByRole("button", { name: /View Timetable/i }).click();
    await expect(page.getByText(/Weekly Class Timetable/i)).toBeVisible();
    await expect(page.getByText(/UE24EC352A/i).first()).toBeVisible();
    await expect(page.getByText(/08:00 am/i).first()).toBeVisible();

    // Reload and confirm precise times & persistence in DB (never overwritten to 09:00)
    await page.reload();
    await expect(page.getByText(/Target CGPA Calculator/i)).toBeVisible();
    await page.getByRole("button", { name: /Class & Exam Timetable/i }).click();
    await expect(page.getByText(/Weekly Class Timetable/i)).toBeVisible();
    await expect(page.getByText(/UE24EC342AB3/i).first()).toBeVisible();
    await expect(page.getByText(/08:00 am/i).first()).toBeVisible();

    // Priority 0 cross-module verification: Today Dashboard must immediately reflect imported classes
    await nav.locator('a[href="/dashboard"]').click();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText(/Today's Classes/i)).toBeVisible();
    await expect(page.getByText(/Import your timetable in AcademicOS/i)).toHaveCount(0);

    // Quick Action shortcut URL check: FinanceOS ?action=add opens Record Transaction modal
    await page.goto("/finance?action=add");
    await expect(page.getByText(/Record Transaction/i).first()).toBeVisible();
    await page.keyboard.press("Escape");

    // Time: imported class persists in Interactive Calendar + reload, flight 07:00 am IST + AI Daily Planner
    await nav.getByRole("link", { name: "Calendar & Tasks" }).click();
    await expect(page).toHaveURL(/\/time/);
    await page.getByRole("button", { name: /Interactive Calendar/i }).click();
    await expect(page.getByText(/UE24EC/i).first()).toBeVisible();
    await page.reload();
    await page.getByRole("button", { name: /Interactive Calendar/i }).click();
    await expect(page.getByText(/UE24EC/i).first()).toBeVisible();
    await expect(page.getByText(/IndiGo Flight BLR -> DEL/i).first()).toBeVisible();
    await expect(page.getByText(/07:00 am/i).first()).toBeVisible();
    await page.getByRole("button", { name: /AI Daily Planner/i }).click();
    await page.getByRole("button", { name: /Generate Today's Plan/i }).click();
    await expect(page.getByText(/Stage to Inbox for Approval/i)).toBeVisible();

    // Global Search stays synced without transient false empty states
    await page.keyboard.press("Control+k");
    const cmdInput = page.getByPlaceholder(/Search records, classes, or jump to modules/i);
    await expect(cmdInput).toBeVisible();
    await cmdInput.fill("UE24EC");
    await expect(page.getByText(/AcademicOS Class/i).first()).toBeVisible({ timeout: 10_000 });
    await page.keyboard.press("Escape");

    // LifeAI: empty-conversation suggestions, immediate activation on first send, greeting fast-path, historical, context follow-up, Weekly Review
    await nav.getByRole("link", { name: "LifeAI" }).click();
    await expect(page).toHaveURL(/\/ai/);
    await page.getByRole("button", { name: /New Chat/i }).click();
    await page.getByRole("button", { name: "How much did I spend on food in November 2026?" }).first().click();
    await expect(page.getByText(/Food & Dining \(2026-11\)/i)).toBeVisible();
    await expect(page).toHaveURL(/\/ai\?conversationId=/);
    await expect(page.getByText(/Welcome to LifeAI/i)).toHaveCount(0);

    const aiInput = page.getByPlaceholder(/Ask LifeAI/i);
    await aiInput.fill("And in October 2026?");
    await aiInput.press("Enter");
    await expect(page.getByText(/Food & Dining \(2026-10\)/i)).toBeVisible();

    await aiInput.fill("What classes do I have tomorrow?");
    await aiInput.press("Enter");
    await expect(page.getByText(/Class Timetable for Tomorrow/i)).toBeVisible();

    // ChatGPT-style Apps & Plugins selector directly inside LifeAI
    await page.getByTestId("ai-plugins-trigger").click();
    await expect(page.getByText(/LifeAI Apps & Plugins/i)).toBeVisible();
    await expect(page.getByText(/Built-in LifeOS Workspace Plugins/i)).toBeVisible();
    await expect(page.getByText("Google Calendar").first()).toBeVisible();
    await page.getByRole("button", { name: "Close dialog" }).click();

    await page.getByRole("button", { name: /Weekly Review/i }).click();
    await expect(page.getByText(/Weekly & Monthly Personal Analytics/i)).toBeVisible();

    // Settings: Defaults to Profile, dedicated sections for Appearance (12 themes + Teal HEX sync), Connected Apps Marketplace, LifeAI Draft vs Saved & Automations
    await nav.getByRole("link", { name: "Settings" }).click();
    await expect(page).toHaveURL(/\/settings/);
    await expect(page.getByText(/Profile & Regional Settings/i)).toBeVisible();

    const settingsNav = page.getByRole("navigation", { name: "Settings Sections" });
    await settingsNav.getByRole("button", { name: "Appearance" }).click();
    await page.getByTestId("theme-card-nordic").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "nordic");
    await page.getByRole("button", { name: "Teal accent" }).click();
    await expect(page.getByText(/Active Accent:/i)).toContainText("#2DD4BF");
    await page.getByTestId("theme-card-horizon").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "horizon");

    await settingsNav.getByRole("button", { name: "Imports & Integrations" }).click();
    await expect(page.getByText(/Imports & Integrations Center/i)).toBeVisible();
    const gcalCard = page.getByTestId("connector-card-google_calendar");
    await expect(gcalCard).toBeVisible();
    await gcalCard.getByRole("button", { name: /Connect \(Demo Sandbox\)/i }).click();
    await expect(gcalCard.getByText("Connected", { exact: true })).toBeVisible();
    await expect(gcalCard.getByRole("button", { name: /Sync Now/i })).toBeVisible();
    await page.getByRole("button", { name: /Integration Permissions/i }).click();
    await expect(page.getByText(/Allow LifeAI to read authorized content/i).first()).toBeVisible();
    await page.getByRole("button", { name: /Synchronization History/i }).click();
    await expect(page.getByText(/Recent Sync Runs/i)).toBeVisible();

    await settingsNav.getByRole("button", { name: "LifeAI" }).click();
    await expect(page.getByText(/LifeAI Configuration/i)).toBeVisible();
    await page.getByLabel("AI Provider").selectOption("gemini");
    await expect(page.getByText(/Unsaved Configuration \(Draft\)/i)).toBeVisible();
    await expect(page.getByRole("link", { name: /Get API Key/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Test Connection/i })).toBeVisible();
    const externalToggle = page.getByLabel(/Allow LifeAI to send permitted queries/i);
    await expect(externalToggle).not.toBeChecked();

    await settingsNav.getByRole("button", { name: "Automations" }).click();
    await page.getByRole("button", { name: /Run Enabled Rules Now/i }).click();
    await expect(page.getByText(/Recent Idempotent Executions/i)).toBeVisible();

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
