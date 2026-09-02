import { expect, test, type Locator, type Page } from "@playwright/test";

const scenarioChecks = [
  { path: "/?scenario=building-gallery", text: "建筑手册", testId: "building-manual" },
  { path: "/?scenario=production-preview", text: "覆甲车", testId: "production-card-mantle_tank" },
  { path: "/?scenario=alert-preview", text: "定位", testId: "tactical-alert" },
  { path: "/?scenario=pressure-preview", text: "敌袭集结", testId: "tactical-alert" },
  { path: "/?scenario=traffic-follow-preview", text: "等待友军让路", testId: "selection-panel" },
  { path: "/?scenario=traffic-priority-preview&paused=1", text: "等待通行权", testId: "selection-panel" },
  { path: "/?scenario=unit-readability-preview", text: "任务", testId: "unit-readability" },
  { path: "/?scenario=command-path-preview", text: "编队配速", testId: "selection-panel" },
  { path: "/?scenario=combat-preview", text: "交战中", testId: "diagnostics-panel" },
  { path: "/?scenario=harvester-work-preview", text: "采析机", testId: "selection-panel" },
  { path: "/?scenario=infantry-action-preview", text: "矢线组", testId: "selection-panel" },
] as const;

test.describe("desktop browser demo smoke", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-chromium", "desktop-only layout assertions");
  });

  test("loads the default skirmish with a nonblank battlefield and readable HUD", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-shell")).toBeVisible();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await expect(page.getByTestId("ai-difficulty-select")).toHaveValue("normal");
    await page.getByTestId("ai-difficulty-select").selectOption("hard");
    await page.getByTestId("start-game-button").click();
    await expect(page.getByRole("heading", { name: "暮环协议" })).toBeVisible();
    await expect(page.getByTestId("top-hud")).toContainText("AI 困难");
    await expect(page.getByTestId("battlefield").locator("canvas")).toBeVisible();
    await expect(page.getByTestId("match-guide")).toContainText("作战目标");
    await expect(page.getByTestId("command-drawer")).toContainText("建造");
    await expect(page.getByTestId("diagnostics-panel")).toContainText("Tick ms");
    await expect(page.getByTestId("selection-panel")).toContainText("等待指令");

    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
    await expectNoPanelOverlap(page, ["top-hud", "match-guide", "diagnostics-panel", "selection-panel", "command-drawer"]);
  });

  test("guide focus is a client-only helper and does not enqueue commands", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("start-game-button").click();
    await expect(page.getByTestId("match-guide")).toContainText("建造整流站");
    await expect(commandCounter(page)).resolves.toBe("0/0");

    await page.getByTestId("guide-focus-action").click();

    await expect(page.getByTestId("selection-panel")).not.toContainText("等待指令");
    await expect(commandCounter(page)).resolves.toBe("0/0");
    await expect(page.getByTestId("match-guide")).toContainText(/整流站|发电阵列/);
  });

  test("selected moving units project command direction on the minimap", async ({ page }) => {
    await page.goto("/?scenario=command-path-preview");

    await expect(page.locator(".minimap-command-lines line")).toHaveCount(2);
    await expect(page.locator(".minimap-command-target")).toHaveCount(2);
    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
  });

  for (const scenario of scenarioChecks) {
    test(`loads ${scenario.path}`, async ({ page }) => {
      await page.goto(scenario.path);
      await expect(page.getByTestId("app-shell")).toBeVisible();
      await expect(page.getByTestId(scenario.testId)).toBeVisible();
      await expect(page.getByText(scenario.text).first()).toBeVisible();
      if (scenario.path.includes("production-preview")) {
        await expect(page.getByTestId("producer-queues")).toContainText(/兵营队列|兵工厂队列/);
      }
      await waitForCanvasFrame(page);
      expect(await canvasHasVisiblePixels(page)).toBe(true);
    });
  }

  test("restart keeps the demo shell playable", async ({ page }) => {
    await page.goto("/");
    await page.getByTestId("start-game-button").click();

    await page.getByTestId("restart-button").click();

    await expect(page.getByTestId("selection-panel")).toContainText("等待指令");
    await expect(commandCounter(page)).resolves.toBe("0/0");
    await expect(page.getByTestId("battlefield").locator("canvas")).toBeVisible();
    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
  });

  test("victory preview reaches an end-of-match review and can restart", async ({ page }) => {
    await page.goto("/?scenario=victory-preview");
    await expect(page.getByTestId("match-result-panel")).toContainText("胜利");
    await expect(page.getByTestId("match-result-panel")).toContainText("本局闭环已经完成");
    await expect(page.getByTestId("match-guide")).toContainText("胜利：敌方主控已失效");

    await page.getByTestId("result-restart-button").click();

    await expect(page.getByTestId("match-result-panel")).toBeHidden();
    await expect(page.getByTestId("selection-panel")).toContainText("等待指令");
    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
  });
});

