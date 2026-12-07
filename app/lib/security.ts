"use client";
// Account → Security: where the account is signed in, the apps connected through the AI-assistant connector, and
// signing out everywhere. All three go through the API Worker (edge/src/sessions.ts), which reads the account's own
// records with the server's access; the browser never reads them directly.
import { signOut, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";

const API = process.env.NEXT_PUBLIC_API_URL || "https://api.cricsynthesis.in";

export type Device = { where: "web" | "app"; label: string; place: string; last: string; current: boolean };
export type Connection = { id: string; client: string; host: string | null; created: string | null; lastUsed: string | null };

async function call<T>(user: User, path: string, init: RequestInit = {}): Promise<T> {
  const r = await fetch(`${API}${path}`, { ...init, headers: { Authorization: `Bearer ${await user.getIdToken()}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((d as { detail?: string }).detail || "Something went wrong. Try again.");
  return d as T;
}

export const getSecurity = (user: User, where: "web" | "app" = "web") =>
  call<{ devices: Device[]; connections: Connection[] }>(user, `/account/security?where=${where}`);

export const disconnectApp = (user: User, id: string) =>
  call<{ ok: boolean }>(user, "/account/connections/disconnect", { method: "POST", body: JSON.stringify({ id }) });

export const disconnectAll = (user: User) =>
  call<{ ok: boolean; removed: number }>(user, "/account/connections/disconnect", { method: "POST", body: JSON.stringify({ all: true }) });

/** Ends every sign-in, this one included: other devices stop within the hour, this one signs out now. */
export async function signOutEverywhere(user: User): Promise<void> {
  await call<{ ok: boolean }>(user, "/account/sessions/revoke", { method: "POST" });
  await signOut(auth()).catch(() => {});
}
