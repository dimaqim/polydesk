import { test, expect, type BrowserContext, type Page } from "@playwright/test";
import { createClient, type User } from "@supabase/supabase-js";
import crypto from "node:crypto";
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
  { auth: { persistSession: false, autoRefreshToken: false } },
);
let user: User | undefined;
let email: string, password: string;
test.beforeEach(async () => {
  email = `scale-${crypto.randomUUID()}@polydesk.invalid`;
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

function fixture(count: number): State {
  const state = seed(),
    wallet = state.wallets[0],
    market = state.markets[0];
  state.wallets = Array.from({ length: count }, (_, index) => ({
    ...wallet,
    id: `scale-wallet-${index}`,
    name:
      index === count - 1
        ? `Счёт ${index + 1} — длинное название счета`
        : `Счёт ${index + 1}`,
    tradingWalletAddress: `0x${(index + 1).toString(16).padStart(40, "0")}`,
    signerAddress: `0x${(index + 101).toString(16).padStart(40, "0")}`,
    enabled: true,
    archived: false,
    walletType: "watch" as const,
    signingMode: "none" as const,
    connectionStatus: "Watching" as const,
    cash: 100,
    realized: 0,
    balanceKnown: true,
  }));
  state.orders = [];
  state.positions = [];
  state.rules = [];
  state.funding = [];
  state.activity = [];
  state.snapshots = [];
  state.groups = [];
  state.hiddenMarkets = [];
  state.selectedWallets = state.wallets.map((wallet) => wallet.id);
  const base = {
    ...market,
    id: "scale-market-1",
    source: "polymarket" as const,
    version: "v2" as const,
    status: "Open" as const,
    acceptingOrders: true,
    category: "Киберспорт",
    eventSlug: "cs2-scale-1",
    slug: "cs2-scale-1",
    eventTitle: "Alpha 1 vs Beta 1",
    shortName: "Alpha 1 — Beta 1",
    name: "Alpha 1 vs Beta 1",
    sportsMarketType: "moneyline",
    outcomes: market.outcomes.slice(0, 2).map((outcome, index) => ({
      ...outcome,
      name: index ? "Beta 1" : "Alpha 1",
      tokenId: String(100 + index),
      price: index ? 0.4 : 0.6,
      bids: [{ price: index ? 0.39 : 0.59, quantity: 100 }],
      asks: [{ price: index ? 0.41 : 0.61, quantity: 100 }],
    })),
  };
  state.markets = [base];
  state.settings.tradeDrafts = {};
  return state;
}
async function mockWorkspace(context: BrowserContext, state: State) {
  let revision = 1,
    financialWrites = 0;
  await context.route("**/api/workspace", (route) => {
    if (route.request().method() === "POST") {
      const doc = route.request().postDataJSON().document;
      state.settings = { ...state.settings, ...doc.preferences.settings };
      state.markets = doc.markets;
      state.selectedWallets = doc.preferences.selectedWallets;
      state.hiddenMarkets = doc.preferences.hiddenMarkets;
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
  await context.route("**/api/wallets/sync", (route) =>
    route.fulfill({ status: 503, json: { error: "No financial test writes" } }),
  );
  await context.route("**/api/wallets/executions**", (route) =>
    route.fulfill({ json: { trades: [], unavailable: [] } }),
  );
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
  await context.route("**/api/trade-queues", (route) => {
    if (route.request().method() === "POST") financialWrites++;
    return route.fulfill({ json: { queues: [] } });
  });
  await context.route("**/api/wallets/transfer", (route) => {
    financialWrites++;
    return route.fulfill({
      status: 503,
      json: { error: "No financial test writes" },
    });
  });
  await context.route("**/api/market-stream?**", (route) =>
    route.fulfill({
      status: 503,
      json: { error: "Controlled quote fallback" },
    }),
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
              message.assets_ids.map((asset: string) => ({
                event_type: "book",
                asset_id: asset,
                timestamp: String(Date.now()),
                bids: [{ price: "0.59", size: "1000" }],
                asks: [{ price: "0.61", size: "1000" }],
              })),
            ),
          );
      }),
  );
  return () => financialWrites;
}
async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.locator(".page-content")).toBeVisible({ timeout: 25000 });
}
async function fitsPage(page: Page, width: number) {
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(width + 1);
}

