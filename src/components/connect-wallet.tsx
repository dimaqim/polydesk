"use client";
import { useState } from "react";
import { useWorkspace } from "@/domain/store";
import { Button, Field, Input, ErrorMessage, Modal, Select } from "./ui";
import { Wallet } from "lucide-react";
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
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function add() {
    setError("");
    try {
      useWorkspace.getState().attachWallet(address.trim(), undefined, name);
      onClose();
      setAddress("");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function connect() {
    setBusy(true);
    setError("");
    try {
      const { connectInjectedWallet, metamaskProvider } =
        await import("@/domain/injected-wallet");
      if (!address.trim())
        throw Error(
          "Скопируйте торговый адрес из профиля Polymarket. Для пополнения с Main используйте страницу «Переводы».",
        );
      const result = await connectInjectedWallet(address.trim());
      const { ownerWalletType } = await import("@/domain/wallet-identity");
      const accounts = await (
        await metamaskProvider()
      ).request({ method: "eth_accounts" });
      const owner = accounts.find(
        (a) => ownerWalletType(a, result.wallet) !== undefined,
      );
      if (!owner)
        throw Error(
          "Этот адрес не является торговым счётом выбранного владельца. Скопируйте адрес из профиля Polymarket Бобы и выберите Бобу в MetaMask. Main подключается отдельно в «Переводах».",
        );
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
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Добавить кошелёк"
      description="Свяжите адрес владельца MetaMask с торговым адресом из профиля Polymarket."
    >
      <div className="wallet-connect-content">
        <Button
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setError("");
            setFound([]);
            try {
              const { chooseWalletAccount } =
                await import("@/domain/injected-wallet");
              const selected = await chooseWalletAccount();
              const response = await fetch(
                `/api/wallets/discover?owner=${encodeURIComponent(selected.account)}`,
                { cache: "no-store" },
              );
              const data = await response.json();
              if (!response.ok) throw Error(data.error);
              setOwnerHint(selected.account);
              setFound(data.accounts);
              if (!data.accounts.length)
                throw Error(
                  "У выбранного владельца не найден развёрнутый торговый счёт. Выберите другой аккаунт MetaMask или скопируйте адрес из его профиля Polymarket.",
                );
              if (data.accounts.length === 1)
                setAddress(data.accounts[0].address);
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          Найти мой счёт Polymarket
        </Button>
        {ownerHint && (
          <p className="muted">
            Выбранный владелец MetaMask: <code>{ownerHint}</code>
          </p>
        )}
        {found.length > 1 && (
          <Field label="Найденные торговые счета">
            <Select
              aria-label="Найденные торговые счета"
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
        <Field label="Название счёта">
          <Input
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            placeholder="Например, Боба"
            autoComplete="off"
          />
        </Field>
        <Field label="Адрес кошелька Polymarket">
          <Input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="0x… — адрес из профиля Polymarket"
            autoComplete="off"
            spellCheck={false}
          />
        </Field>
        <p className="muted">
          Укажите торговый адрес из меню профиля Polymarket. Затем выберите его
          владельца в MetaMask. Адрес пополнения через мост сюда вставлять не
          нужно. Название задаётся один раз и сохраняется в PolyDesk.
        </p>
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
        <Button onClick={add} disabled={busy || !address.trim()}>
          Добавить для просмотра
        </Button>
      </div>
    </Modal>
  );
}
