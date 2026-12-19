"use client";
import { useState } from "react";
import { useWorkspace } from "@/domain/store";
import {
  Button,
  Field,
  Input,
  ErrorMessage,
  Modal,
  Select,
  InfoTip,
} from "./ui";
import { Wallet } from "lucide-react";
import Link from "next/link";
import { TradeChoices, ChoiceField } from "./trade-choices";
export function ConnectWallet({
  open,
  onClose,
  initialName = "",
  initialAddress = "",
}: {
  open: boolean;
  onClose: () => void;
  initialName?: string;
  initialAddress?: string;
}) {
  const [name, setName] = useState(initialName);
  const [address, setAddress] = useState(initialAddress);
  const [found, setFound] = useState<{ address: string; type: string }[]>([]);
  const [ownerHint, setOwnerHint] = useState("");
  const [owners, setOwners] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [role, setRole] = useState<"trading" | "main">("trading");
  const [notFound, setNotFound] = useState(false);
  async function restoreExisting(value: string) {
    const existing = useWorkspace
      .getState()
      .data.wallets.find(
        (w) => w.tradingWalletAddress.toLowerCase() === value.toLowerCase(),
      );
    if (existing?.archived) {
      await useWorkspace.getState().removeWallets([existing.id], true);
      return existing.id;
    }
  }
  async function add() {
    setError("");
    setBusy(true);
    try {
      const restored = await restoreExisting(address.trim());
      if (restored) {
        const wallet = useWorkspace
          .getState()
          .data.wallets.find((w) => w.id === restored)!;
        useWorkspace
          .getState()
          .updateWallet(restored, name.trim() || wallet.name, false);
      } else
        useWorkspace.getState().attachWallet(address.trim(), undefined, name);
      onClose();
      setAddress("");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function connect() {
    setBusy(true);
    setError("");
    try {
      if (!name.trim())
        throw Error(
          "Введите понятное название: Боба, Славик или Стас. Оно сохранится в PolyDesk.",
        );
      const { connectInjectedWallet, metamaskProvider } =
        await import("@/domain/injected-wallet");
      if (!address.trim())
        throw Error(
          "Скопируйте адрес Polymarket из профиля Polymarket. Для пополнения с Main используйте страницу «Переводы».",
        );
      const result = await connectInjectedWallet(address.trim());
      const { ownerWalletType } = await import("@/domain/wallet-identity");
      const accounts = await (
        await metamaskProvider()
      ).request({ method: "eth_accounts" });
      const owner = accounts.find(
        (a) =>
          (!ownerHint || a.toLowerCase() === ownerHint.toLowerCase()) &&
          ownerWalletType(a, result.wallet) !== undefined,
      );
      if (!owner)
        throw Error(
          "Этот адрес не является торговым счётом выбранного владельца. Скопируйте адрес из профиля Polymarket Бобы и выберите Бобу в MetaMask. Main подключается отдельно в «Переводах».",
        );
      await restoreExisting(result.wallet);
      useWorkspace.getState().attachWallet(result.wallet, owner, name);
      onClose();
      setAddress("");
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Не удалось подключить кошелёк.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function findAccount(owner: string) {
    const response = await fetch(
      `/api/wallets/discover?owner=${encodeURIComponent(owner)}`,
      { cache: "no-store" },
    );
    const data = await response.json();
    if (!response.ok) throw Error(data.error);
    setOwnerHint(owner);
    setFound(data.accounts);
    setNotFound(!data.accounts.length);
    setAddress(data.accounts.length === 1 ? data.accounts[0].address : "");
  }
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Добавить кошелёк"
      description="Main хранит USDC для пополнений. Каждый торговый аккаунт Polymarket подключается отдельно со своим владельцем."
    >
      <div className="wallet-connect-content">
        <ChoiceField label="Что подключаем">
          <TradeChoices
            label="Роль кошелька"
            value={role}
            onChange={setRole}
            options={[
              { value: "trading", label: "Аккаунт Polymarket" },
              { value: "main", label: "Main · источник USDC" },
            ]}
          />
        </ChoiceField>
        {role === "main" ? (
          <div className="wallet-role-help">
            <h3>Main подключается в «Переводах»</h3>
            <p>
              Ему не нужен аккаунт Polymarket или Relayer API Key. Выберите Main
              в MetaMask, чтобы видеть USDC и отправлять пополнения на аккаунты
              Polymarket.
            </p>
            <Link
              className="button button-primary"
              href="/funding"
              onClick={onClose}
            >
              Перейти к подключению Main
            </Link>
          </div>
        ) : (
          <>
            <Field label="Название счёта">
              <Input
                value={name}
                maxLength={40}
                onChange={(e) => setName(e.target.value)}
                placeholder="Например, Боба"
                autoComplete="off"
              />
            </Field>
            <InfoTip label="О подключении счёта">
              Выберите в MetaMask именно Бобу, Славика или Стаса, под которым вы
              входили в нужный аккаунт Polymarket. После поиска проверьте оба
              адреса ниже.
            </InfoTip>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                setFound([]);
                setNotFound(false);
                try {
                  const { chooseWalletAccount } =
                    await import("@/domain/injected-wallet");
                  const selected = await chooseWalletAccount();
                  const allowed = await selected.provider.request({
                    method: "eth_accounts",
                  });
                  setOwners(allowed);
                  setAddress("");
                  setOwnerHint("");
                  // Do not mistake the first permitted account (often Main) for the intended owner.
                  if (allowed.length === 1) await findAccount(allowed[0]);
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Найти мой счёт Polymarket
            </Button>
            {owners.length > 1 && (
              <Field label="Владелец MetaMask">
                <Select
                  aria-label="Владелец MetaMask"
                  value={ownerHint}
                  disabled={busy}
                  onChange={(event) => {
                    const owner = event.target.value;
                    if (!owner) return;
                    setBusy(true);
                    setError("");
                    setFound([]);
                    setNotFound(false);
                    void findAccount(owner)
                      .catch((e) => setError((e as Error).message))
                      .finally(() => setBusy(false));
                  }}
                >
                  <option value="">
                    Выберите владельца аккаунта Polymarket
                  </option>
                  {owners.map((owner) => (
                    <option key={owner} value={owner}>
                      {owner}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            {ownerHint && (
              <InfoTip label="О подключении счёта">
                Выбранный владелец MetaMask: <code>{ownerHint}</code>
              </InfoTip>
            )}
            {notFound && (
              <div className="wallet-role-help" role="status">
                <strong>
                  У этого адреса пока нет активированного аккаунта Polymarket
                </strong>
                <p>
                  Если выбран Main — подключите его как источник USDC в
                  «Переводах». Если это Боба, Славик или Стас, выберите тот
                  адрес MetaMask, которым входили в Polymarket. Для нового
                  аккаунта сначала завершите активацию аккаунта Polymarket на
                  Polymarket.
                </p>
                <Button onClick={() => setRole("main")}>Это мой Main</Button>
                <a
                  className="text-link"
                  href="https://polymarket.com"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Открыть Polymarket
                </a>
              </div>
            )}
            {found.length > 1 && (
              <Field label="Найденные аккаунты Polymarket">
                <Select
                  aria-label="Найденные аккаунты Polymarket"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                >
                  <option value="">Выберите счёт</option>
                  {found.map((f) => (
                    <option key={f.address} value={f.address}>
                      {f.type} · {f.address}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Адрес кошелька Polymarket">
              <Input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="0x… — адрес из профиля Polymarket"
                autoComplete="off"
                spellCheck={false}
              />
            </Field>
            <InfoTip label="О подключении счёта">
              Укажите адрес Polymarket из меню профиля Polymarket. Затем
              выберите его владельца в MetaMask. Адрес пополнения через мост
              сюда вставлять не нужно. Название задаётся один раз и сохраняется
              в PolyDesk.
            </InfoTip>
            <ErrorMessage>{error}</ErrorMessage>
            <Button variant="primary" onClick={connect} disabled={busy}>
              <Wallet size={17} />
              {busy ? "Подтвердите в MetaMask…" : "Подключить MetaMask"}
            </Button>
            <Button
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const { chooseWalletAccount } =
                    await import("@/domain/injected-wallet");
                  await chooseWalletAccount();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Выбрать другой аккаунт MetaMask
            </Button>
            <Button
              onClick={() => void add()}
              disabled={busy || !address.trim()}
            >
              Добавить для просмотра
            </Button>
          </>
        )}
      </div>
    </Modal>
  );
}
