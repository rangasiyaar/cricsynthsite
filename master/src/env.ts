// The admin console's Worker (master.cricsynthesis.in): bindings, secrets and settings.
export interface Env {
  ASSETS: Fetcher;                    // the console's static pages (master/public, built from master/ui)
  GOOGLE_SA?: string;                 // secret: the service-account JSON key the API Worker uses (Firestore, Firebase Auth)
  ADMIN_EMAILS?: string;              // secret: comma-separated Google sign-in emails allowed in
  SESSION_SECRET?: string;            // optional secret: signs the session cookie (else derived from GOOGLE_SA)
  CF_API_TOKEN?: string;              // secret: Cloudflare token (analytics read)
  CF_ACCOUNT_ID?: string;             // secret: Cloudflare account id
  CLARITY_TOKEN?: string;             // optional secret: Microsoft Clarity data-export token (10 calls a day)
  GH_TOKEN?: string;                  // optional secret: GitHub token with read access to Actions (pipeline health, downloads)
  FIRESTORE_PROJECT?: string;
  SITE_URL?: string;                  // the public site (its /data files)
  SITE_HOST?: string;                 // the zone / Web Analytics host
  BING_API_KEY?: string;              // optional secret: Bing Webmaster Tools API key
  RESEND_API_KEY?: string;            // secret: account emails (upgrade decisions, subscriptions, account deleted)
  SC_SITE?: string;                   // Search Console property ("sc-domain:cricsynthesis.in")
  GA_PROPERTY?: string;               // Google Analytics 4 property id (a number; not secret)
  GH_REPO?: string;
  GH_BRANCH?: string;
  API_SCRIPT?: string;                // the API Worker's script name (request counts)
  TWA_SHA256?: string;                // the Android app's signing-key SHA-256 (set by deploy-master.yml from the keystore secret)
  VAPID_PRIVATE_JWK?: string;         // optional secret: the phone-alert signing key (else made once and kept in Firestore adminPush/vapid)
}

export const site = (env: Env) => (env.SITE_URL || "https://cricsynthesis.in").replace(/\/+$/, "");
export const project = (env: Env) =>
  env.FIRESTORE_PROJECT || (env.GOOGLE_SA ? JSON.parse(env.GOOGLE_SA).project_id : "") || "cricsynthesis";
