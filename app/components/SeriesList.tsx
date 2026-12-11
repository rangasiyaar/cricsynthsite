"use client";
// The /series/ index: live series first, then upcoming, then completed ones (the last 90 days; older on request),
// filtered by men's or women's and by format. Status is worked out from the dates in the browser, so a series moves
// to Live on its first day without a rebuild.
import Link from "next/link";
import { useState } from "react";
import { StatusTag, useNow } from "@/components/MatchCards";
import { FORMAT } from "@/lib/format";
import { seriesDates, seriesPath, seriesStatus } from "@/lib/series";
import type { SeriesRow, SeriesStatus } from "@/lib/types";

const GENDER = [["all", "All"], ["male", "Men"], ["female", "Women"]] as const;
const RECENT_DAYS = 90;
const TAG = { live: "live", upcoming: "upcoming", completed: "result" } as const;

export default function SeriesList({ series }: { series: SeriesRow[] }) {
  const now = useNow();
  const [gender, setGender] = useState<(typeof GENDER)[number][0]>("all");
  const [format, setFormat] = useState<string>("all");
  const [older, setOlder] = useState(false);
  const formats = [...new Set(series.flatMap((s) => s.formats))].sort();
  const cutoff = new Date(now - RECENT_DAYS * 86400_000).toISOString().slice(0, 10);

  const rows = series.filter((s) => (gender === "all" || s.gender === gender) && (format === "all" || s.formats.includes(format)))
    .map((s) => ({ ...s, now: seriesStatus(s, now) }));
  const by = (st: SeriesStatus) => rows.filter((s) => s.now === st);
  const live = by("live").sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const upcoming = by("upcoming").sort((a, b) => (a.start ?? "").localeCompare(b.start ?? ""));
  const done = by("completed").sort((a, b) => (b.end ?? "").localeCompare(a.end ?? ""));
  const recent = done.filter((s) => (s.end ?? "") >= cutoff), old = done.filter((s) => (s.end ?? "") < cutoff);

  const list = (title: string, st: SeriesStatus, items: typeof rows) => items.length > 0 && (
    <section className="match-group">
      <div className="section-head"><h2>{title}</h2><StatusTag s={TAG[st]} /></div>
      <div className="fixtures">
        {items.map((s, i) => (
          <Link key={s.id} href={seriesPath(s.slug)} className="card fixture anim-rise" style={{ animationDelay: `${(i % 6) * 70}ms` }}>
            <div className="fixture-top"><StatusTag s={TAG[st]} /><span>{seriesDates(s)}</span></div>
            <p className="fixture-comp" style={{ fontSize: 18, color: "var(--cs-ink)", whiteSpace: "normal", overflow: "visible" }}><b>{s.name}</b></p>
            <div className="fixture-foot">
              <span>{s.formats.map((f) => FORMAT[f] ?? f).join(", ")}</span>
              <span className="mono">{(s.fixtures ?? s.matches).length} {(s.fixtures ?? s.matches).length === 1 ? "match" : "matches"}</span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );

  return <>
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 28 }}>
      <div className="filters" role="group" aria-label="Men or women">
        {GENDER.map(([k, label]) => <button key={k} aria-pressed={gender === k} onClick={() => setGender(k)}>{label}</button>)}
      </div>
      {formats.length > 1 && <div className="filters" role="group" aria-label="Format">
        <button aria-pressed={format === "all"} onClick={() => setFormat("all")}>All formats</button>
        {formats.map((f) => <button key={f} aria-pressed={format === f} onClick={() => setFormat(f)}>{FORMAT[f] ?? f}</button>)}
      </div>}
    </div>
    {!rows.length && <p className="notice" style={{ marginTop: 28 }}>No series match these filters.</p>}
    {list("Live", "live", live)}
    {list("Upcoming", "upcoming", upcoming)}
    {list("Completed", "completed", older ? done : recent)}
    {!older && old.length > 0 && (
      <p style={{ marginTop: 24 }}><button className="cs-btn cs-btn--secondary" onClick={() => setOlder(true)}>
        <span>Show {old.length} older series</span></button></p>
    )}
  </>;
}
