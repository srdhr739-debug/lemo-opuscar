"""Original score, sound effects and voice for the film. Run from the library root:
   .venv/bin/python films/pavala-theevu-2/audio/mix.py  -> build/audio.wav (48 kHz stereo)"""
import sys, os, subprocess; sys.path.insert(0, '.')
import numpy as np, soundfile as sf
from core.audio import sampler as S, sfx as X
from core.audio.sfx import SR, add, bp, lp, hp, noise, brown, norm, t_, limit
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); DUR = 77.2; N = int(DUR * SR); S.seed(5)
buf = lambda: np.zeros((N, 2), np.float32)
T = np.arange(N) / SR
def curve(*k): return np.interp(T, [a for a, _ in k], [b for _, b in k])

# voice
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', D + '/audio/vo.mp3', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
vo = np.frombuffer(raw, np.float32).copy(); vo = hp(vo, 75); vo = X.compress(vo / np.abs(vo).max() * .9, .22, 2.6); vo = norm(vo, .82)
V = buf(); V[:min(N, len(vo))] += vo[:N, None]

# music: D minor, very sparse; it stops dead twice (after the crack, and at "nobody knows")
ev = []; n = lambda t, i, p, d, v, pan=0, g=1, **k: ev.append(dict(t=t, inst=i, pitch=p, dur=d, vel=v, pan=pan, gain=g, **k))
for t, p, d, v in [(2.7, 'D2', 4.2, .35), (7.0, 'D2', 7.8, .5), (15.0, 'Bb1', 4.8, .4), (20.0, 'D2', 8.4, .45), (28.5, 'D2', 2.8, .45), (31.3, 'F2', 1.7, .5), (33.0, 'G2', 3.1, .55), (36.2, 'A2', 2.9, .65), (39.2, 'D2', 5.4, .6), (44.8, 'Bb1', 4.6, .45), (49.4, 'G1', 4.2, .5), (55.2, 'D2', 7.2, .45), (62.5, 'Bb1', 5.4, .5), (68.0, 'G1', 3.0, .45), (71.1, 'A1', 3.8, .45), (75.0, 'D2', 2.2, .45)]: n(t, 'contrabass', p, d, v, 0, .8, attack=.35, release=.7)
for t, ps, d, v in [(7.1, ['D3', 'A3'], 7.4, .4), (15.1, ['Bb2', 'F3'], 4.6, .35), (20.1, ['D3', 'F3'], 8.2, .35), (31.3, ['F3'], 1.8, .4), (33.0, ['G3', 'Bb3'], 3.2, .45), (36.2, ['A3', 'E4'], 3.0, .55), (44.9, ['Bb2', 'D3'], 4.4, .35), (49.5, ['G2', 'D3'], 3.9, .45), (55.3, ['D3', 'A3'], 7.0, .4), (62.6, ['Bb2', 'F3'], 5.2, .45), (68.0, ['G2', 'D3'], 3.0, .4), (71.1, ['A2', 'E3'], 3.7, .4), (75.0, ['D3', 'Eb3'], 2.2, .4)]:
    for i, p in enumerate(ps): n(t, 'cellos', p, d, v, -.3 + .6 * i, .62, attack=.6, release=.9)
for t, p, d, v in [(2.8, 'D5', 2.6, .3), (5.35, 'Eb5', 1.4, .4), (10.7, 'A4', 3.4, .32), (12.8, 'Bb4', 1.7, .35), (28.5, 'A5', 2.6, .22), (39.3, 'Eb4', 5.0, .45), (51.7, 'Eb5', 1.9, .4), (58.8, 'F4', 3.4, .3), (75.05, 'Eb5', 2.1, .35)]: n(t, 'violins_trem', p, d, v, .25, .5, attack=.4, release=.5)
# solo violin: the only tune, for the coral, the bridge and the ending
for t, p, d, v in [(16.9, 'A4', 1.1, .4), (18.0, 'Bb4', .7, .4), (18.7, 'F4', 1.4, .4), (20.3, 'D4', 1.3, .4), (21.6, 'F4', .8, .4), (22.4, 'A4', 1.7, .45), (62.7, 'D5', 1.2, .5), (63.9, 'C5', 1.1, .45), (65.0, 'Bb4', 1.3, .5), (66.3, 'F4', 1.6, .45), (68.0, 'G4', 1.5, .45), (69.5, 'Eb4', 1.7, .4)]: n(t, 'violin', p, d, v, -.15, .46, attack=.08, release=.4)
for t in np.arange(33.0, 38.4, .5): n(t, 'cellos_pizz', 'D3' if int(t * 2) % 4 else 'A2', .4, .35 + (t - 33) * .06, .2, .6)
M = S.render(ev, dur=DUR, master=False) if 'master' in S.render.__code__.co_varnames else S.render(ev, dur=DUR)
M = S.room(M, size=.7, mix=.30)[:N]
gate = curve((0, 1), (14.4, 1), (53.45, 1), (53.62, 0), (55.1, 0), (55.3, 1), (77.0, 1), (77.2, .6)); M *= gate[:, None] * curve((0, 1), (31, 1), (33.2, .38), (38.5, .38), (40.2, .85))[:, None]

