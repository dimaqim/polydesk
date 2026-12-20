import { test, expect } from "@playwright/test";
import { createClient, type User } from "@supabase/supabase-js";
import crypto from "node:crypto";
import { seed as uiFixture } from "../tests/fixtures/workspace";
import AxeBuilder from "@axe-core/playwright";
import { ownerWallets } from "../src/domain/wallet-identity";
import { workspaceFromCloud, workspaceDocument } from "../src/domain/cloud";
process.loadEnvFile(".env.local");
if (
  new URL(process.env.NEXT_PUBLIC_SUPABASE_URL!).hostname !==
  "azxsczwrsiqzoznraqfc.supabase.co"
)
  throw Error("Unexpected test Supabase project");
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SECRET_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
let user: User | undefined;
let email: string, password: string;
test.beforeEach(async () => {
  email = `browser-${crypto.randomUUID()}@polydesk.invalid`;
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
async function login(
  page: import("@playwright/test").Page,
  mail = email,
  pass = password,
) {
  await page.goto("/login");
  await page.getByLabel("Электронная почта", { exact: true }).fill(mail);
  await page.getByLabel("Пароль", { exact: true }).fill(pass);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(page.locator(".page-content")).toBeVisible({ timeout: 25000 });
}

async function settleEntrance(page: import("@playwright/test").Page) {
  await page.locator(".page-content").evaluate(async (root) => {
    await Promise.all(
      root
        .getAnimations({ subtree: true })
        .filter(
          (animation) => animation.effect?.getTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished.catch(() => {})),
    );
  });
}

async function expectRenderedProductFonts(
  page: import("@playwright/test").Page,
  selectors: string[],
  families = ["Onest"],
) {
  if (selectors.some((selector) => selector.startsWith(".desktop-nav")))
    await page.locator(".desktop-nav a").first().hover();
  await page.evaluate(() => document.fonts.ready);
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send("DOM.enable");
    await cdp.send("CSS.enable");
    const { root } = await cdp.send("DOM.getDocument");
    for (const selector of selectors) {
      const { nodeId } = await cdp.send("DOM.querySelector", {
        nodeId: root.nodeId,
        selector,
      });
      expect(nodeId, selector).toBeGreaterThan(0);
      const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", {
        nodeId,
      });
      expect(fonts.length, selector).toBeGreaterThan(0);
      expect(
        fonts.every(
          (font) =>
            font.isCustomFont &&
            families.some((family) => font.familyName.startsWith(family)),
        ),
        JSON.stringify({ selector, fonts }),
      ).toBe(true);
    }
  } finally {
    await cdp.detach();
  }
}

test("Russian headings, labels and buttons render self-hosted Onest without Arial fallback", async ({
  page,
}) => {
  await page.goto("/login");
  await expectRenderedProductFonts(page, [
    "h1",
    "label",
    "button[type=submit]",
  ]);
});

test("private routes require a real verified session", async ({
  page,
  request,
}) => {
  await page.goto("/wallets");
  await expect(page).toHaveURL(/\/login/);
  for (const route of [
    "/api/bridge",
    "/api/bridge/assets",
    "/api/wallets/readiness?walletId=missing",
    "/api/trade-queues",
    "/api/wallets/discover?owner=0x1111111111111111111111111111111111111111",
  ])
    expect((await request.get(route)).status()).toBe(401);
  const response = await request.get("/api/workspace");
  expect(response.status()).toBe(401);
  expect(
    (await request.get("/api/market-stream?marketId=unknown")).status(),
  ).toBe(401);
  const result = await request.post("/api/workspace", {
    data: { document: {}, revision: 0 },
    headers: { origin: "https://attacker.invalid" },
  });
  expect([401, 403]).toContain(result.status());
});

test("empty accounts render the selected light kit with either saved theme without seeded funds or browser errors", async ({
  page,
}) => {
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await login(page);
  for (const theme of ["dark", "light"]) {
    await page.evaluate((theme) => {
      localStorage.setItem("theme", theme);
    }, theme);
    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await expect(page.locator("html")).toHaveAttribute(
      "data-ui-kit",
      "precise",
    );
    for (const width of process.env.DESKTOP_ONLY === "1"
      ? [1512, 1280, 1024]
      : [1512, 1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 827 });
      for (const section of [
        "",
        "wallets",
        "accounts",
        "trade",
        "orders",
        "positions",
        "funding",
        "activity",
      ]) {
        await page.goto(`/${section}`);
        await expect(page.locator(".page-content")).toBeVisible();
        await expect(page.locator(".topbar .theme-sun")).toHaveCount(0);
        await expect(page.locator(".page-header")).toHaveCount(0);
        if (width >= 1024)
          await expect(page.locator(".desktop-nav a > svg")).toHaveCount(6);
        if (section === "accounts") {
          if (width >= 768) {
            for (const href of ["/funding", "/accounts"])
              await expect(
                page.locator(`.desktop-nav a[href="${href}"]`),
              ).toBeVisible();
          } else {
            for (const href of ["/funding"])
              await expect(
                page.locator(`.mobile-nav a[href="${href}"]`),
              ).toBeVisible();
            await page
              .locator(".mobile-nav")
              .getByRole("button", { name: "Ещё", exact: true })
              .click();
            await expect(
              page
                .getByRole("link", { name: "Схема счетов", exact: true })
                .filter({ visible: true }),
            ).toBeVisible();
            await page.keyboard.press("Escape");
          }
        }
        if (section === "")
          await expect(page.locator(".performance-canvas")).toHaveCount(0);
        if (section === "positions") {
          for (const name of [
            /^Заявки/,
            /^Купленные доли/,
            /^Исполненные покупки и продажи/,
          ]) {
            await page.getByRole("tab", { name }).click();
            const empty = page.locator(
              ".deal-table-scroll[data-state='active'] .deals-empty",
            );
            await expect(empty).toBeVisible();
            await expect(empty.locator("svg")).toHaveCount(1);
            await expect(empty.getByRole("link")).toHaveCount(0);
            expect(
              await empty.evaluate((el) => {
                const parent = el.getBoundingClientRect(),
                  text = el.querySelector("p")!.getBoundingClientRect();
                return (
                  Math.abs(
                    (text.left + text.right - parent.left - parent.right) / 2,
                  ) < 2
                );
              }),
            ).toBe(true);
          }
          if (theme === "light" && width === 1512)
            await page.screenshot({
              path: "qa/Пустые сделки.png",
              animations: "disabled",
            });
        }
        if (section === "wallets" && width === 1512) {
          await expect(
            page.getByRole("button", { name: "Удалённые", exact: true }),
          ).toHaveCount(0);
          await expect(
            page.getByRole("button", { name: "Добавить кошелёк", exact: true }),
          ).toBeVisible();
        }
        if (section === "funding" && width === 1512) {
          const help = page.getByRole("button", {
            name: "Как работает перевод",
            exact: true,
          });
          await help.hover();
          await expect(page.getByRole("tooltip")).toBeVisible();
          const placement = await help.evaluate((el) => {
            const anchor = el.getBoundingClientRect();
            const tip = document
              .querySelector('[role="tooltip"]')!
              .getBoundingClientRect();
            return {
              gap: Math.min(
                Math.abs(tip.top - anchor.bottom),
                Math.abs(anchor.top - tip.bottom),
              ),
              top: tip.top,
              bottom: tip.bottom,
              height: innerHeight,
            };
          });
          expect(placement.gap).toBeLessThanOrEqual(9);
          expect(placement.top).toBeGreaterThanOrEqual(11);
          expect(placement.bottom).toBeLessThanOrEqual(placement.height - 11);
          await help.focus();
          await page.keyboard.press("Escape");
          await expect(page.getByRole("tooltip")).toHaveCount(0);
          await help.press("Enter");
          await expect(page.getByRole("tooltip")).toBeVisible();
          await page.keyboard.press("Escape");
          await expect(page.getByRole("tooltip")).toHaveCount(0);
        }
        if (width === 1512)
          await expectRenderedProductFonts(
            page,
            section === "trade"
              ? [".empty-trade-panel h2"]
              : [".desktop-nav a .nav-label"],
          );
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width + 1);
        const raw = await (await page.request.get("/api/workspace")).json();
        expect(raw.wallets).toHaveLength(0);
        expect(raw.markets).toHaveLength(0);
        expect(raw.orders).toHaveLength(0);
        expect(raw.positions).toHaveLength(0);
        if ([1512, 390].includes(width)) {
          await page.screenshot({
            path: `qa/cloud-${section || "overview"}-${theme}-${width}.png`,
            fullPage: true,
          });
          await settleEntrance(page);
          const audit = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
            .analyze();
          expect(
            audit.violations.map((v) => ({
              id: v.id,
              nodes: v.nodes.map((n) => n.target),
            })),
          ).toEqual([]);
        }
      }
    }
  }
  expect(errors).toEqual([]);
});

test("wallet metadata is saved to Supabase, received in another tab, and cannot forge a balance", async ({
  page,
  context,
  browser,
}) => {
  test.setTimeout(60000);
  // Prove delivery through Realtime rather than the version-poll fallback.
  await context.route("**/api/workspace?version=1", (route) =>
    route.fulfill({ status: 204 }),
  );
  await login(page);
  await page.goto("/wallets");
  await page
    .getByRole("button", { name: "Добавить кошелёк", exact: true })
    .click();
  await page
    .getByLabel("Адрес кошелька Polymarket", { exact: true })
    .fill("0x0000000000000000000000000000000000000001");
  await page
    .getByRole("button", { name: "Добавить для просмотра", exact: true })
    .click();
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
    { timeout: 20000 },
  );
  const second = await context.newPage();
  await second.goto("/wallets");
  await expect(second.locator(".wallet-cell").first()).toBeVisible();
  const raw = await (await page.request.get("/api/workspace")).json();
  expect(raw.wallets).toHaveLength(1);
  expect(raw.wallets[0].walletType).toBe("watch");
  const parsed = workspaceFromCloud(raw);
  parsed.data.wallets[0].name = "Мой кошелёк";
  parsed.data.wallets[0].cash = 999999999;
  parsed.data.settings.tradeDrafts = {
    view: {
      updatedAt: Date.now(),
      eventTabs: ["cs2-account-test", "dota2-account-test"],
      marketId: "remembered",
      tabMarketIds: { "cs2-account-test": "remembered" },
    },
  };
  const origin = new URL(page.url()).origin;
  const saved = await page.request.post("/api/workspace", {
    headers: { origin },
    data: {
      document: workspaceDocument(parsed.data),
      revision: parsed.revision,
    },
  });
  expect(saved.ok()).toBe(true);
  await expect(
    second.getByRole("button", { name: /Мой кошелёк/ }).first(),
  ).toBeVisible({ timeout: 20000 });
  const fresh = await (await page.request.get("/api/workspace")).json();
  expect(fresh.wallets[0].cash).not.toBe(999999999);
  await second.close();
  const otherDevice = await browser.newContext({
    baseURL: new URL(page.url()).origin,
  });
  try {
    const otherPage = await otherDevice.newPage();
    await login(otherPage);
    expect(
      await otherPage.evaluate(
        () => !!(window as unknown as { ethereum?: unknown }).ethereum,
      ),
    ).toBe(false);
    const restored = await (
      await otherPage.request.get("/api/workspace")
    ).json();
    expect(restored.preferences.settings.tradeDrafts.view.eventTabs).toEqual([
      "cs2-account-test",
      "dota2-account-test",
    ]);
    expect(restored.wallets[0].name).toBe("Мой кошелёк");
    expect(restored.wallets[0].cash).not.toBe(999999999);
  } finally {
    await otherDevice.close();
  }
});

