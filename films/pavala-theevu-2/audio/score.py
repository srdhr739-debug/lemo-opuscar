"""Score, sound effects and voice. Every sound except the voice is synthesised here: no samples, no loops.
   From the library root: .venv/bin/python films/pavala-theevu-2/audio/score.py -> build/audio.wav (48 kHz stereo)"""
import os, sys, subprocess
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve
D = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); SR = 48000; DUR = 77.2; N = int(DUR * SR); T = np.arange(N) / SR
R = np.random.default_rng(11); U = R.uniform
tt = lambda d: np.arange(int(d * SR)) / SR
nz = lambda d: R.standard_normal(int(d * SR))
def flt(x, kind, f, o=2): return sosfilt(butter(o, f, kind, fs=SR, output='sos'), x)
lp = lambda x, f, o=2: flt(x, 'low', f, o); hp = lambda x, f, o=2: flt(x, 'high', f, o); bp = lambda x, a, b, o=2: flt(x, 'band', [a, b], o)
nm = lambda x, p=1.: x * p / (np.abs(x).max() + 1e-9)
rms1 = lambda x: x / (np.sqrt(np.mean(x ** 2)) + 1e-9)
cv = lambda *k: np.interp(T, [a for a, _ in k], [b for _, b in k])
def edge(x, a=.004, r=.02):
    a, r = int(a * SR), int(r * SR); x = x.copy(); x[:a] *= np.linspace(0, 1, a); x[-r:] *= np.linspace(1, 0, r); return x
bus = lambda: np.zeros((N + SR * 8, 2))
def put(b, x, t, g=1., pan=0.):
    i = int(t * SR)
    if i < 0: x = x[-i:]; i = 0
    x = x[:len(b) - i]; th = (pan + 1) * np.pi / 4
    b[i:i + len(x), 0] += x * g * np.cos(th) * 1.414; b[i:i + len(x), 1] += x * g * np.sin(th) * 1.414
def space(x, d, bright=5000, pre=.02):
    "a room or a hall: decaying noise, highs dying first, different in each ear"
    n = int(d * 1.3 * SR); t = np.arange(n) / SR; out = np.zeros_like(x)
    for c in (0, 1):
        ir = sum(rms1(f) * np.exp(-6.9 * t / (d * k)) * g for f, k, g in [(bp(R.standard_normal(n), 120, 600), 1, 1), (bp(R.standard_normal(n), 600, 2500), .75, .8), (bp(R.standard_normal(n), 2500, bright + 2501), .42, .45)])
        ir[:int(.004 * SR)] = 0; ir /= np.sqrt((ir ** 2).sum()); y = fftconvolve(x[:, c], ir)[:len(x)]; p = int(pre * SR); out[p:, c] = y[:-p]
    return out
M, Mw, F, Fw = bus(), bus(), bus(), bus()      # music dry and to the hall; effects dry and to the air

# ---------------------------------------------------------------- instruments
P = {k: i for i, k in enumerate(['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B'])}
hz = lambda s: 440 * 2 ** ((P[s[:-1]] + 12 * (int(s[-1]) + 1) - 69) / 12)
def piano(s, d=4., v=.5):
    "felt piano: stretched partials, two strings a hair apart, a soft hammer"
    f = hz(s); t = tt(d); x = np.zeros(len(t)); B = 4e-4 * (f / 260) ** 1.2; cut = 500 + 2200 * v + f * 1.2
    for n in range(1, 15):
        fn = f * n * np.sqrt(1 + B * n * n)
        if fn > 7000: break
        a = n ** -1.15 * np.exp(-fn / cut) * abs(np.sin(np.pi * n / 7.6) + .15); tau = 3.4 * (220 / f) ** .45 / (1 + .32 * (n - 1))
        for dt, w in ((-.00022, .55), (.00027, .45)): x += a * w * np.sin(2 * np.pi * fn * (1 + dt) * t + U(0, 6.28)) * (.72 * np.exp(-t / (tau * .32)) + .28 * np.exp(-t / tau))
    x = nm(x); k = lp(nz(.07), 700) * np.exp(-tt(.07) / .012); x[:len(k)] += nm(k, .10); return edge(x * v, .003, min(.5, d * .3))
