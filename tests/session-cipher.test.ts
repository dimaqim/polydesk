import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { openSession, sealSession } from "../src/lib/session-cipher";

it("encrypts without exposing secrets and binds the record to the full account context", () => {
  const key = randomBytes(32).toString("hex");
  const secret = {
    key: randomBytes(32).toString("hex"),
    credentials: { secret: "test-only-value" },
  };
  const context = JSON.stringify([
    "user-a",
    "space-a",
    "wallet-a",
    "address-a",
    "owner-a",
  ]);
  const encrypted = sealSession(secret, context, key);
  expect(encrypted).not.toContain(secret.key);
  expect(openSession(encrypted, context, key)).toEqual(secret);
  expect(sealSession(secret, context, key)).not.toBe(encrypted);
  for (let index = 0; index < 5; index++) {
    const other = JSON.parse(context);
    other[index] = "another-identity";
    expect(() => openSession(encrypted, JSON.stringify(other), key)).toThrow();
  }
  const tampered = Buffer.from(encrypted, "base64");
  tampered[tampered.length - 1] ^= 1;
  expect(() =>
    openSession(tampered.toString("base64"), context, key),
  ).toThrow();
  expect(() =>
    openSession(encrypted, context, randomBytes(32).toString("hex")),
  ).toThrow();
  expect(() => sealSession(secret, context)).toThrow("не настроено");
});
