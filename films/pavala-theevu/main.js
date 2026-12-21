import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { mulberry, clamp, lerp, ss, seg } from '/core/lib.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { coral, sdfMesh, smin, cap, ell } from './geo.js';
const W = innerWidth, H = innerHeight, V = (x, y, z) => new THREE.Vector3(x, y, z);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c'), preserveDrawingBuffer: true }); renderer.setSize(W, H);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = true;
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(32, W / H, .05, 120);
const HW = 3, D = 3.7;                                  // the sea block: half width, depth (top at y = 0)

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
      if(uSea>.5&&vWp.y<0.&&abs(vWp.x)<${HW}.01&&abs(vWp.z)<${HW}.01){ float d=-vWp.y; outgoingLight*=mix(vec3(1.),vec3(.34,.86,.95),clamp(d*1.2,0.,1.))*exp(-d*.28); outgoingLight+=diffuseColor.rgb*vec3(.35,.95,.9)*caus(vWp.xz*2.6+vWp.y*.6,uT)*exp(-d*.45)*max(normal.y*.5+.5,0.)*.55; }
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
  const piece = f + (0.08 - FLOOR) * Math.exp(-(((x + .75) / .55) ** 2 + ((z - .5) / .8) ** 2) * .8) ;
  const ring = f + (0.24 - FLOOR) * cone(1.95) * (1 - .30 * Math.exp(-Math.pow(r / .82, 3.4)));
  const whole = f + (0.46 - FLOOR) * cone(1.98) + .10 * Math.exp(-r * r) ;
  const S = [f, piece, ring, whole], i = Math.min(2, Math.floor(g)); return lerp(S[i], S[i + 1], ss(g - i));
}
const model = new THREE.Group(), foot = new THREE.Group(); scene.add(model, foot);
const N = 120, core = new THREE.Mesh(new THREE.PlaneGeometry(HW * 1.998, HW * 1.998, N, N).rotateX(-Math.PI / 2), bone({ color: 0xb5ab98, rough: 1 })); core.receiveShadow = true; model.add(core);
const COUNT = 8200, KINDS = 5, inst = [], R0 = mulberry(5), items = [];
for (let i = 0; i < COUNT; i++) { const r = Math.sqrt(R0()) * 2.9, a = R0() * 6.283; if (r > 2.2 && R0() > .55) continue; items.push({ x: r * Math.cos(a), z: r * Math.sin(a), k: i % KINDS, d: R0(), s: .17 + R0() * .15, e: [R0() * 6.28, R0() * 6.28, R0() * 6.28], c: .72 + R0() * .32 }); }
const geoLo = [...Array(KINDS)].map((_, i) => coral(11 + i * 7, 6)), geoHi = [...Array(7)].map((_, i) => coral(31 + i * 5, 14));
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
table.material.onBeforeCompile = s => { s.uniforms.uT = uT; s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=(modelMatrix*vec4(position,1.)).xyz;'); s.fragmentShader = 'varying vec3 vW;uniform float uT;\n' + NOISE + "\n" + s.fragmentShader.replace('#include <opaque_fragment>', `vec2 q=vW.xz-vec2(-1.1,1.2); float dd=length(max(abs(q)-vec2(${HW}.),0.)); outgoingLight+=vec3(.05,.42,.46)*(caus(vW.xz*1.5,uT)*.20+.07)*exp(-dd*.8);
 outgoingLight*=exp(-dot(vW.xz,vW.xz)*.006);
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
const A = rt({ samples: 4, depthTexture: new THREE.DepthTexture(W, H, THREE.FloatType) }), B = rt();
const FS = 'varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}';
const water = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: FS, uniforms: { tC: { value: A.texture }, tD: { value: A.depthTexture }, iVP: { value: new THREE.Matrix4() }, VP: { value: new THREE.Matrix4() }, cp: { value: V(0, 0, 0) }, uT, on: { value: 1 }, focus: { value: 5 }, aper: { value: 20 } }, fragmentShader: `
 varying vec2 vUv; uniform sampler2D tC,tD; uniform mat4 iVP,VP; uniform vec3 cp; uniform float uT,on,focus,aper; ${NOISE}
 const vec3 B0=vec3(-${HW}.,-${D},-${HW}.),B1=vec3(${HW}.,0.,${HW}.);
 vec3 wp(vec2 u){vec4 q=iVP*vec4(u*2.-1.,texture2D(tD,u).x*2.-1.,1.);return q.xyz/q.w;}
 float wv(vec2 p){float s=0.,a=1.;for(int i=0;i<5;i++){p=mat2(.77,-.64,.64,.77)*p*1.6+3.1;s+=a*sin(p.x*1.1+uT*(1.+float(i)*.35)+sin(p.y*.9+uT*.6));a*=.56;}return s;}
 vec3 sky(vec3 d){vec3 c=vec3(.010,.018,.026)+vec3(.02,.035,.045)*max(d.y,0.); float az=atan(d.x,-d.z);
   c+=vec3(.75,.95,1.1)*1.5*smoothstep(.16,.05,abs(az+.9))*smoothstep(.0,.15,d.y)*smoothstep(1.1,.6,d.y); c+=vec3(.75,.95,1.1)*.9*smoothstep(.12,.03,abs(az-1.0))*smoothstep(.0,.15,d.y)*smoothstep(1.,.6,d.y);
   c+=vec3(1.3,.95,.6)*1.1*smoothstep(.62,.9,d.y); return c;}
 void main(){
   vec3 col=texture2D(tC,vUv).rgb, P=wp(vUv); float to=distance(P,cp), z=to; 
   if(on>.5){ vec3 rd=normalize(P-cp), t0=(B0-cp)/rd, t1=(B1-cp)/rd, a=min(t0,t1), b=max(t0,t1); float tn=max(a.x,max(a.y,a.z)), tf=min(b.x,min(b.y,b.z));
     if(tf>tn&&tn>0.&&to>tn+.001){ vec3 h=cp+rd*tn; bool top=a.y>=a.x&&a.y>=a.z; vec3 n;
       if(top){float e=.02,w0=wv(h.xz*2.2),k=.030; n=normalize(vec3(-(wv((h.xz+vec2(e,0.))*2.2)-w0)/e*k,1.,-(wv((h.xz+vec2(0.,e))*2.2)-w0)/e*k));}
       else n=a.x>a.z?vec3(-sign(rd.x),0.,0.):vec3(0.,0.,-sign(rd.z));
       vec3 rf=refract(rd,n,1./1.22); vec3 tgt=h+rf*min(max(min(to,tf)-tn,0.),1.6); vec4 q=VP*vec4(tgt,1.); vec4 q0=VP*vec4(h+rd*min(max(min(to,tf)-tn,0.),1.6),1.);
       vec2 u=clamp(vUv+(q.xy/q.w-q0.xy/q0.w)*.5*(top?.55:.16),.001,.999); vec3 P2=wp(u); if(distance(P2,cp)<tn)u=vUv; P2=wp(u); float t2=distance(P2,cp);
       float L=max(min(t2,tf)-tn,0.), dep=-(h.y+rd.y*L*.5); vec3 T=exp(-vec3(.62,.13,.10)*L*.95);
       vec3 sc=mix(vec3(.05,.50,.52),vec3(.004,.055,.10),clamp(dep/${D},0.,1.));
       col=texture2D(tC,u).rgb*T+sc*(1.-exp(-.16*L));
       float mw=0.; if(!top){ mw=smoothstep(.05,.0,-h.y); col+=vec3(.35,.9,.95)*mw*.55; }
       float fr=.03+.97*pow(1.-max(dot(n,-rd),0.),5.); col=mix(col,sky(reflect(rd,n)),clamp(fr*(top?1.:.8),0.,.9));
       if(top){ float sh=smoothstep(.30,.0,max(-P2.y,0.))*step(t2,tf+.5); float fo=smoothstep(.46,.75,sh+.22*(cell(vec3(h.xz*9.,uT*.5))-.5)+.05*wv(h.xz*5.)); col=mix(col,vec3(.85,.95,.93),fo*.75); }
       vec3 e3=min(abs(h-B0),abs(B1-h)); float fw=tn*.0011; float m1=min(max(e3.x,e3.y),min(max(e3.y,e3.z),max(e3.x,e3.z))); col+=vec3(.6,.95,1.)*(smoothstep(max(.022,fw*1.6),0.,m1)*min(1.,.022/fw)*.9+smoothstep(.10,.0,m1)*.10);
       z=mix(tn,min(t2,tf),top?.35:.8); }
     else if(to>40.) col*=.9; }
   gl_FragColor=vec4(col,clamp(aper*(1./focus-1./z),-26.,26.)); }` }));
