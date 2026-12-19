import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  MARKET_SOCKET,
  startMarketFeed,
  type FeedState,
} from "../src/domain/market-feed";
class Socket {
  static OPEN = 1;
  static instances: Socket[] = [];
  readyState = 0;
  onopen?: () => void;
  onmessage?: (e: { data: string }) => void;
  onclose: (() => void) | null = null;
  onerror?: () => void;
  send = vi.fn();
  constructor(public url: string) {
    Socket.instances.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  frame(data: unknown) {
    this.onmessage?.({
      data: typeof data === "string" ? data : JSON.stringify(data),
    });
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}
class Relay {
  static instances: Relay[] = [];
  onmessage?: (e: { data: string }) => void;
  onerror?: () => void;
  close = vi.fn();
  addEventListener = vi.fn();
  constructor(public url: string) {
    Relay.instances.push(this);
  }
  frame(data: unknown) {
    this.onmessage?.({ data: JSON.stringify(JSON.stringify(data)) });
  }
}
const frame = (asset_id: string, timestamp = Date.now()) => ({
  event_type: "book",
  asset_id,
  timestamp,
  bids: [{ price: ".4", size: "10" }],
  asks: [{ price: ".5", size: "10" }],
});
let stop: (() => void) | undefined;
beforeEach(() => {
  vi.useFakeTimers();
  Socket.instances = [];
  Relay.instances = [];
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("EventSource", Relay);
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
it("warms a relay within 350ms and updates match plus maps through one subscription", async () => {
  const quotes = vi.fn(),
    states: FeedState[] = [];
  stop = startMarketFeed(
    [
      { id: "match", tokens: ["1", "2"] },
      { id: "map", tokens: ["3", "4"] },
    ],
    quotes,
    (s) => states.push(s),
  );
  expect(Socket.instances[0].url).toBe(MARKET_SOCKET);
  await vi.advanceTimersByTimeAsync(350);
  expect(Relay.instances).toHaveLength(1);
  Relay.instances[0].frame([frame("1"), frame("2"), frame("3"), frame("4")]);
  await vi.advanceTimersByTimeAsync(40);
  expect(states.at(-1)).toMatchObject({
    status: "live",
    ready: ["match", "map"],
  });
  expect(quotes.mock.calls.map((c) => c[0])).toEqual(["match", "map"]);
  stop();
  expect(vi.getTimerCount()).toBe(0);
});
it("keeps the last live state during relay rotation and discards a superseded relay", async () => {
  const quotes = vi.fn(),
    states: FeedState[] = [];
  stop = startMarketFeed([{ id: "match", tokens: ["1", "2"] }], quotes, (s) =>
    states.push(s),
  );
  await vi.advanceTimersByTimeAsync(350);
  const first = Relay.instances[0];
  first.frame([frame("1"), frame("2")]);
  await vi.advanceTimersByTimeAsync(40);
  first.onerror?.();
  expect(states.at(-1)?.status).toBe("live");
  await vi.advanceTimersByTimeAsync(300);
  expect(Relay.instances).toHaveLength(2);
  const before = quotes.mock.calls.length;
  first.frame([frame("1"), frame("2")]);
  await vi.advanceTimersByTimeAsync(40);
  expect(quotes).toHaveBeenCalledTimes(before);
});
it("ignores error/control frames and prefers valid direct data without duplicating streams", async () => {
  const quotes = vi.fn(),
    states: FeedState[] = [];
  stop = startMarketFeed([{ id: "match", tokens: ["1", "2"] }], quotes, (s) =>
    states.push(s),
  );
  const socket = Socket.instances[0];
  socket.open();
  expect(JSON.parse(socket.send.mock.calls[0][0])).toMatchObject({
    assets_ids: ["1", "2"],
    custom_feature_enabled: true,
  });
  socket.frame("INVALID OPERATION");
  socket.frame({ error: "bad frame" });
  await vi.advanceTimersByTimeAsync(350);
  expect(states.at(-1)?.status).toBe("connecting");
  const relay = Relay.instances[0];
  socket.frame([frame("1"), frame("2")]);
  await vi.advanceTimersByTimeAsync(40);
  expect(relay.close).toHaveBeenCalledOnce();
  expect(states.at(-1)?.transport).toBe("websocket");
  const before = quotes.mock.calls.length;
  relay.frame([frame("1"), frame("2")]);
  await vi.advanceTimersByTimeAsync(40);
  expect(quotes).toHaveBeenCalledTimes(before);
});
it("shows a real stale state without clearing confirmed quotes when both transports stop", async () => {
  const quotes = vi.fn(),
    states: FeedState[] = [];
  stop = startMarketFeed([{ id: "match", tokens: ["1", "2"] }], quotes, (s) =>
    states.push(s),
  );
  await vi.advanceTimersByTimeAsync(350);
  const relay = Relay.instances[0];
  relay.frame([frame("1"), frame("2")]);
  await vi.advanceTimersByTimeAsync(40);
  const before = quotes.mock.calls.length;
  const heartbeat = relay.addEventListener.mock.calls.find(
    (call) => call[0] === "heartbeat",
  )![1];
  for (let i = 0; i < 3; i++) {
    await vi.advanceTimersByTimeAsync(10000);
    heartbeat({ data: JSON.stringify({ upstreamAge: null }) });
  }
  expect(states.at(-1)?.status).toBe("reconnecting");
  expect(quotes).toHaveBeenCalledTimes(before);
  expect(states.at(-1)?.ready).toEqual(["match"]);
});
