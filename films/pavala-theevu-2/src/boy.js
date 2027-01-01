// The hero: loads the exported model and gives it a face, hands and a body to act with.
import * as THREE from 'three';
import { tex, surf, strands } from './premium.js';
import { clamp, lerp, rng, wobble, TAU } from './kit.js';
import meta from './assets/boy.json';
import bin from './assets/boy.bin';
import skinD from './assets/skin_dark.jpg'; import skinL from './assets/skin_light.jpg'; import suitT from './assets/suit.jpg'; import suitN from './assets/suit_n.jpg'; import suitA from './assets/suit_ao.jpg';
import lashT from './assets/lash.png'; import browT from './assets/brow.png'; import teethT from './assets/teeth.jpg';
const V = (x, y, z) => new THREE.Vector3(x, y, z), IM = {};
export async function loadBoy() { for (const [k, s] of Object.entries({ skinD, skinL, suitT, suitN, suitA, lashT, browT, teethT })) { const i = new Image(); i.src = s; await i.decode(); IM[k] = i; } }
const buf = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength), TYPES = { f: Float32Array, I: Uint32Array, H: Uint16Array, B: Uint8Array, h: Int16Array };
const arr = ([o, n, t]) => new TYPES[t](buf, o, n);
const S = 1.45 / (meta.top - meta.floor); // the boy stands 1.45 m tall, hair aside
const canvasTex = (w, h, draw, color = true) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; if (color) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; };
const image = (i, color = true) => canvasTex(i.width, i.height, g => g.drawImage(i, 0, 0), color);