const dof = new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: FS, uniforms: { t: { value: B.texture }, r: { value: new THREE.Vector2(W, H) }, ex: { value: 1 } }, fragmentShader: `
 varying vec2 vUv; uniform sampler2D t; uniform vec2 r; uniform float ex;
 vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
 void main(){ vec4 c=texture2D(t,vUv); float a0=abs(c.a); vec3 s=c.rgb/(a0*a0+1.); float w=1./(a0*a0+1.); vec3 bl=vec3(0.);
  for(int i=0;i<72;i++){ float k=26.*sqrt((float(i)+.5)/72.),th=float(i)*2.39996; vec2 o=vec2(cos(th),sin(th))/r; vec4 q=texture2D(t,vUv+o*k); float sa=abs(q.a); if(q.a>c.a)sa=min(sa,a0); float g=smoothstep(k-1.5,k+.5,sa)/(sa*sa+1.); s+=min(q.rgb,vec3(6.))*g; w+=g; bl+=max(texture2D(t,vUv+o*k*3.2).rgb-.9,0.)*exp(-k*.08); }
  vec3 x=s/w+min(bl/72.,vec3(2.))*.55; x*=ex; vec2 v=vUv-.5; x*=1.-dot(v,v)*.95; x=aces(x); x=mix(vec3(dot(x,vec3(.3,.6,.1))),x,1.10); gl_FragColor=vec4(pow(x,vec3(1./2.2)),1.); }` }));