# effects
F = buf(); add(F, norm(hp(X.whoosh(.75), 60)) * .5, .12, .5)
tick = lambda f, d: bp(noise(d), f, f * 2.4) * np.exp(-t_(d) / (d * .22))
r = np.random.default_rng(3)
for k in range(34): add(F, norm(tick(r.uniform(900, 4200), r.uniform(.015, .06))), 1.30 + r.exponential(.09), r.uniform(.12, .5), r.uniform(-.4, .4))   # bones giving way
add(F, norm(X.crash()) * .4, 1.31, .35); add(F, X.thump(1, 48), 1.31, .9); add(F, S.hit('bass_drum', None, .7), 1.31, .7)
for k in range(7): add(F, norm(tick(r.uniform(1500, 5200), .03)), 1.75 + k * .11 + r.uniform(0, .06), .13 * (1 - k * .1), r.uniform(-.5, .5))
for t, g in [(5.33, .8), (28.5, .55), (31.42, .65), (33.0, .75), (36.2, .95), (58.85, .6)]: add(F, S.hit('bass_drum', None, .55 + g * .3), t, g); add(F, X.thump(1, 44), t, g * .7)
for a, b, n_ in [(31.3, 33.6, 26), (33.6, 38.0, 90), (65.0, 67.4, 34)]:                                                  # fragments settling
    for t in r.uniform(a, b, n_): f = r.uniform(1100, 3600); add(F, norm(tick(f, r.uniform(.02, .07))), t, r.uniform(.04, .15), r.uniform(-.7, .7))
for t in (6.45, 14.35, 19.4, 44.45, 49.2, 62.3, 74.15): add(F, norm(lp(X.whoosh(.6), 1800)), t, .20)
for t in (52.0, 52.75, 53.45): add(F, X.heartbeat(1), t, .55)                                                         # …and it stops
for t in (71.3, 71.72, 72.12, 72.5): [add(F, norm(tick(r.uniform(900, 3400), .04)), t + r.uniform(0, .06), .16, r.uniform(-.2, .2)) for _ in range(5)]
for t in np.arange(20.3, 26.4, .62): add(F, lp(X.clack(.7), 1500), t, .07, -.4); add(F, lp(X.clack(.66), 1500), t + .11, .06, -.35)   # the train
add(F, lp(X.crash(), 500), 39.56, .5); add(F, lp(X.crash(), 420), 40.25, .45); add(F, X.thump(1, 40), 39.56, .5)                                           # thunder
def bed(x, env, g, w=.35): e = curve(*env) * g; F[:, 0] += x * e; F[:, 1] += np.roll(x, int(.017 * SR)) * e
wt = norm(bp(brown(DUR + .1)[:N], 120, 1400)) * (.72 + .28 * np.sin(T * 1.3) * np.sin(T * .37 + 1)); wnd = norm(bp(noise(DUR + .1)[:N], 280, 900, 1)) * (.6 + .4 * np.sin(T * 2.1) * np.sin(T * .9)); deep = norm(lp(brown(DUR + .1)[:N], 160))
bed(wt, [(0, .25), (1.3, .25), (1.45, 0), (2.6, .1), (6.7, .3), (7.6, 1), (14.3, .8), (14.7, .15), (19.4, .15), (20, .8), (24.5, .9), (25.4, 1.5), (26.7, 1.9), (27.8, 1.4), (28.6, .5), (38, .7), (44, .8), (49.4, .8), (51.6, 1.3), (53.4, .5), (53.7, 0), (55.1, 0), (55.8, .8), (60, 1.2), (62, 1), (67, .7), (70.8, .4), (74.3, .5), (74.7, .1), (77.2, .25)], .17)
bed(wnd, [(38.9, 0), (39.3, 1.5), (41.1, 1.3), (42.2, .35), (44.5, 0)], .12); bed(norm(hp(noise(DUR + .1)[:N], 1600)), [(39.0, 0), (39.3, 1), (41.0, .9), (41.9, 0)], .075); bed(deep, [(2.6, 0), (4.5, .7), (6.6, .3), (14.6, .3), (15, .8), (19.4, .2), (39, .2), (41, .8), (44.4, .1), (50, .3), (53.4, .9), (53.6, 0), (75, 0), (77, .6)], .16)

rms = lambda x: np.sqrt(np.mean(x[np.abs(x).max(axis=1) > .003] ** 2))
M *= rms(V) / rms(M) * 10 ** (-10.5 / 20)
act = lp(np.abs(V[:, 0]), 4); duck = 1 - .28 * np.clip(act / .08, 0, 1); mix = V + (M + F * .62) * duck[:, None]
mix *= .5; mix = np.stack([limit(mix[:, c], .9) for c in (0, 1)], 1); mix[-240:] *= np.linspace(1, 0, 240)[:, None]
sf.write(D + '/build/audio.wav', mix, SR)
print('voice/music dB', round(20 * np.log10(rms(V) / rms(M)), 1), 'effects dB', round(20 * np.log10(rms(V) / rms(F * .62)), 1), 'peak', np.abs(mix).max()); print('\n'.join(S.credits(['contrabass', 'cellos', 'cellos_pizz', 'violins_trem', 'violin', 'bass_drum'])))
