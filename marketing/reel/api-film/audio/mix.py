"""Final mix: music + sound design + voice-over takes, each take at its time in lines.json. A take that runs past its
slot is sped up (ffmpeg atempo, pitch kept) by up to 12%; beyond that it is left to overlap and reported. The music
ducks under the voice. Then the mix is mastered to about -14 LUFS integrated, -1 dBTP true peak (two-pass loudnorm).

  python mix.py music.wav sfx.wav takes/ out.wav
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, resample_poly

SR, DUR = 48000, 60.0
N = int(SR * DUR)
music_p, sfx_p, takes_dir, out_p = sys.argv[1:5]


def load(p):
    x, sr = sf.read(p, always_2d=True)
    if sr != SR:
        x = resample_poly(x, SR, sr, axis=0)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, axis=1)
    y = np.zeros((N, 2))
    y[:min(N, len(x))] = x[:N]
    return y


music, sfx = load(music_p), load(sfx_p)
vo = np.zeros((N, 2))
lines = json.loads((Path(__file__).with_name("lines.json")).read_text())["lines"]
report = []
for ln in lines:
    src = Path(takes_dir) / f"{ln['id']}.wav"
    if not src.exists():
        report.append(f"{ln['id']}: missing take")
        continue
    x, sr = sf.read(str(src), always_2d=True)
    x = x.mean(axis=1)
    # trim leading/trailing near-silence so each line lands exactly on its cue
    thr = 0.02 * (np.max(np.abs(x)) or 1)
    nz = np.flatnonzero(np.abs(x) > thr)
    if len(nz):
        x = x[max(0, nz[0] - int(0.02 * sr)): nz[-1] + int(0.08 * sr)]
    length, slot = len(x) / sr, ln["end"] - ln["start"]
    tempo = 1.0
    if length > slot:
        tempo = min(1.12, length / slot)
        with tempfile.TemporaryDirectory() as d:
            a, b = Path(d) / "a.wav", Path(d) / "b.wav"
            sf.write(a, x, sr)
            subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(a), "-af", f"atempo={tempo:.4f}", str(b)], check=True)
            x, sr = sf.read(str(b))
    if sr != SR:
        x = resample_poly(x, SR, sr)
    # light voice processing: low cut, gentle compression, a touch of presence
    x = sosfilt(butter(2, 90, "high", fs=SR, output="sos"), x)
    x = np.tanh(2.2 * x / (np.max(np.abs(x)) or 1)) / np.tanh(2.2)
    i = int(ln["start"] * SR)
    j = min(N, i + len(x))
    vo[i:j, 0] += x[: j - i] * 0.9
    vo[i:j, 1] += x[: j - i] * 0.9
    over = ln["start"] + len(x) / SR - ln["end"]
    report.append(f"{ln['id']}: {length:.2f} s in a {slot:.2f} s slot" + (f", sped up {tempo:.2f}x" if tempo > 1 else "")
                  + (f", runs {over:.2f} s over" if over > 0.05 else ""))

# duck the music (not the sound design) under the voice, with smooth edges
on = (np.abs(vo[:, 0]) > 1e-4).astype(float)
k = int(0.25 * SR)
duck = np.convolve(on, np.ones(k) / k, "same")
duck = np.clip(np.convolve(duck, np.ones(k) / k, "same") * 2, 0, 1)
mix = music * (1 - 0.55 * duck)[:, None] * 0.8 + sfx * 0.55 + vo
mix /= np.max(np.abs(mix)) or 1
mix *= 0.7

with tempfile.TemporaryDirectory() as d:
    pre = Path(d) / "pre.wav"
    sf.write(pre, mix.astype(np.float32), SR, subtype="FLOAT")
    # two-pass loudness normalisation to -14 LUFS / -1 dBTP
    m = subprocess.run(["ffmpeg", "-hide_banner", "-i", str(pre), "-af", "loudnorm=I=-14:TP=-1.0:LRA=11:print_format=json",
                        "-f", "null", "-"], capture_output=True, text=True).stderr
    js = json.loads(m[m.rindex("{"): m.rindex("}") + 1])
    flt = (f"loudnorm=I=-14:TP=-1.0:LRA=11:measured_I={js['input_i']}:measured_TP={js['input_tp']}:"
           f"measured_LRA={js['input_lra']}:measured_thresh={js['input_thresh']}:offset={js['target_offset']}:linear=true")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(pre), "-af", flt, "-ar", str(SR), "-ac", "2",
                    "-t", str(DUR), out_p], check=True)

print("\n".join(report))
chk = subprocess.run(["ffmpeg", "-hide_banner", "-i", out_p, "-af", "ebur128=peak=true", "-f", "null", "-"],
                     capture_output=True, text=True).stderr
print("master:", " ".join(l.strip() for l in chk.splitlines()[-12:] if "I:" in l or "Peak:" in l))
