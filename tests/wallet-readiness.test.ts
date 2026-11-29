import { describe, it, expect, vi, afterEach } from "vitest";
import {
  createSecureClient,
  type Signer,
  type ApiKeyCreds,
} from "@polymarket/client";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { ownerWallets, ownerWalletType } from "../src/domain/wallet-identity";
import { issueProof, verifyProof } from "../src/lib/wallet-proof";
import {
  clearWalletSessions,
  ownerClients,
  tradingClients,
  walletSessionEpoch,
} from "../src/domain/wallet-sessions";
vi.mock("server-only", () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
  clearWalletSessions();
});
describe("Trading identity and authorization boundaries", () => {
  it("matches the pinned official SDK for all four deterministic owner wallet paths", async () => {
    const owner = privateKeyToAccount(generatePrivateKey()).address;
    const key = "00000000-0000-4000-8000-000000000001";
    for (const wallet of ownerWallets(owner)) {
      const client = await createSecureClient({
        wallet: wallet.address,
        signer: {
          getAddress: async () =>
            owner as Awaited<ReturnType<Signer["getAddress"]>>,
          signTypedData: async () => {
            throw Error("Unexpected signature");
          },
          signMessage: async () => {
            throw Error("Unexpected signature");
          },
          sendTransaction: async () => {
            throw Error("Unexpected transaction");
          },
        },
        credentials: {
          key: key as ApiKeyCreds["key"],
          secret: Buffer.alloc(32).toString("base64"),
          passphrase: "test",
        },
        fetch: async () => Response.json({ apiKeys: [key], deployed: true }),
      });
      expect(client.account.signerType).toBe("OWNER");
      expect(client.account.walletType).toBe(wallet.type);
    }
    expect(ownerWalletType(owner, owner)).toBeUndefined();
    expect(
      ownerWalletType(
        privateKeyToAccount(generatePrivateKey()).address,
        ownerWallets(owner)[0].address,
      ),
    ).toBeUndefined();
  });
  it("binds ownership signatures to user, wallet, signer, site and expiry; rejects tampering", async () => {
    vi.stubEnv("SUPABASE_SECRET_KEY", "unit-test-proof-signing-material");
    const owner = privateKeyToAccount(generatePrivateKey());
    const expected = {
      user: "user-one",
      id: "wallet-one",
      wallet: ownerWallets(owner.address)[0].address,
      signer: owner.address,
      origin: "https://polydesk.example",
    };
    const proof = issueProof(expected),
      signature = await owner.signMessage({ message: proof.message });
    expect(await verifyProof(proof.token, signature, expected)).toBe(true);
    for (const change of [
      { user: "user-two" },
      { id: "wallet-two" },
      { origin: "https://attacker.example" },
      { wallet: owner.address },
      { signer: privateKeyToAccount(generatePrivateKey()).address },
    ])
      expect(
        await verifyProof(proof.token, signature, { ...expected, ...change }),
      ).toBe(false);
    expect(await verifyProof(proof.token + "x", signature, expected)).toBe(
      false,
    );
    const other = privateKeyToAccount(generatePrivateKey());
    expect(
      await verifyProof(
        proof.token,
        await other.signMessage({ message: proof.message }),
        expected,
      ),
    ).toBe(false);
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 301000);
    expect(await verifyProof(proof.token, signature, expected)).toBe(false);
  });
  it("clears all owner and trade-only clients on logout and invalidates in-flight authorization", () => {
    const before = walletSessionEpoch();
    ownerClients.set("test", {} as never);
    tradingClients.set("test", {} as never);
    clearWalletSessions();
    expect(ownerClients.size).toBe(0);
    expect(tradingClients.size).toBe(0);
    expect(walletSessionEpoch()).toBeGreaterThan(before);
  });
});
