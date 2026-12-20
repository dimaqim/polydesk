"use client";
import type { MetamaskConnectEVM } from "@metamask/connect-evm";
import type { EIP1193Provider } from "viem";
import { fundingNetwork, fundingNetworks } from "./bridge";

let client: Promise<MetamaskConnectEVM> | undefined;
let provider: EIP1193Provider | undefined;
let pending: Promise<string[]> | undefined;
let closing: Promise<void> | undefined;
let cancelPending: ((reason?: Error) => void) | undefined;
let uri = "";
let epoch = 0;
let state: "disconnected" | "connecting" | "connected" = "disconnected";
const listeners = new Set<() => void>();
const disconnected = () =>
  Error("Телефон отключён. Подключите MetaMask заново.");
function publish(next: typeof state) {
  state = next;
  if (next !== "connecting") uri = "";
  for (const listener of listeners) listener();
}
export const phoneWalletState = () => state;
export const phoneWalletGeneration = () => epoch;
export const phoneWalletURI = () => uri;
export const subscribePhoneWallet = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const activePhoneProvider = () => provider;

/** Loaded only after a user requests a wallet, never on market or balance updates. */
async function phoneClient() {
  await closing;
  if (!client) {
    client = import("@metamask/connect-evm")
      .then(({ createEVMClient }) =>
        createEVMClient({
          dapp: { name: "PolyDesk", url: window.location.origin },
          api: {
            supportedNetworks: Object.fromEntries(
              fundingNetworks.map(({ chain }) => [
                `0x${chain.id.toString(16)}`,
                chain.rpcUrls.default.http[0],
              ]),
            ),
          },
          ui: {
            headless: true,
            preferExtension: false,
            showInstallModal: false,
          },
          analytics: { enabled: false },
          skipAutoAnnounce: true,
        }),
      )
      .then(async (sdk) => {
        // A shared computer must not silently reuse a previous visitor's relay session.
        await sdk.disconnect();
        return sdk;
      })
      .catch((error: unknown) => {
        client = undefined;
        throw error;
      });
  }
  return client;
}

/** Pairing requests accounts only; it never signs, submits or approves spending. */
export function connectPhoneWallet(
  chainId = 1,
  expectedAddress?: string,
): Promise<string[]> {
  fundingNetwork(chainId);
  if (pending) return pending;
  const generation = ++epoch;
  provider = undefined;
  uri = "";
  publish("connecting");
  const work = (async () => {
    const sdk = await phoneClient();
    if (generation !== epoch) throw disconnected();
    const remote = sdk.getProvider();
    const showURI = (link: string) => {
      if (generation !== epoch) return;
      uri = link;
      publish("connecting");
    };
    remote.on("display_uri", showURI);
    let accounts: `0x${string}`[];
    try {
      ({ accounts } = await sdk.connect({
        chainIds: [`0x${chainId.toString(16)}`],
        account: expectedAddress,
      }));
    } finally {
      remote.removeListener("display_uri", showURI);
    }
    if (generation !== epoch) throw disconnected();
    if (
      !accounts.length ||
      accounts.some((address) => !/^0x[0-9a-fA-F]{40}$/.test(address))
    )
      throw Error(
        "MetaMask не предоставил адрес. Выберите аккаунт на телефоне.",
      );
    if (
      expectedAddress &&
      !accounts.some(
        (address) => address.toLowerCase() === expectedAddress.toLowerCase(),
      )
    )
      throw Error(
        "На телефоне выбран другой кошелёк. Выберите адрес Main, указанный в переводе, и подключитесь заново.",
      );
    // Stale clients cannot request a new signature after logout/disconnection.
    provider = {
      on: remote.on.bind(remote) as EIP1193Provider["on"],
      removeListener: remote.removeListener.bind(
        remote,
      ) as EIP1193Provider["removeListener"],
      request: ((request) => {
        if (generation !== epoch || !provider)
          return Promise.reject(disconnected());
        return remote.request(request);
      }) as EIP1193Provider["request"],
    };
    remote.on("disconnect", () => {
      if (generation === epoch) {
        void disconnectPhoneWallet().catch(() => {});
      }
    });
    publish("connected");
    return accounts;
  })();
  const cancelled = new Promise<never>((_, reject) => {
    cancelPending = (reason = disconnected()) => reject(reason);
  });
  const operation = Promise.race([work, cancelled]);
  const timer = setTimeout(() => {
    if (generation !== epoch) return;
    cancelPending?.(
      Error(
        "Время подключения истекло. Откройте новый QR-код и подтвердите подключение на телефоне.",
      ),
    );
  }, 120000);
  pending = operation;
  void operation
    .catch(async () => {
      if (generation === epoch) await disconnectPhoneWallet();
    })
    .finally(() => {
      clearTimeout(timer);
      if (pending === operation) {
        pending = undefined;
        cancelPending = undefined;
      }
    })
    .catch(() => {});
  return operation;
}

/** Invalidate synchronously, then let the official SDK revoke its relay session. */
export async function disconnectPhoneWallet() {
  epoch++;
  cancelPending?.();
  cancelPending = undefined;
  provider = undefined;
  pending = undefined;
  publish("disconnected");
  const current = client;
  const previous = closing;
  const task = (async () => {
    await previous?.catch(() => {});
    if (current) await (await current).disconnect();
  })();
  closing = task;
  try {
    await task;
  } finally {
    if (closing === task) closing = undefined;
  }
}
