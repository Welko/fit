// Exercise figure: a simple mannequin made of ellipsoids and tapered limbs,
// posed from JSON. Units are metres; Y is up.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const D = THREE.MathUtils.degToRad;
const V = a => new THREE.Vector3(...a);

export const COLORS = {
  skin: 0xcfcfcf, primary: 0xe0533a, secondary: 0xf2a088, shorts: 0x2c2d31,
  pad: 0x26272a, frame: 0xf3f3f3, plate: 0x1c1c1e, bar: 0x8d9095,
};

let FIBRES;
function fibres() {
  if (FIBRES) return FIBRES;
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 2 + Math.random() * 3) {
    g.strokeStyle = `rgba(0,0,0,${0.25 + Math.random() * 0.45})`; g.lineWidth = 0.6 + Math.random() * 1.2;
    g.beginPath(); g.moveTo(x, 0); g.bezierCurveTo(x + 3, 85, x - 3, 170, x, 256); g.stroke();
  }
  FIBRES = new THREE.CanvasTexture(c); FIBRES.wrapS = FIBRES.wrapT = THREE.RepeatWrapping; FIBRES.repeat.set(4, 1);
  FIBRES.colorSpace = THREE.SRGBColorSpace;
  return FIBRES;
}
const muscleMat = color => { const m = new THREE.MeshStandardMaterial({ color, roughness: 0.6, map: fibres(), bumpMap: fibres(), bumpScale: 1.5 }); m.userData.muscle = true; return m; };
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, ...o });

// ---- Body description (standing frame: +Z front, +X the body's left) ------
// Muscles: [group, centre, radii, rotation in degrees]. Left side; mirrored.
const BODY = {
  pelvis: {
    muscles: [['glutes', [0.075, -0.02, -0.062], [0.085, 0.1, 0.07]]],
  },
  abdomen: {
    at: [0, 0.1, 0],
    muscles: [
      ['abs', [0.03, 0.0, 0.085], [0.03, 0.032, 0.02]],
      ['abs', [0.032, 0.068, 0.0875], [0.031, 0.032, 0.02]],
      ['abs', [0.033, 0.136, 0.091], [0.032, 0.032, 0.02]],
      ['obliques', [0.105, 0.06, 0.035], [0.042, 0.09, 0.06]],
      ['lower_back', [0.045, 0.06, -0.08], [0.04, 0.1, 0.032]],
    ],
  },
  chest: {
    at: [0, 0.16, 0],
    muscles: [
      ['chest', [0.066, 0.195, 0.07], [0.095, 0.088, 0.042], [0, 22, -10]],
      ['lats', [0.118, 0.12, -0.035], [0.058, 0.13, 0.07]],
      ['traps', [0.07, 0.3, -0.045], [0.085, 0.05, 0.06], [0, 0, -20]],
    ],
    shoulder: [0.19, 0.26, -0.005],
  },
  neck: { at: [0, 0.32, -0.01] },
  head: { at: [0, 0.085, 0] },
  upperArm: {
    length: 0.29, r: [0.046, 0.034],
    muscles: [
      ['front_delts', [0, -0.05, 0.03], [0.043, 0.085, 0.038]],
      ['side_delts', [0.03, -0.05, 0], [0.038, 0.085, 0.043]],
      ['rear_delts', [0, -0.05, -0.03], [0.04, 0.085, 0.038]],
      ['biceps', [0, -0.16, 0.024], [0.036, 0.088, 0.036]],
      ['triceps', [0, -0.15, -0.024], [0.041, 0.1, 0.039]],
    ],
  },
  forearm: {
    length: 0.26, grip: 0.31, r: [0.036, 0.025],
    muscles: [['forearms', [0, -0.075, 0.004], [0.044, 0.088, 0.039]]],
  },
  thigh: {
    length: 0.44, r: [0.085, 0.05],
    muscles: [
      ['quads', [0.005, -0.2, 0.035], [0.072, 0.17, 0.058]],
      ['quads', [0.04, -0.22, 0.0], [0.05, 0.16, 0.058]],
      ['quads', [-0.035, -0.355, 0.03], [0.04, 0.06, 0.04]],
      ['hamstrings', [0, -0.2, -0.04], [0.064, 0.16, 0.055]],
      ['adductors', [-0.045, -0.12, 0], [0.04, 0.12, 0.05]],
    ],
  },
  shin: {
    length: 0.42, r: [0.05, 0.03],
    muscles: [
      ['calves', [0, -0.11, -0.035], [0.05, 0.1, 0.05]],
      ['tibialis', [0.012, -0.14, 0.03], [0.022, 0.12, 0.022]],
    ],
  },
};

