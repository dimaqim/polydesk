# PolyDesk product

Private local multi-wallet prediction-market terminal. Eight sections: Overview, Wallets, Trade, Orders, Positions, Funding, Activity, Settings. Russian interface. Automation and Overview Quick trade were explicitly removed by the user.

Market discovery uses validated public Polymarket event/market/sports/esports URLs. Gamma provides metadata and image URLs; CLOB provides available books and history. Quotes are snapshots with explicit refresh, absent upstream data is not fabricated. User-provided CS2 events are supported, with the main match selected before map markets.

The wallet/order/funding engine remains local, with no real accounts, signing, on-chain transfers or live exchange order submission. Repeated demo labels were removed at the user's request; this does not change the execution model. Retain risk limits, reservations, finite shared liquidity, individual results, cancel/replace, exits, versioned persistence and import/export.

Trade allocation is open by default: wallet checks and per-wallet amounts are visible in the form. A market can be removed from the catalog after confirmation while its historical pricing records remain available to positions and journal entries. Opening its URL restores it. Sidebar width persists.

For visual decisions and constraints use DESIGN.md; validation is recorded in QA.md.
