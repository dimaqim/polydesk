# PolyDesk product

Private multi-wallet Polymarket terminal with Supabase Auth, PostgreSQL and RLS. Six sections: Overview, Wallets, Account map, Trade, My bets, Funding. My bets contains order, holding, execution and journal tabs. Russian interface. New users start with empty data. Production never loads demo financial state. The operator's short guide is [Памятка PolyDesk.md](Памятка%20PolyDesk.md).

Account map groups connections by recorded owner address rather than mutable names. It distinguishes MetaMask owners, Polymarket trading addresses, Main as funding source, active trading sessions and archived connections. Main address, network and token are account preferences; balances are fetched fresh without requesting MetaMask on reload. Permissions to send money are not saved as metadata.

Deposit Wallet trading uses a CLOB-only session key encrypted in the server vault. After login the app validates and restores the existing grant. Ordinary orders and cancellation of the session's own orders do not require repeated owner signatures. Missing, revoked or expired access shows an explicit setup action instead of silently falling back to MetaMask. Owner keys and seed phrases are never stored. Funding and withdrawals require separate owner approval; session keys cannot withdraw. Safe/Proxy accounts do not get unsupported session delegation.

Market discovery validates public Polymarket URLs. Esports supports match and map winners; basketball supports full-match moneyline. Quotes, books, fills, balances and positions come from upstream sources. Financial writes are server-only and verified; the estimate engine never executes trades or fabricates settlement. Limits, reservations and order-queue protections remain enforced. Limit orders require matching liquidity; immediate execution is not guaranteed.

Deleting a catalog event removes its markets together after confirmation while preserving records required by positions and history. Navigation remains accessible when a wallet side panel narrows the window. Modals are centered; long addresses wrap. The interface uses self-hosted Onest, Golos Text numerals and IBM Plex Mono identifiers.

See README.md for operation, SECURITY.md for authorization boundaries and DESIGN.md for visual constraints.
