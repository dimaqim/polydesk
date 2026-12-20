import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type User } from "@supabase/supabase-js";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seed } from "../tests/fixtures/workspace";
import type { State } from "../src/domain/types";

process.loadEnvFile(".env.local");
if (
  new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname !==
  "azxsczwrsiqzoznraqfc.supabase.co"
)
  throw Error("Unexpected QA project");
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  {
    auth: { persistSession: false, autoRefreshToken: false },
  },
);
let user: User | undefined;
let email: string, password: string;
test.beforeEach(async () => {
  email = `controls-${crypto.randomUUID()}@polydesk.invalid`;
  password = crypto.randomBytes(24).toString("base64url");
  const result = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  expect(result.error).toBeNull();
  user = result.data.user!;
});
test.afterEach(async () => {
  if (user) {
    const result = await admin.auth.admin.deleteUser(user.id);
    expect(result.error).toBeNull();
    user = undefined;
  }
});

function fixture(financial = true): State {
  const state = seed();
  const originalOrder = state.orders[0],
    originalPosition = state.positions[0];
  state.wallets = [
    {
      ...state.wallets[0],
      id: "controls-wallet",
      name: "Main",
      signerAddress: "0x1111111111111111111111111111111111111111",
      tradingWalletAddress: "0x2222222222222222222222222222222222222222",
      walletType: "watch",
      signingMode: "none",
      connectionStatus: "Watching",
      enabled: true,
      archived: false,
      cash: 100,
      balanceKnown: true,
    },
  ];
  const market = {
    ...state.markets[0],
    id: "controls-market",
    source: "polymarket" as const,
    version: "v2" as const,
    category: "Киберспорт",
    slug: "cs2-controls",
    eventSlug: "cs2-controls",
    eventTitle: "Alpha vs Beta",
    shortName: "Alpha — Beta",
    name: "Alpha vs Beta",
    sportsMarketType: "moneyline",
    acceptingOrders: true,
    outcomes: state.markets[0].outcomes.map((outcome, index) => ({
      ...outcome,
      name: index ? "Beta" : "Alpha",
      tokenId: String(100 + index),
      price: index ? 0.4 : 0.6,
      bids: [{ price: index ? 0.39 : 0.59, quantity: 100 }],
      asks: [{ price: index ? 0.41 : 0.61, quantity: 100 }],
    })),
  };
  state.markets = [
    market,
    ...[1, 2].map((number) => ({
      ...market,
      id: `controls-map-${number}`,
      slug: `cs2-controls-map-${number}`,
      name: `Alpha vs Beta карта ${number}`,
      sportsMarketType: "map_winner",
      outcomes: market.outcomes.map((outcome, index) => ({
        ...outcome,
        tokenId: String(200 + number * 2 + index),
      })),
    })),
  ];
  state.orders = financial
    ? [
        {
          ...originalOrder,
          id: "controls-order",
          batchId: "controls-batch",
          walletId: state.wallets[0].id,
          marketId: market.id,
          outcomeId: market.outcomes[0].id,
          type: "Limit",
          side: "Buy",
          tif: "GTC",
          price: 0.5,
          quantity: 4,
          remaining: 4,
          filled: 0,
          active: true,
          status: "Open",
          source: "Polymarket",
          fills: [],
          created: new Date().toISOString(),
        },
      ]
    : [];
  state.positions = financial
    ? [
        {
          ...originalPosition,
          id: "controls-position",
          walletId: state.wallets[0].id,
          marketId: market.id,
          outcomeId: market.outcomes[0].id,
          quantity: 2,
          averageEntry: 0.55,
          status: "Open",
          fills: [],
        },
      ]
    : [];
  state.activity = financial
    ? [
        {
          id: "controls-activity",
          time: new Date().toISOString(),
          type: "Заявка принята",
          walletId: state.wallets[0].id,
          marketId: market.id,
          ref: "controls-order",
          description: "Проверка сохранения истории",
          status: "Completed",
          amount: 2,
        },
      ]
    : [];
  state.groups = [];
  state.rules = [];
  state.funding = [];
  state.snapshots = [];
  state.hiddenMarkets = [];
  state.selectedWallets = [state.wallets[0].id];
  state.settings.tradeDrafts = {};
  return state;
}

