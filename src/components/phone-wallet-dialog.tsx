"use client";
import { useEffect, useState, useSyncExternalStore } from "react";
import {
  disconnectPhoneWallet,
  phoneWalletState,
  phoneWalletURI,
  subscribePhoneWallet,
} from "@/domain/phone-wallet";
import { Button, ErrorMessage, Modal } from "./ui";
import styles from "./phone-wallet-connection.module.css";

export function PhoneWalletDialog() {
  const status = useSyncExternalStore(
    subscribePhoneWallet,
    phoneWalletState,
    () => "disconnected",
  );
  const uri = useSyncExternalStore(
    subscribePhoneWallet,
    phoneWalletURI,
    () => "",
  );
  const [image, setImage] = useState({ uri: "", src: "", error: "" });
  useEffect(() => {
    if (!uri) return;
    let active = true;
    void import("qr")
      .then(({ default: encodeQR }) => {
        const src = encodeQR(uri, "data-url", { border: 4, scale: 4 });
        if (active) setImage({ uri, src, error: "" });
      })
      .catch(() => {
        if (active)
          setImage({
            uri,
            src: "",
            error:
              "Не удалось создать QR-код. Закройте окно и подключитесь снова.",
          });
      });
    return () => {
      active = false;
    };
  }, [uri]);
  const close = () => {
    void disconnectPhoneWallet().catch(() => {});
  };
  return (
    <Modal
      open={status === "connecting"}
      onClose={close}
      title="Подключить MetaMask на телефоне"
      description="Откройте сканер в MetaMask на телефоне и отсканируйте QR-код."
      className={styles.dialog}
    >
      <div className={styles.pairing}>
        <div className={styles.qr}>
          {image.uri === uri && image.src ? (
            // Render the QR locally; do not send its session URI to an image service.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={image.src}
              width={280}
              height={280}
              alt="QR-код для подключения MetaMask"
            />
          ) : (
            <span role="status">Готовим QR-код…</span>
          )}
        </div>
        <p className={styles.hint}>
          На телефоне проверьте адрес сайта:{" "}
          <strong>
            {typeof window !== "undefined" ? window.location.host : "PolyDesk"}
          </strong>
          .
        </p>
        <p className={styles.hint}>
          Подключение не отправляет деньги. Каждый перевод подтверждается
          отдельно: проверьте сумму, сеть и получателя в MetaMask.
        </p>
        {image.uri === uri && image.error && (
          <ErrorMessage>{image.error}</ErrorMessage>
        )}
        <Button onClick={close}>Отменить подключение</Button>
      </div>
    </Modal>
  );
}
