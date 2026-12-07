"use client";
// A Pro tab opened without Pro, shown in place on the match (website and app): the tab drawn from the masked teaser
// (lib/unlock.ts teaserDoc: the players that open each section real, the rest masked). The top quarter of the screen
// below the tab bar stays clear (figures after each section's first two rows turned into soft bars), fading out by
// halfway; the offer sits on the faded half, with an easy way back to the Overview. Counts each view (paywall_view)
// and each tap on the offer (pro_cta, source paywall).
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef } from "react";
import { loginHref } from "@/components/Gate";
import { track } from "@/lib/analytics";
import { hasPaidPro, trialAvailable, useProBilling } from "@/lib/billing";
import { usePlan } from "@/lib/firebase";
import { PRO, ctaLabel, rupees } from "@/lib/pro";
import type { MatchDoc } from "@/lib/types";

// The offer: the same headline and description on every Pro tab, website and app.
const HEAD = "Unlock full predictive analysis for all upcoming matches";
const LINE = "See projected scores and fall of wickets, key batter v bowler matchups, venue stats, every player's projected "
  + "runs and wickets, MVPs, and fantasy teams for Small and Mega Leagues.";

/** Rows at the top of each section whose figures stay readable. */
const KEEP_ROWS = 2;
const FIXED = "h2, h3, h4, th, thead, button, [role=tab], svg, .cs-k, .card-head";

export default function TeaserLock({ doc, section, label, children, onBack, backHref, app = false }: {
  doc: MatchDoc; section: string; label: string; children: React.ReactNode | null;
  onBack?: () => void; backHref?: string; app?: boolean;
}) {
  useEffect(() => { track("paywall_view", { section, match_id: doc.match.id, where: app ? "app" : "web" }); }, [section, doc.match.id, app]);
  const box = useRef<HTMLDivElement>(null);
  // The screen below the tab bar: the top 25% clear (the teaser keeps the players that open each section real; in each
  // section only the figures in its first two rows stay, the rest become soft bars), fading out by halfway, with the
  // offer on the faded half. Hidden players become soft bars (their figures removed).
  useLayoutEffect(() => {
    const root = box.current?.querySelector<HTMLElement>(".tl-content");
    if (!root) return;
    const shape = () => {
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      const hits: Text[] = [], figures: Text[] = [];
      while (walker.nextNode()) {
        const t = walker.currentNode as Text, v = t.nodeValue || "";
        if (v.includes("█")) hits.push(t);
        else if (/\d/.test(v) && !t.parentElement?.closest(FIXED)) figures.push(t);
      }
      for (const t of hits) {
        const pill = document.createElement("span");
        pill.className = "tl-pill";
        t.replaceWith(pill);
        // a table or list row: its figures go too; anywhere else (a pitch, a card): only the text next to the name
        const onPitch = !!pill.closest("[class*='Pitch'], [class*='pitch']");
        const row = onPitch ? null : pill.closest("tr, li, [class*='row']") as HTMLElement | null;
        if (row) row.classList.add("tl-hide");
        else pill.parentElement?.parentElement?.classList.add("tl-soft");
      }
      // in each list (a table, a team's column) or section, the figures in its first two rows stay; every figure after
      // them becomes a soft bar
      const lines = new Map<HTMLElement, HTMLElement[]>();
      for (const t of figures) {
        const el = t.parentElement;
        if (!el) continue;
        const row = el.closest<HTMLElement>("tr, li, [class*='row']");
        const line = row ?? el;
        const group = (row ? row.parentElement : null) ?? el.closest<HTMLElement>(".card") ?? root;
        const seen = lines.get(group) ?? [];
        if (!seen.includes(line)) seen.push(line);
        lines.set(group, seen);
        if (seen.indexOf(line) < KEEP_ROWS) continue;
        const v = (t.nodeValue || "").trim();
        if (!v) continue;
        const bar = document.createElement("span");
        bar.className = "tl-pill tl-fig";
        bar.style.width = `${Math.min(84, Math.max(26, v.length * 9))}px`;
        t.replaceWith(bar);
      }
    };
    // The screen below the tab bar: the slim win-chance strip and the tab bar are brought to the top of the screen
    // (the same place on every tab), then the preview takes the rest of the screen: top 25% clear, fading out by
    // halfway, the offer on the faded half. Measured again a frame later, once the strip above has slimmed down.
    // Measured for one scroll position and screen size, fixed once the tab opens: Android Chrome resizes the page as its
    // address bar hides and shows while scrolling, and re-measuring then would move the offer up and down.
    let aligned = app ? 0 : window.scrollY;             // the scroll the preview is laid out for (the app: the page top)
    let screenH = window.innerHeight, screenW = window.innerWidth;
    const measure = (scroll: boolean) => {
      if (!box.current) return;
      const nav = document.querySelector<HTMLElement>("body .nav")?.getBoundingClientRect().bottom ?? 0;
      const anchor = app ? null : document.querySelector<HTMLElement>(".page-head > .scoreboard") ?? document.querySelector<HTMLElement>(".mc-tabs");
      if (anchor && scroll) {
        const shift = anchor.getBoundingClientRect().top - nav - 12;
        aligned = window.scrollY + (Math.abs(shift) > 16 ? shift : 0);
        if (Math.abs(shift) > 16) window.scrollTo({ top: aligned });
      }
      // where the preview starts on screen at that scroll (the app: a new screen opens at the top of the page, though it
      // can still be at the last screen's scroll for a moment), and where it ends: the screen's foot, or in the app just
      // above the bottom menu (fixed to the screen)
      const top = box.current.getBoundingClientRect().top + window.scrollY - aligned;
      const floor = app ? document.querySelector<HTMLElement>(".a-tabbar")?.getBoundingClientRect().top ?? screenH : screenH;
      const h = floor - top - (app ? 12 : 8);
      const H = Math.round(Math.max(app ? 300 : 460, Math.min(h, 1100)));
      box.current.style.setProperty("--tl-h", `${H}px`);
      // the fade: clear for the top quarter, gone by halfway, but always finished just above the offer (a long offer on
      // a small phone starts higher up)
      const card = box.current.querySelector<HTMLElement>(".tl-card"), content = box.current.querySelector<HTMLElement>(".tl-content");
      if (card && content) {
        const offerTop = card.getBoundingClientRect().top - box.current.getBoundingClientRect().top;
        const fadeEnd = Math.max(48, Math.min(H * 0.5, offerTop - 8));
        const clearEnd = Math.min(H * 0.25, fadeEnd * 0.55);
        const g = `linear-gradient(to bottom, #000 0, #000 ${Math.round(clearEnd)}px, transparent ${Math.round(fadeEnd)}px)`;
        content.style.setProperty("-webkit-mask-image", g);
        content.style.setProperty("mask-image", g);
      }
    };
    measure(false);
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => measure(true)));
    // again once the screen has settled (its entry animation, the bottom menu), and when the phone is turned; a change
    // of height alone (an address bar, the keyboard) leaves it as it is
    const later = [setTimeout(() => measure(false), 350), setTimeout(() => measure(false), 1000)];
    const onResize = () => {
      if (window.innerWidth === screenW) return;
      screenW = window.innerWidth; screenH = window.innerHeight; measure(false);
    };
    window.addEventListener("resize", onResize);
    shape();
    const watch = { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] };
    const mo = new MutationObserver(() => { mo.disconnect(); shape(); mo.observe(root, watch); });
    mo.observe(root, watch);
    return () => { mo.disconnect(); cancelAnimationFrame(raf); later.forEach(clearTimeout); window.removeEventListener("resize", onResize); };
  }, [children, app, doc.match.id, section]);
  return (
    <div className={`tl${app ? " tl-app" : ""}`} ref={box}>
      <div className="tl-content" aria-hidden="true" inert>
        {children ?? <div className="tl-ghost"><div className="skeleton card" /><div className="skeleton card" /><div className="skeleton card" /></div>}
      </div>
      <div className="tl-over" role="region" aria-label={`Unlock ${label} with CricSynthesis Pro`}>
        <TeaserOffer section={section} app={app} onBack={onBack} backHref={backHref} />
      </div>
    </div>
  );
}

