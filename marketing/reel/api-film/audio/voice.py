"""Voice-over takes with Chatterbox (Resemble AI's open-source text-to-speech, MIT licence): one WAV per line in
lines.json, each with its own emotion ('exaggeration') and steadiness ('cfg') for an energetic, ad-style read.

The read is in a female voice. Chatterbox's built-in voice is used if it is female (its pitch is checked on the first
line); otherwise Chatterbox speaks in the timbre of --female-ref, a short synthetic clip (Kokoro's af_heart voice, which
belongs to no real person). It is an AI voice. With --ref it uses a recording instead: only use a recording of someone
who has agreed to it.

  python voice.py --out takes/ [--female-ref female.wav] [--ref voice.wav]
"""
import argparse
import json
import re
from pathlib import Path

import numpy as np
import torch
import torchaudio as ta
from chatterbox.tts import ChatterboxTTS

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--ref", default=None)
ap.add_argument("--female-ref", default=None)
a = ap.parse_args()
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
lines = json.loads(Path(__file__).with_name("lines.json").read_text())["lines"]
model = ChatterboxTTS.from_pretrained(device="cpu")


def median_f0(wav, sr):
    """Median pitch of the voiced parts (autocorrelation, 70-400 Hz)."""
    x = ta.functional.resample(wav, sr, 16000).squeeze().numpy().astype(np.float64)
    fs, fr, f0 = 16000, 640, []
    thr = np.sqrt((x ** 2).mean())
    for i in range(0, len(x) - fr, fr // 2):
        s = x[i:i + fr]
        if np.sqrt((s ** 2).mean()) < thr:
            continue
        s = s - s.mean()
        ac = np.correlate(s, s, "full")[fr - 1:]
        lo, hi = fs // 400, fs // 70
        k = lo + int(np.argmax(ac[lo:hi]))
        if ac[k] > 0.5 * ac[0]:
            f0.append(fs / k)
    return float(np.median(f0)) if f0 else 0.0


def take(ln, ref):
    torch.manual_seed(1234)                                    # the same take every run
    kw = {"exaggeration": ln.get("exaggeration", 0.5), "cfg_weight": ln.get("cfg", 0.5)}
    if ref:
        kw["audio_prompt_path"] = ref
    return model.generate(re.sub(r"CricSynthesis", "Crick Synthesis", ln["text"]), **kw)


ref = a.ref
if not ref:
    f0 = median_f0(take(lines[0], None), model.sr)
    female = f0 >= 165
    print(f"built-in voice: median pitch {f0:.0f} Hz ({'female' if female else 'not female'})", flush=True)
    if not female:
        if not a.female_ref:
            raise SystemExit("the built-in voice is not female and no --female-ref was given")
        ref = a.female_ref
        print(f"using the female reference {ref}", flush=True)
for ln in lines:
    wav = take(ln, ref)
    ta.save(str(out / f"{ln['id']}.wav"), wav, model.sr)
    print(f"{ln['id']}: {wav.shape[-1] / model.sr:.2f} s ({ln['end'] - ln['start']:.2f} s allowed), "
          f"pitch {median_f0(wav, model.sr):.0f} Hz [{ln.get('delivery', '')}]  {ln['text']}", flush=True)