async function mockWorkspace(
  context: BrowserContext,
  state: State,
  financial = true,
) {
  let revision = 1,
    writes = 0,
    metadataWrites = 0;
  const documents: unknown[] = [];
  await context.route("**/api/**", (route) => {
    // Every unrecognised mutation is blocked before it can reach a real provider.
    if (!["GET", "HEAD"].includes(route.request().method())) {
      writes++;
      return route.fulfill({
        status: 503,
        json: { error: "Financial actions disabled in QA" },
      });
    }
    return route.continue();
  });
  await context.route("**/api/workspace", (route) => {
    if (route.request().method() === "POST") {
      const document = route.request().postDataJSON().document;
      documents.push(document);
      metadataWrites++;
      state.settings = { ...state.settings, ...document.preferences.settings };
      state.markets = document.markets;
      state.hiddenMarkets = document.preferences.hiddenMarkets;
      state.selectedWallets = document.preferences.selectedWallets;
      state.wallets = state.wallets.map((wallet) => ({
        ...wallet,
        ...document.wallets.find((w: { id: string }) => w.id === wallet.id),
      }));
      return route.fulfill({ json: { revision: ++revision } });
    }
    return route.fulfill({
      json: {
        ...state,
        id: "88888888-8888-4888-8888-888888888888",
        revision,
        preferences: {
          settings: state.settings,
          groups: [],
          selectedWallets: state.selectedWallets,
          hiddenMarkets: state.hiddenMarkets,
        },
      },
    });
  });
  await context.route("**/api/markets?**", (route) =>
    route.fulfill({
      json: { markets: state.markets, selectedId: state.markets[0]?.id },
    }),
  );
  await context.route("**/api/wallets/sync", (route) =>
    route.fulfill({ status: 503, json: { error: "No financial test writes" } }),
  );
  await context.route("**/api/wallets/session", (route) => {
    if (route.request().postDataJSON().action !== "restore") writes++;
    return route.fulfill({ json: { session: null } });
  });
  await context.route("**/api/wallets/metamask-balances", (route) =>
    route.fulfill({
      json: {
        wallets: state.wallets.map((wallet) => ({
          walletId: wallet.id,
          address: wallet.signerAddress,
          balances: [
            { chainId: 1, network: "Ethereum", symbol: "USDC", amount: 7.25 },
          ],
        })),
      },
    }),
  );
  await context.route("**/api/wallets/executions**", (route) =>
    route.fulfill({
      json: {
        trades: financial
          ? [
              {
                id: "controls-execution",
                walletId: state.wallets[0].id,
                walletName: "Main",
                assetId: "100",
                market: "Alpha — Beta",
                eventSlug: "cs2-controls",
                outcome: "Alpha",
                side: "BUY",
                quantity: 2,
                price: 0.55,
                time: Date.now(),
                transactionHash: "0xcontrols",
              },
            ]
          : [],
        unavailable: [],
      },
    }),
  );
  await context.route("**/api/trade-queues", (route) => {
    if (route.request().method() !== "GET") writes++;
    return route.fulfill({ json: { queues: [] } });
  });
  await context.route("**/api/market-stream?**", (route) =>
    route.fulfill({ status: 503, json: { error: "Controlled stream" } }),
  );
  await context.routeWebSocket(
    "wss://ws-subscriptions-clob.polymarket.com/**",
    (socket) =>
      socket.onMessage((data) => {
        if (data === "PING") {
          socket.send("PONG");
          return;
        }
        const message = JSON.parse(String(data));
        if (message.assets_ids)
          socket.send(
            JSON.stringify(
              message.assets_ids.map((id: string) => ({
                event_type: "book",
                asset_id: id,
                timestamp: String(Date.now()),
                bids: [{ price: "0.59", size: "100" }],
                asks: [{ price: "0.61", size: "100" }],
              })),
            ),
          );
      }),
  );
  return {
    writes: () => writes,
    metadataWrites: () => metadataWrites,
    documents,
  };
}
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.locator(".page-content")).toBeVisible({ timeout: 25000 });
}

