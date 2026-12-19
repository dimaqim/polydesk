// Recovery targets only. No order is displayed or submitted from this journal.
const memory = new Map<string, string[]>();
const key = (wallet: string) => `polydesk.order-reads:${wallet}`;
function read(wallet: string) {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(key(wallet)) ?? "[]");
  } catch {
    saved = [];
  }
  return [
    ...new Set([
      ...(memory.get(wallet) ?? []),
      ...(Array.isArray(saved)
        ? saved.filter(
            (id): id is string =>
              typeof id === "string" && id.length > 0 && id.length <= 200,
          )
        : []),
    ]),
  ].slice(-1000);
}
function write(wallet: string, ids: string[]) {
  memory.set(wallet, ids);
  try {
    if (ids.length) localStorage.setItem(key(wallet), JSON.stringify(ids));
    else localStorage.removeItem(key(wallet));
  } catch {
    /* Memory recovery remains available. */
  }
}
export function rememberOrderRead(wallet: string, id: string) {
  write(wallet, [...new Set([...read(wallet), id])].slice(-1000));
}
export function pendingOrderReads(wallet: string) {
  return read(wallet).slice(0, 100);
}
export function acknowledgeOrderReads(wallet: string, verified: string[]) {
  const done = new Set(verified);
  write(
    wallet,
    read(wallet).filter((id) => !done.has(id)),
  );
}
