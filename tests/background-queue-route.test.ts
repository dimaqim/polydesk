import { beforeEach, afterEach, it, expect, vi } from "vitest";
const runner = vi.hoisted(() => vi.fn());
vi.mock("../src/lib/background-queue-worker", () => ({
  runBackgroundQueues: runner,
}));
import { POST } from "../src/app/api/trade-queues/worker/route";
beforeEach(() => {
  vi.stubEnv("QUEUE_WORKER_SECRET", "test-worker-secret");
  runner.mockReset();
});
afterEach(() => vi.unstubAllEnvs());
it("rejects absent/wrong scheduler credentials before touching any queue", async () => {
  for (const authorization of [
    "",
    "Bearer wrong",
    "Bearer test-worker-secreu",
    `Bearer ${"é".repeat("test-worker-secret".length)}`,
  ]) {
    const r = await POST(
      new Request("https://polydesk.invalid/api/trade-queues/worker", {
        method: "POST",
        headers: { authorization },
      }),
    );
    expect(r.status).toBe(401);
  }
  expect(runner).not.toHaveBeenCalled();
});
it("executes an authenticated scheduler request without a browser session", async () => {
  runner.mockResolvedValue({ processed: 0 });
  const r = await POST(
    new Request("https://polydesk.invalid/api/trade-queues/worker", {
      method: "POST",
      headers: { authorization: "Bearer test-worker-secret" },
    }),
  );
  expect(r.status).toBe(200);
  expect(await r.json()).toEqual({ processed: 0 });
  expect(r.headers.get("cache-control")).toContain("no-store");
});
it("does not return upstream credential-bearing exceptions", async () => {
  runner.mockRejectedValue(Error("private fixture credentials"));
  const r = await POST(
    new Request("https://polydesk.invalid/api/trade-queues/worker", {
      method: "POST",
      headers: { authorization: "Bearer test-worker-secret" },
    }),
  );
  expect(r.status).toBe(503);
  expect(await r.text()).not.toContain("fixture");
});
