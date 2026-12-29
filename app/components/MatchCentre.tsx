"use client";
import TeaserLock from "@/components/TeaserLock";
import { teaserDoc, useUnlocked } from "@/lib/unlock";
import { Fragment, useEffect, useState } from "react";
import { ChaseCurve, Checkpoints, PlayerLadder, RunFan, WinCurve } from "@/components/Analysis";
import Snapshot from "@/components/Snapshot";
import Link from "next/link";
import { track } from "@/lib/analytics";
import { usePlan } from "@/lib/firebase";
import Scoreboard from "@/components/Scoreboard";
import { Histogram, Num, OverBars, P, WicketHeatmap, type Marker } from "@/components/charts";
import VenueIntel from "@/components/VenueIntel";
import { KIND, num, pct, range } from "@/lib/format";
import { rate, type Rated } from "@/lib/ratings";
import FantasyPitch from "@/components/FantasyPitch";
import { PlayerLink, PlayerViews } from "@/components/PlayerSheet";
import type { FantasyPicks, FantasySwap, FantasyTeam, MatchDoc, PlayerRow, TeamSummary } from "@/lib/types";
import Info from "@/components/Info";

const TABS = ["Overview", "Scores", "Wickets", "Players", "Top players", "MVP", "Matchups"] as const;
const SHORT: Record<string, string> = { "Top players": "Top", "Venue intelligence": "Venue", Matchups: "Batter v bowler" };
const FULL: Record<string, string> = { "Venue intelligence": "Venue", Matchups: "Batter v bowler" };   // the tab bar is full on wide screens
type Tab = (typeof TABS)[number] | "Venue intelligence" | "Fantasy";
/** The name shown for a section (keys stay the same so links keep working). */
export const sectionName = (t: string): string => FULL[t] ?? t;
const COLORS = ["var(--team-a)", "var(--team-b)"];
const icon = (d: string) => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
export const TAB_ICONS: Record<string, React.ReactNode> = {
  Overview: icon("M4 4h7v7H4zM13 4h7v4h-7zM13 10h7v10h-7zM4 13h7v7H4z"),
  Scores: icon("M4 20V10M10 20V4M16 20v-7M22 20H2"),
  Wickets: icon("M7 4v16M12 4v16M17 4v16M5 4h14"),
  Players: icon("M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 11a3 3 0 1 0 0-6M22 21a6 6 0 0 0-4-5.6"),
  Matchups: icon("M7 7h11l-3-3M17 17H6l3 3"),
  "Top players": icon("M4 20h4V10H4zM10 20h4V4h-4zM16 20h4v-7h-4z"),
  MVP: icon("M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"),
  Fantasy: icon("M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM17 5h3a3 3 0 0 1-3 4M7 5H4a3 3 0 0 0 3 4"),
  "Venue intelligence": icon("M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6z"),
  // MatchSynth Lab: a flask whose neck is a bat handle (grip bands), with a ball inside
  Lab: (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.6 2.5h4.8M10.4 5h3.2M10.4 7.3h3.2" />
      <path d="M10.4 2.5v7L5.6 18.6a1.6 1.6 0 0 0 1.4 2.4h10a1.6 1.6 0 0 0 1.4-2.4L13.6 9.5v-7" />
      <circle cx="12" cy="16.4" r="2.5" />
    </svg>
  ),
};

/** The sections of the match centre for one summary (Fantasy only when the match has picks). */
export type Section = Tab;
export const sectionsFor = (doc: MatchDoc): Section[] =>
  [...TABS, ...(doc.match.venue_id ? ["Venue intelligence" as const] : []), ...(doc.fantasy ? ["Fantasy" as const] : [])];

/** One section's content: the website shows it under a tab, the app on a screen of its own. */
export function SectionView({ doc, section, live = true, onOpen, hrefFor, scoreboard }: { doc: MatchDoc; section: Section; live?: boolean;
                              onOpen?: (s: Section) => void; hrefFor?: (s: Section) => string; scoreboard?: boolean }) {
  return <PlayerViews doc={doc} scenario={!!doc.fantasy?.scenario}><SectionBody doc={doc} section={section} live={live} onOpen={onOpen} hrefFor={hrefFor} scoreboard={scoreboard} /></PlayerViews>;
}

