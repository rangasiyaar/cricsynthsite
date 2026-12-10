"""Voice-over takes, one WAV per line in lines.json.

The brief asks for a warm, confident male voice with real emotion. Nobody can record yet, and cloning a real
person's voice without their agreement isn't acceptable, so:
  1. Kokoro (open-source TTS, Apache-2.0) speaks a short reference in one of its synthetic male voices: a voice that
     belongs to no real person.
  2. Chatterbox (open-source TTS, MIT) speaks each line in that voice, with its emotion setting ('exaggeration') and
     steadiness ('cfg') per line from lines.json, following the brief's delivery notes.
Both are AI voices. With --ref a recording can be used instead (only of someone who agreed to it).
If Chatterbox fails, Kokoro's own read of the line is used, so the film still gets a voice.

  python voice.py --out takes/ [--kokoro-voice am_michael] [--ref voice.wav]
"""
import argparse
import json
import re
from pathlib import Path

import numpy as np
import soundfile as sf

ap = argparse.ArgumentParser()
ap.add_argument("--out", required=True)
ap.add_argument("--ref", default=None)
ap.add_argument("--kokoro-voice", default="am_michael")
a = ap.parse_args()
out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
lines = json.loads(Path(__file__).with_name("lines.json").read_text())["lines"]
say = lambda s: re.sub(r"CricSynthesis", "Crick Synthesis", s)  # noqa: E731

from kokoro import KPipeline  # noqa: E402

kp = KPipeline(lang_code="a")


def kokoro(text, path, speed=0.95):
    audio = np.concatenate([np.asarray(chunk) for _, _, chunk in kp(text, voice=a.kokoro_voice, speed=speed)])
    sf.write(path, audio, 24000)
    return len(audio) / 24000


ref = a.ref
if not ref:
    ref = str(out / "_reference.wav")
    secs = kokoro("Every great product starts with a simple question. What happens next? "
                  "We build the tools that help developers answer it, clearly and confidently, every single day.", ref, 0.92)
    print(f"reference voice: Kokoro {a.kokoro_voice}, {secs:.1f} s", flush=True)

try:
    import torch
    import torchaudio as ta
    from chatterbox.tts import ChatterboxTTS
    model = ChatterboxTTS.from_pretrained(device="cpu")
except Exception as e:          # noqa: BLE001
    model = None
    print(f"::warning::Chatterbox unavailable ({e}); using Kokoro's reads", flush=True)

for ln in lines:
    path = out / f"{ln['id']}.wav"
    if model is not None:
        torch.manual_seed(1234)
        wav = model.generate(say(ln["text"]), audio_prompt_path=ref,
                             exaggeration=ln.get("exaggeration", 0.5), cfg_weight=ln.get("cfg", 0.5))
        ta.save(str(path), wav, model.sr)
        secs = wav.shape[-1] / model.sr
        how = f"Chatterbox, {ln.get('delivery', '')}"
    else:
        secs = kokoro(say(ln["text"]), str(path))
        how = "Kokoro"
    print(f"{ln['id']}: {secs:.2f} s ({ln['end'] - ln['start']:.2f} s allowed) [{how}]  {ln['text']}", flush=True)
