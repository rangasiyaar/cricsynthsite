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
import { PRO, PRO_HIGHLIGHTS, ctaLabel, rupees } from "@/lib/pro";
import type { MatchDoc } from "@/lib/types";

// Panel copy for each tab: a headline that says what opening the tab gives, one line on why it matters, three things
// on the tab, then a button that unlocks it. Fan words (likely score, playing XI, captain pick, pitch, death overs).
type Copy = { head: string; line: string; points: string[] };
const vs = (d: MatchDoc) => d.match.teams.map((t) => t.short).join(" v ");
const ground = (d: MatchDoc) => d.match.venue ?? "this ground";
const COPY: Record<string, (d: MatchDoc) => Copy> = {
  Scores: (d) => ({ head: `Unlock the likely scores for ${vs(d)}`,
    line: "See what each side is likely to post, and how the runs will come from the powerplay to the death overs.",
    points: ["Likely totals with a range for both teams", "Your chance of each score being reached, batting first or chasing", "Runs per over and the score at every stage"] }),
  Wickets: (d) => ({ head: `Unlock the wicket overs for ${vs(d)}`,
    line: "Know when wickets are most likely to fall, before the first ball.",
    points: ["The chance of a wicket in every over", "When each wicket is likely to go down, for both sides", "Where the collapse risk sits: powerplay, middle overs or death"] }),
  Players: (d) => ({ head: `Unlock every player's forecast for ${vs(d)}`,
    line: "Runs and wickets ranges for each player in both playing XIs.",
    points: ["Run ranges for every batter, in batting order", "Wickets ranges for every bowler", "Chances of a fifty, a hundred or a duck, and who is most likely to get them out"] }),
  "Top players": (d) => ({ head: `Unlock the top run-scorer and wicket-taker picks for ${vs(d)}`,
    line: "Who is most likely to finish as top batter and top bowler in this match.",
    points: ["Top run-scorer chances for every batter", "Top wicket-taker chances for every bowler", "Both teams ranked side by side"] }),
  MVP: (d) => ({ head: `Unlock the match-winners for ${vs(d)}`,
    line: "The players most likely to decide this match, with bat, ball or both.",
    points: ["Most valuable players ranked across both XIs", "What each one is likely to add with bat and ball", "Handy for captain and vice-captain picks"] }),
  Matchups: (d) => ({ head: `Unlock the key batter v bowler battles in ${vs(d)}`,
    line: "The duels that could swing the game, and who is likely to win them.",
    points: ["Each top batter against the bowlers they will face", "The chance of a dismissal and the likely runs in every duel", "Which bowler to back against which batter"] }),
  "Venue intelligence": (d) => ({ head: `Unlock the pitch report for ${ground(d)}`,
    line: "How this ground plays, and how these two XIs suit it.",
    points: ["Average first-innings score and how often batting first wins", "Pace v spin: who takes the wickets here", "Recent matches at the ground, and how this XI bats and bowls here"] }),
  Fantasy: (d) => ({ head: `Unlock the fantasy XI for ${vs(d)}`,
    line: "A ready fantasy team with captain and vice-captain picks, built from the likely playing XIs.",
    points: ["Small league and mega league teams", "Captain and vice-captain picks with projected points", "Updated when the playing XIs and toss come in"] }),
};
const FALLBACK = (d: MatchDoc): Copy => ({ head: `Unlock the full match centre for ${vs(d)}`,
  line: "Every tab for every match we cover, plus MatchSynth Lab.", points: PRO_HIGHLIGHTS.slice(0, 3) });

// Headings, column titles, tabs and chart axes keep their numbers ("by over 10", "50+").
/** Rows at the top of each section whose figures stay readable. */
const KEEP_ROWS = 2;
const FIXED = "h2, h3, h4, th, thead, button, [role=tab], svg, .cs-k, .card-head";

export default function TeaserLock({ doc, section, label, children, onBack, backHref, app = false }: {
  doc: MatchDoc; section: string; label: string; children: React.ReactNode | null;
  onBack?: () => void; backHref?: string; app?: boolean;
}) {
  const { user } = usePlan();
  const b = useProBilling(user === undefined ? undefined : user?.uid ?? null);
  const trial = trialAvailable(b), paid = hasPaidPro(b);
  useEffect(() => { track("paywall_view", { section, match_id: doc.match.id, where: app ? "app" : "web" }); }, [section, doc.match.id, app]);
  const checkout = app ? "/m/checkout/?plan=monthly" : "/checkout/?plan=monthly";
  const go = user ? checkout : app ? `/m/login/?next=${encodeURIComponent(checkout)}` : loginHref(checkout);
  const btn = app ? "a-btn" : "btn";
  const copy = (COPY[section] ?? FALLBACK)(doc);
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
    const measure = (scroll: boolean) => {
      if (!box.current) return;
      const nav = document.querySelector<HTMLElement>("body .nav")?.getBoundingClientRect().bottom ?? 0;
      const anchor = app ? null : document.querySelector<HTMLElement>(".page-head > .scoreboard") ?? document.querySelector<HTMLElement>(".mc-tabs");
      let top = box.current.getBoundingClientRect().top;
      if (anchor && scroll) {
        const shift = anchor.getBoundingClientRect().top - nav - 12;
        if (Math.abs(shift) > 16) { window.scrollTo({ top: window.scrollY + shift }); top -= shift; }
      }
      // the app: a new screen opens at the top of the page (it can still be at the last screen's scroll for a moment,
      // so measure from the page's top), and the preview ends just above the bottom menu (fixed to the screen)
      if (app) top += window.scrollY;
      const floor = app ? document.querySelector<HTMLElement>(".a-tabbar")?.getBoundingClientRect().top ?? window.innerHeight : window.innerHeight;
      const h = floor - top - (app ? 12 : 8);
      box.current.style.setProperty("--tl-h", `${Math.round(Math.max(app ? 300 : 460, Math.min(h, 1100)))}px`);
    };
    measure(false);
    const raf = requestAnimationFrame(() => requestAnimationFrame(() => measure(true)));
    // again once the screen has settled (its entry animation, the bottom menu, a rotated phone)
    const later = [setTimeout(() => measure(false), 350), setTimeout(() => measure(false), 1000)];
    const onResize = () => measure(false);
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
        <div className="tl-card">
          <span className="tl-tag">CricSynthesis Pro</span>
          <h3>{copy.head}</h3>
          <p>{copy.line}</p>
          {!paid && <Link className={`${btn} tl-go`} href={go} onClick={() => track("pro_cta", { source: "paywall", section, billing: "monthly", trial, where: app ? "app" : "web" })}>
            {trial ? `Unlock free for a day` : user === null ? "Sign in to unlock" : ctaLabel(false)}</Link>}
          <p className="tl-fine">{trial ? `Unlocks every Pro tab and MatchSynth Lab. Then ${rupees(PRO.monthly)} a month, cancel any time.` : `Every Pro tab and MatchSynth Lab for ${rupees(PRO.monthly)} a month. Cancel any time.`}</p>
          <div className="tl-links">
            <Link href={app ? "/m/pro/" : "/pricing/"}>Compare plans</Link>
            {onBack ? <button type="button" className="linkish" onClick={onBack}>Back to Overview</button>
              : backHref ? <Link href={backHref}>Back to Overview</Link> : null}
          </div>
        </div>
      </div>
    </div>
  );
}
