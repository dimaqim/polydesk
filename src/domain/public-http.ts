import { lookup } from "node:dns";
import type { LookupFunction } from "node:net";
import { Agent, fetch } from "undici";

/** Try a different DNS address after a failed TCP/TLS connection, keeping SNI/TLS verification. */
export function addressLookup(
  attempt: number,
  resolve = lookup,
): LookupFunction {
  return (hostname, options, callback) => {
    // Vercel Functions have IPv4 egress. Including AAAA records here can make
    // every retry select an unreachable IPv6 address before any A record.
    resolve(hostname, { all: true, family: 4 }, (error, addresses) => {
      if (error) return callback(error, []);
      const ordered = addresses
        .filter((address) => address.family === 4)
        .sort((a, b) => a.address.localeCompare(b.address));
      const address = ordered[attempt % ordered.length];
      if (!address)
        return callback(
          Object.assign(new Error("DNS returned no addresses"), {
            code: "ENOTFOUND",
          }),
          [],
        );
      callback(null, options.all ? [address] : address.address, address.family);
    });
  };
}

const transports = Array.from(
  { length: 4 },
  (_, attempt) =>
    new Agent({
      connect: { timeout: 2000, lookup: addressLookup(attempt) },
    }),
);

export async function publicJson(url: string, optional = false) {
  for (let attempt = 0; attempt < transports.length; attempt++) {
    try {
      const response = await fetch(url, {
        dispatcher: transports[attempt],
        signal: AbortSignal.timeout(2800),
        redirect: "error",
      });
      if (response.status === 404) {
        await response.body?.cancel();
        if (optional) return null;
        throw Error("Событие не найдено в Polymarket. Проверьте ссылку.");
      }
      if (!response.ok) {
        await response.body?.cancel();
        if (response.status >= 500 && attempt < transports.length - 1) continue;
        throw Error(
          response.status === 429
            ? "Polymarket временно ограничил запросы. Повторите попытку чуть позже."
            : `Polymarket не ответил на запрос (HTTP ${response.status}). Повторите попытку.`,
        );
      }
      return await response.json();
    } catch (error) {
      // HTTP errors are authoritative; only transport failures need another address.
      if (error instanceof Error && /Polymarket/.test(error.message))
        throw error;
      if (attempt === transports.length - 1) throw error;
    }
  }
  throw Error("Не удалось подключиться к Polymarket.");
}
