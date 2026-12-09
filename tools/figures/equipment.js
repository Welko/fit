// Equipment for the exercise figures: free weights, benches, bars, cables and machines.
// Machines are composed in the pose file from simple parts (pads, tubes, discs, weight stacks).
// Units are metres; Y is up. Each builder returns a THREE.Group at its own origin.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const D = THREE.MathUtils.degToRad;
const V = a => new THREE.Vector3(...a);

export const EQ_COLORS = {
  pad: 0x26272a, frame: 0xf3f3f3, plate: 0x1c1c1e, bar: 0x8d9095, hub: 0x333336,
  box: 0x9a9da3, stack: 0x3a3b3f, mat: 0x3a3c40, cable: 0x2a2a2c, grip: 0x2c2d31, wood: 0xb89a74,
};
const cache = new Map();
export function eqMat(name) {
  if (!cache.has(name)) {
    const o = { pad: { roughness: 0.85 }, frame: { roughness: 0.5 }, bar: { metalness: 0.7, roughness: 0.35 }, plate: { roughness: 0.55 } }[name] || {};
    cache.set(name, new THREE.MeshStandardMaterial({ color: EQ_COLORS[name] ?? name, roughness: 0.72, metalness: 0, ...o }));
  }
  return cache.get(name);
}

// ---- Primitives ---------------------------------------------------------------
export function box(size, at = [0, 0, 0], rot = [0, 0, 0], c = 'pad', radius) {
  const r = radius ?? Math.min(0.025, Math.min(...size) * 0.3);
  const m = new THREE.Mesh(new RoundedBoxGeometry(...size, 2, r), eqMat(c));
  m.position.set(...at); m.rotation.set(...rot.map(D));
  return m;
}
// Cylinder between two points.
export function tube(from, to, r = 0.025, c = 'frame', seg = 16) {
  const a = V(from), b = V(to), len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), eqMat(c));
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return m;
}
// Disc (short cylinder) centred at `at`, its axis along `axis`.
export function disc(r, w, at, axis = [1, 0, 0], c = 'plate', seg = 40) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, seg), eqMat(c));
  m.position.set(...at); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), V(axis).normalize());
  return m;
}
// Smooth rope or cable through points.
export function rope(points, r = 0.005, c = 'cable') {
  const curve = new THREE.CatmullRomCurve3(points.map(p => (p.isVector3 ? p : V(p))));
  return new THREE.Mesh(new THREE.TubeGeometry(curve, 48, r, 6), eqMat(c));
}

// ---- Free weights ------------------------------------------------------------
// Along local Z (the placement code points Z from the right hand to the left hand).
export function barbell({ plates = 1, length = 1.32, plateR = 0.225, sleeves = true }) {
  const g = new THREE.Group(), z = new THREE.Vector3(0, 0, 1).toArray();
  g.add(disc(0.0145, length, [0, 0, 0], z, 'bar'));
  if (!sleeves) return g;
  const half = length / 2;
  for (const s of [1, -1]) {
    g.add(disc(0.025, 0.42, [0, 0, s * (half + 0.21)], z, 'bar'));   // sleeve
    g.add(disc(0.04, 0.03, [0, 0, s * (half + 0.005)], z, 'bar'));   // collar
    for (let i = 0; i < plates; i++) {
      const pz = s * (half + 0.05 + i * 0.05);
      g.add(disc(plateR, 0.045, [0, 0, pz], z, 'plate'), disc(0.06, 0.05, [0, 0, pz], z, 'hub'));
    }
  }
  return g;
}
export const ezbar = o => barbell({ length: 0.9, plateR: 0.16, ...o });

export function dumbbell({ heads = 0.05 }) {
  const g = new THREE.Group(), z = [0, 0, 1];
  g.add(disc(0.015, 0.17, [0, 0, 0], z, 'bar', 24));
  for (const s of [1, -1]) g.add(disc(heads, 0.06, [0, 0, s * 0.1], z, 'plate', 6));
  return g;
}