def pluck(s, d=1.4, v=.5):
    "wooden thumb-piano"
    f = hz(s); t = tt(d); x = np.sin(2 * np.pi * f * t) * np.exp(-t / .34) + .30 * np.sin(2 * np.pi * f * 2.005 * t) * np.exp(-t / .13) + .16 * np.sin(2 * np.pi * f * 5.43 * t) * np.exp(-t / .035); k = bp(nz(.02), 900, 3000) * np.exp(-tt(.02) / .004); x[:len(k)] += nm(k, .12); return edge(x * v, .002, .1)
def pad(s, d, v=.5, a=1.3, r=1.6, cut=900):
    "warm air: many soft voices that drift against each other"
    f = hz(s); t = tt(d + r); L = []
    for c in (0, 1):
        x = np.zeros(len(t))
        for k in range(5):
            det = 1 + U(-.0032, .0032); w = 2 * np.pi * f * det * t + .25 * np.sin(2 * np.pi * U(.08, .25) * t + U(0, 6.28)) ; p0 = U(0, 6.28)
            for n in range(1, 9): x += np.sin(n * (w + p0)) * n ** -1.1 * np.exp(-f * n / cut)
        L.append(x * (1 + .12 * np.sin(2 * np.pi * U(.1, .2) * t + U(0, 6))))
    e = np.clip(t / a, 0, 1) ** 1.5 * np.clip((d + r - t) / r, 0, 1) ** 1.5; m = max(np.abs(L[0]).max(), np.abs(L[1]).max()); return [l / m * e * v * .8 for l in L]
def bell(s, v=.3, d=2.4):
    f = hz(s); t = tt(d); return edge(v * sum(a * np.sin(2 * np.pi * f * r * t) * np.exp(-t / q) for r, a, q in [(1, 1, .9), (2.0, .35, .5), (3.01, .18, .25), (4.2, .07, .1)]), .006, .2)
def boom(v=1., f=42, d=2.6):
    "deep cinema hit, with enough upper body to be heard on a phone"
    t = tt(d); ph = 2 * np.pi * np.cumsum(f * (1 + 2.2 * np.exp(-t / .035))) / SR; x = np.tanh(2.4 * np.sin(ph) * np.exp(-t / (d * .22))) * .8 + nm(lp(nz(d), 420)) * np.exp(-t / .11) * .55 + nm(bp(nz(d), 300, 1500)) * np.exp(-t / .03) * .25; return edge(nm(x, v), .001, .3)
def swell(d, v=1., lo=250, hi=3500):
    "air drawn in, up to a cut"
    t = tt(d); u = t / d; a, b, c = (nm(bp(nz(d), lo * k, lo * k * 2.6)) for k in (1, 2.8, 7)); return edge(nm(a * (1 - u) + b * np.sin(np.pi * u) + c * u ** 2) * u ** 2.6 * v, .01, .025)
def mus(x, t, g=1., pan=0., wet=.5): put(M, x, t, g, pan); put(Mw, x, t, g * wet, pan * .5)
def pads(ch, t, d, v=.16, **k):
    for s in ch.split():
        l, r = pad(s, d, v, **k); put(M, l, t, .62, -.8); put(M, r, t, .62, .8); put(Mw, l, t, .3, -.6); put(Mw, r, t, .3, .6)
def tune(seq, v=.42, pan=-.1, wet=.6):
    for t, s, d in seq: mus(piano(s, d + 1.8, v * U(.92, 1.06)), t, 1, pan, wet)

# ---------------------------------------------------------------- the score, D minor turning to F when something lives
pads('D2 A2', -.3, 1.1, .20, a=.3, r=.25); mus(boom(.8, 40), 1.29, .8)
pads('D2 D3 Eb3', 2.0, 2.7, .15, a=1.8, r=.35)                                         # dread under his face
mus(swell(1.5, .5), 3.72, .7); mus(boom(1, 38, 3), 5.28, 1.)
mus(piano('D2', 4, .8), 5.28, .8); mus(piano('Ab2', 4, .5), 5.30, .5)
pads('D2 A2 F3 A3', 7.0, 3.2, .17, a=1.2); mus(boom(.7, 44), 7.12, .7)
tune([(7.2, 'A4', 1.2), (7.95, 'D5', 1), (8.7, 'C5', 1), (9.45, 'A4', 1.6)], .34)
def puls(t0, t1, pat, v0, v1, step=.375, pan=.3):
    for i, t in enumerate(np.arange(t0, t1 - .05, step)): u = (t - t0) / (t1 - t0); mus(pluck(pat.split()[i % len(pat.split())], 1.2, (v0 + (v1 - v0) * u) * (1.15 if i % 4 == 0 else .8)), t, 1, pan * (1 if i % 2 else -1), .45)
