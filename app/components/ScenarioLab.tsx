"use client";
// MatchSynth Lab: the user's levers re-run the match in the browser, and every match-centre view (overview, scores,
// wickets, players, match-ups) is rebuilt from those simulations alone.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Num, Pct, WinBar } from "@/components/charts";
import { ForecastTabs } from "@/components/MatchCentre";
import Scoreboard from "@/components/Scoreboard";
import { track } from "@/lib/analytics";
import { guidePath } from "@/lib/guide";
import { loadPack, loadVenue } from "@/lib/data";
import type { Pack, Scenario } from "@/lib/engine/sim";
import { num, signed } from "@/lib/format";
import { DEFAULT, PRESET_GROUPS, buildPresets, decodeLevers, labStart, partsOf, presetOn, suggestionsFor, togglePreset, type Levers, type Preset, type PresetGroup } from "@/lib/lab";
import type { FantasyPicks, LabSuggestions, MatchDoc, PlayerRow, Summary } from "@/lib/types";

const N = 5000;
const COLORS = ["var(--team-a)", "var(--team-b)"];

const N_PART = 1500;          // simulations per run for "what moved it" (one run per change)

function toScenario(l: Levers, pack: Pack): Scenario {
  const sc: Scenario = { boundaryMult: l.boundary, wicketMult: l.wickets, spinWicketMult: l.spin, paceWicketMult: l.pace,
                         dew: l.dew, playerForm: l.form, excludeBowlers: l.exclude };
  if (l.battingFirst !== "") sc.battingFirst = Number(l.battingFirst) as 0 | 1;
  if (l.useSituation) {
    sc.battingFirst = (l.battingFirst === "" ? 0 : Number(l.battingFirst)) as 0 | 1;
    // a match script: a pre-match input (engine/script.ts plays full matches and keeps those that went this way)
    sc.script = { innings: l.innings, runs: l.runs, wickets: l.wkts, balls: Math.round(l.overs * pack.rules.bpo),
                  firstInningsTotal: l.innings === 2 ? l.firstTotal : undefined };
  }
  return sc;
}

/** Player profiles and engine details come from the published match; everything else is the user's simulations. */
function enrich(sum: Summary, doc: MatchDoc): Summary {
  const prof = new Map<string, PlayerRow["profile"]>();
  doc.summary.teams.forEach((t) => t.players.forEach((p) => prof.set(p.id, p.profile)));
  return {
    ...sum,
    meta: { ...sum.meta, engine: { ...doc.summary.meta.engine, ...sum.meta.engine } },
    teams: sum.teams.map((t) => ({ ...t, players: t.players.map((p) => ({ ...p, profile: prof.get(p.id) ?? p.profile })) })) as Summary["teams"],
  };
}

const changed = (l: Levers) => JSON.stringify(l) !== JSON.stringify(DEFAULT);

