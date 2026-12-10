"""Original score and sound design for the API film: 60 s, 120 BPM, 4/4 (30 bars; a beat is 0.5 s = 15 frames).
Energetic, driving electronic in A minor (four-on-the-floor, pumping bass, rolls into each scene) that resolves to
a warm A major chord. Written as code: every note and hit is placed on the
film's timeline (see film.html's scene times). Writes two stems, 48 kHz stereo float WAV:

  python music.py music.wav sfx.wav
"""
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SR, DUR, BPM = 48000, 60.0, 120
B = 60 / BPM                                   # one beat, 0.5 s
N = int(SR * DUR)
t_all = np.arange(N) / SR
rng = np.random.default_rng(20261210)
mus = np.zeros((N, 2))
sfx = np.zeros((N, 2))


def lp(x, f, o=2): return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)
def bp(x, a, b): return sosfilt(butter(2, [a, b], "band", fs=SR, output="sos"), x)
def hz(m): return 440.0 * 2 ** ((m - 69) / 12)
def env(n, a, d, sus=0.0, rel=None):
    """Attack/decay envelope over n samples (seconds)."""
    t = np.arange(n) / SR
    e = np.where(t < a, t / max(a, 1e-4), sus + (1 - sus) * np.exp(-(t - a) / max(d, 1e-4)))
    if rel:
        e *= np.clip((n / SR - t) / rel, 0, 1)
    return e


def put(buf, sig, at, gain=1.0, pan=0.0):
    i = int(at * SR)
    if i >= N or i + len(sig) <= 0:
        return
    s = sig[max(0, -i): N - i] * gain
    i = max(0, i)
    buf[i:i + len(s), 0] += s * np.sqrt(0.5 * (1 - pan))
    buf[i:i + len(s), 1] += s * np.sqrt(0.5 * (1 + pan))


# ---------- instruments ----------
def kick(punch=1.0):
    n = int(0.45 * SR); t = np.arange(n) / SR
    f = 46 + 110 * np.exp(-t * 38)
    s = np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t * 7.5)
    click = hp(rng.standard_normal(n) * np.exp(-t * 400), 2500) * 0.25 * punch
    return np.tanh(1.4 * (s + click))


def hat(open_=False):
    n = int((0.22 if open_ else 0.05) * SR)
    s = hp(rng.standard_normal(n), 7500) * env(n, 0.001, 0.08 if open_ else 0.014)
    return s * 0.5


def clap():
    n = int(0.25 * SR); t = np.arange(n) / SR
    s = bp(rng.standard_normal(n), 900, 3200)
    e = sum(np.exp(-np.clip(t - d, 0, None) * 60) * (t >= d) for d in (0, 0.011, 0.022)) + 0.6 * np.exp(-t * 14)
    return s * e * 0.45


def tick():                                    # mechanical percussion
    n = int(0.03 * SR)
    return bp(rng.standard_normal(n), 3000, 6000) * env(n, 0.0005, 0.006) * 0.6


def sub(m, length):
    n = int(length * SR); t = np.arange(n) / SR
    s = np.sin(2 * np.pi * hz(m) * t) + 0.25 * np.sin(4 * np.pi * hz(m) * t)
    return np.tanh(1.6 * s) * env(n, 0.006, 0.6, sus=0.75, rel=0.05) * 0.55


def acid(m, length, cutoff=900):               # analogue-ish bass for the graphics reveal
    n = int(length * SR); t = np.arange(n) / SR
    saw = 2 * ((hz(m) * t) % 1) - 1
    return lp(saw, cutoff, 4) * env(n, 0.004, 0.18, sus=0.3, rel=0.03) * 0.5


def pluck(m, length=0.4, bright=4000):
    n = int(length * SR); t = np.arange(n) / SR
    s = (2 * ((hz(m) * t) % 1) - 1) * 0.6 + np.sin(2 * np.pi * hz(m) * t)
    return lp(s, bright, 2) * env(n, 0.002, 0.11) * 0.28


def pad(notes, length, bright=1800):
    n = int(length * SR); t = np.arange(n) / SR
    s = sum(np.sin(2 * np.pi * hz(m) * t + d) + 0.5 * np.sin(2 * np.pi * hz(m) * 1.004 * t)
            for m in notes for d in (0, 1.3))
    return lp(s, bright) * env(n, length * 0.3, 1e9, sus=1.0, rel=length * 0.35) * 0.06