puls(10.6, 12.8, 'D4 A4 F4 A4', .20, .24); pads('D3 F3', 10.6, 1.9, .13, a=.6, r=.5)
mus(piano('Bb2', 3, .5), 12.8, .7); mus(piano('E3', 3, .4), 12.8, .6); tune([(13.55, 'Bb4', 1.5)], .30)          # ...nobody knows
pads('Bb2 F3 D4', 15.1, 2.0, .15, a=.5, r=1); tune([(15.2, 'D5', .8), (15.95, 'F4', 1)], .34)
pads('G2 D3 Bb3', 17.0, 2.8, .17, a=.8, r=.8); tune([(16.95, 'G4', 1), (17.95, 'D5', .7), (18.65, 'Bb4', .7), (19.3, 'A4', 1)], .36)
for t, c in [(20.1, 'F2 C3 A3 C4'), (22.3, 'Bb2 F3 D4'), (24.6, 'C3 G3 E4'), (26.5, 'F2 C3 A3')]: pads(c, t, 2.0, .16, a=.7, r=1.)  # the bridge, warm
puls(20.1, 26.3, 'F4 C5 A4 C5 F4 D5 Bb4 D5', .13, .17); tune([(20.2, 'C5', 1.2), (21.7, 'A4', .7), (22.4, 'D5', 1.2), (23.7, 'C5', .8), (24.7, 'G4', 1.6)], .34)
# ten years in ten seconds: one layer more each time
pads('D2 A2', 28.4, 2.7, .18, a=.6); mus(boom(.7), 28.45, .6)
puls(28.5, 31.3, 'D4 A3', .15, .17, .75); puls(31.35, 32.9, 'F4 C4 A4 C4', .18, .22); puls(32.95, 36.0, 'G4 D4 Bb4 D4', .20, .26); puls(36.1, 39.0, 'A4 E4 Db5 E4 A4 E5 Db5 E4', .24, .34, .1875)
pads('F2 C3 A3', 31.35, 1.4, .19, a=.3, r=.5); pads('G2 D3 Bb3', 32.95, 2.9, .20, a=.3, r=.5); pads('A2 E3 A3 Db4', 36.1, 2.9, .24, a=.3, r=.3, cut=1400)
for t, g in [(31.35, .7), (32.95, .8), (36.1, .9), (37.2, 1)]: mus(boom(g), t, .8)
for i, t in enumerate(np.arange(32.95, 39.1, .75)): mus(boom(.5, 55, .7), t, .22 + .035 * i)
mus(swell(1.2, .6), 35.0, .55); mus(swell(1.6, .8), 37.6, .7)
mus(boom(1, 36, 3), 39.22, .7); pads('D2 Ab2 D3', 39.2, 1.7, .18, a=.2, r=.5)
pads('D3 A3 E4', 41.3, 3.1, .13, a=1.0); tune([(41.5, 'E5', 1.3), (43.0, 'D5', 1.4)], .26)
pads('Bb2 F3', 44.8, 2.1, .15, a=.6); pads('G2 D3 Bb3', 46.9, 2.5, .16, a=.6); puls(45.0, 49.3, 'D4 Bb3 F4 Bb3', .12, .15, .5625); tune([(46.8, 'D5', 1), (48.0, 'Bb4', 1.4)], .30)
pads('A2 E3 G3', 49.5, 1.9, .17, a=.5, r=.5); puls(49.6, 51.5, 'A3 E4 G4 E4', .16, .24, .25); mus(swell(1.0, .6), 50.55, .6)
mus(boom(.9, 40), 51.58, .7); pads('D2 Ab2 C3', 51.5, 1.7, .18, a=.4, r=.2); mus(swell(1.1, .7), 52.5, .8)                 # where from? ... cut
mus(piano('D2', 1.6, .5), 53.72, .5)
# the dying island: the film's one real melody
for t, c in [(55.2, 'D2 A2 F3'), (57.3, 'Bb2 F3 D4'), (59.1, 'G2 D3 Bb3'), (61.0, 'A2 E3 A3'), (62.7, 'D2 A2 D3 F3')]: pads(c, t, 1.9, .17, a=.6, r=.9)
tune([(55.3, 'A4', 1), (56.1, 'D5', 1.4), (57.35, 'F5', .9), (58.1, 'E5', .6), (58.7, 'D5', 1), (59.6, 'Bb4', .7), (60.2, 'D5', .9), (61.05, 'Db5', .8), (61.8, 'E5', .8), (62.7, 'D5', 1), (63.6, 'A4', .7), (64.2, 'F4', 1)], .42)
tune([(55.3, 'D3', 2), (57.35, 'Bb2', 1.6), (59.1, 'G2', 1.8), (61.05, 'A2', 1.5), (62.7, 'D2', 2.2)], .36, .15); mus(boom(.8, 38), 58.85, .6)
pads('Bb2 F3 D4', 65.0, 1.2, .18, a=.5, r=.6); pads('F2 C3 A3 F4', 66.1, 1.8, .20, a=.5, r=.8, cut=1300); tune([(65.1, 'D5', .6), (65.6, 'F5', .5), (66.1, 'A5', 1.5)], .40); tune([(66.1, 'F3', 2)], .36, .1)
pads('D3 F3 Bb3', 68.0, 1.5, .15, a=.5, r=.6); pads('A2 E3 A3', 69.6, 1.4, .15, a=.4, r=.6); tune([(68.1, 'D5', .8), (68.9, 'F5', .8), (69.65, 'E5', 1.5)], .36); tune([(68.1, 'Bb2', 1.5), (69.65, 'A2', 1.5)], .34, .1)
pads('D3 A3', 71.1, 3.6, .11, a=.8, r=.6); tune([(71.2, 'A4', 1), (72.9, 'C5', 1)], .24)
pads('G2 D3 A3 C4', 75.0, 1.9, .18, a=.5, r=.4); tune([(75.0, 'A4', .8), (75.75, 'C5', .7), (76.5, 'E5', 1)], .36); mus(boom(.6, 42), 75.0, .5)
gate = cv((0, 1), (4.95, 1), (5.12, .12), (5.25, .12), (5.28, 1), (14.2, 1), (14.7, .25), (15.0, .25), (15.1, 1), (53.52, 1), (53.62, .0), (53.68, 0), (53.72, 1), (77.2, 1))

