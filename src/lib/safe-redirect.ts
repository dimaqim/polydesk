const pages = new Set([
  "/",
  "/wallets",
  "/accounts",
  "/trade",
  "/orders",
  "/positions",
  "/funding",
  "/activity",
  "/settings",
  "/login?mode=recovery",
]);
export function safeRedirect(path: string | null | undefined) {
  return path && pages.has(path) ? path : "/";
}
