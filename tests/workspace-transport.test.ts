import { afterEach, expect, it, vi } from "vitest";
import { emptyWorkspace } from "../src/domain/empty";
import {
  fetchWorkspace,
  saveWorkspace,
  workspaceDocument,
} from "../src/domain/cloud";
const payload = () => ({
  ...emptyWorkspace(),
  id: "workspace",
  revision: 2,
  preferences: {},
});
afterEach(() => vi.unstubAllGlobals());
it("recovers a temporary 503 without leaving the initial load stuck", async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ error: "temporary" }, { status: 503 }),
    )
    .mockResolvedValueOnce(Response.json(payload()));
  vi.stubGlobal("fetch", fetcher);
  expect((await fetchWorkspace()).revision).toBe(2);
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it("retries a disconnected read but not authentication or invalid financial data", async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new TypeError("network"))
    .mockResolvedValueOnce(Response.json(payload()));
  vi.stubGlobal("fetch", fetcher);
  await fetchWorkspace();
  expect(fetcher).toHaveBeenCalledTimes(2);
  fetcher
    .mockReset()
    .mockResolvedValue(Response.json({ error: "sign in" }, { status: 401 }));
  await expect(fetchWorkspace()).rejects.toThrow("sign in");
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher
    .mockReset()
    .mockResolvedValue(Response.json({ ...payload(), revision: "invalid" }));
  await expect(fetchWorkspace()).rejects.toThrow("некорректное");
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it("does not silently repeat writes or acknowledge an unconfirmed revision", async () => {
  const fetcher = vi.fn().mockResolvedValue(Response.json({}, { status: 200 }));
  vi.stubGlobal("fetch", fetcher);
  await expect(
    saveWorkspace(workspaceDocument(emptyWorkspace()), 1),
  ).rejects.toThrow("не подтвердил");
  expect(fetcher).toHaveBeenCalledTimes(1);
  fetcher
    .mockReset()
    .mockResolvedValue(Response.json({ error: "invalid" }, { status: 400 }));
  await expect(
    saveWorkspace(workspaceDocument(emptyWorkspace()), 1),
  ).rejects.toMatchObject({ retryable: false });
});
