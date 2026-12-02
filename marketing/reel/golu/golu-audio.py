"""Soundtrack for the "Golu" reel (49.4 s): the phone buzzing on Golu's chest (the rhythm of the open), a chat pop for
every message, dead silence for "ruko.", a temp desi-trap loop (dholak, 808, claps, a plucked hook) that drops on the
first Lab tap, a cheer under the chat explosion, the music ducked for Golu's line, one hit on the end card.
Timings match golu.html. The music is a temp track: swap in a licensed one (e.g. Meta Sound Collection) for paid use.

  python golu-audio.py out.wav [vo-open.wav vo-cta.wav]   (the two voiceover lines, ElevenLabs)"""
import sys
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
CTA_EXTRA = 6.4          # the end card holds 9.4 s for the voiceover
DUR = 39.0 + CTA_EXTRA
N = int(SR * DUR); t = np.arange(N) / SR
rng = np.random.default_rng(5)
sfx = np.zeros((N, 2)); mus = np.zeros((N, 2))

def bp(x, a, b): return sosfilt(butter(2, [a, b], "band", fs=SR, output="sos"), x)
def lp(x, f): return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)
def hp(x, f): return sosfilt(butter(2, f, "high", fs=SR, output="sos"), x)
def add(buf, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR); j = min(N, i + len(sig))
    if j <= i or i < 0: return
    s = sig[: j - i] * gain
    buf[i:j, 0] += s * (1 - max(0, pan)); buf[i:j, 1] += s * (1 + min(0, pan))
def env(a, b, att, rel): return np.clip((t - a) / max(att, 1e-3), 0, 1) * np.clip((b - t) / max(rel, 1e-3), 0, 1)
def tt(d): return np.arange(int(SR * d)) / SR

# ── sound effects ───────────────────────────────────────────────────────────────────────────────────────────────
def buzz(d=0.2):  # a phone vibrating against a body: low rattle, muffled
    x = np.sin(2 * np.pi * 165 * tt(d)) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 33 * tt(d))))
    x += 0.25 * bp(rng.standard_normal(len(x)), 150, 900)
    e = np.minimum(1, tt(d) / 0.01) * np.minimum(1, (d - tt(d)) / 0.02)
    return lp(x * e, 1200)
def pop(f=1100, g=1.0):  # incoming message
    d = tt(0.07); x = np.sin(2 * np.pi * (f * (1 - 1.8 * d)) * d) * np.exp(-d * 55)
    return (x + 0.15 * hp(rng.standard_normal(len(d)), 3000) * np.exp(-d * 400)) * g
def send():  # outgoing: a short upward swish and a tick
    d = tt(0.16); f = 500 + 2600 * d / 0.16
    x = bp(rng.standard_normal(len(d)), 900, 5000) * np.sin(np.pi * d / 0.16) ** 2 * 0.5
    return x + 0.6 * np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-d * 30) * 0.4
def tick():
    d = tt(0.02); return bp(rng.standard_normal(len(d)), 2500, 8000) * np.exp(-d * 300)
def thud(g=1.0):
    d = tt(0.5); return (np.sin(2 * np.pi * (55 + 60 * np.exp(-d * 18)) * d) * np.exp(-d * 7)) * g
def riser(d, a=300, b=6000):
    x = rng.standard_normal(int(SR * d)); out = np.zeros_like(x); seg = len(x) // 20
    for k in range(20):
        f0 = a * (b / a) ** (k / 20); out[k * seg:(k + 1) * seg] = bp(x[k * seg:(k + 1) * seg], f0, min(f0 * 1.7, 20000))
    return out * np.linspace(0.05, 1, len(x)) ** 2
def cheer(d=2.6):  # a small crowd of friends cheering: shaped noise with formant-ish bands
    n = rng.standard_normal(int(SR * d))
    x = sum(bp(n, f, f * 1.25) * (0.6 + 0.4 * np.sin(2 * np.pi * r * tt(d) + p)) for f, r, p in ((500, 3.1, 0), (900, 4.3, 1), (1500, 5.2, 2), (2400, 3.7, 3)))
    return x * np.minimum(1, tt(d) / 0.12) * np.exp(-tt(d) * 0.9)

roomtone = lp(rng.standard_normal(N), 250) * 0.008
sfx[:, 0] += roomtone; sfx[:, 1] += np.roll(roomtone, 600)
# the open: buzzing in a rhythm (it sets the tempo), softer under the chat
x = 0.0
while x < 8.5:
    add(sfx, buzz(0.2), x, 0.55 if x < 2.6 else 0.2); add(sfx, buzz(0.12), x + 0.3, 0.45 if x < 2.6 else 0.16); x += 1.0
# chat pops at every message (golu.html's thread)
MSG = [2.70, 3.30, 3.90, 4.50, 5.05, 5.60, 6.05, 6.35, 6.60, 6.85, 7.05, 7.25, 7.45, 7.60, 7.75, 7.90, 8.05, 8.20, 8.35, 8.45, 8.52,
       24.40, 24.95, 25.50, 26.00, 26.50, 26.90, 27.20, 31.10]
