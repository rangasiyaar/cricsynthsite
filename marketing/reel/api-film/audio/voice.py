"""Voice-over takes with Chatterbox (Resemble AI's open-source text-to-speech, MIT licence): one WAV per line in
lines.json, each with its own emotion ('exaggeration') and steadiness ('cfg') following the brief's delivery notes.
It uses Chatterbox's built-in voice. It is an AI voice. With --ref it speaks in the voice of a recording instead:
only use a recording of someone who has agreed to it.

  python voice.py --out takes/ [--ref voice.wav]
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
a = ap.parse_args()
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
lines = json.loads(Path(__file__).with_name("lines.json").read_text())["lines"]
model = ChatterboxTTS.from_pretrained(device="cpu")
for ln in lines:
    torch.manual_seed(1234)                                    # the same take every run
    kw = {"exaggeration": ln.get("exaggeration", 0.5), "cfg_weight": ln.get("cfg", 0.5)}
    if a.ref:
        kw["audio_prompt_path"] = a.ref
    wav = model.generate(re.sub(r"CricSynthesis", "Crick Synthesis", ln["text"]), **kw)
    ta.save(str(out / f"{ln['id']}.wav"), wav, model.sr)
    print(f"{ln['id']}: {wav.shape[-1] / model.sr:.2f} s ({ln['end'] - ln['start']:.2f} s allowed) "
          f"[{ln.get('delivery', '')}]  {ln['text']}", flush=True)