const SPHERE = new THREE.SphereGeometry(1, 40, 28);

// ---- Torso: one smooth surface lofted through cross-sections ---------------
// Rings in the pelvis frame at rest: [y, half width, front depth, back depth].
const TORSO_RINGS = [
  [-0.11, 0.10, 0.06, 0.07],   // crotch
  [-0.06, 0.155, 0.085, 0.115],
  [0.00, 0.168, 0.095, 0.115], // hips
  [0.06, 0.16, 0.098, 0.10],   // iliac crest
  [0.12, 0.143, 0.095, 0.085], // waist
  [0.19, 0.145, 0.098, 0.085],
  [0.26, 0.152, 0.102, 0.09],  // lower ribs
  [0.34, 0.158, 0.107, 0.095],
  [0.42, 0.165, 0.105, 0.10],  // chest
  [0.50, 0.175, 0.095, 0.10],  // armpits
  [0.56, 0.168, 0.075, 0.085], // collarbones
  [0.59, 0.12, 0.055, 0.07],   // trapezius slope
  [0.615, 0.05, 0.04, 0.045],  // base of the neck (inside the neck)
];
const SEG_ORIGINS = [0, 0.1, 0.26]; // pelvis, abdomen, chest (pelvis frame)
const smooth = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

class Torso {
  constructor(material, segments, N = 56, sub = 4) {
    this.segments = segments;
    // Catmull-Rom between rings for a smooth profile.
    const R = TORSO_RINGS, rings = [];
    for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < sub; k++) {
      const t = k / sub, p0 = R[Math.max(i - 1, 0)], p1 = R[i], p2 = R[i + 1], p3 = R[Math.min(i + 2, R.length - 1)];
      rings.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t * t * t)));
    }
    rings.push(R.at(-1));
    const sp = (v, e) => Math.sign(v) * Math.abs(v) ** e, rest = [], idx = [];
    for (const [y, a, zf, zb] of rings) for (let j = 0; j < N; j++) {
      const th = (j / N) * Math.PI * 2, c = Math.cos(th);
      rest.push([a * sp(Math.sin(th), 0.82), y, (c >= 0 ? zf : zb) * sp(c, 0.82)]);
    }
    const nr = rings.length;
    for (let r = 0; r < nr - 1; r++) for (let j = 0; j < N; j++) {
      const a = r * N + j, b = r * N + (j + 1) % N, c = a + N, d = b + N;
      idx.push(a, b, c, b, d, c);
    }
    const bot = rest.length; rest.push([0, rings[0][0] - 0.012, -0.005]);
    const top = rest.length; rest.push([0, rings.at(-1)[0] + 0.004, 0]);
    for (let j = 0; j < N; j++) {
      idx.push(bot, (j + 1) % N, j);
      const t0 = (nr - 1) * N;
      idx.push(top, t0 + j, t0 + (j + 1) % N);
    }
    this.rest = rest.map(p => new THREE.Vector3(...p));
    this.weights = this.rest.map(p => {
      const t1 = smooth(0.05, 0.15, p.y), t2 = smooth(0.21, 0.31, p.y);
      return [1 - t1, t1 - t2, t2];
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(rest.flat(), 3));
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
  }
  // Blend each vertex between the pelvis, abdomen and chest frames (simple skinning).
  update(root) {
    const inv = root.matrixWorld.clone().invert(), M = this.segments.map(s => s.matrixWorld.clone().premultiply(inv));
    const pos = this.mesh.geometry.attributes.position, v = new THREE.Vector3(), out = new THREE.Vector3();
    this.rest.forEach((p, i) => {
      out.set(0, 0, 0);
      this.weights[i].forEach((w, k) => { if (w > 0) out.addScaledVector(v.set(p.x, p.y - SEG_ORIGINS[k], p.z).applyMatrix4(M[k]), w); });
      pos.setXYZ(i, out.x, out.y, out.z);
    });
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }
}