# ---------------------------------------------------------------- effects: small physical models
def bone(big=.5, v=1.):
    "one dry coral stick knocking on another"
    d = .05 + .10 * big; t = tt(d); f = (4200 - 3000 * big) * U(.8, 1.25); x = sum(a * np.sin(2 * np.pi * f * r * U(.97, 1.03) * t + U(0, 6)) * np.exp(-t / (q * (.006 + .014 * big))) for r, a, q in [(1, 1, 1), (1.58, .7, .8), (2.24, .6, .6), (3.17, .35, .4), (4.6, .2, .3)]); x += nm(hp(nz(d), 1500)) * np.exp(-t / .0025) * .9; return edge(nm(x, v), .0004, .01)
def rubble(t0, t1, n, g, big=(.05, .7), shape=None, wet=.25, w=.7):
    for t in np.sort(U(0, 1, n) if shape is None else shape(n)): x = bone(U(*big), 1.6 * U(.25, 1) ** 1.6); p = U(-w, w); q = t0 + (t1 - t0) * t; put(F, x, q, g, p); put(Fw, x, q, g * wet, p)
early = lambda n: np.clip(R.exponential(.17, n), 0, 1)
def crunch(t, g=1., pan=0.):
    "weight going down through a pile of dry sticks"
    rubble(t - .02, t + .34, 70, .30 * g, (.1, .9), early, .2, .35); d = .3; q = tt(d); x = nm(bp(nz(d), 500, 5000)) * (R.random(len(q)) ** 10 + .12) * np.exp(-q / .07); put(F, nm(x), t, .5 * g, pan); put(F, nm(lp(nz(.25), 200)) * np.exp(-tt(.25) / .05), t, .8 * g, pan)
def bubble(f, v=1.):
    d = min(.25, 40 / f + .02); t = tt(d); rise = U(.5, 2.5); ph = 2 * np.pi * np.cumsum(f * (1 + rise * t / d * .6)) / SR; return edge(np.sin(ph) * np.exp(-t / (d * .25)) * v, .0015, .004)
def bubbles(t0, t1, n, g, f=(250, 1800), shape=None, wet=.3, w=.8):
    for u in (U(0, 1, n) if shape is None else shape(n)): x = bubble(np.exp(U(np.log(f[0]), np.log(f[1]))), U(.15, 1) ** 2); p = U(-w, w); q = t0 + (t1 - t0) * u; put(F, x, q, g, p); put(Fw, x, q, g * wet, p)
