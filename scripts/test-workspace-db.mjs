// Isolated Supabase fixtures only. No owner keys, venue calls or real transactions.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
assert.equal(new URL(url).hostname, "azxsczwrsiqzoznraqfc.supabase.co");
const options = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, options);
let userId;
const data = (result) => {
  assert.ifError(result.error);
  return result.data;
};
try {
  const email = `workspace-${crypto.randomUUID()}@polydesk.invalid`,
    password = crypto.randomBytes(32).toString("base64url");
  userId = data(
    await admin.auth.admin.createUser({ email, password, email_confirm: true }),
  ).user.id;
  const client = createClient(
    url,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    options,
  );
  const { session } = data(
    await client.auth.signInWithPassword({ email, password }),
  );
  const initial = data(await client.rpc("get_workspace"));
  const document = {
    wallets: Array.from({ length: 20 }, (_, i) => ({
      id: crypto.randomUUID(),
      name: `QA ${i + 1}`,
      tradingWalletAddress: `0x${(i + 1).toString(16).padStart(40, "0")}`,
      signerAddress: "",
      walletType: "watch",
      enabled: true,
      color: "#719fd0",
    })),
    markets: [],
    preferences: {
      settings: {},
      selectedWallets: [],
      groups: [],
      hiddenMarkets: [],
    },
  };
  let revision = data(
    await client.rpc("save_workspace", {
      p_document: document,
      p_expected_revision: initial.revision,
    }),
  );
  const values = [10, 10, 10, 20, 20, 20, 10, 10, 0, 0],
    start = Date.UTC(2026, 0, 1);
  const observations = values.map((equity, i) => ({
    workspace_id: initial.id,
    captured_at: new Date(start + i * 1000).toISOString(),
    equity,
    pnl: 0,
  }));
  data(await admin.from("portfolio_snapshots").insert(observations));
  const read = data(await client.rpc("get_workspace"));
  assert.deepEqual(
    read.snapshots.map((s) => (s.time - start) / 1000),
    [0, 2, 3, 5, 6, 7, 8, 9],
  );
  assert.equal(
    (
      await admin
        .from("portfolio_snapshots")
        .select("*", { head: true, count: "exact" })
        .eq("workspace_id", initial.id)
    ).count,
    10,
  );
  for (let round = 0; round < 3; round++) {
    document.wallets[0].name = `QA renamed ${round}`;
    const concurrent = await Promise.all([
      client.rpc("save_workspace", {
        p_document: document,
        p_expected_revision: revision,
      }),
      ...document.wallets.slice(0, 2).map((w) =>
        admin.rpc("apply_wallet_snapshot", {
          p_workspace: initial.id,
          p_wallet: w.id,
          p_cash: 0,
          p_realized: 0,
          p_positions: [],
          p_orders: [],
          p_markets: [],
        }),
      ),
      client.rpc("get_workspace"),
    ]);
    concurrent.forEach(data);
    revision = concurrent[0].data;
  }
  const started = Date.now(),
    final = data(await client.rpc("get_workspace"));
  const readMs = Date.now() - started;
  assert.equal(final.wallets.length, 20);
  assert.equal(
    final.wallets.find((w) => w.id === document.wallets[0].id).name,
    "QA renamed 2",
  );
  const denied = await client.rpc("apply_wallet_snapshot", {
    p_workspace: initial.id,
    p_wallet: document.wallets[0].id,
    p_cash: 0,
    p_realized: 0,
    p_positions: [],
    p_orders: [],
    p_markets: [],
  });
  assert.ok(denied.error);
  const bypass = await admin.rpc("apply_wallet_snapshot_before_lock_order", {
    p_workspace: initial.id,
    p_wallet: document.wallets[0].id,
    p_cash: 0,
    p_realized: 0,
    p_positions: [],
    p_orders: [],
    p_markets: [],
  });
  assert.ok(bypass.error);
  // Repeated verified reads keep freshness but do not rewrite unchanged catalog rows
  // or append identical financial observations for every account.
  data(
    await admin
      .from("wallets")
      .update({ balance_known: true })
      .eq("workspace_id", initial.id),
  );
  const snapshotInput = {
    p_workspace: initial.id,
    p_wallet: document.wallets[0].id,
    p_cash: 0,
    p_realized: 0,
    p_positions: [],
    p_orders: [],
    p_markets: [{ id: "noop-check", outcomes: [] }],
  };
  data(await admin.rpc("apply_wallet_snapshot", snapshotInput));
  const beforeCatalog = data(
    await admin
      .from("watchlist")
      .select("updated_at")
      .eq("workspace_id", initial.id)
      .eq("market_id", "noop-check")
      .single(),
  );
  const beforeCount = (
    await admin
      .from("portfolio_snapshots")
      .select("*", { head: true, count: "exact" })
      .eq("workspace_id", initial.id)
  ).count;
  data(await admin.rpc("apply_wallet_snapshot", snapshotInput));
  const afterCatalog = data(
    await admin
      .from("watchlist")
      .select("updated_at")
      .eq("workspace_id", initial.id)
      .eq("market_id", "noop-check")
      .single(),
  );
  assert.equal(afterCatalog.updated_at, beforeCatalog.updated_at);
  assert.equal(
    (
      await admin
        .from("portfolio_snapshots")
        .select("*", { head: true, count: "exact" })
        .eq("workspace_id", initial.id)
    ).count,
    beforeCount,
  );
  data(
    await admin
      .from("watchlist")
      .delete()
      .eq("workspace_id", initial.id)
      .eq("market_id", "noop-check"),
  );
  let apiReadMs, serverTiming;
  if (process.env.WORKSPACE_API_ORIGIN) {
    const origin = new URL(process.env.WORKSPACE_API_ORIGIN);
    assert.ok(
      ["localhost", "127.0.0.1", "polydesk-ten.vercel.app"].includes(
        origin.hostname,
      ),
    );
    const jar = new Map();
    const ssr = createServerClient(
      url,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      {
        cookies: {
          getAll: () => [...jar.values()],
          setAll: (values) => values.forEach((v) => jar.set(v.name, v)),
        },
      },
    );
    data(
      await ssr.auth.setSession({
        access_token: session.access_token,
        refresh_token: session.refresh_token,
      }),
    );
    const started = Date.now();
    const response = await fetch(new URL("/api/workspace", origin), {
      headers: {
        Cookie: [...jar.values()].map((v) => `${v.name}=${v.value}`).join("; "),
      },
      signal: AbortSignal.timeout(25000),
    });
    assert.equal(response.status, 200);
    const workspace = await response.json();
    assert.equal(workspace.wallets.length, 20);
    apiReadMs = Date.now() - started;
    serverTiming = response.headers.get("server-timing");
  }
  console.log(
    JSON.stringify({
      accounts: 20,
      concurrentRounds: 3,
      readMs,
      snapshotEndpointsPreserved: true,
      rawHistoryIntact: true,
      permissionsEnforced: true,
      unchangedRowsPreserved: true,
      apiReadMs,
      serverTiming,
    }),
  );
} finally {
  if (userId) assert.ifError((await admin.auth.admin.deleteUser(userId)).error);
  console.log("Temporary workspace verification data removed.");
}
