import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { choose } from "./select";
const sections = [
  "",
  "wallets",
  "trade",
  "orders",
  "positions",
  "funding",
  "activity",
  "settings",
];
test("upcoming market becomes live through automatic refresh without resetting the entered limit price", async ({
  page,
}) => {
  await page.clock.install();
  await page.routeWebSocket(
    "wss://ws-subscriptions-clob.polymarket.com/ws/market",
    (ws) => {
      ws.onMessage((message) => {
        if (message === "PING") ws.send("PONG");
      });
    },
  );
  await page.goto("/trade");
  await expect(page.locator(".catalog-row")).toHaveCount(6);
  const template = await page.evaluate(
    () => JSON.parse(localStorage.getItem("polydesk.workspace.v1")!).markets[0],
  );
  let phase = 0;
  let requests = 0;
  await page.route("**/api/markets?**", async (route) => {
    requests++;
    const market = {
      ...template,
      id: "pm-live-regression",
      slug: "cs2-maybe-lt-2026-11-28",
      eventSlug: "cs2-maybe-lt-2026-11-28",
      source: "polymarket",
      name: "CS2: maybe — Lunacy Team (BO3)",
      shortName: "Матч · maybe — Lunacy Team",
      category: "Киберспорт",
      fetchedAt: new Date().toISOString(),
      starts:
        phase === 0 ? "2099-11-28T18:00:00.000Z" : "2020-11-28T18:00:00.000Z",
      ends:
        phase === 0 ? "2099-11-29T00:00:00.000Z" : "2020-11-29T00:00:00.000Z",
      status: "Open",
      acceptingOrders: phase < 2,
      eventState: phase === 0 ? "Upcoming" : "Live",
      outcomes: template.outcomes.map((o: object, index: number) => ({
        ...o,
        tokenId: String(123 + index),
        price: phase === 0 ? 0.4 : 0.7,
      })),
    };
    await route.fulfill({ json: { markets: [market], selectedId: market.id } });
  });
  await page
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket" })
    .fill(
      "https://polymarket.com/ru/esports/cs2/cct-europe/cs2-maybe-lt-2026-11-28",
    );
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(page.locator(".market-header")).toContainText("Скоро");
  await choose(
    page.getByRole("combobox", { name: "Тип заявки", exact: true }),
    "Limit",
  );
  await page
    .getByRole("spinbutton", { name: "Лимитная цена", exact: true })
    .fill("0.37");
  phase = 1;
  await page.clock.fastForward(61000);
  await expect(page.locator(".market-header")).toContainText("В эфире");
  await expect(
    page.getByRole("spinbutton", { name: "Лимитная цена", exact: true }),
  ).toHaveValue("0.37");
  expect(requests).toBe(2);
  phase = 2;
  await page.clock.fastForward(61000);
  await expect(
    page.getByRole("button", {
      name: "Приём заявок приостановлен",
      exact: true,
    }),
  ).toBeDisabled();
  expect(requests).toBe(3);
});
for (const theme of ["dark", "light"])
  test(`${theme}: custom dropdowns across all sections, Russian labels and keyboard`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    await page.addInitScript((t) => localStorage.setItem("theme", t), theme);
    for (const section of sections) {
      await page.goto("/" + section);
      await expect(page.locator(".page-content")).toHaveCSS("opacity", "1");
      await expect(page.locator("html")).toHaveAttribute("lang", "ru");
      const selects = page.locator(".styled-select-trigger:visible");
      for (let i = 0; i < (await selects.count()); i++) {
        const trigger = selects.nth(i);
        await trigger.click();
        await expect(page.getByRole("listbox")).toBeVisible();
        await expect(page.getByRole("option").first()).toBeVisible();
        await page.keyboard.press("Escape");
        await expect(page.getByRole("listbox")).toHaveCount(0);
        await expect(trigger).toBeFocused();
      }
      await expect(
        page.locator('select:not([aria-hidden="true"])'),
      ).toHaveCount(0);
    }
    await page.goto("/trade");
    const trigger = page.getByRole("combobox", {
      name: "Способ распределения",
      exact: true,
    });
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("listbox")).toBeVisible();
    const results = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(results.violations).toEqual([]);
    await page.screenshot({
      path: `qa/ru-select-${theme}-1440.png`,
      fullPage: true,
    });
    await page.keyboard.press("Escape");
    await trigger.focus();
    await page.keyboard.press("ArrowDown");
    await expect(
      page.getByRole("option", { name: "На кошелёк", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("End");
    await expect(
      page.getByRole("option", { name: "Вручную", exact: true }),
    ).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(trigger).toContainText("Вручную");
    await expect(
      page.getByLabel("Распределение PM-01", { exact: true }),
    ).toBeVisible();
  });
test("mobile dropdown inside the order sheet stays themed", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => localStorage.setItem("theme", "light"));
  await page.goto("/trade");
  await page
    .getByRole("button", { name: "Разместить заявку", exact: true })
    .click();
  await page.getByRole("combobox", { name: "Тип заявки", exact: true }).click();
  const popup = page.getByRole("listbox");
  await expect(popup).toBeVisible();
  const bounds = await popup.boundingBox();
  expect(bounds!.x).toBeGreaterThanOrEqual(0);
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(390);
  await page.getByRole("option", { name: "Лимитная", exact: true }).click();
  await expect(page.getByLabel("Лимитная цена", { exact: true })).toBeVisible();
  await page.getByRole("combobox", { name: "Тип заявки", exact: true }).click();
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    result.violations.map((x) => ({
      id: x.id,
      nodes: x.nodes.map((n) => n.target),
    })),
  ).toEqual([]);
  await page.screenshot({
    path: "qa/order-select-light-390.png",
    fullPage: true,
  });
});
test("shader palette remains correct after repeated theme changes", async ({
  page,
}) => {
  await page.goto("/");
  const canvas = page.locator(".capital-light canvas");
  await expect(canvas).toHaveAttribute("data-shader-state", "ready");
  for (const theme of ["light", "dark", "light", "dark"]) {
    await page.getByRole("button", { name: "Переключить тему" }).click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
    await expect
      .poll(async () =>
        canvas
          .getAttribute("data-shader-palette")
          .then((value) => JSON.parse(value ?? "[]")),
      )
      .toEqual(
        theme === "light"
          ? [
              [1, 1, 1],
              [245 / 255, 240 / 255, 252 / 255],
              [236 / 255, 227 / 255, 247 / 255],
              [253 / 255, 251 / 255, 1],
            ].map((c) => c.map(Math.fround))
          : [
              [23 / 255, 20 / 255, 31 / 255],
              [45 / 255, 33 / 255, 57 / 255],
              [71 / 255, 51 / 255, 86 / 255],
              [34 / 255, 27 / 255, 45 / 255],
            ].map((c) => c.map(Math.fround)),
      );
    await page
      .locator(".capital-portrait")
      .screenshot({ path: `qa/ru-capital-${theme}.png` });
  }
});
test("reduced motion keeps the shader static and the card usable", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.locator(".capital-light canvas")).toHaveAttribute(
    "data-shader-state",
    "ready",
  );
  await page.waitForTimeout(500);
  const card = page.locator(".capital-portrait");
  const first = await card.screenshot();
  await page.waitForTimeout(200);
  expect(await card.screenshot()).toEqual(first);
  await card.getByRole("link", { name: "Пополнить", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Переводы", exact: true }),
  ).toBeVisible();
});
test("localized Polymarket URL loads public outcomes and preserves the imported market after reload", async ({
  page,
}) => {
  await page.route("**/api/markets?**", async (route) => {
    expect(new URL(route.request().url()).searchParams.get("url")).toBe(
      "https://polymarket.com/ru/event/btc-updown-5m-1795883400",
    );
    await route.fulfill({
      json: {
        selectedId: "pm-test",
        markets: [
          {
            id: "pm-test",
            slug: "btc-updown-5m-1795883400",
            eventSlug: "btc-updown-5m-1795883400",
            source: "polymarket",
            fetchedAt: "2026-11-28T18:00:00Z",
            name: "Bitcoin: выше или ниже · 28 ноября",
            shortName: "Bitcoin: выше или ниже",
            category: "Polymarket",
            symbol: "₿",
            color: "#b8a0df",
            ends: "2026-11-28T16:35:00Z",
            status: "Closed",
            volume: 0,
            outcomes: [
              {
                id: "up",
                name: "Up",
                price: 0,
                initialPrice: 0.5,
                bids: [],
                asks: [],
                history: [
                  { time: 1795883400000, value: 0.5 },
                  { time: 1795883460000, value: 0 },
                ],
              },
              {
                id: "down",
                name: "Down",
                price: 1,
                initialPrice: 0.5,
                bids: [],
                asks: [],
                history: [],
              },
            ],
          },
        ],
      },
    });
  });
  await page.goto("/trade");
  await page
    .getByLabel("Ссылка на рынок Polymarket")
    .fill("https://polymarket.com/ru/event/btc-updown-5m-1795883400");
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(
    page.getByRole("heading", {
      name: "Bitcoin: выше или ниже · 28 ноября",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".outcomes")).toContainText("Выше");
  await expect(
    page.getByRole("button", { name: "Рынок закрыт", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("heading", { name: "Стакан недоступен", exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole("heading", {
      name: "Bitcoin: выше или ниже · 28 ноября",
      exact: true,
    }),
  ).toBeVisible();
});
