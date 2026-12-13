"""Traces the render's silhouette into smooth closed paths on a 512 grid. trace.py RENDER OUT.json [points]"""
import sys, json
import numpy as np
from PIL import Image
a = np.asarray(Image.open(sys.argv[1]).convert('RGBA'))[..., 3] > 127
H, W = a.shape; p = np.pad(a, 1)
edges = {}
def add(mask, start, end):
    ys, xs = np.nonzero(mask)
    for y, x in zip(ys.tolist(), xs.tolist()): edges.setdefault((x + start[0], y + start[1]), []).append((x + end[0], y + end[1]))
inside = p[1:-1, 1:-1]
add(inside & ~p[:-2, 1:-1], (0, 0), (1, 0)); add(inside & ~p[1:-1, 2:], (1, 0), (1, 1)); add(inside & ~p[2:, 1:-1], (1, 1), (0, 1)); add(inside & ~p[1:-1, :-2], (0, 1), (0, 0))
loops = []
while edges:
    start = next(iter(edges)); at = start; loop = []
    while True:
        loop.append(at); nxt = edges[at].pop()
        if not edges[at]: del edges[at]
        at = nxt
        if at == start: break
    loops.append(np.array(loop, float))
loops = [l for l in loops if len(l) > 60]; loops.sort(key=len, reverse=True)
def smooth(l, sigma):
    n = len(l); k = np.exp(-.5 * (np.minimum(np.arange(n), n - np.arange(n)) / sigma) ** 2); k /= k.sum()
    return np.stack([np.real(np.fft.ifft(np.fft.fft(l[:, i]) * np.fft.fft(k))) for i in (0, 1)], 1)
def resample(l, n):
    c = np.vstack([l, l[:1]]); d = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(c, axis=0).T))]); t = np.linspace(0, d[-1], n, endpoint=False)
    return np.stack([np.interp(t, d, c[:, i]) for i in (0, 1)], 1)
allp = np.vstack(loops); lo, hi = allp.min(0), allp.max(0); size = (hi - lo).max(); k = 472 / size; off = (512 - (hi - lo) * k) / 2 - lo * k
N = int(sys.argv[3]) if len(sys.argv) > 3 else 96
out = []
for l in loops:
    s = smooth(l, W / 320); n = max(10, round(N * len(l) / len(loops[0]))); q = resample(s, n) * k + off
    d = f'M{q[0][0]:.1f} {q[0][1]:.1f}'
    for i in range(n):
        p0, p1, p2, p3 = q[i - 1], q[i], q[(i + 1) % n], q[(i + 2) % n]; c1 = p1 + (p2 - p0) / 6; c2 = p2 - (p3 - p1) / 6
        d += f'C{c1[0]:.1f} {c1[1]:.1f} {c2[0]:.1f} {c2[1]:.1f} {p2[0]:.1f} {p2[1]:.1f}'
    out.append(d + 'Z')
json.dump(dict(paths=out, scale=k, offset=off.tolist(), source=[W, H]), open(sys.argv[2], 'w'))
print(len(loops), [len(l) for l in loops], 'chars', sum(map(len, out)), 'scale', k, 'offset', off)
