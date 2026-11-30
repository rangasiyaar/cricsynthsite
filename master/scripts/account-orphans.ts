// Run by .github/workflows/account-orphans.yml: records left under users/{uid} by a deleted account (no sign-in, no
// profile doc, no keys and no usage), e.g. a late visit recreating activity/recent. Prints a short id (first 6
// characters), what is left and when it was last written; no names or emails. Read-only unless REMOVE=yes, which
// deletes exactly those leftover records.
import { Google } from "../src/gcp.ts";

const env = process.env;
if (!env.GOOGLE_SA) throw new Error("Needs GOOGLE_SA");
const g = new Google(env.GOOGLE_SA);
const uidOf = (p: string) => p.split("/")[1] || "";
const auth = new Set((await g.users()).map((u) => u.uid));
const parents = await g.list("users", true);
const profile = new Set(parents.filter((d) => d._created).map((d) => d._id));
const left = new Map<string, { what: string[]; updated: string }>();
const add = (uid: string, what: string, at?: string) => {
  const r = left.get(uid) ?? { what: [], updated: "" };
  if (!r.what.includes(what)) r.what.push(what);
  if (at && at > r.updated) r.updated = at;
  left.set(uid, r);
};
for (const c of ["keys", "requests", "usage", "billing", "activity"]) {
  for (const d of await g.group(c).catch(() => [])) if (d._path.startsWith("users/")) add(uidOf(d._path), `${c}/${d._id}`, d._updated);
}
for (const d of parents) if (!d._created) add(d._id, "(parent with only sub-records)");
const ghosts = [...left].filter(([uid, r]) => !auth.has(uid) && !profile.has(uid)
  && !r.what.some((w) => w.startsWith("keys/") || w.startsWith("usage/")));
console.log(`Sign-ins: ${auth.size} · profile docs: ${profile.size}`);
console.log(`Listed but "No such account": ${ghosts.length}`);
for (const [uid, r] of ghosts) {
  console.log(`- ${uid.slice(0, 6)}…  left: ${r.what.filter((w) => !w.startsWith("(")).join(", ") || "nothing but the parent"}  · last written ${r.updated.slice(0, 16).replace("T", " ") || "?"} UTC`);
  if (env.REMOVE === "yes") {
    for (const w of r.what.filter((x) => !x.startsWith("("))) await g.remove(`users/${uid}/${w}`);
    console.log(`  removed`);
  }
}
