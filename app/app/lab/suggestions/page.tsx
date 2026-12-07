import type { Metadata } from "next";
import Link from "next/link";
import { seo } from "@/lib/seo";
// How MatchSynth Lab's suggested presets are chosen (cricsim/suggest.py). Keep the numbers here in step with it.
export const metadata: Metadata = seo("/lab/suggestions/", "How Lab suggestions work | CricSynthesis",
  "How MatchSynth Lab picks a suggested preset for each tab from recent real matches: the ground, both sides and their players.");

const ROWS: [string, string, string][] = [
  ["Pitch", "The ground's last 5 matches against the average ground: boundaries and wickets per ball, and the share of wickets taken by spin. The preset closest to that picture.",
   "Flat deck, Slow and low, Two-paced, Green tinge, Rank turner, Gripping surface, Balanced, Pace and bounce"],
  ["Weather", "The ground's last 5 matches: how much faster the side batting second scored than the side batting first, and how many chases were won. We don't use a weather forecast, so only dew is suggested.",
   "Heavy dew, Light dew"],
  ["Toss", "What most toss winners chose in the ground's last 5 matches. Shown for both sides, because who wins the toss is open.",
   "Bat first, Bat first with the pitch wearing, Chase with dew"],
  ["Batting", "Each batter's last 5 innings against their usual level, grouped by place in the batting order: the part of the order that has moved most. One per side.",
   "Openers fire, Top order fails, Middle order wobbles, Finishers fire, Whole line-up in form"],
  ["Bowling", "Each bowler's last 5 matches against their usual level: seam or spin, whichever has done better, or the attack off its lengths if neither has. A leading wicket-taker who missed both of the side's last 2 matches comes first.",
   "Seamers on song, Spin controls the middle, Attack off its lengths, Without their lead bowler"],
  ["Match scripts", "Both sides' last 5 innings and the ground's last 5 matches: the script that happened most often (at least twice) compared with how often it usually happens.",
   "Fast powerplay, Powerplay collapse, Five down early, Middle-overs squeeze, Platform for the death, Tail-end recovery, Big chase, Small total to defend, Chase in trouble, Final over"],
];

export default function Suggestions() {
  return (
    <div className="page-head" style={{ maxWidth: 820, paddingBottom: 80 }}>
      <p className="cs-eyebrow">MatchSynth Lab</p>
      <h1 style={{ fontSize: "clamp(36px, 5vw, 56px)" }}>How suggestions work</h1>
      <div className="small" style={{ color: "var(--cs-ink-2)", lineHeight: 1.7, marginTop: 20, display: "grid", gap: 14 }}>
        <p style={{ margin: 0 }}>
          In each preset tab, the Lab marks one preset as <b>Suggested</b>, with the numbers behind it. Suggestions come from
          recent real matches: the ground, both sides and their players. They never come from our own simulations. They&apos;re
          worked out each night alongside the forecast.
        </p>
        <h2 style={{ fontSize: 20, margin: "12px 0 0", color: "var(--cs-ink)" }}>Read from the last 5</h2>
        <p style={{ margin: 0 }}>
          Each tab looks at the last 5 matches (at this ground, for each side, or for each player) and suggests the preset closest to
          what happened. A tab is left without a suggestion only when there isn&apos;t enough data: a new ground, or players with too
          few matches. Five matches is a short run, so treat a suggestion as a starting point, and check the numbers shown with it.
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
