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
  iconOnly = false,
}: {
  provider: "metamask" | "polymarket";
  iconOnly?: boolean;
}) {
  const name = provider === "metamask" ? "MetaMask" : "Polymarket";
  return (
    <span
      className="provider-brand"
      role={iconOnly ? "img" : undefined}
      aria-label={iconOnly ? name : undefined}
      title={iconOnly ? name : undefined}
    >
      <ProviderLogo provider={provider} />
      {!iconOnly && name}
    </span>
  );
}