// ---- Benches, bars, boxes ---------------------------------------------------
// Flat bench along X. incline (deg): a back pad rising towards -X from `hinge` (x), seat towards +X.
export function bench({ length = 1.2, width = 0.3, height = 0.45, incline = 0, hinge = 0.05, seat = 0.4 }) {
  const g = new THREE.Group();
  if (!incline) g.add(box([length, 0.085, width], [0, height - 0.0425, 0]));
  else {
    g.add(box([seat, 0.085, width], [hinge + seat / 2, height - 0.0425, 0]));
    const back = 0.85, a = D(incline);
    g.add(box([back, 0.085, width], [hinge - Math.cos(a) * back / 2, height - 0.0425 + Math.sin(a) * back / 2, 0], [0, 0, -incline]));
    g.add(tube([hinge - Math.cos(a) * 0.55, 0.04, 0], [hinge - Math.cos(a) * 0.55, height - 0.05 + Math.sin(a) * 0.5, 0], 0.022)); // back support
  }
  for (const xe of [-length / 2 + 0.15, length / 2 - 0.15]) {
    g.add(box([0.05, height - 0.1, 0.05], [xe, (height - 0.1) / 2 + 0.02, 0], [0, 0, 0], 'frame', 0.008)); // upright
    g.add(box([0.06, 0.04, width + 0.18], [xe, 0.02, 0], [0, 0, 0], 'frame', 0.008));                      // floor foot
  }
  g.add(box([length - 0.3, 0.05, 0.05], [0, height - 0.11, 0], [0, 0, 0], 'frame', 0.008));
  return g;
}

export function pullupBar({ height = 2.15, width = 1.3 }) {
  const g = new THREE.Group();
  g.add(tube([-(width + 0.1) / 2, height, 0], [(width + 0.1) / 2, height, 0], 0.016, 'bar', 24));
  for (const s of [1, -1]) {
    g.add(box([0.06, height + 0.08, 0.06], [s * (width / 2 + 0.03), (height + 0.08) / 2, 0], [0, 0, 0], 'frame', 0.01));
    g.add(box([0.07, 0.04, 0.8], [s * (width / 2 + 0.03), 0.02, 0], [0, 0, 0], 'frame', 0.01));
  }
  return g;
}

// Parallel bars along Z, `width` apart.
export function dipBars({ height = 1.25, width = 0.55, length = 0.9 }) {
  const g = new THREE.Group();
  for (const s of [1, -1]) {
    const x = s * width / 2;
    g.add(tube([x, height, -length / 2], [x, height, length / 2], 0.02, 'bar', 20));
    for (const z of [-length / 2 + 0.08, length / 2 - 0.08]) g.add(tube([x, 0, z], [x, height, z], 0.025));
    g.add(box([0.06, 0.04, length], [x, 0.02, 0], [0, 0, 0], 'frame', 0.01));
  }
  return g;
}

// Wall bars: a ladder against a wall (in the XY plane, at z = 0).
export function wallBars({ height = 2.4, width = 0.9, rungs = 14 }) {
  const g = new THREE.Group();
  for (const s of [1, -1]) g.add(box([0.06, height, 0.08], [s * width / 2, height / 2, 0], [0, 0, 0], 'wood', 0.01));
  for (let i = 1; i <= rungs; i++) { const y = i * height / (rungs + 1); g.add(tube([-width / 2, y, 0], [width / 2, y, 0], 0.016, 'wood')); }
  return g;
}

export function mat({ length = 1.8, width = 0.6 }) {
  const g = new THREE.Group();
  g.add(box([length, 0.015, width], [0, 0.0075, 0], [0, 0, 0], 'mat', 0.006));
  return g;
}

// Plyo box or step.
export const block = ({ size = [0.6, 0.5, 0.45] }) => { const g = new THREE.Group(); g.add(box(size, [0, size[1] / 2, 0], [0, 0, 0], 'box', 0.015)); return g; };

// Weight stack: a frame with a column of plates, at its own origin on the floor.
export function stack({ height = 2.0, plates = 10 }) {
  const g = new THREE.Group();
  for (const s of [1, -1]) g.add(tube([s * 0.14, 0, 0], [s * 0.14, height, 0], 0.025));
  g.add(box([0.36, 0.05, 0.12], [0, height, 0], [0, 0, 0], 'frame', 0.01));
  g.add(box([0.36, 0.05, 0.3], [0, 0.025, 0], [0, 0, 0], 'frame', 0.01));
  for (let i = 0; i < plates; i++) g.add(box([0.24, 0.03, 0.1], [0, 0.08 + i * 0.033, 0], [0, 0, 0], 'stack', 0.005));
  return g;
}