test("phone MetaMask opens a real relay QR without an extension, cancels by keyboard and never sends funds", async ({
  page,
  context,
}) => {
  await page.setViewportSize({ width: 1506, height: 749 });
  const state = fixture(false);
  const requests = await mockWorkspace(context, state, false);
  await context.route("**/api/bridge", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { transfers: [] } })
      : route.fulfill({
          status: 503,
          json: { error: "No financial writes in QA" },
        }),
  );
  await context.route("**/api/bridge/assets", (route) =>
    route.fulfill({ json: { assets: [] } }),
  );
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page);
  await page.goto("/funding");
  expect(await page.evaluate(() => "ethereum" in window)).toBe(false);
  const phone = page.getByRole("button", {
    name: "MetaMask на телефоне",
    exact: true,
  });
  await expect(phone).toBeVisible();
  await phone.click();
  const dialog = page.getByRole("dialog", {
    name: "Подключить MetaMask на телефоне",
  });
  await expect(dialog).toBeVisible();
  const qr = dialog.getByRole("img", {
    name: "QR-код для подключения MetaMask",
  });
  await expect(qr).toBeVisible({ timeout: 25000 });
  await expect(qr).toHaveAttribute("src", /^data:image\/gif;base64,/);
  const bounds = await qr.boundingBox();
  expect(bounds!.y + bounds!.height).toBeLessThan(749);
  // One local bitmap inside the app dialog; no iframe or third-party QR image.
  expect(await dialog.locator("iframe").count()).toBe(0);
  await expect(
    dialog.getByRole("button", { name: "Отменить подключение" }),
  ).toBeVisible();
  await screenshot(page, "qa/phone-wallet-qr.png");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(phone).toBeEnabled();
  await expect(phone).toBeFocused();
  await phone.click();
  await expect(dialog).toBeVisible();
  await expect(qr).toBeVisible({ timeout: 25000 });
  await dialog.getByRole("button", { name: "Отменить подключение" }).click();
  await expect(dialog).toHaveCount(0);
  expect(requests.writes()).toBe(0);
  expect(errors).toEqual([]);
});
async function screenshot(page: Page, path: string) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.all(
      document
        .getAnimations()
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
  const dialog = page.locator(".dialog");
  if (await dialog.count()) {
    await expect(dialog).toHaveCSS("opacity", "1");
    await expect
      .poll(async () =>
        dialog.evaluate(async (element) => {
          const before = element.getBoundingClientRect();
          await new Promise(requestAnimationFrame);
          await new Promise(requestAnimationFrame);
          const after = element.getBoundingClientRect();
          return (
            Math.abs(before.height - after.height) +
            Math.abs(before.top - after.top)
          );
        }),
      )
      .toBeLessThan(0.1);
  }
  await page.screenshot({ path, fullPage: false, animations: "disabled" });
}
async function checkFinancialViews(page: Page) {
  await page.goto("/positions");
  await page.getByRole("tab", { name: /^Заявки/ }).click();
  await expect(
    page.getByRole("row", { name: "Заявка controls-order", exact: true }),
  ).toContainText("Alpha — Beta");
  await expect(
    page.getByRole("row", { name: "Заявка controls-order", exact: true }),
  ).toContainText("Main");
  await page.getByRole("tab", { name: /^Купленные доли/ }).click();
  await expect(
    page
      .getByRole("table", { name: "Купленные доли", exact: true })
      .locator("tbody tr"),
  ).toHaveCount(1);
  await page
    .getByRole("tab", { name: /^Исполненные покупки и продажи/ })
    .click();
  await expect(
    page
      .getByRole("table", {
        name: "Исполненные покупки и продажи",
        exact: true,
      })
      .locator("tbody tr"),
  ).toHaveCount(1);
  await page.getByRole("tab", { name: /^Журнал/ }).click();
  await expect(page.locator(".activity-event")).toHaveCount(1);
  await expect(page.locator(".activity-event")).toContainText("Main");
}

