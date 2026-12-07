// Account security for the dashboard (/account → Security): where the account is signed in, and the apps connected
// to it through the AI-assistant connector (Claude, ChatGPT and other MCP clients).
//   GET  /account/security               devices (from users/{uid}/activity/recent, activity.ts) and connected apps
//   POST /account/connections/disconnect  { id } or { all: true }: removes the connection; its tokens stop at once
//   POST /account/sessions/revoke         signs the account out on every device (Firebase refresh tokens revoked)
// Connections: users/{uid}/connections/{id}, written only here and by the OAuth flow (oauth.ts) when someone approves
// an app: { client, host, created, lastUsed }. The connector's tokens carry the id; a removed id is refused.

export type Visit = { at?: string; last?: string; where?: string; device?: string; os?: string | null; browser?: string | null;
                      version?: string | null; city?: string | null; region?: string | null; country?: string | null };
export type Device = { where: "web" | "app"; label: string; place: string; last: string; current: boolean };
export type Connection = { id: string; client: string; host: string | null; created: string | null; lastUsed: string | null };

const DEVICE: Record<string, string> = { android: "Android phone", ios: "iPhone", tablet: "Tablet", desktop: "Computer", unknown: "Unknown device" };
let regions: Intl.DisplayNames | null = null;
const country = (c: string | null | undefined) => {
  if (!c) return "";
  try { regions ||= new Intl.DisplayNames(["en"], { type: "region" }); return regions.of(c) || c; } catch { return c; }
};

/** "Chrome on Windows 11", "CricSynthesis app on Android 14". */
export function deviceLabel(v: Visit): string {
  const os = v.os || DEVICE[v.device || "unknown"];
  if (v.where === "app") return `CricSynthesis app${v.version ? ` ${v.version}` : ""} on ${os}`;
  return v.browser && v.browser !== "App" ? `${v.browser} on ${os}` : os;
}

/** One row per device and place: the recent visits (3 days) grouped, newest first, plus the latest device on record
 *  when it falls outside those days. `ua` marks the row matching the device asking. */
export function devicesFrom(activity: Record<string, any> | null, ua: { where: string; device: string; os: string | null; browser: string | null } | null): Device[] {
  if (!activity) return [];
  const visits: Visit[] = Array.isArray(activity.visits) ? activity.visits : [];
  const rows = new Map<string, Device>();
  for (const v of visits) {
    const where = v.where === "app" ? "app" : "web";
    const key = [where, v.device, v.os, v.browser, v.city, v.country].join("|");
    const last = String(v.last || v.at || "");
    const place = [v.city, country(v.country)].filter(Boolean).join(", ") || "Unknown place";
    const current = !!ua && ua.where === where && ua.device === v.device && ua.os === v.os && ua.browser === v.browser;
    const prev = rows.get(key);
    if (!prev || last > prev.last) rows.set(key, { where, label: deviceLabel(v), place, last, current: current || !!prev?.current });
  }
  const out = [...rows.values()];
  const a = activity.agent, latest = String(activity.updated || "");
  if (a && latest && !out.some((d) => d.last >= latest)) {
    const p = activity.place || {};
    out.push({ where: a.where === "app" ? "app" : "web", label: deviceLabel({ ...a, version: activity.appVersion }), last: latest,
               place: [p.city, country(p.country)].filter(Boolean).join(", ") || "Unknown place", current: false });
  }
  // the device asking is "This device"; only its newest row carries the mark
  out.sort((x, y) => y.last.localeCompare(x.last));
  let marked = false;
  for (const d of out) { if (d.current && !marked) marked = true; else d.current = false; }
  return out.slice(0, 20);
}

export function connectionsFrom(docs: (Record<string, unknown> & { _id: string })[]): Connection[] {
  const s = (v: unknown) => (v == null ? null : String(v));
  return docs.map((d) => ({ id: d._id, client: s(d.client) || "An AI assistant", host: s(d.host), created: s(d.created), lastUsed: s(d.lastUsed) }))
    .sort((a, b) => String(b.lastUsed || b.created).localeCompare(String(a.lastUsed || a.created)));
}

export const CONNECTION_ID = /^[A-Za-z0-9_-]{8,40}$/;
/** A new connection id: 16 random url-safe characters. */
export function newConnectionId(): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