function ellipsoid(c, r, m, rot) {
  const e = new THREE.Mesh(SPHERE, m);
  e.position.set(...c); e.scale.set(...r);
  if (rot) e.rotation.set(D(rot[0]), D(rot[1]), D(rot[2]));
  return e;
}
// Tapered limb along -Y from the origin, with rounded ends.
function taper(len, r0, r1, m) {
  const g = new THREE.Group();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 32, 1, true), m);
  cyl.position.y = -len / 2;
  g.add(cyl, ellipsoid([0, 0, 0], [r0, r0, r0], m), ellipsoid([0, -len, 0], [r1, r1, r1], m));
  return g;
}

export class Figure {
  constructor(highlight = {}) {
    this.mats = { skin: mat(COLORS.skin), primary: muscleMat(COLORS.primary), secondary: muscleMat(COLORS.secondary) };
    this.hl = {};
    for (const g of highlight.primary || []) this.hl[g] = this.mats.primary;
    for (const g of highlight.secondary || []) this.hl[g] = this.mats.secondary;
    this.root = new THREE.Group();
    this.build();
  }
  m(group) { return this.hl[group] || this.mats.skin; }
  muscles(parent, list, side = 1, mirror = false) {
    for (const [g, c, r, rot] of list) {
      const add = s => parent.add(ellipsoid([c[0] * s, c[1], c[2]], r, this.m(g), rot && [rot[0], rot[1] * s, rot[2] * s]));
      add(side); if (mirror && c[0] !== 0) add(-side);
    }
  }
  build() {
    const S = this.mats.skin, B = BODY;
    // Torso chain
    this.pelvis = new THREE.Group(); this.root.add(this.pelvis);
    this.muscles(this.pelvis, B.pelvis.muscles, 1, true);
    this.abdomen = new THREE.Group(); this.abdomen.position.set(...B.abdomen.at); this.pelvis.add(this.abdomen);
    this.muscles(this.abdomen, B.abdomen.muscles, 1, true);
    this.chest = new THREE.Group(); this.chest.position.set(...B.chest.at); this.abdomen.add(this.chest);
    this.torso = new Torso(S, [this.pelvis, this.abdomen, this.chest]);
    this.root.add(this.torso.mesh);
    this.muscles(this.chest, B.chest.muscles, 1, true);
    this.neck = new THREE.Group(); this.neck.position.set(...B.neck.at); this.chest.add(this.neck);
    const nk = taper(0.1, 0.052, 0.056, S); nk.rotation.x = Math.PI; this.neck.add(nk);
    this.head = new THREE.Group(); this.head.position.set(...B.head.at); this.neck.add(this.head);
    this.head.add(ellipsoid([0, 0.115, -0.005], [0.078, 0.108, 0.098], S));
    this.head.add(ellipsoid([0, 0.05, 0.035], [0.058, 0.055, 0.07], S)); // jaw
    this.head.add(ellipsoid([0, 0.1, 0.098], [0.011, 0.022, 0.016], S, [-15, 0, 0])); // nose
    for (const s of [1, -1]) this.head.add(ellipsoid([0.078 * s, 0.1, -0.01], [0.012, 0.028, 0.018], S)); // ears

    // Limbs (posed in world space by IK)
    this.limbs = {};
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const ua = new THREE.Group(); ua.matrixAutoUpdate = false;
      ua.add(taper(B.upperArm.length, ...B.upperArm.r, S), ellipsoid([0, 0, 0], [0.05, 0.05, 0.05], S));
      this.muscles(ua, B.upperArm.muscles, s);
      const fa = new THREE.Group(); fa.matrixAutoUpdate = false;
      fa.add(taper(B.forearm.length, ...B.forearm.r, S));
      this.muscles(fa, B.forearm.muscles, s);
      const fist = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.1, 0.085, 3, 0.03), S); fist.position.set(0, -B.forearm.grip + 0.005, 0.006); fa.add(fist);
      const th = new THREE.Group(); th.matrixAutoUpdate = false;
      th.add(taper(B.thigh.length, ...B.thigh.r, S));
      this.muscles(th, B.thigh.muscles, s);
      const sh = new THREE.Group(); sh.matrixAutoUpdate = false;
      sh.add(taper(B.shin.length, ...B.shin.r, S));
      this.muscles(sh, B.shin.muscles, s);
      sh.add(ellipsoid([0, 0, 0.045], [0.032, 0.036, 0.02], S)); // knee cap
      const ft = new THREE.Group(); ft.matrixAutoUpdate = false;
      ft.add(ellipsoid([0, -0.05, 0.06], [0.04, 0.028, 0.105], S), ellipsoid([0, -0.035, 0.0], [0.034, 0.04, 0.05], S));
      
      this.root.add(ua, fa, th, sh, ft);
      this.limbs[side] = { ua, fa, th, sh, ft, s };
    }
  }

  // pose: { position, rotation, spine, chest, neck, head, arms: {L:{target,pole}}, legs: {L:{target,pole,forward}} }
  pose(p) {
    this.pelvis.position.set(...(p.position || [0, 0, 0]));
    const rot = (o, r) => r && o.rotation.set(D(r[0]), D(r[1]), D(r[2]));
    rot(this.pelvis, p.rotation); rot(this.abdomen, p.spine); rot(this.chest, p.chest);
    rot(this.neck, p.neck); rot(this.head, p.head);
    this.root.updateMatrixWorld(true);
    this.torso.update(this.root);
    const B = BODY;
    for (const side of ['L', 'R']) {
      const L = this.limbs[side], s = L.s;
      const a = p.arms?.[side], l = p.legs?.[side];
      if (a) {
        const sh = V([B.chest.shoulder[0] * s, B.chest.shoulder[1], B.chest.shoulder[2]]).applyMatrix4(this.chest.matrixWorld);
        solve(sh, V(a.target), B.upperArm.length, B.forearm.grip, V(a.pole), -1, L.ua, L.fa);
      }
      if (l) {
        const hip = V([0.095 * s, 0, 0]).applyMatrix4(this.pelvis.matrixWorld);
        const ankle = V(l.target);
        solve(hip, ankle, B.thigh.length, B.shin.length, V(l.pole), 1, L.th, L.sh);
        const f = V(l.forward || [0, 0, 1]); f.y = 0; f.normalize();
        const y = new THREE.Vector3(0, 1, 0), x = new THREE.Vector3().crossVectors(y, f);
        L.ft.matrix.makeBasis(x, y, f).setPosition(ankle);
      }
    }
    this.root.updateMatrixWorld(true);
  }
}

