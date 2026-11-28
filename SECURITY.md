# PolyDesk security boundaries

- Supabase publishable key is public by design; it confers no cross-account access. All user tables have RLS. Anonymous users cannot access private rows or workspace RPCs.
- Server-side session checks use verified Supabase claims. Authenticated responses are private/no-store. Mutations validate the browser Origin against the public Host, including reverse-proxy deployments.
- `SUPABASE_SECRET_KEY` is imported through a `server-only` module. It is used only after verifying the requesting user and the wallet's ownership within that user's workspace. Financial writes have no authenticated-user grant; only verified server adapters can publish financial snapshots.
- Wallet private keys, seed phrases and raw transaction signing are never handled by the application server. Signatures and exact transfers are approved in the user's wallet. CLOB credentials are ephemeral and never stored in ordinary database tables, browser storage, logs or Git.
- Metadata synchronization excludes cash, positions, orders, transfers, history and service keys. Versions prevent a stale device from silently overwriting a newer workspace. Financial snapshots are applied atomically by a service-role-only RPC.
- Transfer records require a successful Polygon receipt, two confirmations and a matching pUSD Transfer event involving the user's saved wallet. A venue acceptance response is not treated as final on-chain settlement.
- PostgreSQL migration connections validate the Supabase certificate and hostname. Database passwords are not placed in command-line arguments. The migration ledger verifies file checksums.
- Environment files, private SSH keys, `.vercel`, local tools, screenshots, test traces and build outputs are ignored by Git. `npm run check:secrets` checks tracked source before publication.
- Test fixtures are confined to tests. Cloud/browser tests create isolated temporary users and clean them up. Tests never submit real money-moving transactions.
- A working Auth/market-data integration does not establish that a particular wallet has balance, approvals, gas or regional eligibility for a trade. Venue rejection and wallet cancellation are reported as failures, never replaced with simulated fills.