def splash(t, g=1., big=.5, pan=0.):
    d = .7 + big; q = tt(d); x = nm(bp(nz(d), 350, 2200)) * np.exp(-q / (.10 + .12 * big)) + .7 * nm(hp(nz(d), 2500)) * np.clip(q / .03, 0, 1) * np.exp(-q / (.16 + .2 * big)); x *= .75 + .25 * lp(R.standard_normal(len(q)), 40) * 20; x = edge(nm(x), .003, .1); put(F, x, t, .55 * g, pan); put(Fw, x, t, .2 * g, pan)
    put(F, nm(lp(nz(.4), 240)) * np.exp(-tt(.4) / .07), t, .5 * g * big, pan); bubbles(t + .03, t + d, int(30 + 50 * big), .16 * g, (300, 2600), early)
def wave(d=5., v=1.):
    "one wave: the draw, the break, the foam running out"
    q = tt(d); u = q / d; b = .36; a = nm(bp(nz(d), 120, 520)) * np.exp(-((u - b + .04) / .15) ** 2); m = nm(bp(nz(d), 500, 2400)) * np.where(u < b, np.exp(-((u - b) / .09) ** 2), np.exp(-(u - b) / .20)); h = nm(hp(nz(d), 2800)) * np.where(u < b, np.exp(-((u - b) / .05) ** 2), np.exp(-(u - b) / .26)) * (.55 + .9 * R.random(len(q)) ** 6)
    return edge((a * .9 + m * .75 + h * .42) * v, .2, .4)
S = [bus()[:, 0] for _ in range(2)]
for c in (0, 1):                                                                       # a sea, long enough for the whole film
    t = -2.
    while t < DUR: d = U(4.2, 6.5); x = wave(d, U(.6, 1)); i = max(0, int(t * SR)); x = x[max(0, -int(t * SR)):]; S[c][i:i + len(x)] += x; S[1 - c][i:i + len(x)] += x * .45; t += U(1.7, 3.0)
sea = rms1(np.stack(S, 1)[:N]); lull = rms1(np.stack([bp(nz(DUR), 140, 900) for _ in 'ab'], 1)[:N]); sea = sea * .9 + lull * .3
under = rms1(np.stack([lp(nz(DUR), 230, 3) for _ in 'ab'], 1)[:N]) * (1 + .3 * np.sin(T * .9))[:, None]
slow = lambda f: np.interp(T, np.arange(0, DUR + 1 / f, 1 / f), U(.35, 1, int(DUR * f) + 2)[:len(np.arange(0, DUR + 1 / f, 1 / f))])
wind = np.stack([rms1(bp(nz(DUR), 260, 950)[:N]) * slow(1.1) for _ in 'ab'], 1)
def bed(x, g, *k): F[:N] += x * (cv(*k) * g * .52)[:, None]
bed(sea, .060, (0, .7), (1.2, .7), (2, .28), (5.1, .28), (5.2, .0), (7.0, .1), (7.8, 1), (10.5, 1.1), (10.7, .5), (16.7, .5), (16.9, 0), (20, 0), (20.3, .5), (28.3, .5), (28.6, .75), (39.1, .8), (39.3, .5), (41.1, .5), (41.9, .7), (44.5, .6), (44.8, 0), (49.4, 0), (49.7, 1.3), (51.4, 1.3), (51.6, 0), (55.1, 0), (55.8, .9), (62.5, 1.3), (64.8, 1), (65.3, .45), (67.9, .4), (70.9, .35), (74.9, .5), (76.6, .9), (77.2, 1))
bed(under, .085, (16.75, 0), (16.95, 1), (20.0, 1), (20.2, 0), (44.6, 0), (44.8, 1), (49.4, 1), (49.6, 0), (51.5, 0), (51.7, 1.2), (53.5, 1.2), (53.64, 0))
bed(wind, .035, (0, .6), (2, .5), (7, .4), (8.2, 1.3), (10.4, 1.3), (10.7, .5), (16.8, .3), (16.9, 0), (20, 0), (20.2, .8), (26.3, .7), (28.3, .5), (38.8, .5), (39.25, 4.2), (41, 4), (41.9, .7), (44.6, .6), (44.8, 0), (65, 0), (65.3, .5), (77.2, .6))
def whoosh(t, d, g, pan=0., lo=300):
    q = tt(d); u = q / d; x = (nm(bp(nz(d), lo, lo * 3)) + .5 * nm(bp(nz(d), lo * 3, lo * 9)) * u) * np.sin(np.pi * u ** 1.3) ** 2; put(F, x, t, g, pan); put(Fw, x, t, g * .3, pan)