// Settings are kept per match in this browser until the user changes them or resets. If the XIs change, settings
// for players who are no longer playing are dropped and everything else is kept.
const storeKey = (id: string) => `cs-lab:${id}`;
function loadLevers(id: string, pack: Pack): Levers | null {
  try {
    const raw = localStorage.getItem(storeKey(id));
    if (!raw) return null;
    const saved = { ...DEFAULT, ...(JSON.parse(raw) as Partial<Levers>) };
    const playing = new Set(pack.teams.flatMap((t) => t.players));
    saved.form = Object.fromEntries(Object.entries(saved.form ?? {}).filter(([p, f]) => playing.has(p) && typeof f === "number"));
    saved.exclude = (saved.exclude ?? []).filter((p) => playing.has(p));
    return saved;
  } catch { return null; }
}
function saveLevers(id: string, l: Levers) {
  try {
    if (changed(l)) localStorage.setItem(storeKey(id), JSON.stringify(l));
    else localStorage.removeItem(storeKey(id));
  } catch { /* private mode: settings just aren't kept */ }
}
// Named scenarios the user saved for this match, on this device only.
type Saved = { name: string; levers: Levers };
const savedKey = (id: string) => `cs-lab-saved:${id}`;
function loadSaved(id: string): Saved[] {
  try { const v = JSON.parse(localStorage.getItem(savedKey(id)) || "[]"); return Array.isArray(v) ? v.slice(0, 12) : []; } catch { return []; }
}
function storeSaved(id: string, list: Saved[]) { try { localStorage.setItem(savedKey(id), JSON.stringify(list)); } catch { /* not kept */ } }
// Which presets are switched on (two presets can set the same levers, so the levers alone don't say), and whether the
// user has changed anything here themselves. Until they have, the Lab follows the latest suggestions on every visit;
// once they have, their own choice is kept, including "none" after Reset.
const onKey = (id: string) => `cs-lab-on:${id}`;
const touchKey = (id: string) => `cs-lab-touched:${id}`;
function loadOn(id: string): string[] | null {
  try { const v = JSON.parse(localStorage.getItem(onKey(id)) || "null"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : null; } catch { return null; }
}
function storeOn(id: string, ids: string[]) { try { localStorage.setItem(onKey(id), JSON.stringify(ids)); } catch { /* not kept */ } }
function wasTouched(id: string) { try { return localStorage.getItem(touchKey(id)) === "1"; } catch { return false; } }
function markTouched(id: string) { try { localStorage.setItem(touchKey(id), "1"); } catch { /* not kept */ } }

/** The Lab's state for one match: the published baseline, the user's levers and the scenario re-simulated from them.
 *  The website lays it out on one page (ScenarioLab); the app spreads it over screens. */
export function useLab(doc: MatchDoc) {
  const [pack, setPack] = useState<Pack | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [base, setBase] = useState<Summary | null>(null);
  const [res, setRes] = useState<Summary | null>(null);
  const [busy, setBusy] = useState(false);
  const [levers, setLevers] = useState<Levers>(DEFAULT);
  const [restored, setRestored] = useState(false);
  const worker = useRef<Worker | null>(null);
  const reqId = useRef(0);            // id of every request to the worker
  const mainId = useRef(0);           // the latest full scenario run
  const pending = useRef(new Map<number, (s: any) => void>()); // eslint-disable-line @typescript-eslint/no-explicit-any
  const [fantasy, setFantasy] = useState<FantasyPicks | null>(null);
  const [rare, setRare] = useState(false);           // a match script few played matches came close to
  const [savedList, setSavedList] = useState<Saved[]>([]);
  const [why, setWhy] = useState<{ label: string; d: number }[] | null>(null);
  const [suggest, setSuggest] = useState<LabSuggestions | null>(null);   // from recent real matches (venue file)
  const [fresh, setFresh] = useState(false);          // nothing saved on this device and no shared link: suggestions go on
  const [auto, setAuto] = useState<string[] | null>(null);    // the suggested presets switched on when the Lab opened
  const autoDone = useRef(false);
  const [chosen, setChosen] = useState<string[]>([]);  // presets switched on
  const savedOn = useRef<string[] | null>(null);       // the stored list, applied once the presets are known
  const chosenReady = useRef(false);
  const touched = useRef(false);

  useEffect(() => {
    setSuggest(null);
    loadVenue(doc.match.id).then((v) => setSuggest(v.masked ? null : v.suggest ?? null)).catch(() => setSuggest(null));
  }, [doc.match.id]);

  useEffect(() => {
    loadPack(doc.match.id).then(setPack).catch(() => setErr("Simulation data for this match isn't available."));
    const w = new Worker(new URL("../lib/engine/worker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => {
      const cb = pending.current.get(e.data.id);
      pending.current.delete(e.data.id);
      if (e.data.error) setErr(e.data.error);
      else {
        if (e.data.full && e.data.id === mainId.current) { setFantasy(e.data.fantasy ?? null); setRare(!!e.data.rare); }      // only the latest scenario's
        cb?.(e.data.full ?? e.data.summary);
      }
    };
    worker.current = w;
    return () => w.terminate();
  }, [doc.match.id]);

  const run = (scenario: Scenario) => new Promise<Summary>((resolve) => {
    const id = ++reqId.current;
    mainId.current = id;
    pending.current.set(id, resolve);
    worker.current!.postMessage({ id, pack, scenario, n: N, seed: 11, full: true });
  });
  /** A quick run for the breakdown: win chances only. */
  const quick = (scenario: Scenario) => new Promise<[number, number]>((resolve) => {
    const id = ++reqId.current;
    pending.current.set(id, (s: { win: [number, number] }) => resolve(s.win));
    worker.current!.postMessage({ id, pack, scenario, n: N_PART, seed: 11 });
  });

  useEffect(() => { if (pack) run({}).then((s) => setBase(enrich(s, doc))); }, [pack]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!pack || restored) return;
    // a shared link (#s=…) wins over what this browser had saved
    const shared = typeof window !== "undefined" ? new URLSearchParams(window.location.hash.slice(1)).get("s") : null;
    const fromLink = shared ? decodeLevers(shared, pack) : null;
    // Settings saved before the on-list existed count as the user's own (they may be), so they're kept. Since then,
    // suggestions the Lab switched on by itself are saved too, but without the touched flag: those are replaced by
    // the latest suggestions on the next visit.
    const start = labStart({ fromLink, kept: fromLink ? null : loadLevers(doc.match.id, pack),
                             keptOn: fromLink ? null : loadOn(doc.match.id), touchedFlag: wasTouched(doc.match.id) });
    touched.current = start.touched;
    if (fromLink) markTouched(doc.match.id);          // a scenario someone sent stays until changed or reset
    const saved = start.levers;
    savedOn.current = start.on;
    setFresh(start.suggest);
    if (saved) setLevers(saved);
    if (fromLink) track("lab_shared_open", { match_id: doc.match.id });
    setSavedList(loadSaved(doc.match.id));
    setRestored(true);
  }, [pack, restored, doc.match.id]);
  useEffect(() => { if (restored) saveLevers(doc.match.id, levers); }, [levers, restored, doc.match.id]);
  useEffect(() => { if (restored && chosenReady.current) storeOn(doc.match.id, chosen); }, [chosen, restored, doc.match.id]);

  const lastTrack = useRef(0);          // one lab_run event per 30 s of slider changes
  const scenario = useMemo(() => (pack ? toScenario(levers, pack) : null), [levers, pack]);
  useEffect(() => {
    if (!pack || !scenario || !restored) return;
    setBusy(true);
    const t = setTimeout(() => {
      const mine = reqId.current + 1;
      if (Date.now() - lastTrack.current > 30_000) { lastTrack.current = Date.now(); track("lab_run", { match_id: doc.match.id }); }
      run(scenario).then((s) => { if (mainId.current === mine) { setRes(enrich(s, doc)); setBusy(false); } });
    }, 250);
    return () => clearTimeout(t);
  }, [scenario, restored]); // eslint-disable-line react-hooks/exhaustive-deps

  // what moved it: once the result settles, switch each change off on its own and see how far team 1's chance moves
  const whyFor = useRef("");
  useEffect(() => {
    if (!pack || !restored || busy) return;
    const parts = partsOf(levers, pack).slice(0, 8);
    const key = JSON.stringify(levers);
    if (!parts.length) { setWhy(null); return; }
    whyFor.current = key;
    setWhy(null);
    const t = setTimeout(async () => {
      const all = await quick(toScenario(levers, pack));
      const out: { label: string; d: number }[] = [];
      for (const p of parts) {
        if (whyFor.current !== key) return;
        const w = await quick(toScenario(p.without(levers), pack));
        out.push({ label: p.label, d: all[0] - w[0] });
      }
      if (whyFor.current === key) setWhy(out.sort((a, b) => Math.abs(b.d) - Math.abs(a.d)));
    }, 600);
    return () => clearTimeout(t);
  }, [busy, levers, pack, restored]); // eslint-disable-line react-hooks/exhaustive-deps

  const cur = res ?? base;
  const labDoc = useMemo<MatchDoc | null>(() => (cur ? { ...doc, summary: cur, insights: [], fantasy: fantasy ? { ...fantasy, scenario: true } : undefined,
                                                          generated_at: new Date().toISOString() } : null),
                                            [cur, doc, fantasy]);
  const touch = () => { if (!touched.current) { touched.current = true; markTouched(doc.match.id); } };
  const set = <K extends keyof Levers>(k: K, v: Levers[K]) => { touch(); setLevers((l) => ({ ...l, [k]: v })); };
  const ready = !!(pack && base && cur && labDoc);
  const presets = useMemo(() => (pack ? buildPresets(pack, base) : []), [pack, base]);
  // once the presets are known: the stored list, else the presets the restored levers already match
  useEffect(() => {
    if (chosenReady.current || !restored || !presets.length) return;
    chosenReady.current = true;
    const ids = new Set(presets.map((p) => p.id));
    setChosen(savedOn.current ? savedOn.current.filter((id) => ids.has(id))
      : presets.filter((p) => changed(levers) && presetOn(levers, p)).map((p) => p.id));
  }, [restored, presets, levers]);
  /** The user's own change. `on` = the presets switched on after it; left out (a slider, a saved scenario), it's the
   *  presets the new levers match. */
  const userSetLevers = (l: Levers, on?: string[]) => {
    touch();
    setLevers(l);
    setChosen(on ?? presets.filter((p) => changed(l) && presetOn(l, p)).map((p) => p.id));
  };
  const suggested = useMemo(() => (suggest ? suggestionsFor(presets, suggest) : null), [presets, suggest]);
  // the suggested presets start switched on (all but the toss, which stays open), once, for a fresh Lab; untouched
  // levers only, so nothing the user already set is overwritten. Reset goes back to the published forecast.
  useEffect(() => {
    if (autoDone.current || !restored || !fresh || !chosenReady.current || !base || !suggested || changed(levers)) return;
    autoDone.current = true;
    const list = presets.filter((p) => suggested.has(p.id) && !suggested.get(p.id)!.toss);
    if (!list.length) return;
    let l = levers, on: Preset[] = [];
    for (const p of list) ({ levers: l, on } = togglePreset(l, on, p));
    setLevers(l);
    setChosen(on.map((p) => p.id));
    setAuto(on.map((p) => p.id));
    track("lab_suggest_auto", { n: on.length });
  }, [restored, fresh, base, suggested, presets, levers, chosen]);
  const save = (name: string) => {
    const list = [{ name, levers }, ...savedList.filter((x) => x.name !== name)].slice(0, 12);
    setSavedList(list); storeSaved(doc.match.id, list);
  };
  const unsave = (name: string) => { const list = savedList.filter((x) => x.name !== name); setSavedList(list); storeSaved(doc.match.id, list); };
  const reset = () => { touch(); setLevers(DEFAULT); setChosen([]); };
  return { err, ready, pack, base, cur, labDoc, busy, levers, set, setLevers: userSetLevers, reset, chosen, changed: changed(levers), rare: rare && levers.useSituation,
           changes: countChanges(levers), teams: pack ? pack.teams.map((t) => t.name) : [], presets, suggested, auto, why,
           saved: savedList, save, unsave, matchId: doc.match.id };
}
export type Lab = ReturnType<typeof useLab>;

