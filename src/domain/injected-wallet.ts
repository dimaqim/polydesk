"use client";
import type { EIP1193Provider } from "viem";
import {
  activePhoneProvider,
  connectPhoneWallet,
  phoneWalletGeneration,
} from "./phone-wallet";

type InjectedProvider = EIP1193Provider & {
  isMetaMask?: boolean;
  isPhantom?: boolean;
  isBraveWallet?: boolean;
  providers?: InjectedProvider[];
};
type Announcement = CustomEvent<{
  info: { rdns: string };
  provider: InjectedProvider;
}>;
let selected: InjectedProvider | undefined;
let discovery: Promise<InjectedProvider> | undefined;
const addressPattern = /^0x[0-9a-fA-F]{40}$/;

/** Select MetaMask explicitly when several extensions inject Ethereum providers. */
export async function metamaskProvider(): Promise<InjectedProvider> {
  const phone = activePhoneProvider();
  if (phone) return phone;
  if (selected) return selected;
  if (discovery) return discovery;
  const generation = phoneWalletGeneration();
  discovery = new Promise<InjectedProvider>((resolve, reject) => {
    const legacy = (window as unknown as { ethereum?: InjectedProvider })
      .ethereum;
    let finished = false;
    const finish = (provider?: InjectedProvider) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      window.removeEventListener("eip6963:announceProvider", announce);
      if (generation !== phoneWalletGeneration()) {
        reject(
          Error(
            "Подключение прервано. Войдите в PolyDesk и подключите кошелёк заново.",
          ),
        );
        return;
      }
      if (provider) {
        selected = provider;
        resolve(provider);
      } else {
        void connectPhoneWallet().then(
          () => resolve(activePhoneProvider()!),
          reject,
        );
      }
    };
    const announce = (event: Event) => {
      const detail = (event as Announcement).detail;
      if (detail?.info?.rdns === "io.metamask" && detail.provider)
        finish(detail.provider);
    };
    window.addEventListener("eip6963:announceProvider", announce);
    const timer = setTimeout(() => {
      const providers = legacy?.providers ?? (legacy ? [legacy] : []);
      finish(
        providers.find((p) => p.isMetaMask && !p.isPhantom && !p.isBraveWallet),
      );
    }, 200);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
  }).finally(() => {
    discovery = undefined;
  });
  return discovery;
}

