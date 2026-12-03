"use client";
// The fantasy team card in a written preview, locked without Pro (signed out or on the free plan): the article stays
// open and only the card is locked, the way a Pro tab is on the match centre. The card's top quarter stays clear (the
// team split and the first players), fading out by halfway, with the same offer on the faded half (TeaserOffer).
// Server-rendered locked, so the full team never flashes for someone without Pro; opens once the account is Pro.
// Counts each view of the lock (paywall_view, where article).
import { useEffect } from "react";
import { TeaserOffer } from "@/components/TeaserLock";
import { track } from "@/lib/analytics";
import { usePlan } from "@/lib/firebase";

export default function CardLock({ matchId, children }: { matchId: string; children: React.ReactNode }) {
  const { plan } = usePlan();
  const locked = plan !== "pro";
  useEffect(() => {
    if (plan !== undefined && plan !== "pro") track("paywall_view", { section: "Fantasy card", match_id: matchId, where: "article" });
  }, [plan, matchId]);
  if (!locked) return <>{children}</>;
  return (
    <div className="tl tl-cardlock">
      <div className="tl-content" aria-hidden="true" inert>{children}</div>
      <div className="tl-over" role="region" aria-label="Unlock the fantasy team with CricSynthesis Pro">
        <TeaserOffer section="Fantasy card" where="article" />
      </div>
    </div>
  );
}
