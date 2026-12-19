import fs from "node:fs";
import { execFileSync } from "node:child_process";
const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter(Boolean);
const patterns = [
  /sb_secret_[A-Za-z0-9_-]{15,}/,
  /vcp_[A-Za-z0-9]{20,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,
  /-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----/,
  /postgres(?:ql)?:\/\/[^\s:]+:[^\s@]+@/,
];
const blocked = [];
for (const file of files) {
  if (!fs.existsSync(file) || fs.statSync(file).size > 3000000) continue;
  const content = fs.readFileSync(file, "utf8");
  if (patterns.some((pattern) => pattern.test(content))) blocked.push(file);
}
if (blocked.length) {
  console.error("Secret-like content in tracked files:", blocked.join(", "));
  process.exitCode = 1;
} else
  console.log(
    `No secret keys or private keys found in ${files.length} tracked files.`,
  );
