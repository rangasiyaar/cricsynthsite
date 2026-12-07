// Small DOM and formatting helpers for the console (no framework).
export const esc = (v: unknown): string =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
export const n = (v: unknown): string => (v == null || v === "" || Number.isNaN(Number(v)) ? "–" : Number(v).toLocaleString("en-IN"));
export const pct = (v: number | null | undefined, d = 0): string => (v == null ? "–" : `${(v * 100).toFixed(d)}%`);
export const day = (iso: string | null | undefined): string =>
  iso ? new Date(iso.length === 10 ? iso + "T00:00:00Z" : iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "–";
export const when = (iso: string | null | undefined): string =>
  iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "–";
export function ago(iso: string | null | undefined): string {
  if (!iso) return "never";
  const s = (Date.now() - Date.parse(iso.length === 10 ? iso + "T12:00:00Z" : iso)) / 1000;
  if (s < 90) return "just now";
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 129600) return `${Math.round(s / 3600)} h ago`;
  if (s < 86400 * 60) return `${Math.round(s / 86400)} days ago`;
  return day(iso);
}
export const provider = (p: string[]): string =>
  p.map((x) => ({ "google.com": "Google", password: "Email", "apple.com": "Apple", "github.com": "GitHub" }[x] || x)).join(", ") || "–";

export function badge(text: string, kind: "good" | "warn" | "bad" | "info" | "plain" = "plain"): string {
  return `<span class="b b-${kind}">${esc(text)}</span>`;
}
export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => root.querySelector(sel) as T | null;
export const $$ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)] as T[];

export function tile(label: string, value: string, sub = "", href = ""): string {
  const inner = `<div class="t-l">${esc(label)}</div><div class="t-v">${value}</div>${sub ? `<div class="t-s">${sub}</div>` : ""}`;
  return href ? `<a class="tile" href="${esc(href)}">${inner}</a>` : `<div class="tile">${inner}</div>`;
}

export function csv(rows: Record<string, unknown>[], cols: string[]): string {
  const q = (v: unknown) => { const s = Array.isArray(v) ? v.join(" ") : String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [cols.join(","), ...rows.map((r) => cols.map((c) => q(r[c])).join(","))].join("\n");
}
export function download(name: string, text: string, type = "text/csv") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/** Change between two periods as a badge: ▲ 12% (good when up, unless lowerBetter); "–" when there's nothing to compare. */
export function delta(cur: number, prev: number, lowerBetter = false): string {
  if (!prev && !cur) return `<span class="dl0">no change</span>`;
  if (!prev) return `<span class="dlt up">new</span>`;
  if (Math.abs(prev) < 10) {                     // a percentage on a tiny base misleads: show the difference instead
    const d = cur - prev, good = lowerBetter ? d <= 0 : d >= 0;
    return d ? `<span class="dlt ${good ? "up" : "down"}">${d > 0 ? "+" : "−"}${Math.abs(Math.round(d)).toLocaleString("en-IN")}</span>` : `<span class="dl0">no change</span>`;
  }
  const d = (cur - prev) / prev, up = d >= 0, good = lowerBetter ? !up : up;
  if (Math.abs(d) < 0.005) return `<span class="dl0">no change</span>`;
  return `<span class="dlt ${good ? "up" : "down"}">${up ? "+" : "−"}${Math.abs(d * 100) >= 100 ? Math.round(Math.abs(d * 100)) : Math.abs(d * 100).toFixed(Math.abs(d) < 0.1 ? 1 : 0)}%</span>`;
}

/** A headline metric card: label, big value, change badge, a note and an optional sparkline. */
/** The info mark beside a label: the metric's definition, shown on hover or keyboard focus. */
export const info = (text: string) => `<span class="i" tabindex="0" role="note" aria-label="${esc(text)}" data-tip="${esc(text)}">i</span>`;

export function kpi(o: { label: string; value: string; delta?: string; note?: string; spark?: string; href?: string; icon?: string; info?: string }): string {
  // label, value, change and note: no icon tiles or arrows (the whole tile is the link)
  const inner = `<div class="k-top"><span class="k-l">${esc(o.label)}${o.info ? info(o.info) : ""}</span></div>
    <div class="k-row"><div class="k-v">${o.value}</div>${o.spark ? `<div class="k-spark">${o.spark}</div>` : ""}</div>
    <div class="k-foot">${o.delta || ""}${o.note ? `<span class="k-n">${o.note}</span>` : ""}</div>`;
  return o.href ? `<a class="kpi" href="${esc(o.href)}">${inner}</a>` : `<div class="kpi">${inner}</div>`;
}