for i, m in enumerate(MSG): add(sfx, pop(1000 + 160 * (i % 3), 0.5), m, pan=0.15 * ((i % 3) - 1))
for m in (8.75, 23.50, 27.50, 28.30, 31.90): add(sfx, send(), m, 0.5)
for i, m in enumerate((29.30, 29.80, 30.30)): add(sfx, pop(1000 + 160 * i, 0.5), m)
for i, m in enumerate((0.10, 0.50, 0.88, 1.22, 1.52, 1.78, 2.00, 2.20, 2.38)): add(sfx, pop(1500 + 120 * (i % 2), 0.35), m)   # lock-screen pings
# "ruko.": everything cuts out at 6.0 except a breath of room tone
cut = np.ones(N); cut[int(8.6 * SR): int(9.4 * SR)] = 0.0
sfx *= np.maximum(cut, 0.35)[:, None]
# the Lab: taps on the beat, a lift as each result lands, a hit on the fantasy team
TAPS = [9.85 + 2 * k for k in range(6)]; RES = [10.2 + 2 * k for k in range(6)]
for tp in TAPS: add(sfx, tick(), tp, 0.6); add(sfx, thud(0.5), tp, 0.45)
for r in RES: add(sfx, riser(0.35, 800, 7000), r - 0.3, 0.07)
add(sfx, thud(0.9), 21.4, 0.5); add(sfx, riser(0.5, 1500, 9000)[::-1], 21.4, 0.05)
add(sfx, riser(0.5), 9.4, 0.12)                  # into the drop
add(sfx, cheer(), 24.35, 0.16)                   # the chat explodes
add(sfx, thud(1.2), 32.5, 0.7)                   # the CTA card
def chime(f=660, d=3.5):  # the outro: a soft bell, long decay
    x = tt(d); return sum(a * np.sin(2 * np.pi * f * m * x) * np.exp(-x * k) for m, a, k in ((1, 1, 1.2), (2.01, .35, 2.2), (3.02, .15, 3.4), (4.1, .06, 5)))
add(sfx, chime(587.3), 36.05 + CTA_EXTRA, 0.09); add(sfx, chime(880), 36.12 + CTA_EXTRA, 0.05)
# ── temp music: desi trap, 120 BPM, D minor, drop on the first Lab tap ──────────────────────────────────────────────
B = 0.5; START = 9.85
def kick808(f=48, d=0.6):
    x = tt(d); return np.tanh(2.2 * np.sin(2 * np.pi * np.cumsum(f + 90 * np.exp(-x * 30)) / SR) * np.exp(-x * 4.5))
def clap():
    d = tt(0.2); n = bp(rng.standard_normal(len(d)), 1000, 6000); x = np.zeros(len(d))
    for o in (0, 0.01, 0.02): i = int(o * SR); x[i:] += n[: len(d) - i] * np.exp(-d[: len(d) - i] * (70 if o < 0.02 else 20))
    return x * 0.55
def hat(g=1.0): d = tt(0.035); return hp(rng.standard_normal(len(d)), 8000) * np.exp(-d * 110) * 0.3 * g
def dha(): d = tt(0.35); return np.sin(2 * np.pi * (95 + 40 * np.exp(-d * 12)) * d) * np.exp(-d * 9) * 0.8   # dholak low head
def na():  d = tt(0.12); return (np.sin(2 * np.pi * 520 * d) * 0.6 + 0.4 * bp(rng.standard_normal(len(d)), 2000, 6000)) * np.exp(-d * 45)  # high head
def pluck(f, d=0.45):
    n = int(SR * d); p = int(SR / f); buf = rng.uniform(-1, 1, p) * 0.5; y = np.zeros(n)
    for i in range(n):
        y[i] = buf[i % p]; buf[i % p] = (buf[i % p] + buf[(i + 1) % p]) * 0.5 * 0.997
    return hp(y, 300) * np.exp(-np.arange(n) / SR * 4)
NOTE = lambda m: 440 * 2 ** ((m - 69) / 12)
HOOK = [74, 77, 79, 77, 74, 72, 74, None, 74, 77, 81, 79, 77, 74, 72, None]   # D F G F D C D · D F A G F D C ·
END = 32.5
tb = START; bar = 0
while tb < END - 0.01:
    for q in range(8):                                   # 8th notes
        at = tb + q * B / 2
        if at >= END: break
        if q in (0, 3, 6): add(mus, kick808(NOTE(38 if bar % 2 == 0 else 36)), at, 0.55)
        if q in (2, 6): add(mus, clap(), at, 0.7)
        add(mus, hat(1.0 if q % 2 == 0 else 0.6), at, 0.8, 0.25)
        if q == 7 and bar % 2 == 1:
            for r in range(3): add(mus, hat(0.5), at + r * B / 6, 0.7, 0.25)
        if q in (0, 3, 5): add(mus, dha(), at, 0.35, -0.2)
        if q in (1, 2, 4, 6, 7): add(mus, na(), at, 0.18, -0.2)
        nm = HOOK[(bar % 2) * 8 + q]
        if nm and bar >= 1: add(mus, pluck(NOTE(nm), 0.4), at, 0.16, 0.3)
    tb += 4 * B; bar += 1
