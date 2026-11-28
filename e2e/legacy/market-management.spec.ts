import { test, expect } from "@playwright/test";
const raw = (page: import("@playwright/test").Page) =>
  page.evaluate(() =>
    JSON.parse(localStorage.getItem("polydesk.workspace.v1")!),
  );
test("wallet allocations stay open and preserve other amounts when one is edited", async ({
  page,
}) => {
  await page.goto("/trade");
  await expect(page.locator(".wallet-choice")).toHaveCount(5);
  await page.getByLabel("Распределение PM-01", { exact: true }).fill("25");
  await expect(
    page.getByLabel("Распределение PM-02", { exact: true }),
  ).toHaveValue("100");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".trade-estimate")).toContainText("425,00");
  await page
    .getByRole("checkbox", { name: "Выбрать PM-02", exact: true })
    .click();
  await expect(page.locator('.wallet-choice[aria-checked="true"]')).toHaveCount(
    4,
  );
  await expect(page.locator(".trade-estimate")).toContainText("325,00");
  await page
    .getByRole("button", { name: "Проверить покупку", exact: true })
    .click();
  await expect(page.getByRole("dialog").locator(".preview-row")).toHaveCount(4);
  const state = await raw(page);
  expect(state.orders).toHaveLength(11); // No execution before confirmation.
});
test("market removal requires confirmation, persists and keeps positions and order history", async ({
  page,
}) => {
  await page.goto("/trade");
  await expect(page.locator(".catalog-row")).toHaveCount(6);
  const before = await raw(page);
  const remove = page.getByRole("button", {
    name: "Удалить рынок Bitcoin выше 100 000 $",
    exact: true,
  });
  await remove.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Отмена", exact: true })
    .click();
  await expect(page.locator(".catalog-row")).toHaveCount(6);
  await remove.click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Удалить рынок", exact: true })
    .click();
  await expect(page.locator(".catalog-row")).toHaveCount(5);
  const after = await raw(page);
  expect(after.positions).toEqual(before.positions);
  expect(after.orders).toEqual(before.orders);
  expect(after.hiddenMarkets).toContain("btc");
  await page.reload();
  await expect(page.locator(".catalog-row")).toHaveCount(5);
  await page
    .getByLabel("Ссылка на рынок Polymarket")
    .fill("https://polymarket.com/ru/event/bitcoin-above-100k-december-2026");
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(page.locator(".catalog-row")).toHaveCount(6);
  await expect(page.locator(".market-header h2")).toContainText("Bitcoin");
});
test("market column supports keyboard resizing and remembers its width", async ({
  page,
}) => {
  await page.goto("/trade");
  const separator = page.getByRole("separator", {
    name: "Ширина списка рынков",
  });
  await expect(separator).toHaveAttribute("aria-valuenow", "260");
  await separator.focus();
  await page.keyboard.press("ArrowRight");
  await expect(separator).toHaveAttribute("aria-valuenow", "276");
  await page.reload();
  await expect(separator).toHaveAttribute("aria-valuenow", "276");
  const box = await separator.boundingBox();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + 80);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 60, box!.y + 80);
  await page.mouse.up();
  await expect(separator).toHaveAttribute("aria-valuenow", "336");
});
test("overview has no quick trade, guide, automation or page subtitles and uses the full grid", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
  await expect(page.locator(".overview-order-entry")).toHaveCount(0);
  await expect(page.locator(".page-header > div > p")).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Руководство", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator('a[href="/automation"]')).toHaveCount(0);
  const grid = await page.locator(".precision-overview").boundingBox(),
    ledger = await page.locator(".overview-ledger").boundingBox();
  expect(Math.abs(grid!.width - ledger!.width)).toBeLessThanOrEqual(1);
  await page.goto("/wallets");
  await expect(page.locator(".summary-card")).toHaveCount(4);
  await expect(page.locator("main")).not.toContainText(
    /Деморежим|Демокошелёк|Виртуальные средства/i,
  );
});