function SectionBody({ doc, section, live, onOpen, hrefFor, scoreboard }: { doc: MatchDoc; section: Section; live?: boolean;
                              onOpen?: (s: Section) => void; hrefFor?: (s: Section) => string; scoreboard?: boolean }) {
  switch (section) {
    case "Overview": return <Overview doc={doc} live={live} onOpen={onOpen as ((s: string) => void) | undefined}
                                      hrefFor={hrefFor as ((s: string) => string) | undefined} scoreboard={scoreboard} />;
    case "Scores": return <Scores doc={doc} />;
    case "Wickets": return <Wickets doc={doc} />;
    case "Players": return <Players doc={doc} />;
    case "Top players": return <TopPlayers doc={doc} />;
    case "MVP": return <Mvp doc={doc} />;
    case "Matchups": return <Matchups doc={doc} />;
    case "Venue intelligence": return <VenueIntel doc={doc} />;
    case "Fantasy": return doc.fantasy ? <Fantasy doc={doc} /> : null;
  }
}

/** Every section but the Overview is part of CricSynthesis Pro (like MatchSynth Lab). */
export const isProSection = (s: Section) => s !== "Overview";

/** A Pro section: for Pro, the section (once the match is unlocked); without Pro, the masked teaser in place with the
 *  offer and a way back to the Overview (components/TeaserLock.tsx). */
function ProSection({ section, doc, pending, children, onBack, render }: { section: Section; doc: MatchDoc; pending: boolean;
  children: React.ReactNode; onBack: () => void; render: (d: MatchDoc) => React.ReactNode }) {
  const { plan } = usePlan();
  if (!isProSection(section)) return <>{children}</>;
  if (plan === undefined || (plan === "pro" && pending)) return <div className="skeleton card" style={{ minHeight: 280, marginTop: 24 }} aria-busy="true" />;
  if (plan === "pro" && !doc.masked) return <>{children}</>;
  if (plan === "pro") return <div className="notice" style={{ marginTop: 24 }}>Couldn&apos;t open this tab right now. Check your connection and reload the page.</div>;
  const t = teaserDoc(doc);
  return <TeaserLock doc={doc} section={section} label={sectionName(section)} onBack={onBack}>{t ? render(t) : null}</TeaserLock>;
}

/** The match-centre tabs for any summary: the published forecast, or a MatchSynth Lab scenario (live = false hides the
 *  live engine, which always runs the published match). */
