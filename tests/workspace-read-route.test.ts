import { beforeEach, expect, it, vi } from "vitest";
import { seed } from "./fixtures/workspace";
const mocks = vi.hoisted(() => ({ auth: vi.fn(), rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: mocks.auth,
}));
import { GET } from "../src/app/api/workspace/route";
beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: "user", client: { rpc: mocks.rpc } });
});
function snapshot() {
  const state = seed();
  state.orders = [
    {
      ...state.orders[0],
      type: "Market",
      tif: "FOK",
      side: "Buy",
      source: "Polymarket",
      status: "Filled",
      active: false,
      quantity: 3.8947,
      filled: 3.946664,
      remaining: 0,
      averagePrice: 0.75,
    },
  ];
  return { ...state, id: "workspace", revision: 1 };
}
it("serves an already accepted price-improved budget BUY instead of blocking the entire workspace", async () => {
  const raw = snapshot();
  mocks.rpc.mockResolvedValue({ data: raw });
  const response = await GET(
    new Request("https://polydesk.example/api/workspace"),
  );
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.orders[0]).toMatchObject({
    quantity: 3.946664,
    filled: 3.946664,
    originalQuantity: 3.8947,
    remaining: 0,
  });
  expect(body.positions).toEqual(raw.positions);
  expect(body.wallets).toEqual(raw.wallets);
  expect(raw.orders[0].quantity).toBe(3.8947);
  expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("get_workspace");
});
it("keeps unrelated malformed financial records rejected", async () => {
  const raw = snapshot();
  raw.orders[0].type = "Limit";
  mocks.rpc.mockResolvedValue({ data: raw });
  expect(
    (await GET(new Request("https://polydesk.example/api/workspace"))).status,
  ).toBe(422);
});