def impact(depth=1.0):                         # cinematic low hit
    n = int(2.2 * SR); t = np.arange(n) / SR
    s = np.sin(2 * np.pi * np.cumsum(32 + 60 * np.exp(-t * 9)) / SR) * np.exp(-t * 2.2)
    noise = lp(rng.standard_normal(n), 400) * np.exp(-t * 6) * 0.4
    return np.tanh(2 * (s + noise)) * 0.8 * depth


def riser(length):
    n = int(length * SR); t = np.arange(n) / SR
    s = bp(rng.standard_normal(n), 800, 7000) * (t / length) ** 2
    return s * 0.18


def reverse_suck(length=0.6):
    return riser(length)[::-1][::-1] * 1.5


def keys_burst(start, end, rate=14):           # typing: mechanical key clicks
    tt = start
    while tt < end:
        n = int(0.045 * SR)
        s = bp(rng.standard_normal(n), 1800, 5200) * env(n, 0.0008, 0.012) * (0.4 + 0.3 * rng.random())
        s += np.sin(2 * np.pi * 180 * np.arange(n) / SR) * env(n, 0.001, 0.01) * 0.15
        put(sfx, s, tt, 0.55, pan=rng.uniform(-0.25, 0.25))
        tt += (1 / rate) * (0.6 + 0.8 * rng.random())


def ping(f0, gain=0.25, pan=0.0, at=0.0):      # clean confirmation tone
    n = int(0.6 * SR); t = np.arange(n) / SR
    s = (np.sin(2 * np.pi * f0 * t) + 0.3 * np.sin(2 * np.pi * f0 * 2 * t)) * env(n, 0.002, 0.18)
    put(sfx, s, at, gain, pan)


def whoosh(at, length=0.5, gain=0.3):
    n = int(length * SR); t = np.arange(n) / SR
    sweep = np.sin(np.pi * t / length) ** 2
    s = bp(rng.standard_normal(n), 400, 5000) * sweep
    put(sfx, s, at, gain)


# ---------- score: A minor (A=57 bass, 69 lead) → A major at the end ----------
A, C, D, E, F, G = 57, 60, 62, 64, 65, 67
CHORDS = [(A, C, E), (F, A, C), (C, E, G), (G, D + 12, G + 12)]      # Am F C G, one per bar


def beat_t(bar, beat=0.0): return (bar * 4 + beat) * B


# Energetic arrangement: four-on-the-floor from 5 s, an 8th-note bass that pumps against the kick (sidechain),
# open hats on the off-beats, a snare roll and a crash into every scene change. Drums go in `mus`, the tonal parts
# in `ton`, which is ducked after each kick at the end.
ton = np.zeros((N, 2))
KICKS = []


def crash():
    n = int(1.8 * SR); t = np.arange(n) / SR
    return hp(rng.standard_normal(n), 5000) * np.exp(-t * 2.6) * 0.32


def snare():
    n = int(0.18 * SR); t = np.arange(n) / SR
    body = np.sin(2 * np.pi * 190 * t) * np.exp(-t * 30) * 0.5
    return (bp(rng.standard_normal(n), 1500, 7000) * np.exp(-t * 22) + body) * 0.5


def roll(end, beats=2):                         # a snare roll that speeds up into `end`
    start = end - beats * B
    k = 0
    tt = start
    while tt < end - 1e-6:
        frac = (tt - start) / (end - start)
        put(mus, snare(), tt, 0.25 + 0.55 * frac, pan=0.1)
        step = B / 2 if frac < 0.5 else (B / 4 if frac < 0.8 else B / 8)
        tt += step
        k += 1
    put(mus, riser(beats * B), start, 0.9)


def hit(at, big=False):                         # crash (and impact) on a scene change
    put(mus, crash(), at, 1.0, pan=0.0)
    if big:
        put(mus, impact(0.6), at, 0.6)


# 0-5 s: the hook. Fast ticks over the feed, the freeze, the hit, a build into the reveal.
for k in range(6):
    put(mus, tick(), k * B / 4, 0.6)
put(mus, impact(1.0), 0.75, 0.95)                                    # the freeze
put(mus, impact(0.7), 2.0, 0.7)                                      # DATA grows
put(ton, pad((A, C + 12, E + 12), 4.5, 1200), 0.75, 1.0)
for k in range(8):                                                   # kick pulse building under the question
    KICKS.append(2.5 + k * B / 2 if k > 3 else 2.5 + k * B)
for at in sorted(set(KICKS)):
    put(mus, kick(0.8), at, 0.6)
roll(5.0, beats=2)
put(mus, reverse_suck(0.6), 4.4, 1.0)


