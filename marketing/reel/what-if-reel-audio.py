"""Soundtrack for the "What If?" reel (25.6 s, vertical): the argument over a tense pulse and a build, the drop on the
first tap, a 124 BPM groove (kick, claps, hats, bass, plucks) with a hit on every tap, the energetic female voiceover
over the payoff, and a final hit on the end card. Also writes what-if-reel-lips.js: each line's loudness at 30 fps
(mouths) and the burned-in captions with their timing. Timings match what-if-reel.html.

  python what-if-reel-audio.py <takes dir> out.wav

The takes dir holds the recorded lines as <name>.wav (vo, f1a, f2a, f3a, f1b, f2b, f3b, f2c, f3c)."""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly

SR = 48000
B = 60 / 124; DROP = 7.0
P1, P2, R2, P3, R3, HERO, END = DROP, DROP + 5 * B, DROP + 10 * B, DROP + 14 * B, DROP + 19 * B, DROP + 22 * B, DROP + 31 * B
TAPS = [P1 + B, P2 + B, P3 + B]
DUR = 25.6
N = int(SR * DUR); t = np.arange(N) / SR
rng = np.random.default_rng(23)
fx = np.zeros((N, 2)); vox = np.zeros((N, 2)); drums = np.zeros((N, 2)); mus = np.zeros((N, 2))

