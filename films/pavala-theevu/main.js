import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { mulberry, clamp, lerp, ss, seg, track, env } from '/core/lib.js';
import { CUES, BIG, DUR } from './timeline.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { coral, heroCoral, sdfMesh, smin, cap, ell } from './geo.js';
const W = innerWidth, H = innerHeight, V = (x, y, z) => new THREE.Vector3(x, y, z);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), preserveDrawingBuffer: true }); renderer.setSize(W, H);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, W / H, .05, 120);
const HW = 3, D = 3.7, BX = 8;                                  // the sea block: half width, depth (top at y = 0)

// ---------- studio
{ const e = new THREE.Scene(), card = (x, y, z, w, h, c, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: 2 })); m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m); };
  card(-7, 3, -4, 1.5, 9, 0xbfe8ff, 7); card(7, 3, -5, 1.2, 9, 0xbfe8ff, 5); card(0, 8, 1, 5, 5, 0xffe2b8, 3); card(5, 1, 7, 3, 3, 0x88aabb, .5);
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(e, 0, 1, 100).texture; scene.environmentIntensity = .32; }
const key = new THREE.DirectionalLight(0xffe6c4, 4.2), rim = new THREE.DirectionalLight(0x7fd4ff, 2.4); scene.add(key, key.target, rim, rim.target);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -.0006; key.shadow.normalBias = .012; key.shadow.radius = 4;

// ---------- bone: pores in object space, crevices darkened, caustics and blue light under water
const uT = { value: 0 }, uSea = { value: 1 };
const NOISE = `float h3(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
 float cell(vec3 p){vec3 i=floor(p),f=fract(p);float d=1.;for(int a=-1;a<=1;a++)for(int b=-1;b<=1;b++)for(int c=-1;c<=1;c++){vec3 g=vec3(a,b,c);d=min(d,length(g+vec3(h3(i+g),h3(i+g+7.),h3(i+g+13.))-f));}return d;}
 float caus(vec2 p,float t){float s=0.;for(int i=0;i<3;i++){p=mat2(.8,-.6,.6,.8)*p*1.35;s+=abs(sin(p.x+sin(p.y*1.3+t))+sin(p.y+sin(p.x*1.1-t*.8)));}return pow(clamp(1.-s*.19,0.,1.),4.)*3.;}`;
function bone(o = {}) {
  const m = new THREE.MeshStandardMaterial({ color: o.color || 0xeee4cf, roughness: o.rough ?? .62 });
  m.onBeforeCompile = s => { s.uniforms.uT = uT; s.uniforms.uSea = uSea;
    s.vertexShader = 'varying vec3 vO,vWp;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      vO=position; vec4 wq=vec4(position,1.);
      #ifdef USE_INSTANCING
      wq=instanceMatrix*wq; vO+=instanceMatrix[3].xyz*3.;
      #endif
      vWp=(modelMatrix*wq).xyz;`);
    s.fragmentShader = 'varying vec3 vO,vWp; uniform float uT,uSea;\n' + NOISE + "\n" + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
      ${o.pores ? `float cl=cell(vO*${o.pores.toFixed(1)}); diffuseColor.rgb*=mix(.42,1.05,smoothstep(.08,.36,cl)); ` : ''}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      ${o.pores ? `{ vec3 dp1=dFdx(-vViewPosition),dp2=dFdy(-vViewPosition); float hh=smoothstep(.0,.4,cl)*.012*${(o.bump || 1).toFixed(2)}; float a=dFdx(hh),b=dFdy(hh); vec3 r1=cross(dp2,normal),r2=cross(normal,dp1); float dt=dot(dp1,r1); normal=normalize(abs(dt)*normal-sign(dt)*(a*r1+b*r2)); }` : ''}`)
      .replace('#include <opaque_fragment>', `
      if(uSea>.5&&vWp.y<0.&&min(abs(vWp.x),abs(vWp.x-${BX}.))<${HW}.01&&abs(vWp.z)<${HW}.01){ float d=-vWp.y; outgoingLight*=mix(vec3(1.),vec3(.34,.86,.95),clamp(d*1.2,0.,1.))*exp(-d*.28); outgoingLight+=diffuseColor.rgb*vec3(.35,.95,.9)*caus(vWp.xz*2.6+vWp.y*.6,uT)*exp(-d*.45)*max(normal.y*.5+.5,0.)*.55; }
      #include <opaque_fragment>`); };
  return m;
}
const mPore = bone({ pores: 26, bump: .6 }), mFar = bone({ pores: 14, bump: .5 });