# the half-beat of nothing before the explosion: music filtered right down, then back
dip = 1 - 0.85 * env(23.4, 24.35, 0.03, 0.05)
mus *= dip[:, None]
mus *= (1 - 0.35 * env(27.4, 30.9, 0.15, 0.1))[:, None]     # under Golu's reply (a voice note later)
mus *= np.clip((END + 0.05 - t) / 0.05, 0, 1)[:, None]      # stops dead on the end card
add(mus, kick808(NOTE(38), 1.4), END, 0.6)
# a held chord under the CTA card that fades into the outro
HOLD = 3.6 + CTA_EXTRA
for f in (293.7, 349.2, 440.0): add(mus, np.sin(2 * np.pi * f * tt(HOLD)) * np.minimum(1, tt(HOLD) / 0.4) * np.minimum(1, (HOLD - tt(HOLD)) / 1.2) * np.exp(-tt(HOLD) * 0.12) * 0.05, END + 0.1)

# Golu's line under shot D (a recorded take, or the Indic Parler-TTS stand-in)
if len(sys.argv) > 2:
    from scipy.signal import resample_poly
    v, vsr = sf.read(sys.argv[2]); v = v.mean(1) if v.ndim > 1 else v
    v = resample_poly(v, SR, vsr) if vsr != SR else v
    idx = np.flatnonzero(np.abs(v) > 0.02 * np.abs(v).max()); v = v[max(0, idx[0] - 480): idx[-1] + 2400]
    v = hp(v / np.abs(v).max(), 90); e = np.sqrt(np.convolve(v * v, np.ones(480) / 480, 'same')) + 1e-9
    v = v * np.where(e > 0.2, (0.2 + (e - 0.2) / 3) / e, 1.0)          # gentle compression
    ir = rng.standard_normal(int(SR * 0.25)) * np.exp(-tt(0.25) * 18); ir[0] = 8; ir /= np.abs(ir).sum() / 4
    v = 0.88 * v + 0.12 * fftconvolve(v, ir)[: len(v)]                  # a small bedroom
    add(sfx, v, 17.75, 0.95)
mix = sfx + mus * 0.9
mix *= np.clip((DUR - t) / 0.3, 0, 1)[:, None]
mix = np.tanh(mix * 1.1) / np.tanh(1.1); pk = np.abs(mix).max(); mix = mix / pk * 0.92
# a longer open (6.6 s): 4 s more of the lock screen, still buzzing and pinging, before the chat
OPEN_EXTRA = 4.0
ext = np.zeros((int(OPEN_EXTRA * SR), 2))
def put(sig, at, g):
    i = int(at * SR); j = min(len(ext), i + len(sig)); ext[i:j, 0] += sig[: j - i] * g; ext[i:j, 1] += sig[: j - i] * g
for x in np.arange(0, OPEN_EXTRA, 1.0): put(buzz(0.2), x + 0.4, 0.55); put(buzz(0.12), x + 0.7, 0.45)
for k, at in enumerate((0.3, 0.8, 1.3, 1.8, 2.3, 2.8, 3.3)): put(pop(1500 + 120 * (k % 2), 0.35), at, 1.0)
rt = lp(rng.standard_normal(len(ext)), 250) * 0.008; ext[:, 0] += rt; ext[:, 1] += rt
ext = np.tanh(ext * 1.1) / np.tanh(1.1) / pk * 0.92
i1 = int(2.6 * SR)
mix = np.concatenate([mix[:i1], ext, mix[i1:]])
# the voiceover: the opening line over the lock screen, the call to action over the end card; the bed ducks under both
if len(sys.argv) > 3:
    from scipy.signal import resample_poly
    T_ALL = np.arange(len(mix)) / SR
    duck = np.zeros(len(mix)); vo = np.zeros(len(mix))
    for f, at in ((sys.argv[2], 0.3), (sys.argv[3], 32.5 + OPEN_EXTRA + 0.3)):
        v, vsr = sf.read(f); v = v.mean(1) if v.ndim > 1 else v
        v = resample_poly(v, SR, vsr) if vsr != SR else v
        idx = np.flatnonzero(np.abs(v) > 0.02 * np.abs(v).max()); v = v[max(0, idx[0] - 480): idx[-1] + 4800]
        v = hp(v, 80); v = v / np.abs(v).max() * 0.85
        i = int(at * SR); j = min(len(mix), i + len(v)); vo[i:j] += v[: j - i]
        d0, d1 = at - 0.15, at + len(v) / SR + 0.1
        duck = np.maximum(duck, np.clip((T_ALL - d0) / 0.2, 0, 1) * np.clip((d1 - T_ALL) / 0.35, 0, 1))
    mix = mix * (1 - 0.55 * duck)[:, None] + vo[:, None] * 0.95
    mix = mix / max(1.0, np.abs(mix).max() / 0.95)
sf.write(sys.argv[1], mix.astype(np.float32), SR)
