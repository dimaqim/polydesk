import { test, expect, type Page, type WebSocketRoute } from "@playwright/test";
import { choose } from "./select";
const socketUrl = "wss://ws-subscriptions-clob.polymarket.com/ws/market";
async function loadStream(page: Page) {
  await page.goto("/trade");
  await expect(page.locator(".catalog-row")).toHaveCount(6);
  const template = await page.evaluate(
    () => JSON.parse(localStorage.getItem("polydesk.workspace.v1")!).markets[0],
  );
  const sockets: WebSocketRoute[] = [];
  let bid = 0.4,
    ask = 0.6;
  await page.routeWebSocket(socketUrl, (ws) => {
    sockets.push(ws);
    ws.onMessage((message) => {
      if (message === "PING") {
        ws.send("PONG");
        return;
      }
      const subscription = JSON.parse(String(message));
      expect(subscription).toMatchObject({
        type: "market",
        assets_ids: ["123", "456"],
        custom_feature_enabled: true,
      });
      ws.send(
        JSON.stringify(
          ["123", "456"].map((asset_id) => ({
            event_type: "book",
            asset_id,
            timestamp: String(Date.now()),
            bids: [{ price: String(bid), size: "20" }],
            asks: [{ price: String(ask), size: "30" }],
          })),
        ),
      );
    });
  });
  await page.route("**/api/markets?**", (route) =>
    route.fulfill({
      json: {
        selectedId: "pm-live",
        markets: [
          {
            ...template,
            id: "pm-live",
            source: "polymarket",
            slug: "cs2-test",
            eventSlug: "cs2-test",
            name: "Тестовый live-матч",
            shortName: "Live-матч",
            status: "Open",
            eventState: "Live",
            acceptingOrders: true,
            ends: "2099-12-01T00:00:00.000Z",
            fetchedAt: new Date().toISOString(),
            outcomes: template.outcomes.map((o: object, index: number) => ({
              ...o,
              tokenId: index ? "456" : "123",
            })),
          },
        ],
      },
    }),
  );
  await page
    .getByRole("textbox", { name: "Ссылка на рынок Polymarket" })
    .fill("https://polymarket.com/event/cs2-test");
  await page
    .getByRole("button", { name: "Открыть рынок", exact: true })
    .click();
  await expect(page.locator('[data-feed-status="live"]')).toBeVisible();
  return {
    sockets,
    setBook: (b: number, a: number) => {
      bid = b;
      ask = a;
    },
  };
}
test("WebSocket prices and depth update immediately without resetting wallet amounts, checks or limit price", async ({
  page,
}) => {
  const { sockets } = await loadStream(page);
  await choose(
    page.getByRole("combobox", { name: "Тип заявки", exact: true }),
    "Limit",
  );
  await page
    .getByRole("spinbutton", { name: "Лимитная цена", exact: true })
    .fill("0.37");
  await page
    .getByRole("spinbutton", { name: "Сумма сделки", exact: true })
    .fill("150");
  await page
    .getByRole("checkbox", { name: "Выбрать PM-03", exact: true })
    .click();
  await page
    .getByRole("spinbutton", { name: "Распределение PM-01", exact: true })
    .fill("27.5");
  await page
    .getByRole("spinbutton", { name: "Распределение PM-02", exact: true })
    .fill("80");
  sockets[0].send(
    JSON.stringify({
      event_type: "price_change",
      timestamp: String(Date.now()),
      price_changes: [
        { asset_id: "123", price: "0.4", size: "0", side: "BUY" },
        { asset_id: "123", price: "0.65", size: "42", side: "BUY" },
        { asset_id: "123", price: "0.6", size: "0", side: "SELL" },
        { asset_id: "123", price: "0.8", size: "12", side: "SELL" },
      ],
    }),
  );
  await expect(page.locator(".book-row.bid")).toContainText("65¢");
  await expect(page.locator(".book-row.bid")).toContainText("42");
  await expect(page.locator(".book-row.ask")).toContainText("80¢");
  await expect(
    page.getByRole("spinbutton", { name: "Лимитная цена", exact: true }),
  ).toHaveValue("0.37");
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("150");
  await expect(
    page.getByRole("spinbutton", { name: "Распределение PM-01", exact: true }),
  ).toHaveValue("27.5");
  await expect(
    page.getByRole("spinbutton", { name: "Распределение PM-02", exact: true }),
  ).toHaveValue("80");
  await expect(
    page.getByRole("checkbox", { name: "Выбрать PM-03", exact: true }),
  ).not.toBeChecked();
  expect(sockets).toHaveLength(1);
});
test("broken stream reconnects with a new full snapshot and keeps the draft", async ({
  page,
}) => {
  const { sockets, setBook } = await loadStream(page);
  await page
    .getByRole("spinbutton", { name: "Сумма сделки", exact: true })
    .fill("73");
  setBook(0.2, 0.4);
  sockets[0].close({ code: 1001, reason: "test reconnect" });
  await expect(page.locator('[data-feed-status="reconnecting"]')).toBeVisible();
  await expect.poll(() => sockets.length).toBe(2);
  await expect(page.locator('[data-feed-status="live"]')).toBeVisible();
  await expect(page.locator(".book-row.bid")).toContainText("20¢");
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("73");
});
test("resolution closes the market without clearing the draft", async ({
  page,
}) => {
  const { sockets } = await loadStream(page);
  await page
    .getByRole("spinbutton", { name: "Сумма сделки", exact: true })
    .fill("59");
  sockets[0].send(
    JSON.stringify({
      event_type: "market_resolved",
      winning_asset_id: "123",
      timestamp: String(Date.now()),
    }),
  );
  await expect(
    page.getByRole("button", { name: "Рынок закрыт", exact: true }),
  ).toBeDisabled();
  await expect(
    page.getByRole("spinbutton", { name: "Сумма сделки", exact: true }),
  ).toHaveValue("59");
  await expect(page.locator('[data-feed-status="closed"]')).toBeVisible();
});
