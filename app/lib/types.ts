// Shapes of published documents (cricsim/publish.py, cricsim/engine/summary.py).

export type Dist = { mean: number | null; q: Record<string, number> };

export type MatchCard = {
  id: string; title?: string; date?: string; start_time?: string; format: string; competition?: string; venue?: string;
  teams: { name: string; short: string }[]; win: Record<string, number>; projected: (number | null)[];
  headline?: string | null; xis?: boolean; published: boolean; generated_at: string; series_id?: string;
};
export type MatchIndex = { matches: MatchCard[]; generated_at?: string };

export type Fow = {
  wicket: number; p: number; over?: Dist; score?: Dist; partnership?: Dist; by_over?: number[];
  bowler?: { id: string; name: string; p: number }[]; batter?: { id: string; name: string; p: number }[];
};

export type PlayerRow = {
  id: string; name: string; known: boolean;
  batting?: {
    slot: number; p_bats: number; runs: Dist; runs_if_bats?: Dist; balls: Dist; strike_rate: number; p_at_least: Record<string, number>;
    p_duck: number; p_out: number; how_out: Record<string, number>;
    dismissed_by: { bowler: string; name: string; p: number }[]; p_top_scorer: number;
  };
  bowling?: {
    p_bowls: number; overs: number; wickets: Dist; p_wickets: Record<string, number>; runs: Dist; economy: number;
    p_best_bowler: number;
  };
  profile: {
    source?: string; balls_faced?: Record<string, number>; balls_bowled?: Record<string, number>; in_this_format?: number;
    batting?: Record<string, number>; bowling?: Record<string, number>; hand?: string; bowling_kind?: string;
  };
};

export type TeamSummary = {
  name: string;
  batting: {
    score: Dist & { hist: { from: number; to: number; p: number }[]; p_at_least: Record<string, number> };
    wickets: Dist & { dist: number[] };
    balls: Dist;
    by_innings?: { innings: number; score: Dist; n: number }[];
    phases: { phase: string; overs: [number, number]; runs: Dist; wickets: Dist; p_no_wicket: number }[];
    per_over: { over: number; runs: number; p_wicket: number; wickets: number }[];
    fall_of_wickets: Fow[];
    extras: { wides: number; no_balls: number; byes: number; total: Dist };
    fan?: { over: number; q10: number; q25: number; q50: number; q75: number; q90: number; wickets: number }[];
  };
  players: PlayerRow[];
};

export type Engine = {
  balls_trained?: number; players?: number; venues?: number; competitions?: number; log_loss?: number; fit_passes?: number;
  conditions_sd?: { boundary?: number; wicket?: number }; data_through?: string; balls_simulated?: number; outcomes?: string[];
};

export type Summary = {
  meta: { format: string; gender: string; simulations: number; rules: { overs: number; pp: number; bpo: number; quota: number };
          engine?: Engine };
  result: {
    win: Record<string, number>; tie: number;
    by_toss: { batting_first: string; n: number; win: Record<string, number> }[];
    margin_runs: Dist; margin_wickets: Dist;
    win_ci95?: Record<string, number>;
    win_sim?: Record<string, number>;        // the simulations' own shares, when win holds the corrected ones
    win_by_first_innings?: { from: number; to: number; p_win: number; n: number }[];
  };
  teams: [TeamSummary, TeamSummary];
  matchups: { batter: string; bowler: string; p: number }[];
};

// Fantasy picks (cricsim/fantasy.py fantasy_picks): the small league team and a set of mega league teams (six since 21 Nov 2026), as player ids.
export type FantasyTeam = { players: string[]; captain: string; vice_captain: string; expected: number;
                            points?: number; share?: number | null };
// Best swap (cricsim/fantasy.py swaps): a same-category player; beats = share of simulated matches he scores more,
// gain = his expected points minus the player's, hedge = their scores tend to move in opposite directions.
export type FantasySwap = { id: string; beats: number; gain: number; hedge?: boolean };
export type FantasyPicks = {
  players: Record<string, { team: number; role?: string | null; expected: number; name?: string; p_solid?: number; swap?: FantasySwap }>;
  solid?: number;                            // points that make a decent game (p_solid is the share of simulations at or above it)
  single: FantasyTeam; teams: FantasyTeam[]; fielding?: boolean; simulations?: number; format?: string; after?: boolean;
  scenario?: boolean;                        // rebuilt in MatchSynth Lab from the user's scenario
  pool?: number;
  blend?: number;                            // single XI ranked on blend × fantasy rank + (1 − blend) × MVP rank                             // players the teams were picked from (the top 15 on expected points)
};

export type MatchDoc = {
  match: { id: string; title?: string; date?: string; start_time?: string; format: string; competition?: string;
           venue?: string; venue_id?: string; gender?: string; xis?: boolean; series_id?: string; teams: { name: string; short: string; players: string[] }[] };
  summary: Summary; insights: { kind: string; text: string }[]; generated_at: string; model: string;
  fantasy?: FantasyPicks;
  // Pro data locked (cricsim/lock.py, lib/unlock.ts): summary/fantasy hold only what the Overview shows; teaser is the
  // Pro tabs' masked shape; locked is the full forecast, encrypted
  masked?: boolean; teaser?: { summary: Summary; fantasy?: FantasyPicks | null }; locked?: unknown;
};