// Generic parts list for machines: {box:[w,h,d], at, rot, c} | {tube:[from,to], r, c} | {disc:r, w, at, axis, c} | {stack:{...}, at, rot}
export function parts({ items = [] }) {
  const g = new THREE.Group();
  for (const it of items) {
    if (it.box) g.add(box(it.box, it.at, it.rot, it.c || 'pad', it.radius));
    else if (it.tube) g.add(tube(it.tube[0], it.tube[1], it.r ?? 0.025, it.c || 'frame'));
    else if (it.disc) g.add(disc(it.disc, it.w ?? 0.04, it.at, it.axis, it.c || 'plate'));
    else if (it.stack) { const s = stack(it.stack); s.position.set(...(it.at || [0, 0, 0])); s.rotation.set(...(it.rot || [0, 0, 0]).map(D)); g.add(s); }
  }
  return g;
}

// ---- Cardio ------------------------------------------------------------------
// Stationary bike facing +Z: saddle, handlebars, flywheel; crank at `crank`.
export const BIKE = { saddle: [0, 0.95, -0.25], bars: [0, 1.1, 0.35], crank: [0, 0.32, 0.05], crankLen: 0.17 };
export function bike() {
  const g = new THREE.Group(), B = BIKE;
  g.add(box([0.14, 0.05, 0.26], B.saddle, [0, 0, 0], 'pad', 0.02));
  g.add(tube([0, 0.08, -0.45], [0, 0.08, 0.5], 0.03), tube([0, 0.08, -0.3], [B.saddle[0], B.saddle[1] - 0.03, B.saddle[2]], 0.03));
  g.add(tube([0, 0.08, 0.35], [0, B.bars[1] - 0.02, 0.32], 0.03), tube([-0.22, B.bars[1], B.bars[2]], [0.22, B.bars[1], B.bars[2]], 0.016, 'grip'));
  g.add(disc(0.25, 0.05, [0, 0.42, 0.28], [1, 0, 0], 'stack'), disc(0.06, 0.07, B.crank, [1, 0, 0], 'hub'));
  for (const s of [1, -1]) g.add(box([0.3, 0.04, 0.07], [0, 0.02, s * 0.45], [0, 0, 0], 'frame', 0.01));
  return g;
}
// Rowing machine along Z (handle end at +Z): rail, seat at `seat` z, footplates, flywheel.
export function rower({ seat = -0.45 }) {
  const g = new THREE.Group();
  g.add(box([0.12, 0.05, 2.0], [0, 0.3, -0.3], [0, 0, 0], 'frame', 0.01));
  g.add(box([0.32, 0.06, 0.3], [0, 0.36, seat], [0, 0, 0], 'pad', 0.02));
  g.add(disc(0.24, 0.12, [0, 0.45, 0.85], [1, 0, 0], 'stack'));
  for (const s of [1, -1]) g.add(box([0.12, 0.2, 0.04], [s * 0.1, 0.42, 0.55], [-30, 0, 0], 'pad', 0.01));
  g.add(tube([0, 0.05, 0.75], [0, 0.3, 0.75], 0.03), tube([0, 0.05, -1.25], [0, 0.3, -1.25], 0.03));
  return g;
}
// Tennis racket, handle along local Z from the origin (placed in the right hand).
export function racket() {
  const g = new THREE.Group();
  g.add(tube([0, 0, -0.06], [0, 0, 0.22], 0.016, 'grip'));
  const head = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.009, 8, 40), eqMat('pad'));
  head.scale.set(0.8, 1.05, 1); head.position.set(0, 0, 0.36); head.rotation.y = Math.PI / 2; g.add(head);
  const strings = new THREE.Mesh(new THREE.CircleGeometry(0.125, 32), new THREE.MeshStandardMaterial({ color: 0xdddddd, transparent: true, opacity: 0.5, side: THREE.DoubleSide }));
  strings.scale.set(0.8, 1.05, 1); strings.position.copy(head.position); strings.rotation.y = Math.PI / 2; g.add(strings);
  return g;
}

export const EQUIPMENT = { bench, barbell, ezbar, dumbbell, pullupBar, dipBars, wallBars, mat, block, stack, parts, bike, rower, racket };
