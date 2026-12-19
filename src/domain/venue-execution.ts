export interface VenueExecution {
  id: string;
  walletId: string;
  walletName: string;
  assetId: string;
  market: string;
  eventSlug: string;
  outcome: string;
  side: "BUY" | "SELL";
  quantity: number;
  price: number;
  time: number;
  transactionHash: string;
}
