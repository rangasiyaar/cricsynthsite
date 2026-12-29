// The player view (components/PlayerSheet.tsx): one player's projection in plain words. The reasons are picked by fixed
// rules from numbers we already publish (the forecast, recent matches, the ground); nothing here changes a forecast.
import type { MatchDoc, PlayerRow, VenueIntel } from "./types.ts";

export type Reason = { title: string; text: string; weight: number };
export type PlayerView = {
  p: PlayerRow; team: number; role: "bat" | "bowl" | "all";
  form?: { runs: number[]; wickets: number[] };                 // last five matches, oldest first
  ground?: { bat?: string; bowl?: string };
  runs?: { poor: number; usual: number; big: number; note?: string };
  bowling?: { overs: number; wickets: number; p1: number; p2: number; p3: number; economy: number };
  targets: { name: string; p: number }[];                       // bowlers: the batters they're likeliest to dismiss
  plus: Reason[]; minus: Reason[];
};

const pc = (x: number) => `${Math.round(100 * x)}%`;
const r0 = (x: number) => Math.round(x);
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** Bowls enough to talk about; bats enough to talk about. */
const bowls = (p: PlayerRow) => !!p.bowling && p.bowling.p_bowls >= 0.5 && p.bowling.overs >= 1;
const bats = (p: PlayerRow) => !!p.batting && (p.batting.slot <= 7 || (p.batting.runs_if_bats ?? p.batting.runs).mean! >= 12);