export function walletError(
  error: unknown,
  service: "MetaMask" | "Polymarket" = "MetaMask",
): string {
  let current = error;
  let protocolError: string | undefined;
  for (
    let depth = 0;
    depth < 5 && current && typeof current === "object";
    depth++
  ) {
    const item = current as {
      code?: number;
      cause?: unknown;
      name?: string;
      status?: number;
    };
    if (item.code === 4001)
      return "Действие отменено в MetaMask. Вы можете попробовать ещё раз.";
    if (item.code === -32002)
      return "В MetaMask уже открыт запрос. Откройте кошелёк на телефоне или в расширении и подтвердите или отмените его.";
    if (item.code === 4100)
      return "Разрешите этому сайту доступ к выбранному аккаунту в MetaMask.";
    if (item.code === 4900 || item.code === 4901)
      return "MetaMask отключён от сети. Откройте кошелёк, проверьте соединение и повторите попытку.";
    if (
      item.name === "CancelledSigningError" ||
      item.name === "UserRejectedRequestError"
    )
      return "Подпись отменена в кошельке. Действие не завершено. [PM-SIGN-CANCELLED]";
    if (item.status === 401 || item.status === 403)
      protocolError = `Polymarket отклонил доступ (HTTP ${item.status}). Проверьте Relayer API Key и его Signer Address; возможны также ограничения сервиса. [PM-ACCESS-${item.status}]`;
    else if (item.status === 429 || item.name === "RateLimitError")
      protocolError =
        "Polymarket ограничил частоту запросов. Подождите немного и повторно проверьте готовность. [PM-RATE-LIMIT]";
    else if (
      typeof item.status === "number" &&
      item.status >= 400 &&
      item.status <= 599
    )
      protocolError = `Запрос к Polymarket отклонён (HTTP ${item.status}). Операция не подтверждена; проверьте готовность перед повтором. [PM-HTTP-${item.status}]`;
    else if (
      !protocolError &&
      [
        "TransportError",
        "HttpRequestError",
        "RequestAbortedError",
        "TimeoutError",
      ].includes(item.name ?? "")
    )
      protocolError =
        "Не получен ответ Polymarket или RPC. Если подпись уже подтверждена, сначала проверьте готовность: операция могла отправиться. [PM-NETWORK]";
    else if (!protocolError && item.name === "SigningError")
      protocolError =
        "Не удалось подписать операцию. Проверьте запрос и выбранного владельца в MetaMask. [PM-SIGN]";
    else if (!protocolError && item.name === "TransactionFailedError")
      protocolError =
        "Polymarket сообщил об ошибке транзакции. Проверьте готовность счёта перед повтором. [PM-TRANSACTION-FAILED]";
    else if (!protocolError && item.name === "UserInputError")
      protocolError =
        "SDK Polymarket отклонил параметры операции. Проверьте торговый счёт, владельца и настройку Relayer. [PM-INPUT]";
    else if (!protocolError && item.name === "UnexpectedResponseError")
      protocolError =
        "Polymarket вернул неожиданный ответ. Операция не подтверждена; проверьте готовность счёта. [PM-RESPONSE]";
    current = item.cause;
  }
  if (protocolError) return protocolError;
  return error instanceof Error && /[А-Яа-яЁё]/.test(error.message)
    ? error.message
    : service === "Polymarket"
      ? "Не удалось завершить операцию Polymarket. Проверьте готовность счёта; доступ MetaMask сам по себе не подтверждает торговые разрешения. [PM-UNKNOWN]"
      : "Не удалось подключить MetaMask. Проверьте интернет на компьютере и телефоне и подключитесь заново.";
}
export async function chooseWalletAccount() {
  const provider = await metamaskProvider();
  try {
    await provider.request({
      method: "wallet_requestPermissions",
      params: [{ eth_accounts: {} }],
    });
    return await requireWalletAccount();
  } catch (e) {
    throw Error(walletError(e));
  }
}
/** An existing account grant does not select a different owner in MetaMask. */
export async function requireWalletAccount(
  expected?: string,
  chooseIfMissing = false,
) {
  const provider = await metamaskProvider();
  let accounts = await provider.request({ method: "eth_accounts" });
  if (!accounts.length)
    accounts = await provider.request({ method: "eth_requestAccounts" });
  if (!accounts[0])
    throw Error("Разблокируйте MetaMask и выберите нужный аккаунт.");
  if (
    expected &&
    chooseIfMissing &&
    !accounts.some((a) => a.toLowerCase() === expected.toLowerCase())
  ) {
    await chooseWalletAccount();
    accounts = await provider.request({ method: "eth_accounts" });
  }
  if (
    expected &&
    !accounts.some((a) => a.toLowerCase() === expected.toLowerCase())
  )
    throw Error(
      `Выберите в MetaMask владельца ${expected.slice(0, 6)}…${expected.slice(-4)} и повторите действие. Сейчас выбран ${accounts[0].slice(0, 6)}…${accounts[0].slice(-4)}.`,
    );
  return {
    provider,
    account: expected
      ? accounts.find((a) => a.toLowerCase() === expected.toLowerCase())!
      : accounts[0],
  };
}

/** Connecting is only an account permission request: no API keys, signatures or wallet deployment. */
export async function connectInjectedWallet(wallet?: string) {
  if (wallet && !addressPattern.test(wallet))
    throw Error(
      "Введите корректный адрес кошелька Polymarket: 0x и 40 символов.",
    );
  try {
    const provider = await metamaskProvider();
    const accounts = await provider.request({ method: "eth_requestAccounts" });
    const signer = accounts[0];
    if (!signer || !addressPattern.test(signer))
      throw Error(
        "MetaMask не предоставил доступ к аккаунту. Выберите аккаунт в кошельке.",
      );
    return { wallet: wallet ?? signer, signer };
  } catch (error) {
    throw Error(walletError(error));
  }
}

export async function ensurePolygon(provider: EIP1193Provider) {
  const chain = await provider.request({ method: "eth_chainId" });
  if (Number(chain) === 137) return;
  try {
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x89" }],
    });
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code !== 4902) throw error;
    await provider.request({
      method: "wallet_addEthereumChain",
      params: [
        {
          chainId: "0x89",
          chainName: "Polygon Mainnet",
          nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
          rpcUrls: ["https://polygon-bor-rpc.publicnode.com"],
          blockExplorerUrls: ["https://polygonscan.com"],
        },
      ],
    });
    await provider.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: "0x89" }],
    });
  }
}
