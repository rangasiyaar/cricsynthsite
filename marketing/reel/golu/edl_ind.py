# Cut the Lab recording to the beat: taps at 2x (the app's animations were recorded at half speed), results at 1x
import json, os, shutil
d = json.load(open('labind/frames.json')); fr = d['frames']; t0 = fr[0][1]
M = {m: t - t0 for m, t in d['marks']}; F = [(n, t - t0) for n, t in fr]
def at(src):  # last frame captured at or before src
    best = F[0][0]
    for n, t in F:
        if t <= src: best = n
        else: break
    return best
SEG = []  # (src_start, out_duration, speed)
for k in range(1, 7):
    SEG.append((M[f'tap{k}'] - 0.45, 0.8, 1.0))  # 0.45 s before the tap, 0.35 s after
    SEG.append((M[f'res{k}'] - 0.15, 1.2, 2.0))  # the win card counting, What-moved bars growing
SEG.append((M['fantasy'] + 0.1, 2.0, 1.0))
os.makedirs('labcutind', exist_ok=True); [os.remove('labcutind/' + f) for f in os.listdir('labcutind')]
k = 0
for s0, dur, sp in SEG:
    for i in range(round(dur * 30)):
        shutil.copy('labind/' + at(s0 + i / 30 * sp), f'labcutind/c{k:04d}.jpg'); k += 1
print('lab cut frames', k, 'seconds', k / 30)