// ---------- the island: one height field, three states (piece, ring, whole)
const wob = (a, k) => Math.sin(a * 3 + k) * .10 + Math.sin(a * 5 + 1.7 * k) * .06 + Math.sin(a * 9 + k * 3) * .03;
const FLOOR = -D + .22;
const sand = (x, z) => FLOOR + .10 * Math.sin(x * 1.7 + 1) * Math.cos(z * 1.3) + .05 * Math.sin(x * 4 + z * 3);
function height(x, z, g) {            // g: 0 = bare sea floor, 1 = 2009, 2 = 2013, 3 = 2017
  const r = Math.hypot(x, z) * (1 + wob(Math.atan2(z, x), 1)), a = Math.atan2(z, x), f = sand(x, z);
  const cone = w => 1 / (1 + Math.pow(r / w, 4.2));
  const piece = f + (0.08 - FLOOR) * Math.exp(-(((x + .6) / .85) ** 2 + ((z - .4) / 1.05) ** 2) * .8) ;
  const ring = f + (0.24 - FLOOR) * cone(1.95) * (1 - .30 * Math.exp(-Math.pow(r / .82, 3.4)));
  const whole = f + (0.46 - FLOOR) * cone(1.98) + .10 * Math.exp(-r * r) ;
  const e = 1 - ss(seg(Math.max(Math.abs(x), Math.abs(z)), 2.55, 2.98)), S = [f, lerp(f, piece, e), lerp(f, ring, e), lerp(f, whole, e)], i = Math.min(2, Math.floor(g)); return lerp(S[i], S[i + 1], ss(g - i));
}
const model = new THREE.Group(), foot = new THREE.Group(); scene.add(model, foot);
const N = 120, core = new THREE.Mesh(new THREE.PlaneGeometry(HW * 1.998, HW * 1.998, N, N).rotateX(-Math.PI / 2), bone({ color: 0xb5ab98, rough: 1 })); core.receiveShadow = true; model.add(core);
const COUNT = 7200, KINDS = 5, inst = [], R0 = mulberry(5), items = [];
for (let i = 0; i < COUNT + 1800; i++) { const r = Math.sqrt(R0()) * (i < COUNT ? 2.9 : 1.75), a = R0() * 6.283; if (r > 2.2 && R0() > .55) continue; items.push({ x: r * Math.cos(a), z: r * Math.sin(a), k: i % KINDS, d: R0(), s: .17 + R0() * .15, e: [R0() * 6.28, R0() * 6.28, R0() * 6.28], c: .72 + R0() * .32 }); }
const geoLo = [...Array(KINDS)].map((_, i) => coral(11 + i * 7, 5, 4)), geoHi = [...Array(7)].map((_, i) => coral(31 + i * 5, 12));
for (let k = 0; k < KINDS; k++) { const l = items.filter(o => o.k === k), m = new THREE.InstancedMesh(geoLo[k], mFar, l.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; l.forEach((o, i) => m.setColorAt(i, new THREE.Color(o.c, o.c * .985, o.c * .95))); m.userData.l = l; inst.push(m); model.add(m); }
const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler();
const skirt = new THREE.Group(); model.add(skirt); { const mat = new THREE.MeshStandardMaterial({ color: 0x8c8371, roughness: 1, side: 2 }); for (let s = 0; s < 4; s++) { const g = new THREE.PlaneGeometry(1, 1, 80, 1), p = g.attributes.position, a = HW * .997; for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2 * a, up = p.getY(i) > 0, x = s < 2 ? u : (s === 2 ? a : -a), z = s < 2 ? (s ? a : -a) : u; p.setXYZ(i, x, up ? height(x, z, 3) - .05 : -D + .01, z); } g.computeVertexNormals(); skirt.add(new THREE.Mesh(g, mat)); } }
let lastG = -1;
function setGrowth(g) { if (g === lastG) return; lastG = g;
  const p = core.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, height(p.getX(i), p.getZ(i), g) - .05); p.needsUpdate = true; core.geometry.computeVertexNormals();
  for (const m of inst) { m.userData.l.forEach((o, i) => { const h = height(o.x, o.z, g), up = h - sand(o.x, o.z), v = clamp(up * 5 - o.d * .5); Q.setFromEuler(E.set(o.e[0] * .16, o.e[1], (o.e[2] - 3.14) * .16)); M.compose(V(o.x, h - .06 + o.d * .07, o.z), Q, V(1, 1, 1).multiplyScalar(o.s * v + 1e-4)); m.setMatrixAt(i, M); }); m.instanceMatrix.needsUpdate = true; } }
// fragments sinking on to the pile
const fall = new THREE.InstancedMesh(geoLo[1], mFar, 70); fall.castShadow = true; fall.frustumCulled = false; model.add(fall);
function setFall(t, on) { const R = mulberry(9); for (let i = 0; i < 70; i++) { const a = R() * 6.28, r = .5 + R() * 1.9, x = r * Math.cos(a), z = r * Math.sin(a), u = (R() + t * (.05 + R() * .05)) % 1, y0 = -.12, y1 = height(x, z, Math.max(lastG, 0)), y = lerp(y0, y1, u); Q.setFromEuler(E.set(R() * 6 + t, R() * 6 + t * .7, R() * 6)); M.compose(V(x + Math.sin(t + i) * .08, y, z), Q, V(1, 1, 1).multiplyScalar(on && y > y1 ? .13 + R() * .1 : 1e-4)); fall.setMatrixAt(i, M); } fall.instanceMatrix.needsUpdate = true; }