def bar_in(bar, *parts, beats=4):
    """One bar (or its first `beats` beats) of drums and bass, with the given parts switched on."""
    t0 = beat_t(bar)
    ch = CHORDS[int(bar) % 4]
    for b in range(beats):
        if "kick" in parts:
            put(mus, kick(), t0 + b * B, 0.95)
            KICKS.append(t0 + b * B)
        if "hat" in parts:
            put(mus, hat(True), t0 + b * B + B / 2, 0.42, pan=0.2)            # open hat on the off-beat
            if "hat16" in parts:
                for q in (0.25, 0.75):
                    put(mus, hat(), t0 + b * B + q * B, 0.3, pan=-0.3 if q < 0.5 else 0.3)
        if "clap" in parts and b in (1, 3):
            put(mus, clap(), t0 + b * B, 0.7)
            put(mus, snare(), t0 + b * B, 0.35)
        if "tick" in parts:
            put(mus, tick(), t0 + b * B + B * 0.75, 0.35, pan=-0.4)
        if "bass" in parts:                                                # driving 8th-note bass
            for e8 in range(2):
                m = ch[0] - 12 + (12 if (b * 2 + e8) % 4 == 3 else 0)
                put(ton, sub(m, B * 0.42), t0 + b * B + e8 * B / 2, 0.85)
        if "acid" in parts:
            for s16 in range(4):
                m = ch[0] - 12 + (12 if s16 == 2 else 0) + (7 if s16 == 3 else 0)
                put(ton, acid(m, B / 4.2, 800 + 1100 * ((int(bar) % 2) + s16 / 4)), t0 + b * B + s16 * B / 4, 0.5)
    if "pluck" in parts:
        arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 24]
        for s16 in range(4 * beats):
            put(ton, pluck(arp[s16 % 4] + (12 if s16 % 8 == 6 else 0), 0.22, 5200), t0 + s16 * B / 4, 0.5,
                pan=0.35 if s16 % 2 else -0.35)
    if "lead" in parts:                                                    # a hook on top for the peak
        for k, (beat, m) in enumerate(((0, 76), (1.5, 74), (2, 72), (3, 71))):
            put(ton, pluck(m + (0 if int(bar) % 2 == 0 else 2), 0.5, 7000), t0 + beat * B, 0.8, pan=0.1)
    if "pad" in parts:
        put(ton, pad(tuple(m + 12 for m in ch), beats * B, 2600), t0, 1.2)


FULL = ("kick", "hat", "hat16", "clap", "bass", "pluck", "pad", "tick")
# bars are numbered from 0 at t=0; bar 2.5 = 5 s
hit(5.0, big=True)                                                   # the API reveal: everything comes in
bar_in(2.5, "kick", "hat", "clap", "bass", "pad")
for bar in (3.5, 4.5):
    bar_in(bar, "kick", "hat", "hat16", "clap", "bass", "pad")
roll(11.0, beats=2)
hit(11.0)                                                            # the catalogue
for bar in (5.5, 6.5, 7.5, 8.5):
    bar_in(bar, *FULL)
for at, m in ((13.0, 81), (14.5, 84), (16.0, 88)):                   # one accent per module
    put(ton, pluck(m, 0.9, 8000), at, 1.4)
    put(mus, impact(0.35), at, 0.6)
roll(19.0, beats=2)
hit(19.0)                                                            # analytics
for bar in (9.5, 10.5, 11.5):
    bar_in(bar, *FULL, "acid")
bar_in(12.5, "kick", "hat", "clap", "bass", "pad")
roll(27.0, beats=2)
# 27-28: a one-bar drop-out for the ball (pad, sub and the impact only), then straight back in
hit(27.0, big=True)
put(ton, pad((A, C, E, A + 12), 2.0, 1200), 27.0, 1.6)
put(ton, sub(A - 12, 1.9), 27.0, 0.6)
put(mus, riser(1.0), 28.0, 1.1)
for bar in (14.5, 15.5, 16.5):                                       # 29-35: rising
    bar_in(bar, *FULL)
roll(35.0, beats=2)
hit(35.0)                                                            # graphics: the acid bass arrives
for bar in (17.5, 18.5, 19.5):
    bar_in(bar, "kick", "hat", "hat16", "clap", "acid", "pluck", "tick")
bar_in(20.5, "kick", "hat", "hat16", "clap", "acid", beats=2)
roll(42.0, beats=2)
hit(42.0)                                                            # developer experience, widest
for bar in (21, 22, 23):
    bar_in(bar, *FULL, "acid")