def bp(x, a, b): return sosfilt(butter(2, [a, b], "band", fs=SR, output="sos"), x)
def lp(x, f): return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)
def hp(x, f): return sosfilt(butter(2, f, "high", fs=SR, output="sos"), x)
def shelf_up(x, f, g): return x + (g - 1) * hp(x, f)
def add(buf, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if j <= i or i < 0: return
    s = sig[: j - i] * gain
    buf[i:j, 0] += s * (1 - max(0, pan)); buf[i:j, 1] += s * (1 + min(0, pan))
def env(a, b, att, rel): return np.clip((t - a) / max(att, 1e-3), 0, 1) * np.clip((b - t) / max(rel, 1e-3), 0, 1)
def follow(on, win):  # smoothed 0..1 gate
    k = int(SR * win); return np.convolve(on, np.ones(k) / k, "same")

ir = rng.standard_normal(int(SR * 0.35)) * np.exp(-np.arange(int(SR * 0.35)) / SR * 14); ir[0] = 6; ir /= np.abs(ir).sum() / 4
def room(x, wet=0.12): return (1 - wet) * x + wet * fftconvolve(x, ir)[: len(x)]
def comp(x, thr=0.22, ratio=4.0):
    e = np.sqrt(np.convolve(x * x, np.ones(480) / 480, "same")) + 1e-9
    return x * np.where(e > thr, (thr + (e - thr) / ratio) / e, 1.0)
def raw(name):
    a, sr = sf.read(Path(sys.argv[1]) / f"{name}.wav")
    if a.ndim > 1: a = a.mean(1)
    return resample_poly(a, SR, sr) if sr != SR else a
def trim(a, pre=960):
    e = np.abs(a) > 0.02 * np.abs(a).max(); idx = np.flatnonzero(e)
    a = a[max(0, idx[0] - pre): idx[-1] + 2400]
    f = np.minimum(1, np.arange(len(a)) / 240); a = a * f * f[::-1]
    return a / (np.abs(a).max() + 1e-9)
def load(name): return trim(raw(name))

LIPS = {"f1": [], "f2": [], "f3": []}; CAPS = []; vo_on = np.zeros(N)
def line(name, who, at, gain, pan, cap=None, hi=0, key=None, chat=False, maxlen=None):
    a = load(name)
    if maxlen: a = a[: int(maxlen * SR)]; a[-480:] *= np.linspace(1, 0, 480)
    a = shelf_up(comp(hp(a, 100)), 3000, 1.35)
    add(vox, room(a), at, gain, pan)
    i = int(at * SR); vo_on[i:i + len(a)] = 1
    hop = SR // 30; k = len(a) // hop
    r = np.array([np.sqrt(np.mean(a[j * hop:(j + 1) * hop] ** 2)) for j in range(k)])
    r = np.clip(r / (np.percentile(r, 90) + 1e-9), 0, 1); r = np.where(r < 0.12, 0, r)
    r = np.convolve(r, [0.25, 0.5, 0.25], "same")
    LIPS[who].append({"at": round(at, 3), "env": [round(float(v), 2) for v in r]})
    if cap:
        c = {"who": key or who, "at": round(at, 3), "dur": round(len(a) / SR, 3), "text": cap, "hi": hi}
        if chat: c["chat"] = 1
        CAPS.append(c)
    return len(a) / SR

# ── dialogue ────────────────────────────────────────────────────────────────────────────────────────────────────
line("f1a", "f1", 0.20, 0.95, 0.0, "WHAT IF THE DEW COMES IN?", 3, maxlen=1.7)
line("f2a", "f2", 2.05, 0.95, 0.0, "WHAT IF OUR MAIN BOWLER'S OUT?", 4, maxlen=1.95)
line("f3a", "f3", 4.12, 1.00, 0.0, "EASY. WE CHASE!", 2, maxlen=1.45)
line("f1b", "f1", 5.65, 0.75, 0.35, "NO, NO, NO, LISTEN!", 3, chat=True)
line("f2b", "f2", 5.85, 0.75, 0.0, "THAT IS NOT HOW IT WORKS!", 2, chat=True)
line("f3b", "f3", 6.15, 0.75, -0.35, "TRUST ME, TRUST ME!", 0, chat=True)
cut = np.clip((6.97 - t) / 0.03, 0, 1); vox[: int(7.5 * SR)] *= cut[: int(7.5 * SR), None]
line("f2c", "f2", R2 + 0.08, 0.95, 0.0, "SEE? THAT'S THE GAME.", 3, key="f2c")
line("f3c", "f3", R3 + 0.08, 1.00, 0.0, "TOLD YOU!", 1, key="f3c")

# voiceover: close, bright, a touch of drive
# split before "MatchSynth Lab" (the quietest 10 ms near VO_SPLIT s in the take) so the brand lands on the end card
VO_SPLIT = float(sys.argv[3]) if len(sys.argv) > 3 else 4.17
r = raw("vo"); w = int(0.01 * SR); lo, hi = int((VO_SPLIT - 0.15) * SR), int((VO_SPLIT + 0.12) * SR)
cut_at = lo + w * int(np.argmin([np.sum(r[i:i + w] ** 2) for i in range(lo, hi, w)]))
for part, at, pre in ((r[:cut_at], HERO + 0.1, 960), (r[cut_at:], END + 0.32, 4800)):
    v = trim(part, pre); v = shelf_up(comp(hp(v, 85), 0.2, 4.5), 3500, 1.4); v = np.tanh(v * 1.3) / np.tanh(1.3)
    add(vox, v, at, 1.0); vo_on[int(at * SR): int(at * SR) + len(v)] = 1
    print("vo part", round(at, 2), "→", round(at + len(v) / SR, 2))

# ── instruments ─────────────────────────────────────────────────────────────────────────────────────────────────
def kick(g=1.0, d=0.32):
    n = int(SR * d); tt = np.arange(n) / SR
    f = 45 + 115 * np.exp(-tt * 28); ph = 2 * np.pi * np.cumsum(f) / SR
    x = np.sin(ph) * np.exp(-tt * 9) + 0.25 * bp(rng.standard_normal(n), 1500, 6000) * np.exp(-tt * 200)
    return np.tanh(x * 1.6) * g
def clap(g=1.0):
    n = int(SR * 0.22); x = np.zeros(n); nz = bp(rng.standard_normal(n), 900, 6000)
    for o in (0, 0.009, 0.018):
        i = int(o * SR); e = np.exp(-np.arange(n - i) / SR * (60 if o < 0.018 else 18)); x[i:] += nz[: n - i] * e
    tt = np.arange(n) / SR; x += 0.4 * np.sin(2 * np.pi * 190 * tt) * np.exp(-tt * 40)
    return x * 0.6 * g
def hat(open_=False, g=1.0):
    n = int(SR * (0.16 if open_ else 0.04)); x = hp(rng.standard_normal(n), 7500)
    return x * np.exp(-np.arange(n) / SR * (18 if open_ else 90)) * 0.35 * g
def pluck(f, d=0.6, bright=0.7):
    n = int(SR * d); p = int(SR / f); buf = rng.uniform(-1, 1, p) * 0.5; y = np.zeros(n)
    for i in range(n):
        y[i] = buf[i % p]; buf[i % p] = (buf[i % p] + buf[(i + 1) % p]) * 0.5 * 0.996
    return lp(y, 3000 + 4000 * bright) * np.exp(-np.arange(n) / SR * 3)
def saw(f, d):
    n = int(SR * d); tt = np.arange(n) / SR; x = np.zeros(n)
    for det in (-0.08, 0.08):
        ph = (tt * f * (1 + det / 100) + rng.random()) % 1; x += 2 * ph - 1
    return x / 2
def pad(fs, d, cutoff=1600):
    x = sum(saw(f, d) for f in fs) / len(fs); tt = np.arange(len(x)) / SR
    return lp(x, cutoff) * np.minimum(1, tt / 0.05) * np.minimum(1, (d - tt) / 0.15)
def noise_rise(d, a=300, b=9000):
    n = int(SR * d); x = rng.standard_normal(n); out = np.zeros(n); seg = n // 24
    for k in range(24):
        f0 = a * (b / a) ** (k / 24); s = x[k * seg:(k + 1) * seg]
        out[k * seg:(k + 1) * seg] = bp(s, f0, min(f0 * 1.8, 20000))
    return out * np.linspace(0.05, 1, n) ** 2
def boom(g=1.0):
    n = int(SR * 1.4); tt = np.arange(n) / SR
    return (np.sin(2 * np.pi * (38 + 30 * np.exp(-tt * 6)) * tt) * np.exp(-tt * 2.5) + 0.3 * lp(rng.standard_normal(n), 800) * np.exp(-tt * 5)) * g
def crash(g=1.0):
    n = int(SR * 1.6); return hp(rng.standard_normal(n), 4000) * np.exp(-np.arange(n) / SR * 2.6) * 0.3 * g
def whoosh(d=0.3, g=1.0):
    n = int(SR * d); x = bp(rng.standard_normal(n), 500, 5000); return x * np.sin(np.linspace(0, np.pi, n)) ** 3 * g

NOTE = lambda m: 440 * 2 ** ((m - 69) / 12)
CH = [[50, 57, 62, 65], [46, 53, 58, 62], [41, 53, 57, 60], [48, 55, 60, 64]]   # Dm  B♭  F  C

# ── before the drop: a muffled pulse, a held low note, the build ────────────────────────────────────────────────
k0 = kick(0.55); k0 = lp(k0, 300)
tb = 0.0
while tb < DROP - 0.01:
    add(drums, k0, tb, 1.0); tb += B
add(mus, lp(saw(NOTE(38), DROP), 220) * np.minimum(1, np.arange(int(SR * DROP)) / SR / 1.5), 0, 0.22)
add(fx, noise_rise(1.35), DROP - 1.35, 0.20)
n_roll = 16
for i in range(n_roll):                              # snare roll speeding into the drop
    at = DROP - 1.2 + 1.2 * (1 - (1 - i / n_roll) ** 1.6)
    add(drums, clap(0.25 + 0.6 * i / n_roll), at, 0.9)
add(mus, pad([NOTE(m) for m in (62, 65, 69)], 1.3, 900) * np.linspace(0, 1, int(SR * 1.3)) ** 2, DROP - 1.3, 0.10)

# ── the drop and the groove ─────────────────────────────────────────────────────────────────────────────────────
add(fx, boom(1.0), DROP, 0.55); add(drums, crash(1.0), DROP, 0.8)
bar = 4 * B; i = 0; tb = DROP
while tb < END - 0.01:
    ch = CH[i % 4]; hero_lift = tb >= HERO - 0.01
    for q in range(4):
        at = tb + q * B
        if at >= END: break
        add(drums, kick(1.0), at, 0.95)
        if q in (1, 3): add(drums, clap(1.0), at, 0.75)
        add(drums, hat(False), at, 0.5, 0.3); add(drums, hat(True), at + B / 2, 0.45, -0.3)
        if hero_lift: add(drums, hat(False, 0.7), at + B / 4, 0.4, 0.2); add(drums, hat(False, 0.7), at + 3 * B / 4, 0.4, -0.2)
        # bass on the off-beat 8ths, ducked by the kick
        bs = lp(saw(NOTE(ch[0] - 12), B / 2 * 0.9), 500) * np.exp(-np.arange(int(SR * B / 2 * 0.9)) / SR * 4)
        add(mus, bs, at + B / 2, 0.55)
        # pluck figure in 8ths
        for h, m in enumerate((ch[1] + 12, ch[3] + 12)):
            add(mus, pluck(NOTE(m), 0.5, 0.8 if hero_lift else 0.6), at + h * B / 2, 0.11, -0.3 if h else 0.3)
    add(mus, pad([NOTE(m) for m in ch[1:]], bar, 2200 if hero_lift else 1500), tb, 0.10)
    tb += bar; i += 1

# hits: every tap is an impact; cuts get a whoosh
for tp in TAPS:
    add(fx, boom(0.6), tp, 0.45); add(drums, crash(0.6), tp, 0.5)
    n = int(SR * 0.012); add(fx, bp(rng.standard_normal(n), 2000, 7000) * np.exp(-np.arange(n) / SR * 300), tp, 0.5)
    add(mus, pad([NOTE(m) for m in (62, 65, 69, 74)], 0.45, 3000) * np.exp(-np.arange(int(SR * 0.45)) / SR * 6), tp, 0.22)
for ct in (1.95, 4.05, 5.6, P2, R2, P3, R3, HERO):
    add(fx, whoosh(0.28, 1.0), ct - 0.16, 0.16)
# into the end card: a short build, then the final hit and the chord left ringing
add(fx, noise_rise(0.95), END - 0.95, 0.16)
add(fx, boom(1.0), END, 0.5); add(drums, crash(1.0), END, 0.6); add(drums, kick(1.2), END, 1.0)
fin = pad([NOTE(m) for m in (53, 57, 60, 65, 69)], DUR - END, 2600) * np.exp(-np.arange(int(SR * (DUR - END))) / SR * 0.8)
add(mus, fin, END, 0.13)
for k, m in enumerate((65, 69, 72, 77)): add(mus, pluck(NOTE(m + 12), 2.0, 0.9), END + k * 0.05, 0.07)

# ── mix: music under the voices, everything glued ───────────────────────────────────────────────────────────────
g_v = follow(vo_on, 0.12)
bed = drums * (1 - 0.30 * g_v)[:, None] + mus * (1 - 0.6 * g_v)[:, None]
mix = bed + fx * (1 - 0.6 * g_v)[:, None] + vox * 1.15
mix = np.tanh(mix * 1.2) / np.tanh(1.2)
mix *= np.clip((DUR - t) / 0.5, 0, 1)[:, None]
mix = mix / np.abs(mix).max() * 0.92
sf.write(sys.argv[2], mix.astype(np.float32), SR)
Path(__file__).with_name("what-if-reel-lips.js").write_text(
    "window.LIPS=" + json.dumps(LIPS, separators=(",", ":")) + ";\nwindow.CAPS=" + json.dumps(CAPS, separators=(",", ":")) + ";\n")
print("hero", round(HERO, 2), "end card", round(END, 2))