// ---------- table and room
const table = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x15100d, roughness: .42 })); table.position.y = -D - .02; table.receiveShadow = true; model.add(table);
table.material.onBeforeCompile = s => { s.uniforms.uT = uT; s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;'); s.fragmentShader = 'varying vec3 vW;uniform float uT;\n' + NOISE + "\n" + s.fragmentShader.replace('#include <opaque_fragment>', `vec2 q=vW.xz-vec2(-1.1,1.2); q.x-=q.x>${BX/2}.?${BX}.:0.; float dd=length(max(abs(q)-vec2(${HW}.),0.)); outgoingLight+=vec3(.05,.42,.46)*(caus(vW.xz*1.5,uT)*.20+.07)*exp(-dd*.8);
 vec2 q2=vec2(max(abs(vW.x-4.)-4.,0.),vW.z); outgoingLight*=exp(-dot(q2,q2)*.006);
 #include <opaque_fragment>`); };

// ---------- the small figure (red shirt)
const skin = new THREE.MeshStandardMaterial({ color: 0x6d4029, roughness: .55 }), red = new THREE.MeshStandardMaterial({ color: 0xd8261a, roughness: .7 }), cloth = new THREE.MeshStandardMaterial({ color: 0x23303d, roughness: .85 }), hair = new THREE.MeshStandardMaterial({ color: 0x0d0a09, roughness: .8 });
const man = new THREE.Group(); { const add = (f, m, n = 44) => { const g = new THREE.Mesh(sdfMesh(f, [-.5, -.05, -.4], [.5, 1.85, .4], n * 2), m); g.castShadow = true; man.add(g); };
  add((x, y, z) => smin(smin(ell(x, y, z, [0, 1.62, .01], [.098, .125, .112]), cap(x, y, z, [0, 1.42, 0], [0, 1.52, 0], .052), .04), Math.min(cap(x, y, z, [-.27, 1.12, .02], [-.27, .86, .09], .042, .034), cap(x, y, z, [.27, 1.12, .02], [.27, .86, .09], .042, .034), cap(x, y, z, [-.11, .04, -.02], [-.12, .03, .13], .042), cap(x, y, z, [.11, .04, -.02], [.12, .03, .13], .042)), .01), skin);
  add((x, y, z) => smin(smin(ell(x, y, z, [0, 1.22, 0], [.205, .24, .125]), ell(x, y, z, [0, .98, 0], [.18, .17, .12]), .1), Math.min(cap(x, y, z, [-.19, 1.36, 0], [-.27, 1.1, .02], .066, .058), cap(x, y, z, [.19, 1.36, 0], [.27, 1.1, .02], .066, .058)), .05), red);
  add((x, y, z) => smin(cap(x, y, z, [-.09, .88, 0], [-.11, .1, -.01], .098, .062), cap(x, y, z, [.09, .88, 0], [.11, .1, -.01], .098, .062), .05), cloth);
  add((x, y, z) => Math.max(ell(x, y, z, [0, 1.655, -.012], [.108, .118, .12]), -(y - 1.62 + z * .55)), hair); }
man.scale.setScalar(.36); model.add(man);


// ---------- the foot: a bare foot in a red-strapped slipper, coming down on the bones (toes toward +z)
{ const toes = [[-.115, .062, 1.02, .058], [-.03, .052, 1.05, .043], [.035, .048, 1.02, .039], [.092, .045, .97, .036], [.142, .042, .90, .034]], mids = [[-.10, .10, .70], [-.035, .105, .70], [.025, .10, .69], [.08, .092, .67], [.12, .08, .62]];
  const f = (x, y, z) => { let d = smin(ell(x, y, z, [0, .12, .12], [.118, .125, .16]), ell(x, y, z, [.005, .155, .42], [.115, .115, .34]), .12); d = smin(d, ell(x, y, z, [0, .09, .74], [.168, .078, .17]), .12); d = smin(d, cap(x, y, z, [0, .30, .12], [0, 1.75, -.12], .092, .19), .16); d = smin(d, ell(x, y, z, [-.09, .30, .13], [.04, .045, .045]), .06); d = smin(d, ell(x, y, z, [.09, .27, .11], [.04, .045, .045]), .06);
    let t = 9; toes.forEach((o, i) => { const m = mids[i]; t = Math.min(t, smin(cap(x, y, z, m, [o[0], o[1] + .012, o[2] - .05], .045, o[3] * .86), ell(x, y, z, [o[0], o[1], o[2]], [o[3], o[3] * .84, o[3] * 1.15]), .03)); }); return smin(d, t, .035); };
  const ft = new THREE.Mesh(sdfMesh(f, [-.24, -.02, -.12], [.24, 1.7, 1.16], 210), new THREE.MeshPhysicalMaterial({ color: 0x4a2a1c, roughness: .58, sheen: .25, sheenColor: 0xb06a48 }));
  const nail = new THREE.MeshStandardMaterial({ color: 0x8a5f4c, roughness: .35 }); toes.forEach(o => { const n = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 12), nail); n.scale.set(o[3] * .60, o[3] * .16, o[3] * .58); n.position.set(o[0], o[1] + o[3] * .60, o[2] + o[3] * .62); n.rotation.x = .85; ft.add(n); });
  const sh = new THREE.Shape(); sh.moveTo(-.13, .02); sh.bezierCurveTo(-.15, -.14, .15, -.14, .135, .04); sh.bezierCurveTo(.12, .35, .2, .55, .215, .78); sh.bezierCurveTo(.21, 1.0, .09, 1.17, -.06, 1.15); sh.bezierCurveTo(-.22, 1.13, -.21, .85, -.185, .7); sh.bezierCurveTo(-.15, .45, -.12, .3, -.13, .02);
  const sole = new THREE.Mesh(toCreasedNormals(new THREE.ExtrudeGeometry(sh, { depth: .06, bevelSize: .012, bevelThickness: .012, bevelSegments: 3, curveSegments: 40 }).rotateX(Math.PI / 2), .7), new THREE.MeshStandardMaterial({ color: 0x2b323a, roughness: .7 }));
  sole.material.onBeforeCompile = s => { s.vertexShader = 'varying vec3 vO;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvO=position;'); s.fragmentShader = 'varying vec3 vO;\n' + s.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\nif(vO.y<-.055){ float zz=abs(fract((vO.z+abs(fract(vO.x*9.)-.5)*.09)*17.)-.5); diffuseColor.rgb*=mix(.25,1.9,smoothstep(.12,.26,zz)); }'); };
  const under = new THREE.PointLight(0xffd9a8, 1.1, 3, 1.6); under.position.set(-.35, -.02, .95); foot.add(under); sole.position.y = .005;
  const top = (x, z) => { for (let y = .6; y > 0; y -= .004) if (f(x, y, z) < 0) return y + .010; return .01; };
  const line = (x0, z0, x1, z1) => { const a = [[x0, .0, z0 + .02]]; for (let i = 0; i <= 9; i++) { const u = i / 9, x = lerp(x0, x1, Math.pow(u, .8)), z = lerp(z0 - .03, z1, u); a.push([x, top(x, z), z]); } a.push([x1 * 1.08, .0, z1 - .06]); return a; };
  const strap = (p) => new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(p.map(a => V(...a))), 60, .024, 12), red), all = new THREE.Group();
  all.add(ft, sole, new THREE.Mesh(sdfMesh((x, y, z) => Math.max(cap(x, y, z, [0, .5, .06], [0, 1.9, -.12], .165, .27) + .008 * Math.sin(y * 23 + x * 9), .56 - y - z * .12), [-.4, .5, -.5], [.4, 1.7, .5], 60), new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: .95 })), strap(line(-.068, .93, -.125, .42)), strap(line(-.066, .93, .13, .42)));
  all.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; }); foot.add(all); foot.userData.all = all;
  const R = mulberry(77), L = [...Array(7)].map(() => []); for (let i = 0; i < 6500; i++) { const z = -4.5 + R() * 7.2; L[i % 7].push([(R() - .5) * (2.2 + (2.7 - z) * .5), -.16 + R() * .19 + .045 * Math.sin(z * 2.1) , z, R(), R(), R(), 0.15 + R() * .15, .62 + R() * .42]); }
  L.forEach((l, k) => { const m = new THREE.InstancedMesh(geoHi[k], mPore, l.length); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; l.forEach((o, i) => { Q.setFromEuler(E.set((o[3] - .5) * 6, o[4] * 6.28, (o[5] - .5) * 1.0)); M.compose(V(o[0], o[1], o[2]), Q, V(1, 1, 1).multiplyScalar(o[6])); m.setMatrixAt(i, M); const c = o[7] * (.55 + clamp((o[1] + .16) / .2) * .5); m.setColorAt(i, new THREE.Color(c, c * .98, c * .94)); }); foot.add(m); });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(30, 30).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a1512, roughness: 1 })); g.position.y = -.2; foot.add(g); }

