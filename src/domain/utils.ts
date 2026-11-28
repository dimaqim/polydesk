export const round = (n: number) =>
  Math.round((n + Number.EPSILON) * 1e6) / 1e6;
// LAN HTTP on iPhone does not expose randomUUID, but getRandomValues is available.
export const uid = () => {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};
export function levels(price: number, side: "bids" | "asks") {
  return Array.from({ length: 7 }, (_, i) => ({
    price: round(price + (side === "asks" ? 1 : -1) * (0.01 + i * 0.01)),
    quantity: [120, 180, 240, 350, 480, 620, 800][i],
  })).filter((level) => level.price >= 0.01 && level.price <= 0.99);
}