/** The offer on a locked Pro view: the same headline, description, button and small print everywhere (a match-centre
 *  tab, the fantasy card in an article). Counts each tap on the button (pro_cta, source paywall). */
export function TeaserOffer({ section, app = false, onBack, backHref, where }: {
  section: string; app?: boolean; onBack?: () => void; backHref?: string; where?: string;
}) {
  const { user } = usePlan();
  const b = useProBilling(user === undefined ? undefined : user?.uid ?? null);
  const trial = trialAvailable(b), paid = hasPaidPro(b);
  const checkout = app ? "/m/checkout/?plan=monthly" : "/checkout/?plan=monthly";
  const go = user ? checkout : app ? `/m/login/?next=${encodeURIComponent(checkout)}` : loginHref(checkout);
  const btn = app ? "a-btn" : "btn";
  return (
        <div className="tl-card">
          <span className="tl-tag">CricSynthesis Pro</span>
          <h3>{HEAD}</h3>
          <p className="tl-line">{LINE}</p>
          {!paid && <Link className={`${btn} tl-go`} href={go} onClick={() => track("pro_cta", { cta_source: "paywall", section, billing: "monthly", trial, where: where ?? (app ? "app" : "web") })}>
            {trial ? `Unlock free for a day` : user === null ? "Sign in to unlock" : ctaLabel(false)}</Link>}
          <p className="tl-fine">{trial ? `Unlocks every Pro feature, including MatchSynth Lab. Then ${rupees(PRO.monthly)} a month; cancel any time.` : `Every Pro feature, including MatchSynth Lab, for ${rupees(PRO.monthly)} a month. Cancel any time.`}</p>
          <div className="tl-links">
            <Link href={app ? "/m/pro/" : "/pricing/"}>Compare plans</Link>
            {onBack ? <button type="button" className="linkish" onClick={onBack}>Back to Overview</button>
              : backHref ? <Link href={backHref}>Back to Overview</Link> : null}
          </div>
        </div>
  );
}