/** How many levers differ from the published match (for "3 changes"). */
function countChanges(l: Levers): number {
  return (Object.keys(DEFAULT) as (keyof Levers)[]).filter((k) => k !== "innings" && k !== "runs" && k !== "wkts" && k !== "overs" && k !== "firstTotal"
    && JSON.stringify(l[k]) !== JSON.stringify(DEFAULT[k])).length;
}

const winOf = (lab: Lab, s: Summary, k: number) => s.result.win[lab.teams[k]] ?? 0;
const medianOf = (s: Summary, k: number) => s.teams[k].batting.score.q["50"] ?? 0;

/** The levers: conditions, form, availability and an optional match script. */
export function LabLevers({ lab }: { lab: Lab }) {
  const { pack, levers, set, teams } = lab;
  if (!pack) return null;
  const allBowlers = pack.teams.flatMap((t, k) => t.players.map((p) => ({ id: p, team: k })))
    .filter((p) => (pack.batting.find((b) => b.team === 1 - p.team)!.bowlWeights[pack.batting.find((b) => b.team === 1 - p.team)!.bowlers.indexOf(p.id)] ?? []).reduce((x, y) => x + y, 0) > 0.5);
  return (
    <>
      <div className="lever">
        <h4 className="lab-sec">Custom scenario</h4>
        <p className="small muted" style={{ margin: 0 }}>Set conditions, player form and the match state yourself.</p>
      </div>
      <div className="lever">
        <label>Who bats first</label>
        <select value={levers.battingFirst} onChange={(e) => set("battingFirst", e.target.value as Levers["battingFirst"])}>
          <option value="">Unknown (toss)</option>{teams.map((t, i) => <option key={t} value={String(i)}>{t}</option>)}
        </select>
      </div>
      <Slider label="Pitch: runs" lo="Slow, big ground" hi="Flat, short boundaries" value={levers.boundary} min={0.75} max={1.35} onChange={(v) => set("boundary", v)} />
      <Slider label="Pitch: wickets" lo="Batting paradise" hi="Green top" value={levers.wickets} min={0.75} max={1.35} onChange={(v) => set("wickets", v)} />
      <Slider label="Help for spinners" lo="None" hi="Raging turner" value={levers.spin} min={0.8} max={1.6} onChange={(v) => set("spin", v)} />
      <Slider label="Help for seamers" lo="None" hi="Swing and seam" value={levers.pace} min={0.8} max={1.6} onChange={(v) => set("pace", v)} />
      <Slider label="Dew in the 2nd innings" lo="None" hi="Heavy" value={levers.dew} min={0} max={1} onChange={(v) => set("dew", v)} />
      <FormEditor pack={pack} form={levers.form} onChange={(f) => set("form", f)} />
      <div className="lever">
        <label>Rule a bowler out</label>
        <select value="" onChange={(e) => e.target.value && set("exclude", [...levers.exclude, e.target.value])}>
          <option value="">Choose a bowler…</option>
          {allBowlers.filter((b) => !levers.exclude.includes(b.id)).map((b) => <option key={b.id} value={b.id}>{pack.players[b.id]?.name} ({teams[b.team]})</option>)}
        </select>
        {levers.exclude.length > 0 && <div className="small">{levers.exclude.map((p) => (
          <button key={p} className="tag" style={{ marginRight: 6, cursor: "pointer", background: "none" }} onClick={() => set("exclude", levers.exclude.filter((x) => x !== p))}>{pack.players[p]?.name} ✕</button>
        ))}</div>}
      </div>
      <Situation levers={levers} set={set} teams={teams} pack={pack} />
    </>
  );
}

