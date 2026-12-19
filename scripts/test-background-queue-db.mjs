import assert from "node:assert/strict";
import fs from "node:fs";
import crypto from "node:crypto";
import postgres from "postgres";
import { createClient } from "@supabase/supabase-js";
process.loadEnvFile(".env.local");
process.loadEnvFile(".env.deploy.local");
assert.equal(
  new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).hostname,
  "azxsczwrsiqzoznraqfc.supabase.co",
);
const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SECRET_KEY,
  { auth: { persistSession: false, autoRefreshToken: false } },
);
const sql = postgres({
  host: process.env.SUPABASE_DB_HOST,
  port: 5432,
  user: process.env.SUPABASE_DB_USER,
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: {
    rejectUnauthorized: true,
    ca: fs.readFileSync("supabase/certs/prod-ca-2021.crt", "utf8"),
  },
  max: 1,
  connect_timeout: 15,
  onnotice: () => {},
});
let user;
const rollback = new Error("Rollback disposable uncommitted queue");
try {
  const created = await admin.auth.admin.createUser({
    email: `queue-db-${crypto.randomUUID()}@polydesk.invalid`,
    password: crypto.randomBytes(32).toString("base64url"),
    email_confirm: true,
  });
  assert.ifError(created.error);
  user = created.data.user.id;
  try {
    await sql.begin(async (tx) => {
      const id = crypto.randomUUID(),
        ws = crypto.randomUUID(),
        a = crypto.randomUUID(),
        b = crypto.randomUUID(),
        wallet = crypto.randomUUID(),
        address = "0x" + "1".repeat(40);
      await tx`insert into public.workspaces(id,owner_id) values(${ws},${user})`;
      await tx`insert into public.wallets(workspace_id,id,name,address,signer_address,enabled) values(${ws},${wallet},'Disposable queue metadata',${address},${address},false)`;
      const steps = [
        {
          walletId: wallet,
          address,
          owner: address,
          name: "Test",
          size: "10",
          budget: "5",
          spend: "5",
          status: "Ready",
        },
      ];
      await tx`insert into public.trade_queues(id,workspace_id,plan,steps,status,execution) values(${id},${ws},${tx.json({ user, workspace: ws, steps })},${tx.json(steps)},'Running','server')`;
      let q = (
        await tx`select * from public.lease_background_queue(${a},${id})`
      )[0];
      assert.equal(q.id, id);
      assert.equal(
        (await tx`select public.lease_background_queue(${b},${id}) as q`)[0].q,
        null,
      );
      const expected = "0x" + "a".repeat(64);
      q = (
        await tx`select * from public.prepare_background_submission(${id},${a},${q.revision},${expected},'disposable test metadata, not a signature',${address})`
      )[0];
      assert.equal(q.steps[0].orderId, expected);
      assert.equal(
        (
          await tx`select public.prepare_background_submission(${id},${a},${q.revision},${expected},'must not replace',${address}) as q`
        )[0].q,
        null,
      );
      assert.equal(
        (
          await tx`select count(*)::int as n from public.trade_queue_submissions where queue_id=${id}`
        )[0].n,
        1,
      );
      assert.equal(
        (await tx`select public.mark_background_post(${id},${a},0) as ok`)[0]
          .ok,
        false,
      );
      await tx`update public.wallets set enabled=true where workspace_id=${ws} and id=${wallet}`;
      assert.equal(
        (await tx`select public.mark_background_post(${id},${a},0) as ok`)[0]
          .ok,
        true,
      );
      assert.equal(
        (await tx`select public.mark_background_post(${id},${a},0) as ok`)[0]
          .ok,
        false,
      );
      q = (
        await tx`select * from public.update_trade_queue(${id},${q.revision},'Paused',0,${tx.json(q.steps)})`
      )[0];
      assert.equal(
        (await tx`select public.mark_background_post(${id},${a},0) as ok`)[0]
          .ok,
        false,
      );
      assert.equal(
        (
          await tx`select public.update_background_queue(${id},${a},0,'Running',0,${tx.json(q.steps)}) as q`
        )[0].q,
        null,
      );
      await tx`update public.trade_queue_workers set lease_until=now()-interval '1 second' where queue_id=${id}`;
      assert.equal(
        (await tx`select id from public.lease_background_queue(${b},${id})`)[0]
          .id,
        id,
      );
      assert.equal(
        (
          await tx`select public.update_background_queue(${id},${a},${q.revision},'Running',0,${tx.json(q.steps)}) as q`
        )[0].q,
        null,
      );
      for (const role of ["anon", "authenticated"]) {
        for (const table of [
          "trade_queue_workers",
          "trade_queue_submissions",
          "trade_queue_service",
        ])
          assert.equal(
            (
              await tx`select has_table_privilege(${role},${"public." + table},'SELECT') as ok`
            )[0].ok,
            false,
          );
        assert.equal(
          (
            await tx`select has_function_privilege(${role},'public.lease_background_queue(uuid,uuid)','EXECUTE') as ok`
          )[0].ok,
          false,
        );
      }
      throw rollback; // Cron and API workers never see this queue; no financial request can be sent.
    });
  } catch (e) {
    if (e !== rollback) throw e;
  }
  const jobs =
    await sql`select active,schedule from cron.job where jobname='polydesk-background-limit-queues'`;
  assert.equal(jobs[0]?.active, true);
  assert.equal(jobs[0]?.schedule, "10 seconds");
  console.log(
    "PASS: exclusive leases, immutable payload, disabled-wallet guard, pause, CAS, lease expiry, private storage and active scheduler. All queue fixtures rolled back; no orders sent.",
  );
} catch (e) {
  console.error("Background queue DB checks failed:", e.code ?? e.name);
  process.exitCode = 1;
} finally {
  if (user) assert.ifError((await admin.auth.admin.deleteUser(user)).error);
  await sql.end({ timeout: 3 });
}
