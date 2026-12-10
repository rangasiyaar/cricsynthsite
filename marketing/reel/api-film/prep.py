"""Real API responses and graphics for the film, from app/data-static/api-examples.json (the API's own code run on
the demo match: made-up players and teams). Writes data.js. python3 prep.py"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
ex = json.loads((ROOT / "app/data-static/api-examples.json").read_text())["examples"]
ref = json.loads((ROOT / "app/data-static/api-reference.json").read_text())


def resp(key):
    return ex[key]["response"]


m = resp("get-v1-matches")["matches"][0]
phases = resp("get-v1-players-pid-phases")
matchup = resp("get-v1-matchups")
venue = resp("get-v1-venues-vid")
proj = resp("post-v1-innings-projection")
live = resp("get-v1-matches-match_id-win-probability")

cats = {}
hosted = {}
for e in ref["endpoints"]:
    cats[e["category"]] = cats.get(e["category"], 0) + 1
    hosted[e["hosted"]] = hosted.get(e["hosted"], 0) + 1

svgs = {k.removeprefix("get-v1-graphics-").removesuffix("-svg"): v["response"]
        for k, v in ex.items() if k.startswith("get-v1-graphics")}

data = {
    "counts": {"total": len(ref["endpoints"]), **cats, "hosted": hosted},
    "matches": {"path": "/v1/matches", "row": {k: m[k] for k in ("id", "title", "format", "win", "projected", "headline")}},
    "phases": {"path": "/v1/players/P4-3/phases", "player": phases["player"]["id"],
               "sr": {p: phases["batting"][p]["strike_rate"] for p in ("powerplay", "middle", "death")},
               "boundary": {p: phases["batting"][p]["boundary_pct"] for p in ("powerplay", "middle", "death")}},
    "matchup": {"path": "/v1/matchups?batter=P4-3&bowler=S1-8", "per_ball": matchup["per_ball"],
                "matchup": matchup["matchup"], "average": matchup["average_pairing"], "edge": matchup["edge"]},
    "venue": {"path": "/v1/venues/premier-oval", "name": venue["venue"]["name"], "character": venue["character"],
              "rpo": {p: venue["by_phase"][p]["runs_per_over"] for p in ("powerplay", "middle", "death")}},
    "projection": {"path": "/v1/innings/projection", "from": proj["from"], "q": proj["final_total"]["q"],
                   "p_at_least": proj["p_at_least"], "simulations": proj["simulations"]},
    "live": {"path": "/v1/matches/m1/win-probability?runs=54&wickets=1&overs=6", "win": live["win"],
             "state": live["state"], "q": live["projected_total"]["q"]},
    "svgs": svgs,
}
out = Path(__file__).with_name("data.js")
out.write_text("window.FILM_DATA = " + json.dumps(data, separators=(",", ":")) + ";\n")
print("wrote", out, f"{out.stat().st_size // 1024} KB;", data["counts"])
