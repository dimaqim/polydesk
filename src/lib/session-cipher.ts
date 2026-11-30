import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey(value: string | undefined) {
  if (!value || !/^[a-f0-9]{64}$/i.test(value))
    throw Error("Хранилище торгового доступа не настроено.");
  return Buffer.from(value, "hex");
}

/** Authenticated encryption binds a secret to one user, workspace and wallet. */
export function sealSession(value: unknown, context: string, key?: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(key), iv);
  cipher.setAAD(Buffer.from(context));
  const data = Buffer.concat([
    cipher.update(JSON.stringify(value), "utf8"),
    cipher.final(),
  ]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString("base64");
}

export function openSession(
  value: string,
  context: string,
  key?: string,
): unknown {
  const data = Buffer.from(value, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    encryptionKey(key),
    data.subarray(0, 12),
  );
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(data.subarray(12, 28));
  return JSON.parse(
    Buffer.concat([
      decipher.update(data.subarray(28)),
      decipher.final(),
    ]).toString("utf8"),
  );
}