// Two-bone IK. frontSign: -1 = the limb's front faces away from the pole (arms), +1 = towards (legs).
function solve(S, T, a, b, pole, frontSign, upper, lower) {
  const d = T.clone().sub(S);
  const dist = THREE.MathUtils.clamp(d.length(), Math.abs(a - b) + 1e-3, a + b - 1e-4);
  const dir = d.normalize();
  const x = (a * a - b * b + dist * dist) / (2 * dist), h = Math.sqrt(Math.max(a * a - x * x, 0));
  const perp = pole.clone().sub(dir.clone().multiplyScalar(pole.dot(dir))).normalize();
  const E = S.clone().addScaledVector(dir, x).addScaledVector(perp, h);
  const T2 = S.clone().addScaledVector(dir, dist);
  const frame = (from, to, obj) => {
    const y = from.clone().sub(to).normalize();
    const z = perp.clone().sub(y.clone().multiplyScalar(perp.dot(y))).normalize().multiplyScalar(frontSign);
    const xa = new THREE.Vector3().crossVectors(y, z);
    obj.matrix.makeBasis(xa, y, z).setPosition(from);
  };
  frame(S, E, upper); frame(E, T2, lower);
}

// ---- Equipment -------------------------------------------------------------
export function bench({ position = [0, 0, 0], length = 1.2, width = 0.3, height = 0.45 }) {
  const g = new THREE.Group(); g.position.set(...position);
  const pad = new THREE.Mesh(new RoundedBoxGeometry(length, 0.085, width, 4, 0.025), mat(COLORS.pad, { roughness: 0.85 }));
  pad.position.y = height - 0.0425; g.add(pad);
  const fm = mat(COLORS.frame, { roughness: 0.5 });
  const tube = (w, h, d, x, y, z) => { const t = new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 2, 0.008), fm); t.position.set(x, y, z); g.add(t); };
  for (const xe of [-length / 2 + 0.15, length / 2 - 0.15]) {
    tube(0.05, height - 0.1, 0.05, xe, (height - 0.1) / 2 + 0.02, 0);   // upright
    tube(0.06, 0.04, width + 0.18, xe, 0.02, 0);                          // floor foot
  }
  tube(length - 0.3, 0.05, 0.05, 0, height - 0.11, 0);                    // rail under the pad
  return g;
}