// ---------- water block: refracted scene + path-length absorption + strip-light reflections
const rt = (o = {}) => new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, ...o });
const A = rt({ samples: 4, depthTexture: new THREE.DepthTexture(W, H, THREE.FloatType) }), B = rt(), C = rt();
const FS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const water = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: FS, uniforms: { tC: { value: A.texture }, tD: { value: A.depthTexture }, iVP: { value: new THREE.Matrix4() }, VP: { value: new THREE.Matrix4() }, cp: { value: V(0, 0, 0) }, uT, on: { value: 1 }, focus: { value: 5 }, aper: { value: 20 }, bx: { value: 0 }, first: { value: 1 }, mx: { value: 26 } }, fragmentShader: `
 varying vec2 vUv; uniform sampler2D tC,tD; uniform mat4 iVP,VP; uniform vec3 cp; uniform float uT,on,focus,aper; ${NOISE}
 uniform float bx,first,mx;
 #define B0 vec3(bx-${HW}.,-${D},-${HW}.)
 #define B1 vec3(bx+${HW}.,0.,${HW}.)
 vec3 wp(vec2 u){vec4 q=iVP*vec4(u*2.-1.,texture2D(tD,u).x*2.-1.,1.);return q.xyz/q.w;}
 float wv(vec2 p){float s=0.,a=1.;for(int i=0;i<5;i++){p=mat2(.77,-.64,.64,.77)*p*1.6+3.1;s+=a*sin(p.x*1.1+uT*(1.+float(i)*.35)+sin(p.y*.9+uT*.6));a*=.56;}return s;}
 vec3 sky(vec3 d){vec3 c=vec3(.010,.018,.026)+vec3(.02,.035,.045)*max(d.y,0.); float az=atan(d.x,-d.z);
   c+=vec3(.75,.95,1.1)*1.5*smoothstep(.16,.05,abs(az+.9))*smoothstep(.0,.15,d.y)*smoothstep(1.1,.6,d.y); c+=vec3(.75,.95,1.1)*.9*smoothstep(.12,.03,abs(az-1.0))*smoothstep(.0,.15,d.y)*smoothstep(1.,.6,d.y);
   c+=vec3(1.3,.95,.6)*1.1*smoothstep(.62,.9,d.y); return c;}
 void main(){
   vec4 c0=texture2D(tC,vUv); bool hit=false; vec3 col=c0.rgb, P=wp(vUv); float to=distance(P,cp), z=to; 
   if(on>.5){ vec3 rd=normalize(P-cp), t0=(B0-cp)/rd, t1=(B1-cp)/rd, a=min(t0,t1), b=max(t0,t1); float tn=max(a.x,max(a.y,a.z)), tf=min(b.x,min(b.y,b.z));
     if(tf>tn&&tn>0.&&to>tn+.001){ vec3 h=cp+rd*tn; bool top=a.y>=a.x&&a.y>=a.z; vec3 n;
       if(top){float e=.02,w0=wv(h.xz*2.2),k=.030; n=normalize(vec3(-(wv((h.xz+vec2(e,0.))*2.2)-w0)/e*k,1.,-(wv((h.xz+vec2(0.,e))*2.2)-w0)/e*k));}
       else n=a.x>a.z?vec3(-sign(rd.x),0.,0.):vec3(0.,0.,-sign(rd.z));
       vec3 rf=refract(rd,n,1./1.22); vec3 tgt=h+rf*min(max(min(to,tf)-tn,0.),1.6); vec4 q=VP*vec4(tgt,1.); vec4 q0=VP*vec4(h+rd*min(max(min(to,tf)-tn,0.),1.6),1.);
       vec2 eg=smoothstep(vec2(0.),vec2(.10),min(vUv,1.-vUv)); vec2 u=clamp(vUv+(q.xy/q.w-q0.xy/q0.w)*.5*(top?.55:.16)*eg.x*eg.y,.001,.999); vec3 P2=wp(u); if(distance(P2,cp)<tn)u=vUv; P2=wp(u); float t2=distance(P2,cp);
       float L=max(min(t2,tf)-tn,0.), dep=-(h.y+rd.y*L*.5); vec3 T=exp(-vec3(.62,.13,.10)*L*.95);
       vec3 sc=mix(vec3(.05,.50,.52),vec3(.004,.055,.10),clamp(dep/${D},0.,1.));
       col=texture2D(tC,u).rgb*T+sc*(1.-exp(-.16*L));
       float mw=0.; if(!top){ mw=smoothstep(.05,.0,-h.y); col+=vec3(.35,.9,.95)*mw*.55; }
       float fr=.03+.97*pow(1.-max(dot(n,-rd),0.),5.); col=mix(col,sky(reflect(rd,n)),clamp(fr*(top?1.:.8),0.,.9));
       if(top){ float sh=smoothstep(.30,.0,max(-P2.y,0.))*step(t2,tf+.5); float fo=smoothstep(.46,.75,sh+.22*(cell(vec3(h.xz*9.,uT*.5))-.5)+.05*wv(h.xz*5.)); col=mix(col,vec3(.85,.95,.93),fo*.75); }
       vec3 e3=min(abs(h-B0),abs(B1-h)); float fw=tn*.0011; float m1=min(max(e3.x,e3.y),min(max(e3.y,e3.z),max(e3.x,e3.z))); col+=vec3(.6,.95,1.)*(smoothstep(max(.022,fw*1.6),0.,m1)*min(1.,.022/fw)*.9+smoothstep(.10,.0,m1)*.10);
       z=mix(tn,min(t2,tf),top?.35:.8); hit=true; } }
   gl_FragColor=vec4(col,(first<.5&&!hit)?c0.a:clamp(aper*(1./focus-1./z),-mx,mx)); }` }));
const dof = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: FS, uniforms: { t: { value: B.texture }, r: { value: new THREE.Vector2(W, H) }, ex: { value: 1 }, mx: { value: 26 }, tint: { value: V(1, 1, 1) } }, fragmentShader: `
 varying vec2 vUv; uniform sampler2D t; uniform vec2 r; uniform float ex,mx; uniform vec3 tint;
 vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
 void main(){ vec4 c=texture2D(t,vUv); float a0=abs(c.a); vec3 s=c.rgb/(a0*a0+1.); float w=1./(a0*a0+1.); vec3 bl=vec3(0.);
  float jr=mx>27.?6.283*fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584)))):0.; for(int i=0;i<44;i++){ float k=mx*sqrt((float(i)+.5)/44.),th=float(i)*2.39996+jr; vec4 q=texture2D(t,vUv+vec2(cos(th),sin(th))/r*k); float sa=abs(q.a); if(q.a>c.a)sa=min(sa,a0); float g=smoothstep(k-1.5,k+.5,sa)/(sa*sa+1.); s+=min(q.rgb,vec3(6.))*g; w+=g; }
  for(int i=0;i<20;i++){ float k=84.*sqrt((float(i)+.5)/20.),th=float(i)*2.39996; bl+=max(texture2D(t,vUv+vec2(cos(th),sin(th))/r*k).rgb-.9,0.)*exp(-k*.025); }
  vec3 x=s/w+min(bl/20.,vec3(2.))*.5; x*=ex*tint; vec2 v=vUv-.5; x*=1.-dot(v,v)*.95; x=aces(x); x=mix(vec3(dot(x,vec3(.3,.6,.1))),x,1.10); gl_FragColor=vec4(pow(x,vec3(1./2.2)),1.); }` }));

