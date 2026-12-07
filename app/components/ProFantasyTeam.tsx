"use client";
// The fantasy team card (and its table) in a fantasy preview before the match. The built page carries only a masked
// team (lib/preview.ts maskTeam: sides, roles and the total, no names, points or captaincy), shown faded under the
// sign-in or Pro offer (CardLock). A Pro account loads the match file in the browser (lib/data loadMatch, which
// decrypts the Pro part when the site's files are locked) and sees the real team, built by the same code as the page.
import { useEffect, useState } from "react";
import CardLock from "@/components/CardLock";
import FantasyPitch from "@/components/FantasyPitch";
import { loadMatch } from "@/lib/data";
import { usePlan } from "@/lib/firebase";
import { fantasyTeam, type Block } from "@/lib/preview";

type Pitch = Extract<Block, { pitch: unknown }>; type Table = Extract<Block, { table: unknown }>;

function bold(text: string) {
  return text.startsWith("**") && text.endsWith("**") ? <b>{text.slice(2, -2)}</b> : text;
}

function Team({ pitch, table, masked }: { pitch: Pitch; table: Table | null; masked: boolean }) {
  const p = pitch.pitch;
  return (
    <>
      <FantasyPitch players={p.players} captain={p.captain} vice={p.vice} short={p.short} total={p.total} match={p.match} masked={masked}
        note={p.xis ? "Projected points (C 2×, VC 1.5×) with the playing XIs." : "Projected points (C 2×, VC 1.5×) with probable XIs: check them at the toss."} />
      {table && (
        <div className="post-table"><table>
          <thead><tr>{table.table.head.map((h, i) => <th key={i}>{h}</th>)}</tr></thead>
          <tbody>{table.table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{bold(c)}</td>)}</tr>)}</tbody>
        </table></div>
      )}
    </>
  );
}

export default function ProFantasyTeam({ matchId, masked }: { matchId: string; masked: { pitch: Pitch; table: Table | null } }) {
  const { plan } = usePlan();
  const [real, setReal] = useState<{ pitch: Pitch; table: Table } | null>(null);
  useEffect(() => {
    if (plan !== "pro" || real) return;
    let live = true;
    loadMatch(matchId).then((d) => { const t = fantasyTeam(d); if (live && t && !d.masked) setReal(t); }).catch(() => {});
    return () => { live = false; };
  }, [plan, matchId, real]);
  if (plan === "pro" && real) return <Team pitch={real.pitch} table={masked.table ? real.table : null} masked={false} />;
  return <CardLock matchId={matchId}><Team pitch={masked.pitch} table={masked.table} masked /></CardLock>;
}
