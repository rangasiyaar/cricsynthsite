"""Original score and sound design for the API film: 60 s, 120 BPM, 4/4 (30 bars; a beat is 0.5 s = 15 frames).
Minimal techno in A minor that resolves to a warm A major chord. Written as code: every note and hit is placed on the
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


# 0-5 s (bars 0-2.5): keyboard rhythm, tension, the freeze, one hit
for k in range(6):
    put(mus, tick(), k * B / 2, 0.5)
put(mus, impact(1.0), 0.75, 0.9)                                     # the freeze
put(mus, impact(0.7), 2.0, 0.7)                                      # DATA grows
put(mus, riser(1.5), 2.5, 1.0)
put(mus, pad((A, C + 12, E + 12), 4.5, 1200), 0.75, 1.0)
put(mus, reverse_suck(0.6), 4.4, 1.0)

# 5-50 s: the groove, building scene by scene
def bar_in(bar, *parts):
    """One bar of drums and bass, with the given parts switched on."""
    t0 = beat_t(bar)
    ch = CHORDS[int(bar) % 4]
    for b in range(4):
        if "kick" in parts:
            put(mus, kick(), t0 + b * B, 0.9)
        if "hat" in parts:
            put(mus, hat(), t0 + b * B + B / 2, 0.5, pan=0.2)
            if "hat16" in parts:
                put(mus, hat(), t0 + b * B + B / 4, 0.25, pan=-0.3)
                put(mus, hat(), t0 + b * B + 3 * B / 4, 0.25, pan=0.3)
        if "clap" in parts and b in (1, 3):
            put(mus, clap(), t0 + b * B, 0.6)
        if "tick" in parts:
            put(mus, tick(), t0 + b * B + B * 0.75, 0.35, pan=-0.4)
        if "sub" in parts:
            put(mus, sub(ch[0] - 12, B * 0.9), t0 + b * B + B / 2, 0.8)
        if "acid" in parts:
            for s16 in range(4):
                m = ch[0] - 12 + (12 if s16 == 2 else 0) + (7 if s16 == 3 else 0)
                put(mus, acid(m, B / 4.2, 700 + 900 * ((int(bar) % 2) + s16 / 4)), t0 + b * B + s16 * B / 4, 0.45)
    if "pluck" in parts:
        arp = [ch[0] + 12, ch[1] + 12, ch[2] + 12, ch[1] + 24]
        for s8 in range(8):
            put(mus, pluck(arp[s8 % 4], 0.35), t0 + s8 * B / 2, 0.55, pan=0.35 if s8 % 2 else -0.35)
    if "pad" in parts:
        put(mus, pad(tuple(m + 12 for m in ch), 4 * B, 2200), t0, 1.0)


# bars are numbered from 0 at t=0; bar 2.5 = 5 s
bar_in(2.5, "kick", "sub")                                           # 5-7: the API reveal groove starts
for bar in (3, 4):                                                   # 6-10
    bar_in(bar, "kick", "hat", "sub", "pad")
put(mus, impact(0.6), 9.3, 0.5)                                      # logo lands
bar_in(5, "kick", "hat", "sub", "pad", "tick")                       # 10-12
for bar in (6, 7, 8):                                                # 12-18: the catalogue
    bar_in(bar, "kick", "hat", "clap", "sub", "pad", "tick")
for at, m in ((13.0, 69), (14.5, 72), (16.0, 76)):                   # one accent per module
    put(mus, pluck(m, 0.9, 6000), at, 1.4)
    put(mus, impact(0.35), at, 0.6)
for bar in (9, 10, 11, 12):                                          # 18-26: analytics
    bar_in(bar, "kick", "hat", "hat16", "clap", "sub", "pluck", "tick")
bar_in(13, "kick", "hat", "clap", "sub", "pad")                      # 26-28
# 27-29: breakdown for the ball, then build
put(mus, pad((A, C, E, A + 12), 3.0, 900), 27.0, 1.6)
put(mus, riser(2.5), 29.5, 1.2)
for bar in (14.5, 15.5, 16.5):                                       # 29-35: rising
    bar_in(bar, "kick", "hat", "sub", "pluck", "pad")
for bar in (17.5, 18.5, 19.5, 20.5):                                 # 35-43: graphics, the bassline arrives
    bar_in(bar, "kick", "hat", "hat16", "clap", "acid", "tick")
for bar in (21.5, 22.5, 23.5, 24.5):                                 # 43-51: developer experience, widest
    bar_in(bar, "kick", "hat", "hat16", "clap", "acid", "pluck", "pad", "tick")
# 50-55: the peak
for bar in (25, 26):
    bar_in(bar, "kick", "hat", "hat16", "clap", "sub", "pluck", "pad")
put(mus, impact(0.9), 50.0, 0.8)
put(mus, riser(1.4), 53.6, 1.0)
# 55-58.9: resolve under the line and the call to action, then silence for the logo
put(mus, impact(1.0), 55.0, 0.9)
put(mus, pad((A, A + 4, E + 12, A + 12, A + 16), 3.6, 2600), 55.3, 2.2)     # warm A major
put(mus, sub(A - 12, 2.2), 56.3, 0.5)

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
