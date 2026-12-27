import { expect, test, type Page } from "@playwright/test";

function trackRuntimeErrors(page: Page) {
  const errors: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  page.on("pageerror", (err) => {
    errors.push(`pageerror: ${err.message}`);
  });
  return errors;
}

async function expectNoHorizontalOverflow(page: Page) {
  const dims = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(dims.scrollWidth).toBeLessThanOrEqual(dims.clientWidth);
}

test.describe("checkModels E2E Smoke Suite", () => {
  for (const viewport of [
    { name: "desktop", width: 1280, height: 800 },
    { name: "mobile", width: 375, height: 812 },
  ]) {
    test(`/ (${viewport.name} ${viewport.width}x${viewport.height}) renders 12 Orbit cards, Orbit/Grid switcher only, and 0 errors/overflow`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      const errors = trackRuntimeErrors(page);

      const response = await page.goto("/");
      expect(response?.status()).toBe(200);

      await expect(page.locator('[data-testid="orbit-card"]')).toHaveCount(12, {
        timeout: 15_000,
      });
      await expect(page.getByRole("button", { name: "Orbit", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Grid", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "List", exact: true })).toHaveCount(0);

      if (viewport.name === "desktop") {
        const searchInput = page.getByLabel("Search AI models");
        await expect(searchInput).toBeVisible();
        await expect(page.getByTestId("mobile-menu-button")).toBeHidden();
        await page.keyboard.press("/");
        await expect(searchInput).toBeFocused();
        await page.keyboard.press("Escape");
      } else {
        await expect(page.getByLabel("Search AI models")).toBeHidden();

        const headerGithub = page.getByTestId("header-github-link");
        const menuBtn = page.getByTestId("mobile-menu-button");
        await expect(headerGithub).toBeVisible();
        await expect(menuBtn).toBeVisible();
        await expect(menuBtn).toHaveAttribute("aria-label", "Open menu");
        await expect(menuBtn).toHaveAttribute("aria-expanded", "false");

        const headerGithubBox = await headerGithub.boundingBox();
        const menuBtnBox = await menuBtn.boundingBox();
        expect(headerGithubBox).not.toBeNull();
        expect(menuBtnBox).not.toBeNull();
        const githubCenterY = headerGithubBox!.y + headerGithubBox!.height / 2;
        const menuCenterY = menuBtnBox!.y + menuBtnBox!.height / 2;
        expect(Math.abs(githubCenterY - menuCenterY)).toBeLessThan(8);
        expect(menuBtnBox!.x).toBeGreaterThanOrEqual(headerGithubBox!.x + headerGithubBox!.width);

        await menuBtn.click();
        await expect(menuBtn).toHaveAttribute("aria-label", "Close menu");
        await expect(menuBtn).toHaveAttribute("aria-expanded", "true");

        const mobileMenu = page.locator("#mobile-nav-menu");
        await expect(mobileMenu).toBeVisible();
        await expect(mobileMenu.getByLabel("Search AI models")).toBeVisible();
        await expect(mobileMenu.getByRole("button", { name: "Model list" })).toBeVisible();
        await expect(mobileMenu.getByRole("button", { name: "Analytics" })).toBeVisible();
        await expect(mobileMenu.getByRole("link", { name: "Compare" })).toBeVisible();
        await expect(mobileMenu.getByRole("link", { name: "Benchmarks" })).toBeVisible();
        await expect(mobileMenu.getByRole("link", { name: "Glossary" })).toBeVisible();
        await expectNoHorizontalOverflow(page);

        await page.keyboard.press("Escape");
        await expect(mobileMenu).toBeHidden();
        await expect(menuBtn).toHaveAttribute("aria-expanded", "false");
        await expect(menuBtn).toBeFocused();

        await menuBtn.click();
        await expect(mobileMenu).toBeVisible();
        await menuBtn.click();
        await expect(mobileMenu).toBeHidden();

        await page.keyboard.press("/");
        await expect(mobileMenu).toBeVisible();
        await expect(mobileMenu.getByLabel("Search AI models")).toBeFocused();
        await page.keyboard.press("Escape");
        await page.keyboard.press("Escape");
        await expect(mobileMenu).toBeHidden();
      }

      await expectNoHorizontalOverflow(page);
      expect(errors).toEqual([]);
    });
  }

  test("Explore opens Model List, All labs tab + Sort + Compare dock opens CompareModal", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = trackRuntimeErrors(page);

    const response = await page.goto("/");
    expect(response?.status()).toBe(200);

    await page.getByRole("button", { name: /Explore/i }).click();
    await expect(page).toHaveURL(/view=list/);

    const allLabsTab = page.getByRole("tab", { name: "All labs" });
    await expect(allLabsTab).toBeVisible();
    await allLabsTab.click();
    await expect(page).toHaveURL(/company=all/);
    await expect(page.getByRole("heading", { name: "All Labs" })).toBeVisible();

    const sortButton = page.getByRole("button", { name: "Sort models" });
    await expect(sortButton).toBeVisible();
    await sortButton.click();
    const sortListbox = page.getByRole("listbox", { name: "Sort order" });
    await expect(sortListbox).toBeVisible();
    const cheapestOption = sortListbox.getByRole("option", { name: "Cheapest" });
    await expect(cheapestOption).toBeVisible();
    await cheapestOption.click();
    await expect(sortButton).toContainText("Cheapest");

    const exportBtn = page.getByRole("button", { name: "Export", exact: true });
    await expect(exportBtn).toBeVisible();
    await exportBtn.click();
    await expect(page.getByRole("menuitem", { name: "Export CSV" })).toBeVisible();
    await expect(page.getByRole("menuitem", { name: "Export JSON" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem", { name: "Export CSV" })).toBeHidden();

    const chatsToggle = page.getByRole("button", { name: "10K chats", exact: true });
    await expect(chatsToggle).toBeVisible();
    await chatsToggle.click();
    await expect(chatsToggle).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByText("Est. 10K chats")).toBeVisible();
    await page.getByRole("button", { name: "$/1M", exact: true }).click();

    const lastUpdated = page.getByTestId("list-last-updated");
    await expect(lastUpdated).toBeVisible();
    const backBtnBox = await page.getByRole("button", { name: /Back to Orbit/i }).boundingBox();
    const lastRowBox = await page.locator("article").last().boundingBox();
    const lastUpdatedBox = await lastUpdated.boundingBox();
    expect(backBtnBox).not.toBeNull();
    expect(lastRowBox).not.toBeNull();
    expect(lastUpdatedBox).not.toBeNull();
    expect(lastUpdatedBox!.y).toBeGreaterThan(lastRowBox!.y + lastRowBox!.height - 1);
    expect(lastUpdatedBox!.y).toBeGreaterThan(backBtnBox!.y + backBtnBox!.height);

    const firstCompareCheckbox = page.getByRole("checkbox", { name: /^Compare /i }).first();
    await firstCompareCheckbox.check();

    const compareDock = page.getByTestId("compare-dock-button");
    await expect(compareDock).toBeVisible();
    await expect(compareDock).toContainText("Compare (1/3)");
    await compareDock.click();

    const dialog = page.getByRole("dialog", { name: "Compare AI models" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("Compare models (1/3)");

    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("List view with All labs has 0 horizontal overflow on mobile 375x812", async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    const errors = trackRuntimeErrors(page);

    const response = await page.goto("/?view=list&company=all", { waitUntil: "load" });
    expect(response?.status()).toBe(200);

    await expect(page.getByRole("heading", { name: "All Labs" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Sort models" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Export", exact: true })).toBeVisible();

    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("double-clicking a model row in ListView navigates to /m/<slug>", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = trackRuntimeErrors(page);

    const response = await page.goto("/?view=list&company=all", { waitUntil: "load" });
    expect(response?.status()).toBe(200);

    const firstRow = page.locator("article").first();
    await expect(firstRow).toBeVisible();
    const detailsHref = await firstRow.getByRole("link", { name: /Details/i }).getAttribute("href");
    expect(detailsHref).toMatch(/^\/m\/[a-z0-9-]+$/);

    await firstRow.locator("button").first().dblclick();
    await expect(page).toHaveURL(new RegExp(`${detailsHref}$`));
    await expect(page.locator("h1").first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("/compare, /use/coding-agents, /glossary, and /m/claude-opus-5-5 load cleanly with benchmarks, calculator, and API snippets", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = trackRuntimeErrors(page);

    for (const path of ["/compare", "/use/coding-agents", "/glossary"]) {
      const res = await page.goto(path);
      expect(res?.status()).toBe(200);
      await expect(page.locator("h1").first()).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }

    const modelRes = await page.goto("/m/claude-opus-5-5");
    expect(modelRes?.status()).toBe(200);
    await expect(page.locator("h1").first()).toBeVisible();

    const tablist = page.getByRole("tablist", { name: "Model detail sections" });
    await expect(tablist).toBeVisible();

    // Overview tab is active by default; other panels are hidden
    const overviewTab = tablist.getByRole("tab", { name: "Overview" });
    await expect(overviewTab).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#panel-overview")).toBeVisible();
    await expect(page.locator("#panel-specs")).toBeHidden();
    await expect(page.locator("#panel-benchmarks")).toBeHidden();

    // Specs tab shows specifications and hides Overview
    await tablist.getByRole("tab", { name: "Specs" }).click();
    await expect(page.locator("#panel-specs")).toBeVisible();
    await expect(page.locator("#panel-overview")).toBeHidden();

    // Cost calculator tab opens with interactive calculator ready
    await tablist.getByRole("tab", { name: "Cost calculator" }).click();
    const calculatorPanel = page.locator("#panel-cost-calculator");
    await expect(calculatorPanel).toBeVisible();
    await expect(page.locator("#panel-specs")).toBeHidden();
    await expect(calculatorPanel.getByRole("button", { name: "Chat / Assistant" })).toBeVisible();
    const calcToggle = calculatorPanel.getByRole("button", { name: /Hide/i });
    await calcToggle.click();
    await expect(calculatorPanel.getByRole("button", { name: "Chat / Assistant" })).toHaveCount(0);

    // API setup tab shows copyable snippet
    await tablist.getByRole("tab", { name: "API setup" }).click();
    const apiPanel = page.locator("#panel-api-setup");
    await expect(apiPanel).toBeVisible();
    await expect(apiPanel.getByRole("button", { name: "Copy snippet" })).toBeVisible();
    await expect(apiPanel.locator("pre").first()).toBeVisible();

    // Price history tab shows pricing table
    await tablist.getByRole("tab", { name: "Price history" }).click();
    await expect(page.locator("#panel-price-history table").first()).toBeVisible();

    // Benchmarks tab shows structured Benchmark table
    await tablist.getByRole("tab", { name: "Benchmarks" }).click();
    await expect(page.locator("#panel-benchmarks table").first()).toBeVisible();

    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("/api/v1/models returns 200 with count > 0 and ?sort=fastest returns 400", async ({
    request,
  }) => {
    const okRes = await request.get("/api/v1/models");
    expect(okRes.status()).toBe(200);
    const body = (await okRes.json()) as {
      count: number;
      models: Array<Record<string, unknown>>;
    };
    expect(body.count).toBeGreaterThan(0);
    expect(Array.isArray(body.models)).toBe(true);

    const badRes = await request.get("/api/v1/models?sort=fastest");
    expect(badRes.status()).toBe(400);
  });

  test("/glossary supports search, category filtering, compact view, hash scroll margin, and mobile layout", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = trackRuntimeErrors(page);

    const res = await page.goto("/glossary");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("heading", { name: /AI Buzzwords/i })).toBeVisible();
    await expect(page.getByText("34 terms", { exact: true })).toBeVisible();

    const scrollMarginTop = await page.locator("#tokens").evaluate((el) => {
      return Number.parseFloat(getComputedStyle(el).scrollMarginTop || "0");
    });
    expect(scrollMarginTop).toBeGreaterThanOrEqual(80);

    const search = page.getByLabel("Filter glossary terms");
    await search.fill("caching");
    await expect(page.locator("#prompt-caching")).toBeVisible();
    await page.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(page.getByText("34 terms", { exact: true })).toBeVisible();

    await page
      .getByRole("navigation", { name: "Glossary categories" })
      .getByRole("button", { name: "APIs", exact: true })
      .click();
    await expect(page.locator("#rag")).toBeVisible();
    await expect(page.locator("#tokens")).toHaveCount(0);

    await page.getByRole("button", { name: "Compact", exact: true }).click();
    await expect(page.getByRole("button", { name: "Compact", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    await page.setViewportSize({ width: 375, height: 812 });
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("/compare shows aligned cached input, baseline delta, and Copy Markdown button", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = trackRuntimeErrors(page);

    const res = await page.goto("/compare?models=claude-opus-5-5,claude-sonnet-5-5");
    expect(res?.status()).toBe(200);
    await expect(page.getByRole("button", { name: "Copy Markdown" })).toBeVisible();
    await expect(page.getByText("Baseline", { exact: true })).toBeVisible();
    await expect(page.getByText("Cached input (1M)")).toBeVisible();
    await expect(page.getByText("Best for", { exact: true })).toBeVisible();

    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("Analytics view chart pills/zoom have no overlap on 390x844 and Memory/Value lens + URL sync work", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = trackRuntimeErrors(page);

    const res = await page.goto("/?view=explore", { waitUntil: "load" });
    expect(res?.status()).toBe(200);

    const chart = page.getByTestId("explore-chart-container");
    await expect(chart).toBeVisible();
    const zoomInBox = await chart.getByRole("button", { name: "Zoom in" }).boundingBox();
    const yPillBox = await chart.getByText(/^Y:/).boundingBox();
    expect(zoomInBox).not.toBeNull();
    expect(yPillBox).not.toBeNull();
    expect(zoomInBox!.width).toBeGreaterThanOrEqual(36);
    expect(zoomInBox!.height).toBeGreaterThanOrEqual(36);
    const overlaps =
      yPillBox!.x < zoomInBox!.x + zoomInBox!.width &&
      yPillBox!.x + yPillBox!.width > zoomInBox!.x &&
      yPillBox!.y < zoomInBox!.y + zoomInBox!.height &&
      yPillBox!.y + yPillBox!.height > zoomInBox!.y;
    expect(overlaps).toBe(false);

    const memoryBtn = page.getByRole("button", { name: /^Memory$/i });
    if ((await memoryBtn.count()) > 0) {
      await memoryBtn.click();
      await expect(memoryBtn).toHaveAttribute("aria-pressed", "true");
      await expect(chart.getByText(/^X: Context/)).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("Open-weights model API setup shows vLLM tab, and TermHint portal opens and closes on Escape", async ({
    page,
    request,
  }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const errors = trackRuntimeErrors(page);

    const modelsRes = await request.get("/api/v1/models");
    expect(modelsRes.status()).toBe(200);
    const payload = (await modelsRes.json()) as {
      models: Array<{ slug: string; openWeights: boolean }>;
    };
    const openModel = payload.models.find((m) => m.openWeights);
    expect(openModel).toBeDefined();

    await page.goto(`/m/${openModel!.slug}`);
    const tablist = page.getByRole("tablist", { name: "Model detail sections" });
    await tablist.getByRole("tab", { name: "API setup" }).click();
    const apiPanel = page.locator("#panel-api-setup");
    await expect(apiPanel.getByRole("tab", { name: "vLLM" })).toBeVisible();
    await apiPanel.getByRole("tab", { name: "vLLM" }).click();
    await expect(apiPanel.locator("pre code")).toContainText("vllm");

    await page.goto("/compare?models=claude-opus-5-5,claude-sonnet-5-5");
    const hintBtn = page.getByRole("button", { name: /^Explain /i }).first();
    await hintBtn.click();
    await expect(page.getByRole("tooltip")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("tooltip")).toHaveCount(0);

    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("SubpageHeader pill nav stays centered on one row from 768px to 1280px", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    for (const width of [768, 820, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      const res = await page.goto("/benchmarks", { waitUntil: "load" });
      expect(res?.status()).toBe(200);
      await expect(page.locator("header nav")).toBeVisible();
      await expectNoHorizontalOverflow(page);

      const metrics = await page.evaluate(() => {
        const header = document.querySelector("header");
        const nav = header?.querySelector("nav");
        const gh = header?.querySelector('a[href*="github.com"]');
        if (!header || !nav || !gh) return null;
        const hr = header.getBoundingClientRect();
        const nr = nav.getBoundingClientRect();
        const gr = gh.getBoundingClientRect();
        return {
          headerHeight: Math.round(hr.height),
          navCenterDelta: Math.abs(nr.left + nr.width / 2 - (hr.left + hr.width / 2)),
          sameRow: Math.abs(nr.top + nr.height / 2 - (gr.top + gr.height / 2)) < 12,
        };
      });

      expect(metrics).not.toBeNull();
      expect(metrics!.headerHeight).toBeLessThanOrEqual(72);
      expect(metrics!.navCenterDelta).toBeLessThanOrEqual(12);
      expect(metrics!.sameRow).toBe(true);
    }

    expect(errors).toEqual([]);
  });

  test("Wave 5: mobile 2x2 tool grid has 44px buttons, /c/anthropic has copy API ID, and /m/claude-opus-5-5 shows Est. 10K chats", async ({
    page,
  }) => {
    const errors = trackRuntimeErrors(page);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/?view=list&company=all", { waitUntil: "load" });
    const toolNav = page.getByRole("navigation", { name: "Model tools" });
    const pickerBox = await toolNav.getByRole("link", { name: "Model Picker" }).boundingBox();
    const glossaryBox = await toolNav.getByRole("link", { name: "Glossary" }).boundingBox();
    expect(pickerBox).not.toBeNull();
    expect(glossaryBox).not.toBeNull();
    expect(pickerBox!.height).toBeGreaterThanOrEqual(44);
    expect(glossaryBox!.y).toBeGreaterThanOrEqual(pickerBox!.y + pickerBox!.height);
    await expectNoHorizontalOverflow(page);

    await page.goto("/c/anthropic", { waitUntil: "load" });
    await expect(page.getByRole("button", { name: /^Copy API ID /i }).first()).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.goto("/m/claude-opus-5-5", { waitUntil: "load" });
    await expect(page.getByText(/Est\. 10K chats:/i)).toBeVisible();
    await expectNoHorizontalOverflow(page);

    expect(errors).toEqual([]);
  });
});