test("closing a loaded match only closes navigation and retains orders, holdings, executions and journal", async ({
  page,
  context,
}) => {
  test.setTimeout(90000);
  const state = fixture(),
    snapshot = structuredClone({
      orders: state.orders,
      positions: state.positions,
      activity: state.activity,
    });
  const requests = await mockWorkspace(context, state);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.setViewportSize({ width: 1506, height: 749 });
  await login(page);
  await page.goto("/trade");
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveCount(1);
  const before = requests.metadataWrites();
  await page
    .getByRole("button", { name: "Закрыть вкладку Alpha — Beta", exact: true })
    .click();
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveCount(0);
  await expect.poll(requests.metadataWrites).toBeGreaterThan(before);
  expect(state.markets.map((market) => market.id)).toEqual([
    "controls-market",
    "controls-map-1",
    "controls-map-2",
  ]);
  expect(state.orders).toEqual(snapshot.orders);
  expect(state.positions).toEqual(snapshot.positions);
  expect(state.activity).toEqual(snapshot.activity);
  expect(state.hiddenMarkets).toEqual([]);
  await checkFinancialViews(page);
  await page.goto("/trade");
  await page.reload();
  await expect(page.locator(".match-tab-bar")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Добавить матч", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Добавить матч",
    exact: true,
  });
  await dialog
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket" })
    .fill("https://polymarket.com/event/cs2-controls");
  await dialog
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveCount(1);
  const selected = page
    .getByRole("tablist", { name: "Открытые матчи" })
    .getByRole("tab");
  await expect(selected).toHaveAttribute("aria-selected", "true");
  await expect(page.locator(".current-event .catalog-item")).toHaveCount(3);
  const tabBox = await selected.boundingBox(),
    plusBox = await page
      .getByRole("button", { name: "Добавить матч", exact: true })
      .boundingBox();
  expect(tabBox).not.toBeNull();
  expect(plusBox).not.toBeNull();
  expect(plusBox!.x).toBeGreaterThanOrEqual(tabBox!.x + tabBox!.width);
  await checkFinancialViews(page);
  await page.goto("/trade");
  await page
    .getByRole("button", { name: "Удалить событие Alpha — Beta", exact: true })
    .click();
  const removal = page.getByRole("dialog", {
    name: "Удалить событие?",
    exact: true,
  });
  await expect(removal).toContainText(
    "Открытые позиции и история заявок сохранятся",
  );
  await removal
    .getByRole("button", { name: "Удалить событие", exact: true })
    .click();
  await expect(page.locator(".empty-trade-panel .empty")).toBeVisible();
  await expect.poll(() => state.hiddenMarkets.length).toBe(3);
  await checkFinancialViews(page);
  await page.goto("/trade");
  await page.reload();
  await page
    .getByRole("button", { name: "Добавить матч", exact: true })
    .click();
  await dialog
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket" })
    .fill("https://polymarket.com/event/cs2-controls");
  await dialog
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await expect(page.locator(".current-event .catalog-item")).toHaveCount(3);
  await expect.poll(() => state.hiddenMarkets.length).toBe(0);
  await checkFinancialViews(page);
  expect(state.orders).toEqual(snapshot.orders);
  expect(state.positions).toEqual(snapshot.positions);
  expect(state.activity).toEqual(snapshot.activity);
  expect(requests.writes()).toBe(0);
  expect(errors).toEqual([]);
  for (const document of requests.documents) {
    expect(document).not.toHaveProperty("orders");
    expect(document).not.toHaveProperty("positions");
    expect(document).not.toHaveProperty("activity");
  }
});