def cloth(t, d, g):
    q = tt(d); x = nm(bp(nz(d), 700, 4200)) * np.clip(lp(R.standard_normal(len(q)), 18) * 45, 0, 1.2) * np.sin(np.pi * q / d); put(F, nm(x), t, g, U(-.2, .2))
def breath(t, d, g, inn=True):
    q = tt(d); u = q / d; x = sum(a * nm(bp(nz(d), f * .8, f * 1.25)) for f, a in [(700, .6), (1500, 1), (2700, .7)]); e = np.sin(np.pi * u ** (1.7 if inn else .55)) ** 1.5; put(F, edge(nm(x) * e, .02, .03), t, g); put(Fw, nm(x) * e, t, g * .15)
# 1 the foot
whoosh(.05, .62, .22, .2); cloth(.0, .6, .16); whoosh(1.10, .22, .30); crunch(1.29, 1.25); rubble(1.45, 2.15, 26, .22, (.05, .6), early)
# 2 his face
breath(1.98, .42, .15)
def heart(t, g):
    for dt, f, a in ((0, 58, 1), (.17, 50, .7)): q = tt(.3); put(F, np.tanh(2.2 * np.sin(2 * np.pi * f * q * (1 + .5 * np.exp(-q / .03))) * np.exp(-q / .07)) * a, t + dt, g)
for t, g in [(2.75, .24), (3.5, .28), (4.2, .33), (4.8, .4), (52.1, .3), (52.75, .36), (53.25, .42)]: heart(t, g)
# 3 the hand of bones
rubble(5.25, 5.75, 20, .26, (.5, 1), early); q = tt(1.1); put(F, nm(bp(nz(1.1), 1800, 6000)) * np.exp(-q / .35) * (.4 + .6 * R.random(len(q)) ** 4), 5.3, .16)    # sand sliding off
# 4 up into the sky
whoosh(7.0, 3.2, .34, 0, 220)
# 5-6 the piece of coral
rubble(15.17, 15.5, 6, .22, (.4, .9), early); whoosh(15.15, .5, .14, .3)
# 7 under the sea; the colour drains away
splash(16.84, 1.1, .9); bubbles(16.95, 19.9, 60, .13, (220, 1100)); rubble(17.8, 19.2, 90, .07, (0, .22), None, .6)
# 8-10 the bridge: train, wind, the current
def clack(v):
    d = .22; q = tt(d); x = sum(a * np.sin(2 * np.pi * f * U(.98, 1.02) * q + U(0, 6)) * np.exp(-q / k) for f, a, k in [(310, 1, .03), (690, .8, .024), (1240, .5, .016), (2150, .35, .010)]) + 1.3 * nm(lp(nz(d), 170)) * np.exp(-q / .035) + .6 * nm(bp(nz(d), 800, 4000)) * np.exp(-q / .006); return edge(nm(x, v), .0008, .02)
tr = cv((20.1, 0), (20.5, .35), (23.3, .6), (23.5, 1), (25.4, .9), (26.35, .35), (27.4, 0))
for t in np.arange(20.3, 27.2, .86):
    for dt, a in ((0, 1), (.105, .9), (.335, .85), (.44, .75)): g = np.interp(t, T, tr); x = clack(a * U(.85, 1)); p = np.interp(t, [20, 27], [-.5, .5]); put(F, x, t + dt, .62 * g, p); put(Fw, x, t + dt, .22 * g, p)
