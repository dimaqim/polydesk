import { afterEach, expect, it, vi } from "vitest";
import {
  acknowledgeOrderReads,
  pendingOrderReads,
  rememberOrderRead,
} from "../src/domain/order-observations";
afterEach(() => vi.unstubAllGlobals());
it("retries only public order identifiers until a server-verified read acknowledges them", () => {
  const data = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => data.set(key, value),
    removeItem: (key: string) => data.delete(key),
  });
  rememberOrderRead("wallet-one", "order-one");
  rememberOrderRead("wallet-one", "order-one");
  rememberOrderRead("wallet-one", "order-two");
  expect(pendingOrderReads("wallet-one")).toEqual(["order-one", "order-two"]);
  expect(pendingOrderReads("different-wallet")).toEqual([]);
  acknowledgeOrderReads("wallet-one", ["order-one"]);
  expect(pendingOrderReads("wallet-one")).toEqual(["order-two"]);
  expect(JSON.parse([...data.values()][0])).toEqual(["order-two"]);
  acknowledgeOrderReads("wallet-one", ["order-two"]);
  expect(data.size).toBe(0);
});
it("ignores corrupt storage and retains recovery in memory when storage is blocked", () => {
  vi.stubGlobal("localStorage", {
    getItem: () => "invalid-json",
    setItem: () => {
      throw Error("blocked");
    },
  });
  rememberOrderRead("blocked-storage-wallet", "accepted-order");
  expect(pendingOrderReads("blocked-storage-wallet")).toEqual([
    "accepted-order",
  ]);
});
