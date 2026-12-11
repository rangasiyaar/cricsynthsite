// One series per page (static, from series/<id>.json and the published forecasts): its live, upcoming and completed
// matches, the table so far, how the forecast favourite fared, and the leading run scorers and wicket takers.
import type { Metadata } from "next";
import Link from "next/link";
import { StatusTag } from "@/components/MatchCards";
import SeriesMatches from "@/components/SeriesMatches";
import { readMatch, readSeries, readSeriesIndex, seriesParams } from "@/lib/build";
import { FORMAT } from "@/lib/format";
import { ldJson } from "@/lib/ld";
import { matchPath } from "@/lib/matchText";
import { cardOf, seriesDates, seriesPath } from "@/lib/series";
import { SITE, seo } from "@/lib/seo";
import type { MatchCard, SeriesDoc } from "@/lib/types";

type P = { params: Promise<{ id: string }> };
export const dynamicParams = false;
export const generateStaticParams = seriesParams;

const TAG = { live: "live", upcoming: "upcoming", completed: "result" } as const;
const formats = (s: SeriesDoc) => s.formats.map((f) => FORMAT[f] ?? f).join(", ");
const moved = (id: string) => readSeriesIndex().redirects[decodeURIComponent(id)];

function describe(s: SeriesDoc) {
  const n = s.matches.length;
  const base = `${s.name} (${seriesDates(s)}): ${n} ${n === 1 ? "match" : "matches"} with pre-match win probabilities and projected scores`;
  return s.played ? `${base}, results so far, the table and leading run scorers and wicket takers.` : `${base}.`;
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const id = (await params).id, to = moved(id);
  if (to) return seo(seriesPath(to), "Series moved | CricSynthesis", "This series has a new page.", { noindex: true });
  const s = readSeries(id);
  if (!s) return seo(seriesPath(id), "Series | CricSynthesis", "Cricket series.", { noindex: true });
  return seo(seriesPath(s.slug), `${s.name}: fixtures, forecasts and results | CricSynthesis`, describe(s));
}

function Summary({ s }: { s: SeriesDoc }) {
  if (!s.played) return null;
  const { called, decided } = s.forecast;
  return (
    <section className="match-group" aria-labelledby="summary">
      <div className="section-head"><h2 id="summary">So far</h2></div>
      {decided > 0 && <p className="small">The forecast favourite won <b>{called} of {decided}</b> decided {decided === 1 ? "match" : "matches"}.</p>}
      <div style={{ display: "grid", gap: 24, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 340px), 1fr))", marginTop: 16 }}>
        <div style={{ gridColumn: "1 / -1" }}>
          <h3 className="small muted" style={{ margin: "0 0 8px" }}>Table</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Team</th><th className="num">P</th><th className="num">W</th><th className="num">L</th><th className="num">NR</th></tr></thead>
            <tbody>{s.table.map((t) => <tr key={t.team}><td>{t.team}</td><td className="num">{t.played}</td><td className="num">{t.won}</td>
              <td className="num">{t.lost}</td><td className="num">{t.no_result}</td></tr>)}</tbody>
          </table></div>
        </div>
        {s.batting.length > 0 && <div>
          <h3 className="small muted" style={{ margin: "0 0 8px" }}>Most runs</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Batter</th><th className="num">Inns</th><th className="num">Runs</th><th className="num">SR</th></tr></thead>
            <tbody>{s.batting.map((b) => <tr key={`${b.name}-${b.team}`}><td>{b.name}<div className="muted" style={{ fontSize: 12.5 }}>{b.team}</div></td>
              <td className="num">{b.innings}</td><td className="num"><b>{b.runs}</b></td>
              <td className="num">{b.balls ? (100 * b.runs / b.balls).toFixed(1) : "—"}</td></tr>)}</tbody>
          </table></div>
        </div>}
        {s.bowling.length > 0 && <div>
          <h3 className="small muted" style={{ margin: "0 0 8px" }}>Most wickets</h3>
          <div className="table-wrap"><table>
            <thead><tr><th>Bowler</th><th className="num">Wkts</th><th className="num">Runs</th><th className="num">Econ</th></tr></thead>
            <tbody>{s.bowling.map((b) => <tr key={`${b.name}-${b.team}`}><td>{b.name}<div className="muted" style={{ fontSize: 12.5 }}>{b.team ?? ""}</div></td>
              <td className="num"><b>{b.wickets}</b></td><td className="num">{b.runs}</td>
              <td className="num">{b.balls ? (6 * b.runs / b.balls).toFixed(2) : "—"}</td></tr>)}</tbody>
          </table></div>
        </div>}
      </div>
    </section>
  );
}

export default async function Page({ params }: P) {
  const id = (await params).id, to = moved(id);
  if (to) {
    return (
      <div className="page-head" style={{ paddingBottom: 80 }}>
        <meta httpEquiv="refresh" content={`0; url=${seriesPath(to)}`} />
        <p className="notice">This series has moved. <Link href={seriesPath(to)}>Open its page</Link></p>
      </div>
    );
  }
  const s = readSeries(id);
  if (!s) return <div className="page-head"><p className="notice">No such series. <Link href="/series/">All series</Link></p></div>;
  const docs = s.matches.map((m) => readMatch(m)).filter((d) => !!d);
  const cards: MatchCard[] = docs.map(cardOf);
  const ld = { "@context": "https://schema.org", "@type": "SportsEvent", name: s.name, sport: "Cricket",
    url: `${SITE}${seriesPath(s.slug)}`, startDate: s.start, endDate: s.end, description: describe(s),
    competitor: s.teams.map((t) => ({ "@type": "SportsTeam", name: t })),
    subEvent: docs.slice(0, 100).map((d) => ({ "@type": "SportsEvent", name: d.match.title ?? d.match.teams.map((t) => t.name).join(" v "),
      startDate: d.match.date, url: `${SITE}${matchPath(d.match.id)}`, sport: "Cricket",
      ...(d.match.venue ? { location: { "@type": "Place", name: d.match.venue } } : {}) })) };
  return (
    <div className="page-head" style={{ paddingBottom: 80 }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <nav className="small muted" aria-label="Breadcrumb"><Link href="/series/">Series</Link> / {s.name}</nav>
      <h1 style={{ marginTop: 16 }}><span>{s.name}</span></h1>
      <p className="small muted" style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginTop: 12 }}>
        <StatusTag s={TAG[s.status]} /><span>{seriesDates(s)}</span><span>{formats(s)}</span>
        <span>{s.teams.length} teams</span><span>{s.matches.length} {s.matches.length === 1 ? "match" : "matches"} forecast</span>
      </p>
      <SeriesMatches cards={cards} />
      <Summary s={s} />
    </div>
  );
}
