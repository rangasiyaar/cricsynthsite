"use client";
// The fantasy team card in a written preview, locked without Pro: the article stays open and only the card is locked,
// the way a Pro tab is on the match centre. The card's top quarter stays clear (the team split and the first players),
// fading out by halfway, with an offer on the faded half: signed out, a prompt to sign in (and come straight back to the
// article); signed in without Pro, the same Pro offer as the match centre (TeaserOffer: the free day, then the plan).
// Server-rendered locked with the sign-in prompt, so the full team never flashes for someone without Pro; opens once the
// account is Pro. Counts each view of the lock (paywall_view, where article) and each sign-in tap (pro_cta, cta_source card_signin).
import Link from "next/link";
import { useEffect } from "react";
import { loginHref } from "@/components/Gate";
import { TeaserOffer } from "@/components/TeaserLock";
import { track } from "@/lib/analytics";
import { usePlan } from "@/lib/firebase";
import { PRO, rupees } from "@/lib/pro";

export default function CardLock({ matchId, children }: { matchId: string; children: React.ReactNode }) {
  const { user, plan } = usePlan();
  const locked = plan !== "pro";
  useEffect(() => {
    if (plan !== undefined && plan !== "pro") track("paywall_view", { section: "Fantasy card", match_id: matchId, where: "article", signed_in: !!user });
  }, [plan, matchId, user]);
  if (!locked) return <>{children}</>;
  return (
    <div className="tl tl-cardlock">
      <div className="tl-content" aria-hidden="true" inert>{children}</div>
      <div className="tl-over" role="region" aria-label="Unlock the fantasy team">
        {user ? <TeaserOffer section="Fantasy card" where="article" /> : (
          <div className="tl-card">
            <span className="tl-tag">CricSynthesis</span>
            <h3>Sign in to unlock this fantasy team</h3>
            <p className="tl-line">See the full team for this match, with the captain and vice-captain and every player&apos;s projected points.</p>
            <Link className="btn tl-go" href={loginHref()} onClick={() => track("pro_cta", { cta_source: "card_signin", section: "Fantasy card", where: "article" })}>Sign in to unlock</Link>
            <p className="tl-fine">Free to sign in. Your first day of Pro is free, then {rupees(PRO.monthly)} a month; cancel any time.</p>
            <div className="tl-links"><Link href="/pricing/">Compare plans</Link></div>
          </div>
        )}
      </div>
    </div>
  );
}
