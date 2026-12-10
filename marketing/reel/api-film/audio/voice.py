"""Voice-over takes with Chatterbox (Resemble AI's open-source text-to-speech, MIT licence), one WAV per line in
lines.json. It is an AI voice. With --ref it speaks in the voice of a short reference recording: use only a
recording of someone who has agreed to it (for example your own voice).

  python voice.py --out takes/ [--ref my-voice.wav] [--exaggeration 0.4] [--cfg 0.5]
"""
import argparse
import json
import re
from pathlib import Path

import torch
import torchaudio as ta
from chatterbox.tts import ChatterboxTTS

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--ref", default=None)
ap.add_argument("--exaggeration", type=float, default=0.4)     # calm, understated delivery
ap.add_argument("--cfg", type=float, default=0.5)
a = ap.parse_args()

out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
lines = json.loads((Path(__file__).with_name("lines.json")).read_text())["lines"]
model = ChatterboxTTS.from_pretrained(device="cpu")
for ln in lines:
    torch.manual_seed(1234)                                    # the same take every run
    say = re.sub(r"CricSynthesis", "Crick Synthesis", ln["text"])
    kw = {"exaggeration": a.exaggeration, "cfg_weight": a.cfg}
    if a.ref:
        kw["audio_prompt_path"] = a.ref
    wav = model.generate(say, **kw)
    ta.save(str(out / f"{ln['id']}.wav"), wav, model.sr)
    print(f"{ln['id']}: {wav.shape[-1] / model.sr:.2f} s  ({ln['end'] - ln['start']:.2f} s allowed)  {ln['text']}", flush=True)