// ---------- shots
const sub = document.getElementById('sub'), year = document.getElementById('year'), note = document.getElementById('note');
const sun = (x, y, z, tx, ty, tz, s) => { key.position.set(x, y, z); key.target.position.set(tx, ty, tz); const c = key.shadow.camera; c.left = c.bottom = -s; c.right = c.top = s; c.near = .5; c.far = 30; c.updateProjectionMatrix(); };
const look = (p, q, fov) => { cam.position.set(...p); cam.fov = fov; cam.lookAt(...q); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
const text = (s = '', y = '', n = '') => { sub.innerHTML = s; year.textContent = y; note.textContent = n; };
const MODEL = 'மாதிரிக் காட்சி · ஆழம் பெரிதாக்கப்பட்டது';
window.DUR = 4;
window.render = t => {
  uT.value = t * 1.5; const isFoot = t < 2, u = water.material.uniforms; foot.visible = isFoot; model.visible = !isFoot; uSea.value = u.on.value = isFoot ? 0 : 1; scene.background = new THREE.Color(isFoot ? 0x04080c : 0x000000);
  if (isFoot) {                                    // 0–2: the foot, stopped a finger above the bones
    const a = foot.userData.all; a.position.set(.0, .22 + .5 * (1 - ss(t)), -.62); a.rotation.set(-.30, -.05, .05);
    look([.62, .30, 3.0], [.0, .50, 0], 31); sun(-3.2, 2.5, .9, 0, 0, 0, 2.6); key.intensity = 4.2; rim.position.set(2.5, 1.7, -3); rim.target.position.set(0, .2, 0); rim.intensity = 5; u.focus.value = 2.55; u.aper.value = 44; dof.material.uniforms.ex.value = .85;
    text('<b>கால்</b> வைக்காதீங்க!');
  } else {
    key.intensity = 4.6; rim.position.set(5, 4, -6); rim.target.position.set(0, 0, 0); rim.intensity = 3; sun(-4.5, 8, 4.5, 0, -1, 0, 4.6); dof.material.uniforms.ex.value = 1.12;
    if (t < 3) { setGrowth(3); setFall(t, false); man.visible = true; man.position.set(.25, height(.25, .55, 3) + .0, .55); man.rotation.y = .5; look([6.9, 6.6, 17.2], [.35, -1.35, 0], 33); u.focus.value = 18.3; u.aper.value = 170; text('குவியல் குவியலா கிடக்கு', '', MODEL); }
    else { setGrowth(2); setFall(t, true); man.visible = false; look([3.6, 5.2, 12.6], [0, -1.15, 0], 32); u.focus.value = 12.6; u.aper.value = 150; text('நடுவுல கடல் தண்ணி', '2013', MODEL); }
  }
  scene.updateMatrixWorld(); renderer.setRenderTarget(A); renderer.render(scene, cam);
  u.VP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); u.iVP.value.copy(u.VP.value).invert(); u.cp.value.copy(cam.position);
  renderer.setRenderTarget(B); water.render(renderer); renderer.setRenderTarget(null); dof.render(renderer);
};
await document.fonts.load('900 80px NT', 'கால்'); await document.fonts.load('500 28px NT', 'மாதிரி'); await document.fonts.load('900 80px NT', '2013');
window.READY = true;
