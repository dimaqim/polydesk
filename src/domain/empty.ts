import type { Settings, State } from "./types";
export const DEFAULT_SETTINGS: Settings = {
  defaultAmount: 100,
  defaultOrderType: "Market",
  slippage: 2,
  feeBps: 0,
  maxOrder: 10000,
  maxGroup: 50000,
  maxWallet: 20000,
  maxDeviation: 20,
  dailyLimit: 50000,
  compact: false,
  notifications: true,
};
export function emptyWorkspace(): State {
  return {
    schemaVersion: 1,
    hiddenMarkets: [],
    wallets: [],
    groups: [],
    treasury: 0,
    markets: [],
    orders: [],
    positions: [],
    funding: [],
    rules: [],
    activity: [],
    snapshots: [],
    selectedWallets: [],
    settings: { ...DEFAULT_SETTINGS },
    processed: [],
  };
}
