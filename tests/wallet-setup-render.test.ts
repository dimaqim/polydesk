import { afterEach, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { writeFileSync } from "node:fs";
import { WalletSetup } from "../src/components/wallet-setup";
import {
  clearWalletSessions,
  tradingClients,
  restoringTradingSessions,
} from "../src/domain/wallet-sessions";
import type { SessionKey } from "@polymarket/client";
import type { Wallet } from "../src/domain/types";

const wallet: Wallet = {
  id: "access-render",
  name: "Main",
  signerAddress: "0x1111111111111111111111111111111111111111",
  tradingWalletAddress: "0x2222222222222222222222222222222222222222",
  walletType: "watch",
  signingMode: "none",
  connectionStatus: "Watching",
  cash: 0,
  realized: 0,
  enabled: true,
  color: "#3456ba",
};
afterEach(clearWalletSessions);

it("a restored scoped grant renders connected controls without first-time setup or redundant login copy", () => {
  // Public grant metadata only; no signer, credential, request or vault write.
  tradingClients.set(wallet.tradingWalletAddress.toLowerCase(), {
    client: {} as never,
    persistent: true,
    session: {
      address:
        "0x3333333333333333333333333333333333333333" as SessionKey["address"],
      scopes: ["CLOB"],
      validUntil: Math.floor(Date.now() / 1000) + 86400,
    },
  });
  const html = renderToStaticMarkup(createElement(WalletSetup, { wallet }));
  // Optional isolated browser fixture; this contains public UI metadata only.
  if (process.env.POLYDESK_QA_RENDER_PATH)
    writeFileSync(process.env.POLYDESK_QA_RENDER_PATH, html);
  expect(html).toContain("Подключён");
  expect(html).toContain("Сведения о подключении");
  expect(html).toContain("Отключить автоподключение");
  expect(html).not.toContain("Доступ восстановится");
  expect(html).not.toContain("Восстановится после");
  expect(html).not.toContain("Relayer API Key владельца");
  expect(html).not.toContain("Для первой настройки");
  expect(html).not.toContain("Сначала подключите владельца");
  expect(html).not.toContain('type="password"');
  expect(html).not.toContain('class="button ghost icon-button"');
  const footer = html.match(
    /<div class="wallet-access-actions">([^]*?)<\/div>/,
  )?.[1];
  expect(footer).toBeDefined();
  expect(footer?.match(/<button /g)).toHaveLength(2);
  expect(footer).toContain("Проверить готовность");
  expect(footer).toContain("Отключить автоподключение");
});

it("without an active grant the setup path remains available", () => {
  const html = renderToStaticMarkup(createElement(WalletSetup, { wallet }));
  expect(html).toContain("Relayer API Key владельца");
  expect(html).toContain('type="password"');
  expect(html).toContain("Владелец и разрешения");
  expect(html).not.toContain("Отключить автоподключение");
});

it("an expired grant cannot present the wallet as connected", () => {
  tradingClients.set(wallet.tradingWalletAddress.toLowerCase(), {
    client: {} as never,
    persistent: true,
    session: {
      address:
        "0x3333333333333333333333333333333333333333" as SessionKey["address"],
      scopes: ["CLOB"],
      validUntil: Math.floor(Date.now() / 1000) - 1,
    },
  });
  const html = renderToStaticMarkup(createElement(WalletSetup, { wallet }));
  expect(html).not.toContain("Отключить автоподключение");
  expect(html).toContain('type="password"');
});

it("a grant without the trading scope cannot present the wallet as connected", () => {
  tradingClients.set(wallet.tradingWalletAddress.toLowerCase(), {
    client: {} as never,
    persistent: true,
    session: {
      address:
        "0x3333333333333333333333333333333333333333" as SessionKey["address"],
      scopes: [],
      validUntil: Math.floor(Date.now() / 1000) + 86400,
    },
  });
  const html = renderToStaticMarkup(createElement(WalletSetup, { wallet }));
  expect(html).not.toContain("Отключить автоподключение");
  expect(html).toContain('type="password"');
});

it("a saved grant being restored never flashes first-time setup", () => {
  restoringTradingSessions.add(wallet.tradingWalletAddress.toLowerCase());
  const html = renderToStaticMarkup(createElement(WalletSetup, { wallet }));
  expect(html).toContain("Восстанавливаем сохранённый доступ");
  expect(html).not.toContain('type="password"');
  expect(html).not.toContain("Настроить торговый доступ");
  expect(html).not.toContain("Подтвердить для пополнения");
});
