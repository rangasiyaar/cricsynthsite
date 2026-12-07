"use client";
// Account → Security (website /account#security and the app's Account screen): where the account is signed in, the
// apps connected to it through the AI-assistant connector, and signing out everywhere (lib/security.ts).
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { track } from "@/lib/analytics";
import { disconnectAll, disconnectApp, getSecurity, signOutEverywhere, type Connection, type Device } from "@/lib/security";

const when = (iso: string | null) => {
  if (!iso) return "—";
  const d = new Date(iso), mins = Math.round((Date.now() - d.getTime()) / 60000);
  if (mins < 2) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 24 * 60) return `${Math.round(mins / 60)} h ago`;
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
};

export default function SecuritySection({ user, where = "web", setErr }: { user: User; where?: "web" | "app"; setErr: (s: string | null) => void }) {
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [apps, setApps] = useState<Connection[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = useCallback(() => {
    getSecurity(user, where).then((d) => { setDevices(d.devices); setApps(d.connections); })
      .catch((e) => { setDevices([]); setApps([]); setErr((e as Error).message); });
  }, [user, where, setErr]);
  useEffect(load, [load]);

  const run = async (key: string, f: () => Promise<unknown>) => {
    setBusy(key); setErr(null);
    try { await f(); load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  };
  const remove = (c: Connection) => {
    if (!confirm(`Disconnect ${c.client}? It stops working with your account straight away. You can connect it again later.`)) return;
    track("connection_removed", { where });
    run(c.id, () => disconnectApp(user, c.id));
  };
  const removeAll = () => {
    if (!confirm("Disconnect every connected app? They stop working with your account straight away.")) return;
    track("connection_removed", { where, all: true });
    run("all", () => disconnectAll(user));
  };
  const everywhere = async () => {
    if (!confirm("Sign out on every device, this one included? Other devices are signed out within the hour. Connected apps aren't affected.")) return;
    track("signed_out_everywhere", { where });
    setBusy("out"); setErr(null);
    try { await signOutEverywhere(user); window.location.replace(where === "app" ? "/m/" : "/login/"); }
    catch (e) { setErr((e as Error).message); setBusy(null); }
  };

  return (
    <div className="dash-grid sec">
      <div className="card">
        <div className="card-head"><h3>Where you're signed in</h3><span className="small muted">Last 3 days</span></div>
        {devices === null ? <div className="skeleton" style={{ height: 120 }} /> : !devices.length ? (
          <div className="dash-empty">No recent sign-ins recorded yet.</div>
        ) : (
          <div className="table-wrap"><table className="key-table">
            <thead><tr><th>Device</th><th>Where</th><th>Approximate location</th><th>Last active</th></tr></thead>
            <tbody>{devices.map((d, i) => (
              <tr key={i}>
                <td>{d.label}{d.current && <span className="key-live sec-this">This device</span>}</td>
                <td>{d.where === "app" ? "App" : "Website"}</td>
                <td>{d.place}</td>
                <td>{when(d.last)}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        <div className="card-foot sec-foot">
          <p className="small muted">Location comes from your network and can be a nearby city.</p>
          <button type="button" className="btn ghost danger-btn" disabled={busy !== null} onClick={everywhere}>
            {busy === "out" ? "Signing out…" : "Sign out everywhere"}</button>
        </div>
      </div>

      <div className="card">
        <div className="card-head"><h3>Connected apps</h3><span className="small muted">AI assistants using your account</span></div>
        {apps === null ? <div className="skeleton" style={{ height: 90 }} /> : !apps.length ? (
          <div className="dash-empty">No apps connected. To use CricSynthesis in Claude, ChatGPT or another assistant, see <Link href="/mcp/">the connector</Link>.</div>
        ) : (
          <div className="table-wrap"><table className="key-table">
            <thead><tr><th>App</th><th>Connected</th><th>Last used</th><th className="num">Actions</th></tr></thead>
            <tbody>{apps.map((c) => (
              <tr key={c.id}>
                <td>{c.client}{c.host && <span className="small muted sec-host">{c.host}</span>}</td>
                <td>{when(c.created)}</td>
                <td>{when(c.lastUsed)}</td>
                <td className="num key-actions"><button className="linkbtn danger" disabled={busy !== null} onClick={() => remove(c)}>
                  {busy === c.id ? "Disconnecting…" : "Disconnect"}</button></td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
        {apps && apps.length > 1 && (
          <div className="card-foot"><button type="button" className="btn ghost" disabled={busy !== null} onClick={removeAll}>
            {busy === "all" ? "Disconnecting…" : "Disconnect all"}</button></div>
        )}
      </div>
    </div>
  );
}