test("a public Polymarket event loads and its real watchlist survives reload", async ({
  page,
}) => {
  test.skip(
    process.env.LIVE_MARKET_TEST !== "1",
    "Real upstream test is enabled explicitly with LIVE_MARKET_TEST=1; no mocked markets are injected.",
  );
  test.setTimeout(90000);
  await login(page);
  await page.goto("/trade");
  const link =
    "https://polymarket.com/ru/esports/cs2/cct-europe/cs2-maybe-lt-2026-11-28";
  await page
    .getByRole("button", { name: "Добавить матч", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
    .fill(link);
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(page.locator(".catalog-row").first()).toBeVisible({
    timeout: 45000,
  });
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
    { timeout: 20000 },
  );
  await page.reload();
  await expect(page.locator(".catalog-row").first()).toBeVisible();
  const raw = await (await page.request.get("/api/workspace")).json();
  expect(raw.markets.length).toBeGreaterThan(0);
  expect(
    raw.markets.every((m: { source: string }) => m.source === "polymarket"),
  ).toBe(true);
  expect(raw.wallets).toHaveLength(0);
});

test("MetaMask permission can be retried without trading authentication or wallet deployment", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const calls: string[] = [];
    Object.assign(window, { walletPermissionCalls: calls });
    const provider = {
      request: async ({ method }: { method: string }) => {
        calls.push(method);
        if (calls.length === 1) throw { code: 4001 };
        if (method === "eth_requestAccounts" || method === "eth_accounts")
          return ["0x1111111111111111111111111111111111111111"];
        throw Error("Unexpected wallet operation: " + method);
      },
    };
    window.addEventListener("eip6963:requestProvider", () =>
      window.dispatchEvent(
        new CustomEvent("eip6963:announceProvider", {
          detail: { info: { rdns: "io.metamask" }, provider },
        }),
      ),
    );
  });
  await login(page);
  await page.goto("/wallets");
  await page
    .getByRole("button", { name: "Добавить кошелёк", exact: true })
    .click();
  await page.getByLabel("Название счёта", { exact: true }).fill("Боба");
  await page
    .getByLabel("Адрес кошелька Polymarket", { exact: true })
    .fill(
      ownerWallets("0x1111111111111111111111111111111111111111")[0].address,
    );
  await page
    .getByRole("button", { name: "Подключить MetaMask", exact: true })
    .click();
  await expect(
    page.getByText(
      "Подключение отменено в MetaMask. Вы можете попробовать ещё раз.",
      { exact: true },
    ),
  ).toBeVisible();
  await page
    .getByRole("button", { name: "Подключить MetaMask", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  const raw = await (await page.request.get("/api/workspace")).json();
  expect(raw.wallets).toHaveLength(1);
  expect(raw.wallets[0]).toMatchObject({
    walletType: "injected",
    signerAddress: "0x1111111111111111111111111111111111111111",
  });
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { walletPermissionCalls: string[] })
          .walletPermissionCalls,
    ),
  ).toEqual(["eth_requestAccounts", "eth_requestAccounts", "eth_accounts"]);
});