// Results (cricsim/results.py): how the published forecast compared with the match.
export type TabScore = { hits: number; checks: number };
export type ResultItem = { tab: string; check: string; projected: string; actual: string; hit: boolean; note?: string };
export type ResultSummary = {
  id: string; title?: string; date?: string; competition?: string; teams: { name: string; short?: string }[];
  result?: string; winner?: string | null; scores: { team: string; runs: number; wickets: number; overs: string }[];
  hits: number; checks: number; accuracy: number | null; brier: number | null; tabs: Record<string, TabScore>;
  favourite_won?: boolean | null; note?: string; fantasy?: { single: number | null; best_of_teams: number | null };
  series_id?: string;
};
export type FantasyResult = {
  real: Record<string, number>; names: Record<string, string>;
  best: { players: string[]; captain: string; vice_captain: string; points: number };
  single: FantasyTeam; teams: FantasyTeam[]; best_of_teams: number | null; after?: boolean;
  team_of?: Record<string, number>; roles?: Record<string, string | null>;   // for the pitch cards (newer result files)
};
export type ResultDoc = ResultSummary & { forecast: { win: Record<string, number>; projected: (number | null)[]; generated_at?: string };
                                         items: ResultItem[]; venue?: string; fantasy?: FantasyResult };
export type ResultIndex = { matches: ResultSummary[]; hits: number; checks: number; accuracy: number | null;
                            tabs: Record<string, TabScore>; favourite_won: number; brier: number | null; generated_at?: string;
                            fantasy?: { matches: number; single: number; best_of_teams: number } };

// Venue intelligence (cricsim/venue_intel.py): venue/<match id>.json.
export type VenueStat = { economy?: number | null; balls_per_wicket?: number | null; share_of_balls?: number | null;
                          share_of_wickets?: number | null; runs_per_over?: number; boundary_pct?: number | null; balls: number };
type VenueBatting = { runs: number; innings: number; strike_rate: number | null };
type VenueBowling = { wickets: number; matches: number; balls: number; economy: number | null };
export type VenueIntel = {
  masked?: boolean; locked?: unknown;
  // in a locked file: what the player view shows everyone (cricsim/lock.py free_players)
  free_players?: Record<string, { form?: { runs: number[]; wickets: number[] }; bat?: VenueBatting; bowl?: VenueBowling }>;
  venue: { id: string; name?: string }; format: string; gender: string; since: string;
  model: { character: string; scoring_index: number; wicket_index: number } | null;
  history: {
    matches: number; from: string; to: string; decided: number; bat_first_won: number | null;
    first_innings: { n: number; mean: number | null; median: number | null; q25: number | null; q75: number | null;
                     high: { team: string; runs: number; date: string } | null; low: { team: string; runs: number; date: string } | null;
                     hist?: { x: number; p: number }[] };
    second_innings: { n: number; mean: number | null };
    toss: { n: number; chose_bat: number | null; toss_winner_won: number | null };
    recent: { date: string; first: { team: string; runs: number; wickets: number };
              second: { team: string; runs: number; wickets: number } | null; winner: string | null; margin: string | null;
              rain: boolean; result: string | null }[];
  } | null;
  phases: { here: Record<string, VenueStat & { runs_per_over: number }>; all: Record<string, VenueStat & { runs_per_over: number }> };
  bowling: { here: Partial<Record<"pace" | "spin", VenueStat>>; all: Partial<Record<"pace" | "spin", VenueStat>> };
  players: {
    batting: { id: string; name: string; team: string; innings: number; runs: number; balls: number; outs: number;
               strike_rate: number | null; average: number | null }[];
    bowling: { id: string; name: string; team: string; matches: number; balls: number; runs: number; wickets: number;
               economy: number | null }[];
  };
  fantasy?: VenueFantasy | null;
  suggest?: LabSuggestions | null;
};

// MatchSynth Lab's suggested presets (cricsim/suggest.py): per preset tab, what recent real matches point to.
export type LabSuggestion = { group: "Pitch" | "Weather" | "Toss" | "Batting" | "Bowling" | "Match scripts"; id: string; why: string;
                              toss?: boolean; player?: string; team?: number; score?: number };
export type LabSuggestions = { items: LabSuggestion[]; basis?: { ground_matches?: number }; as_of?: string };

// The fantasy page's reads (cricsim/venue_intel.py fantasy_reads): the ground's profile and similar grounds, and per
// player recent form (fantasy points, last 5 v the 25 before) and ground fit (here + similar grounds v everywhere).
export type GroundProfile = { id: string; name?: string | null; matches: number; label: string | null;
  runs_per_over: number; boundary_pct: number; balls_per_wicket: number | null; pace_wicket_share: number;
  similar: { id: string; name?: string | null; matches: number }[] };
export type VenueFantasy = {
  ground: GroundProfile | null;
  players: { id: string; name: string; team: string;
    form?: { last5: number; usual: number; n: number; runs: number[]; wickets: number[] };
    fit?: { n: number; mean: number; usual: number; n_all: number; n_ground: number; mean_ground: number | null; score: number } }[];
};

// Series (cricsim/series.py): series/index.json lists every series with a published match; series/<id>.json is one row.
export type SeriesStatus = "live" | "upcoming" | "completed";
export type SeriesRow = { id: string; slug: string; name: string; start: string | null; end: string | null; formats: string[];
                          gender: string; teams: string[]; matches: string[]; played: number; status: SeriesStatus;
                          fixtures?: string[] };          // every match; `matches`: the ones with a published forecast
export type SeriesIndex = { series: SeriesRow[]; redirects: Record<string, string> };
/** A match in the series with no published forecast (an older match, or one whose forecast didn't publish). */
export type SeriesOther = { id: string; title?: string; date?: string; start_time?: string; competition?: string; format?: string;
                            teams: { name: string; short: string }[]; scores: { team: string; runs: number; wickets: number; overs: string }[] | null };
export type SeriesDoc = SeriesRow & { others?: SeriesOther[] };
