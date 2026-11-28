import { ru } from "../../src/lib/locale";
import { choose } from "./select";
import { test, expect, type Page } from "@playwright/test";
const state = (page: Page) =>
  page.evaluate(() => {
    const data = JSON.parse(
      localStorage.getItem("polydesk.workspace.v1") ?? "null",
    );
    if (data)
      data.orders = data.orders.filter(
        (o: { source: string }) => o.source !== "Seed",
      );
    return data;
  });
async function ready(page: Page, path = "/") {
  await page.goto(path);
  await expect(page.locator(".page-content")).toBeVisible();
}
async function modal(page: Page, title: string) {
  const d = page.getByRole("dialog");
  await expect(
    d.getByRole("heading", { name: ru(title), exact: true }),
  ).toBeVisible();
  return d;
}
async function marketBuy(page: Page, amount = "20") {
  await ready(page, "/trade");
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill(amount);
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  const preview = await modal(page, "Order preview");
  await preview.getByRole("button", { name: ru("Confirm Demo Order") }).click();
  const result = await modal(page, "Execution results");
  await expect(
    result.getByRole("heading", {
      name: "5 из 5 исполнено полностью",
      exact: true,
    }),
  ).toBeVisible();
  await result.getByRole("button", { name: ru("Done"), exact: true }).click();
}
test("wallet selection persists into Trade and allocation totals update", async ({
  page,
}) => {
  await ready(page, "/wallets");
  await page.getByLabel(ru("Select PM-04"), { exact: true }).uncheck();
  await page.getByLabel(ru("Select PM-05"), { exact: true }).uncheck();
  await page
    .getByRole("link", { name: ru("Trade selected"), exact: true })
    .click();
  await expect(page.locator('.wallet-choice[aria-checked="true"]')).toHaveCount(
    3,
  );
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill("20");
  await expect(page.locator(".trade-estimate")).toContainText("60,00");
  await choose(
    page.getByLabel(ru("Allocation mode"), { exact: true }),
    "Total budget",
  );
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill("100");
  await expect(page.locator(".trade-estimate")).toContainText("100,00");
  await page.reload();
  await expect(page.locator('.wallet-choice[aria-checked="true"]')).toHaveCount(
    3,
  );
});
test("supported URLs, five-wallet limit order, reservations, cancellation and journal", async ({
  page,
}) => {
  await ready(page, "/trade");
  await page.route("**/api/markets?**", (route) =>
    route.fulfill({
      status: 400,
      json: { error: "Событие не найдено в Polymarket." },
    }),
  );
  await page
    .getByLabel(ru("Polymarket market URL"))
    .fill("https://polymarket.com/event/not-a-demo");
  await page
    .getByRole("button", { name: ru("Open market"), exact: true })
    .click();
  await expect(page.locator(".error-message")).toContainText(
    "Событие не найдено",
  );
  await page
    .getByLabel(ru("Polymarket market URL"))
    .fill("https://polymarket.com/event/bitcoin-above-100k-december-2026");
  await page
    .getByRole("button", { name: ru("Open market"), exact: true })
    .click();
  await choose(page.getByLabel(ru("Order type"), { exact: true }), "Limit");
  await page.getByLabel(ru("Limit price"), { exact: true }).fill(".60");
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill("20");
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  const d = await modal(page, "Order preview");
  await expect(d.locator(".preview-row")).toHaveCount(5);
  await d.getByRole("button", { name: ru("Confirm Demo Order") }).click();
  const result = await modal(page, "Execution results");
  await expect.poll(() => result.ariaSnapshot()).toContain("5 ожидает");
  await result.getByRole("button", { name: ru("Done"), exact: true }).click();
  const s = await state(page);
  expect(s.orders).toHaveLength(5);
  expect(
    s.orders.every((o: { status: string }) => o.status === "Open"),
  ).toBeTruthy();
  await ready(page, "/orders");
  await page.getByLabel(ru("Select all orders"), { exact: true }).check();
  await page.getByRole("button", { name: ru("Cancel selected") }).click();
  const cancel = await modal(page, "Cancel open orders?");
  await cancel
    .getByRole("button", { name: ru("Confirm cancellation") })
    .click();
  const n = await state(page);
  expect(n.orders.every((o: { active: boolean }) => !o.active)).toBeTruthy();
  expect(
    n.activity.some((a: { type: string }) => a.type === "Order Cancelled"),
  ).toBeTruthy();
});
test("market fills update balances, positions and Activity after reload", async ({
  page,
}) => {
  await marketBuy(page);
  const s = await state(page);
  expect(s.orders).toHaveLength(5);
  expect(
    s.orders.every((o: { status: string }) => o.status === "Filled"),
  ).toBeTruthy();
  expect(s.wallets[0].cash).toBeCloseTo(8400.5, 4);
  await ready(page, "/positions");
  await expect(page.locator(".positions-table tbody tr")).toHaveCount(11);
  await ready(page, "/activity");
  await expect(page.locator(".activity-timeline")).toContainText(
    ru("Order Filled"),
  );
  await page.reload();
  const n = await state(page);
  expect(n.orders).toHaveLength(5);
});
test("limited liquidity creates partial fills and allows cancelling the remainder", async ({
  page,
}) => {
  await ready(page, "/trade");
  await choose(page.getByLabel(ru("Order type"), { exact: true }), "Limit");
  await page.getByLabel(ru("Limit price"), { exact: true }).fill(".65");
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill("100");
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  const preview = await modal(page, "Order preview");
  await expect(preview).toContainText(ru("Partially filled"));
  await preview.getByRole("button", { name: ru("Confirm Demo Order") }).click();
  const result = await modal(page, "Execution results");
  await expect(result).toContainText("частично");
  await result.getByRole("button", { name: ru("Done"), exact: true }).click();
  const s = await state(page);
  expect(
    s.orders.some(
      (o: { status: string; active: boolean }) =>
        o.status === "Partial" && o.active,
    ),
  ).toBeTruthy();
  await ready(page, "/orders");
  await page.getByLabel(ru("Select all orders"), { exact: true }).check();
  await page.getByRole("button", { name: ru("Cancel selected") }).click();
  await page.getByRole("button", { name: ru("Confirm cancellation") }).click();
  expect(
    (await state(page)).orders.every((o: { active: boolean }) => !o.active),
  ).toBeTruthy();
});
test("five-wallet deposit and withdrawal conserve combined cash", async ({
  page,
}) => {
  await ready(page, "/funding");
  await page.getByLabel(ru("Funding amount"), { exact: true }).fill("50");
  await page.getByRole("button", { name: "Проверить пополнение" }).click();
  const preview = await modal(page, "Review demo transfer");
  await expect(preview.locator(".preview-row")).toHaveCount(5);
  await preview
    .getByRole("button", { name: ru("Confirm Demo Transfer") })
    .click();
  await page.getByRole("button", { name: ru("Done"), exact: true }).click();
  let s = await state(page);
  expect(s.treasury).toBe(12250);
  expect(s.wallets[0].cash).toBe(8470.5);
  await page.getByRole("button", { name: /^Вывести средства/ }).click();
  await page.getByRole("button", { name: "Проверить вывод" }).click();
  await page.getByRole("button", { name: ru("Confirm Demo Transfer") }).click();
  await page.getByRole("button", { name: ru("Done"), exact: true }).click();
  s = await state(page);
  expect(s.treasury).toBe(12500);
  expect(s.wallets[0].cash).toBe(8420.5);
  expect(s.funding).toHaveLength(10);
});