rl = rms1(bp(nz(DUR), 70, 420)[:N]) * (1 + .35 * np.sin(T * 2 * np.pi * 4.65)); F[:N] += (rl * tr * .05)[:, None]
q = tt(1.5); horn = sum(a * np.sin(2 * np.pi * f * n * q + .8 * np.sin(2 * np.pi * 5 * q) * .1) * n ** -1.2 for f, a in ((311, 1), (370, .9)) for n in range(1, 7)); horn = lp(nm(horn) * np.clip(q / .09, 0, 1) * np.clip((1.5 - q) / .25, 0, 1), 1500); put(F, horn, 20.12, .035, -.5); put(Fw, horn, 20.12, .12, -.5)
bubbles(20.3, 23.3, 110, .045, (350, 1500)); bubbles(23.35, 26.5, 420, .11, (260, 1700)); bubbles(26.4, 28.45, 520, .17, (240, 1900))
cur = np.stack([rms1(bp(nz(DUR), 380, 2600)[:N]) * slow(3.1) for _ in 'ab'], 1); bed(cur, .070, (20.1, 0), (20.4, .25), (23.3, .3), (23.6, .8), (26.4, 1.2), (27.3, 2.6), (28.2, 2.2), (28.6, 0), (49.4, 0), (49.8, .9), (51.3, 1), (51.6, 0), (58.6, 0), (60, .9), (62.3, 1.3), (62.9, .2), (65, 0))
for t in (23.9, 24.75, 25.6): put(F, nm(lp(nz(.2), 700)) * np.exp(-tt(.2) / .03), t, .16, .4)                         # water slapping the boat
# 11 the years rise out of the sea
for t, b in ((28.45, .4), (31.35, .5), (32.95, .6), (36.12, .7)): splash(t, 1.15, b)
for t in (30.85, 32.72, 35.85): bubbles(t, t + .55, 28, .15, (200, 900), early); whoosh(t - .1, .4, .1, 0, 200)
rubble(31.45, 32.3, 24, .24, (.3, .9), early); rubble(33.0, 34.3, 110, .17, (.15, .8)); rubble(36.25, 38.2, 380, .17, (.1, .9), lambda n: np.clip(R.beta(2, 2.2, n), 0, 1)); rubble(38.1, 39.0, 40, .12, (.1, .6), early)
# 12 the storm
def thunder(t, g, pan, near=1.):
    for k in range(int(9 * near)): dt = R.exponential(.07); d = .25; q = tt(d); x = nm(bp(nz(d), 500, 6500)) * np.exp(-q / U(.012, .06)); put(F, x, t + dt, .42 * g * U(.4, 1), pan + U(-.3, .3)); put(Fw, x, t + dt, .25 * g, pan)
    d = 3.2; q = tt(d); e = np.interp(q, np.linspace(0, d, 26), U(.25, 1, 26)) * np.exp(-q / .95) * np.clip(q / .03, 0, 1); x = nm(nm(lp(nz(d), 110)) + .75 * nm(bp(nz(d), 110, 420)) + .22 * nm(bp(nz(d), 420, 1100)) * np.exp(-q / .4)) * e; put(F, np.tanh(x * 2), t + .02, .62 * g, pan * .5); put(Fw, x, t + .02, .35 * g, pan)
thunder(39.52, 1.9, -.35); thunder(40.16, 1.7, .4); thunder(40.92, .7, -.4, .3)
rain = np.stack([rms1(hp(nz(DUR), 1400)[:N]) * .55 + rms1(bp(nz(DUR), 300, 1400)[:N]) * .45 + rms1(bp((R.random(N) > .9985) * R.standard_normal(N), 1200, 6000)) * .5 for _ in 'ab'], 1); bed(rain, .085, (39.05, 0), (39.25, 1), (40.9, 1), (41.5, .25), (41.9, 0))
# 13-17
cloth(41.5, .5, .09); bubbles(44.75, 49.3, 80, .11, (200, 1000)); splash(44.66, .6, .6); rubble(46.9, 48.6, 14, .06, (.3, .8), None, 1.)
rubble(49.6, 51.4, 130, .12, (.1, .8)); rubble(51.6, 52.4, 130, .11, (.05, .6), lambda n: R.beta(3, 2, n), .9); rubble(52.9, 53.55, 90, .10, (.05, .5), early, .9); whoosh(51.6, .8, .2); whoosh(52.85, .7, .24)
breath(54.45, .6, .10, False)
# 18-19 the island the sea is eating
q = tt(3.6); x = nm(bp(nz(3.6), 60, 330)) * np.sin(np.pi * q / 3.6) ** 1.3; put(F, np.tanh(2 * x), 58.9, .30); bubbles(59.5, 62.4, 150, .10, (160, 800)); splash(60.5, .45, .8, -.4); splash(61.6, .5, .8, .4)
def creak(t, d, f, g, pan=0.):
    q = tt(d); rate = np.interp(q, [0, d * .5, d], [22, 46, 18]) * (1 + .15 * np.interp(q, np.linspace(0, d, 12), U(-1, 1, 12))); ph = np.cumsum(rate) / SR; imp = (np.diff(np.floor(ph), prepend=0) > 0) * U(.5, 1, len(q)); x = sum(a * bp(imp, f * r * .96, f * r * 1.04, 1) for r, a in ((1, 1), (1.9, .7), (3.3, .5))); put(F, nm(x) * np.sin(np.pi * q / d) ** .6, t, g, pan); put(Fw, nm(x), t, g * .2, pan)
