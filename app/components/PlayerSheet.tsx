"use client";
// The player view: tap a player's name on a match page to see their projection in plain words (lib/playerView.ts).
// One panel over the page: on the right on wide screens, from the bottom on phones (website and app). Free: the last
// five matches and the record at this ground. Pro: why this projection, the range, and a bowler's likely spell.
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { track } from "@/lib/analytics";
import { loadVenue } from "@/lib/data";
import { usePlan } from "@/lib/firebase";
import { KIND, pct } from "@/lib/format";
import { playerView, type PlayerView, type Reason } from "@/lib/playerView";
import type { MatchDoc, VenueIntel } from "@/lib/types";

const Ctx = createContext<((id: string) => void) | null>(null);
export const CLOSE_EVENT = "cs-close-player";
const ROLE = { bat: "Batter", bowl: "Bowler", all: "Batter and bowler" } as const;

/** A name that opens the player view (plain text where there is no match page around it). */
export function PlayerLink({ id, children }: { id: string; children: React.ReactNode }) {
  const open = useContext(Ctx);
  if (!open) return <>{children}</>;
  return <button type="button" className="pl-link" aria-haspopup="dialog" onClick={(e) => { e.preventDefault(); e.stopPropagation(); open(id); }}>{children}</button>;
}

/** Wraps a match page: its PlayerLinks open the view for `doc`. `scenario`: a MatchSynth Lab result, not the published forecast. */
export function PlayerViews({ doc, scenario = false, children }: { doc: MatchDoc; scenario?: boolean; children: React.ReactNode }) {
  const [id, setId] = useState<string | null>(null);
  const [venue, setVenue] = useState<VenueIntel | null | undefined>(undefined);
  const from = useRef<HTMLElement | null>(null);
  const mid = doc.match.id, hasVenue = !!doc.match.venue_id;
  const open = useCallback((p: string) => {
    from.current = document.activeElement as HTMLElement | null;
    track("player_view", { match_id: mid, scenario });
    setId(p);
  }, [mid, scenario]);
  const close = useCallback(() => { setId(null); from.current?.focus?.(); }, []);
  useEffect(() => { setVenue(undefined); setId(null); }, [mid]);
  useEffect(() => {                                  // read when a player is first opened (the browser usually has it already)
    if (!id || venue !== undefined) return;
    let on = true;
    (hasVenue ? loadVenue(mid) : Promise.resolve(null)).then((v) => { if (on) setVenue(v); }).catch(() => { if (on) setVenue(null); });
    return () => { on = false; };
  }, [id, venue, mid, hasVenue]);
  return (
    <Ctx.Provider value={open}>
      {children}
      {id && <Sheet key={id} doc={doc} venue={venue} id={id} scenario={scenario} onClose={close} />}
    </Ctx.Provider>
  );
}

function Sheet({ doc, venue, id, scenario, onClose }: { doc: MatchDoc; venue: VenueIntel | null | undefined; id: string; scenario: boolean; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const { plan, user } = usePlan();
  useEffect(() => {
    box.current?.focus();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") { onClose(); return; }
      if (e.key !== "Tab" || !box.current) return;                // keep the focus inside the panel
      const f = [...box.current.querySelectorAll<HTMLElement>("a[href], button")];
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0]?.focus(); }
    };
    document.addEventListener("keydown", key);
    window.addEventListener(CLOSE_EVENT, onClose);                 // the phone's back button (components/App.tsx)
    return () => { document.body.style.overflow = overflow; document.removeEventListener("keydown", key); window.removeEventListener(CLOSE_EVENT, onClose); };
  }, [onClose]);

  const v = playerView(doc, venue ?? null, id);
  if (!v) return null;
  const t = doc.match.teams[v.team];
  const pro = plan === "pro", style = [v.p.profile?.hand && v.p.profile.hand !== "unknown" ? `${v.p.profile.hand === "left" ? "Left" : "Right"}-hand bat` : null,
    v.role !== "bat" && v.p.profile?.bowling_kind && v.p.profile.bowling_kind !== "unknown" ? KIND[v.p.profile.bowling_kind] : null].filter(Boolean).join(" · ");
  return createPortal(
    <div className="plv-wrap">
      <div className="info-scrim" aria-hidden="true" onClick={onClose} />
      <div ref={box} className="plv-panel" role="dialog" aria-modal="true" aria-labelledby="plv-name" tabIndex={-1}>
        <div className="plv-top">
          <div>
            <h2 id="plv-name">{v.p.name}</h2>
            <p className="small muted"><span className="team-dot" style={{ background: v.team ? "var(--team-b)" : "var(--team-a)" }} />{t?.name} · {ROLE[v.role]}{style && <> · {style}</>}</p>
          </div>
          <button type="button" className="info-x" aria-label="Close" onClick={onClose}>
            <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>
        </div>
        {venue === undefined ? <div className="skeleton" style={{ height: 120, borderRadius: 12 }} aria-busy="true" /> : <LastFive v={v} />}
        {plan === undefined ? <div className="skeleton" style={{ height: 220, borderRadius: 12, marginTop: 16 }} aria-busy="true" />
          : pro ? <Detail v={v} scenario={scenario} /> : <Offer signedIn={!!user} />}
      </div>
    </div>, document.body);
}