/** Win chances and projected totals under the scenario, against the match as published. */
export function LabResult({ lab, movers = true }: { lab: Lab; movers?: boolean }) {
  const { cur, base, teams } = lab;
  if (!cur || !base) return null;
  return (
    <>
      <div className="lab-compare">
        {teams.map((t, k) => (
          <div key={t}>
            <div className="cs-k" style={{ color: COLORS[k] }}>{t}</div>
            <div className="lab-big"><Pct p={winOf(lab, cur, k)} /> <Delta d={winOf(lab, cur, k) - winOf(lab, base, k)} pctPts /></div>
            <div className="small muted">to win · projected <b>{num(medianOf(cur, k))}</b> <Delta d={medianOf(cur, k) - medianOf(base, k)} /></div>
          </div>
        ))}
      </div>
      <WinBar a={teams[0]} b={teams[1]} pa={winOf(lab, cur, 0)} pb={winOf(lab, cur, 1)} big />
      {movers && <Why lab={lab} />}
      {movers && <Movers now={cur} was={base} />}
    </>
  );
}

/** Ready-made scenarios, grouped, each a switch: on adds its parameters to what's set, off takes them back off (the
 *  rest stays). A preset stays on until switched off, even when the engine adjusts one of its values; another preset
 *  in the same group that sets the same things replaces it. */
