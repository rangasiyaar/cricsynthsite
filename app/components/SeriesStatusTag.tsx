"use client";
// A series' status on its own page, worked out in the browser (lib/series.ts) so it moves to Live and to Completed
// without a rebuild.
import { StatusTag, useNow } from "@/components/MatchCards";
import { seriesStatus } from "@/lib/series";
import type { SeriesRow } from "@/lib/types";

const TAG = { live: "live", upcoming: "upcoming", completed: "result" } as const;

export default function SeriesStatusTag({ s }: { s: Pick<SeriesRow, "start" | "end" | "status"> }) {
  return <StatusTag s={TAG[seriesStatus(s, useNow())]} />;
}