function LastFive({ v }: { v: PlayerView }) {
  const bat = v.role !== "bowl", bowl = v.role !== "bat";
  const row = (label: string, a: number[]) => (
    <div className="plv-five"><span className="cs-k">{label}</span>
      <ol>{a.map((x, i) => <li key={i} className={i === a.length - 1 ? "is-last" : undefined}>{x}</li>)}</ol></div>
  );
  return (
    <section>
      <h3>Last five matches</h3>
      {v.form ? <>
        {bat && row("Runs", v.form.runs)}
        {bowl && row("Wickets", v.form.wickets)}
        <p className="small muted">Latest on the right.{bat && v.form.runs.includes(0) && " A 0 can also mean they didn't bat."}</p>
      </> : <p className="small muted">{"Not enough recent matches in our records."}</p>}
      {v.ground && <div className="plv-ground"><span className="cs-k">At this ground, last five years</span>
        {bat && v.ground.bat && <p>{v.ground.bat}</p>}{bowl && v.ground.bowl && <p>{v.ground.bowl}</p>}</div>}
    </section>
  );
}

const List = ({ rows, good }: { rows: Reason[]; good: boolean }) => (
  <ul className={`plv-why ${good ? "is-plus" : "is-minus"}`}>
    {rows.map((r) => <li key={r.title}><span className="plv-sign" aria-label={good ? "For" : "Against"}>{good ? "+" : "\u2212"}</span><div><b>{r.title}</b><p>{r.text}</p></div></li>)}
  </ul>
);

function Detail({ v, scenario }: { v: PlayerView; scenario: boolean }) {
  const w = v.bowling, r = v.runs;
  return (
    <>
      <section>
        <h3>Why this projection</h3>
        {v.plus.length + v.minus.length ? <><List rows={v.plus} good /><List rows={v.minus} good={false} /></>
          : <p className="small muted">Nothing stands out either way: close to an average player in this role.</p>}
      </section>
      {r && <section>
        <h3>Runs{scenario ? " in your scenario" : ""}</h3>
        <div className="plv-range">
          <div><span className="cs-k">Poor day</span><b>{r.poor}</b></div>
          <div className="is-mid"><span className="cs-k">Usual day</span><b>{r.usual}</b></div>
          <div><span className="cs-k">Big day</span><b>{r.big}</b></div>
        </div>
        <p className="small muted">In 10 matches like this, expect about 5 below {r.usual}, 1 at {r.poor} or less and 1 at {r.big} or more. {r.note}</p>
      </section>}
      {w && <section>
        <h3>Bowling{scenario ? " in your scenario" : ""}</h3>
        <div className="plv-range">
          <div><span className="cs-k">Overs</span><b>{w.overs.toFixed(1)}</b></div>
          <div className="is-mid"><span className="cs-k">Wickets</span><b>{w.wickets.toFixed(1)}</b></div>
          <div><span className="cs-k">Runs an over</span><b>{w.economy.toFixed(1)}</b></div>
        </div>
        <p className="small muted">Chance of at least 1 wicket {pct(w.p1)}, 2 wickets {pct(w.p2)}, 3 wickets {pct(w.p3)}.</p>
        {v.targets.length > 0 && <><span className="cs-k">Likeliest to dismiss</span>
          <ul className="plv-targets">{v.targets.map((x) => <li key={x.name}><span>{x.name}</span><b>{pct(x.p)}</b></li>)}</ul></>}
      </section>}
    </>
  );
}

function Offer({ signedIn }: { signedIn: boolean }) {
  return (
    <section className="plv-offer">
      <h3>Why this projection</h3>
      <p>Pro shows what&apos;s for and against this player, their poor, usual and big day, and a bowler&apos;s likely spell.</p>
      <Link className="btn" href={typeof window !== "undefined" && window.location.pathname.startsWith("/m/") ? "/m/pro/" : "/pro/"} onClick={() => track("pro_cta", { cta_source: "player_view", section: "Player view", signed_in: signedIn })}>See CricSynthesis Pro</Link>
    </section>
  );
}