test("empty trading offers a blue add action within the empty state and opens one selected tab", async ({
  page,
  context,
}) => {
  const state = fixture(false),
    markets = state.markets;
  state.markets = [];
  const requests = await mockWorkspace(context, state, false);
  await context.route("**/api/markets?**", (route) =>
    route.fulfill({ json: { markets, selectedId: markets[0].id } }),
  );
  await page.setViewportSize({ width: 1506, height: 749 });
  await login(page);
  await page.goto("/trade");
  const empty = page.locator(".empty-trade-panel .empty");
  const add = empty.getByRole("button", { name: "Добавить матч", exact: true });
  await expect(add).toBeVisible();
  await expect(empty.locator(".empty-mark svg")).toBeVisible();
  await expect(add).toHaveClass(/primary/);
  await screenshot(page, "qa/Пустая торговля.png");
  const colors = await add.evaluate((button) => {
    const color = getComputedStyle(button)
      .backgroundColor.match(/[\d.]+/g)!
      .map(Number);
    return { r: color[0], g: color[1], b: color[2] };
  });
  expect(colors.b).toBeGreaterThan(colors.r + 30);
  await expect(page.locator(".match-tab-bar")).toHaveCount(0);
  await add.click();
  const dialog = page.getByRole("dialog", {
    name: "Добавить матч",
    exact: true,
  });
  await dialog
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket" })
    .fill("https://polymarket.com/event/cs2-controls");
  await dialog
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(dialog).toBeHidden();
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveCount(1);
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveAttribute("aria-selected", "true");
  await expect(
    page.getByRole("button", { name: "Добавить матч", exact: true }),
  ).toBeVisible();
  expect(requests.writes()).toBe(0);
});

for (const approved of [false, true])
  test(`account access shows ${approved ? "ready" : "unconfigured"} facts and expands without floating information icons`, async ({
    page,
    context,
  }) => {
    const state = fixture(false),
      requests = await mockWorkspace(context, state, false);
    await context.route("**/api/wallets/readiness?**", (route) =>
      route.fulfill({
        json: {
          verified: approved,
          approved,
          deployed: true,
          walletType: 3,
          walletTypeName: "Deposit Wallet",
        },
      }),
    );
    await page.setViewportSize({ width: 1506, height: 749 });
    await login(page);
    await page.goto("/accounts");
    await page
      .getByRole("button", { name: "Настроить доступ", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Настройка доступа",
      exact: true,
    });
    await expect(dialog).toBeVisible();
    const setup = dialog.getByRole("region", {
      name: "Настройка реальной торговли",
    });
    await expect(setup.locator(".wallet-setup-heading")).toContainText(
      approved ? "Разрешения готовы" : "Нужна настройка",
    );
    await expect(
      setup.getByRole("button", { name: "Проверить готовность", exact: true }),
    ).toBeVisible();
    await expect(setup.locator(".wallet-setup-heading button")).toHaveCount(0);
    await expect(
      setup
        .locator(".wallet-access-actions")
        .getByRole("button", { name: "Проверить готовность", exact: true }),
    ).toBeVisible();
    await expect(setup.locator(".info-tip")).toHaveCount(0);
    const details = setup.locator(".wallet-access-details");
    await expect(details).toHaveAttribute("open", "");
    const facts = setup.locator(".wallet-access-facts");
    await expect(facts.locator("dt")).toHaveText([
      "Тип счёта",
      "Счёт Polymarket",
      "Владелец MetaMask",
      "Владелец",
      "Разрешения",
    ]);
    await expect(facts.locator("dd").first()).toHaveText("Deposit Wallet");
    await expect(facts.locator("dd").nth(3)).toHaveText(
      approved ? "Подтверждён" : "Не подтверждён",
    );
    await expect(facts.locator("dd").nth(4)).toHaveText(
      approved ? "Выданы" : "Не выданы",
    );
    await screenshot(
      page,
      `qa/Доступ ${approved ? "готов" : "не настроен"}.png`,
    );
    await expect(facts.locator("code").first()).toHaveAttribute(
      "title",
      state.wallets[0].tradingWalletAddress,
    );
    await expect(facts.locator("code").last()).toHaveAttribute(
      "title",
      state.wallets[0].signerAddress!,
    );
    await expect(
      setup.getByRole("button", {
        name: "Подключить постоянную торговлю",
        exact: true,
      }),
    ).toBeDisabled();
    const ownerSummary = details.locator(":scope > summary");
    await ownerSummary.click();
    await expect(details).not.toHaveAttribute("open", "");
    await expect(facts).toBeHidden();
    await screenshot(
      page,
      `qa/Доступ свёрнут ${approved ? "готов" : "не настроен"}.png`,
    );
    await expect(setup.locator(".wallet-setup-heading")).toContainText(
      approved ? "Разрешения готовы" : "Нужна настройка",
    );
    await ownerSummary.focus();
    await page.keyboard.press("Enter");
    await expect(facts).toBeVisible();
    for (const width of [1506, 1280, 1024]) {
      await page.setViewportSize({ width, height: 749 });
      expect(
        await dialog.evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return (
            rect.left >= 0 &&
            rect.right <= innerWidth &&
            element.scrollWidth <= element.clientWidth + 1
          );
        }),
      ).toBe(true);
      const aligned = await facts.locator("div").evaluateAll((rows) => {
        const labelLeft = rows[0]
            .querySelector("dt")!
            .getBoundingClientRect().left,
          valueLeft = rows[0].querySelector("dd")!.getBoundingClientRect().left;
        return rows.every((row) => {
          const label = row.querySelector("dt")!.getBoundingClientRect(),
            value = row.querySelector("dd")!.getBoundingClientRect();
          return (
            label.right <= value.left &&
            Math.abs(label.left - labelLeft) <= 1 &&
            Math.abs(value.left - valueLeft) <= 1 &&
            Math.abs(
              label.top + label.height / 2 - value.top - value.height / 2,
            ) <= 2
          );
        });
      });
      expect(aligned).toBe(true);
    }
    expect(requests.writes()).toBe(0);
  });

