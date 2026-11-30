import { z } from "zod";
import type { SessionKey } from "@polymarket/client";

const credentials = z.object({
  key: z.string().min(1).max(200),
  secret: z.string().min(1).max(500),
  passphrase: z.string().min(1).max(500),
});
export const savedSessionSchema = z.object({
  key: z.string().regex(/^0x[0-9a-fA-F]{64}$/),
  credentials,
  ownerCredentials: credentials,
});
export type SavedSession = z.infer<typeof savedSessionSchema>;

/** Persist only the precise CLOB grant, never an owner or an ALL-venues key. */
export function clobGrant(
  sessions: SessionKey[],
  address: string,
  now = Date.now(),
) {
  return sessions.find(
    (s) =>
      s.address.toLowerCase() === address.toLowerCase() &&
      s.scopes.length === 1 &&
      s.scopes[0] === "CLOB" &&
      s.validUntil * 1000 > now + 30000,
  );
}