// ---------- block 2: a sand island (the neighbour, then Kariyachalli)
const b2 = new THREE.Group(); b2.position.x = BX; model.add(b2);
const h2 = (x, z, s) => { const r = Math.hypot(x, z) * (1 + wob(Math.atan2(z, x), 2.2)), e = 1 - ss(seg(Math.max(Math.abs(x), Math.abs(z)), 2.55, 2.98)), f = sand(x + 9, z); return f + (lerp(.02, .42, Math.min(1, s * 1.3)) - FLOOR) * e / (1 + Math.pow(r / (2.0 * s), 4.6)); };
const core2 = new THREE.Mesh(new THREE.PlaneGeometry(HW * 1.998, HW * 1.998, N, N).rotateX(-Math.PI / 2), bone({ color: 0xd9c08d, rough: 1 })); core2.receiveShadow = core2.castShadow = true; b2.add(core2);
for (let s = 0; s < 4; s++) { const g = new THREE.PlaneGeometry(1, 1, 80, 1), p = g.attributes.position, a = HW * .997; for (let i = 0; i < p.count; i++) { const u = p.getX(i) * 2 * a, up = p.getY(i) > 0, x = s < 2 ? u : (s === 2 ? a : -a), z = s < 2 ? (s ? a : -a) : u; p.setXYZ(i, x, up ? h2(x, z, 1) : -D + .01, z); } g.computeVertexNormals(); b2.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x8c8371, roughness: 1, side: 2 }))); }
const pl = [], R2 = mulberry(21); while (pl.length < 80) { const r = Math.sqrt(R2()) * 1.45, a = R2() * 6.28; pl.push({ x: r * Math.cos(a), z: r * Math.sin(a), s: .10 + R2() * .13, r: R2() * 6 }); }
const leaf = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: .9, flatShading: true }), 80), trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(.14, .2, 1.6, 6), new THREE.MeshStandardMaterial({ color: 0x5b4330, roughness: 1 }), 80);
for (const m of [leaf, trunk]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; b2.add(m); }
pl.forEach((o, i) => leaf.setColorAt(i, new THREE.Color().setHSL(.27 + (i % 7) * .012, .42, .55 + (i % 5) * .08)));
// dead coral still standing where it grew
const stand = [0, 1, 2].map(k => { const m = new THREE.InstancedMesh(geoHi[k * 2 + 1], mFar, 130); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; b2.add(m); return m; });
{ const R = mulberry(4); stand.forEach(m => { for (let i = 0; i < 130; i++) { const a = R() * 6.28, r = 1.75 + R() * 1.15, x = r * Math.cos(a), z = r * Math.sin(a), s = .38 + R() * .34; Q.setFromEuler(E.set(R() * 6.28, (R() - .5) * .5, Math.PI / 2 + (R() - .5) * .5, 'ZYX')); M.compose(V(x, h2(x, z, 1) + s * .38, z), Q, V(s, s, s)); m.setMatrixAt(i, M); } }); }
let lastS = -1; function setIsle(s) { if (s === lastS) return; lastS = s; const p = core2.geometry.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, h2(p.getX(i), p.getZ(i), s)); p.needsUpdate = true; core2.geometry.computeVertexNormals();
  pl.forEach((o, i) => { const h = h2(o.x, o.z, s), k = o.s * ss(seg(h, -.05, .16)) + 1e-4; Q.setFromEuler(E.set(0, o.r, (1 - ss(seg(h, 0, .2))) * 1.2)); M.compose(V(o.x, h + k * 2.0, o.z), Q, V(k, k * .85, k)); leaf.setMatrixAt(i, M); M.compose(V(o.x, h + k * .7, o.z), Q, V(k, k, k)); trunk.setMatrixAt(i, M); }); leaf.instanceMatrix.needsUpdate = trunk.instanceMatrix.needsUpdate = true; }

// ---------- the Pamban bridges as a miniature
const bridge = new THREE.Group(), train = new THREE.Group(); model.add(bridge); const deckY = x => .72 + .52 * Math.cos(x / 3 * 1.45);
{ const conc = new THREE.MeshStandardMaterial({ color: 0xb9b6ac, roughness: .85 }), steel = new THREE.MeshStandardMaterial({ color: 0x7e8f98, roughness: .5, metalness: .4 }), box = (w, h, d, x, y, z, m, rz = 0) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.rotation.z = rz; b.castShadow = b.receiveShadow = true; bridge.add(b); return b; };
  for (let i = 0; i < 30; i++) { const x = -2.9 + i * .2, y = deckY(x), a = Math.atan2(deckY(x + .1) - deckY(x - .1), .2); box(.206, .06, .52, x, y, .55, conc, a); for (const z of [.30, .80]) { box(.206, .02, .02, x, y + .11, z, conc, a); box(.02, .1, .02, x, y + .06, z, conc); } }
  for (let i = 0; i < 7; i++) { const x = -2.7 + i * .9, y = deckY(x), b = sand(x, .55); for (const z of [.40, .70]) box(.11, y - b, .09, x, (y + b) / 2, z, conc); box(.15, .07, .46, x, y - .06, .55, conc); }
  box(5.98, .045, .2, 0, .42, -.75, steel); for (const z of [-.83, -.67]) box(5.98, .018, .018, 0, .452, z, steel);
  for (let i = 0; i < 15; i++) { const x = -2.8 + i * .4, b = sand(x, -.75); if (Math.abs(x) > .5) box(.07, .40 - b, .16, x, (.40 + b) / 2, -.75, conc); }
  for (const x of [-.5, .5]) { const b = sand(x, -.75); for (const z of [-.9, -.6]) box(.06, 1.65 - b, .05, x, (1.65 + b) / 2, z, steel); for (const y of [.8, 1.2, 1.62]) box(.06, .04, .34, x, y, -.75, steel); }
  for (let i = 0; i < 10; i++) for (const z of [-.86, -.64]) box(.014, .16, .014, -.45 + i * .1, .52, z, steel, i % 2 ? .6 : -.6); for (const z of [-.86, -.64]) box(.95, .02, .02, 0, .60, z, steel);
  const blue = new THREE.MeshStandardMaterial({ color: 0x2f6fae, roughness: .5 }), pale = new THREE.MeshStandardMaterial({ color: 0xfff1c9, emissive: 0xffcf80, emissiveIntensity: 1.1 }); for (let i = 0; i < 6; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(.37, .13, .11), blue); c.position.set(i * .4, .53, -.75); train.add(c); const w = new THREE.Mesh(new THREE.BoxGeometry(.31, .035, .114), pale); w.position.set(i * .4, .555, -.75); train.add(w); } bridge.add(train); }