export function ForecastTabs({ doc: shown, extra, live = true, initial, onTab, labHref }: { doc: MatchDoc; extra?: React.ReactNode; live?: boolean;
                                                                       initial?: string | null; onTab?: (t: string) => void;
                                                                       labHref?: string }) {
  const { plan } = usePlan();
  const { doc, pending } = useUnlocked(shown, plan === "pro");
  const tabs = sectionsFor(doc);
  const [tab, setTab] = useState<Tab>(() => tabs.find((t) => t.toLowerCase() === (initial ?? "").toLowerCase()) ?? "Overview");
  // phones (with labHref, the match page): the app's layout, a list of the sections that each open on their own with a way
  // back to the list; it starts on the list unless the address names a section. Wider screens keep the tab bar.
  const [menu, setMenu] = useState(() => !tabs.some((t) => t.toLowerCase() === (initial ?? "").toLowerCase()));
  const shownTab = labHref && menu ? "Overview" : tab;
  useEffect(() => { onTab?.(shownTab); }, [shownTab, onTab]);
  const open = (t: Tab) => { track("match_tab", { tab: t, match_id: doc.match.id }); setTab(t); setMenu(false); window.scrollTo({ top: 0 }); };
  return (
    <div className={labHref ? `mc-phone${menu ? " mc-menu" : ""}` : undefined}>
      {labHref && (
        <div className="mc-list">
          <Link href={labHref} className="btn mc-lab">{TAB_ICONS.Lab}<span>Open in MatchSynth Lab</span></Link>
          <div className="mc-list-label">Match centre</div>
          <div className="mc-rows">
            {tabs.map((t) => (
              <button key={t} type="button" className="mc-row" onClick={() => open(t)}>
                <span className="mc-row-ico" aria-hidden="true">{TAB_ICONS[t]}</span>
                <span className="mc-row-name">{FULL[t] ?? t}</span>
                <span className="mc-row-go" aria-hidden="true">›</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {labHref && (
        <div className="mc-back">
          <button type="button" className="linkish" onClick={() => { setMenu(true); window.scrollTo({ top: 0 }); }}>‹ Match centre</button>
          <h2>{FULL[tab] ?? tab}</h2>
        </div>
      )}
      <div className="tabs mc-tabs" role="tablist" style={{ "--mc-n": tabs.length + (extra ? 1 : 0) } as React.CSSProperties}>
        {tabs.map((t) => (
          <button key={t} role="tab" aria-selected={tab === t} onClick={() => {
            track("match_tab", { tab: t, match_id: doc.match.id });
            setTab(t);
          }}>
            <span className="mc-ico" aria-hidden="true">{TAB_ICONS[t]}</span><span className="mc-label">{SHORT[t] ? <><span className="mc-full">{FULL[t] ?? t}</span><span className="mc-short">{SHORT[t]}</span></> : t}</span>
          </button>
        ))}
        {extra}
      </div>
      <div key={tab} className="anim-fade mc-body"><ProSection section={tab} doc={doc} pending={pending} onBack={() => { setTab("Overview"); if (labHref) setMenu(true); }}
        render={(d) => <SectionView doc={d} section={tab} live={false} />}><SectionView doc={doc} section={tab} live={live} scoreboard={live}
        onOpen={(t) => { if (tabs.includes(t)) { setTab(t); setMenu(false); window.scrollTo({ top: 0, behavior: "smooth" }); } }} /></ProSection></div>
    </div>
  );
}

/** `heading`: the page's own h1 (the per-match pages bring theirs); `initialTab`: a tab name, e.g. "fantasy". */
export default function MatchCentre({ doc, initialTab, heading = true }: { doc: MatchDoc; initialTab?: string | null; heading?: boolean }) {
  useEffect(() => { if (initialTab === "lab") window.location.replace(`/lab/?id=${encodeURIComponent(doc.match.id)}`); }, [initialTab, doc.match.id]);
  const { match, summary: s } = doc;
  useEffect(() => { track("match_view", { match_id: match.id, format: match.format, competition: match.competition }); }, [match.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [a, b] = s.teams.map((t) => t.name);
  const pa = s.result.win[a], pb = s.result.win[b];
  const [tab, setTab] = useState("Overview");
  return (
    <div className="page-head" style={{ paddingTop: 40, paddingBottom: 80 }}>
      {heading && <h1 className="sr-only">{a} v {b}</h1>}
      <Scoreboard doc={doc} series slim={tab !== "Overview"} foot={tab === "Overview" && s.result.tie > 0.002 ? <span className="sb-note">Tie {pct(s.result.tie, 1)}</span> : undefined} />

      <ForecastTabs doc={doc} initial={initialTab} onTab={setTab} labHref={`/lab/?id=${encodeURIComponent(match.id)}`} extra={
        <Link role="tab" className="tab-link" href={`/lab/?id=${encodeURIComponent(match.id)}`}>
          <span className="mc-ico" aria-hidden="true">{TAB_ICONS.Lab}</span>
          <span className="mc-label"><span className="mc-full">MatchSynth Lab</span><span className="mc-short">Lab</span></span>
        </Link>} />

    </div>
  );
}


type Split = "all" | "first" | "second";

/** Each side's median, likely (50%) and 80% ranges, for all simulations or only when batting first / chasing. */
function markers(s: MatchDoc["summary"], split: Split = "all"): Marker[] {
  return s.teams.map((t, k) => {
    const sc = split === "all" ? t.batting.score
      : t.batting.by_innings?.find((b) => b.innings === (split === "first" ? 1 : 2))?.score ?? t.batting.score;
    return { color: COLORS[k], name: t.name, q10: sc.q["10"], q25: sc.q["25"], q50: sc.q["50"], q75: sc.q["75"], q90: sc.q["90"],
             mean: sc.mean ?? undefined };
  });
}

function histSeries(s: MatchDoc["summary"]) {
  return s.teams.map((t, k) => ({ name: t.name, color: COLORS[k], points: t.batting.score.hist.map((h) => ({ x: h.from, p: h.p })) }));
}

function binWidth(s: MatchDoc["summary"]) {
  const h = s.teams[0].batting.score.hist;
  return h.length > 1 ? h[1].from - h[0].from : 10;
}

/** Expected wickets down by the usual checkpoints, from the per-over expectations. */
function ExpectedWickets({ t, rules }: { t: TeamSummary; rules: { overs: number; pp: number } }) {
  const marks = rules.overs <= 20 ? [rules.pp, Math.round(rules.overs / 2), Math.round(rules.overs * 0.75)] : [10, 25, 40];
  const by = (o: number) => t.batting.per_over.filter((r) => r.over <= o).reduce((a, r) => a + r.wickets, 0);
  return (
    <div className="xw">Expected wickets down: {marks.map((o) => <span key={o}>by over {o} <b>{by(o).toFixed(1)}</b></span>)}</div>
  );
}

function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map(([v, l]) => <button key={v} type="button" aria-pressed={value === v} onClick={() => onChange(v)}>{l}</button>)}
    </div>
  );
}

function Overview({ doc, onOpen, hrefFor, scoreboard }: { doc: MatchDoc; live?: boolean; onOpen?: (s: string) => void;
                                                       hrefFor?: (s: string) => string; scoreboard?: boolean }) {
  return (
    <div className="grid">
      <Snapshot doc={doc} onOpen={onOpen} hrefFor={hrefFor} scoreboard={scoreboard} />
    </div>
  );
}

function Scores({ doc }: { doc: MatchDoc }) {
  const s = doc.summary;
  const [split, setSplit] = useState<Split>("all");
  const [mode, setMode] = useState<"dist" | "cdf">("dist");
  const legend = <div className="legend">{s.teams.map((t, k) => <span key={t.name}><i style={{ background: COLORS[k] }} />{t.name}</span>)}</div>;
  return (
    <div className="grid">
      <div className="card">
        <div className="card-head">
          <h3>Final totals<Info k="final-totals" /></h3>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <Seg label="Innings" value={split} onChange={setSplit} options={[["all", "All"], ["first", "Batting first"], ["second", "Chasing"]]} />
            <Seg label="View" value={mode} onChange={setMode} options={[["dist", "How often"], ["cdf", "Chance of reaching"]]} />
          </div>
        </div>
        {legend}
        <Histogram W={1100} width={binWidth(s)} xLabel="runs" series={histSeries(s)} markers={markers(s, split)} mode={mode} height={260} />
      </div>
      <div className="grid g2"><RunFan s={s} /><Checkpoints s={s} short={doc.match.teams.map((t) => t.short)} /></div>
      <div className="card">
        <h3>Runs per over<Info k="runs-per-over" /></h3>
        {legend}
        <OverBars W={1100} height={220} format={(v) => v.toFixed(1)} unit="runs" phases={s.meta.rules} rolling
                  series={s.teams.map((t, k) => ({ name: t.name, color: COLORS[k], values: t.batting.per_over.map((o) => o.runs) }))} />
      </div>
      <div className="grid g2"><WinCurve s={s} /><ChaseCurve s={s} /></div>
      <div className="grid g2">
        {s.teams.map((t, k) => (
          <div key={t.name} className="card">
            <h3 style={{ color: COLORS[k] }}>{t.name} by phase<Info k="phase-table" /></h3>
            <div className="table-wrap"><table>
              <thead><tr><th>Phase</th><th className="ph-hide">Overs</th><th className="num">Runs</th><th className="num ph-hide">Likely</th><th className="num"><Ph full="Wickets" short="Wkts" /></th><th className="num"><Ph full="No wicket" short="No wkt" /></th></tr></thead>
              <tbody>{t.batting.phases.map((ph) => (
                <tr key={ph.phase}><td>{ph.phase}<span className="ph-line">overs {ph.overs[0]}–{ph.overs[1]} · likely {range(ph.runs.q, "25", "75")}</span></td><td className="mono ph-hide">{ph.overs[0]}–{ph.overs[1]}</td>
                  <td className="num">{num(ph.runs.q["50"])}</td><td className="num ph-hide">{range(ph.runs.q, "25", "75")}</td>
                  <td className="num">{num(ph.wickets.mean, 1)}</td><td className="num">{pct(ph.p_no_wicket)}</td></tr>
              ))}</tbody>
            </table></div>
            <h3 style={{ marginTop: 20 }}>Chance of reaching…<Info k="chance-of-reaching" /></h3>
            <div className="table-wrap"><table><tbody>
              {Object.entries(t.batting.score.p_at_least).filter((_, i, arr) => i % Math.ceil(arr.length / 6) === 0).map(([m, p]) => (
                <tr key={m}><td>{m}+</td><td className="num"><P p={p} /></td></tr>
              ))}
            </tbody></table></div>
            <p className="small muted" style={{ marginTop: 12 }}>Extras: {num(t.batting.extras.wides, 1)} wides, {num(t.batting.extras.no_balls, 1)} no-balls, {num(t.batting.extras.byes, 1)} byes/leg-byes on average.</p>
          </div>
        ))}
      </div>
    </div>
  );
}

function Wickets({ doc }: { doc: MatchDoc }) {
  const s = doc.summary;
  const overs = s.meta.rules.overs;
  return (
    <div className="grid">
      <div className="card">
        <h3>Chance of a wicket in each over<Info k="wicket-each-over" /></h3>
        <div className="legend">{s.teams.map((t, k) => <span key={t.name}><i style={{ background: COLORS[k] }} />{t.name} batting</span>)}</div>
        <OverBars W={1100} height={220} phases={s.meta.rules} average
                  series={s.teams.map((t, k) => ({ name: t.name, color: COLORS[k], values: t.batting.per_over.map((o) => o.p_wicket) }))} />
      </div>
      {s.teams.map((t, k) => <TeamWickets key={t.name} t={t} color={COLORS[k]} overs={overs} rules={s.meta.rules} />)}
    </div>
  );
}

function TeamWickets({ t, color, overs, rules }: { t: TeamSummary; color: string; overs: number; rules: { overs: number; pp: number } }) {
  const fow = t.batting.fall_of_wickets.filter((f) => f.by_over && f.p > 0.02);
  return (
    <div className="card">
      <h3 style={{ color }}>When {t.name} lose wickets<Info k="when-wickets" /></h3>
      <ExpectedWickets t={t} rules={rules} />
      <WicketHeatmap color={color} overs={overs} rows={fow.map((f) => ({ label: `Wkt ${f.wicket}`, values: f.by_over! }))} />
      <div className="table-wrap" style={{ marginTop: 16 }}><table>
        <thead><tr><th><Ph full="Wicket" short="Wkt" /></th><th className="num">Falls</th><th className="num"><Ph full="Typical over" short="Over" /></th><th className="num">Score</th><th className="num"><Ph full="Partnership" short="P'ship" /></th><th className="ph-hide">Likely bowler</th><th className="ph-hide">Likely batter out</th></tr></thead>
        <tbody>{fow.map((f) => {
          const bowler = f.bowler?.[0] ? `${f.bowler[0].name} (${pct(f.bowler[0].p)})` : "run out / —";
          const batter = f.batter?.[0] ? `${f.batter[0].name} (${pct(f.batter[0].p)})` : "—";
          return (
            <Fragment key={f.wicket}>
              <tr className="ph-has-sub"><td>{f.wicket}</td><td className="num">{pct(f.p)}</td><td className="num">{num(f.over?.q["50"])}</td>
                <td className="num">{num(f.score?.q["50"])}</td><td className="num">{num(f.partnership?.q["50"])}</td>
                <td className="ph-hide">{bowler}</td><td className="ph-hide">{batter}</td></tr>
              <tr className="ph-sub"><td colSpan={5}>Likely bowler <b>{bowler}</b> · batter out <b>{batter}</b></td></tr>
            </Fragment>
          );
        })}</tbody>
      </table></div>
    </div>
  );
}

function Rating({ v, max, k }: { v: number; max: number; k: number }) {
  return (
    <span className="rt"><span className="rt-track"><i style={{ width: `${(100 * v) / max}%`, background: COLORS[k] }} /></span>
      <b>{max === 10 ? v.toFixed(1) : v}</b></span>
  );
}

function Who({ r }: { r: Rated }) {
  return <PlayerName p={r.p} />;
}

/** All 22 players twice: ranked by batting rating, and by bowling rating (1–100). */
function TopPlayers({ doc }: { doc: MatchDoc }) {
  const rows = rate(doc.summary);
  const short = doc.match.teams.map((t) => t.short);
  const list = (key: "bat" | "bowl") => [...rows].sort((a, b) => b[key] - a[key] || b.mvp - a.mvp);
  return (
    <div className="grid g2">
      {(["bat", "bowl"] as const).map((key) => (
        <div key={key} className="card">
          <h3>{key === "bat" ? "Top batters" : "Top bowlers"}<Info k="top-players" /></h3>
          <div className="table-wrap"><table className="rank-table">
            <thead><tr><th>#</th><th>Player</th><th className="num ph-hide">{key === "bat" ? "Runs · SR" : "Wkts · Econ"}</th><th className="num">Rating</th></tr></thead>
            <tbody>{list(key).map((r, i) => {
              const stat = key === "bat"
                ? (r.runs !== null ? `${num(r.runs, 0)} · ${num(r.sr, 0)}` : "—")
                : (r.wkts !== null ? `${num(r.wkts, 1)} · ${num(r.econ, 1)}` : "—");
              return (
                <tr key={r.p.id}><td className="mono">{i + 1}</td>
                  <td><span className="team-dot" style={{ background: COLORS[r.team] }} /><Who r={r} /> <span className="small muted">{short[r.team]}</span>
                    <span className="ph-line">{key === "bat" ? "Runs · SR" : "Wkts · Econ"} {stat}</span></td>
                  <td className="num small muted ph-hide">{stat}</td>
                  <td className="num"><Rating v={r[key]} max={100} k={r.team} /></td></tr>
              );
            })}</tbody>
          </table></div>
        </div>
      ))}
    </div>
  );
}

/** All 22 players on one list: expected contribution with bat and ball, as a 1–10 rating. */
function Mvp({ doc }: { doc: MatchDoc }) {
  const rows = [...rate(doc.summary)].sort((a, b) => b.mvp - a.mvp);
  const short = doc.match.teams.map((t) => t.short);
  return (
    <div className="card">
      <h3>Most valuable players<Info k="mvp" /></h3>
      <div className="table-wrap"><table className="rank-table">
        <thead><tr><th>#</th><th>Player</th><th className="num">Bat</th><th className="num">Bowl</th><th className="num">MVP</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.p.id}><td className="mono">{i + 1}</td>
            <td><span className="team-dot" style={{ background: COLORS[r.team] }} /><Who r={r} /> <span className="small muted">{short[r.team]}</span></td>
            <td className="num">{r.bat}</td><td className="num">{r.bowl}</td>
            <td className="num"><Rating v={r.mvp} max={10} k={r.team} /></td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

function Players({ doc }: { doc: MatchDoc }) {
  const s = doc.summary;
  const od = s.meta.format === "OD";
  const [m1, m2] = od ? ["50", "100"] : ["30", "50"];
  return (
    <div className="grid">
      <PlayerLadder s={s} />
      {s.teams.map((t, k) => (
        <div key={t.name} className="card">
          <h3 style={{ color: COLORS[k] }}>{t.name}<Info k="player-tables" label="batting and bowling" /></h3>
          <div className="table-wrap"><table>
            <thead><tr><th className="ph-hide">#</th><th>Batting</th><th className="num"><Ph full="Runs when batting" short="Runs" /></th><th className="num ph-hide">Likely</th><th className="num">{m1}+</th><th className="num">{m2}+</th><th className="num ph-hide">Duck</th><th className="num"><Ph full="Top scorer" short="Top" /></th><th className="ph-hide">Most likely out to</th></tr></thead>
            <tbody>{t.players.filter((p) => p.batting).sort((x, y) => x.batting!.slot - y.batting!.slot).map((p) => {
              const out = p.batting!.dismissed_by[0] ? `${p.batting!.dismissed_by[0].name} (${pct(p.batting!.dismissed_by[0].p)})` : "—";
              const rb = p.batting!.runs_if_bats ?? p.batting!.runs;               // the innings he bats (older files: every match)
              const bats = p.batting!.runs_if_bats && p.batting!.p_bats < 0.95 ? `bats in ${pct(p.batting!.p_bats)}` : null;
              return (
                <tr key={p.id}><td className="mono ph-hide">{p.batting!.slot}</td>
                  <td><span className="ph-only mono">{p.batting!.slot}. </span><PlayerName p={p} />{bats && <span className="small muted ph-hide"> · {bats}</span>}<span className="ph-line">{bats && `${bats} · `}likely {range(rb.q, "25", "75")} · duck {pct(p.batting!.p_duck)} · out to {out}</span></td>
                  <td className="num">{num(rb.mean, 1)}</td><td className="num ph-hide">{range(rb.q, "25", "75")}</td>
                  <td className="num"><P p={p.batting!.p_at_least[m1]} width={40} /></td><td className="num">{pct(p.batting!.p_at_least[m2])}</td>
                  <td className="num ph-hide">{pct(p.batting!.p_duck)}</td><td className="num">{pct(p.batting!.p_top_scorer)}</td>
                  <td className="ph-hide">{out}</td></tr>
              );
            })}</tbody>
          </table></div>
          <div className="table-wrap" style={{ marginTop: 14 }}><table>
            <thead><tr><th>Bowling</th><th className="num ph-hide">Overs</th><th className="num"><Ph full="Wickets (avg)" short="Wkts" /></th><th className="num">2+</th><th className="num ph-hide">3+</th><th className="num"><Ph full="Economy" short="Econ" /></th><th className="num"><Ph full="Best bowler" short="Best" /></th><th className="ph-hide">Style</th></tr></thead>
            <tbody>{t.players.filter((p) => p.bowling && p.bowling.p_bowls > 0.25).sort((x, y) => y.bowling!.overs - x.bowling!.overs).map((p) => (
              <tr key={p.id}><td><PlayerName p={p} /><span className="ph-line">{num(p.bowling!.overs, 1)} overs · 3+ {pct(p.bowling!.p_wickets["3"])} · {KIND[p.profile.bowling_kind ?? "unknown"]}</span></td>
                <td className="num ph-hide">{num(p.bowling!.overs, 1)}</td>
                <td className="num">{num(p.bowling!.wickets.mean, 2)}</td><td className="num"><P p={p.bowling!.p_wickets["2"]} width={40} /></td>
                <td className="num ph-hide">{pct(p.bowling!.p_wickets["3"])}</td><td className="num">{num(p.bowling!.economy, 2)}</td>
                <td className="num">{pct(p.bowling!.p_best_bowler)}</td><td className="small muted ph-hide">{KIND[p.profile.bowling_kind ?? "unknown"]}</td></tr>
            ))}</tbody>
          </table></div>
        </div>
      ))}
    </div>
  );
}

/** A table header with a shorter label on phones (globals.css .ph-full / .ph-short). */
export function Ph({ full, short }: { full: string; short: string }) {
  return <><span className="ph-full">{full}</span><span className="ph-short">{short}</span></>;
}

/** A player's name; a newcomer with no past matches gets a "new" tag and a plain-words hover note. */
function PlayerName({ p }: { p: PlayerRow }) {
  if (p.known) return <PlayerLink id={p.id}>{p.name}</PlayerLink>;
  return <span title="New player: no past matches to go on, so we expect an average performance"><PlayerLink id={p.id}>{p.name}</PlayerLink>
    <span className="tag" style={{ marginLeft: 6 }}>new</span></span>;
}

function Matchups({ doc }: { doc: MatchDoc }) {
  const s = doc.summary;
  const names = new Map<string, string>();
  s.teams.forEach((t) => t.players.forEach((p) => names.set(p.id, p.name)));
  return (
    <div className="card">
      <h3>Batter v bowler<Info k="matchups" /></h3>
      <div className="table-wrap"><table>
        <thead><tr><th>Bowler</th><th>Batter</th><th className="num"><Ph full="Dismissal share" short="Share" /></th></tr></thead>
        <tbody>{s.matchups.slice(0, 25).map((m) => (
          <tr key={`${m.bowler}-${m.batter}`}><td>{names.get(m.bowler) ?? m.bowler}</td><td>{names.get(m.batter) ?? m.batter}</td><td className="num"><P p={m.p} width={120} /></td></tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}

const ROLE: Record<string, string> = { WK: "Keeper", BAT: "Batter", AR: "All-rounder", BOWL: "Bowler" };

/** One fantasy team: each player's expected points (doubled for the captain, 1.5× for the vice-captain). */
function FantasyTable({ doc, t }: { doc: MatchDoc; t: FantasyTeam }) {
  const f = doc.fantasy!;
  const short = doc.match.teams.map((x) => x.short);
  return (
    <div className="table-wrap"><table className="rank-table">
      <thead><tr><th>Player</th><th className="fz-role">Role</th><th className="num">Expected</th></tr></thead>
      <tbody>{t.players.map((p) => {
        const r = f.players[p];
        const mult = p === t.captain ? 2 : p === t.vice_captain ? 1.5 : 1;
        return (
          <tr key={p}>
            <td><span className="team-dot" style={{ background: COLORS[r.team] }} /><PlayerLink id={p}>{r.name ?? p}</PlayerLink> <span className="small muted">{short[r.team]}</span>
              {mult === 2 && <span className="tag pro" style={{ marginLeft: 6 }}>C</span>}
              {mult === 1.5 && <span className="tag" style={{ marginLeft: 6 }}>VC</span>}</td>
            <td className="small muted fz-role">{ROLE[r.role ?? ""] ?? "—"}</td>
            <td className="num">{num(r.expected * mult)}{mult > 1 && <span className="small muted"> ({mult}×)</span>}</td>
          </tr>
        );
      })}</tbody>
      <tfoot><tr><td><b>Team total</b></td><td className="fz-role" /><td className="num"><b>{num(t.expected)}</b></td></tr></tfoot>
    </table></div>
  );
}

/** A player's best swap (cricsim/fantasy.py swaps): who, how often he outscores the player in the simulated matches,
 *  and the difference in expected points; "hedge" when the two tend to have their good days in different matches. */
function Swap({ s, p, id, short, compact = false }: { s: FantasySwap; p: FantasyPicks["players"][string]; id: string;
                                                      short: string[]; compact?: boolean }) {
  const gain = s.gain > 0 ? `+${s.gain.toFixed(1)}` : `\u2212${Math.abs(s.gain).toFixed(1)}`;
  const pct = Math.round(s.beats * 100);
  return (
    <span className="swap" title={`${p.name ?? id} scored more in ${pct}% of the simulated matches`}>
      <b>{p.name ?? id}</b>{!compact && <span className="muted"> ({short[p.team]})</span>}
      <span className="muted">{compact ? ` · ${pct}% · ${gain} pts` : ` · outscores in ${pct}% · ${gain} pts`}</span>
      {s.hedge && <span className="swap-hedge">hedge</span>}
    </span>
  );
}

/** Every player in the simulated XIs with a fantasy rating out of 10 (expected points against the match's top scorer).
 *  The forecast is re-run when the XIs are named, so the list follows them. */
function FantasyRatings({ doc }: { doc: MatchDoc }) {
  const f = doc.fantasy!;
  const short = doc.match.teams.map((x) => x.short);
  const rows = Object.entries(f.players).sort(([, a], [, b]) => b.expected - a.expected);
  const top = Math.max(rows[0]?.[1].expected ?? 0, 1e-9);
  const rating = (e: number) => Math.min(10, Math.max(1, (10 * e) / top));
  const hasSwap = rows.some(([, r]) => r.swap);
  return (
    <div className="card">
      <div className="card-head"><h3>All players<Info k="fantasy-ratings" label="the fantasy ratings" /></h3><span className="small muted">{doc.match.xis ? "Playing XIs" : "Expected XIs"}</span></div>
      <div className="table-wrap"><table className="rank-table">
        <thead><tr><th>Player</th><th>Team</th><th className="ph-hide">Category</th><th className="num">Rating</th>
          {hasSwap && <th className="swap-col">Best swap<Info k="fantasy-swap" label="the best swap" /></th>}</tr></thead>
        <tbody>{rows.map(([id, r]) => {
          const sw = r.swap && f.players[r.swap.id] ? r.swap : null;
          const cell = (compact: boolean) => sw ? <Swap s={sw} p={f.players[sw.id]} id={sw.id} short={short} compact={compact} />
                                               : <span className="small muted">—</span>;
          return (
            <tr key={id}>
              <td><PlayerLink id={id}>{r.name ?? id}</PlayerLink><span className="ph-line">{ROLE[r.role ?? ""] ?? "—"}</span>{hasSwap && <div className="swap-line small">Swap: {cell(true)}</div>}</td>
              <td><span className="team-dot" style={{ background: COLORS[r.team] }} />{short[r.team]}</td>
              <td className="small muted ph-hide">{ROLE[r.role ?? ""] ?? "—"}</td>
              <td className="num"><b>{rating(r.expected).toFixed(1)}</b><span className="small muted">/10</span></td>
              {hasSwap && <td className="swap-col">{cell(false)}</td>}
            </tr>
          );
        })}</tbody>
      </table></div>
    </div>
  );
}

/** One fantasy team on the pitch, with the same team as a list underneath (tap to open). */
function FantasyCard({ doc, t }: { doc: MatchDoc; t: FantasyTeam }) {
  const f = doc.fantasy!;
  const players = t.players.map((id) => ({ id, ...f.players[id], name: f.players[id]?.name ?? id }));
  return (
    <>
      <FantasyPitch players={players} captain={t.captain} vice={t.vice_captain} short={doc.match.teams.map((x) => x.short)} total={t.expected}
                    match={{ ...doc.match, title: doc.match.title ?? doc.match.teams.map((x) => x.name).join(" v ") }}
                    note={doc.match.xis ? "Projected points (C 2×, VC 1.5×) with the playing XIs." : "Projected points (C 2×, VC 1.5×) with expected XIs: check them before locking."} />
      <details className="fz-list" style={{ marginTop: 10 }}>
        <summary className="small">Show as a list</summary>
        <FantasyTable doc={doc} t={t} />
      </details>
    </>
  );
}

/** Fantasy picks from the published simulations: the small league team, and the mega league teams that cover the likely matches. */
function Fantasy({ doc }: { doc: MatchDoc }) {
  const f = doc.fantasy!;
  const name = (p: string) => f.players[p]?.name ?? p;
  const split = doc.match.teams.map((t, k) => `${f.single.players.filter((p) => f.players[p].team === k).length} ${t.short}`).join(" · ");
  return (
    <div className="grid">
      <div className="card">
        <div className="card-head"><h3>Small league team<Info k="fantasy-small" /></h3><span className="small muted">{split}</span></div>
        <FantasyCard doc={doc} t={f.single} />
      </div>
      <h3 style={{ margin: "12px 0 0" }}>Mega League teams<Info k="fantasy-mega" /></h3>
      <div className="grid g2">
        {f.teams.map((t, i) => (
          <div key={i} className="card">
            <h3>Mega League team {i + 1}</h3>
            <p className="small" style={{ margin: "0 0 10px" }}>Captain <b>{name(t.captain)}</b> · vice-captain <b>{name(t.vice_captain)}</b></p>
            <FantasyCard doc={doc} t={t} />
          </div>
        ))}
      </div>
      <FantasyRatings doc={doc} />
      {f.after && <p className="small muted">Picks made after the match by the model trained only on matches before it.</p>}
    </div>
  );
}

/** Home-page view of the next match: the same snapshot as its Overview, each block linking into the match centre. */
export function Spotlight({ doc }: { doc: MatchDoc }) {
  const href = (t: string) => `/match/${encodeURIComponent(doc.match.id)}/?tab=${encodeURIComponent(t)}`;
  return (
    <div className="section">
      <div className="section-head"><div><h2>Match Overview</h2></div></div>
      <Snapshot doc={doc} hrefFor={href} scoreboard />
    </div>
  );
}