bar_in(24, *FULL)
roll(50.0, beats=2)
hit(50.0, big=True)                                                  # 50-55: the peak, with the hook on top
for bar in (25, 26):
    bar_in(bar, *FULL, "lead")
bar_in(27, *FULL, beats=2)
roll(55.0, beats=2)
# 55-58.9: resolve under the line and the call to action, then silence for the logo
put(mus, impact(1.0), 55.0, 0.95)
put(mus, crash(), 55.0, 1.2)
put(ton, pad((A, A + 4, E + 12, A + 12, A + 16), 3.6, 3000), 55.3, 2.4)     # warm A major
put(ton, sub(A - 12, 2.2), 56.3, 0.5)
for k in range(4):                                                   # a last pulse under "Build ahead"
    put(mus, kick(0.7), 56.3 + k * B, 0.5)

# sidechain: the tonal parts duck after every kick, the pumping feel of dance music
pump = np.ones(N)
for at in KICKS:
    i = int(at * SR)
    if 0 <= i < N:
        n = min(N - i, int(0.35 * SR))
        pump[i:i + n] = np.minimum(pump[i:i + n], 1 - 0.55 * np.exp(-np.arange(n) / SR / 0.11))
mus += ton * pump[:, None]

# fade out naturally under the call to action, never a hard stop
mus *= np.clip((58.9 - t_all) / 0.9, 0, 1)[:, None]   # gone by 58.9 s: the logo outro has only the chime

# ---------- sound design (synced to the picture) ----------
keys_burst(0.0, 0.72, rate=22)                                       # the feed filling the terminal
put(sfx, np.zeros(1), 0.75)                                          # silence at the freeze (music carries the hit)
whoosh(1.9, 0.6, 0.35)                                               # DATA grows
for k in range(16):                                                  # points scatter into the distribution
    ping(1200 + 80 * k, 0.04, pan=rng.uniform(-0.6, 0.6), at=2.55 + k * 0.05)
keys_burst(5.15, 6.9, rate=16)                                       # typing the request
ping(1320, 0.18, at=7.0)                                             # request sent
whoosh(7.0, 0.5, 0.25)
ping(1760, 0.22, at=7.4)                                             # 200 OK
keys_burst(11.05, 12.2, rate=30)                                     # the counter ticking up
keys_burst(19.05, 19.6, rate=16)                                     # GET /v1/players/...
for at in (20.6, 22.4, 24.2):                                        # each analytic builds
    whoosh(at, 0.45, 0.22)
    ping(1560, 0.12, at=at + 0.35)
whoosh(27.0, 0.9, 0.3)                                               # into the ball
for k in range(9):                                                   # the paths branching
    ping(880 * 2 ** (k / 12), 0.06, pan=-0.6 + 0.15 * k, at=30.9 + k * 0.13)
keys_burst(35.05, 35.5, rate=16)                                     # GET .../worm.svg
for k in range(6):                                                   # graphic cards landing
    ping(1400 + 60 * k, 0.08, pan=-0.3 + 0.12 * k, at=37.2 + k * 0.12)
whoosh(42.0, 0.5, 0.25)
put(sfx, tick(), 45.7, 2.0)                                          # the click on Run
ping(1760, 0.2, at=45.95)
keys_burst(48.1, 49.2, rate=16)                                      # claude mcp add ...
whoosh(50.0, 0.8, 0.3)
whoosh(54.6, 0.5, 0.3)


def chime(f0=1568.0):                          # the logo's ting: a bell, struck once, left to ring out
    n = int(1.6 * SR); t = np.arange(n) / SR
    parts = ((1.0, 1.0, 2.2), (2.76, 0.45, 3.5), (5.40, 0.22, 5.5), (8.93, 0.10, 8.0))
    s = sum(a * np.sin(2 * np.pi * f0 * r * t) * np.exp(-t * d) for r, a, d in parts)
    return s * np.clip(t / 0.002, 0, 1) * 0.55


put(sfx, chime(), 58.95, 1.0)                  # as the mark starts drawing on black

def stereo_out(path, x):
    peak = np.max(np.abs(x)) or 1.0
    sf.write(path, (x / peak * 0.89).astype(np.float32), SR, subtype="FLOAT")

if __name__ == "__main__":
    stereo_out(sys.argv[1], mus)
    stereo_out(sys.argv[2], sfx)
    print("music and sound design written:", sys.argv[1], sys.argv[2])
