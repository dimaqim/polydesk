import assert from "node:assert/strict";
import crypto from "node:crypto";
import { createClient } from "@supabase/supabase-js";
process.loadEnvFile(".env.local");
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const opts = { auth: { persistSession: false, autoRefreshToken: false } };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY, opts);
const ids = [];
try {
  const clients = [];
  for (let i = 0; i < 2; i++) {
    const email = `rls-${crypto.randomUUID()}@polydesk.invalid`,
      password = crypto.randomBytes(32).toString("base64url");
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
    });
    assert.ifError(created.error);
    ids.push(created.data.user.id);
    const client = createClient(
      url,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      opts,
    );
    const login = await client.auth.signInWithPassword({ email, password });
    assert.ifError(login.error);
    clients.push(client);
  }
  const [a, b] = clients;
  const first = await a.rpc("get_workspace");
  assert.ifError(first.error);
  assert.equal(first.data.wallets.length, 0);
  assert.equal(first.data.markets.length, 0);
  assert.equal(first.data.orders.length, 0);
  assert.equal(first.data.positions.length, 0);
  const walletId = crypto.randomUUID();
  const document = {
    wallets: [
      {
        id: walletId,
        name: "RLS verification",
        tradingWalletAddress: "0x0000000000000000000000000000000000000001",
        signerAddress: "",
        walletType: "watch",
        enabled: true,
        color: "#a991d5",
        cash: 999999,
      },
    ],
    markets: [],
    preferences: {
      settings: {},
      selectedWallets: [walletId],
      groups: [],
      hiddenMarkets: [],
    },
  };
  const saved = await a.rpc("save_workspace", {
    p_document: document,
    p_expected_revision: first.data.revision,
  });
  assert.ifError(saved.error);
  assert.equal(saved.data, 1);
  const own = await a.from("wallets").select("id,cash").eq("id", walletId);
  assert.ifError(own.error);
  assert.equal(own.data.length, 1);
  assert.equal(Number(own.data[0].cash), 0);
  const other = await b.from("wallets").select("id").eq("id", walletId);
  assert.ifError(other.error);
  assert.equal(other.data.length, 0);
  const write = await a
    .from("wallets")
    .update({ cash: 999999 })
    .eq("id", walletId);
  assert.ok(write.error, "Financial writes must be rejected");
  const wrongOwner = await b.rpc("save_workspace", {
    p_document: document,
    p_expected_revision: 1,
  });
  assert.ok(wrongOwner.error, "Another account cannot modify this workspace");
  const stale = await a.rpc("save_workspace", {
    p_document: document,
    p_expected_revision: 0,
  });
  assert.equal(stale.error?.code, "40001");
  const anon = createClient(
    url,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    opts,
  );
  const anonymous = await anon.rpc("get_workspace");
  assert.ok(anonymous.error);
  const anonymousTable = await anon.from("wallets").select("id");
  assert.ok(anonymousTable.error);
  // Account proofs and bridge journals cannot be forged, read cross-account, or accessed anonymously.
  const proof = {
    workspace_id: first.data.id,
    wallet_id: walletId,
    address: document.wallets[0].tradingWalletAddress,
    signer_address: "0x0000000000000000000000000000000000000002",
    wallet_type: 3,
  };
  assert.ok((await a.from("wallet_connections").insert(proof)).error);
  assert.ifError((await admin.from("wallet_connections").insert(proof)).error);
  assert.equal((await a.from("wallet_connections").select("*")).data.length, 1);
  assert.equal((await b.from("wallet_connections").select("*")).data.length, 0);
  assert.ok((await anon.from("wallet_connections").select("*")).error);
  // Encrypted trading delegates have no direct database access, even for the owning user.
  for (const reader of [a, b, anon]) {
    assert.equal(
      (await reader.from("trading_session_vault").select("*")).error?.code,
      "42501",
    );
    assert.equal(
      (await reader.from("trading_session_vault").insert({})).error?.code,
      "42501",
    );
  }
  const bridge = {
    id: crypto.randomUUID(),
    workspace_id: first.data.id,
    wallet_id: walletId,
    source_address: proof.signer_address,
    trading_address: proof.address,
    recipient_address: proof.address,
    bridge_address: "0x0000000000000000000000000000000000000003",
    chain_id: 1,
    token_address: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    amount_base_units: "50000000",
    quote: {},
  };
  assert.ok((await a.from("bridge_transfers").insert(bridge)).error);
  assert.ifError((await admin.from("bridge_transfers").insert(bridge)).error);
  assert.equal((await a.from("bridge_transfers").select("*")).data.length, 1);
  assert.equal((await b.from("bridge_transfers").select("*")).data.length, 0);
  assert.ok(
    (
      await a
        .from("bridge_transfers")
        .update({ status: "Completed" })
        .eq("id", bridge.id)
    ).error,
  );
  assert.ok((await anon.from("bridge_transfers").select("*")).error);
  // Disposable public queue metadata: no order is sent and no balance/fill is invented.
  const queueId = crypto.randomUUID(),
    steps = [{ walletId, status: "Ready" }];
  const queue = {
    id: queueId,
    workspace_id: first.data.id,
    plan: { testOnly: true },
    steps,
    status: "Running",
  };
  assert.ok((await a.from("trade_queues").insert(queue)).error);
  assert.ifError((await admin.from("trade_queues").insert(queue)).error);
  assert.equal((await a.from("trade_queues").select("id")).data.length, 1);
  assert.equal((await b.from("trade_queues").select("id")).data.length, 0);
  assert.ok((await anon.from("trade_queues").select("id")).error);
  assert.ok(
    (
      await a
        .from("trade_queues")
        .update({ status: "Completed" })
        .eq("id", queueId)
    ).error,
  );
  const change = {
    p_id: queueId,
    p_revision: 0,
    p_status: "Running",
    p_cursor: 0,
    p_steps: [{ walletId, status: "Submitting" }],
  };
  assert.ok((await a.rpc("update_trade_queue", change)).error);
  const claims = await Promise.all([
    admin.rpc("update_trade_queue", change),
    admin.rpc("update_trade_queue", change),
  ]);
  claims.forEach((r) => assert.ifError(r.error));
  assert.equal(
    claims.filter((r) => r.data?.id).length,
    1,
    "Only one concurrent claim may succeed",
  );
  const audit = await a
    .from("trade_queue_events")
    .select("revision")
    .eq("queue_id", queueId)
    .order("revision");
  assert.ifError(audit.error);
  assert.deepEqual(
    audit.data.map((r) => r.revision),
    [0, 1],
  );
  assert.equal(
    (await b.from("trade_queue_events").select("id")).data.length,
    0,
  );
  assert.ok(
    (await a.from("trade_queue_events").insert({ queue_id: queueId })).error,
  );
  const blockedRemove = await a.rpc("archive_wallets", {
    p_wallets: [walletId],
  });
  assert.equal(blockedRemove.error?.code, "P0002");
  assert.ifError(
    (
      await admin
        .from("trade_queues")
        .update({ status: "Stopped" })
        .eq("id", queueId)
    ).error,
  );
  assert.ok((await b.rpc("archive_wallets", { p_wallets: [walletId] })).error);
  assert.ok(
    (await anon.rpc("archive_wallets", { p_wallets: [walletId] })).error,
  );
  const removed = await a.rpc("archive_wallets", { p_wallets: [walletId] });
  assert.ifError(removed.error);
  assert.equal(removed.data, 1);
  assert.equal(
    (await a.rpc("archive_wallets", { p_wallets: [walletId] })).data,
    0,
  );
  let archived = await a.rpc("get_workspace");
  assert.ifError(archived.error);
  assert.equal(archived.data.wallets[0].archived, true);
  assert.equal(archived.data.wallets[0].enabled, false);
  assert.deepEqual(archived.data.preferences.selectedWallets, []);
  assert.equal(
    (await a.from("bridge_transfers").select("id")).data.length,
    1,
    "History must survive removal",
  );
  const omitted = await a.rpc("save_workspace", {
    p_document: { ...document, wallets: [] },
    p_expected_revision: archived.data.revision,
  });
  assert.ifError(omitted.error);
  archived = await a.rpc("get_workspace");
  assert.equal(
    archived.data.wallets.length,
    1,
    "Old clients must not cascade-delete wallet history",
  );
  assert.equal(archived.data.wallets[0].archived, true);
  assert.ok(
    (await a.rpc("get_workspace_before_archive")).error,
    "Private RPC base must not bypass archive fields",
  );
  const restored = await a.rpc("archive_wallets", {
    p_wallets: [walletId],
    p_restore: true,
  });
  assert.ifError(restored.error);
  assert.equal(restored.data, 1);
  const active = await a.rpc("get_workspace");
  assert.equal(active.data.wallets[0].archived, false);
  assert.equal(active.data.wallets[0].enabled, false);
  console.log(
    "PASS: Auth/RLS, protected financial/ownership/bridge records, atomic queue claims, recoverable wallet removal/restoration, active-operation block, and history protection against old clients.",
  );
} catch (error) {
  console.error(
    "Cloud verification failed:",
    error.code ?? error.name,
    error.message?.replace(/sb_[A-Za-z0-9_-]+/g, "[REDACTED]"),
  );
  process.exitCode = 1;
} finally {
  for (const id of ids) {
    const { error } = await admin.auth.admin.deleteUser(id);
    if (error) {
      console.error("Temporary account cleanup failed");
      process.exitCode = 1;
    }
  }
  console.log("Temporary verification accounts and workspace rows removed.");
}