export function barbell({ position = [0, 1, 0], plates = 1 }) {
  const g = new THREE.Group(); g.position.set(...position);
  const metal = mat(COLORS.bar, { metalness: 0.7, roughness: 0.35 });
  const cyl = (r, len, m, z) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 40), m); c.rotation.x = Math.PI / 2; c.position.z = z; g.add(c); return c; };
  cyl(0.0145, 1.32, metal, 0);
  const pm = mat(COLORS.plate, { roughness: 0.55 });
  for (const s of [1, -1]) {
    cyl(0.025, 0.42, metal, s * 0.87);           // sleeve
    cyl(0.04, 0.03, metal, s * 0.665);           // collar
    for (let i = 0; i < plates; i++) {
      const z = s * (0.71 + i * 0.05);
      cyl(0.225, 0.045, pm, z);
      cyl(0.06, 0.05, mat(0x333336), z);        // hub
    }
  }
  return g;
}

// ---- Scene -----------------------------------------------------------------
export function buildScene(spec, frame, style = 'clay') {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xffffff);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x5c5c5c, 0.95));
  const key = new THREE.DirectionalLight(0xffffff, 3.0);
  key.position.set(-0.6, 4.5, 2.2);
  key.shadow.mapSize.set(2048, 2048); key.shadow.radius = 4; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.01;
  Object.assign(key.shadow.camera, { left: -1.6, right: 1.6, top: 1.6, bottom: -1.6, near: 0.5, far: 10 });
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 1.0); fill.position.set(2.5, 2.5, -2.5); scene.add(fill);

  const fig = new Figure(spec.muscles);
  fig.pose(frame.pose);
  scene.add(fig.root);
  for (const e of [...(spec.equipment || []), ...(frame.equipment || [])]) {
    scene.add({ bench, barbell }[e.type](e));
  }
  if (style !== 'clay') restyle(fig.root, style);
  scene.userData.figure = fig.root;
  scene.updateMatrixWorld(true);
  return scene;
}

// World-space sample points of every mesh, for automatic framing.
export function samplePoints(scene, step = 7) {
  const pts = [], v = new THREE.Vector3();
  scene.traverse(o => {
    if (!o.isMesh) return;
    const pos = o.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += step) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone());
  });
  return pts;
}

// Keep the camera's viewing direction and field of view; move it so all points fit.
export function fitCamera(cam, pts, { position, target, margin = 0.9 }) {
  const dir = new THREE.Vector3(...position).sub(new THREE.Vector3(...target)).normalize();
  const T = new THREE.Vector3(...target);
  let dist = new THREE.Vector3(...position).distanceTo(T);
  const tv = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)), th = tv * cam.aspect;
  for (let it = 0; it < 40; it++) {
    cam.position.copy(T).addScaledVector(dir, dist); cam.lookAt(T); cam.updateMatrixWorld();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of pts) {
      const q = p.clone().project(cam);
      x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y);
    }
    const right = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0), up = new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1);
    T.addScaledVector(right, (x0 + x1) / 2 * dist * th * 0.8).addScaledVector(up, (y0 + y1) / 2 * dist * tv * 0.8);
    const span = Math.max((x1 - x0) / 2, (y1 - y0) / 2) / margin;
    dist *= 1 + (span - 1) * 0.8;
  }
  cam.position.copy(T).addScaledVector(dir, dist); cam.lookAt(T);
}

// Line-art styles: white fill (flat or with soft toon steps); muscles keep their colour.
let TOON;
function toonRamp() {
  if (TOON) return TOON;
  TOON = new THREE.DataTexture(new Uint8Array([185, 222, 255, 255]), 4, 1, THREE.RedFormat);
  TOON.minFilter = TOON.magFilter = THREE.NearestFilter; TOON.needsUpdate = true;
  return TOON;
}
function restyle(root, style) {
  const cache = new Map();
  // Toon materials are scaled down so the figure is not blown out by the scene lights.
  const make = (color, map = null) => style === 'line'
    ? new THREE.MeshBasicMaterial({ color, map })
    : new THREE.MeshToonMaterial({ color: new THREE.Color(color).multiplyScalar(0.62), map, gradientMap: toonRamp() });
  root.traverse(o => {
    if (!o.isMesh) return;
    const m = o.material, key = m.userData.muscle ? m.color.getHex() : 'white';
    if (!cache.has(key)) cache.set(key, m.userData.muscle ? make(m.color, m.map) : make(0xffffff));
    o.material = cache.get(key);
  });
}