test("wallet connections can be removed, retained in history, restored and separated from Main", async ({
  page,
}) => {
  // A fixed public address can acquire real upstream positions and legitimately
  // fail the archive safety gate. This test needs an unused watch-only address.
  const watchAddress = `0x${crypto.randomBytes(20).toString("hex")}`;
  await login(page);
  await page.goto("/wallets");
  await page
    .getByRole("button", { name: "Добавить кошелёк", exact: true })
    .click();
  await page
    .getByRole("radio", { name: "Main (источник USDC)", exact: true })
    .click();
  await expect(
    page.getByRole("link", { name: "Перейти к подключению Main", exact: true }),
  ).toHaveAttribute("href", "/funding");
  await expect(
    page.getByRole("button", {
      name: "Найти мой счёт Polymarket",
      exact: true,
    }),
  ).toHaveCount(0);
  await page
    .getByRole("radio", { name: "Аккаунт Polymarket", exact: true })
    .click();
  await page.getByLabel("Название счёта", { exact: true }).fill("Боба");
  await page
    .getByLabel("Адрес кошелька Polymarket", { exact: true })
    .fill(watchAddress);
  await page
    .getByRole("button", { name: "Добавить для просмотра", exact: true })
    .click();
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  await page
    .getByRole("button", { name: "Удалить подключение Боба", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText(
    "Средства, аккаунты Polymarket и история останутся",
  );
  await settleEntrance(page);
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    audit.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
  ).toEqual([]);
  await page.getByRole("button", { name: "Отмена", exact: true }).click();
  await expect(page.locator(".wallet-cell")).toHaveCount(1);
  await page
    .getByRole("button", { name: "Удалить подключение Боба", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Удалить подключения", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".wallet-cell")).toHaveCount(0);
  const removed = await (await page.request.get("/api/workspace")).json();
  expect(removed.wallets).toHaveLength(1);
  expect(removed.wallets[0].archived).toBe(true);
  expect(removed.preferences.selectedWallets).toEqual([]);
  expect(
    removed.activity.some((a: { type: string }) => a.type === "Wallet Removed"),
  ).toBe(true);
  await page.reload();
  await expect(page.locator(".wallet-cell")).toHaveCount(0);
  await page
    .getByRole("button", { name: "Добавить кошелёк", exact: true })
    .click();
  await page.getByLabel("Название счёта", { exact: true }).fill("Боба");
  await page
    .getByLabel("Адрес кошелька Polymarket", { exact: true })
    .fill(watchAddress);
  await page
    .getByRole("button", { name: "Добавить для просмотра", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".wallet-cell")).toHaveCount(1);
  const restored = await (await page.request.get("/api/workspace")).json();
  expect(restored.wallets[0].archived).toBe(false);
  expect(restored.wallets[0].enabled).toBe(false);
});

test("saved Main restores fresh balances without MetaMask and survives RPC failure", async ({
  page,
}) => {
  const main = "0x1111111111111111111111111111111111111111";
  const polygonToken = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";
  const ethereumToken = "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48";
  await page.addInitScript(() => {
    Object.assign(window, {
      walletPromptCount: 0,
      ethereum: {
        isMetaMask: true,
        request: async () => {
          (window as unknown as { walletPromptCount: number })
            .walletPromptCount++;
          throw Error("No wallet prompts are allowed in this test");
        },
        on: () => {},
        removeListener: () => {},
      },
    });
  });
  await login(page);
  const raw = await (await page.request.get("/api/workspace")).json();
  const parsed = workspaceFromCloud(raw);
  parsed.data.settings.fundingSource = {
    address: main,
    chainId: 137,
    token: polygonToken,
  };
  expect(
    (
      await page.request.post("/api/workspace", {
        headers: { origin: new URL(page.url()).origin },
        data: {
          document: workspaceDocument(parsed.data),
          revision: parsed.revision,
        },
      })
    ).ok(),
  ).toBe(true);
  let failed = false;
  await page.route("**/api/wallets/source?**", async (route) => {
    const query = new URL(route.request().url()).searchParams;
    if (failed)
      return route.fulfill({
        status: 502,
        json: { error: "RPC временно недоступен" },
      });
    const ethereum = query.get("chainId") === "1";
    // Browser-only response fixture: no balances written to the workspace.
    return route.fulfill({
      json: {
        address: query.get("address"),
        chainId: ethereum ? 1 : 137,
        token: query.get("token"),
        balance: ethereum ? 2 : 7,
        nativeBalance: "0.01",
        nativeSymbol: ethereum ? "ETH" : "POL",
        symbol: ethereum ? "USDC" : "USDC.e",
      },
    });
  });
  await page.goto("/funding");
  const asset = page.getByRole("combobox", {
    name: "Токен и сеть на Main",
    exact: true,
  });
  const refresh = page.getByRole("button", {
    name: "Обновить баланс Main",
    exact: true,
  });
  await expect(asset).toContainText("USDC.e (Polygon)");
  await expect(refresh).toBeEnabled();
  await expect(page.locator(".funding-main-note")).toContainText("0x1111…1111");
  await asset.click();
  await page
    .getByRole("option", { name: "USDC (Ethereum)", exact: true })
    .click();
  await expect(refresh).toBeEnabled();
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  const stored = await (await page.request.get("/api/workspace")).json();
  expect(stored.preferences.settings.fundingSource).toEqual({
    address: main,
    chainId: 1,
    token: ethereumToken,
  });
  expect(Object.keys(stored.preferences.settings.fundingSource).sort()).toEqual(
    ["address", "chainId", "token"],
  );
  await page.reload();
  await expect(asset).toContainText("USDC (Ethereum)");
  await expect(refresh).toBeEnabled();
  failed = true;
  await page.reload();
  await expect(
    page.getByText("RPC временно недоступен", { exact: true }),
  ).toBeVisible();
  await expect(refresh).toBeEnabled();
  await expect(
    page.getByRole("button", { name: "Выбрать Main в MetaMask", exact: true }),
  ).toHaveCount(0);
  expect(
    await page.evaluate(
      () =>
        (window as unknown as { walletPromptCount: number }).walletPromptCount,
    ),
  ).toBe(0);
  await page.goto("/accounts");
  await expect(page.locator(".account-map-card")).toContainText(main);
  for (const width of process.env.DESKTOP_ONLY === "1"
    ? [1512, 1280, 1024]
    : [1512, 1024, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 827 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  }
  await page.screenshot({
    path: "qa/account-map-saved-main-mobile.png",
    fullPage: true,
  });
});

test("funding distinguishes USDC.e from native USDC and resets withdrawal to native USDC", async ({
  page,
}) => {
  await login(page);
  await page.goto("/funding");
  const asset = page.getByRole("combobox", {
    name: "Токен и сеть на Main",
    exact: true,
  });
  await asset.click();
  await page
    .getByRole("option", { name: "USDC.e (Polygon)", exact: true })
    .click();
  await expect(asset).toContainText("USDC.e (Polygon)");
  await expect(
    page.getByText("Общая сумма пополнения USDC.e", { exact: true }),
  ).toBeVisible();
  for (const width of process.env.DESKTOP_ONLY === "1"
    ? [1512, 1280, 1024]
    : [1512, 768, 390]) {
    await page.setViewportSize({ width, height: 827 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  }
  const fundingAmount = page.getByRole("spinbutton", {
    name: "Общая сумма пополнения USDC.e",
    exact: true,
  });
  await expect(fundingAmount).toHaveValue("0");
  await fundingAmount.fill("2.35");
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: /^Общая сумма пополнения/ }),
  ).toHaveValue("2.35");
  await settleEntrance(page);
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    audit.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  ).toEqual([]);
  await page.getByRole("button", { name: /^Вывод/ }).click();
  const destination = page.getByRole("combobox", {
    name: "Сеть получения USDC на Main",
    exact: true,
  });
  await expect(destination).toContainText("USDC (Polygon)");
  await destination.click();
  await expect(
    page.getByRole("option", { name: "USDC.e (Polygon)", exact: true }),
  ).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("multi-account discovery does not assume that the first permitted MetaMask account owns the trading wallet", async ({
  page,
}) => {
  const main = "0x1111111111111111111111111111111111111111",
    boba = "0x2222222222222222222222222222222222222222";
  const trading = ownerWallets(boba)[0].address;
  await page.addInitScript(
    ({ main, boba }) => {
      const provider = {
        request: async ({ method }: { method: string }) =>
          method === "wallet_requestPermissions" ? [] : [main, boba],
      };
      window.addEventListener("eip6963:requestProvider", () =>
        window.dispatchEvent(
          new CustomEvent("eip6963:announceProvider", {
            detail: { info: { rdns: "io.metamask" }, provider },
          }),
        ),
      );
    },
    { main, boba },
  );
  const discovered: string[] = [];
  await page.route("**/api/wallets/discover?**", (route) => {
    const owner = new URL(route.request().url()).searchParams.get("owner")!;
    discovered.push(owner);
    return route.fulfill({
      json: {
        owner,
        accounts:
          owner === boba ? [{ address: trading, type: "Deposit Wallet" }] : [],
      },
    });
  });
  await login(page);
  await page.goto("/wallets");
  await page
    .getByRole("button", { name: "Добавить кошелёк", exact: true })
    .click();
  await page.getByLabel("Название счёта", { exact: true }).fill("Боба");
  await page
    .getByRole("button", { name: "Найти мой счёт Polymarket", exact: true })
    .click();
  await expect(
    page.getByRole("combobox", { name: "Владелец MetaMask", exact: true }),
  ).toBeVisible();
  expect(discovered).toEqual([]);
  await page
    .getByRole("combobox", { name: "Владелец MetaMask", exact: true })
    .click();
  await page.getByRole("option", { name: boba, exact: true }).click();
  await expect(
    page.getByLabel("Адрес кошелька Polymarket", { exact: true }),
  ).toHaveValue(trading);
  expect(discovered).toEqual([boba]);
  await page
    .getByRole("button", { name: "Подключить MetaMask", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  const raw = await (await page.request.get("/api/workspace")).json();
  expect(raw.wallets[0]).toMatchObject({
    name: "Боба",
    signerAddress: boba,
    tradingWalletAddress: trading,
  });
});

test("trade separates real events, exposes inline choices and keeps the layout readable", async ({
  page,
}) => {
  test.skip(
    process.env.LIVE_MARKET_TEST !== "1",
    "Uses real production event metadata.",
  );
  test.setTimeout(120000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page);
  await page.goto("/trade");
  for (const slug of ["cs2-maybe-lt-2026-11-28", "cs2-mouzn-hon1-2026-11-28"]) {
    await page
      .getByRole("button", { name: "Добавить матч", exact: true })
      .click();
    await page
      .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
      .fill(`https://polymarket.com/ru/esports/cs2/cct-europe/${slug}`);
    await page
      .getByRole("button", { name: "Открыть рынок", exact: true })
      .click();
    await expect(page.locator(".catalog-event")).toHaveCount(
      slug.includes("maybe") ? 1 : 2,
    );
  }
  const current = page.locator(".catalog-event.current-event");
  await expect(current.locator(".catalog-event-toggle")).toHaveAttribute(
    "aria-expanded",
    "true",
  );
  await expect(
    current.getByRole("button", { name: "Форы", exact: true }),
  ).toHaveCount(0);
  await expect(
    current.getByRole("button", { name: "Тоталы", exact: true }),
  ).toHaveCount(0);
  expect(
    (
      await current.locator(".catalog-market-text strong").allTextContents()
    ).every((name) => /^Победитель матча|^Карта \d+: Победитель/.test(name)),
  ).toBe(true);
  await expect(current.locator(".catalog-categories")).toHaveCount(0);
  expect(
    (
      await current.locator(".catalog-market-text strong").allTextContents()
    ).some((name) => name.startsWith("Карта")),
  ).toBe(true);
  const composer = page.locator(".trade-layout > .composer");
  for (const label of ["Исход", "Тип заявки"])
    await expect(
      composer.getByRole("radiogroup", { name: label, exact: true }),
    ).toBeVisible();
  await expect(
    composer.getByRole("radiogroup", { name: "Срок действия", exact: true }),
  ).toBeVisible();
  await expect(
    composer.getByRole("radiogroup", { name: "Распределение", exact: true }),
  ).toBeVisible();
  await composer.getByRole("radio", { name: "Продажа", exact: true }).click();
  await expect(
    composer.getByRole("radio", { name: "Продажа", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await composer.getByRole("radio", { name: "Лимитная", exact: true }).click();
  await expect(
    composer.getByRole("spinbutton", { name: "Лимитная цена", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".comparison-canvas, .order-book")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Управление сделками", exact: true }),
  ).toBeVisible();
  await composer
    .getByRole("radio", { name: "Лимитная", exact: true })
    .press("ArrowLeft");
  await expect(
    composer.getByRole("radio", { name: "Рыночная", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  await current
    .getByRole("button", { name: /^Удалить рынок / })
    .first()
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Отмена", exact: true })
    .click();
  for (const theme of ["dark", "light"]) {
    await page.evaluate((theme) => localStorage.setItem("theme", theme), theme);
    await page.reload();
    await expect(page.locator(".catalog-event")).toHaveCount(2);
    for (const width of process.env.DESKTOP_ONLY === "1"
      ? [1512, 1280, 1024]
      : [1512, 1280, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 827 });
      await page.screenshot({
        path: `qa/trade-events-${theme}-${width}.png`,
        fullPage: false,
        animations: "disabled",
      });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth),
      ).toBeLessThanOrEqual(width + 1);
    }
    await page.setViewportSize({ width: 1512, height: 827 });
    // Resizing from mobile remounts the desktop entry panel after the resize event.
    // Wait for it before measuring contrast of its animated entry values.
    await expect(page.locator(".trade-layout > .composer")).toBeVisible();
    await page.waitForFunction(
      () =>
        document
          .getAnimations()
          .every((animation) => animation.playState !== "running"),
      undefined,
      { timeout: 5000 },
    );
    await settleEntrance(page);
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      audit.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
  }
  expect(errors).toEqual([]);
});

test("live server fallback streams real books without resetting the order draft", async ({
  page,
}) => {
  test.skip(
    process.env.LIVE_MARKET_TEST !== "1",
    "Requires the real production upstream; no quote fixtures.",
  );
  test.setTimeout(180000);
  await page.routeWebSocket(
    "wss://ws-subscriptions-clob.polymarket.com/**",
    (socket) => socket.close(),
  );
  await page.addInitScript(() => {
    const Original = window.EventSource;
    Object.assign(window, {
      receivedQuoteFrames: 0,
      EventSource: class extends Original {
        constructor(url: string | URL, options?: EventSourceInit) {
          super(url, options);
          this.addEventListener("message", () => {
            const target = window as unknown as { receivedQuoteFrames: number };
            target.receivedQuoteFrames++;
          });
        }
      },
    });
  });
  await login(page);
  await page.goto("/wallets");
  await page
    .getByRole("button", { name: "Добавить кошелёк", exact: true })
    .click();
  await page
    .getByLabel("Адрес кошелька Polymarket", { exact: true })
    .fill("0x0000000000000000000000000000000000000001");
  await page
    .getByRole("button", { name: "Добавить для просмотра", exact: true })
    .click();
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  await page.goto("/trade");
  const timestamp = Math.floor(Date.now() / 300000) * 300;
  await page
    .getByRole("button", { name: "Добавить матч", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
    .fill(`https://polymarket.com/event/btc-updown-5m-${timestamp}`);
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(page.locator(".catalog-row").first()).toBeVisible();
  await page
    .getByRole("radiogroup", { name: "Тип заявки", exact: true })
    .getByRole("radio", { name: "Лимитная", exact: true })
    .click();
  const amount = page.getByRole("spinbutton", {
    name: "Сумма сделки",
    exact: true,
  });
  const price = page.getByRole("spinbutton", {
    name: "Лимитная цена",
    exact: true,
  });
  await expect(amount).toHaveValue("0");
  await amount.fill("27.35");
  await price.fill("0.43");
  const chosen = await page
    .locator(".wallet-choice[aria-checked='true']")
    .count();
  expect(chosen).toBe(1);
  await expect(page.locator("[data-feed-status]")).toHaveAttribute(
    "data-feed-status",
    "live",
    { timeout: 25000 },
  );
  await expect
    .poll(
      () =>
        page.evaluate(
          () =>
            (window as unknown as { receivedQuoteFrames: number })
              .receivedQuoteFrames,
        ),
      { timeout: 15000 },
    )
    .toBeGreaterThan(2);
  await expect(amount).toHaveValue("27.35");
  await expect(price).toHaveValue("0.43");
  await expect(page.locator(".wallet-choice[aria-checked='true']")).toHaveCount(
    chosen,
  );
  await expect(page.locator(".order-book")).toHaveCount(0);
  await expect(
    page.getByRole("region", { name: "Управление сделками", exact: true }),
  ).toBeVisible();
});

test("logout clears the previous workspace before a different account signs in", async ({
  page,
}) => {
  await login(page);
  const response = await page.request.get("/api/workspace");
  const a = await response.json();
  await page
    .getByRole("button", { name: "Выйти из аккаунта", exact: true })
    .click();
  await expect(page).toHaveURL(/\/login/);
  const otherEmail = `browser-${crypto.randomUUID()}@polydesk.invalid`,
    otherPassword = crypto.randomBytes(24).toString("base64url");
  const created = await admin.auth.admin.createUser({
    email: otherEmail,
    password: otherPassword,
    email_confirm: true,
  });
  expect(created.error).toBeNull();
  try {
    await login(page, otherEmail, otherPassword);
    const b = await (await page.request.get("/api/workspace")).json();
    expect(b.id).not.toBe(a.id);
    expect(b.wallets).toHaveLength(0);
    await expect(
      page.getByRole("heading", { name: "Статистика торговли" }),
    ).toBeVisible();
  } finally {
    await admin.auth.admin.deleteUser(created.data.user!.id);
  }
});

test("desktop order entry preserves drafts through reload, new tabs and quote outages", async ({
  page,
  context,
  browser,
}) => {
  test.skip(
    process.env.LIVE_MARKET_TEST !== "1",
    "Reads real event metadata from the deployed public-data endpoint.",
  );
  test.setTimeout(180000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page);
  // This Mac cannot connect to Gamma directly. Use the same project's deployed read-only
  // market endpoint with this disposable test user's session, never a user's workspace.
  const cookies = await context.cookies();
  const cookie = cookies
    .filter((item) => item.name.startsWith("sb-"))
    .map((item) => `${item.name}=${item.value}`)
    .join("; ");
  const timestamp = Math.floor(Date.now() / 300000) * 300;
  const link = `https://polymarket.com/event/btc-updown-5m-${timestamp}`;
  const upstream = await page.request.get(
    `https://polydesk-ten.vercel.app/api/markets?details=0&url=${encodeURIComponent(link)}`,
    { headers: { cookie }, timeout: 45000 },
  );
  expect(upstream.ok(), await upstream.text()).toBe(true);
  const marketData = await upstream.json();
  await context.route("**/api/markets?**", (route) =>
    route.fulfill({ json: marketData }),
  );
  await context.route("**/api/market-stream?**", (route) =>
    route.fulfill({ status: 503, json: { error: "Temporary test outage" } }),
  );
  await context.routeWebSocket(
    "wss://ws-subscriptions-clob.polymarket.com/**",
    (socket) => socket.close(),
  );
  const raw = workspaceFromCloud(
    await (await page.request.get("/api/workspace")).json(),
  );
  raw.data.wallets = ["Main", "Slavik", "Стас", "Боба"].map((name, i) => ({
    id: crypto.randomUUID(),
    name,
    tradingWalletAddress: `0x${String(i + 1).padStart(40, "0")}`,
    signerAddress: "",
    walletType: "watch",
    connectionStatus: "Watching",
    signingMode: "none",
    enabled: true,
    cash: 0,
    realized: 0,
    color: "#719fd0",
  }));
  raw.data.selectedWallets = [raw.data.wallets[0].id];
  const saved = await page.request.post("/api/workspace", {
    headers: { origin: new URL(page.url()).origin },
    data: { document: workspaceDocument(raw.data), revision: raw.revision },
  });
  expect(saved.ok()).toBe(true);
  await page.goto("/trade");
  await page
    .getByRole("button", { name: "Добавить матч", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
    .fill(link);
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  const composer = page.locator(".trade-layout > .composer");
  await expect(composer).toBeVisible();
  const amount = composer.getByRole("spinbutton", {
    name: "Сумма сделки",
    exact: true,
  });
  await expect(amount).toHaveValue("0");
  await amount.fill("1");
  await composer
    .getByRole("button", { name: "Проверить покупку", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Назад", exact: true })
    .click();
  await expect(
    composer.getByRole("radiogroup", { name: "Исход", exact: true }),
  ).toBeInViewport();
  await composer.getByRole("radio", { name: "Лимитная", exact: true }).click();
  await amount.fill("1");
  await composer
    .getByRole("spinbutton", { name: "Лимитная цена", exact: true })
    .fill("0.43");
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  const persisted = await (await page.request.get("/api/workspace")).json();
  expect(
    persisted.preferences.settings.tradeDrafts[marketData.selectedId],
  ).toMatchObject({ amount: "1", limit: "0.43" });
  const reopened = await browser.newContext({
    baseURL: new URL(page.url()).origin,
    storageState: { cookies: await context.cookies(), origins: [] },
  });
  try {
    const clean = await reopened.newPage();
    await clean.goto("/trade");
    await expect(
      clean.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
    ).toHaveValue("1");
    await expect(
      clean.getByRole("spinbutton", { name: "Лимитная цена", exact: true }),
    ).toHaveValue("0.43");
  } finally {
    await reopened.close();
  }
  for (const width of [1512, 1280, 1024]) {
    await page.setViewportSize({ width, height: 827 });
    await expect(page.locator(".composer-submit")).toBeVisible();
    await expect(page.locator(".comparison-canvas, .order-book")).toHaveCount(
      0,
    );
    const panels = page.locator(
      ".trade-layout > .market-catalog, .trade-layout > .composer",
    );
    const before = await panels.evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect().top),
    );
    await page.locator(".trade-center").evaluate((el) => {
      el.scrollTop = el.scrollHeight;
    });
    const after = await panels.evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect().top),
    );
    expect(after).toEqual(before);
    await page.locator(".trade-center").evaluate((el) => {
      el.scrollTop = 0;
    });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  }
  await page.setViewportSize({ width: 1512, height: 827 });
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("1");
  await expect(
    page.getByRole("spinbutton", { name: "Лимитная цена", exact: true }),
  ).toHaveValue("0.43");
  const other = await context.newPage();
  await other.goto("/trade");
  await expect(
    other.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("1");
  await other.close();
  await page
    .getByRole("spinbutton", { name: "Сумма сделки", exact: true })
    .fill("1.23");
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("1.23");
  await expect(
    page.locator(".match-tab-list [aria-selected='true']"),
  ).toBeVisible();
  await expect(page.locator(".execution-settings")).toBeVisible();
  await page
    .getByRole("radiogroup", { name: "Распределение", exact: true })
    .getByRole("radio", { name: "Общий", exact: true })
    .click();
  await page.keyboard.press("Tab");
  await page
    .getByRole("button", { name: "Срок и распределение", exact: true })
    .focus();
  await expect(page.getByRole("tooltip")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tooltip")).toHaveCount(0);
  await expect(page.locator(".execution-settings")).toBeVisible();
  await page.screenshot({
    path: "qa/Торговля десктоп.png",
    animations: "disabled",
  });
  await settleEntrance(page);
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    audit.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  ).toEqual([]);
  expect(errors).toEqual([]);
});

test("compact trading keeps live quotes and exposes queue controls without charts", async ({
  page,
  context,
}) => {
  test.skip(process.env.LIVE_MARKET_TEST !== "1", "Uses real event metadata.");
  test.setTimeout(120000);
  await login(page);
  const cookie = (await context.cookies())
    .filter((c) => c.name.startsWith("sb-"))
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
  const timestamp = Math.floor(Date.now() / 300000) * 300,
    link = `https://polymarket.com/event/btc-updown-5m-${timestamp}`;
  const response = await page.request.get(
    `https://polydesk-ten.vercel.app/api/markets?details=0&url=${encodeURIComponent(link)}`,
    { headers: { cookie }, timeout: 45000 },
  );
  expect(response.ok()).toBe(true);
  const metadata = await response.json();
  await context.route("**/api/markets?**", (r) =>
    r.fulfill({ json: metadata }),
  );
  await context.routeWebSocket(
    "wss://ws-subscriptions-clob.polymarket.com/**",
    (socket) => {
      socket.onMessage((message) => {
        if (message === "PING") {
          socket.send("PONG");
          return;
        }
        const sub = JSON.parse(String(message));
        socket.send(
          JSON.stringify(
            sub.assets_ids.map((asset_id: string) => ({
              event_type: "book",
              asset_id,
              timestamp: String(Date.now()),
              bids: [{ price: "0.41", size: "12345" }],
              asks: [{ price: "0.43", size: "23456" }],
            })),
          ),
        );
      });
    },
  );
  await page.goto("/trade");
  await page
    .getByRole("button", { name: "Добавить матч", exact: true })
    .click();
  await page
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
    .fill(link);
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(page.locator('[data-feed-status="live"]')).toBeVisible();
  await expect(
    page.locator(
      ".comparison-canvas, .order-book, .execution-settings summary",
    ),
  ).toHaveCount(0);
  await expect(page.locator(".market-reference-price strong")).toContainText(
    "43¢",
  );
  await context.route("**/api/workspace", async (route) => {
    if (route.request().method() !== "GET") return route.continue();
    const r = await route.fetch(),
      raw = await r.json();
    for (const m of raw.markets)
      for (const o of m.outcomes) {
        o.bids = [];
        o.asks = [];
        o.history = [];
      }
    return route.fulfill({ response: r, json: raw });
  });
  const read = page.waitForResponse(
    (r) =>
      new URL(r.url()).pathname === "/api/workspace" &&
      r.request().method() === "GET",
  );
  await page.evaluate(() =>
    document.dispatchEvent(new Event("visibilitychange")),
  );
  await read;
  await expect(page.locator(".market-reference-price strong")).toContainText(
    "43¢",
  );
  await page.getByRole("radio", { name: "Лимитная", exact: true }).click();
  await page.getByRole("radio", { name: "По очереди", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Проверить очередь", exact: true }),
  ).toBeVisible();
  await expect(page.getByLabel("Порядок аккаунтов")).toBeVisible();
  for (const width of [1512, 1280, 1024]) {
    await page.setViewportSize({ width, height: 827 });
    await expect(page.locator(".composer-submit")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Управление сделками", exact: true }),
    ).toBeInViewport();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  }
  await page.screenshot({
    path: "qa/Торговля компактно.png",
    animations: "disabled",
  });
});

test("workspace read errors stop the loading screen and can be retried without saving or placing orders", async ({
  page,
  context,
}) => {
  let fail = true;
  let writes = 0;
  await context.route("**/api/workspace", async (route) => {
    if (route.request().method() !== "GET") {
      writes++;
      return route.continue();
    }
    if (fail)
      return route.fulfill({
        status: 422,
        json: {
          error:
            "Сохранённые данные требуют проверки. Обратитесь к администратору.",
        },
      });
    return route.continue();
  });
  await page.goto("/login");
  await page.getByLabel("Электронная почта", { exact: true }).fill(email);
  await page.getByLabel("Пароль", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Войти", exact: true }).click();
  await expect(
    page.getByRole("heading", {
      name: "Не удалось загрузить кабинет",
      exact: true,
    }),
  ).toBeVisible();
  await expect(page.locator(".app-loading")).toHaveCount(0);
  fail = false;
  await page
    .getByRole("button", { name: "Повторить загрузку", exact: true })
    .click();
  await expect(page.locator(".page-content")).toBeVisible();
  await expect(page.locator(".workspace-error")).toHaveCount(0);
  expect(writes).toBe(0);
});

test("four-account trading management keeps clear tables and settings across desktop", async ({
  page,
  context,
}) => {
  test.setTimeout(120000);
  const browserErrors: string[] = [];
  page.on("pageerror", (e) => browserErrors.push(e.message));
  await context.addInitScript(() => localStorage.setItem("theme", "light"));
  await context.addInitScript(() => {
    const events: string[] = [];
    Object.assign(window, { counterMotionEvents: events });
    document.addEventListener("animationsstart", (event) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.matches(".rolling-number"))
        events.push(target.dataset.counterMotion ?? "");
    });
  });
  // Financial fixtures exist only in mocked browser GET responses. No financial rows
  // are written to Supabase, and the test never confirms a sale or cancellation.
  const state = uiFixture();
  state.wallets = state.wallets.slice(0, 4).map((w, i) => ({
    ...w,
    name: ["Main", "Slavik", "Стас", "Боба"][i],
    walletType: "watch" as const,
    signingMode: "none" as const,
    connectionStatus: "Watching" as const,
    signerAddress: `0x${String(i + 1).repeat(40)}`,
    cash: 100,
    realized: 5,
    balanceKnown: true,
  }));
  state.wallets[2].syncError = "Сервис данных временно недоступен.";
  state.groups = [];
  state.selectedWallets = state.wallets.map((w) => w.id);
  const m = {
    ...state.markets[0],
    source: "polymarket" as const,
    version: "v2" as const,
    status: "Open" as const,
    acceptingOrders: true,
    eventTitle: "Тестовый матч",
    shortName: "Тестовый матч",
    eventSlug: "cs2-ui-check",
    slug: "cs2-ui-check",
    name: "Тестовый матч",
    category: "Киберспорт",
    sportsMarketType: "moneyline",
  };
  m.outcomes[0] = {
    ...m.outcomes[0],
    name: "Команда A",
    tokenId: "123",
    price: 0.6,
    bids: [{ price: 0.59, quantity: 100 }],
    asks: [{ price: 0.61, quantity: 100 }],
  };
  m.outcomes[1] = {
    ...m.outcomes[1],
    name: "Команда B",
    tokenId: "456",
    price: 0.4,
  };
  const old = {
    ...m,
    id: "old-market",
    slug: "btc-old",
    eventSlug: "btc-old",
    eventTitle: "Bitcoin · 30 ноября",
    name: "Bitcoin · 30 ноября",
    status: "Closed" as const,
    acceptingOrders: false,
    outcomes: m.outcomes.map((o) => ({
      ...o,
      tokenId: o.tokenId === "123" ? "789" : "790",
      price: 0,
      bids: [],
      asks: [],
    })),
  };
  state.markets = [
    m,
    ...[1, 2].map((n) => ({
      ...m,
      id: `${m.id}-map-${n}`,
      slug: `${m.eventSlug}-map-${n}`,
      name: `Тестовый матч карта ${n}`,
      sportsMarketType: "map_winner",
      outcomes: m.outcomes.map((o, i) => ({
        ...o,
        tokenId: String(1000 + n * 2 + i),
      })),
    })),
    old,
  ];
  const template = state.positions[0];
  state.positions = state.wallets.map((w, i) => ({
    ...template,
    id: `position-${i}`,
    walletId: w.id,
    marketId: m.id,
    outcomeId: m.outcomes[0].id,
    quantity: 10,
    averageEntry: 0.9,
    status: "Open" as const,
  }));
  state.positions.push({
    ...template,
    id: "old-position",
    walletId: state.wallets[0].id,
    marketId: old.id,
    outcomeId: old.outcomes[0].id,
    quantity: 36.36,
    status: "Open",
  });
  const order = state.orders[0];
  state.orders = state.wallets.map((w, i) => ({
    ...order,
    id: `order-${i}`,
    batchId: "batch",
    walletId: w.id,
    marketId: m.id,
    outcomeId: m.outcomes[0].id,
    side: "Buy" as const,
    type: "Limit" as const,
    tif: "GTC" as const,
    quantity: 10,
    filled: 0,
    remaining: 10,
    status: "Open" as const,
    active: true,
    price: 0.5,
    source: "Polymarket",
  }));
  state.orders.push({
    ...state.orders[0],
    id: "reserved-sale",
    side: "Sell",
    quantity: 2,
    remaining: 2,
  });
  state.orders.push(
    ...["Buy", "Sell"].map((side, i) => ({
      ...state.orders[0],
      id: `completed-${i}`,
      side: side as "Buy" | "Sell",
      quantity: 2,
      filled: 2,
      remaining: 0,
      active: false,
      status: "Filled" as const,
    })),
  );
  state.activity = [
    {
      id: "ui-journal",
      time: new Date().toISOString(),
      type: "Заявка принята",
      walletId: state.wallets[0].id,
      marketId: m.id,
      description: "Тест интерфейса, финансовая операция не отправлялась",
      status: "Completed",
      amount: 5,
      ref: "order-0",
    },
  ];
  state.activity.push({
    ...state.activity[0],
    id: "ui-journal-second",
    walletId: state.wallets[1].id,
    type: "Продажа исполнена",
    time: new Date(Date.now() - 60000).toISOString(),
    amount: 7,
  });
  state.snapshots = [];
  state.funding = [];
  state.rules = [];
  // Archived records never leak into the active wallet list or table geometry.
  state.wallets.push(
    ...Array.from({ length: 5 }, (_, i) => ({
      ...state.wallets[0],
      id: crypto.randomUUID(),
      name: `Удалённый ${i + 1}`,
      tradingWalletAddress: `0x${String(i + 5).repeat(40)}`,
      archived: true,
      enabled: false,
      cash: 0,
      realized: 0,
    })),
  );
  let revision = 1;
  await context.route("**/api/workspace", async (route) => {
    if (route.request().method() === "POST") {
      const d = route.request().postDataJSON().document;
      state.settings = { ...state.settings, ...d.preferences.settings };
      state.markets = d.markets;
      state.hiddenMarkets = d.preferences.hiddenMarkets;
      state.selectedWallets = d.preferences.selectedWallets;
      return route.fulfill({ json: { revision: ++revision } });
    }
    return route.fulfill({
      json: {
        ...state,
        id: "88888888-8888-4888-8888-888888888888",
        revision,
        preferences: {
          settings: state.settings,
          selectedWallets: state.selectedWallets,
          groups: [],
        },
      },
    });
  });
  await context.route("**/api/markets?**", (r) =>
    r.fulfill({ json: { markets: [m], selectedId: m.id } }),
  );
  await context.route("**/api/market-stream?**", (r) =>
    r.fulfill({ status: 503, json: { error: "controlled quote test" } }),
  );
  const subscriptions: string[][] = [];
  let stream: import("@playwright/test").WebSocketRoute | undefined;
  let quoteTime = Date.now();
  const quoteFrame = (id: string, bid = 0.59, ask = 0.61) => ({
    event_type: "book",
    asset_id: id,
    timestamp: String(++quoteTime),
    bids: [{ price: String(bid), size: "100" }],
    asks: [{ price: String(ask), size: "100" }],
  });
  await context.routeWebSocket(
    "wss://ws-subscriptions-clob.polymarket.com/**",
    (socket) => {
      stream = socket;
      socket.onMessage((data) => {
        if (data === "PING") {
          socket.send("PONG");
          return;
        }
        const request = JSON.parse(String(data));
        if (!request.assets_ids) return;
        subscriptions.push(request.assets_ids);
        socket.send(
          JSON.stringify(
            request.assets_ids.map((id: string) =>
              quoteFrame(
                id,
                id === "456" ? 0.39 : 0.59,
                id === "456" ? 0.41 : 0.61,
              ),
            ),
          ),
        );
      });
    },
  );
  await context.route("**/api/wallets/sync", (r) =>
    r.fulfill({ status: 503, json: { error: "No financial test writes" } }),
  );
  await context.route("**/api/wallets/metamask-balances", (r) =>
    r.fulfill({
      json: {
        wallets: state.wallets.map((w) => ({
          walletId: w.id,
          address: w.signerAddress,
          balances: [
            { chainId: 1, network: "Ethereum", symbol: "USDC", amount: 3.14 },
          ],
        })),
      },
    }),
  );
  let externalSold = false;
  let saleArchived = false;
  await context.route("**/api/wallets/executions**", (r) => {
    if (r.request().method() === "POST") {
      const changed = externalSold && !saleArchived;
      saleArchived ||= changed;
      return r.fulfill({ json: { changed, unavailable: [] } });
    }
    const purchase = {
      id: "original-buy",
      walletId: state.wallets[0].id,
      walletName: "Main",
      market:
        "Counter-Strike: ENCELADE vs POOHANK (BO3) - CCT Europe Contenders #12 Playoffs " +
        "VeryLongMarketName".repeat(5),
      eventSlug: m.eventSlug,
      outcome: "Команда A",
      side: "BUY",
      quantity: 2,
      price: 0.63,
      time: Date.now(),
    };
    return r.fulfill({
      json: {
        trades: saleArchived
          ? [{ ...purchase, id: "external-sale", side: "SELL" }, purchase]
          : [purchase],
      },
    });
  });
  let submissions = 0;
  await context.route("**/api/trade-queues", (r) => {
    if (r.request().method() === "POST") submissions++;
    return r.fulfill({ json: { queues: [] } });
  });
  await login(page);
  await page.goto("/trade");
  await expect(page.locator(".brand")).toHaveCount(0);
  await expect(page.locator("[data-feed-status]")).toHaveAttribute(
    "data-feed-status",
    "live",
  );
  expect(subscriptions[0]).toHaveLength(6);
  const outcomes = page.getByRole("radiogroup", { name: "Исход", exact: true });
  await expect(outcomes.getByRole("radio").first()).toContainText("61¢");
  stream!.send(JSON.stringify(quoteFrame("123", 0.49, 0.51)));
  await expect(outcomes.getByRole("radio").first()).toContainText("51¢");
  await expect(
    page.locator(".current-event .catalog-item").first(),
  ).toContainText("51¢");
  const maps = page.locator(".current-event .catalog-item");
  await maps.nth(1).click();
  await expect(maps.nth(1)).toHaveAttribute("aria-current", "true");
  await maps.first().click();
  await expect(maps.first()).toHaveAttribute("aria-current", "true");
  expect(subscriptions).toHaveLength(1);
  stream!.send(JSON.stringify(quoteFrame("123")));
  await expect(outcomes.getByRole("radio").first()).toContainText("61¢");
  const background = page.locator(".liquid-metal-background");
  await expect(background).toHaveAttribute("data-state", "ready");
  expect(
    Number(await background.getAttribute("data-pixels")),
  ).toBeLessThanOrEqual(64000);
  await expect(background.locator("canvas")).toHaveCount(1);
  expect(
    await background.evaluate((el) => getComputedStyle(el).pointerEvents),
  ).toBe("none");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(background).toHaveAttribute("data-animated", "false");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(background).toHaveAttribute("data-animated", "true");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(background).toHaveAttribute("data-state", "paused");
  await page.evaluate(() => {
    delete (document as unknown as { visibilityState?: string })
      .visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(background).toHaveAttribute("data-state", "ready");
  const nav = page.locator(".desktop-nav");
  expect(
    await nav.evaluate((el) => el.getBoundingClientRect().width),
  ).toBeLessThanOrEqual(50);
  const tradeLink = nav.getByRole("link", { name: "Торговля", exact: true });
  await tradeLink.hover();
  await expect(tradeLink.locator(".nav-label")).toBeVisible();
  expect(
    await tradeLink
      .locator(".nav-label")
      .evaluate((el) => getComputedStyle(el).position),
  ).toBe("static");
  expect(
    await tradeLink
      .locator(".nav-label")
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe("rgba(0, 0, 0, 0)");
  await page.screenshot({
    path: "qa/Меню цельная форма.png",
    animations: "disabled",
  });
  await page.mouse.move(500, 10);
  await expect(tradeLink.locator(".nav-label")).toBeHidden();
  await expect(
    page.locator(".market-catalog .search-box, .market-catalog input"),
  ).toHaveCount(0);
  await expect(page.locator(".catalog-categories")).toHaveCount(0);
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    const markets = page.locator(".catalog-event.current-event .catalog-item");
    await expect(markets).toHaveCount(3);
    for (const button of await markets.all())
      await expect(button).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.getByRole("radio", { name: "Рыночная", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "Частично", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("radio", { name: "Целиком", exact: true }),
  ).toBeVisible();
  await expect(page.getByRole("radio", { name: /FAK|FOK/ })).toHaveCount(0);
  await page.getByRole("radio", { name: "Целиком", exact: true }).click();
  await expect(
    page.getByRole("radio", { name: "Целиком", exact: true }),
  ).toHaveAttribute("aria-checked", "true");
  const eventButton = page.locator(".catalog-event-toggle").first();
  const eventBox = await eventButton.boundingBox();
  await eventButton.hover();
  expect(
    await eventButton.evaluate((el) => getComputedStyle(el).borderRadius),
  ).toBe("8px");
  await page.mouse.down();
  expect(
    await eventButton.evaluate((el) => getComputedStyle(el).transform),
  ).toBe("none");
  const pressedBox = await eventButton.boundingBox();
  expect(Math.abs(pressedBox!.width - eventBox!.width)).toBeLessThanOrEqual(1);
  await page.mouse.up();
  if ((await eventButton.getAttribute("aria-expanded")) === "false")
    await eventButton.click();
  await page.screenshot({
    path: "qa/Точный торговля.png",
    animations: "disabled",
  });

  const activity = page.getByRole("region", {
    name: "Управление сделками",
    exact: true,
  });
  await activity.getByRole("tab", { name: /^Купленные доли/ }).click();
  await expect(
    activity.getByRole("button", { name: "Продать", exact: true }),
  ).toHaveCount(4);
  for (const width of [1512, 1280, 1024]) {
    await page.setViewportSize({ width, height: 827 });
    await expect(activity).toBeInViewport();
    await expect(page.locator(".composer-submit")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
  }
  await page.setViewportSize({ width: 1512, height: 827 });
  await activity
    .getByRole("button", { name: "Продать", exact: true })
    .first()
    .click();
  const sale = page.getByRole("dialog");
  await expect(sale).toContainText("8");
  await expect(sale).toContainText("4,72");
  await expect(sale.locator(".info-tip")).toHaveCount(0);
  await page.screenshot({
    path: "qa/Продажа понятное окно.png",
    animations: "disabled",
  });
  await sale.getByRole("button", { name: "Назад", exact: true }).click();
  await activity.getByRole("tab", { name: /^Заявки/ }).click();
  await expect(
    activity.getByRole("button", { name: /Отменить заявку/ }),
  ).toHaveCount(5);
  await expect(
    activity.locator(".orders-table tbody tr").first(),
  ).toContainText("5,00");
  for (const width of [1506, 1440, 1366, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    await activity.scrollIntoViewIfNeeded();
    expect(
      await activity
        .locator(".deal-table-scroll[data-state='active']")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    expect(
      await activity
        .locator(".orders-table tbody tr:first-child")
        .evaluate((row) => {
          const area = row
            .closest(".deal-table-scroll")!
            .getBoundingClientRect();
          return [...row.querySelectorAll(".status-badge,button")].every(
            (el) => {
              const box = el.getBoundingClientRect();
              return (
                box.left >= area.left &&
                box.right <= area.right &&
                el.scrollWidth <= el.clientWidth + 1
              );
            },
          );
        }),
    ).toBe(true);
  }
  await page.setViewportSize({ width: 1512, height: 827 });
  await activity
    .getByRole("tab", { name: /^Исполненные покупки и продажи/ })
    .click();
  await expect(activity.locator(".executions-table tbody tr")).toHaveCount(1);
  await expect(activity.locator(".executions-table")).toContainText("Покупка");
  externalSold = true; // Venue changed outside PolyDesk; no reload or user order submission.
  await expect(activity.locator(".executions-table")).toContainText("Продажа", {
    timeout: 12000,
  });
  await expect(activity.locator(".executions-table tbody tr")).toHaveCount(2);
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    expect(
      await activity.locator(".executions-table tbody tr").evaluateAll((rows) =>
        rows.every((row) => {
          const cells = row.querySelectorAll("td");
          const title = cells[0].querySelector("strong")!;
          const range = document.createRange();
          range.selectNodeContents(title);
          return (
            Array.from(range.getClientRects()).every(
              (rect) =>
                rect.left >= cells[0].getBoundingClientRect().left &&
                rect.right <= cells[0].getBoundingClientRect().right + 1,
            ) &&
            Array.from(cells).every(
              (cell) => cell.scrollWidth <= cell.clientWidth + 1,
            )
          );
        }),
      ),
    ).toBe(true);
  }
  await activity.locator(".executions-table").screenshot({
    path: "qa/Исполнения длинное название.png",
    animations: "disabled",
  });
  await page.setViewportSize({ width: 1440, height: 600 });
  const composer = page.locator(".trade-layout > .composer");
  await page.locator(".composer .wallet-selection-list").hover();
  await page.mouse.wheel(0, 400);
  await expect
    .poll(() => composer.evaluate((el) => el.scrollTop))
    .toBeGreaterThan(0);
  expect(
    await page
      .locator(".composer .wallet-selection-list")
      .evaluate((el) => el.scrollTop),
  ).toBe(0);
  await composer.evaluate((el) => {
    el.scrollTop = 0;
  });
  await page.setViewportSize({ width: 1512, height: 827 });

  await page.getByRole("radio", { name: "Вручную", exact: true }).click();
  await page
    .getByRole("spinbutton", { name: "Распределение Main", exact: true })
    .fill("3");
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("3");
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  for (const value of ["4", "3"]) {
    await page
      .getByRole("spinbutton", { name: "Распределение Main", exact: true })
      .fill(value);
    await expect(
      page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
    ).toHaveValue(value);
  }
  expect(
    await page.evaluate(() =>
      (
        window as unknown as { counterMotionEvents: string[] }
      ).counterMotionEvents.includes("update"),
    ),
  ).toBe(true);
  await page.reload();
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("3");
  await page.getByRole("radio", { name: "На счёт", exact: true }).click();
  await page.getByRole("radio", { name: "Лимитная", exact: true }).click();
  await page.getByRole("radio", { name: "По очереди", exact: true }).click();
  await expect(page.getByLabel("Порядок аккаунтов")).toContainText("1. Main");
  await page
    .getByRole("button", { name: "Поднять Slavik в очереди", exact: true })
    .click();
  await expect(page.getByLabel("Порядок аккаунтов")).toContainText("1. Slavik");
  for (const { width, height } of [
    { width: 1506, height: 749 },
    { width: 1512, height: 827 },
    { width: 1280, height: 827 },
    { width: 1024, height: 827 },
  ]) {
    await page.setViewportSize({ width, height });
    for (const name of [
      "Покупка",
      "Лимитная",
      "До отмены",
      "На счёт",
      "Все сразу",
      "По очереди",
    ])
      await expect(
        page.getByRole("radio", { name, exact: true }),
      ).toBeVisible();
  }
  await page.setViewportSize({ width: 1512, height: 827 });
  await page.screenshot({
    path: "qa/Торговля четыре аккаунта.png",
    animations: "disabled",
  });
  await settleEntrance(page);
  const audit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    audit.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => ({
        target: n.target,
        summary: n.failureSummary,
      })),
    })),
  ).toEqual([]);
  await page.goto("/positions#holdings");
  await expect(
    page.getByRole("tab", { name: /^Купленные доли/ }),
  ).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: /^Заявки/ }).click();
  const notification = page.locator(".toast button");
  if (await notification.count()) await notification.click();
  await expect(page.locator(".bets-page .summary-strip")).toHaveCount(0);
  await expect(page.locator(".account-refresh")).toHaveCount(0);
  const dealTabs = page.getByRole("tablist", { name: "Разделы моих сделок" });
  await expect(dealTabs.getByRole("tab")).toHaveCount(4);
  await expect(page.locator(".orders-table tbody tr")).toHaveCount(5);
  await dealTabs.getByRole("tab", { name: /^Купленные доли/ }).focus();
  expect(
    await dealTabs
      .getByRole("tab", { name: /^Купленные доли/ })
      .evaluate((el) => ({
        outline: getComputedStyle(el).outlineStyle,
        shadow: getComputedStyle(el).boxShadow,
      })),
  ).toEqual({ outline: "none", shadow: "none" });
  await page.keyboard.press("Enter");
  await expect(page.locator(".holdings-table tbody tr")).toHaveCount(4);
  await expectRenderedProductFonts(
    page,
    [".holdings-table td:nth-child(3)"],
    ["Golos Text"],
  );
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    await expect(
      page.locator(".deal-table-scroll[data-state='active']"),
    ).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width + 1);
    const edges = await page.locator(".holdings-table").evaluate((table) => {
      const header = table.querySelectorAll("th");
      const row = table.querySelectorAll("tbody tr:first-child td");
      return Array.from(row).map((cell, i) =>
        Math.abs(
          cell.getBoundingClientRect().right -
            header[i].getBoundingClientRect().right,
        ),
      );
    });
    expect(Math.max(...edges)).toBeLessThanOrEqual(1);
  }
  await page.setViewportSize({ width: 1506, height: 749 });
  await page.screenshot({
    path: "qa/Мои сделки таблица.png",
    animations: "disabled",
  });
  await settleEntrance(page);
  const betsAudit = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(
    betsAudit.violations.map((v) => ({
      id: v.id,
      nodes: v.nodes.map((n) => n.target),
    })),
  ).toEqual([]);
  await dealTabs
    .getByRole("tab", { name: /^Исполненные покупки и продажи/ })
    .click();
  const executionTable = page.locator(".executions-table");
  await expect(executionTable.locator("tbody tr")).toHaveCount(2);
  await expect(
    executionTable.getByRole("img", { name: "Counter-Strike" }),
  ).toHaveCount(2);
  await expect(
    executionTable.getByText("Продано: Команда A", { exact: true }),
  ).toBeVisible();
  expect(
    await executionTable
      .locator(".deal-identity")
      .evaluateAll((cells) =>
        cells.every((cell) => cell.scrollWidth <= cell.clientWidth + 1),
      ),
  ).toBe(true);
  await page.screenshot({
    path: "qa/Мои ставки история.png",
    animations: "disabled",
  });
  await page.goto("/wallets");
  await expect(page.getByText("3,14 USDC", { exact: true })).toHaveCount(4);
  expect(
    await page.evaluate(() =>
      (
        window as unknown as { counterMotionEvents: string[] }
      ).counterMotionEvents.includes("entry"),
    ),
  ).toBe(true);
  expect(
    await page
      .locator(".metric-card")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("page-appear");
  const ribbon = page.locator(".metric-bg-01");
  await expect(ribbon).toHaveAttribute("data-ribbon-state", "ready");
  await expect(ribbon.locator("canvas")).toHaveCount(4);
  expect(
    Number(await ribbon.getAttribute("data-ribbon-pixels")),
  ).toBeLessThanOrEqual(96000);
  expect(
    await page
      .locator(".metric-copy")
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
  ).toBe("rgba(0, 0, 0, 0)");
  expect(
    await page
      .locator(".metric-value")
      .first()
      .evaluate((el) => getComputedStyle(el).color),
  ).toBe("rgb(255, 255, 255)");
  expect(
    await page
      .locator(".metric-card")
      .first()
      .evaluate((el) => getComputedStyle(el, "::before").display),
  ).toBe("block");
  expect(
    await page
      .locator(".metric-card .summary-card-heading > span")
      .first()
      .evaluate((el) => getComputedStyle(el).color),
  ).toBe("rgb(255, 255, 255)");
  const canvas = ribbon.locator("canvas").first();
  const frameA = await canvas.screenshot();
  await page.waitForTimeout(120);
  const frameB = await canvas.screenshot();
  expect(frameA.equals(frameB)).toBe(false);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(ribbon).toHaveAttribute("data-ribbon-animated", "false");
  expect(
    await page
      .locator(".metric-card")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await expect
    .poll(() =>
      page
        .locator(".counter-digits")
        .evaluateAll((nodes) =>
          nodes.every((el) => el.getAnimations({ subtree: true }).length === 0),
        ),
    )
    .toBe(true);
  const frozenA = await canvas.screenshot();
  await page.waitForTimeout(120);
  expect(frozenA.equals(await canvas.screenshot())).toBe(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(ribbon).toHaveAttribute("data-ribbon-animated", "true");
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", {
      configurable: true,
      get: () => "hidden",
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(ribbon).toHaveAttribute("data-ribbon-state", "paused");
  const paused = await canvas.screenshot();
  await page.waitForTimeout(120);
  expect(paused.equals(await canvas.screenshot())).toBe(true);
  await page.evaluate(() => {
    delete (document as unknown as { visibilityState?: string })
      .visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(ribbon).toHaveAttribute("data-ribbon-state", "ready");

  await expect(page.locator("th .provider-metamask")).toBeVisible();
  await expect(page.locator("th .provider-polymarket")).toBeVisible();
  await page.screenshot({
    path: "qa/Кошельки два баланса.png",
    animations: "disabled",
  });
  await page.goto("/accounts");
  await expect(page.locator(".account-map-card")).toHaveCount(4);
  await expect(
    page.locator(".account-map-card").first().getByRole("heading"),
  ).toHaveText("1");
  const flow = page.locator("[data-funding-flow]");
  await expect(flow.locator("[data-flow-node]")).toHaveCount(3);
  await expect(flow.locator("[data-flow-connection]")).toHaveCount(2);
  const ports = flow.locator("[data-flow-port]");
  await expect(ports).toHaveCount(4);
  const lines = await flow
    .locator("[data-flow-connection]")
    .evaluateAll((nodes) =>
      nodes.map((svg) => {
        const p = svg.querySelector("path")!,
          matrix = p.getScreenCTM()!;
        const a = p.getPointAtLength(0),
          b = p.getPointAtLength(p.getTotalLength());
        return [
          new DOMPoint(a.x, a.y).matrixTransform(matrix),
          new DOMPoint(b.x, b.y).matrixTransform(matrix),
        ].map((p) => ({ x: p.x, y: p.y }));
      }),
    );
  const ends = await ports.evaluateAll((nodes) =>
    nodes.map((n) => {
      const r = n.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  for (let i = 0; i < 2; i++)
    for (let j = 0; j < 2; j++)
      expect(
        Math.hypot(
          lines[i][j].x - ends[i * 2 + j].x,
          lines[i][j].y - ends[i * 2 + j].y,
        ),
      ).toBeLessThanOrEqual(2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  expect(
    await flow
      .locator("[data-flow-stream]")
      .first()
      .evaluate((el) => getComputedStyle(el).animationName),
  ).toBe("none");
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await expect(page.getByText(/Старые подключения|Запомнено:/)).toHaveCount(0);
  const heights = await page
    .locator(".account-map-card")
    .evaluateAll((nodes) => nodes.map((n) => n.getBoundingClientRect().height));
  expect(Math.max(...heights) - Math.min(...heights)).toBeLessThanOrEqual(1);
  const help = page.getByRole("button", {
    name: "Пополнение 1",
    exact: true,
  });
  await help.hover();
  await expect(page.getByRole("tooltip")).toBeVisible();
  const centering = await help.evaluate((button) => {
    const a = button.getBoundingClientRect(),
      s = button.querySelector("svg")!.getBoundingClientRect();
    return {
      width: a.width,
      height: a.height,
      dx: Math.abs(a.left + a.width / 2 - s.left - s.width / 2),
      dy: Math.abs(a.top + a.height / 2 - s.top - s.height / 2),
    };
  });
  expect(centering.width).toBe(centering.height);
  expect(centering.dx).toBeLessThanOrEqual(1);
  expect(centering.dy).toBeLessThanOrEqual(1);
  await page.goto("/orders");
  await expect(page).toHaveURL(/\/positions$/);
  await expect(page.locator(".orders-table tbody tr")).toHaveCount(5);
  await expect(
    page.getByRole("button", { name: "Экспорт", exact: true }),
  ).toHaveCount(0);
  await page.goto("/wallets");
  await expect(page.getByRole("button", { name: /Настроить API/ })).toHaveCount(
    0,
  );
  await expect(page.getByText("0 USDC / USDC.e", { exact: true })).toHaveCount(
    0,
  );
  // Header controls and monetary values share a right edge. Checking cell boxes
  // alone misses the original bug: the boxes aligned, their contents did not.
  for (const width of [1506, 1280, 1024]) {
    await page.setViewportSize({ width, height: 749 });
    const geometry = await page.locator(".wallets-table").evaluate((table) => {
      const heads = table.querySelectorAll("thead th");
      const rows = table.querySelectorAll("tbody tr");
      const poly = heads[2]
        .querySelector(".provider-logo")!
        .getBoundingClientRect();
      const meta = heads[3]
        .querySelector(".provider-logo")!
        .getBoundingClientRect();
      return Array.from(rows).map((row) => {
        const money = row.children[2]
          .querySelector(".counter-text")!
          .getBoundingClientRect();
        const balance = row.children[3]
          .querySelector("strong")!
          .getBoundingClientRect();
        const statusCell = row.children[8];
        const status = statusCell
          .querySelector(".badge")!
          .getBoundingClientRect();
        const statusHead = heads[8].getBoundingClientRect();
        return [
          Math.abs(poly.right - money.right),
          Math.abs(meta.right - balance.right),
          Math.abs(
            status.left -
              statusHead.left -
              parseFloat(getComputedStyle(heads[8]).paddingLeft),
          ),
        ];
      });
    });
    expect(geometry.flat().every((delta) => delta <= 1)).toBe(true);
    const images = () =>
      page
        .locator(".wallets-table .wallet-avatar-image")
        .evaluateAll((ns) =>
          ns.every(
            (n) =>
              n instanceof HTMLImageElement && n.complete && n.naturalWidth > 0,
          ),
        );
    await expect.poll(images).toBe(true);
  }
  await page.setViewportSize({ width: 1506, height: 749 });
  await expect(
    page.getByRole("button", { name: "Удалённые", exact: true }),
  ).toHaveCount(0);
  await expect(page.locator(".wallet-cell")).toHaveCount(4);
  await expect(
    page.locator(".selection-toolbar, .wallet-connections-head"),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Удалить все подключения", exact: true }),
  ).toHaveCount(0);
  const search = page.getByRole("textbox", {
    name: "Поиск по имени или адресу...",
    exact: true,
  });
  if (await search.count()) {
    await search.focus();
    expect(
      await search.evaluate((el) => ({
        outline: getComputedStyle(el).outlineStyle,
        shadow: getComputedStyle(el.closest(".search-box")!).boxShadow,
      })),
    ).toEqual({ outline: "none", shadow: "none" });
  }
  await page.screenshot({
    path: "qa/Кошельки компактно.png",
    animations: "disabled",
  });
  expect(
    await page
      .locator(".summary-strip")
      .evaluate(
        (n) =>
          n.getBoundingClientRect().bottom + 12 <=
          n.nextElementSibling!.getBoundingClientRect().top,
      ),
  ).toBe(true);
  const metricHeights = await page
    .locator(".metric-card")
    .evaluateAll((ns) => ns.map((n) => n.getBoundingClientRect().height));
  expect(Math.max(...metricHeights)).toBeLessThanOrEqual(125);
  await page.locator(".wallet-cell").first().click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator(".wallet-detail-metrics")).toBeVisible();
  await page
    .getByRole("button", { name: "Закрыть", exact: true })
    .last()
    .click();
  await page.goto("/positions");
  await expect(
    page.getByRole("tablist", { name: "Разделы моих сделок" }).getByRole("tab"),
  ).toHaveCount(4);
  await page.goto("/accounts");
  await expect(
    page.locator(".account-guide h2,.account-guide-actions"),
  ).toHaveCount(0);
  await page.screenshot({
    path: "qa/Схема счетов компактно.png",
    animations: "disabled",
  });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Статистика торговли" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Пополнить", exact: true }),
  ).toHaveAttribute("href", "/funding");
  await expect(
    page.locator(".snapshot-table, .ledger-table, .portfolio-allocation"),
  ).toHaveCount(0);
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator('a[href="/settings"]')).toHaveCount(0);
  for (const section of ["funding", "activity"]) {
    await page.goto("/" + section);
    await expect(page.locator(".page-content")).toBeVisible();
    if (section === "funding")
      await expect(
        page.getByRole("list", { name: "Этапы перевода" }),
      ).toHaveCount(0);
    if (section === "activity") {
      const events = page.locator(".activity-event");
      await events.first().hover();
      await expect(events.first().locator(".activity-highlight")).toBeVisible();
      await events.nth(1).hover();
      await expect(events.nth(1).locator(".activity-highlight")).toBeVisible();
      expect(
        await events
          .nth(1)
          .locator(".activity-highlight")
          .evaluate((el) => getComputedStyle(el).borderRadius),
      ).toBe("8px");
      await events.nth(1).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page).toHaveURL(/\/positions#journal$/);
      await expect(
        page.locator('.desktop-nav a[href="/activity"]'),
      ).toHaveCount(0);
      const sorting = page.getByRole("combobox", {
        name: "Порядок событий",
        exact: true,
      });
      await sorting.click();
      await page
        .getByRole("option", { name: "Старые сначала", exact: true })
        .click();
      await expect(events.first()).toContainText("Продажа исполнена");
      const walletFilter = page
        .locator(".activity-log")
        .getByRole("combobox")
        .nth(1);
      await walletFilter.click();
      await page.getByRole("option", { name: "Main", exact: true }).click();
      await expect(events).toHaveCount(1);
      await expect(events.first()).toContainText("Заявка принята");
      await walletFilter.click();
      await page
        .getByRole("option", { name: "Все кошельки", exact: true })
        .click();
      await expect(events).toHaveCount(2);
    }
    await page.screenshot({
      path: "qa/" + section + " компактно.png",
      animations: "disabled",
    });
    await settleEntrance(page);
    const audit = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(
      audit.violations.map((v) => ({
        id: v.id,
        nodes: v.nodes.map((n) => ({
          target: n.target,
          summary: n.failureSummary,
        })),
      })),
    ).toEqual([]);
  }
  expect(submissions).toBe(0);
  await page.goto("/funding");
  await expect(page.locator(".metric-bg-01")).toHaveAttribute(
    "data-ribbon-state",
    "ready",
  );
  await expect(page.locator(".metric-card canvas")).toHaveCount(4);
  await page.screenshot({
    path: "qa/Переводы BG01.png",
    animations: "disabled",
  });
  expect(submissions).toBe(0);
  await page.goto("/trade");
  await page
    .getByRole("spinbutton", { name: "Сумма сделки", exact: true })
    .fill("3");
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  const tabCount = await page
    .getByRole("tablist", { name: "Открытые матчи" })
    .getByRole("tab")
    .count();
  await context.route("**/api/markets?**", (route) => {
    const input = new URL(route.request().url()).searchParams.get("url") ?? "";
    const match = input.match(/(?:cs2|dota2)-tab-(\d+)/);
    if (!match)
      return route.fulfill({ json: { markets: [m], selectedId: m.id } });
    const n = Number(match[1]),
      slug = `${n % 2 ? "dota2" : "cs2"}-tab-${n}`;
    const next = {
      ...m,
      id: `tab-market-${n}`,
      slug,
      eventSlug: slug,
      eventTitle: `Alpha ${n} vs Beta ${n}`,
      name: `Alpha ${n} vs Beta ${n}`,
      shortName: `Alpha ${n} — Beta ${n}`,
      teams: [{ name: `Alpha ${n}` }, { name: `Beta ${n}` }],
    };
    return route.fulfill({ json: { markets: [next], selectedId: next.id } });
  });
  for (let n = 1; n <= 10 - tabCount; n++) {
    await page
      .getByRole("button", { name: "Добавить матч", exact: true })
      .click();
    const modal = page.getByRole("dialog", {
      name: "Добавить матч",
      exact: true,
    });
    await modal
      .getByRole("textbox", { name: "Ссылка на рынок Polymarket", exact: true })
      .fill(`https://polymarket.com/event/${n % 2 ? "dota2" : "cs2"}-tab-${n}`);
    await modal
      .getByRole("button", { name: "Открыть рынок", exact: true })
      .click();
    await expect(modal).toBeHidden();
    await expect(
      page
        .getByRole("tablist", { name: "Открытые матчи" })
        .getByRole("tab", { name: new RegExp(`Alpha ${n}`) }),
    ).toHaveAttribute("aria-selected", "true");
  }
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveCount(10);
  await expect(
    page.getByRole("button", { name: "Добавить матч", exact: true }),
  ).toBeDisabled();
  await page
    .getByRole("spinbutton", { name: "Сумма сделки", exact: true })
    .fill("7.25");
  await expect(page.locator(".cloud-status")).toHaveAttribute(
    "data-state",
    "saved",
  );
  await page.reload();
  await expect(
    page.getByRole("tablist", { name: "Открытые матчи" }).getByRole("tab"),
  ).toHaveCount(10);
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("7.25");
  const openTabs = page.getByRole("tablist", { name: "Открытые матчи" });
  await openTabs.getByRole("tab").first().click();
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("3");
  await openTabs.getByRole("tab").last().click();
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("7.25");
  await page.screenshot({
    path: "qa/Вкладки матчей.png",
    animations: "disabled",
  });
  const currentTitle = await openTabs
    .getByRole("tab", { selected: true })
    .innerText();
  await page
    .getByRole("button", { name: /Закрыть вкладку/ })
    .last()
    .click();
  await expect(openTabs.getByRole("tab")).toHaveCount(9);
  await expect(openTabs.getByRole("tab", { selected: true })).toBeFocused();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await expect(
    page.getByRole("button", { name: "Добавить матч", exact: true }),
  ).toBeEnabled();
  expect(currentTitle).toContain("Alpha");
  expect(state.orders).toHaveLength(7);
  expect(submissions).toBe(0);
  expect(browserErrors).toEqual([]);
});

test("funding explains account minimum and unavailable calculation without submitting money", async ({
  page,
  context,
}) => {
  const state = uiFixture();
  const main = "0x1111111111111111111111111111111111111111";
  const token = "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359";
  state.wallets = [
    {
      ...state.wallets[0],
      name: "Счёт 1",
      enabled: true,
      walletType: "injected",
      signerAddress: main,
    },
  ];
  state.positions = [];
  state.orders = [];
  state.funding = [];
  state.activity = [];
  state.rules = [];
  state.groups = [];
  state.snapshots = [];
  state.selectedWallets = [];
  state.settings.fundingSource = { address: main, chainId: 137, token };
  state.settings.tradeDrafts = {};
  await context.route("**/api/workspace", async (r) =>
    r.fulfill({
      json:
        r.request().method() === "POST"
          ? { revision: 2 }
          : {
              ...state,
              id: "88888888-8888-4888-8888-888888888888",
              revision: 1,
              preferences: {
                settings: state.settings,
                selectedWallets: [],
                groups: [],
              },
            },
    }),
  );
  await context.route("**/api/wallets/source?**", (r) =>
    r.fulfill({
      json: {
        address: main,
        chainId: 137,
        token,
        balance: 7,
        nativeBalance: "0.01",
        nativeSymbol: "POL",
        symbol: "USDC",
      },
    }),
  );
  await context.route("**/api/wallets/sync", (r) =>
    r.fulfill({ status: 503, json: { error: "No financial test writes" } }),
  );
  await context.route("**/api/wallets/session", (r) =>
    r.fulfill({ json: { session: null } }),
  );
  await context.route("**/api/bridge/assets", (r) =>
    r.fulfill({
      json: { assets: [{ chainId: 137, token, minCheckoutUsd: 2 }] },
    }),
  );
  let prepares = 0;
  await context.route("**/api/bridge", (r) => {
    if (r.request().method() === "POST") {
      expect(r.request().postDataJSON().action).toBe("prepare");
      prepares++;
      return r.fulfill({
        status: 503,
        json: {
          error: "Расчёт маршрута временно недоступен. Повторите позже.",
        },
      });
    }
    return r.fulfill({ json: { transfers: [] } });
  });
  await login(page);
  await page.goto("/funding");
  const calculate = page.getByRole("button", {
    name: "Рассчитать переводы",
    exact: true,
  });
  await expect(calculate).toBeDisabled();
  await expect(page.locator("#funding-calculation-help")).toContainText(
    "Выберите хотя бы один счёт",
  );
  await page
    .getByRole("checkbox", { name: "Пополнить Счёт 1", exact: true })
    .focus();
  await page.keyboard.press("Space");
  const amount = page.getByRole("spinbutton", {
    name: "Сумма для Счёт 1",
    exact: true,
  });
  await amount.fill("1");
  await expect(amount).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".field-error")).toContainText("Минимум");
  await expect(calculate).toBeDisabled();
  await amount.fill("8");
  await expect(page.locator("#funding-calculation-help")).toContainText(
    "Недостаточно",
  );
  await amount.fill("2");
  await expect(calculate).toBeEnabled();
  await calculate.click();
  await expect(page.locator(".bridge-recipients .error-message")).toContainText(
    "Расчёт маршрута временно недоступен",
  );
  expect(prepares).toBe(1);
});

test("transfer history keeps columns aligned and rechecks every bridge stage without sending funds", async ({
  page,
  context,
}) => {
  test.setTimeout(60000);
  const state = uiFixture();
  state.wallets = state.wallets.slice(0, 4);
  state.rules = [];
  state.positions = [];
  state.orders = [];
  state.funding = [];
  state.activity = [];
  state.groups = [];
  state.selectedWallets = [];
  const now = Date.now();
  const history = state.wallets.map((wallet, index) => ({
    id: crypto.randomUUID(),
    wallet_id: wallet.id,
    direction: "Deposit",
    source_address: "0x1111111111111111111111111111111111111111",
    trading_address: wallet.tradingWalletAddress,
    bridge_address: "0x3333333333333333333333333333333333333333",
    chain_id: 1,
    token_address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    destination_chain_id: 137,
    destination_token_address: "0xC011a7E12a19f7B1f670d46F03B03f3342E82DFB",
    amount_base_units: "4000000",
    transaction_hash: `0x${String(index + 1).repeat(64)}`,
    status: index === 0 ? "BridgeCompleted" : "SourceConfirmed",
    quote: { estFeeBreakdown: { minReceived: 3.9 } },
    created_at: new Date(now - 3600000 - index * 60000).toISOString(),
    updated_at: new Date(now).toISOString(),
  }));
  const actions: string[] = [];
  await context.route("**/api/workspace", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ json: { revision: 2 } })
      : route.fulfill({
          json: {
            ...state,
            id: "88888888-8888-4888-8888-888888888888",
            revision: 1,
            preferences: {
              settings: state.settings,
              selectedWallets: [],
              groups: [],
            },
          },
        }),
  );
  await context.route("**/api/bridge/assets", (route) =>
    route.fulfill({ json: { assets: [] } }),
  );
  await context.route("**/api/bridge", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { transfers: history } });
    const body = route.request().postDataJSON();
    actions.push(body.action);
    const plan = history.find((plan) => plan.id === body.id)!;
    if (body.action === "refresh")
      plan.status =
        plan.status === "SourceConfirmed" ? "BridgeCompleted" : "Completed";
    return route.fulfill({ json: { plan } });
  });
  await context.route("**/api/wallets/source?**", (route) =>
    route.fulfill({
      json: {
        address: history[0].source_address,
        chainId: 1,
        token: history[0].token_address,
        symbol: "USDC",
        balance: 10,
        nativeBalance: "1",
        nativeSymbol: "ETH",
      },
    }),
  );
  await context.route("**/api/wallets/sync", (route) =>
    route.fulfill({ status: 503, json: { error: "No financial test writes" } }),
  );
  await login(page);
  await page.goto("/funding");
  await expect(page.locator(".bridge-history-item")).toHaveCount(4);
  const rows = page.locator(".bridge-history-item");
  await rows.first().hover();
  const hoverId = await page
    .locator(".bridge-history-list")
    .getAttribute("data-hover-surface");
  const hoverSurface = page.locator(
    `.smooth-list-portal[data-list-hover="${hoverId}"] .smooth-list-highlight`,
  );
  await expect(hoverSurface).toBeVisible();
  await rows.nth(1).hover();
  await expect
    .poll(() =>
      page
        .locator(
          `.smooth-list-portal[data-list-hover="${hoverId}"] .smooth-list-highlight`,
        )
        .evaluate((el) =>
          Math.abs(
            el.getBoundingClientRect().top -
              document
                .querySelectorAll(".bridge-history-item")[1]
                .getBoundingClientRect().top,
          ),
        ),
    )
    .toBeLessThan(1);
  expect(
    await rows.evaluateAll((rows) =>
      rows.every((row) => {
        const actions = row
            .querySelector(".bridge-history-actions")!
            .getBoundingClientRect(),
          bound = row.getBoundingClientRect();
        return (
          actions.right <= bound.right &&
          actions.left > bound.left &&
          !row.textContent?.includes("·")
        );
      }),
    ),
  ).toBe(true);
  await page.screenshot({
    path: "qa/Журнал переводов колонки.png",
    animations: "disabled",
  });
  await expect(
    page.locator('.bridge-history-status[data-status="Completed"]'),
  ).toHaveCount(4, { timeout: 24000 });
  await expect
    .poll(() =>
      hoverSurface.evaluate((el) =>
        Math.abs(
          el.getBoundingClientRect().height -
            document
              .querySelectorAll(".bridge-history-item")[1]
              .getBoundingClientRect().height,
        ),
      ),
    )
    .toBeLessThan(1);
  expect(actions.length).toBeGreaterThanOrEqual(7);
  expect(actions.every((action) => action === "refresh")).toBe(true);
});
