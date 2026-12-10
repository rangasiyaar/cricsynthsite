# Build beyond the scorecard: the CricSynthesis API film

60 seconds, 9:16, 30 fps, for developers. Rendered on GitHub by `.github/workflows/api-film.yml` (Actions →
"API film" → Run workflow). The finished film lands in `master/` (and as the run's `api-film` artifact).

| Part | Made with | File |
|---|---|---|
| Motion graphics, type, code, interfaces | A canvas page drawn frame by frame (`window.seek(t)`) | `film.html`, `render.cjs` |
| Data and graphics on screen | Real API responses and SVG cards from the API's own code, run on the demo match (made-up teams and players) | `prep.py` → `data.js` |
| Site footage | Real screenshots of /docs/api, /playground, /mcp (dark mode); the docs' example search is shown with the demo player | `assets/site-*.png` |
| 3D shot (27–35 s) | Blender 4.2 (the `bpy` module), Cycles on the CPU, denoised, 8 jobs in parallel | `blender/ball.py` |
| Music and sound design | Composed as code: 120 BPM minimal techno, A minor resolving to A major, every hit on the film's timeline | `audio/music.py` |
| Voice-over | Chatterbox, open-source text-to-speech (an AI voice). Optional `voice_ref` input: speak in the voice of a recording of someone who agreed to it | `audio/voice.py`, `audio/lines.json` |
| Mix and master | Music ducks under the voice; two-pass loudness to about -14 LUFS and -1 dBTP | `audio/mix.py` |

## Claims on screen

All checked against the code on 10 Dec 2026: 56 endpoints (25 analytics, 20 simulation and modelling, 11 graphics);
of those, 40 run for any request, 13 only for published matches and 3 only with the local engine (the film says so);
200 free API and MCP calls a day on API Free (graphics carry a watermark on that plan; the cards shown are clean,
as a paid key returns them); `X-API-Key` header; base URL `https://api.cricsynthesis.in`; MCP at
`https://mcp.cricsynthesis.in`. The example products in scene 8 and the uses in scene 6 are labelled as illustrative.

## Previewing

`python3 -m http.server` in this folder, then open `/film.html`: it plays in real time (the 3D shot falls back to a
flat ball until `3d/` has the Blender frames).
