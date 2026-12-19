import fs from "node:fs";
import crypto from "node:crypto";
import postgres from "postgres";
// Deployment secrets are read locally, never passed as command-line arguments.
if (fs.existsSync(".env.deploy.local"))
  process.loadEnvFile(".env.deploy.local");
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
try {
  await sql`create schema if not exists supabase_migrations`;
  await sql`create table if not exists supabase_migrations.polydesk_migrations(version text primary key,checksum text not null,applied_at timestamptz not null default now())`;
  for (const name of fs
    .readdirSync("supabase/migrations")
    .filter((n) => n.endsWith(".sql"))
    .sort()) {
    const source = fs.readFileSync("supabase/migrations/" + name, "utf8"),
      checksum = crypto.createHash("sha256").update(source).digest("hex");
    const applied =
      await sql`select checksum from supabase_migrations.polydesk_migrations where version=${name}`;
    if (applied.length) {
      if (applied[0].checksum !== checksum)
        throw new Error("Previously applied migration checksum mismatch");
      console.log("Already applied: " + name);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(source);
      await tx`insert into supabase_migrations.polydesk_migrations(version,checksum) values(${name},${checksum})`;
    });
    console.log("Applied: " + name);
  }
} catch (e) {
  console.error("Migration failed:", e.code ?? e.name);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 3 });
}
