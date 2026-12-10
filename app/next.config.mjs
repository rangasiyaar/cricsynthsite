/** Static export: Firebase Hosting serves plain files; data comes from published JSON (later Firestore). */
// NEXT_PUBLIC_ASSET_PREFIX serves /_next/ from another address. Not used by the site build: the MatchSynth Lab's
// simulation worker has to come from the page's own origin (a worker from another address is blocked).
const assetPrefix = process.env.NEXT_PUBLIC_ASSET_PREFIX || undefined;
const config = {
  output: "export",
  ...(assetPrefix ? { assetPrefix } : {}),
  trailingSlash: true,
  images: { unoptimized: true },
  reactStrictMode: true,
};
export default config;
