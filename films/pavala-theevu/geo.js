import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry } from '/core/lib.js';
// one tapered, knobbly limb with a rounded tip
function limb(a, dir, len, r0, r1, R, seg = 7, rad = 8) {
  const p = a.clone(), d = dir.clone().normalize(), pts = [], pos = [], idx = [];
  const bend = new THREE.Vector3(R() - .5, R() - .5, R() - .5).multiplyScalar(.5);
  for (let i = 0; i <= seg; i++) { pts.push([p.clone(), d.clone(), (r0 + (r1 - r0) * i / seg) * (1 + (R() - .5) * .22)]); p.addScaledVector(d, len / seg); d.addScaledVector(bend, 1 / seg).normalize(); }
  const [lp, ld, lr] = pts[seg]; pts.push([lp.clone().addScaledVector(ld, lr * .6), ld, lr * .75], [lp.clone().addScaledVector(ld, lr * .95), ld, lr * .02]);
  const [fp, fd, fr] = pts[0]; pts.unshift([fp.clone().addScaledVector(fd, -fr * .15), fd, fr * .05]);
  const ref = Math.abs(dir.y) > .9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  for (const [q, t, r] of pts) { const u = new THREE.Vector3().crossVectors(t, ref).normalize(), v = new THREE.Vector3().crossVectors(t, u);
    for (let k = 0; k < rad; k++) { const th = k / rad * 6.28318; pos.push(q.x + (u.x * Math.cos(th) + v.x * Math.sin(th)) * r, q.y + (u.y * Math.cos(th) + v.y * Math.sin(th)) * r, q.z + (u.z * Math.cos(th) + v.z * Math.sin(th)) * r); } }
  for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < rad; k++) { const A = i * rad + k, B = i * rad + (k + 1) % rad, C = A + rad, D = B + rad; idx.push(A, B, C, B, D, C); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return [g, pts];
}
// a broken Acropora fragment about 1 unit long, centred
export function coral(seed, rad = 8, sg = 7) {
  const R = mulberry(seed), gs = [], [m, pts] = limb(new THREE.Vector3(-.5, 0, 0), new THREE.Vector3(1, (R() - .5) * .4, (R() - .5) * .4), .95, .125, .075, R, sg, rad); gs.push(m);
  const n = 1 + Math.floor(R() * 4);
  for (let i = 0; i < n; i++) { const [q] = pts[2 + Math.floor(R() * (sg - 2))], a = R() * 6.28; gs.push(limb(q, new THREE.Vector3(.55 + R() * .5, Math.cos(a), Math.sin(a)), .16 + R() * .34, .078, .05, R, sg > 5 ? 4 : 2, rad)[0]); }
  const g = mergeGeometries(gs); g.computeBoundingSphere(); return g;
}
// surface nets over a signed distance function
export function sdfMesh(f, lo, hi, n) {
  const s = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / n, N = [0, 1, 2].map(i => Math.ceil((hi[i] - lo[i]) / s) + 1), id = (x, y, z) => x + N[0] * (y + N[1] * z);
  const v = new Float32Array(N[0] * N[1] * N[2]);
  for (let z = 0; z < N[2]; z++) for (let y = 0; y < N[1]; y++) for (let x = 0; x < N[0]; x++) v[id(x, y, z)] = f(lo[0] + x * s, lo[1] + y * s, lo[2] + z * s);
  const vi = new Int32Array(v.length).fill(-1), pos = [], idx = [];
  for (let z = 0; z < N[2] - 1; z++) for (let y = 0; y < N[1] - 1; y++) for (let x = 0; x < N[0] - 1; x++) {
    let c = 0, px = 0, py = 0, pz = 0;
    const e = (x0, y0, z0, x1, y1, z1) => { const a = v[id(x + x0, y + y0, z + z0)], b = v[id(x + x1, y + y1, z + z1)]; if (a < 0 !== b < 0) { const t = a / (a - b); px += x0 + (x1 - x0) * t; py += y0 + (y1 - y0) * t; pz += z0 + (z1 - z0) * t; c++; } };
    for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) { e(0, a, b, 1, a, b); e(a, 0, b, a, 1, b); e(a, b, 0, a, b, 1); }
    if (c) { vi[id(x, y, z)] = pos.length / 3; pos.push(lo[0] + (x + px / c) * s, lo[1] + (y + py / c) * s, lo[2] + (z + pz / c) * s); }
  }
  const q = (a, b, c, d, fl) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; fl ? idx.push(a, b, c, a, c, d) : idx.push(a, c, b, a, d, c); };
  for (let z = 1; z < N[2] - 1; z++) for (let y = 1; y < N[1] - 1; y++) for (let x = 1; x < N[0] - 1; x++) {
    const a = v[id(x, y, z)] < 0;
    if (a !== v[id(x + 1, y, z)] < 0) q(vi[id(x, y - 1, z - 1)], vi[id(x, y, z - 1)], vi[id(x, y, z)], vi[id(x, y - 1, z)], a);
    if (a !== v[id(x, y + 1, z)] < 0) q(vi[id(x - 1, y, z - 1)], vi[id(x - 1, y, z)], vi[id(x, y, z)], vi[id(x, y, z - 1)], a);
    if (a !== v[id(x, y, z + 1)] < 0) q(vi[id(x - 1, y - 1, z)], vi[id(x, y - 1, z)], vi[id(x, y, z)], vi[id(x - 1, y, z)], a);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
export const smin = (a, b, k) => { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * .25; };
export const cap = (x, y, z, a, b, r0, r1 = r0) => { const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], px = x - a[0], py = y - a[1], pz = z - a[2], h = Math.max(0, Math.min(1, (px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz))); return Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (r0 + (r1 - r0) * h); };
export const ell = (x, y, z, c, r) => { const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k = Math.hypot(a, b, d); return (k - 1) * Math.min(r[0], r[1], r[2]); };

// a fragment that looks like one bare finger from the front: every branch grows behind it
export function heroCoral(seed) { const R = mulberry(seed), gs = [], [m, pts] = limb(new THREE.Vector3(-.62, 0, 0), new THREE.Vector3(1, .06, .02), 1.2, .125, .085, R, 16, 34); gs.push(m);
  for (let i = 0; i < 11; i++) { const [q] = pts[2 + i], a = -Math.PI / 2 + (R() - .5) * 1.5, l = .28 + R() * .36, d = new THREE.Vector3(.5 + R() * .4, Math.cos(a), Math.sin(a)); const [b, bp] = limb(q, d, l, .085, .052, R, 8, 26); gs.push(b); if (R() > .35) gs.push(limb(bp[4][0], new THREE.Vector3(.7, Math.cos(a + 1), Math.sin(a + .4)), .16 + R() * .12, .058, .04, R, 6, 22)[0]); }
  return mergeGeometries(gs); }