creak(62.9, .9, 420, .16, -.15); whoosh(63.5, .6, .18, 0, 500); splash(64.0, .8, .8, .0); bubbles(64.1, 65.0, 50, .12, (180, 800), early)
# 20 something green
for t, d, f in ((65.45, .5, 900), (66.05, .4, 1150)): creak(t, d, f, .07, .1)
for t in (65.35, 66.3, 66.62, 66.9): x = bubble(U(600, 1000), .8); put(F, x, t, .16, U(-.3, .3)); put(Fw, x, t, .1)
rubble(65.15, 65.6, 7, .14, (.05, .4), early)
for i, s in enumerate('F5 A5 C6 F6 A6'.split()): put(Fw, bell(s), 66.1 + i * .13, .11, -.4 + .2 * i); put(F, bell(s), 66.1 + i * .13, .13, -.4 + .2 * i)
# 21-24 his tears, and down on his heels
breath(67.72, .35, .09); x = bubble(1250, 1.); put(F, x, 70.82, .22); put(Fw, x, 70.82, .35); breath(70.72, .33, .07, False)
cloth(71.08, .85, .20); crunch(71.3, .34, -.2); crunch(71.98, .5, .15); rubble(72.2, 73.1, 14, .12, (.1, .6)); rubble(74.75, 75.05, 5, .12, (.1, .5)); cloth(74.9, .5, .11)

# ---------------------------------------------------------------- mix
raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', D + '/audio/vo.mp3', '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
vo = np.frombuffer(raw, np.float32).astype(float); sys.path.insert(0, os.path.join(D, '..', '..'))
from core.audio import sfx as X
vo = hp(vo, 75); vo = X.compress(vo / np.abs(vo).max() * .9, .22, 2.6); vo = nm(vo, .82); V = np.zeros(N); V[:min(N, len(vo))] = vo[:N]
talk = np.clip(lp(np.abs(V), 5) / .07, 0, 1); act = np.abs(V) > .01; level = lambda x: np.sqrt(np.mean(x[:N][talk > .5] ** 2)); db = lambda a: 10 ** (a / 20)
Mu = (M + space(Mw, 2.8, 4500) * 1.1)[:N]; Mu = np.stack([hp(Mu[:, c], 32) for c in (0, 1)], 1) * gate[:, None]; Fx = (F + space(Fw, 1.9, 6000) * .9)[:N]; Fx = np.stack([hp(Fx[:, c], 34) for c in (0, 1)], 1)
Fx *= (1 - cv((53.5, 0), (53.64, 1), (55.1, 1), (55.2, 0)) * .55)[:, None]
v = level(V); Mu *= v * db(-11.5) / np.sqrt(np.mean(Mu ** 2)); Fx *= v * db(-8.5) / np.sqrt(np.mean(Fx ** 2))
mid = lambda x: np.stack([x[:, c] - .30 * bp(x[:, c], 900, 3200, 1) * talk for c in (0, 1)], 1)     # make room for the words where words live
mix = V[:, None] + mid(Mu) * (1 - .30 * talk)[:, None] + mid(Fx) * (1 - .30 * talk)[:, None]
def lufs(x):
    sf.write(D + '/build/_t.wav', x, SR, subtype='FLOAT'); e = subprocess.run(['ffmpeg', '-hide_banner', '-i', D + '/build/_t.wav', '-af', 'ebur128', '-f', 'null', '-'], capture_output=True, text=True).stderr; os.remove(D + '/build/_t.wav'); return float(e.rsplit('I:', 1)[1].split()[0])
for _ in range(2): mix *= db(-14.8 - lufs(mix)); mix = np.stack([X.limit(mix[:, c], .84) for c in (0, 1)], 1)
mix[-int(.12 * SR):] *= np.linspace(1, 0, int(.12 * SR))[:, None]; sf.write(D + '/build/audio.wav', mix, SR); sf.write(D + '/build/bed.wav', Mu + Fx, SR); sf.write(D + '/build/fx.wav', Fx, SR); sf.write(D + '/build/mu.wav', Mu, SR)
print('LUFS', lufs(mix), 'peak', np.abs(mix).max(), 'voice over music', 20 * np.log10(v / level(Mu.mean(1))), 'over effects', 20 * np.log10(v / level(Fx.mean(1))))
