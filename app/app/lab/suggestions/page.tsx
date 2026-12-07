import type { Metadata } from "next";
import Link from "next/link";
import { seo } from "@/lib/seo";
// How MatchSynth Lab's suggested presets are chosen (cricsim/suggest.py). Keep the numbers here in step with it.
export const metadata: Metadata = seo("/lab/suggestions/", "How Lab suggestions work | CricSynthesis",
  "How MatchSynth Lab picks a suggested preset for each tab from recent real matches: the ground, both sides and their players.");

const ROWS: [string, string, string][] = [
  ["Pitch", "The ground's last 8 matches against its earlier ones (up to 6 years): boundaries and wickets per ball, and the share of wickets taken by spin.",
   "Flat deck, Slow and low, Two-paced, Green tinge, Rank turner, Gripping surface, Balanced, Pace and bounce"],
  ["Weather", "How much faster the side batting second has scored than the side batting first in the ground's last 8 matches, against its usual gap, and how many chases were won. We don't use a weather forecast.",
   "Heavy dew, Light dew"],
  ["Toss", "What toss winners chose in the ground's last 10 matches. Shown for both sides, because who wins the toss is open.",
   "Bat first, Bat first with the pitch wearing, Chase with dew"],
  ["Batting", "Each batter's last 5 innings against the 25 before, grouped by place in the batting order. One suggestion per side at most.",
   "Openers fire, Top order fails, Middle order wobbles, Finishers fire, Whole line-up in form"],
  ["Bowling", "Each bowler's last 5 matches against the 25 before, for seam and spin separately. If the side's leading wicket-taker in our forecast missed both of its last 2 matches and the XIs aren't confirmed, that's suggested first.",
   "Seamers on song, Spin controls the middle, Attack off its lengths, Without their lead bowler"],
  ["Match scripts", "Each side's last 5 innings, and the ground's last 8 matches, against their own earlier ones: how the powerplay went, wickets at each stage, the size of first-innings totals, and how chases went.",
   "Fast powerplay, Powerplay collapse, Five down early, Middle-overs squeeze, Platform for the death, Tail-end recovery, Big chase, Small total to defend, Chase in trouble, Final over"],
];

export default function Suggestions() {
  return (
    <div className="page-head" style={{ maxWidth: 820, paddingBottom: 80 }}>
      <p className="cs-eyebrow">MatchSynth Lab</p>
      <h1 style={{ fontSize: "clamp(36px, 5vw, 56px)" }}>How suggestions work</h1>
      <div className="small" style={{ color: "var(--cs-ink-2)", lineHeight: 1.7, marginTop: 20, display: "grid", gap: 14 }}>
        <p style={{ margin: 0 }}>
          In each preset tab, the Lab can mark one preset as <b>Suggested</b>, with the numbers behind it. Suggestions come from
          recent real matches: the ground, both sides and their players. They never come from our own simulations. They&apos;re
          worked out each night alongside the forecast.
        </p>
        <h2 style={{ fontSize: 20, margin: "12px 0 0", color: "var(--cs-ink)" }}>Recent form against usual form</h2>
        <p style={{ margin: 0 }}>
          The forecast already knows how a ground usually plays and how good each player usually is. So a suggestion compares
          recent matches with that ground&apos;s or player&apos;s <i>own</i> usual level, never with other grounds or players.
          A ground that always turns isn&apos;t a suggestion. A ground that has turned much more than usual lately is.
        </p>
        <h2 style={{ fontSize: 20, margin: "12px 0 0", color: "var(--cs-ink)" }}>Only clear changes</h2>
        <p style={{ margin: 0 }}>
          Five innings or eight matches is a small sample, and most short runs of form are chance. A preset is suggested only
          when the change is large and, judged against how much that ground or player normally varies, would happen by chance
          about 1 time in 100 or less. With too little history (fewer than 3 recent matches at the ground, or 10 innings for a
          player), the tab suggests nothing. Most tabs will say <i>nothing stands out</i> for most matches, and that&apos;s expected.
        </p>
        <h2 style={{ fontSize: 20, margin: "12px 0 0", color: "var(--cs-ink)" }}>What each tab looks at</h2>
        <div className="table-wrap">
          <table className="key-table">
            <thead><tr><th>Tab</th><th>Evidence</th><th>Can suggest</th></tr></thead>
            <tbody>{ROWS.map(([t, e, p]) => <tr key={t}><td><b>{t}</b></td><td>{e}</td><td>{p}</td></tr>)}</tbody>
          </table>
        </div>
        <h2 style={{ fontSize: 20, margin: "12px 0 0", color: "var(--cs-ink)" }}>Using them</h2>
        <p style={{ margin: 0 }}>
          When you open a match in the Lab, the suggested presets (all but the toss) start switched on, so the first result you see
          already includes them. Switch any off to leave it out, or use <b>Reset</b> to go back to the published forecast. A
          scenario you saved or opened from a shared link is kept as it is. Short and long boundaries aren&apos;t suggested: a ground&apos;s size
          doesn&apos;t change, and the forecast already allows for it.
        </p>
        <p style={{ margin: 0 }}><Link href="/lab/">Open MatchSynth Lab</Link></p>
      </div>
    </div>
  );
}
