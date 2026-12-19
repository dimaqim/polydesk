import { DEFAULT_SETTINGS, emptyWorkspace } from "./empty";
import { migrate } from "./persistence";
import type { State } from "./types";
export type CloudDocument = ReturnType<typeof workspaceDocument>;
export function workspaceDocument(data: State) {
  return {
    preferences: {
      settings: data.settings,
      selectedWallets: data.selectedWallets,
      groups: data.groups,
      hiddenMarkets: data.hiddenMarkets,
    },
    wallets: data.wallets.map((w) => ({
      id: w.id,
      name: w.name,
      tradingWalletAddress: w.tradingWalletAddress,
      signerAddress: w.signerAddress,
      walletType: w.walletType,
      enabled: w.enabled,
      color: w.color,
    })),
    markets: data.markets
      .filter((m) => m.source === "polymarket")
      .map((market) => ({
        ...market,
        outcomes: market.outcomes.map((outcome) => {
          const copy = { ...outcome };
          delete copy.quoteUpdatedAt;
          return copy;
        }),
      })),
  };
}
function withoutNulls(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutNulls);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, v]) => v !== null)
        .map(([k, v]) => [k, withoutNulls(v)]),
    );
  return value;
}
export function workspaceFromCloud(raw: unknown): {
  id: string;
  revision: number;
  data: State;
} {
  const source = withoutNulls(raw) as {
    id: string;
    revision: number;
    preferences?: Partial<State>;
    wallets: State["wallets"];
    markets: State["markets"];
    orders: State["orders"];
    positions: State["positions"];
    funding: State["funding"];
    snapshots: State["snapshots"];
    activity: State["activity"];
  };
  if (
    !source ||
    typeof source.id !== "string" ||
    !Number.isSafeInteger(source.revision)
  )
    throw Error("Сервер вернул некорректное рабочее пространство.");
  const preferences = source.preferences ?? {};
  const data = migrate(
    {
      ...emptyWorkspace(),
      ...source,
      ...preferences,
      settings: { ...DEFAULT_SETTINGS, ...preferences.settings },
    },
    { venueSnapshots: true },
  );
  const activeIds = new Set(
    data.wallets.filter((w) => !w.archived).map((w) => w.id),
  );
  data.selectedWallets = data.selectedWallets.filter((id) => activeIds.has(id));
  data.groups = data.groups.map((g) => ({
    ...g,
    wallets: g.wallets.filter((id) => activeIds.has(id)),
  }));
  return { id: source.id, revision: source.revision, data };
}
export async function fetchWorkspace() {
  const response = await fetch("/api/workspace", {
    cache: "no-store",
    signal: AbortSignal.timeout(25000),
  });
  const result = await response.json();
  if (!response.ok)
    throw Error(result.error ?? "Не удалось загрузить рабочее пространство.");
  return workspaceFromCloud(result);
}
export async function saveWorkspace(document: CloudDocument, revision: number) {
  const body = JSON.stringify({ document, revision });
  const response = await fetch("/api/workspace", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: new TextEncoder().encode(body).length < 60000,
    signal: AbortSignal.timeout(25000),
  });
  const result = await response.json();
  if (!response.ok)
    throw Object.assign(
      Error(result.error ?? "Изменения не сохранены. Повторите попытку."),
      { conflict: response.status === 409 },
    );
  return result.revision as number;
}
