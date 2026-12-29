// One match's page (/match/{id}/, with /fantasy/ and /playing-xi/ opening a tab): the live match centre, with its own title
// and match data for search. The written preview and fantasy posts (/previews/, /fantasy/) carry the search text, so the
// match pages present themselves as the match centre and the tab pages point search at the main one.
import type { Metadata } from "next";
import LiveMatch from "@/components/LiveMatch";
import Link from "next/link";
import { isUpcoming, readMatch } from "@/lib/build";
import { PREVIEWS_LIVE, fantasyPath, previewPath } from "@/lib/preview";
import { facts, faq, jsonLd, matchPath, teamWords, type Kind } from "@/lib/matchText";
import { seo } from "@/lib/seo";
import { ldJson } from "@/lib/ld";

const TAB: Record<Kind, string | undefined> = { prediction: undefined, fantasy: "fantasy", xi: "players" };

export function matchMetadata(id: string, kind: Kind): Metadata {
  const doc = readMatch(id);
  if (!doc) return seo(matchPath(id, kind), "Match | CricSynthesis", "Cricket match forecast.", { noindex: true });
  const x = facts(doc);
  // One canonical page per match (the tab pages point at it), titled as the match centre so it doesn't compete with the posts.
  // the forecast hub: codes first like the articles, then what only this page has (the posts own "prediction")
  const [codes, names] = teamWords(x.A, x.B, x.short);
  return seo(matchPath(id), `${codes} Match Centre: ${names ? `${names} ` : ""}Forecast, Player Projections & Match-ups${x.shortWhen ? `, ${x.shortWhen}` : ""}`,
             `${x.A} vs ${x.B}${x.no ? `, ${x.no}` : ""}: win probability, projected scores over by over, every player's projection, `
             + `the key match-ups and the ground analysis. ${x.fav} start as favourites at ${Math.round(100 * x.pFav)}%.`);
}

/** Articles of matches over two weeks old may be retired to keep the deployment small (infra/cf_pages.py, KEEP_DAYS). */
const articlesKept = (date?: string) => !date || date >= new Date(Date.now() - 14 * 86400e3).toISOString().slice(0, 10);

export default function MatchSeoPage({ id, kind }: { id: string; kind: Kind }) {
  const doc = readMatch(id);
  if (!doc) return <LiveMatch id={id} tab={TAB[kind]} />;      // no text to write (placeholder or an odd document): the match centre alone
  const x = facts(doc);
  const qa = faq(x, kind);
  const [codes] = teamWords(x.A, x.B, x.short);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(jsonLd(x, kind, id, qa)) }} />
      {/* in the built page (the match centre itself draws in the browser): the match's articles, in words people search */}
      {PREVIEWS_LIVE && articlesKept(doc.match.date) && <nav className="pv-links mc-siblings" aria-label="Articles for this match">
        <span className="muted">{isUpcoming(doc) ? "Read before the match:" : "Our pre-match articles:"}</span>
        <Link href={previewPath(id)}>{codes} prediction, who will win and pitch report →</Link>
        {doc.fantasy && <Link href={fantasyPath(id)}>{codes} fantasy prediction →</Link>}
      </nav>}
      <LiveMatch id={id} tab={TAB[kind]} />

    </>
  );
}
