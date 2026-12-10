/** Static export: Firebase Hosting serves plain files; data comes from published JSON (later Firestore). */
// Scripts and styles (/_next/) can be served from another address of the same deployment: the site build sets
// NEXT_PUBLIC_ASSET_PREFIX to the Cloudflare Pages address, which Cloudflare answers from a nearby data centre even
// when the custom domain is routed further away (Dec 2026: cricsynthesis.in via Paris, pages.dev via Kolkata, for India).
const assetPrefix = process.env.NEXT_PUBLIC_ASSET_PREFIX || undefined;
const config = {
  output: "export",
  ...(assetPrefix ? { assetPrefix } : {}),
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
};
export default config;