// skin: light soaks in a little, red first (a cheap stand-in for real subsurface scattering)
export function soft(mat, wrap = [0.42, 0.16, 0.08], thin = 0.25) {
  const old = mat.onBeforeCompile; mat.onBeforeCompile = (s, r) => { old && old.call(mat, s, r);
    s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );', `float rawNL=dot(geometryNormal,directLight.direction); vec3 wr=vec3(${wrap.map(x => x.toFixed(3)).join(',')}); vec3 sNL=clamp((rawNL+wr)/(1.+wr),0.,1.); vec3 sIr=sNL*directLight.color+directLight.color*vec3(1.,.30,.16)*${thin.toFixed(3)}*pow(clamp(dot(-geometryViewDir,directLight.direction),0.,1.),3.)*pow(clamp(1.-dot(geometryNormal,geometryViewDir),0.,1.),1.5); reflectedLight.directDiffuse += sIr * diffuseBRDF * ( 1.0 - F );`)); };
  return mat;
}
function irisTexture(hue = '#5a3113') {
  return canvasTex(1024, 1024, (g, w) => { const c = w / 2, r = rng(4); g.fillStyle = '#f3ebe4'; g.fillRect(0, 0, w, w);
    let q = g.createRadialGradient(c, c, 100, c, c, c); q.addColorStop(0, 'rgba(255,255,255,0)'); q.addColorStop(.7, 'rgba(214,150,135,.10)'); q.addColorStop(1, 'rgba(200,100,90,.55)'); g.fillStyle = q; g.fillRect(0, 0, w, w);
    g.lineWidth = 1.4; for (let i = 0; i < 70; i++) { let a = r() * TAU, d = c * .98; g.strokeStyle = `rgba(190,60,50,${.10 + r() * .18})`; g.beginPath(); g.moveTo(c + Math.cos(a) * d, c + Math.sin(a) * d); for (let k = 0; k < 7; k++) { d -= 14 + r() * 16; a += (r() - .5) * .07; g.lineTo(c + Math.cos(a) * d, c + Math.sin(a) * d); } g.stroke(); }
    const R = w * .212; g.save(); g.beginPath(); g.arc(c, c, R, 0, TAU); g.clip(); q = g.createRadialGradient(c, c + R * .25, R * .2, c, c, R); q.addColorStop(0, '#a8642c'); q.addColorStop(.55, hue); q.addColorStop(1, '#1c0d06'); g.fillStyle = q; g.fillRect(0, 0, w, w);
    for (let i = 0; i < 900; i++) { const a = r() * TAU, d0 = R * (.40 + r() * .15), d1 = R * (.62 + r() * .36), l = r(); g.strokeStyle = l > .5 ? `rgba(226,150,78,${.10 + r() * .22})` : `rgba(38,16,6,${.12 + r() * .25})`; g.lineWidth = .8 + r() * 2.2; g.beginPath(); g.moveTo(c + Math.cos(a) * d0, c + Math.sin(a) * d0); g.lineTo(c + Math.cos(a + .03) * d1, c + Math.sin(a + .03) * d1); g.stroke(); }
    q = g.createLinearGradient(0, c - R, 0, c + R); q.addColorStop(0, 'rgba(8,3,1,.35)'); q.addColorStop(.55, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(255,190,110,.30)'); g.fillStyle = q; g.fillRect(0, 0, w, w); g.restore();
    g.filter = 'blur(5px)'; g.strokeStyle = 'rgba(20,9,5,.9)'; g.lineWidth = 15; g.beginPath(); g.arc(c, c, R, 0, TAU); g.stroke(); g.filter = 'blur(2px)'; g.fillStyle = '#050303'; g.beginPath(); g.arc(c, c, R * .40, 0, TAU); g.fill(); g.filter = 'none'; });
}

export function makeBoy({ shirt = '#8f1512' } = {}) {
  const g = new THREE.Group(), body = new THREE.Group(); body.scale.setScalar(S); g.add(body); body.position.y = -meta.floor * S;
  // skeleton: every bone starts unrotated, so poses are written in plain body axes (x to his left, y up, z forward)
  const bones = [], B = {}, rest = {}; for (const [n, p, x, y, z] of meta.bones) { const b = new THREE.Bone(); b.name = n; rest[n] = V(x, y, z); const q = p < 0 ? V(0, 0, 0) : rest[meta.bones[p][0]]; b.position.set(x - q.x, y - q.y, z - q.z); if (p >= 0) bones[p].add(b); bones.push(b); B[n] = b; }
  body.add(bones[0]); g.updateMatrixWorld(true); const skel = new THREE.Skeleton(bones), bodyInv = new THREE.Matrix4();
  const all = {}, shadow = m => { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m; };
  const part = (name, mat) => { const m = meta.meshes[name], src = arr(m.src), P0 = arr(m.pos), P = P0.slice(), idx = arr(m.index), geo = new THREE.BufferGeometry(), n = m.n, pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), N = new Float32Array(P0.length);
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(arr(m.uv), 2)); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const SI = arr(m.si), SW = arr(m.sw), si4 = new Uint8Array(n * 4), sw4 = new Float32Array(n * 4); for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) { si4[i * 4 + k] = SI[src[i] * 4 + k]; sw4[i * 4 + k] = SW[src[i] * 4 + k] / 65535; }
    geo.setAttribute('skinIndex', new THREE.BufferAttribute(si4, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(sw4, 4));
    if (m.color) { const c = arr(m.color), o = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) o[i * 3 + k] = c[src[i] * 3 + k] / 255; geo.setAttribute('color', new THREE.BufferAttribute(o, 3)); }
    const si = new Uint32Array(idx.length); for (let i = 0; i < idx.length; i++) si[i] = src[idx[i]] * 3;
    const M = {}; for (const [k, [a, b]] of Object.entries(m.morphs)) M[k] = [arr(a), arr(b)];
    const shape = w => { P.set(P0); for (const k in w) { const q = M[k], s = w[k]; if (!q || !s) continue; const [ii, d] = q; for (let i = 0, j = 0; i < ii.length; i++) { const o = ii[i] * 3; P[o] += d[j++] * s; P[o + 1] += d[j++] * s; P[o + 2] += d[j++] * s; } }
      N.fill(0); for (let i = 0; i < si.length; i += 3) { const a = si[i], b = si[i + 1], c = si[i + 2], ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const o of [a, b, c]) { N[o] += x; N[o + 1] += y; N[o + 2] += z; } }
      for (let i = 0; i < n; i++) { const o = src[i] * 3, l = Math.hypot(N[o], N[o + 1], N[o + 2]) || 1; for (let k = 0; k < 3; k++) { pos[i * 3 + k] = P[o + k]; nor[i * 3 + k] = N[o + k] / l; } } geo.attributes.position.needsUpdate = geo.attributes.normal.needsUpdate = true; };
    shape({}); const mesh = shadow(new THREE.SkinnedMesh(geo, mat)); body.add(mesh); mesh.updateMatrixWorld(true); mesh.bind(skel, mesh.matrixWorld); all[name] = { mesh, shape, M, P }; return mesh; };
  const skinMap = canvasTex(1024, 1024, (c, w) => { c.imageSmoothingQuality = 'high'; c.filter = 'saturate(.78) brightness(.95)'; c.drawImage(IM.skinL, 0, 0, w, w); c.globalAlpha = .56; c.filter = 'saturate(.80) brightness(1.25)'; c.drawImage(IM.skinD, 0, 0, w, w); });
  const skin = soft(surf.skin('#ffffff', { map: skinMap, vertexColors: true, roughness: .50, sheen: .25, bumpMap: tex('skin', { repeat: 9 }), bumpScale: .35, specularIntensity: .5, clearcoat: .12, clearcoatRoughness: .45 }));
  part('skin', skin); part('tongue', soft(surf.skin('#8a3430', { roughness: .3, clearcoat: .6 })));
  const suitMap = canvasTex(1024, 1024, (c, w) => { c.imageSmoothingQuality = 'high'; c.drawImage(IM.suitT, 0, 0, w, w); c.fillStyle = shirt; c.fillRect(0, 0, w, w * .43);  });
  part('suit', surf.cloth('#ffffff', { map: suitMap, normalMap: image(IM.suitN, false), normalScale: new THREE.Vector2(1.5, 1.5), bumpMap: tex('cloth', { repeat: 7 }), bumpScale: .9, sheen: .35, sheenColor: new THREE.Color('#ffb0a0'), side: THREE.DoubleSide }));
  part('teeth', surf.gloss('#fff8ee', { map: image(IM.teethT), roughness: .2 }));
  const lash = part('lash', new THREE.MeshBasicMaterial({ map: image(IM.lashT), color: '#0d0705', transparent: true, alphaTest: .15, side: 2 })); lash.castShadow = false;
  const brow = part('brow', new THREE.MeshStandardMaterial({ map: image(IM.browT), color: '#2a1710', transparent: true, alphaTest: .05, side: 2, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6 })); brow.castShadow = false;
  // eyes
  const iris = irisTexture(), eyes = meta.eyes.map(([x, y, z, r], i) => { const pivot = new THREE.Group(), side = i ? 'R' : 'L', head = B.head; pivot.position.set(x - rest.head.x, y - rest.head.y, z - rest.head.z); head.add(pivot);
    const geo = new THREE.SphereGeometry(r * .985, 64, 48).rotateX(Math.PI / 2), p = geo.attributes.position, uv = geo.attributes.uv; for (let k = 0; k < p.count; k++) { const X = p.getX(k), Y = p.getY(k), Z = p.getZ(k), a = Math.acos(clamp(Z / (r * .985), -1, 1)) / (Math.PI * .62), l = Math.hypot(X, Y) || 1; uv.setXY(k, .5 + X / l * a * .5, .5 + Y / l * a * .5); if (Z > r * .78) p.setZ(k, Z - (Z - r * .78) * .55); } geo.computeVertexNormals();
    const ball = shadow(new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ map: iris, roughness: .35, clearcoat: .3, emissive: '#ffffff', emissiveMap: iris, emissiveIntensity: .30 }))); ball.castShadow = ball.receiveShadow = false; pivot.add(ball);
    const cg = new THREE.SphereGeometry(r, 64, 48).rotateX(Math.PI / 2), cp = cg.attributes.position; for (let k = 0; k < cp.count; k++) { const q = Math.hypot(cp.getX(k), cp.getY(k)) / r; if (cp.getZ(k) > 0) cp.setZ(k, cp.getZ(k) + r * .10 * Math.exp(-((q / .46) ** 4))); } cg.computeVertexNormals();
    const cornea = new THREE.Mesh(cg, new THREE.MeshPhysicalMaterial({ color: '#000000', transparent: true, opacity: .05, roughness: .02, metalness: 0, clearcoat: .5, clearcoatRoughness: .01, envMapIntensity: .25, depthWrite: false, specularIntensity: 1 })); cornea.renderOrder = 3; pivot.add(cornea);
    const shade = new THREE.Mesh(new THREE.SphereGeometry(r * 1.012, 48, 32), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec3 p; void main(){ p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: 'varying vec3 p; void main(){ float a=smoothstep(.22,.70,p.y)*.55+smoothstep(.55,.98,abs(p.x))*.40+smoothstep(-.4,-.8,p.y)*.2; gl_FragColor=vec4(.10,.035,.02,clamp(a,0.,.85)*step(0.,p.z)); }' })); shade.renderOrder = 4; shade.position.copy(pivot.position); head.add(shade);
    const gl = new THREE.Mesh(new THREE.CircleGeometry(r * .105, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.6, 1.55), transparent: true, opacity: .95, depthWrite: false })), g2 = new THREE.Mesh(new THREE.CircleGeometry(r * .05, 16), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 1.1, 1.1), transparent: true, opacity: .55, depthWrite: false })); for (const [m, ax, ay] of [[gl, -.17, .20], [g2, .16, -.17]]) { const d = V(ax, ay, 1).normalize(); m.position.copy(pivot.position).addScaledVector(d, r * 1.115); m.lookAt(m.position.clone().add(d)); m.renderOrder = 6; head.add(m); }
    return { pivot, r, side, shade, glints: [gl, g2] }; });
  // tears
  const tearM = new THREE.MeshPhysicalMaterial({ color: '#ffe9dc', transparent: true, opacity: .2, roughness: .03, clearcoat: 1, envMapIntensity: 1.1, depthWrite: false }), tears = eyes.map(() => [...Array(16)].map((_, i) => { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 16), tearM); m.visible = false; B.head.add(m); return m; }));
  const face = (x, y) => { const P = all.skin.P; let z = -9; for (let i = 0; i < P.length; i += 3) if (Math.abs(P[i] - x) < .07 && Math.abs(P[i + 1] - y) < .07 && P[i + 2] > z) z = P[i + 2]; return z; };

  const q = new THREE.Quaternion(), q2 = new THREE.Quaternion(), E = new THREE.Euler(), mat = new THREE.Matrix4(), a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), d = V(0, 0, 0), m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();
  const basis = (M, dir, pole) => { const y = dir.clone().normalize(), x = pole.clone().cross(y).normalize(), z = x.clone().cross(y); return M.makeBasis(x, y, z); };
  const turn = (n, x = 0, y = 0, z = 0) => { B[n].quaternion.setFromEuler(E.set(x, y, z, 'YXZ')); };
  // two-bone reach, in the boy's own space (metres, origin between his feet). pole = where the elbow or knee points
  function reach(u, l, e, target, pole) { body.updateWorldMatrix(true, true); const toBody = bodyInv.copy(body.matrixWorld).invert(), A = B[u].getWorldPosition(a).applyMatrix4(toBody).clone(), T = V(...target); T.y += meta.floor * S; T.divideScalar(S); T.y = target[1] / S + meta.floor;
    const L1 = rest[l].distanceTo(rest[u]), L2 = rest[e].distanceTo(rest[l]), D = T.clone().sub(A), len = clamp(D.length(), Math.abs(L1 - L2) * 1.02, (L1 + L2) * .999), dir = D.normalize(), P = V(...pole).addScaledVector(dir, -V(...pole).dot(dir)).normalize(), ca = clamp((L1 * L1 + len * len - L2 * L2) / (2 * L1 * len), -1, 1), el = dir.clone().multiplyScalar(ca).addScaledVector(P, Math.sqrt(1 - ca * ca)), elbow = A.clone().addScaledVector(el, L1), end = A.clone().addScaledVector(dir, len);
    const r1 = rest[l].clone().sub(rest[u]), r2 = rest[e].clone().sub(rest[l]), isArm = u.startsWith('upperarm'), rp = isArm ? V(0, 0, -1) : V(0, 0, 1);
    const set = (n, want, r, pol) => { basis(m1, want, pol); basis(m2, r, rp); m1.multiply(m2.transpose()); q.setFromRotationMatrix(m1); B[n].parent.getWorldQuaternion(q2); const gq = new THREE.Quaternion(); body.getWorldQuaternion(gq); q2.premultiply(gq.invert()).invert(); B[n].quaternion.copy(q2.multiply(q)); B[n].updateWorldMatrix(false, true); };
    set(u, el, r1, P); set(l, end.clone().sub(elbow), r2, P); }
  const curl = (s, k, spread = 0, thumb = k) => { const o = s === 'L' ? 1 : -1; for (let f = 2; f <= 5; f++) for (let j = 1; j <= 3; j++) { const n = `finger${f}-${j}.${s}`, h = rest[n], t = rest[`finger${f}-${Math.min(3, j + 1)}.${s}`], p = rest[`finger${f}-${Math.max(1, j === 3 ? 2 : j)}.${s}`], dir = (j < 3 ? t.clone().sub(h) : h.clone().sub(p)).normalize(), ax = dir.clone().cross(rest[`finger2-1.${s}`].clone().sub(rest[`finger5-1.${s}`])).cross(dir).normalize(); B[n].quaternion.setFromAxisAngle(ax, -o * k * (j === 1 ? .9 : 1.15)); if (j === 1 && spread) B[n].quaternion.premultiply(q.setFromAxisAngle(dir.clone().cross(ax).normalize(), o * spread * (f - 3.5) * .5)); }
    for (let j = 1; j <= 3; j++) { const n = `finger1-${j}.${s}`; B[n].quaternion.setFromAxisAngle(V(.3, o * 1, 0).normalize(), thumb * (j === 1 ? .15 : .45)); } };
  const last = {}; let key = '';
  /* pose({ hip:[x,y,z] offset, lean:[x,y,z] spine, twist, chest, head:[pitch,yaw,roll], look:[x,y], armL/armR:{to,pole,curl,wrist}, legL/legR:{to,pole,foot}, face:{...}, blink, breathe:t, tear }) */
  function pose(o = {}) {
    const t = o.breathe ?? 0, br = Math.sin(t * 1.9) * .5 + .5; for (const n in B) B[n].quaternion.identity(); const [hx, hy, hz] = o.hip || [0, 0, 0]; B.root.position.copy(rest.root).add(V(hx / S, hy / S, hz / S));
    const [lx, ly, lz] = o.lean || [0, 0, 0], r = o.root || [0, 0, 0]; turn('root', ...r); turn('spine04', lx * .30, ly * .25, lz * .3); turn('spine03', lx * .30, ly * .25, lz * .3); turn('spine02', lx * .2, ly * .25, lz * .2); turn('spine01', lx * .2 - br * .018, ly * .25, lz * .2);
    const sh = (o.shrug || 0) + br * .02; turn('clavicle.L', 0, -(o.hunch || 0) * .35, sh * .5); turn('clavicle.R', 0, (o.hunch || 0) * .35, -sh * .5);
    const [hp, hyw, hr] = o.head || [0, 0, 0]; turn('neck01', hp * .25, hyw * .25, hr * .25); turn('neck02', hp * .2, hyw * .2, hr * .25); turn('neck03', hp * .15, hyw * .15, hr * .2); turn('head', hp * .4, hyw * .4, hr * .3);
    for (const s of ['L', 'R']) { const o2 = s === 'L' ? 1 : -1, A = o['arm' + s] || {}, to = A.to || [o2 * .215 + hx, .665 + hy, .03 + hz], po = A.pole || [o2 * .35, -.1, -1]; reach(`upperarm01.${s}`, `lowerarm01.${s}`, `wrist.${s}`, to, po);
      const w = A.wrist || [0, 0, 0]; if (A.hand) { const gq = new THREE.Quaternion(), pq = new THREE.Quaternion(); body.getWorldQuaternion(gq); B[`wrist.${s}`].parent.getWorldQuaternion(pq); pq.premultiply(gq.invert()).invert(); B[`wrist.${s}`].quaternion.copy(pq.multiply(q.setFromEuler(E.set(...A.hand, 'YXZ')))); } else turn(`wrist.${s}`, ...w); curl(s, A.curl ?? .28, A.spread || 0, A.thumb ?? .35);
      const Lg = o['leg' + s] || {}, f = Lg.to || [rest[`foot.${s}`].x * S * .72, (rest[`foot.${s}`].y - meta.floor) * S, 0]; reach(`upperleg01.${s}`, `lowerleg01.${s}`, `foot.${s}`, f, Lg.pole || [o2 * .18, 0, 1]); const gq = new THREE.Quaternion(), pq = new THREE.Quaternion(); body.getWorldQuaternion(gq); B[`foot.${s}`].parent.getWorldQuaternion(pq); pq.premultiply(gq.invert()).invert(); const F = Lg.foot || [0, o2 * .12, 0]; B[`foot.${s}`].quaternion.copy(pq.multiply(q.setFromEuler(E.set(...F, 'YXZ')))); if (Lg.toe) for (let k = 1; k <= 5; k++) turn(`toe${k}-1.${s}`, Lg.toe, 0, 0); }
    // face
    const F = { ...(o.face || {}) }, lk = o.look || [0, 0], bt = ((t + (o.blinkAt || 0)) % 3.7) / .16, bl = o.blink ?? (bt < 1 ? Math.sin(bt * Math.PI) : 0), jaw = F.jaw || 0; B.jaw.quaternion.setFromEuler(E.set(jaw * .22, 0, 0)); F.open = (F.open || 0) + jaw * .55;
    const lidY = clamp(-lk[1] * 1.1, 0, .45) * .8; F.blinkL = Math.max(F.blinkL || 0, clamp(bl + lidY)); F.blinkR = Math.max(F.blinkR || 0, clamp(bl + lidY)); if (F.wide) { F.wideL = F.wideR = F.wide * (1 - bl); delete F.wide; } if (F.slit) { F.slitL = F.slitR = F.slit; delete F.slit; }
    const k = JSON.stringify(F); if (k !== key) { key = k; for (const n of ['skin', 'lash', 'brow', 'teeth', 'tongue']) all[n].shape(n === 'teeth' ? {} : F); }
    eyes.forEach((e, i) => { e.pivot.rotation.set(-lk[1] * .5, lk[0] * .6 + (i ? 1 : -1) * (o.cross || .03), 0, 'YXZ'); e.glints.forEach(m => m.visible = bl < .6); });
    tears.forEach((ms, i) => { const w = o.tear || 0, [ex, ey, ez, r] = meta.eyes[i], sd = i ? -1 : 1, dn = clamp((w - .35 - i * .22) * 1.9), n = ms.length - 1; ms.forEach((m, k) => { m.visible = w > .02 && (k === 0 || dn > 0); if (!m.visible) return; if (k === 0) { const a = -.66; m.position.set(ex, ey + Math.sin(a) * r, ez + Math.cos(a) * r * 1.03); m.scale.set(r * .62, r * .13 * clamp(w * 3), r * .10); } else { const f = k / n * dn, x = ex + sd * r * (.18 + .30 * f), y = ey - r * (.86 + 2.1 * f); m.position.set(x, y, face(x, y) + r * .005); const h = k === n; m.scale.set(r * (h ? .115 : .042), r * (h ? .19 : .20 * Math.max(.3, dn)), r * (h ? .09 : .025)); } m.position.sub(rest.head); }); });
    g.updateMatrixWorld(true);
  }
  pose(); const earX = meta.eyes[0][0] * 1.95; return { eyeY: meta.eyes[0][1], eyeH: (meta.eyes[0][1] - meta.floor) * S, earBox: { x: earX, y: meta.eyes[0][1] + .45 }, footY: (rest['foot.L'].y - meta.floor) * S, g, body, B, rest, pose, all, eyes, S, skin, headPos: (v = V(0, 0, 0)) => B.head.getWorldPosition(v), at: (n, v = V(0, 0, 0)) => B[n].getWorldPosition(v) };
}
