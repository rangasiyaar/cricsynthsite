// One series per page (static, from series/<id>.json and the published forecasts): its live, upcoming and completed
// matches.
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
  return s.played ? `${base}, and the results so far.` : `${base}.`;
}

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const id = (await params).id, to = moved(id);
  if (to) return seo(seriesPath(to), "Series moved | CricSynthesis", "This series has a new page.", { noindex: true });
  const s = readSeries(id);
  if (!s) return seo(seriesPath(id), "Series | CricSynthesis", "Cricket series.", { noindex: true });
  return seo(seriesPath(s.slug), `${s.name}: fixtures, forecasts and results | CricSynthesis`, describe(s));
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
    </div>
  );
}
