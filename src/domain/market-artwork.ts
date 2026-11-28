/** Optimize official public artwork on the site's CDN instead of a blocked direct browser request. */
export function marketArtwork(url?: string) {
  if (!url?.startsWith("https://polymarket-upload.s3.us-east-2.amazonaws.com/"))
    return url;
  return `/_next/image?url=${encodeURIComponent(new URL(url).href)}&w=96&q=75`;
}
