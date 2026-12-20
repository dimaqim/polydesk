import { createHash } from "node:crypto";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { WalletAvatar } from "../src/components/wallet-avatar";
import { metamaskAvatar } from "../src/domain/metamask-avatar";
import reference from "./fixtures/metamask-avatars.json";

it.each(reference.fixtures)(
  "matches MetaMask's published SVG for $address",
  ({ address, svgSha256 }) => {
    const uri = metamaskAvatar(address)!;
    const svg = decodeURIComponent(uri.slice("data:image/svg+xml,".length));
    expect(createHash("sha256").update(svg).digest("hex")).toBe(svgSha256);
    expect(metamaskAvatar(address.toUpperCase())).toBe(uri);
  },
);

it("renders locally without remote requests and with stable dimensions", () => {
  const address = reference.fixtures[0].address;
  const html = renderToStaticMarkup(createElement(WalletAvatar, { address }));
  expect(html).toContain('src="data:image/svg+xml,');
  expect(html).toContain('width="36"');
  expect(html).toContain('height="36"');
  expect(html).toContain('aria-hidden="true"');
  expect(html).not.toContain("/_next/image");
});

it.each(["", "Main", "not-an-address", "0x123", '<svg onload="alert(1)">'])(
  "uses a neutral fallback for invalid identity %s",
  (address) => {
    expect(metamaskAvatar(address)).toBeUndefined();
    const html = renderToStaticMarkup(createElement(WalletAvatar, { address }));
    expect(html).toContain("<svg");
    expect(html).not.toContain("<img");
  },
);