export function LabPresets({ lab }: { lab: Lab }) {
  const [group, setGroup] = useState<PresetGroup>("Pitch");
  const chosen = lab.chosen;      // kept in the Lab's state (and on this device), so it survives screens and visits
  const byId = (id: string) => lab.presets.find((p) => p.id === id);
  const toggle = (p: Preset) => {
    const was = chosen.map(byId).filter((q): q is Preset => !!q);
    const r = togglePreset(lab.levers, was, p);
    lab.setLevers(r.levers, r.on.map((q) => q.id));
    if (r.on.includes(p)) track("lab_preset", { preset: p.id.replace(/\d+$/, "") });
  };
  const sug = lab.suggested;
  const isSug = (p: Preset) => !!sug?.has(p.id);
  const list = lab.presets.filter((p) => p.group === group).sort((a, b) => Number(isSug(b)) - Number(isSug(a)));
  const onNow = chosen.map(byId).filter((p): p is Preset => !!p);
  // "Apply all": every suggestion except the toss (who wins it stays open), switched on in turn
  const toApply = lab.presets.filter((p) => isSug(p) && !sug!.get(p.id)!.toss);
  const allOn = toApply.length > 0 && toApply.every((p) => chosen.includes(p.id));
  const applyAll = () => {
    let levers = lab.levers, on = chosen.map(byId).filter((q): q is Preset => !!q);
    for (const p of toApply) if (!on.some((q) => q.id === p.id)) ({ levers, on } = togglePreset(levers, on, p));
    lab.setLevers(levers, on.map((q) => q.id));
    track("lab_suggest_all", { n: toApply.length });
  };
  return (
    <div className="lever lab-presets">
      <h4 className="lab-sec">Presets</h4>
      <p className="small muted" style={{ margin: 0 }}>Switch presets on and off, and combine them across groups.</p>
      {sug && (
        <div className="lab-suggest">
          <p className="small" style={{ margin: 0 }}>
            <b>AI-enabled suggestions.</b> Presets marked with a dot are picked for this match from the conditions and recent
            form. <Link href={guidePath("lab-suggestions")}>How suggestions work</Link>
          </p>
          {toApply.length > 0 && (
            allOn ? <p className="small muted" style={{ margin: 0 }}>Suggestions are on. Switch any off below, or use Reset to return to the published forecast.</p>
              : <button type="button" className="btn ghost lab-suggest-all" onClick={applyAll}>Apply all suggestions ({toApply.length})</button>
          )}
        </div>
      )}
      <div className="lab-preset-groups" role="tablist" aria-label="Scenario groups">
        {PRESET_GROUPS.map((g) => {
          const n = onNow.filter((p) => p.group === g).length;
          const has = lab.presets.some((p) => p.group === g && isSug(p));
          return <button key={g} type="button" role="tab" aria-selected={g === group} className={g === group ? "on" : undefined} onClick={() => setGroup(g)}>
            {g}{has && <i className="lab-suggest-dot" title="Has a suggestion" />}{n > 0 && <i className="lab-preset-n">{n}</i>}</button>;
        })}
      </div>
      {sug && !list.some(isSug) && <p className="small muted" style={{ margin: 0 }}>No suggestion here for this match.</p>}
      <div className="lab-preset-list">
        {list.map((p) => {
          const on = chosen.includes(p.id), sg = sug?.get(p.id);
          return (
            <button key={p.id} type="button" role="switch" className={`lab-preset${on ? " on" : ""}${sg ? " sug" : ""}`} aria-checked={on} onClick={() => toggle(p)}>
              <span className="lab-preset-text">
                <b>{p.title}{sg && <em className="lab-sug-tag">Suggested</em>}</b>
                {on && <span>{p.blurb}</span>}
                {sg && <span className="lab-sug-why">{sg.why}</span>}
              </span>
              <span className="lab-switch" aria-hidden="true" />
            </button>
          );
        })}
      </div>
      {onNow.length > 0 && <p className="small" style={{ margin: 0 }}><span className="muted">On:</span> {onNow.map((p) => p.title).join(" · ")}</p>}
      {lab.rare && <p className="small muted" style={{ margin: 0 }}>Few matches go this way, so these numbers are rougher than usual.</p>}
    </div>
  );
}