test.describe("mobile browser demo smoke", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== "mobile-chromium", "mobile-only layout assertions");
  });

  test("keeps the default skirmish playable on a narrow touch viewport", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("app-shell")).toBeVisible();
    await expect(page.getByTestId("start-screen")).toBeVisible();
    await page.getByTestId("start-game-button").click();
    await expect(page.getByRole("heading", { name: "暮环协议" })).toBeVisible();
    await expect(page.getByTestId("match-guide")).toContainText("作战目标");
    await expect(page.getByTestId("command-drawer")).toContainText("建造");
    await expect(page.getByTestId("selection-panel")).toContainText("等待指令");
    await expect(page.getByTestId("diagnostics-panel")).toBeHidden();
    await expect(page.getByTestId("minimap-panel")).toBeHidden();

    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
    await expectNoPanelOverlap(page, ["top-hud", "match-guide", "selection-panel", "command-drawer"]);
    await expectPanelsInsideViewport(page, ["top-hud", "match-guide", "selection-panel", "command-drawer"]);
    await expectBattlefieldPointAccessible(page, 0.5, 0.45);
    await expectTouchTarget(page.getByTestId("restart-button"));
    await expectTouchTarget(page.getByTestId("guide-focus-action"));
  });

  test("keeps the building manual inside the mobile viewport", async ({ page }) => {
    await page.goto("/?scenario=building-gallery");
    await expect(page.getByTestId("building-manual")).toContainText("建筑手册");
    await expect(page.getByTestId("match-guide")).toBeHidden();
    await expectNoPanelOverlap(page, ["top-hud", "building-manual", "selection-panel", "command-drawer"]);
    await expectPanelsInsideViewport(page, ["top-hud", "building-manual", "selection-panel", "command-drawer"]);
    await expectTouchTarget(page.locator(".manual-close"));
    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
  });

  test("tactical alert focus stays client-only on mobile", async ({ page }) => {
    await page.goto("/?scenario=alert-preview");
    await expect(page.getByTestId("tactical-alert").getByRole("button", { name: "定位" })).toBeVisible();
    await page.getByTitle("暂停").click();
    await expect(page.getByTitle("继续")).toBeVisible();
    const initialHash = await page.getByTestId("status-hash").textContent();

    await page.getByTestId("tactical-alert").getByRole("button", { name: "定位" }).click();

    await expect(page.getByTestId("status-hash")).toHaveText(initialHash ?? "");
    await expect(page.getByTestId("selection-panel")).toBeVisible();
    await expectPanelsInsideViewport(page, ["tactical-alert", "selection-panel", "command-drawer"]);
    await expectTouchTarget(page.getByTestId("tactical-alert").getByRole("button", { name: "定位" }));
    await waitForCanvasFrame(page);
    expect(await canvasHasVisiblePixels(page)).toBe(true);
  });
});

async function commandCounter(page: Page) {
  return page.getByTestId("diagnostics-commands").textContent();
}

async function waitForCanvasFrame(page: Page) {
  await page.waitForFunction(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="battlefield"] canvas');
    return Boolean(canvas && canvas.width > 100 && canvas.height > 100);
  });
  await page.waitForTimeout(250);
}

async function canvasHasVisiblePixels(page: Page) {
  return page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-testid="battlefield"] canvas');
    if (!canvas) return false;
    const sample = document.createElement("canvas");
    sample.width = 24;
    sample.height = 24;
    const ctx = sample.getContext("2d", { willReadFrequently: true });
    if (!ctx) return false;
    ctx.drawImage(canvas, 0, 0, sample.width, sample.height);
    const data = ctx.getImageData(0, 0, sample.width, sample.height).data;
    let colored = 0;
    for (let index = 0; index < data.length; index += 4) {
      const r = data[index];
      const g = data[index + 1];
      const b = data[index + 2];
      if (Math.max(r, g, b) > 24 && Math.max(r, g, b) - Math.min(r, g, b) > 4) colored += 1;
    }
    return colored > 24;
  });
}

async function expectNoPanelOverlap(page: Page, testIds: string[]) {
  const boxes = await Promise.all(testIds.map(async (testId) => ({ testId, box: await page.getByTestId(testId).boundingBox() })));
  for (let left = 0; left < boxes.length; left += 1) {
    for (let right = left + 1; right < boxes.length; right += 1) {
      const a = boxes[left];
      const b = boxes[right];
      if (!a.box || !b.box) continue;
      expect(overlapArea(a.box, b.box), `${a.testId} overlaps ${b.testId}`).toBe(0);
    }
  }
}

function overlapArea(a: NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>, b: NonNullable<Awaited<ReturnType<Locator["boundingBox"]>>>) {
  const x = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  return Math.round(x * y);
}

async function expectPanelsInsideViewport(page: Page, testIds: string[]) {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  for (const testId of testIds) {
    const box = await page.getByTestId(testId).boundingBox();
    if (!box || !viewport) continue;
    expect(box.x, `${testId} left edge`).toBeGreaterThanOrEqual(0);
    expect(box.y, `${testId} top edge`).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, `${testId} right edge`).toBeLessThanOrEqual(viewport.width);
    expect(box.y + box.height, `${testId} bottom edge`).toBeLessThanOrEqual(viewport.height);
  }
}

async function expectTouchTarget(locator: Locator) {
  const box = await locator.boundingBox();
  expect(box).not.toBeNull();
  if (!box) return;
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
}

async function expectBattlefieldPointAccessible(page: Page, xRatio: number, yRatio: number) {
  const hit = await page.evaluate(
    ({ xRatio, yRatio }) => {
      const x = window.innerWidth * xRatio;
      const y = window.innerHeight * yRatio;
      const element = document.elementFromPoint(x, y);
      return Boolean(element?.closest('[data-testid="battlefield"]'));
    },
    { xRatio, yRatio },
  );
  expect(hit).toBe(true);
}
