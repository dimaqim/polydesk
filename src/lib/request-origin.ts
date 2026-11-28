/** Compare the browser origin with the public Host, not Next's internal 0.0.0.0 URL. */
export function sameOrigin(request: Request) {
  try {
    const raw = request.headers.get("origin");
    if (!raw) return false;
    const origin = new URL(raw);
    const host = request.headers.get("host") ?? new URL(request.url).host;
    return (
      raw === origin.origin &&
      origin.host === host &&
      (origin.protocol === "https:" ||
        (process.env.VERCEL !== "1" && origin.protocol === "http:"))
    );
  } catch {
    return false;
  }
}
