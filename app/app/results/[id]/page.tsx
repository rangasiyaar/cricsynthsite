// One result per page (static, built from the published result): our pre-match forecast against what happened.
import type { Metadata } from "next";
import Link from "next/link";
import ResultDetail from "@/components/ResultDetail";
import { readMatch, readResult, readSeriesIndex, resultParams } from "@/lib/build";
import { seriesPath } from "@/lib/series";
import { resultDescription, resultLd, resultPath, resultTitle } from "@/lib/matchText";
import { seo } from "@/lib/seo";
import { ldJson } from "@/lib/ld";

type P = { params: Promise<{ id: string }> };
export const dynamicParams = false;
export const generateStaticParams = resultParams;

export async function generateMetadata({ params }: P): Promise<Metadata> {
  const id = (await params).id, r = readResult(id);
  if (!r) return seo(resultPath(id), "Result | CricSynthesis", "Forecast result.", { noindex: true });
  return seo(resultPath(id), `${resultTitle(r)} | CricSynthesis`, resultDescription(r));
}

export default async function Page({ params }: P) {
  const id = (await params).id, r = readResult(id);
  const sid = readMatch(id)?.match.series_id;
  const series = sid ? readSeriesIndex().series.find((x) => x.id === sid) : undefined;
  return (
    <div className="page-head" style={{ paddingBottom: 80 }}>
      <nav className="small muted" aria-label="Breadcrumb"><Link href="/matches/">Matches</Link> / {series && <><Link href={seriesPath(series.slug)}>{series.name}</Link> / </>}{r ? r.teams.map((t) => t.name).join(" vs ") : "Match"}</nav>
      {r ? <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(resultLd(r)) }} />
        <div style={{ marginTop: 16 }}><ResultDetail doc={r} heading="h1" /></div>
      </> : <p className="notice" style={{ marginTop: 16 }}>No result for this match yet. <Link href="/matches/">All matches</Link></p>}
    </div>
  );
}
