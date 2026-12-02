"""Soundtrack for "What If?" (30 s, MatchSynth Lab TVC): three fans arguing on the sofa, the Lab's taps and switches, a
restrained music bed from the first tap, the female voiceover, and the end card. Also writes what-if-lips.js (each
line's loudness at 30 fps) so the characters' mouths follow what they say.

  python what-if-audio.py <takes dir> out.wav

The takes dir holds the recorded lines as <name>.wav (vo, f1a, f2a, f3a, f1b, f2b, f3b, f2c, f3c)."""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve, resample_poly

SR, DUR = 48000, 30.0
N = int(SR * DUR); t = np.arange(N) / SR
rng = np.random.default_rng(11)
out = np.zeros((N, 2)); vox = np.zeros((N, 2)); mus = np.zeros((N, 2))

def bp(x, a, b): return sosfilt(butter(2, [a, b], "band", fs=SR, output="sos"), x)
def lp(x, f): return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)
def hp(x, f): return sosfilt(butter(2, f, "high", fs=SR, output="sos"), x)
def shelf_up(x, f, g): return x + (g - 1) * hp(x, f)
def add(buf, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if j <= i: return
    s = sig[: j - i] * gain
    buf[i:j, 0] += s * (1 - max(0, pan)); buf[i:j, 1] += s * (1 + min(0, pan))
def env(a, b, att, rel): return np.clip((t - a) / max(att, 1e-3), 0, 1) * np.clip((b - t) / max(rel, 1e-3), 0, 1)

ir = rng.standard_normal(int(SR * 0.4)) * np.exp(-np.arange(int(SR * 0.4)) / SR * 12); ir[0] = 6; ir /= np.abs(ir).sum() / 4
def room(x, wet=0.18): return (1 - wet) * x + wet * fftconvolve(x, ir)[: len(x)]

def comp(x, thr=0.25, ratio=3.0):
    """gentle compressor on a mono line (RMS follower, 10 ms)"""
    e = np.sqrt(np.convolve(x * x, np.ones(480) / 480, "same")) + 1e-9
    g = np.where(e > thr, (thr + (e - thr) / ratio) / e, 1.0)
    return x * g

def load(name):
    a, sr = sf.read(Path(sys.argv[1]) / f"{name}.wav")
    if a.ndim > 1: a = a.mean(1)
    a = resample_poly(a, SR, sr) if sr != SR else a
    # trim silence at both ends (keep 30 ms of air), soft edges
    e = np.abs(a) > 0.02 * np.abs(a).max(); idx = np.flatnonzero(e)
    a = a[max(0, idx[0] - 1440): idx[-1] + 2400]
    f = np.minimum(1, np.arange(len(a)) / 240); a = a * f * f[::-1]
    return a / (np.abs(a).max() + 1e-9)

LIPS = {"f1": [], "f2": [], "f3": []}
def line(name, who, at, gain, pan, wet=0.16):
    a = load(name)
    a = comp(hp(a, 90)); a = shelf_up(a, 3500, 1.25)
    add(vox, room(a, wet), at, gain, pan)
    # mouth: loudness at 30 fps, normalised to the line's loud parts, smoothed
    hop = SR // 30; k = len(a) // hop
    r = np.array([np.sqrt(np.mean(a[i * hop:(i + 1) * hop] ** 2)) for i in range(k)])
    r = np.clip(r / (np.percentile(r, 90) + 1e-9), 0, 1); r = np.where(r < 0.12, 0, r)
    r = np.convolve(r, [0.25, 0.5, 0.25], "same")
    LIPS[who].append({"at": round(at, 3), "env": [round(float(v), 2) for v in r]})
    return len(a) / SR

# ── the room: tone, the pre-match show on the TV, a fridge-hum warmth ─────────────────────────────────────────────
roomtone = lp(rng.standard_normal(N), 260) * 0.010
out[:, 0] += roomtone; out[:, 1] += np.roll(roomtone, 700)
crowd = bp(rng.standard_normal(N), 300, 2600)
swell = 0.6 + 0.4 * np.abs(np.sin(2 * np.pi * 0.21 * t + 1.3))
tvlev = 0.020 * swell * (env(0, 9.0, 0.6, 0.25) + 0.55 * env(15, 17, 0.1, 0.1) + 0.55 * env(19.2, 21, 0.1, 0.2))
tvs = room(bp(crowd, 250, 4800), 0.3) * tvlev
out[:, 0] += tvs * 0.9; out[:, 1] += np.roll(tvs, 400)
# the phone shots are close: the room drops away (but never to silence)
duck_room = 1 - 0.65 * (env(9, 15, 0.12, 0.12) + env(17, 19.2, 0.12, 0.12)).clip(0, 1)
out *= duck_room[:, None]

# ── the argument ────────────────────────────────────────────────────────────────────────────────────────────────
line("f1a", "f1", 0.85, 0.80, 0.30)
line("f2a", "f2", 2.85, 0.80, 0.00)
line("f3a", "f3", 5.10, 0.85, -0.30)
# everyone at once, cut short by the first tap
for name, who, at, pan in (("f1b", "f1", 7.05, 0.35), ("f2b", "f2", 7.30, 0.0), ("f3b", "f3", 7.55, -0.35)):
    line(name, who, at, 0.62, pan)
cut = np.clip((8.95 - t) / 0.06, 0, 1); vox[:int(9.6 * SR)] *= cut[:int(9.6 * SR), None]
line("f2c", "f2", 15.25, 0.82, 0.0)
line("f3c", "f3", 19.45, 0.90, -0.15)

# ── the Lab: phone up, taps, switches, the bar moving ────────────────────────────────────────────────────────────
def click(f=2400, d=0.018, g=1.0):
    n = int(SR * d); x = rng.standard_normal(n) * np.exp(-np.arange(n) / SR * 260)
    return bp(x, f * 0.6, min(f * 1.8, 20000)) * g
def thock(f=180, d=0.06):
    n = int(SR * d); tt = np.arange(n) / SR
    return np.sin(2 * np.pi * f * tt * (1 - tt * 3)) * np.exp(-tt * 70)
def air(d=0.45, a=400, b=3000):
    n = int(SR * d); x = bp(rng.standard_normal(n), a, b)
    w = np.sin(np.linspace(0, np.pi, n)) ** 2
    return x * w
for t0 in (9.0, 13.0, 17.0):
    add(out, air(0.38, 600, 4500), t0 - 0.05, 0.06)           # phone comes up
    add(out, click(3000, 0.012), t0 + 0.97, 0.40); add(out, thock(150), t0 + 0.97, 0.20)   # tap
    add(out, click(4200, 0.010), t0 + 1.06, 0.22, 0.1)          # the switch lands
    add(out, air(1.1, 200, 1400), t0 + 1.12, 0.035)             # the bar sliding
# the hero: three presets click in, then the replay runs
for i in range(3): add(out, click(3600, 0.010), 21.2 + i * 0.25, 0.16, -0.2 + 0.2 * i)
add(out, air(1.6, 300, 2200), 22.2, 0.03)
for i in range(4): add(out, click(2800, 0.008), 23.6 + i * 0.35, 0.10)

# ── music: from the first tap, a muted pluck figure over a warm pad; lifts at the hero, resolves on the end card ──
def pluck(f, d=1.4, bright=0.5):
    """Karplus-Strong string, muted"""
    n = int(SR * d); p = int(SR / f); buf = rng.uniform(-1, 1, p) * 0.5; y = np.zeros(n)
    for i in range(n):
        y[i] = buf[i % p]; buf[i % p] = (buf[i % p] + buf[(i + 1) % p]) * 0.5 * (0.994 - 0.004 * (1 - bright))
    return lp(y, 2600 + 2400 * bright) * np.exp(-np.arange(n) / SR * 2.2)
def pad(freqs, d, g=1.0):
    n = int(SR * d); tt = np.arange(n) / SR; x = np.zeros(n)
    for f in freqs:
        for det in (-0.12, 0.0, 0.11):
            ph = rng.random() * 2 * np.pi
            x += np.sin(2 * np.pi * f * (1 + det / 100) * tt + ph) + 0.25 * np.sin(4 * np.pi * f * (1 + det / 100) * tt + ph)
    x = lp(x, 1400) / (len(freqs) * 3)
    w = np.minimum(1, tt / 0.8) * np.minimum(1, (d - tt) / 0.9)
    return x * w * g
NOTE = lambda m: 440 * 2 ** ((m - 69) / 12)
BPM = 96; beat = 60 / BPM; bar = 4 * beat
# D minor → B♭ → F → C, then F at the end card
CH = [[50, 57, 62, 65], [46, 53, 58, 62], [41, 53, 57, 60], [48, 55, 60, 64]]
start = 9.0; i = 0; tb = start
while tb < 27.0:
    ch = CH[i % 4]; lift = 1.0 if tb < 21 else 1.35
    add(mus, pad([NOTE(m) for m in ch[1:]], bar + 0.6, 0.050 * lift), tb)
    add(mus, pad([NOTE(ch[0] - 12)], bar + 0.4, 0.060 * lift), tb)
    fig = [ch[1] + 12, ch[2] + 12, ch[3] + 12, ch[2] + 12] * 2
    for k, m in enumerate(fig):
        if tb + k * beat / 2 >= 27.0: break
        add(mus, pluck(NOTE(m), 1.1, 0.35 + 0.25 * (tb >= 21)), tb + k * beat / 2, 0.075 * lift * (0.85 if k % 2 else 1.0), 0.25 if k % 2 else -0.25)
    tb += bar; i += 1
# end card: the tonic, held and let ring
add(mus, pad([NOTE(m) for m in (53, 57, 60, 65)], 3.2, 0.07), 27.0)
add(mus, pad([NOTE(41 - 12 + 12)], 3.2, 0.07), 27.0)
for k, m in enumerate((65, 69, 72, 77)): add(mus, pluck(NOTE(m + 12), 2.6, 0.5), 27.02 + k * 0.06, 0.06)
mus *= env(9.0, 30, 1.2, 0.9)[:, None]

# ── voiceover: dry, close, broadcast-style ───────────────────────────────────────────────────────────────────────
vo = load("vo"); vo = comp(hp(vo, 80), 0.22, 3.5); vo = shelf_up(vo, 4000, 1.3)
VO_AT = 21.2
add(vox, vo, VO_AT, 0.95)
vo_on = np.zeros(N); i0 = int(VO_AT * SR); vo_on[i0:i0 + len(vo)] = 1
vo_env = np.convolve(vo_on, np.ones(int(SR * 0.25)) / int(SR * 0.25), "same")
mus *= 2.0 * (1 - 0.6 * vo_env)[:, None]                         # music sits under the voice

mix = out + vox + mus
mix *= np.clip((30 - t) / 0.6, 0, 1)[:, None]
pk = np.abs(mix).max(); mix = mix / pk * 0.89
sf.write(sys.argv[2], mix.astype(np.float32), SR)
Path(__file__).with_name("what-if-lips.js").write_text("window.LIPS=" + json.dumps(LIPS, separators=(",", ":")) + ";\n")
print("vo ends at", round(VO_AT + len(vo) / SR, 2))