test("position partial exit works and records realized PnL", async ({
  page,
}) => {
  await ready(page, "/positions");
  await page
    .locator(".positions-table tbody tr")
    .first()
    .getByRole("button", { name: ru("More actions") })
    .click();
  await page
    .getByRole("menuitem", { name: ru("Close / reduce position"), exact: true })
    .click();
  await page.getByLabel(ru("Close percentage")).fill("1");
  await page.getByRole("button", { name: ru("Confirm Demo Exit") }).click();
  const s = await state(page);
  expect(s.positions[0].quantity).toBe(4158);
  expect(s.orders[0].side).toBe("Sell");
  expect(s.orders[0].status).toBe("Filled");
  expect(s.wallets[0].realized).toBeGreaterThan(462.2);
});
test("light theme persists; mobile order preview and bottom navigation work", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await ready(page);
  await page.getByRole("button", { name: ru("Toggle theme") }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
  await page
    .getByRole("navigation", { name: ru("Mobile navigation") })
    .getByRole("link", { name: ru("Trade"), exact: true })
    .click();
  await expect(page.locator(".trade-layout")).toBeVisible();
  await page
    .getByRole("button", { name: ru("Place an order"), exact: true })
    .click();
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill("10");
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  const preview = await modal(page, "Order preview");
  const bounds = await preview.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.width).toBeLessThanOrEqual(390);
  await preview.getByRole("button", { name: ru("Confirm Demo Order") }).click();
  const result = await modal(page, "Execution results");
  await expect(
    result.getByRole("heading", {
      name: "5 из 5 исполнено полностью",
      exact: true,
    }),
  ).toBeVisible();
  await result.getByRole("button", { name: ru("Done"), exact: true }).click();
  await page
    .getByRole("navigation", { name: ru("Mobile navigation") })
    .getByRole("button", { name: ru("More"), exact: true })
    .click();
  await page
    .getByRole("dialog")
    .getByRole("link", { name: ru("Funding"), exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: ru("Funding"), exact: true }),
  ).toBeVisible();
});
test("scale to fifty wallets, search, select and preview allocation", async ({
  page,
}) => {
  await ready(page, "/settings");
  await page.getByRole("button", { name: ru("Expand to 20 wallets") }).click();
  await expect(
    page.locator(".setting-actions .rolling-number"),
  ).toHaveAttribute("data-value", "20");
  expect((await state(page)).wallets).toHaveLength(20);
  await page.getByRole("button", { name: ru("Expand to 50 wallets") }).click();
  await ready(page, "/wallets");
  await expect(page.locator(".wallets-table tbody tr")).toHaveCount(50);
  await page.getByPlaceholder(ru("Search wallets or addresses…")).fill("PM-50");
  await expect(page.locator(".wallets-table tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: ru("Select all shown") }).click();
  await page.getByRole("link", { name: ru("Trade selected") }).click();
  await expect(page.locator('.wallet-choice[aria-checked="true"]')).toHaveCount(
    1,
  );
  await page.getByLabel(ru("Trade amount"), { exact: true }).fill("20");
  await page.getByRole("button", { name: "Проверить покупку" }).click();
  await expect(page.getByRole("dialog")).toContainText(
    ru("Insufficient available funds"),
  );
  expect((await state(page)).wallets).toHaveLength(50);
});
test("import rejects corrupt data and reset requires explicit confirmation", async ({
  page,
}) => {
  await ready(page, "/settings");
  await page.locator("input[type=file]").setInputFiles({
    name: ru("invalid.json"),
    mimeType: "application/json",
    buffer: Buffer.from('{"schemaVersion":99}'),
  });
  await expect(page.getByRole("alert").first()).toContainText(
    ru("Import failed"),
  );
  await page
    .getByRole("button", { name: ru("Reset demo"), exact: true })
    .click();
  const d = await modal(page, "Reset your demo workspace?");
  await d.getByRole("button", { name: ru("Keep workspace") }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("financial chart crosshair and timeframe controls stay interactive", async ({
  page,
}) => {
  await ready(page);
  await expect(page.locator(".financial-chart canvas").first()).toBeVisible();
  const canvas = page.locator(".chart-canvas").first();
  const rect = await canvas.boundingBox();
  await page.mouse.move(rect!.x + rect!.width * 0.45, rect!.y + 90);
  await expect(page.locator(".financial-tooltip")).toBeVisible();
  await expect(page.locator(".financial-tooltip strong")).toContainText(
    ru("$"),
  );
  await page
    .getByRole("button", { name: ru("Reset chart zoom") })
    .first()
    .click();
  await page
    .getByRole("group", { name: ru("Portfolio period") })
    .getByRole("button", { name: ru("7D"), exact: true })
    .click();
  await expect(
    page
      .getByRole("group", { name: ru("Portfolio period") })
      .getByRole("button", { name: ru("7D"), exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await ready(page, "/trade");
  await page
    .getByRole("group", { name: ru("Market chart period") })
    .getByRole("button", { name: ru("1H"), exact: true })
    .click();
  await expect(page.locator(".financial-chart")).toHaveAttribute(
    "aria-label",
    /Цена исхода/,
  );
});

test("active limit orders can be replaced at a new price", async ({ page }) => {
  await ready(page, "/orders");
  await choose(page.getByLabel(ru("Order status filter")), "Active");
  await page
    .locator(".orders-table tbody tr")
    .first()
    .getByRole("button", { name: ru("More actions") })
    .click();
  await page
    .getByRole("menuitem", { name: ru("Edit limit price"), exact: true })
    .click();
  await page.getByLabel(ru("New limit price"), { exact: true }).fill(".58");
  await page.getByRole("button", { name: ru("Confirm replacement") }).click();
  const s = await state(page);
  expect(
    s.orders.some(
      (o: { price: number; active: boolean; source: string }) =>
        o.price === 0.58 && o.active && o.source.startsWith("Amended"),
    ),
  ).toBeTruthy();
});
