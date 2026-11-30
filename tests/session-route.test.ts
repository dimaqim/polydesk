import { randomBytes } from "node:crypto";
import { generatePrivateKey, privateKeyToAddress } from "viem/accounts";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  admin: vi.fn(),
  create: vi.fn(),
}));
vi.mock("server-only", () => ({}));
vi.mock("../src/lib/supabase/server", () => ({
  authenticatedSupabase: mocks.auth,
}));
vi.mock("../src/lib/supabase/admin", () => ({ adminSupabase: mocks.admin }));
vi.mock("@polymarket/client", () => ({
  createSecureClient: mocks.create,
  forkEnvironmentConfig: vi.fn(),
}));
vi.mock("@polymarket/client/viem", () => ({ privateKey: vi.fn() }));
import { POST } from "../src/app/api/wallets/session/route";

let secret: {
  key: `0x${string}`;
  credentials: { key: string; secret: string; passphrase: string };
  ownerCredentials: { key: string; secret: string; passphrase: string };
};
let wallet: Record<string, string>;
let row: Record<string, string> | null;
let grant: { address: string; scopes: string[]; validUntil: number };
let proof: boolean;
let signerType: string;
const writes = vi.fn();
function request(
  action: string,
  extra = {},
  origin = "https://polydesk.example",
) {
  return new Request("https://polydesk.example/api/wallets/session", {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ action, walletId: "one", ...extra }),
  });
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("TRADING_VAULT_KEY", randomBytes(32).toString("hex"));
  secret = {
    key: generatePrivateKey(),
    credentials: {
      key: "test-credential",
      secret: "test-secret",
      passphrase: "test-passphrase",
    },
    ownerCredentials: {
      key: "owner-credential",
      secret: "owner-secret",
      passphrase: "owner-passphrase",
    },
  };
  grant = {
    address: privateKeyToAddress(secret.key),
    scopes: ["CLOB"],
    validUntil: Math.floor(Date.now() / 1000) + 3600,
  };
  wallet = {
    id: "one",
    workspace_id: "space-a",
    address: "0x1111111111111111111111111111111111111111",
    signer_address: "0x2222222222222222222222222222222222222222",
  };
  row = null;
  proof = true;
  signerType = "SESSION_KEY";
  mocks.auth.mockResolvedValue({
    userId: "user-a",
    client: {
      from: (table: string) => {
        const filters: Record<string, unknown> = {};
        const q = {
          select: () => q,
          eq: (name: string, value: unknown) => {
            filters[name] = value;
            return q;
          },
          single: async () => ({
            data: filters.id === wallet.id ? wallet : null,
          }),
          maybeSingle: async () => ({
            data:
              table === "wallet_connections" && proof
                ? {
                    ...wallet,
                    signer_address: wallet.signer_address,
                    wallet_type: 3,
                  }
                : null,
          }),
        };
        return q;
      },
    },
  });
  mocks.admin.mockReturnValue({
    from: (table: string) => {
      expect(table).toBe("trading_session_vault");
      const filters: Record<string, unknown> = {};
      let removing = false;
      const matches = () =>
        row && Object.entries(filters).every(([k, v]) => row![k] === v);
      const q = {
        select: () => q,
        eq: (name: string, value: unknown) => {
          filters[name] = value;
          return q;
        },
        maybeSingle: async () => ({ data: matches() ? row : null }),
        upsert: async (value: Record<string, string>) => {
          writes(value);
          row = value;
          return { error: null };
        },
        delete: () => {
          removing = true;
          return q;
        },
        then: (resolve: (v: { error: null }) => unknown) => {
          if (removing && matches()) row = null;
          return Promise.resolve(resolve({ error: null }));
        },
      };
      return q;
    },
  });
  mocks.create.mockImplementation(async (options) => ({
    account: {
      walletType: 3,
      signerType:
        options.credentials.key === "owner-credential" ? "OWNER" : signerType,
    },
    fetchSessionKeys: async () => {
      if (options.credentials.key !== "owner-credential")
        throw Error("Only owners may list session keys");
      return [grant];
    },
    fetchClosedOnlyMode: async () => false,
  }));
});
afterEach(() => vi.unstubAllEnvs());
it("saves only encrypted data and restores the same scoped signer with private/no-store responses", async () => {
  const saved = await POST(request("save", { secret }));
  expect(saved.status).toBe(200);
  expect(JSON.stringify(row)).not.toContain(secret.key);
  expect(JSON.stringify(row)).not.toContain(secret.credentials.secret);
  const restored = await POST(request("restore"));
  expect(restored.headers.get("cache-control")).toContain("no-store");
  expect(await restored.json()).toEqual({
    session: grant,
    secret: { key: secret.key, credentials: secret.credentials },
  });
  expect(writes).toHaveBeenCalledTimes(1);
});
it("requires authentication, same-origin requests and a wallet visible under user RLS before touching the vault", async () => {
  expect(
    (await POST(request("restore", {}, "https://another.example"))).status,
  ).toBe(403);
  expect(mocks.admin).not.toHaveBeenCalled();
  expect(
    (await POST(request("restore", { walletId: "foreign-wallet" }))).status,
  ).toBe(404);
  expect(mocks.admin).not.toHaveBeenCalled();
  mocks.auth.mockResolvedValue(null);
  expect((await POST(request("restore"))).status).toBe(401);
});
it("never saves owner keys, unverified wallets or broader/expired grants", async () => {
  proof = false;
  expect((await POST(request("save", { secret }))).status).toBe(403);
  proof = true;
  const owner = wallet.signer_address;
  wallet.signer_address = grant.address;
  expect((await POST(request("save", { secret }))).status).toBe(422);
  wallet.signer_address = owner;
  for (const scopes of [["ALL"], ["CLOB", "COMBOSRFQ"]]) {
    grant.scopes = scopes;
    expect((await POST(request("save", { secret }))).status).toBe(409);
  }
  grant.scopes = ["CLOB"];
  grant.validUntil = Date.now() / 1000;
  expect((await POST(request("save", { secret }))).status).toBe(409);
  expect(writes).not.toHaveBeenCalled();
});
it("does not return another user's vault entry, even for the same wallet identity", async () => {
  await POST(request("save", { secret }));
  row!.user_id = "user-b";
  expect(await (await POST(request("restore"))).json()).toEqual({
    session: null,
  });
});
it("drops changed wallet bindings or revoked grants rather than silently reauthorizing", async () => {
  await POST(request("save", { secret }));
  wallet.signer_address = "0x3333333333333333333333333333333333333333";
  expect((await (await POST(request("restore"))).json()).session).toBeNull();
  expect(row).toBeNull();
  wallet.signer_address = "0x2222222222222222222222222222222222222222";
  await POST(request("save", { secret }));
  grant.scopes = [];
  expect((await POST(request("restore"))).status).toBe(409);
  expect(row).toBeNull();
});
it("keeps the encrypted record on transient upstream failure, and explicit forgetting removes it", async () => {
  await POST(request("save", { secret }));
  mocks.create.mockRejectedValueOnce(Error("temporary upstream error"));
  const failed = await POST(request("restore"));
  expect(failed.status).toBe(502);
  expect(await failed.text()).not.toContain(secret.key);
  expect(row).not.toBeNull();
  expect((await POST(request("forget"))).status).toBe(200);
  expect(row).toBeNull();
});
