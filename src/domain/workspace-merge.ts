import { workspaceDocument, type CloudDocument } from "./cloud";
import { preserveLiveMarkets } from "./live-market";
import { newestDraft } from "./trade-draft";
import type { State } from "./types";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
function changed<T>(base: T, local: T, remote: T): T {
  return same(base, local) ? remote : local;
}

/** Reapply local metadata edits to a fresh server read; money always comes from the server. */
export function rebaseWorkspace(
  base: CloudDocument,
  local: State,
  remote: State,
): State {
  const next = workspaceDocument(local);
  const settings = { ...remote.settings };
  for (const key of Object.keys(
    next.preferences.settings,
  ) as (keyof State["settings"])[]) {
    if (key === "tradeDrafts" || key === "hiddenPositions") continue;
    if (!same(base.preferences.settings[key], next.preferences.settings[key]))
      Object.assign(settings, { [key]: next.preferences.settings[key] });
  }
  const hiddenPositions = new Set(remote.settings.hiddenPositions ?? []);
  for (const id of local.settings.hiddenPositions ?? [])
    if (!base.preferences.settings.hiddenPositions?.includes(id))
      hiddenPositions.add(id);
  for (const id of base.preferences.settings.hiddenPositions ?? [])
    if (!local.settings.hiddenPositions?.includes(id))
      hiddenPositions.delete(id);
  if (remote.settings.hiddenPositions || local.settings.hiddenPositions)
    settings.hiddenPositions = [...hiddenPositions];
  const drafts = { ...remote.settings.tradeDrafts };
  for (const [id, draft] of Object.entries(local.settings.tradeDrafts ?? {}))
    if (!same(base.preferences.settings.tradeDrafts?.[id], draft))
      drafts[id] = newestDraft(draft, drafts[id])!;
  if (Object.keys(drafts).length)
    settings.tradeDrafts = Object.fromEntries(
      Object.entries(drafts)
        .sort((a, b) => b[1].updatedAt - a[1].updatedAt)
        .slice(0, 102),
    );
  const wallets = [...remote.wallets];
  for (const wallet of next.wallets) {
    const before = base.wallets.find((item) => item.id === wallet.id);
    const index = wallets.findIndex((item) => item.id === wallet.id);
    if (index < 0) {
      // A concurrently archived/deleted account must not be silently resurrected.
      if (!before)
        wallets.push(local.wallets.find((item) => item.id === wallet.id)!);
      continue;
    }
    for (const key of Object.keys(wallet) as (keyof typeof wallet)[])
      if (!same(before?.[key], wallet[key]))
        Object.assign((wallets[index] = { ...wallets[index] }), {
          [key]: wallet[key],
        });
  }
  const markets = [...remote.markets];
  for (const market of next.markets) {
    if (
      same(
        base.markets.find((item) => item.id === market.id),
        market,
      )
    )
      continue;
    const index = markets.findIndex((item) => item.id === market.id);
    if (index < 0) markets.push(market);
    else markets[index] = market;
  }
  const hidden = new Set(remote.hiddenMarkets);
  for (const id of local.hiddenMarkets)
    if (!base.preferences.hiddenMarkets.includes(id)) hidden.add(id);
  for (const id of base.preferences.hiddenMarkets)
    if (!local.hiddenMarkets.includes(id)) hidden.delete(id);
  const active = new Set(
    wallets.filter((wallet) => !wallet.archived).map((wallet) => wallet.id),
  );
  return {
    ...remote,
    treasury: local.treasury,
    settings,
    wallets,
    markets: preserveLiveMarkets(local.markets, markets),
    hiddenMarkets: [...hidden],
    selectedWallets: changed(
      base.preferences.selectedWallets,
      local.selectedWallets,
      remote.selectedWallets,
    ).filter((id) => active.has(id)),
    groups: changed(base.preferences.groups, local.groups, remote.groups),
  };
}
