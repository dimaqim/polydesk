import {
  concatHex,
  encodeAbiParameters,
  encodePacked,
  getContractAddress,
  keccak256,
  padHex,
  toHex,
  type Address,
  type Hex,
} from "viem";
import {
  production,
  WalletType,
  type WalletDerivationConfig,
} from "@polymarket/client";

/** Adapted from @polymarket/client, Copyright (c) 2026 Polymarket (MIT).
 * Full license: public/licenses/polymarket-sdk.txt.
 * CREATE2 derivations from the official @polymarket/client 0.20.1 wallet resolver.
 * Uses the SDK's production factories rather than accepting an arbitrary funder.
 * https://docs.polymarket.com/trading/wallets-auth
 */
export function ownerWallets(owner: Address) {
  const c = (
    production as typeof production & {
      walletDerivation: WalletDerivationConfig;
    }
  ).walletDerivation;
  const args = encodeAbiParameters(
    [{ type: "address" }, { type: "bytes32" }],
    [c.depositWalletFactory, padHex(owner, { size: 32 })],
  );
  const create = (factory: Address, hash: Hex, salt: Hex) =>
    getContractAddress({
      opcode: "CREATE2",
      from: factory,
      bytecodeHash: hash,
      salt,
    });
  const length = BigInt((args.length - 2) / 2);
  const uups = keccak256(
    concatHex([
      toHex(0x61003d3d8160233d3973n + (length << 56n), { size: 10 }),
      c.depositWalletImplementation,
      "0x6009",
      "0x5155f3363d3d373d3d363d7f360894a13ba1a3210667c828492db98dca3e2076",
      "0xcc3735a920a3ca505d382bbc545af43d6000803e6038573d6000fd5b3d6000f3",
      args,
    ]),
  );
  const beacon = keccak256(
    concatHex([
      toHex(0x6100523d8160233d3973n + (length << 56n), { size: 10 }),
      c.depositWalletBeacon,
      "0x60195155f3363d3d373d3d363d602036600436635c60da",
      "0x1b60e01b36527fa3f0ad74e5423aebfd80d3ef4346578335a9a72aeaee59ff6c",
      "0xb3582b35133d50545afa5036515af43d6000803e604d573d6000fd5b3d6000f3",
      args,
    ]),
  );
  const proxyCode =
    `0x3d3d606380380380913d393d73${c.proxyFactory.slice(2).toLowerCase()}5af4602a57600080fd5b602d8060366000396000f3363d3d373d3d3d363d73${c.proxyImplementation.slice(2).toLowerCase()}5af43d82803e903d91602b57fd5bf352e831dd00000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000000` as Hex;
  return [
    {
      address: create(c.depositWalletFactory, beacon, keccak256(args)),
      type: WalletType.DEPOSIT_WALLET,
    },
    {
      address: create(c.depositWalletFactory, uups, keccak256(args)),
      type: WalletType.DEPOSIT_WALLET,
    },
    {
      address: create(
        c.safeFactory,
        c.safeInitCodeHash,
        keccak256(encodeAbiParameters([{ type: "address" }], [owner])),
      ),
      type: WalletType.GNOSIS_SAFE,
    },
    {
      address: create(
        c.proxyFactory,
        keccak256(proxyCode),
        keccak256(encodePacked(["address"], [owner])),
      ),
      type: WalletType.POLY_PROXY,
    },
  ];
}
export function ownerWalletType(owner: Address, wallet: string) {
  return ownerWallets(owner).find(
    (w) => w.address.toLowerCase() === wallet.toLowerCase(),
  )?.type;
}
export const walletTypeName = (type: number) =>
  type === WalletType.DEPOSIT_WALLET
    ? "Deposit Wallet"
    : type === WalletType.GNOSIS_SAFE
      ? "Safe Wallet"
      : type === WalletType.POLY_PROXY
        ? "Proxy Wallet"
        : "EOA";
