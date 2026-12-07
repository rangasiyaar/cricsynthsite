"use client";
// The middle of a written preview, locked for signed-out visitors: the full text is in the page (and marked as gated
// for search engines in the article's structured data: isAccessibleForFree false on ".cs-locked", lib/preview.ts
// previewLd), shown clear for its top quarter and faded out by halfway, with a sign-in prompt on the faded half, the
// same look as a locked Pro tab. Signed in, the whole article reads normally. Server-rendered locked, so it is locked
// for anyone the page cannot yet see is signed in. Counts each view (paywall_view, where article_signin) and each
// sign-in tap (pro_cta, source article_signin).
import Link from "next/link";
import { useEffect } from "react";
import { loginHref } from "@/components/Gate";
import { track } from "@/lib/analytics";
import { usePlan } from "@/lib/firebase";

export default function ArticleLock({ matchId, fantasy, children }: { matchId: string; fantasy: boolean; children: React.ReactNode }) {
  const { user } = usePlan();
  useEffect(() => {
    if (user === null) track("paywall_view", { section: fantasy ? "Fantasy article" : "Preview article", match_id: matchId, where: "article_signin" });
  }, [user, matchId, fantasy]);
  if (user) return <div className="cs-locked">{children}</div>;
  return (
    <div className="tl tl-article">
      <div className="tl-content cs-locked" aria-hidden="true" inert>{children}</div>
      <div className="tl-over" role="region" aria-label="Sign in to read the full article">
        <div className="tl-card">
          <span className="tl-tag">CricSynthesis</span>
          <h3>{fantasy ? "Sign in to read the full fantasy guide" : "Sign in to read the full preview"}</h3>
          <p className="tl-line">{fantasy
            ? "Captain and vice-captain picks, must-haves, differentials, players who suit the ground and the Mega League teams, free with an account."
            : "The pitch report, playing XIs, key players and battles, powerplay and death overs, and the score prediction, free with an account."}</p>
          <Link className="btn tl-go" href={loginHref()} onClick={() => track("pro_cta", { cta_source: "article_signin", section: fantasy ? "Fantasy article" : "Preview article", where: "article" })}>
            Sign in to keep reading</Link>
          <p className="tl-fine">Free to sign in. It takes a few seconds.</p>
        </div>
      </div>
    </div>
  );
}