test("wallet actions are named, aligned and keep removal last; metric information sits at top right", async ({
  page,
  context,
}) => {
  const state = fixture(false),
    requests = await mockWorkspace(context, state, false);
  await page.setViewportSize({ width: 1506, height: 749 });
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await login(page);
  await page.goto("/wallets");
  const row = page.locator(".wallets-table tbody tr").first();
  const buttons = row.locator(".wallet-row-actions button");
  await expect(buttons).toHaveCount(4);
  await expect(buttons.nth(0)).toHaveAttribute(
    "aria-label",
    "Сведения о кошельке Main",
  );
  await expect(buttons.nth(1)).toHaveAttribute(
    "aria-label",
    "Копировать адрес Main",
  );
  await expect(buttons.nth(2)).toHaveAttribute(
    "aria-label",
    "Приостановить торговлю Main",
  );
  await expect(buttons.nth(3)).toHaveAttribute(
    "aria-label",
    "Удалить подключение Main",
  );
  await screenshot(page, "qa/Действия кошелька.png");
  await buttons.nth(1).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(state.wallets[0].tradingWalletAddress);
  await buttons.nth(0).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Закрыть окно", exact: true })
    .click();
  await buttons.nth(2).click();
  await expect(buttons.nth(2)).toHaveAttribute(
    "aria-label",
    "Возобновить торговлю Main",
  );
  await buttons.nth(2).click();
  await expect(buttons.nth(2)).toHaveAttribute(
    "aria-label",
    "Приостановить торговлю Main",
  );
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    expect(
      await buttons.evaluateAll((items) => {
        const rectangles = items.map((item) => item.getBoundingClientRect());
        return rectangles.every(
          (rect, index) =>
            Math.abs(rect.top - rectangles[0].top) < 1 &&
            (!index || rect.left >= rectangles[index - 1].right),
        );
      }),
    ).toBe(true);
    expect(
      await page.locator(".metric-card > .info-tip").evaluateAll(
        (tips) =>
          tips.length > 0 &&
          tips.every((tip) => {
            const bounds = tip.getBoundingClientRect(),
              card = tip.parentElement!.getBoundingClientRect();
            return (
              Math.abs(bounds.top - card.top - 14) <= 2 &&
              Math.abs(card.right - bounds.right - 14) <= 2
            );
          }),
      ),
    ).toBe(true);
  }
  expect(requests.writes()).toBe(0);
});