for (const count of [5, 10, 17, 20])
  test(`${count} accounts remain selectable and readable without nested scrolling or financial writes`, async ({
    page,
    context,
  }) => {
    test.setTimeout(90000);
    const state = fixture(count),
      writes = await mockWorkspace(context, state),
      errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const inputLatencies: number[] = [];
    await page.addInitScript(() => {
      const metrics = window as typeof window & { polyDeskLayoutShift: number };
      metrics.polyDeskLayoutShift = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          const shift = entry as PerformanceEntry & {
            value: number;
            hadRecentInput: boolean;
          };
          if (!shift.hadRecentInput) metrics.polyDeskLayoutShift += shift.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    await login(page);
    const navigationStart = Date.now();
    await page.goto("/wallets");
    await expect(page.locator(".wallets-table tbody tr")).toHaveCount(count);
    const walletsReadyMs = Date.now() - navigationStart;
    const lastWallet = page.locator(".wallets-table tbody tr").last();
    await lastWallet.scrollIntoViewIfNeeded();
    await expect(lastWallet).toBeInViewport();
    expect(
      await page
        .locator(".wallet-table-slot > .table-wrap")
        .evaluate((el) => el.scrollHeight <= el.clientHeight + 2),
    ).toBe(true);
    const walletSearch = page.getByPlaceholder("Поиск по имени или адресу…");
    await walletSearch.fill(state.wallets[count - 1].name);
    await expect(page.locator(".wallets-table tbody tr")).toHaveCount(1);
    expect(
      await page
        .locator(".wallet-table-slot")
        .evaluate((el) => el.clientHeight),
    ).toBeLessThan(200);
    await walletSearch.fill("");
    await expect(page.locator(".wallets-table tbody tr")).toHaveCount(count);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const walletsLayoutShift = await page.evaluate(async () => {
      await document.fonts.ready;
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return (window as typeof window & { polyDeskLayoutShift: number })
        .polyDeskLayoutShift;
    });
    expect(walletsLayoutShift).toBeLessThan(0.1);
    for (const width of [1506, 1280, 1024]) {
      await page.setViewportSize({ width, height: 749 });
      await fitsPage(page, width);
      expect(
        await page.locator(".wallets-table tbody tr").evaluateAll((rows) =>
          rows.every((row) => {
            const cell = row.lastElementChild!.getBoundingClientRect();
            return [
              ...row.querySelectorAll(".wallet-row-actions button"),
            ].every((button) => {
              const bounds = button.getBoundingClientRect();
              return (
                bounds.left >= cell.left - 1 && bounds.right <= cell.right + 1
              );
            });
          }),
        ),
      ).toBe(true);
    }
    const search = page.locator(".wallets-panel .search-box input");
    await search.fill("длинное название");
    await expect(page.locator(".wallets-table tbody tr")).toHaveCount(1);
    await search.clear();
    await expect(page.locator(".wallets-table tbody tr")).toHaveCount(count);
    await page.goto("/trade");
    await expect(page.locator(".composer .wallet-allocation-row")).toHaveCount(
      count,
    );
    for (const width of [1506, 1280, 1024]) {
      await page.setViewportSize({ width, height: 749 });
      await fitsPage(page, width);
      const composer = page.locator(".trade-layout > .composer");
      expect(
        await page
          .locator(".composer .wallet-selection-list")
          .evaluate((el) => el.scrollHeight <= el.clientHeight + 1),
      ).toBe(true);
      await page
        .locator(".composer .wallet-allocation-row")
        .last()
        .scrollIntoViewIfNeeded();
      await expect(
        page.locator(".composer .wallet-allocation-row").last(),
      ).toBeInViewport();
      const lastChoice = page.locator(".composer").getByRole("checkbox", {
        name: `Выбрать ${state.wallets[count - 1].name}`,
        exact: true,
      });
      await expect(lastChoice).toHaveAttribute(
        "title",
        state.wallets[count - 1].name,
      );
      if (width === 1506) {
        await lastChoice.click();
        await expect(lastChoice).toHaveAttribute("aria-checked", "false");
        await lastChoice.click();
        await expect(lastChoice).toHaveAttribute("aria-checked", "true");
      }
      const last = page.getByRole("spinbutton", {
        name: `Распределение ${state.wallets[count - 1].name}`,
        exact: true,
      });
      const value = width === 1280 ? "2.5" : "1.25",
        started = Date.now();
      await last.fill(value);
      await expect(
        page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
      ).toHaveValue(value);
      inputLatencies.push(Date.now() - started);
      await page.locator(".composer-submit").scrollIntoViewIfNeeded();
      await expect(page.locator(".composer-submit")).toBeInViewport();
      expect(
        await composer.evaluate(
          (el) => el.scrollHeight <= el.clientHeight + 1 || el.scrollTop > 0,
        ),
      ).toBe(true);
    }
    await page.setViewportSize({ width: 1506, height: 749 });
    await page.locator(".composer").evaluate((el) => {
      el.scrollTop = 0;
    });
    await page.getByRole("radio", { name: "Лимитная", exact: true }).click();
    await page.getByRole("radio", { name: "По очереди", exact: true }).click();
    await expect(page.locator(".composer .wallet-allocation-row")).toHaveCount(
      count,
    );
    await page
      .getByRole("button", {
        name: `Поднять ${state.wallets[count - 1].name} в очереди`,
        exact: true,
      })
      .scrollIntoViewIfNeeded();
    await page
      .getByRole("button", {
        name: `Поднять ${state.wallets[count - 1].name} в очереди`,
        exact: true,
      })
      .click();
    await expect(
      page.locator(".composer .wallet-allocation-row").nth(count - 2),
    ).toContainText(state.wallets[count - 1].name);
    await page.screenshot({
      path: `qa/Масштаб ${count} счетов.png`,
      animations: "disabled",
    });
    expect(errors).toEqual([]);
    expect(writes()).toBe(0);
    expect(Math.max(...inputLatencies)).toBeLessThan(1500);
    console.log(
      JSON.stringify({
        accounts: count,
        walletsReadyMs,
        walletsLayoutShift,
        allocationInputLatencyMs: inputLatencies,
      }),
    );
  });

test("7 and 10 match tabs stay reachable; requests beyond 10 are blocked without losing saved markets", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const state = fixture(5),
    writes = await mockWorkspace(context, state);
  let overLimitRequests = 0;
  await context.route("**/api/markets?**", (route) => {
    const url = new URL(route.request().url()).searchParams.get("url")!,
      index = Number(url.match(/scale-(\d+)/)?.[1]);
    if (index > 10) overLimitRequests++;
    const market = {
      ...state.markets[0],
      id: `scale-market-${index}`,
      slug: `cs2-scale-${index}`,
      eventSlug: `cs2-scale-${index}`,
      eventTitle: `Alpha ${index} vs Beta ${index}`,
      shortName: `Alpha ${index} — Beta ${index}`,
      name: `Alpha ${index} vs Beta ${index}`,
    };
    return route.fulfill({
      json: { markets: [market], selectedId: market.id },
    });
  });
  await login(page);
  await page.goto("/trade");
  const tabs = page.getByRole("tablist", { name: "Открытые матчи" });
  for (let index = 2; index <= 10; index++) {
    await page
      .getByRole("button", { name: "Добавить матч", exact: true })
      .click();
    const dialog = page.getByRole("dialog", {
      name: "Добавить матч",
      exact: true,
    });
    await dialog
      .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
      .fill(`https://polymarket.com/event/cs2-scale-${index}`);
    await dialog
      .getByRole("button", { name: "Открыть рынок", exact: true })
      .click();
    await expect(dialog).toBeHidden();
    await expect(tabs.getByRole("tab")).toHaveCount(index);
    if ([7, 10].includes(index))
      await expect(tabs.getByRole("tab", { selected: true })).toBeInViewport({
        ratio: 1,
      });
    if ([7, 10].includes(index))
      for (const width of [1506, 1280, 1024]) {
        await page.setViewportSize({ width, height: 749 });
        await fitsPage(page, width);
        for (const tab of await tabs.getByRole("tab").all()) {
          await tab.click();
          await expect(tab).toHaveAttribute("aria-selected", "true");
        }
      }
  }
  const add = page.getByRole("button", { name: "Добавить матч", exact: true });
  await expect(add).toBeDisabled();
  await expect(add).toHaveAttribute("title", "Открыто 10 матчей");
  for (let index = 11; index <= 20; index++) {
    await add.dispatchEvent("click");
    await expect(
      page.getByRole("dialog", { name: "Добавить матч", exact: true }),
    ).toHaveCount(0);
  }
  expect(overLimitRequests).toBe(0);
  await expect(tabs.getByRole("tab")).toHaveCount(10);
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  await page.reload();
  await expect(tabs.getByRole("tab")).toHaveCount(10);
  expect(state.markets).toHaveLength(10);
  expect(writes()).toBe(0);
});

test("MetaMask balances follow 20-account identity changes without quote or name refresh churn", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  const state = fixture(20),
    writes = await mockWorkspace(context, state);
  let fetches = 0,
    amount = 7.25,
    hold = false;
  const releases: Array<() => void> = [];
  await context.route("**/api/wallets/metamask-balances", async (route) => {
    fetches++;
    const body = {
      wallets: state.wallets.map((wallet) => ({
        walletId: wallet.id,
        address: wallet.signerAddress,
        balances: [{ chainId: 1, network: "Ethereum", symbol: "USDC", amount }],
      })),
    };
    if (hold) await new Promise<void>((resolve) => releases.push(resolve));
    await route.fulfill({ json: body });
  });
  const refresh = async () => {
    const response = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/workspace" &&
        response.request().method() === "GET",
    );
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await response;
  };
  await login(page);
  await page.goto("/wallets");
  await expect(
    page.locator(".metamask-primary strong").filter({ hasText: /^7,25 USDC$/ }),
  ).toHaveCount(20);
  await page.waitForTimeout(150); // Observe the settled initial effect before the negative no-churn assertion.
  const initial = fetches;
  state.wallets[0].name = "Переименованный счёт";
  state.wallets[0].cash = 200;
  state.markets[0].outcomes[0].price = 0.55;
  await refresh();
  const renamed = page
    .locator(".wallets-table tbody tr")
    .filter({ hasText: "Переименованный счёт" });
  await expect(renamed).toHaveCount(1);
  await page.waitForTimeout(150);
  expect(fetches).toBe(initial);
  // Hold the new owner's response to ensure a previous owner's amount is not flashed.
  hold = true;
  amount = 8.5;
  state.wallets[0].signerAddress = "0x9999999999999999999999999999999999999999";
  try {
    await refresh();
    await expect.poll(() => fetches).toBe(initial + 1);
    await expect(renamed.locator(".metamask-primary strong")).not.toHaveText(
      "7,25 USDC",
    );
  } finally {
    hold = false;
    for (const release of releases.splice(0)) release();
  }
  await expect(renamed.locator(".metamask-primary strong")).toHaveText(
    "8,5 USDC",
  );
  const removed = state.wallets.shift()!;
  state.selectedWallets = state.selectedWallets.filter(
    (id) => id !== removed.id,
  );
  amount = 9.75;
  await refresh();
  await expect(page.locator(".wallets-table tbody tr")).toHaveCount(19);
  await expect(renamed).toHaveCount(0);
  await expect.poll(() => fetches).toBe(initial + 2);
  await expect(
    page.locator(".metamask-primary strong").filter({ hasText: /^9,75 USDC$/ }),
  ).toHaveCount(19);
  const added = {
    ...state.wallets[0],
    id: "added-owner",
    name: "Добавленный счёт",
    tradingWalletAddress: "0x8888888888888888888888888888888888888888",
    signerAddress: "0x7777777777777777777777777777777777777777",
  };
  state.wallets.push(added);
  state.selectedWallets.push(added.id);
  amount = 10.25;
  await refresh();
  await expect(page.locator(".wallets-table tbody tr")).toHaveCount(20);
  await expect.poll(() => fetches).toBe(initial + 3);
  await expect(
    page
      .locator(".wallets-table tbody tr")
      .filter({ hasText: added.name })
      .locator(".metamask-primary strong"),
  ).toHaveText("10,25 USDC");
  expect(writes()).toBe(0);
});

