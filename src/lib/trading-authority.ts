import "server-only";
import {
  createSecureClient,
  type ApiKeyCreds,
  type Signer,
} from "@polymarket/client";
import { adminSupabase } from "./supabase/admin";
import { openSession } from "./session-cipher";
import { clobGrant, savedSessionSchema } from "@/domain/saved-session";
import { polymarketEnvironment } from "@/domain/polymarket-environment";

type Account = {
  workspace_id: string;
  id: string;
  address: string;
  signer_address: string;
};
export const sessionContext = (user: string, wallet: Account) =>
  JSON.stringify([
    user,
    wallet.workspace_id,
    wallet.id,
    wallet.address.toLowerCase(),
    wallet.signer_address.toLowerCase(),
  ]);

/** SDK session-key listing is owner-only, even when a delegate can trade. */
export async function readOwnerSessionKeys(
  wallet: Account,
  credentials: ApiKeyCreds,
) {
  const refuse = async () => {
    throw Error("Server cannot sign owner operations");
  };
  const signer: Signer = {
    getAddress: async () =>
      wallet.signer_address as Awaited<ReturnType<Signer["getAddress"]>>,
    signMessage: refuse,
    signTypedData: refuse,
    sendTransaction: refuse,
  };
  const owner = await createSecureClient({
    environment: polymarketEnvironment,
    wallet: wallet.address,
    signer,
    credentials,
    fetch: (url, init) =>
      fetch(url, { ...init, signal: AbortSignal.timeout(12000) }),
  });
  if (owner.account.signerType !== "OWNER" || owner.account.walletType !== 3)
    throw Error("Invalid Deposit Wallet owner");
  return owner.fetchSessionKeys();
}

/** Call only after the route's authenticated wallet RLS and ownership-proof checks. */
export async function savedClobGrant(
  user: string,
  wallet: Account,
  address: string,
) {
  const { data: row, error } = await adminSupabase()
    .from("trading_session_vault")
    .select("*")
    .eq("workspace_id", wallet.workspace_id)
    .eq("wallet_id", wallet.id)
    .eq("user_id", user)
    .maybeSingle();
  if (error) throw error;
  if (
    !row ||
    row.address.toLowerCase() !== wallet.address.toLowerCase() ||
    row.owner_address.toLowerCase() !== wallet.signer_address.toLowerCase() ||
    row.session_address.toLowerCase() !== address.toLowerCase() ||
    Date.parse(row.valid_until) <= Date.now() + 30000
  )
    return undefined;
  const secret = savedSessionSchema.parse(
    openSession(
      row.ciphertext,
      sessionContext(user, wallet),
      process.env.TRADING_VAULT_KEY,
    ),
  );
  return clobGrant(
    await readOwnerSessionKeys(wallet, secret.ownerCredentials as ApiKeyCreds),
    address,
  );
}
