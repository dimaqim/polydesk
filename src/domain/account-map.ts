import type { Wallet } from "./types";
import { compareWalletNames } from "./wallet-order";

/** Group by the owner address, never by a mutable account name. */
export function accountMap(wallets: Wallet[], mainAddress = "") {
  const groups = new Map<
    string,
    {
      owner: string;
      name: string;
      main: boolean;
      trading: Wallet[];
      archived: Wallet[];
    }
  >();
  const address = mainAddress.toLowerCase();
  for (const wallet of wallets) {
    const owner = wallet.signerAddress;
    if (!/^0x[0-9a-fA-F]{40}$/.test(owner)) continue;
    const key = owner.toLowerCase();
    const main = key === address;
    const name =
      main || (!address && /^main$/i.test(wallet.name.trim()))
        ? "1"
        : wallet.name;
    let group = groups.get(key);
    if (!group) {
      group = {
        owner,
        name,
        main,
        trading: [],
        archived: [],
      };
      groups.set(key, group);
    }
    if (!wallet.archived) {
      group.trading.push(wallet);
      if (!main) group.name = name;
    } else {
      group.archived.push(wallet);
      if (
        !main &&
        !group.trading.length &&
        wallet.tradingWalletAddress.toLowerCase() === key
      )
        group.name = name;
    }
  }
  if (mainAddress && !groups.has(mainAddress.toLowerCase()))
    groups.set(mainAddress.toLowerCase(), {
      owner: mainAddress,
      name: "1",
      main: true,
      trading: [],
      archived: [],
    });
  return [...groups.values()].sort(
    (a, b) =>
      Number(b.main) - Number(a.main) || compareWalletNames(a.name, b.name),
  );
}
