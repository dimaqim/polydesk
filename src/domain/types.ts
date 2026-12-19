export type Side = "Buy" | "Sell";
export type OrderType = "Market" | "Limit";
export type TIF = "GTC" | "GTD" | "FOK" | "FAK";
export type OrderStatus =
  "Filled" | "Partial" | "Open" | "Rejected" | "Cancelled" | "Expired";
export interface Wallet {
  archived?: boolean;
  id: string;
  name: string;
  signerAddress: string;
  tradingWalletAddress: string;
  walletType: "demo" | "watch" | "injected";
  connectionStatus: "Demo" | "Watching" | "Connected";
  signingMode: "simulated" | "none" | "wallet";
  balanceKnown?: boolean;
  syncedAt?: string;
  syncError?: string;
  enabled: boolean;
  cash: number;
  realized: number;
  color: string;
}
export interface WalletGroup {
  id: string;
  name: string;
  wallets: string[];
}
export interface Level {
  price: number;
  quantity: number;
}
export interface Outcome {
  /** Browser-only timestamp of the last validated stream book. */
  quoteUpdatedAt?: number;
  id: string;
  tokenId?: string;
  name: string;
  price: number;
  initialPrice: number;
  bids: Level[];
  asks: Level[];
  history: { time: number; value: number }[];
}
export interface Market {
  version?: "v1" | "v2";
  source?: "polymarket";
  eventSlug?: string;
  eventTitle?: string;
  sportsMarketType?: string;
  groupTitle?: string;
  line?: string;
  teams?: { name: string; abbreviation?: string; logo?: string }[];
  score?: string;
  period?: string;
  fetchedAt?: string;
  starts?: string;
  eventState?: "Live" | "Upcoming" | "Ended";
  acceptingOrders?: boolean;
  volumeKnown?: boolean;
  icon?: string;
  id: string;
  slug: string;
  name: string;
  shortName: string;
  category: string;
  symbol: string;
  color: string;
  ends: string;
  status: "Open" | "Closed";
  volume: number;
  outcomes: Outcome[];
}
export interface Fill {
  id: string;
  orderId: string;
  walletId: string;
  quantity: number;
  price: number;
  fee: number;
  time: string;
}
export interface Order {
  /** Original venue share estimate retained when a budget BUY receives extra shares. */
  originalQuantity?: number;
  id: string;
  batchId: string;
  walletId: string;
  marketId: string;
  outcomeId: string;
  side: Side;
  type: OrderType;
  tif: TIF;
  price: number;
  quantity: number;
  filled: number;
  remaining: number;
  status: OrderStatus;
  active: boolean;
  feeBps: number;
  fee: number;
  averagePrice: number;
  created: string;
  expires?: string;
  source: string;
  reason?: string;
  history: { time: string; status: string }[];
  fills: Fill[];
}
export interface Position {
  id: string;
  walletId: string;
  marketId: string;
  outcomeId: string;
  quantity: number;
  averageEntry: number;
  realized: number;
  status: "Open" | "Closed";
  fills: Fill[];
}
export interface FundingOperation {
  id: string;
  batchId: string;
  walletId: string;
  direction: "Deposit" | "Withdrawal";
  amount: number;
  fee: number;
  status: "Completed" | "Rejected";
  reason?: string;
  time: string;
}
export interface AutomationRule {
  id: string;
  name: string;
  marketId: string;
  outcomeId: string;
  side: Side;
  action?: "Trade" | "Cancel entries";
  sizing?: "Amount" | "Position %";
  maxPrice?: number;
  slippage?: number;
  trigger:
    "Price below" | "Price above" | "Time reached" | "PnL above" | "PnL below";
  threshold: number;
  wallets: string[];
  amount: number;
  enabled: boolean;
  fired: boolean;
  created: string;
  expires?: string;
  orderType: OrderType;
  limitPrice: number;
  maxSpread: number;
  minLiquidity: number;
  history: { time: string; description: string }[];
}
export interface ActivityEvent {
  id: string;
  time: string;
  type: string;
  walletId?: string;
  marketId?: string;
  description: string;
  status: string;
  amount?: number;
  ref?: string;
}
export interface Snapshot {
  time: number;
  equity: number;
  pnl: number;
}
export interface Settings {
  hiddenPositions?: string[];
  tradeDrafts?: Record<string, import("./trade-draft").TradeDraft>;
  fundingSource?: { address: string; chainId: number; token: string };
  defaultAmount: number;
  defaultOrderType: OrderType;
  slippage: number;
  feeBps: number;
  maxOrder: number;
  maxGroup: number;
  maxWallet: number;
  maxDeviation: number;
  dailyLimit: number;
  compact: boolean;
  notifications: boolean;
}
export interface State {
  schemaVersion: 1;
  hiddenMarkets: string[];
  wallets: Wallet[];
  groups: WalletGroup[];
  treasury: number;
  markets: Market[];
  orders: Order[];
  positions: Position[];
  funding: FundingOperation[];
  rules: AutomationRule[];
  activity: ActivityEvent[];
  snapshots: Snapshot[];
  selectedWallets: string[];
  settings: Settings;
  processed: string[];
}
export interface OrderRequest {
  id: string;
  marketId: string;
  outcomeId: string;
  side: Side;
  type: OrderType;
  tif: TIF;
  limitPrice: number;
  maxPrice: number;
  slippage: number;
  expires?: string;
  allocations: { walletId: string; amount: number }[];
  source?: string;
}
export interface FundingRequest {
  id: string;
  direction: "Deposit" | "Withdrawal";
  allocations: { walletId: string; amount: number }[];
}
export interface MarketDataProvider {
  findByUrl(url: string, state: State): Market;
}
export interface WalletProvider {
  create(state: State, name?: string): State;
}
export interface TradingProvider {
  execute(state: State, request: OrderRequest): State;
  cancel(state: State, ids: string[]): State;
}
export interface SigningProvider {
  mode: "simulated";
  sign(): never;
}
export interface FundingProvider {
  transfer(state: State, request: FundingRequest): State;
}
export interface PersistenceProvider {
  load(raw: unknown): State;
  serialize(state: State): string;
}
