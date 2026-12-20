import { metamaskAvatar } from "@/domain/metamask-avatar";
import { Wallet } from "lucide-react";
import Image from "next/image";

export function WalletAvatar({ address }: { address: string }) {
  const src = metamaskAvatar(address);
  if (!src) return <Wallet size={24} aria-hidden="true" />;
  return (
    <Image
      className="wallet-avatar-image"
      src={src}
      alt=""
      aria-hidden="true"
      width={36}
      height={36}
      unoptimized
      draggable={false}
    />
  );
}