test("static restored-access markup keeps aligned facts and equal footer controls in the real modal stylesheet", async ({
  page,
  context,
}) => {
  const state = fixture(false),
    requests = await mockWorkspace(context, state, false);
  await context.route("**/api/wallets/readiness?**", (route) =>
    route.fulfill({
      json: {
        verified: true,
        approved: true,
        deployed: true,
        walletType: 3,
        walletTypeName: "Deposit Wallet",
      },
    }),
  );
  let html: string;
  const directory = mkdtempSync(join(tmpdir(), "polydesk-access-")),
    renderedPath = join(directory, "connected.html");
  try {
    // Vitest resolves Next's client component imports for the exact same SSR
    // regression fixture. No hand-maintained HTML copy or production hook.
    execFileSync(
      process.execPath,
      [
        "node_modules/vitest/vitest.mjs",
        "run",
        "tests/wallet-setup-render.test.ts",
        "--reporter=dot",
      ],
      {
        env: { ...process.env, POLYDESK_QA_RENDER_PATH: renderedPath },
        timeout: 20000,
        stdio: "pipe",
      },
    );
    html = readFileSync(renderedPath, "utf8");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  await page.setViewportSize({ width: 1506, height: 749 });
  await login(page);
  await page.goto("/accounts");
  await page
    .getByRole("button", { name: "Настроить доступ", exact: true })
    .click();
  const dialog = page.getByRole("dialog", {
    name: "Настройка доступа",
    exact: true,
  });
  await expect(dialog.locator(".wallet-setup-heading")).toContainText(
    "Разрешения готовы",
  );
  // Only static geometry is evaluated here. No fake signer or credential is
  // restored in the app, and no test-only production state hooks are installed.
  await dialog.locator(".dialog-body").evaluate((body, markup) => {
    body.innerHTML = markup;
  }, html);
  await expect(dialog.locator(".wallet-setup-heading")).toContainText(
    "Подключён",
  );
  await expect(dialog.locator('input[type="password"]')).toHaveCount(0);
  const details = dialog.locator(".wallet-access-details");
  await expect(details).not.toHaveAttribute("open", "");
  await screenshot(page, "qa/Подключённый доступ свёрнут.png");
  await details.locator(":scope > summary").click();
  await expect(details).toHaveAttribute("open", "");
  const facts = details.locator(".wallet-access-facts");
  await expect(facts.locator("div")).toHaveCount(5);
  await expect(facts.locator("code").first()).toHaveAttribute(
    "title",
    state.wallets[0].tradingWalletAddress,
  );
  await expect(facts.locator("code").last()).toHaveAttribute(
    "title",
    state.wallets[0].signerAddress!,
  );
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    expect(
      await facts.locator("div").evaluateAll((rows) => {
        const axis = rows[0].querySelector("dd")!.getBoundingClientRect().left;
        return rows.every((row) => {
          const label = row.querySelector("dt")!.getBoundingClientRect(),
            value = row.querySelector("dd")!.getBoundingClientRect();
          return (
            label.right <= value.left &&
            Math.abs(value.left - axis) <= 1 &&
            Math.abs(
              label.top + label.height / 2 - value.top - value.height / 2,
            ) <= 2
          );
        });
      }),
    ).toBe(true);
    const buttons = dialog.locator(".wallet-access-actions button");
    await expect(buttons).toHaveText([
      "Проверить готовность",
      "Отключить автоподключение",
    ]);
    expect(
      await buttons.evaluateAll((items) => {
        const first = items[0].getBoundingClientRect(),
          last = items[1].getBoundingClientRect();
        return (
          Math.abs(first.top - last.top) <= 1 &&
          Math.abs(first.height - last.height) <= 1 &&
          last.left >= first.right
        );
      }),
    ).toBe(true);
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth + 1,
      ),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 1506, height: 749 });
  await screenshot(page, "qa/Подключённый доступ сведения.png");
  expect(requests.writes()).toBe(0);
});