test("overview filters and copies both charts without clipping on desktop", async ({
  page,
  context,
}) => {
  await mockWorkspace(context, fixture(20));
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await context.route("**/api/wallets/executions**", (route) => {
    const url = new URL(route.request().url());
    if (route.request().method() === "POST")
      return route.fulfill({ json: { changed: false, unavailable: [] } });
    if (!url.searchParams.has("from"))
      return route.fulfill({ json: { trades: [] } });
    return route.fulfill({
      json: {
        rows: [
          {
            bucket: `${url.searchParams.get("from")}T00:00`,
            sport: "cs2",
            side: "BUY",
            executions: 2,
            turnover: 31.5,
          },
          ...(!url.searchParams.has("sport")
            ? [
                {
                  bucket: `${url.searchParams.get("to")}T00:00`,
                  sport: "dota",
                  side: "SELL",
                  executions: 1,
                  turnover: 9,
                },
              ]
            : []),
        ],
        importing: false,
        limited: false,
      },
    });
  });
  await login(page);
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Статистика торговли" }),
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "Динамика исполнений" }),
  ).toBeVisible();
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    await fitsPage(page, width);
    expect(
      await page
        .locator(".statistic-card")
        .evaluateAll((cards) =>
          cards.every((c) => c.scrollWidth <= c.clientWidth + 1),
        ),
    ).toBe(true);
  }
  await page.getByRole("combobox", { name: "Вид спорта" }).click();
  await page.getByRole("option", { name: "Counter-Strike" }).click();
  await expect(
    page.getByText("31,50 $", { exact: true }).first(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Все кошельки", exact: true }).click();
  const walletDialog = page.getByRole("dialog", {
    name: "Кошелёк для статистики",
  });
  await walletDialog.getByRole("textbox").fill("20");
  await walletDialog.getByRole("button", { name: /Счёт 20/ }).click();
  await expect(
    page.getByRole("button", { name: /Кошелёк Счёт 20/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Вчера", exact: true }).click();
  await page.getByRole("button", { name: "Исполнения", exact: true }).click();
  await expect(page.getByText("Исполнения по часам")).toBeVisible();
  for (const chart of ["Динамика", "Виды спорта"]) {
    const card = page
      .locator(".statistic-card")
      .filter({ has: page.getByRole("heading", { name: chart, exact: true }) });
    await card
      .getByRole("button", { name: `Копировать график «${chart}»` })
      .click();
    await expect(card.getByRole("status")).toHaveText("Скопировано");
    const image = await page.evaluate(async () => {
      const [item] = await navigator.clipboard.read();
      const blob = await item.getType("image/png");
      const bitmap = await createImageBitmap(blob);
      const result = {
        width: bitmap.width,
        height: bitmap.height,
        bytes: blob.size,
      };
      bitmap.close();
      return result;
    });
    expect(image).toEqual({
      width: 2400,
      height: 1290,
      bytes: expect.any(Number),
    });
    expect(image.bytes).toBeGreaterThan(15000);
  }
  await page.setViewportSize({ width: 1506, height: 749 });
  await page.screenshot({
    path: "qa/overview-statistics.png",
    animations: "disabled",
  });
});