export function playerView(doc: MatchDoc, venue: VenueIntel | null, id: string): PlayerView | null {
  const s = doc.summary;
  const team = s.teams.findIndex((t) => t.players.some((p) => p.id === id));
  if (team < 0) return null;
  const p = s.teams[team].players.find((x) => x.id === id)!;
  const v = venue && !venue.masked ? venue : null;
  const b = p.batting, w = p.bowling;
  const isBowl = bowls(p), isBat = bats(p) || !isBowl;
  const role = isBat && isBowl ? "all" : isBowl ? "bowl" : "bat";
  const plus: Reason[] = [], minus: Reason[] = [];
  const add = (good: boolean, weight: number, title: string, text: string) => (good ? plus : minus).push({ title, text, weight });

  // a locked file (no Pro) keeps the free part apart: its player lists are masked
  const free = venue?.masked ? venue.free_players?.[id] : undefined;
  const fz = v?.fantasy?.players.find((x) => x.id === id);
  const gb = v ? v.players.batting.find((x) => x.id === id) : free?.bat, gw = v ? v.players.bowling.find((x) => x.id === id) : free?.bowl;
  const ground = {
    ...(gb && gb.innings > 0 ? { bat: `${plural(gb.runs, "run")} in ${plural(gb.innings, "innings").replace("inningss", "innings")}${gb.strike_rate != null ? `, strike rate ${r0(gb.strike_rate)}` : ""}` } : {}),
    ...(gw && gw.balls > 0 ? { bowl: `${plural(gw.wickets, "wicket")} in ${plural(gw.matches, "match").replace("matchs", "matches")}${gw.economy != null ? `, ${gw.economy.toFixed(1)} an over` : ""}` } : {}),
  };

  // how well we know the player
  const seen = role === "bowl" ? p.profile?.balls_bowled : p.profile?.balls_faced;
  const balls = (seen?.short ?? 0) + (seen?.od ?? 0);
  if (!p.known) add(false, 3, "New to us", "No matches in our records, so this is an average newcomer's projection.");
  else if (balls < 120) add(false, 1.6, "Short record", `Only ${balls} balls ${role === "bowl" ? "bowled" : "faced"} in our records, so the projection is less certain.`);

  // recent form and the ground (fantasy points a match, so batting and bowling both count)
  const f = fz?.form;
  if (f && f.usual > 0) {
    const d = f.last5 - f.usual, need = Math.max(6, 0.2 * f.usual);
    if (Math.abs(d) >= need) add(d > 0, Math.min(2.6, Math.abs(d) / need), d > 0 ? "In form" : "Short of form",
      `${r0(f.last5)} fantasy points a match over the last five, against a usual ${r0(f.usual)}.`);
  }
  const fit = fz?.fit;
  if (fit && Math.abs(fit.score) >= 4) add(fit.score > 0, Math.min(2.4, Math.abs(fit.score) / 4), fit.score > 0 ? "Suits this ground" : "Below par on grounds like this",
    `${r0(fit.mean)} fantasy points a match over ${plural(fit.n, "match").replace("matchs", "matches")} here and at similar grounds, against ${r0(fit.usual)} everywhere.`);

  const out: PlayerView = { p, team, role, plus: [], minus: [], targets: [], ...(f ?? free?.form ? { form: { runs: (f ?? free!.form!).runs, wickets: (f ?? free!.form!).wickets } } : {}),
                            ...(ground.bat || ground.bowl ? { ground } : {}) };

  if (isBat && b) {
    const q = (b.runs_if_bats ?? b.runs).q;
    out.runs = { poor: r0(q["10"]), usual: r0(q["50"]), big: r0(q["90"]),
                 ...(b.p_bats < 0.95 ? { note: `Counts only matches where they bat, which we expect ${pc(b.p_bats)} of the time.` } : {}) };
    if (b.slot <= 3) add(true, 1.2, "Bats early", `In at number ${b.slot}, with time to build an innings.`);
    else if (b.slot >= 6 && role !== "bowl") add(false, 1.2 + (1 - b.p_bats), "Bats low", `In at number ${b.slot}, facing about ${plural(r0(b.balls.mean ?? 0), "ball")} on average.`);
    if (b.p_top_scorer >= 0.18) add(true, 1 + (b.p_top_scorer - 0.18) * 8, "Likely top scorer", `Top-scores for the side ${pc(b.p_top_scorer)} of the time.`);
    if (p.known && p.profile?.batting) {
      const six = p.profile.batting.six, wk = p.profile.batting.wicket;
      if (six >= 1.25) add(true, Math.min(2, six / 1.25), "Hits sixes", `About ${pc(six - 1)} more often than an average batter.`);
      if (wk <= 0.85) add(true, Math.min(2.2, 1.1 + (0.85 - wk) * 5), "Hard to get out", `Dismissed about ${pc(1 - wk)} less often than an average batter.`);
      else if (wk >= 1.15) add(false, Math.min(2.2, 1.1 + (wk - 1.15) * 4), "Loses wickets", `Dismissed about ${pc(wk - 1)} more often than an average batter.`);
    }
    const threat = b.dismissed_by[0];
    if (threat && threat.p >= 0.15) add(false, 0.9 + (threat.p - 0.15) * 6, `The ${threat.name} threat`, `Out to ${threat.name} ${pc(threat.p)} of the time, more than to anyone else.`);
    if (b.p_duck >= 0.11 && b.slot <= 7) add(false, 1 + (b.p_duck - 0.11) * 10, "Risk of a duck", `Out for nought ${pc(b.p_duck)} of the time.`);
  }

  if (isBowl && w) {
    const { quota, overs } = s.meta.rules;
    out.bowling = { overs: w.overs, wickets: w.wickets.mean ?? 0, p1: w.p_wickets["1"], p2: w.p_wickets["2"], p3: w.p_wickets["3"], economy: w.economy ?? 0 };
    if (w.overs >= 0.85 * quota) add(true, 1.3, "Should bowl a full spell", `About ${w.overs.toFixed(1)} of a possible ${quota} overs.`);
    else if (w.overs < 0.6 * quota) add(false, 1.2 + (0.6 - w.overs / quota), "May not bowl much", `About ${w.overs.toFixed(1)} of a possible ${quota} overs.`);
    const rate = (s.teams[1 - team].batting.score.mean ?? 0) / Math.max(1, overs);
    if (rate > 0 && w.economy != null) {
      const d = w.economy - rate;
      if (d <= -0.4) add(true, Math.min(2.4, 1 - d / 1.2), "Hard to score off", `Expected to go for ${w.economy.toFixed(1)} an over, in an innings of about ${rate.toFixed(1)}.`);
      else if (d >= 0.4) add(false, Math.min(2.4, 1 + d / 1.2), "Could be expensive", `Expected to go for ${w.economy.toFixed(1)} an over, in an innings of about ${rate.toFixed(1)}.`);
    }
    if (w.p_best_bowler >= 0.2) add(true, 1 + (w.p_best_bowler - 0.2) * 6, "Likely best bowler", `Best bowler for the side ${pc(w.p_best_bowler)} of the time.`);
    if (v) {
      const kind = p.profile?.bowling_kind ?? "", side = kind.startsWith("pace") ? "pace" : kind && kind !== "unknown" ? "spin" : null;
      const here = side && v.bowling.here[side]?.balls_per_wicket, all = side && v.bowling.all[side]?.balls_per_wicket;
      const enough = side && (v.bowling.here[side]?.balls ?? 0) >= 600;
      if (here && all && enough && Math.abs(all / here - 1) >= 0.1) add(here < all, 1 + Math.min(1, Math.abs(all / here - 1) * 3),
        here < all ? `Good ground for ${side}` : `Tough ground for ${side}`, `${side === "pace" ? "Pace" : "Spin"} takes a wicket every ${r0(here)} balls here, against ${r0(all)} elsewhere.`);
    }
    out.targets = s.teams[1 - team].players.flatMap((x) => (x.batting?.dismissed_by ?? []).filter((d) => d.bowler === id).map((d) => ({ name: x.name, p: d.p })))
      .sort((x, y) => y.p - x.p).slice(0, 3);
  }

  const top = (a: Reason[]) => a.sort((x, y) => y.weight - x.weight).slice(0, 2);
  out.plus = top(plus); out.minus = top(minus);
  return out;
}
