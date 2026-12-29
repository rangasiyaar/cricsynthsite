"use client";
// Matches: every match we forecast, by status. Upcoming and live come from index.json (a match moves to Live at its
// start time, without a reload); results from results/index.json.
import { useEffect, useState } from "react";
import { FixtureCard, ResultCard, StatusTag, kickoff, useNow, type Status } from "@/components/MatchCards";
import { loadIndex, loadResults } from "@/lib/data";
import type { MatchCard, ResultSummary } from "@/lib/types";

const FILTERS = ["live", "upcoming", "result"] as const;
type Filter = (typeof FILTERS)[number];
const NAMES: Record<Filter, string> = { live: "Live", upcoming: "Upcoming", result: "Results" };
const PAGE = 6;                         // each group shows 6 (live: latest start first, upcoming: soonest, results: newest), then "Show more"

export default function MatchesPage() {
  const [index, setIndex] = useState<MatchCard[] | null>(null);
  const [results, setResults] = useState<ResultSummary[] | null>(null);
  const [error, setError] = useState(false);
  const [picked, setFilter] = useState<Filter | null>(null);   // until a tab is chosen: Live when a match is on, else Upcoming
  const [shown, setShown] = useState<Record<Status, number>>({ live: PAGE, upcoming: PAGE, result: PAGE });
  const now = useNow();

  useEffect(() => {                     // ?f=finished (the About page, older links) or ?f=live opens on that tab
    const f = new URLSearchParams(window.location.search).get("f");
    const want = f === "finished" ? "result" : FILTERS.find((x) => x === f);
    if (want) setFilter(want);
  }, []);
  useEffect(() => {
    loadIndex().then((i) => setIndex(i.matches.filter((m) => m.published))).catch(() => setError(true));
    loadResults().then((r) => setResults(r.matches)).catch(() => setResults([]));
  }, []);

  const done = new Set((results ?? []).map((r) => r.id));
  const fixtures = (index ?? []).filter((m) => !done.has(m.id));
  const upcoming = fixtures.filter((m) => kickoff(m) > now).sort((a, b) => kickoff(a) - kickoff(b));
  const live = fixtures.filter((m) => kickoff(m) <= now).sort((a, b) => kickoff(b) - kickoff(a));
  const past = [...(results ?? [])].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  const filter: Filter = picked ?? (live.length ? "live" : "upcoming");
  const show = (s: Status) => filter === s;

  const MORE: Record<Status, string> = { live: "Show more live matches", upcoming: "Show more upcoming matches", result: "Show more results" };
  const group = (s: Status, title: string, cards: React.ReactNode[], empty: string) => show(s) && (
    <section className="match-group">
      <div className="section-head"><h2>{title}</h2><StatusTag s={s} /></div>
      {cards.length ? <div className="fixtures">{cards.slice(0, shown[s])}</div> : <p className="notice">{empty}</p>}
      {cards.length > shown[s] && (
        <p style={{ marginTop: 24 }}><button className="cs-btn cs-btn--secondary" onClick={() => setShown((n) => ({ ...n, [s]: n[s] + PAGE }))}>
          <span>{MORE[s]}</span></button></p>
      )}
    </section>
  );

  return (
    <div className="page-head" style={{ paddingBottom: 80 }}>
      <h1><span>Matches</span></h1>
      <div className="tabs" role="tablist" aria-label="Filter matches">
        {FILTERS.map((f) => (
          <button key={f} role="tab" aria-selected={filter === f} onClick={() => setFilter(f)}>
            {NAMES[f]}
          </button>
        ))}
      </div>
      {error && <p className="notice">Couldn&apos;t load matches right now.</p>}
      {!error && (!index || !results) && <div className="skeleton card" style={{ minHeight: 280 }} />}
      {index && results && <>
        {group("live", "Live", live.map((m, i) => <FixtureCard key={m.id} m={m} status="live" i={i % PAGE} />),
          "No match is under way right now.")}
        {group("upcoming", "Upcoming", upcoming.map((m, i) => <FixtureCard key={m.id} m={m} status="upcoming" i={i % PAGE} />),
          "No upcoming matches are published yet.")}
        {group("result", "Results", past.map((r, i) => <ResultCard key={r.id} r={r} i={i % PAGE} />), "No results yet.")}
      </>}
    </div>
  );
}
