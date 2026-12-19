import Image from "next/image";
export function ProviderLogo({
  provider,
  size = 22,
}: {
  provider: "metamask" | "polymarket";
  size?: number;
}) {
  return (
    <Image
      className={`provider-logo provider-${provider}`}
      src={`/brands/${provider === "metamask" ? "metamask" : "polymarket-blue"}.svg`}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
    />
  );
}
export function ProviderBrand({
  provider,
}: {
  provider: "metamask" | "polymarket";
}) {
  return (
    <span className="provider-brand">
      <ProviderLogo provider={provider} />
      {provider === "metamask" ? "MetaMask" : "Polymarket"}
    </span>
  );
}
