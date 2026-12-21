"""Bowling check: who bowls, and the fantasy points that follow, with listed roles as a limit (live) or a hint.

Live forecasts take a fixture's listed bowlers and all-rounders as the whole attack: only they may bowl, each with a
bonus. The engine's role-hint setting (simulate.ROLE_HINT) lets anyone bowl and keeps the bonus only for listed players
with little record. This re-runs finished matches both ways and sets each against its scorecard, by listed role:
expected v real overs, how often a player bowls an over or more, expected v real fantasy points, and how much of the
best possible XI the single pick captured.

    python -m cricsim.bowling_check --model data/models/latest --coverage-dir data/coverage \
        --fixtures cricsim/fixtures --results cricsim/results --out report.md

Coverage files come from cricsim.resolve, one per fixture (data/coverage/<id>.json). The model may have seen some of
these matches (both settings share that), so the comparison between the two is what counts.
"""
from __future__ import annotations

import json
from collections import defaultdict
from pathlib import Path

import click
import numpy as np

from cricsim.engine.io import spec_from_dict
from cricsim.engine.model import Model
from cricsim.engine.simulate import simulate
from cricsim.fantasy import fantasy_picks, pick_xi, scorecard_points, team_points

SETTINGS = {"listed roles limit the attack (live)": False, "listed roles as a hint": True}
ROLES = ("BAT", "WK", "AR", "BOWL")


def _overs(o) -> float:
    s = str(o or 0)
    if "." in s:
        a, b = s.split(".")
        return int(a or 0) + int(b or 0) / 6
    return float(s)


def _matcher(names: dict[str, str]):
    """Scorecard name -> player id: exact, else a unique surname."""
    def pid(name: str) -> str | None:
        if name in names:
            return names[name]
        last = [n for n in names if n.split()[-1] == name.split()[-1]]
        return names[last[0]] if len(last) == 1 else None
    return pid


def real_overs(card: dict, pid) -> dict[str, float]:
    out: dict[str, float] = {}
    for inn in card.get("innings") or []:
        for b in inn.get("bowling") or []:
            p = pid(b.get("name", ""))
            if p:
                out[p] = out.get(p, 0.0) + _overs(b.get("overs"))
    return out


def sim_overs(sims) -> tuple[dict[str, float], dict[str, float]]:
    """Expected overs per player, and the share of simulations in which he bowls an over or more."""
    parts: dict[str, list[np.ndarray]] = defaultdict(list)
    for part in sims.parts:                           # each part: its own simulations, both innings
        for lg in part.innings:
            for k, p in enumerate(lg.bowlers):
                parts[p].append(lg.bowl_balls[:, k].astype(np.float64))
    balls = {p: np.concatenate(v) for p, v in parts.items()}
    return ({p: float(b.mean() / 6) for p, b in balls.items()}, {p: float((b >= 6).mean()) for p, b in balls.items()})


def one_match(model: Model, cov: dict, fixture: dict, card: dict, n: int) -> dict | None:
    spec, scenario = spec_from_dict(cov)
    if not any(getattr(t, "bowlers_hint", False) for t in spec.teams):
        return None                                   # no team's attack came from roles: nothing to compare
    names = {nm: pid for ft, ct in zip(fixture["teams"], cov["teams"]) for nm, pid in zip(ft["players"], ct["players"])}
    roles = {pid: str(r).upper() for ft, ct in zip(fixture["teams"], cov["teams"])
             for pid, r in zip(ct["players"], ft.get("roles") or []) if r}
    pid = _matcher(names)
    od = spec.format == "OD"
    real_pts = scorecard_points(card, pid, roles, list(names.values()), od=od)
    ov = real_overs(card, pid)
    base = dict(model.meta.get("sim") or {})
    out = {"format": spec.format, "settings": {}}
    try:
        for label, hint in SETTINGS.items():
            model.meta["sim"] = {**base, "role_hint": hint}
            sims = simulate(model, spec, n=n, scenario=scenario, seed=0)
            exp_ov, p_bowl = sim_overs(sims)
            f = fantasy_picks(model, sims, roles or None, form=cov.get("form"))
            team_of = {p: r["team"] for p, r in f["players"].items()}
            use = roles if any(r == "WK" for r in roles.values()) else None
            best = team_points(*pick_xi(real_pts, team_of, use), real_pts)
            one = f["single"]
            ours = team_points(one["players"], one["captain"], one["vice_captain"], real_pts)
            out["settings"][label] = {
                "rows": [{"role": roles.get(p, "?"), "exp_overs": exp_ov.get(p, 0.0), "p_bowl": p_bowl.get(p, 0.0),
                          "real_overs": ov.get(p, 0.0), "exp_pts": r["expected"], "real_pts": real_pts.get(p, 0.0)}
                         for p, r in f["players"].items() if p in real_pts],
                "share": ours / best if best else None}
    finally:
        model.meta["sim"] = base
    return out