// ---------- currents: light running along curves in the water
const flowMat = () => new THREE.ShaderMaterial({ uniforms: { uT, k: { value: 1 }, on: { value: 1 } }, vertexShader: 'attribute float ph; varying vec2 vU; varying float vP; void main(){vU=uv;vP=ph;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 vU;varying float vP;uniform float uT,k,on;void main(){float f=fract(vU.x*1.6-uT*.30+vP);float a=pow(f,3.)*smoothstep(1.,.96,f)*on*smoothstep(k,k-.12,vU.x);if(a<.10)discard;gl_FragColor=vec4(vec3(.55,1.5,1.6)*a*2.6,1.);}' });
const tube = (pts, r, ph) => { const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 60, r, 5); g.setAttribute('ph', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count).fill(ph), 1)); return g; };
const flowA = new THREE.Group(), flowB = new THREE.Group(), mA = flowMat(), mB = flowMat(); model.add(flowA, flowB);
{ const R = mulberry(8); for (let i = 0; i < 70; i++) { const z = -2.8 + R() * 5.7, y = -.12 - R() * R() * 2.6, p = R() * 6, pts = []; for (let j = 0; j <= 8; j++) { const x = -2.95 + j * 5.9 / 8; pts.push(V(x, y + .10 * Math.sin(x * 1.6 + p), clamp(z + .22 * Math.sin(x * 1.1 + p), -2.95, 2.95))); } flowA.add(new THREE.Mesh(tube(pts, .010 + R() * .012, R()), mA)); }
  for (let i = 0; i < 64; i++) { const a0 = R() * 6.28, y0 = -.25 - R() * 1.7, pts = [], w = .5 + R() * .5; for (let j = 0; j <= 8; j++) { const u = j / 8, a = a0 + w * u, r = lerp(4.0, 1.95, Math.pow(u, .7)), x = clamp(r * Math.cos(a), -2.96, 2.96), z = clamp(r * Math.sin(a), -2.96, 2.96); pts.push(V(x, Math.max(lerp(y0, -.10, u * u), height(x, z, 3) + .12), z)); } flowB.add(new THREE.Mesh(tube(pts, .011 + R() * .012, R()), mB)); } }

// ---------- a cotton cyclone
const storm = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ color: 0x59636e, roughness: 1 }), 340); storm.frustumCulled = false; model.add(storm); const bolt = new THREE.PointLight(0xbfe4ff, 0, 9, 1.2); bolt.position.set(.4, 1.5, .3); model.add(bolt);
{ const R = mulberry(3), c = new THREE.Color(); for (let i = 0; i < 340; i++) storm.setColorAt(i, c.setScalar(.55 + R() * .75)); }
function setStorm(t) { const on = ss(seg(t, 39.3, 40.5)), off = ss(seg(t, 43.0, 44.5)), R = mulberry(12); storm.visible = on > 0 && off < 1; bolt.intensity = 0; if (!storm.visible) return;
  for (let i = 0; i < 340; i++) { const u = Math.pow(R(), .75), arm = i % 3, r = .42 + u * 2.7, a = arm * 2.094 + Math.log(r + .3) * 2.6 - (t - 39) * (1.5 / (r + .7)) * 1.5 + (R() - .5) * .55, q = r * (1 + off * 1.8); const s = (.13 + R() * .20) * (1.15 - u * .45) * on * (1 - off) + 1e-4; Q.identity(); M.compose(V(q * Math.cos(a), 1.75 + (R() - .5) * .35 + (1 - on) * 2.5 + off * 1.2 - .3 * Math.exp(-r * 2), q * Math.sin(a)), Q, V(s, s * .72, s)); storm.setMatrixAt(i, M); } storm.instanceMatrix.needsUpdate = true;
  for (const f of [40.15, 40.32, 41.5, 42.1, 42.22]) if (t > f && t < f + .13) bolt.intensity = 60 * (1 - off); }

// ---------- the crack, and the hero fragment
const chips = new THREE.InstancedMesh(geoLo[2], mPore, 34); chips.castShadow = true; chips.frustumCulled = false; foot.add(chips);
function setChips(t) { const R = mulberry(6), q = t - 1.36; for (let i = 0; i < 34; i++) { const a = R() * 6.28, v = .35 + R() * .75, vy = .9 + R() * 1.3, y = .08 + vy * q - 3.2 * q * q, on = q > 0 && y > -.05; Q.setFromEuler(E.set(q * 9 * R(), q * 8 * R(), a)); M.compose(V(.04 + Math.cos(a) * v * q, y, -.30 + Math.sin(a) * v * q + q * .35), Q, V(1, 1, 1).multiplyScalar(on ? .035 + R() * .06 : 1e-5)); chips.setMatrixAt(i, M); } chips.instanceMatrix.needsUpdate = true; }
const hero = new THREE.Group(); scene.add(hero); const hm = new THREE.Mesh(heroCoral(12), bone({ pores: 34, bump: .8 })); hm.scale.setScalar(.84); hm.position.y = .2; hm.castShadow = hm.receiveShadow = true; hero.add(hm);
{ const R = mulberry(2), g = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 6, 5), new THREE.MeshBasicMaterial({ color: 0x9fdfe6 }), 90); for (let i = 0; i < 90; i++) { const s = .002 + R() * .004; M.compose(V((R() - .5) * 2.4, (R() - .5) * 4, (R() - .5) * 2.6), Q.identity(), V(s, s, s)); g.setMatrixAt(i, M); } hero.add(g); hero.userData.dust = g; }

