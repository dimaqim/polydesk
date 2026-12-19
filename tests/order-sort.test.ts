import { expect, it } from "vitest";
import {
  cycleOrderSort,
  sortOrders,
  type OrderSort,
} from "../src/domain/order-sort";
import type { Order } from "../src/domain/types";
const rows = [
  {
    id: "a",
    side: "Buy",
    quantity: 10,
    filled: 4,
    created: "2026-12-19T12:00:00Z",
  },
  {
    id: "b",
    side: "Sell",
    quantity: 3,
    filled: 2,
    created: "2026-12-19T11:00:00Z",
  },
  {
    id: "c",
    side: "Buy",
    quantity: 20,
    filled: 10,
    created: "2026-12-19T10:00:00Z",
  },
] as Order[];
it("cycles sale, purchase, then original newest-first order without mutating rows", () => {
  let sort: OrderSort = null;
  const actual = [];
  for (let i = 0; i < 3; i++) {
    sort = cycleOrderSort(sort, "side");
    actual.push(sortOrders(rows, sort).map((o) => o.id));
  }
  expect(actual).toEqual([
    ["b", "a", "c"],
    ["a", "c", "b"],
    ["a", "b", "c"],
  ]);
  expect(rows.map((o) => o.id)).toEqual(["a", "b", "c"]);
});
it("cycles numeric and date columns descending, ascending, default", () => {
  for (const key of ["quantity", "filled", "created"] as const) {
    const first = cycleOrderSort(null, key),
      second = cycleOrderSort(first, key);
    const descending = sortOrders(rows, first).map((o) => o.id);
    expect(sortOrders(rows, second).map((o) => o.id)).toEqual(
      [...descending].reverse(),
    );
    expect(cycleOrderSort(second, key)).toBeNull();
  }
  expect(cycleOrderSort({ key: "side", direction: 2 }, "filled")).toEqual({
    key: "filled",
    direction: 1,
  });
});
