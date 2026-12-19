import { beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
const auth = vi.hoisted(() => vi.fn());
vi.mock("@supabase/ssr", () => ({ createServerClient: auth }));
vi.mock("../src/lib/supabase/config", () => ({
  supabaseConfig: () => ({ url: "https://example.supabase.co", key: "public" }),
}));
import { proxy } from "../src/proxy";
beforeEach(() => {
  auth.mockReset();
  auth.mockReturnValue({ auth: { getClaims: async () => ({ data: null }) } });
});
it("lets the exact scheduler route authenticate its server credential without browser cookies", async () => {
  const response = await proxy(
    new NextRequest("https://polydesk.invalid/api/trade-queues/worker"),
  );
  expect(response.headers.get("x-middleware-next")).toBe("1");
  expect(auth).not.toHaveBeenCalled();
});
it("keeps other queue and workspace APIs behind browser authentication", async () => {
  for (const path of [
    "/api/trade-queues",
    "/api/workspace",
    "/api/trade-queues/worker/other",
  ]) {
    expect(
      (await proxy(new NextRequest(`https://polydesk.invalid${path}`))).status,
    ).toBe(401);
  }
  expect(auth).toHaveBeenCalledTimes(3);
});
