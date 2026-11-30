import { expect, it } from "vitest";
import type { SessionKey } from "@polymarket/client";
import { clobGrant } from "../src/domain/saved-session";
it("accepts only the exact signer with a live CLOB-only grant", () => {
  const now = Date.now();
  const grant = {
    address: "0x1111111111111111111111111111111111111111",
    scopes: ["CLOB"],
    validUntil: now / 1000 + 3600,
  } as unknown as SessionKey;
  expect(clobGrant([grant], grant.address.toUpperCase(), now)).toBe(grant);
  expect(clobGrant([grant], "another-signer", now)).toBeUndefined();
  expect(clobGrant([], grant.address, now)).toBeUndefined();
  for (const scopes of [["ALL"], ["CLOB", "COMBOSRFQ"], ["COMBOSRFQ"]])
    expect(
      clobGrant([{ ...grant, scopes } as SessionKey], grant.address, now),
    ).toBeUndefined();
  for (const seconds of [-1, 0, 30])
    expect(
      clobGrant(
        [{ ...grant, validUntil: now / 1000 + seconds }],
        grant.address,
        now,
      ),
    ).toBeUndefined();
});
