import fs from "node:fs";
import crypto from "node:crypto";
import postgres from "postgres";
process.loadEnvFile(".env.deploy.local");
const project = JSON.parse(fs.readFileSync(".vercel/project.json", "utf8"));
let token = process.env.QUEUE_WORKER_SECRET;
if (!token) {
  token = crypto.randomBytes(32).toString("hex");
  fs.appendFileSync(".env.deploy.local", `\nQUEUE_WORKER_SECRET=${token}\n`, {
    mode: 0o600,
  });
}
const config = {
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
};
const sql = postgres(config);
try {
  const [{ project_ref: ref }] =
    await sql`select (select regexp_replace(current_setting('app.settings.api_external_url',true),'https://([^.]+).*','\\1')) as project_ref`;
  // Host/pooler user is tied to the user-confirmed project; never configure another Supabase.
  if (
    !(config.user ?? "").includes("azxsczwrsiqzoznraqfc") &&
    !(config.host ?? "").includes("azxsczwrsiqzoznraqfc") &&
    ref !== "azxsczwrsiqzoznraqfc"
  )
    throw Error("Unexpected Supabase project");
  const response = await fetch(
    `https://api.vercel.com/v10/projects/${project.projectId}/env?teamId=${project.orgId}&upsert=true`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.VERCEL_TOKEN}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        key: "QUEUE_WORKER_SECRET",
        value: token,
        type: "encrypted",
        target: ["production"],
      }),
    },
  );
  if (!response.ok) throw Error(`Vercel configuration HTTP ${response.status}`);
  await sql.begin(async (tx) => {
    const existing =
      await tx`select id from vault.secrets where name='polydesk_queue_worker_secret'`;
    if (existing.length)
      await tx`select vault.update_secret(${existing[0].id},${token},'polydesk_queue_worker_secret','PolyDesk background queue authentication')`;
    else
      await tx`select vault.create_secret(${token},'polydesk_queue_worker_secret','PolyDesk background queue authentication')`;
    await tx`update public.trade_queue_service set enabled=true where id`;
  });
  console.log(
    "Background queue authentication configured in Vercel and Supabase Vault. No credentials printed.",
  );
} catch (e) {
  console.error(
    "Worker configuration failed:",
    e instanceof Error ? e.message : "Unknown error",
  );
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 3 });
}