// ---------- cameras: [t, [position, target, fov]]
const footCam = track([[0, [.62, .30, 3.0, 0, .50, 0, 31]], [2.4, [.55, .26, 2.75, 0, .42, 0, 31]], [5.2, [.34, .24, 1.75, .02, .10, .1, 30]], [6.8, [.20, .55, 1.30, .02, -.02, .35, 30]]]);
const heroCam = track([[14.5, [0, .02, 2.1, 0, 0, 0, 32]], [16.8, [0, .02, 2.45, 0, 0, 0, 32]], [19.8, [.25, .15, 3.05, 0, -.05, 0, 32]]]);
const mc = track([
  [6.7, [1.0, 1.35, 2.3, .3, .42, .5, 33]], [7.4, [1.6, 1.9, 4.2, .3, .3, .4, 33]], [9.3, [6.4, 6.3, 17.0, .35, -1.35, 0, 33]], [14.6, [4.4, 6.9, 16.6, .1, -1.2, 0, 33]],
  [19.6, [1.45, 1.85, 1.75, .72, 1.38, .3, 34]], [21.3, [1.7, 2.1, 2.9, .5, 1.15, 0, 34]], [23.4, [3.6, 3.4, 9.6, .1, -.2, 0, 34]], [25.2, [3.4, 1.6, 12.8, 0, -1.2, 0, 34]], [27.7, [2.2, 1.2, 12.2, 0, -1.5, 0, 34]],
  [29.4, [2.4, 1.9, 14.0, 0, -1.2, 0, 34]], [32.6, [3.2, 3.2, 13.4, 0, -1.2, 0, 34]], [34.8, [2.4, 7.4, 11.2, 0, -.9, 0, 34]], [36.0, [2.8, 6.2, 12.4, 0, -1.0, 0, 34]], [37.6, [5.0, 3.6, 14.8, 0, -1.2, 0, 34]], [38.6, [5.2, 5.0, 16.0, .1, -.9, 0, 34]], [40.6, [4.6, 12.2, 14.2, .1, -.1, 0, 34]],
  [43.6, [3.0, 12.6, 14.2, .1, -.1, 0, 34]], [45.4, [10.4, 4.8, 15.6, BX, -1.2, 0, 34]], [48.7, [9.2, 1.7, 12.0, BX, -1.4, 0, 34]], [50.2, [2.4, 4.0, 15.2, 0, -1.3, 0, 34]], [54.6, [.9, 3.0, 16.6, 0, -1.3, 0, 34]],
  [55.1, [12.4, 6.6, 16.6, BX, -1.3, 0, 34]], [61.8, [9.6, 6.0, 14.6, BX, -1.0, 0, 34]], [63.2, [23.6, 13.2, 4.2, 4.2, -1.2, 0, 35]], [67.4, [22.8, 12.4, 3.2, 4.0, -1.2, 0, 35]], [70.4, [21.6, 11.2, 2.2, 4.2, -1.2, 0, 35]],
  [72.6, [2.2, 1.9, 4.9, .25, .70, .5, 34]], [74.6, [1.0, 1.35, 2.3, .3, .42, .6, 33]]]);
const G = track([[28.9, [0]], [31.2, [0]], [32.4, [1]], [33.0, [1.05]], [34.3, [2]], [36.1, [2]], [37.9, [3]], [55, [3]], [55.2, [.9]], [65.0, [1.0]], [67.4, [3]], [80, [3]]]), S2 = track([[55, [1]], [58.7, [.97]], [61.8, [.55]], [63, [.55]], [68, [.30]], [70.5, [.24]]]);

