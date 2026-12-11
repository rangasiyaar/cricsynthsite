"use client";
// A series page's matches, grouped Live / Upcoming / Results like /matches/. The cards come with the page (built from
// the published forecasts); the browser then reads index.json and results/index.json, so a match moves to Live at its
// start time and to Results once its result is published, without a rebuild.
import Link from "next/link";
import { useEffect, useState } from "react";
import { FixtureCard, ResultCard, StatusTag, kickoff, useNow, type Status } from "@/components/MatchCards";
import { loadIndex, loadResults } from "@/lib/data";
import { matchPath } from "@/lib/matchText";
import type { MatchCard, ResultSummary } from "@/lib/types";

const PAGE = 6;

export default function SeriesMatches({ cards }: { cards: MatchCard[] }) {
  const [fresh, setFresh] = useState<Map<string, MatchCard>>(new Map());
  const [results, setResults] = useState<Map<string, ResultSummary> | null>(null);
  const [shown, setShown] = useState<Record<Status, number>>({ live: PAGE, upcoming: PAGE, result: PAGE });
  const now = useNow();
  const ids = new Set(cards.map((c) => c.id));

  useEffect(() => {
    loadIndex().then((i) => setFresh(new Map(i.matches.filter((m) => m.published && ids.has(m.id)).map((m) => [m.id, m])))).catch(() => {});
    loadResults().then((r) => setResults(new Map(r.matches.filter((m) => ids.has(m.id)).map((m) => [m.id, m])))).catch(() => setResults(new Map()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const done = results ?? new Map<string, ResultSummary>();
  const open = cards.map((c) => fresh.get(c.id) ?? c).filter((c) => !done.has(c.id));
  const upcoming = open.filter((m) => kickoff(m) > now).sort((a, b) => kickoff(a) - kickoff(b));
  // started with no result: live on its day and the next (a late start runs past midnight), then "no result yet"
  const live = open.filter((m) => kickoff(m) <= now && now - kickoff(m) < 30 * 3600_000).sort((a, b) => kickoff(b) - kickoff(a));
  const waiting = open.filter((m) => now - kickoff(m) >= 30 * 3600_000).sort((a, b) => kickoff(b) - kickoff(a));
  const past = [...done.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));

  const more = (s: Status, n: number) => n > shown[s] && (
    <p style={{ marginTop: 24 }}><button className="cs-btn cs-btn--secondary" onClick={() => setShown((x) => ({ ...x, [s]: x[s] + PAGE }))}>
      <span>Show more</span></button></p>
  );
  const group = (s: Status, title: string, items: React.ReactNode[], total: number) => total > 0 && (
    <section className="match-group">
      <div className="section-head"><h2>{title}</h2><StatusTag s={s} /></div>
      <div className="fixtures">{items.slice(0, shown[s])}</div>
      {more(s, total)}
    </section>
  );

  return <>
    {group("live", "Live", live.map((m, i) => <FixtureCard key={m.id} m={m} status="live" i={i % PAGE} />), live.length)}
    {group("upcoming", "Upcoming", upcoming.map((m, i) => <FixtureCard key={m.id} m={m} status="upcoming" i={i % PAGE} />), upcoming.length)}
    {group("result", "Results", [
      ...past.map((r, i) => <ResultCard key={r.id} r={r} i={i % PAGE} />),
      ...(results ? waiting.map((m) => (
        <Link key={m.id} href={matchPath(m.id)} className="card fixture">
          <div className="fixture-top"><span className="tag">No result yet</span><span>{m.date}</span></div>
          <p className="fixture-comp">{m.competition}</p>
          <div className="fixture-foot"><span>{m.teams[0]?.name}</span><span>v</span><span>{m.teams[1]?.name}</span></div>
        </Link>)) : []),
    ], past.length + (results ? waiting.length : 0))}
    {!results && <div className="skeleton card" style={{ minHeight: 200, marginTop: 40 }} />}
  </>;
}
