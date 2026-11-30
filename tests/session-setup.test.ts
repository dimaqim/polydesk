import { expect, it } from "vitest";
import { sessionSetupStep } from "../src/domain/session-setup";
const ready = {
  loading: false,
  owner: true,
  relayer: true,
  verified: true,
  approved: true,
  connected: false,
};
it("routes a reloaded tab to reconnect even when ownership and allowances remain verified onchain", () => {
  expect(sessionSetupStep({ ...ready, owner: false, relayer: false })).toBe(
    "connect",
  );
  expect(sessionSetupStep({ ...ready, relayer: false })).toBe("connect");
});
it("keeps each authorization prerequisite in order and never skips to session authorization", () => {
  expect(sessionSetupStep({ ...ready, loading: true })).toBe("check");
  expect(sessionSetupStep({ ...ready, verified: false })).toBe("verify");
  expect(sessionSetupStep({ ...ready, approved: false })).toBe("approve");
  expect(sessionSetupStep(ready)).toBe("authorize");
  expect(sessionSetupStep({ ...ready, connected: true })).toBe("connected");
});
