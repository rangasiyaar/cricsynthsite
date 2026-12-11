// Series: every league, tour and tournament we forecast, live first. Built from series/index.json (cricsim/series.py).
import type { Metadata } from "next";
import SeriesList from "@/components/SeriesList";
import { readSeriesIndex } from "@/lib/build";
import { ldJson } from "@/lib/ld";
import { seriesPath } from "@/lib/series";
import { SITE, seo } from "@/lib/seo";

export const metadata: Metadata = seo("/series/", "Cricket series: forecasts and results | CricSynthesis",
  "Every league, tour and tournament we forecast: live and upcoming series with win probabilities for each match, and how our forecasts did in completed ones.");

export default function Page() {
  const { series } = readSeriesIndex();
  const ld = { "@context": "https://schema.org", "@type": "ItemList", name: "Cricket series",
    itemListElement: series.slice(0, 50).map((s, i) => ({ "@type": "ListItem", position: i + 1, name: s.name, url: `${SITE}${seriesPath(s.slug)}` })) };
  return (
    <div className="page-head" style={{ paddingBottom: 80 }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: ldJson(ld) }} />
      <h1><span>Series</span></h1>
      <p className="cs-lede">Every league, tour and tournament we forecast. Open a series for its fixtures, matches under way and results.</p>
      {series.length ? <SeriesList series={series} /> : <p className="notice" style={{ marginTop: 28 }}>No series are published yet.</p>}
    </div>
  );
}