def _mean(xs: list[dict], key: str) -> float:
    return float(np.mean([x[key] for x in xs]))


def report(results: list[dict]) -> str:
    L = ["# Bowling check: listed roles as a limit v a hint", "",
         f"{len(results)} finished matches where a team's attack came from listed roles; each simulated both ways.", ""]
    for fam in ("T20", "OD"):
        rs = [r for r in results if (r["format"] == "OD") == (fam == "OD")]
        if not rs:
            continue
        head = ("| Setting | Role | Players | Overs: expected / real | Bowls 1+ over: expected / real | "
                "Fantasy points: expected / real | Points error (mean abs) |")
        L += [f"## {fam} ({len(rs)} matches)", "", head, "|---|---|---:|---|---|---|---:|"]
        for label in SETTINGS:
            by = defaultdict(list)
            for r in rs:
                for row in r["settings"][label]["rows"]:
                    by[row["role"]].append(row)
            for role in ROLES:
                xs = by.get(role) or []
                if not xs:
                    continue
                real_bowl = float(np.mean([x["real_overs"] >= 1 for x in xs]))
                mae = float(np.mean([abs(x["exp_pts"] - x["real_pts"]) for x in xs]))
                L.append(f"| {label} | {role} | {len(xs)} | {_mean(xs, 'exp_overs'):.2f} / {_mean(xs, 'real_overs'):.2f} | "
                         f"{_mean(xs, 'p_bowl'):.0%} / {real_bowl:.0%} | {_mean(xs, 'exp_pts'):.1f} / {_mean(xs, 'real_pts'):.1f} | {mae:.1f} |")
        L += ["", "| Setting | Single XI: share of the best possible XI (mean) |", "|---|---:|"]
        for label in SETTINGS:
            sh = [r["settings"][label]["share"] for r in rs if r["settings"][label]["share"] is not None]
            L.append(f"| {label} | {np.mean(sh):.1%} |")
        L.append("")
    return "\n".join(L)


@click.command()
@click.option("--model", "model_dir", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--coverage-dir", type=click.Path(exists=True, path_type=Path), required=True)
@click.option("--fixtures", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/fixtures"))
@click.option("--results", type=click.Path(exists=True, path_type=Path), default=Path("cricsim/results"))
@click.option("--n", default=2000)
@click.option("--out", type=click.Path(path_type=Path), default=None)
def main(model_dir: Path, coverage_dir: Path, fixtures: Path, results: Path, n: int, out: Path | None) -> None:
    model = Model.load(model_dir)
    done = []
    for cf in sorted(coverage_dir.glob("*.json")):
        fx, rc = fixtures / cf.name, results / cf.name
        if not fx.exists() or not rc.exists():
            continue
        card = json.loads(rc.read_text())
        if not card.get("innings"):
            continue
        try:
            r = one_match(model, json.loads(cf.read_text()), json.loads(fx.read_text()), card, n)
        except Exception as e:  # noqa: BLE001 — one odd fixture must not sink the check
            click.echo(f"skip {cf.stem}: {type(e).__name__}: {e}", err=True)
            continue
        if r:
            done.append(r)
    md = report(done)
    if out:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(md + "\n")
    click.echo(md)


if __name__ == "__main__":
    main()