/** Save named scenarios on this device, and reset. */
export function LabShare({ lab, reset = true }: { lab: Lab; reset?: boolean }) {
  const [msg, setMsg] = useState("");
  const flash = (m: string) => { setMsg(m); setTimeout(() => setMsg(""), 2500); };
  const save = () => {
    const name = window.prompt("Name this scenario", `Scenario ${lab.saved.length + 1}`)?.trim();
    if (name) { lab.save(name.slice(0, 40)); flash("Saved on this device"); }
  };
  return (
    <div className="lever lab-share">
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn" onClick={save} disabled={!lab.changed}>Save scenario</button>
        {reset && <button type="button" className="btn ghost" onClick={lab.reset} disabled={!lab.changed}>Reset</button>}
      </div>
      {msg && <span className="small" role="status">{msg}</span>}
      {lab.saved.length > 0 && (
        <div className="lab-saved">
          <span className="small muted">Saved scenarios</span>
          {lab.saved.map((x) => (
            <span key={x.name} className="lab-saved-item">
              <button type="button" className="linkish" onClick={() => lab.setLevers(x.levers)}>{x.name}</button>
              <button type="button" className="iconbtn" aria-label={`Delete ${x.name}`} onClick={() => lab.unsave(x.name)}>✕</button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** How much each change moved the result, each switched off on its own. */
function Why({ lab }: { lab: Lab }) {
  const { why, teams, changed } = lab;
  if (!changed) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <div className="cs-k">What moved it</div>
      {!why ? <p className="small muted" style={{ margin: "6px 0 0" }}>Working it out…</p> : (
        <>
          <div className="lab-why">
            {why.map((w) => {
              const k = w.d >= 0 ? 0 : 1, v = Math.abs(w.d) * 100;
              return (
                <div key={w.label} className="small">
                  <span>{w.label}</span>
                  <span className="lab-why-bar"><i style={{ width: `${Math.min(100, v * 4)}%`, background: COLORS[k] }} /></span>
                  <span>{v < 0.5 ? <span className="muted">no real change</span> : <><b>+{num(v)} pts</b> {teams[k]}</>}</span>
                </div>
              );
            })}
          </div>
          <p className="small muted" style={{ margin: "6px 0 0" }}>Each change switched off on its own, so they don&apos;t add up exactly.</p>
        </>
      )}
    </div>
  );
}

export default function ScenarioLab({ doc }: { doc: MatchDoc }) {
  const lab = useLab(doc);
  if (lab.err) return <p className="notice">{lab.err}</p>;
  if (!lab.ready || !lab.labDoc) return <div className="skeleton card" style={{ minHeight: 320 }} aria-busy="true" />;
  return (
    <>
      <Scoreboard doc={lab.labDoc} foot={<span className="sb-note">Your scenario{lab.busy ? " · updating…" : ""}</span>} />
      <div className="lab-layout">
        <aside className="card grid lab-levers" style={{ gap: 18 }}>
          <div>
            <h3>Match parameters</h3>
          </div>
          <LabPresets lab={lab} />
          <LabLevers lab={lab} />
          <LabShare lab={lab} />
        </aside>

        <div className="grid lab-main" style={{ opacity: lab.busy ? 0.6 : 1, transition: "opacity .2s" }}>
          <div className="card">
            <div className="card-head"><h3>Your scenario</h3></div>
            <LabResult lab={lab} />
          </div>
          <ForecastTabs doc={lab.labDoc} live={false} />
        </div>
      </div>
    </>
  );
}

function Slider({ label, lo, hi, value, min, max, onChange }: { label: string; lo: string; hi: string; value: number; min: number; max: number; onChange: (v: number) => void }) {
  return (
    <div className="lever">
      <label>{label}<span className="mono">{value === 1 || (min === 0 && value === 0) ? "normal" : `${value.toFixed(2)}×`}</span></label>
      <input type="range" min={min} max={max} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />
      <div className="small muted" style={{ display: "flex", justifyContent: "space-between" }}><span>{lo}</span><span>{hi}</span></div>
    </div>
  );
}

function FormEditor({ pack, form, onChange }: { pack: Pack; form: Record<string, number>; onChange: (f: Record<string, number>) => void }) {
  const ids = pack.teams.flatMap((t) => t.players);
  return (
    <div className="lever">
      <label>Player form</label>
      <select value="" onChange={(e) => e.target.value && onChange({ ...form, [e.target.value]: 1.25 })}>
        <option value="">Choose a player…</option>
        {ids.filter((p) => !(p in form)).map((p) => <option key={p} value={p}>{pack.players[p]?.name}</option>)}
      </select>
      {Object.entries(form).map(([p, f]) => (
        <div key={p} style={{ display: "grid", gridTemplateColumns: "1fr 1.4fr auto", gap: 8, alignItems: "center" }}>
          <span className="small">{pack.players[p]?.name}</span>
          <input type="range" min={0.6} max={1.5} step={0.05} value={f} onChange={(e) => onChange({ ...form, [p]: Number(e.target.value) })} aria-label={`${pack.players[p]?.name} form`} />
          <button className="iconbtn" onClick={() => { const { [p]: _, ...rest } = form; onChange(rest); }} aria-label="remove">✕</button>
          <span className="small muted" style={{ gridColumn: "2" }}>{f < 1 ? "out of form" : f > 1 ? "in form" : "normal"} ({f.toFixed(2)}×)</span>
        </div>
      ))}
    </div>
  );
}

function Situation({ levers, set, teams, pack }: { levers: Levers; set: <K extends keyof Levers>(k: K, v: Levers[K]) => void; teams: string[]; pack: Pack }) {
  const bf = levers.battingFirst === "" ? 0 : Number(levers.battingFirst);
  const batting = levers.innings === 1 ? teams[bf] : teams[1 - bf];
  return (
    <div className="lever">
      <label><span><input type="checkbox" checked={levers.useSituation} onChange={(e) => set("useSituation", e.target.checked)} /> Follow a match script</span></label>
      {levers.useSituation && (
        <div className="grid" style={{ gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <span className="small">Innings<select value={levers.innings} onChange={(e) => set("innings", Number(e.target.value) as 1 | 2)}><option value={1}>1st</option><option value={2}>2nd (chase)</option></select></span>
          {levers.innings === 2 && <span className="small">1st-innings total<input type="number" min={0} max={500} value={levers.firstTotal} onChange={(e) => set("firstTotal", Number(e.target.value))} /></span>}
          <span className="small">{batting} runs<input type="number" min={0} max={500} value={levers.runs} onChange={(e) => set("runs", Number(e.target.value))} /></span>
          <span className="small">Wickets down<input type="number" min={0} max={9} value={levers.wkts} onChange={(e) => set("wkts", Math.min(9, Number(e.target.value)))} /></span>
          <span className="small">Overs bowled<input type="number" min={0} max={pack.rules.overs - 1} step={1} value={levers.overs} onChange={(e) => set("overs", Math.min(pack.rules.overs - 1, Number(e.target.value)))} /></span>
        </div>
      )}
    </div>
  );
}

function Delta({ d, pctPts = false }: { d: number; pctPts?: boolean }) {
  const v = pctPts ? d * 100 : d;
  if (Math.abs(v) < 0.5) return <span className="muted">±0</span>;
  return <span className={v > 0 ? "delta-up" : "delta-down"}>{signed(v, 0, pctPts ? " pts" : "")}</span>;
}

function Movers({ now, was }: { now: Summary; was: Summary }) {
  const before = new Map<string, PlayerRow>();
  was.teams.forEach((t) => t.players.forEach((p) => before.set(p.id, p)));
  const rows = now.teams.flatMap((t) => t.players).map((p) => {
    const w = before.get(p.id);
    const runs = p.batting?.runs.mean ?? 0, wk = p.bowling && p.bowling.p_bowls > 0.25 ? p.bowling.wickets.mean ?? 0 : null;
    return { p, runs, wk, dRuns: runs - (w?.batting?.runs.mean ?? 0), dW: (wk ?? 0) - (w?.bowling?.wickets.mean ?? 0) };
  }).sort((a, b) => Math.abs(b.dRuns) + 10 * Math.abs(b.dW) - (Math.abs(a.dRuns) + 10 * Math.abs(a.dW))).slice(0, 6);
  if (!rows.some((r) => Math.abs(r.dRuns) >= 0.5 || Math.abs(r.dW) >= 0.05)) return null;
  return (
    <div style={{ marginTop: 16 }}>
      <div className="cs-k">Biggest movers</div>
      <div className="lab-movers">
        {rows.map(({ p, runs, wk, dRuns, dW }) => (
          <div key={p.id} className="small">
            <span>{p.name}</span>
            <span>{num(runs, 1)} runs <Delta d={dRuns} />{wk !== null && <> · {num(wk, 2)} wkts {Math.abs(dW) >= 0.05 ? <span className={dW > 0 ? "delta-up" : "delta-down"}>{signed(dW, 2)}</span> : null}</>}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