// ---------- frame
const sub = document.getElementById('sub'), year = document.getElementById('year'), note = document.getElementById('note'); let lastTxt = '', lastBig = '', sig = '';
const sun = (x, y, z, tx, ty, tz, s) => { key.position.set(x, y, z); key.target.position.set(tx, ty, tz); const c = key.shadow.camera; c.left = c.bottom = -s; c.right = c.top = s; c.near = .5; c.far = 34; c.updateProjectionMatrix(); };
const bump = (t, c, w) => Math.exp(-(((t - c) / w) ** 2));
const CUT = { b: 6.75, c: 14.6, d: 19.65, z: 74.45 };
document.getElementById('ui').style.cssText += `;right:auto;bottom:auto;width:1080px;height:1920px;transform-origin:0 0;transform:scale(${W / 1080})`; window.DUR = DUR;
window.render = t => {
  t = Math.min(t, DUR); uT.value = t * 1.5; const u = water.material.uniforms, w = dof.material.uniforms, end = t >= CUT.z;
  const mode = t < CUT.b || end ? 'foot' : t >= CUT.c && t < CUT.d ? 'hero' : 'model'; foot.visible = mode === 'foot'; hero.visible = mode === 'hero'; model.visible = mode === 'model'; uSea.value = u.on.value = mode === 'model' ? 1 : 0;
  let c, focus, aper, ex = 1, tint = [1, 1, 1], next = mode; bolt.intensity = 0;
  if (mode === 'foot') {
    const a = foot.userData.all, lift = end ? .34 * ss(seg(t, 75.0, 77.1)) : .34 * (1 - ss(seg(t, 0, .85))) - .055 * bump(t, 1.34, .11) + .10 * ss(seg(t, 1.42, 1.9)) + .5 * ss(seg(t, 3.0, 5.0));
    const tr = !end && t > .85 && t < 1.3 ? .004 * Math.sin(t * 70) : 0; a.position.set(tr, .22 + lift, -.62); a.rotation.set(-.30 - lift * .15, -.05, .05); setChips(end ? 0 : t);
    c = end ? footCam(6.8 - 6.8 * ss(seg(t, CUT.z, 77.1))) : footCam(t); if (!end && t > 1.34 && t < 1.55) c[1] += .012 * Math.sin(t * 120) * (1.55 - t) * 5;
    sun(-3.2, 2.5, .9, 0, 0, 0, 2.6); key.intensity = 4.2; rim.position.set(2.5, 1.7, -3); rim.target.position.set(0, .2, 0); rim.intensity = 5; focus = Math.hypot(c[0] - c[3], c[1] - c[4], c[2] - c[5]) * .86; aper = 44; ex = .85; next += a.position.y.toFixed(3) + (t > 1.3 && t < 2.4 ? t : '');
  } else if (mode === 'hero') {
    hm.rotation.set(.1 + 2.75 * ss(seg(t, 16.5, 18.6)) + (t - 14.6) * .05, .10 - .35 * ss(seg(t, 16.5, 19.6)), 1.15 - .25 * ss(seg(t, 16.5, 19))); hero.userData.dust.position.y = (t - 14) * .03; c = heroCam(t);
    sun(-3, 3, 2.4, 0, 0, 0, 1.4); key.intensity = 4.4; rim.position.set(3, 1.5, -2.4); rim.target.position.set(0, 0, 0); rim.intensity = 6; focus = c[2] - .06; aper = 60; ex = .95; next += t;
  } else {
    c = mc(t); sun(-4.5, 8, 4.5, t > 44.5 && t < 49.5 || t > 54.9 && t < 62.5 ? BX : t >= 62.5 && t < 71.5 ? 4 : 0, -1, 0, t >= 62.5 && t < 71.5 ? 9 : 4.6); if (key.target.position.x) key.position.x += key.target.position.x; key.intensity = 4.6; rim.position.set(5, 4, -6); rim.target.position.set(0, 0, 0); rim.intensity = 3;
    const br = t >= CUT.d && t < 29; bridge.visible = br; bridge.position.y = 11 * Math.pow(seg(t, 27.75, 28.75), 2.4); train.position.x = lerp(3.2, -5.6, seg(t, 19.2, 28)); train.children.forEach(m => m.visible = Math.abs(m.position.x + train.position.x) < 2.85);
    const g = t < CUT.d ? 3 : t < 28.9 ? 0 : G(t)[0]; setGrowth(g); inst.forEach(m => m.visible = g > .001); fall.visible = t > 30.9 && t < 38.2; if (fall.visible) setFall(t * 2.2, true);
    const s = t > 54.8 ? S2(t)[0] : 1; setIsle(s); stand.forEach(m => m.visible = t > 44 && t < 50); b2.visible = t > 39 && t < 73; leaf.visible = trunk.visible = true;
    flowA.visible = t >= CUT.d && t < 28.8; mA.uniforms.on.value = .55 + .6 * ss(seg(t, 24.7, 25.4)) - 1.1 * ss(seg(t, 27.7, 28.7)); flowB.visible = t > 49.2 && t < 54.9; mB.uniforms.on.value = ss(seg(t, 49.3, 50.2)); mB.uniforms.k.value = 1.12 - 1.12 * ss(seg(t, 51.7, 53.7));
    setStorm(t); const st = ss(seg(t, 39.3, 40.4)) * (1 - ss(seg(t, 43.2, 44.4))); key.intensity *= 1 - .55 * st;
    man.visible = t < CUT.c || t > 67.5 || (br && t < 29); if (br) { man.scale.setScalar(.17); man.position.set(.72, deckY(.72) + .03 + bridge.position.y, .40); man.rotation.y = Math.PI + .15; } else { const k = t > 71 ? ss(seg(t, 71.1, 72.7)) : 0, x = lerp(.05, .25, k), z = lerp(.05, .62, k); man.scale.setScalar(.36); man.position.set(x, height(x, z, 3) + (t > 71 && t < 72.7 ? .05 * Math.abs(Math.sin(t * 9)) : 0) + (t > 60 && t < 68.2 ? 5 * (1 - ss(seg(t, 67.5, 68.2))) : 0), z); man.rotation.y = .35; }
    focus = Math.hypot(c[0] - c[3], c[1] - c[4], c[2] - c[5]) * (t > 62.6 && t < 71 ? .86 : .95); aper = focus < 7 ? 30 : 150; ex = 1.12; ex *= 1 - .93 * ss(seg(t, 52.6, 53.75)) * (1 - ss(seg(t, 54.9, 55.7))); ex *= 1 - .25 * st;
    const bad = ss(seg(t, 67.9, 69.2)) * (1 - ss(seg(t, 70.5, 71.6))); tint = [1 + .12 * bad, 1 - .30 * bad, 1 - .34 * bad]; ex *= 1 - .15 * bad;
    next += [g.toFixed(3), s.toFixed(3), key.target.position.x, key.shadow.camera.right, man.position.x.toFixed(3), man.position.y.toFixed(3), br, bridge.position.y.toFixed(2), stand[0].visible, fall.visible ? t : 0].join();
  }
  // the joins hide in a rack out of focus
  const bl = Math.max(...[CUT.b, CUT.c, CUT.d, CUT.z].map(x => 1 - ss(seg(Math.abs(t - x), .02, .48)))); u.mx.value = w.mx.value = 26 + 44 * bl; if (bl > 0) { aper = lerp(aper, 320, bl * bl); focus = lerp(focus, focus * .30, bl); }
  scene.background = new THREE.Color(mode === 'foot' ? 0x04080c : 0); cam.position.set(c[0], c[1], c[2]); cam.fov = c[6]; cam.lookAt(c[3], c[4], c[5]); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); u.focus.value = focus; u.aper.value = aper; w.ex.value = ex; w.tint.value.set(...tint);
  scene.updateMatrixWorld(); if (next !== sig) { renderer.shadowMap.needsUpdate = true; sig = next; }
  renderer.setRenderTarget(A); renderer.render(scene, cam);
  u.VP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.iVP.value.copy(u.VP.value).invert(); u.cp.value.copy(cam.position);
  const two = mode === 'model' && b2.visible, far = two && Math.abs(c[0] - BX) > Math.abs(c[0]) ? BX : 0;
  u.first.value = 1; u.tC.value = A.texture; u.bx.value = two ? far : 0; renderer.setRenderTarget(B); water.render(renderer); w.t.value = B.texture;
  if (two) { u.first.value = 0; u.tC.value = B.texture; u.bx.value = BX - far; renderer.setRenderTarget(C); water.render(renderer); w.t.value = C.texture; }
  renderer.setRenderTarget(null); dof.render(renderer);
  const q = CUES.find(q => t >= q[0] && t < q[1]), tx = q ? q[2].replace(/\*(.+?)\*/g, '<b>$1</b>') : ''; if (tx !== lastTxt) sub.innerHTML = lastTxt = tx; if (q) sub.style.transform = `scale(${1 + .07 * (1 - ss(seg(t, q[0], q[0] + .14)))})`;
  const b = BIG.find(q => t >= q[0] && t < q[1]), bt = b ? b[2] : ''; if (bt !== lastBig) { year.textContent = lastBig = bt; year.style.fontSize = (bt.length < 5 ? 210 : bt === '2009–2019' ? 150 : 104) + 'px'; year.style.color = bt === '70%+' || bt === '?' ? '#ff4b36' : ''; } if (b) { year.style.opacity = env(t, b[0], b[1], .12, .2); year.style.transform = `scale(${1 + .22 * (1 - ss(seg(t, b[0], b[0] + .18)))})`; }
  note.textContent = mode === 'model' ? 'மாதிரிக் காட்சி · ஆழம் பெரிதாக்கப்பட்டது' : '';
};
await document.fonts.load('900 80px NT', 'கால்'); await document.fonts.load('500 28px NT', 'மாதிரி'); await document.fonts.load('900 80px NT', '2013'); await document.fonts.load('500 28px NT', 'a·');
window.READY = true;
