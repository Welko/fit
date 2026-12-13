// Exercise figure: a simple mannequin made of ellipsoids and tapered limbs,
// posed from JSON. Units are metres; Y is up.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { EQUIPMENT, rope, tube, disc } from './equipment.js';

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
    muscles: [], // glutes are part of the torso surface (TORSO_RELIEF, painted)
  },
  abdomen: {
    at: [0, 0.1, 0],
    muscles: [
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

const SPHERE = new THREE.SphereGeometry(1, 24, 16); // 720 triangles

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
const HIP = 0.095; // hip joints at (±HIP, 0, 0) in the pelvis frame
// Skinning segments: pelvis, abdomen, chest, left thigh, right thigh; their rest origins (pelvis frame).
const SEG_ORIGINS = [[0, 0, 0], [0, 0.1, 0], [0, 0.26, 0], [HIP, 0, 0], [-HIP, 0, 0]];
// When the hip bends, the lower buttock partly follows the thigh (skinning weight growing
// downwards), so it stretches over the back of the thigh instead of sticking out as a shelf.
// The blend leaves hard corners, so that region is then smoothed in proportion to the bend.
const GLUTE_THIGH = 1, GLUTE_SMOOTH = 8;
const smooth = (a, b, x) => { const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// Relief added to the lofted torso, outwards from its axis (pelvis frame at rest; x = |x|).
// Glutes: two lobes with a cleft. Abs: rectus blocks in three rows plus a smooth lower part.
// Abs rows: [centre y, half height, half width]; each block's inner edge is 4 mm from the midline.
const ABS_ROWS = [[0.045, 0.04, 0.024], [0.11, 0.031, 0.026], [0.175, 0.03, 0.029], [0.24, 0.029, 0.032]];
const ABS_Z0 = 0.02;
// Glutes; the back of the lowest rings is pulled down (GLUTE.drop) to form the gluteal fold.
const GLUTE = { x: 0.074, y: -0.06, rx: 0.06, ry: 0.07, depth: 0.026, drop: 0.035 };
function torsoRelief(x, y, z) {
  let d = 0;
  if (z < 0) {
    const g = Math.exp(-(((x - GLUTE.x) / GLUTE.rx) ** 2 + ((y - GLUTE.y) / GLUTE.ry) ** 2));
    d += GLUTE.depth * g * smooth(0.003, 0.022, x) * smooth(0, -0.04, z);
  } else {
    const f = smooth(ABS_Z0, 0.07, z), block = (dx, dy, hw, hh) => Math.max(0, 1 - ((dx / hw) ** 4 + (dy / hh) ** 4)) ** 0.5;
    let b = 0;
    ABS_ROWS.forEach(([cy, hh, hw], i) => { b = Math.max(b, (i ? 1 : 0.6) * block(x - hw - 0.004, y - cy, hw, hh)); });
    d += 0.006 * b * f;
  }
  return d;
}

class Torso {
  constructor(material, segments, N = 112, sub = 8) {
    this.segments = segments;
    // Catmull-Rom between rings for a smooth profile.
    const R = TORSO_RINGS, rings = [];
    for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < sub; k++) {
      const t = k / sub, p0 = R[Math.max(i - 1, 0)], p1 = R[i], p2 = R[i + 1], p3 = R[Math.min(i + 2, R.length - 1)];
      rings.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t * t * t)));
    }
    rings.push(R.at(-1));
    const sp = (v, e) => Math.sign(v) * Math.abs(v) ** e, rest = [], idx = [], drops = [];
    for (const [y, a, zf, zb] of rings) for (let j = 0; j < N; j++) {
      const th = (j / N) * Math.PI * 2, c = Math.cos(th);
      const x = a * sp(Math.sin(th), 0.82), z = (c >= 0 ? zf : zb) * sp(c, 0.82), r = Math.hypot(x, z) || 1;
      const d = torsoRelief(Math.abs(x), y, z);
      const drop = GLUTE.drop * smooth(0.0, -0.11, y) * smooth(0.0, -0.06, z) * (1 - smooth(0.1, 0.16, Math.abs(x))) * (0.35 + 0.65 * smooth(0.0, 0.045, Math.abs(x)));
      rest.push([x + d * x / r, y, z + d * z / r]); drops.push(drop);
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
    // The gluteal fold (drop) is applied when posing: full standing, none when the hip is bent.
    this.drops = rest.map((_, i) => drops[i] || 0);
    this.rest = rest.map(p => new THREE.Vector3(...p));
    this.weights = this.rest.map(p => {
      const t1 = smooth(0.05, 0.15, p.y), t2 = smooth(0.21, 0.31, p.y);
      const th = GLUTE_THIGH * smooth(0.05, -0.09, p.y), l = smooth(-0.03, 0.03, p.x);
      return [1 - t1 - th, t1 - t2, t2, th * l, th * (1 - l)];
    });
    // Vertices smoothed when the hip bends (the buttocks and around), with their grid neighbours.
    this.N = N; this.nr = nr;
    this.soft = [];
    this.rest.forEach((p, i) => {
      if (i >= nr * N) return; // caps
      const s = smooth(0.06, -0.06, p.y) * smooth(0.03, -0.04, p.z);
      if (s > 0) this.soft.push([i, s]);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(rest.flat(), 3));
    g.setAttribute('aRest', new THREE.Float32BufferAttribute(rest.flatMap((p, i) => [p[0], p[1] - this.drops[i], p[2]]), 3)); // for painted muscles
    g.setIndex(idx);
    this.mesh = new THREE.Mesh(g, material);
  }
  // Blend each vertex between the pelvis, abdomen, chest and thigh frames (simple skinning).
  update(root) {
    const inv = root.matrixWorld.clone().invert(), M = this.segments.map(s => s.matrixWorld.clone().premultiply(inv));
    // Hip bend: angle between each thigh's axis and the pelvis's (0 standing, 1 at 90°).
    const pelvisUp = new THREE.Vector3().setFromMatrixColumn(M[0], 1).normalize();
    const bend = M.length < 5 ? 0 : Math.max(...M.slice(3).map(t => {
      const thighUp = new THREE.Vector3().setFromMatrixColumn(t, 1).normalize();
      return THREE.MathUtils.clamp(Math.acos(THREE.MathUtils.clamp(thighUp.dot(pelvisUp), -1, 1)) / (Math.PI / 2), 0, 1.2);
    }));
    const fold = 1 - smooth(0.15, 0.6, bend);
    // When the hip bends, the lower buttock (which follows the thigh) is pulled in to the thigh's
    // own surface, so the two meet flush instead of the buttock diving into the thigh at an angle.
    const conform = smooth(0.1, 0.6, bend), B = BODY.thigh;
    const thighR = y => B.r[0] + (B.r[1] - B.r[0]) * THREE.MathUtils.clamp(-y / B.length, 0, 1);
    const pos = this.mesh.geometry.attributes.position, v = new THREE.Vector3(), out = new THREE.Vector3(), q = new THREE.Vector3();
    this.rest.forEach((p, i) => {
      out.set(0, 0, 0);
      q.set(p.x, p.y - this.drops[i] * fold, p.z);
      const w3 = this.weights[i][3] + this.weights[i][4];
      if (conform > 0 && w3 > 0) {
        const hx = q.x >= 0 ? HIP : -HIP, dx = q.x - hx, rr = Math.hypot(dx, q.z);
        const R = thighR(q.y) + 0.006, c = conform * smooth(0.3, 1, w3 / GLUTE_THIGH) * smooth(0.0, -0.05, q.z);
        if (rr > R && c > 0) { const k = (R + (rr - R) * (1 - c)) / rr; q.x = hx + dx * k; q.z *= k; }
      }
      this.weights[i].forEach((w, k) => { if (w > 0 && M[k]) out.addScaledVector(v.set(q.x - SEG_ORIGINS[k][0], q.y - SEG_ORIGINS[k][1], q.z - SEG_ORIGINS[k][2]).applyMatrix4(M[k]), w); });
      pos.setXYZ(i, out.x, out.y, out.z);
    });
    if (M.length < 5) return this.finish();
    // Laplacian smoothing on the ring grid, strength growing with the bend.
    const N = this.N, nr = this.nr, P = pos.array, tmp = new Float32Array(P.length);
    for (let it = 0; it < GLUTE_SMOOTH; it++) {
      tmp.set(P);
      for (const [i, s] of this.soft) {
        const r = Math.floor(i / N), j = i % N, nb = [r * N + (j + 1) % N, r * N + (j + N - 1) % N];
        if (r > 0) nb.push(i - N);
        if (r < nr - 1) nb.push(i + N);
        const k = 0.5 * s * Math.min(bend, 1);
        for (let c = 0; c < 3; c++) {
          let avg = 0; for (const n of nb) avg += tmp[n * 3 + c];
          P[i * 3 + c] = tmp[i * 3 + c] + k * (avg / nb.length - tmp[i * 3 + c]);
        }
      }
    }
    this.finish();
  }
  finish() {
    const pos = this.mesh.geometry.attributes.position;
    pos.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
    this.mesh.geometry.computeBoundingSphere();
  }
}

// ---- Shorts: painted on the body surface between the waist and a hem on each
// thigh (a function of position in the pelvis and thigh frames), with an ink line
// along the edges. Highlighted muscles keep their colour on top.
const SHORTS = { waist: 0.1, hem: -0.2, shade: 0.55 };
// Painted muscles on the torso (glutes, abs): fields of the rest position, in metres.
// paint: { uGlute: vec4 (rgb, on), uAbs: vec4, uFibres: texture } or null.
const PAINT_GLSL = `
  uniform vec4 uGlute, uAbs; uniform sampler2D uFibres;
  float gluteField(vec3 p) {
    // Rounded-square lobes; the inner side reaches the cleft, the lower side the gluteal fold.
    float dx = abs(p.x) - ${GLUTE.x.toFixed(3)}, dy = p.y - ${(GLUTE.y + 0.005).toFixed(3)};
    vec2 q = abs(vec2(dx / (dx < 0.0 ? 0.088 : 0.07), dy / (dy < 0.0 ? 0.14 : 0.1)));
    return min((1.0 - pow(pow(q.x, 2.5) + pow(q.y, 2.5), 0.4)) * 0.07, -p.z - 0.01);
  }
  float rbox(vec2 c, vec2 h, float r) { vec2 d = abs(c) - h + r; return -(length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r); }
  // Union of the rows (each grown by 4 mm so the grooves are inside).
  float absField(vec3 p) {
    float f = -1.0;
    ${ABS_ROWS.map(([cy, hh, hw]) => `f = max(f, rbox(vec2(abs(p.x) - ${(hw + 0.004).toFixed(4)}, p.y - ${cy.toFixed(4)}), vec2(${(hw + 0.004).toFixed(4)}, ${(hh + 0.004).toFixed(4)}), 0.01));`).join('\n    ')}
    return min(f, p.z - 0.03);
  }
  // Lines inside the abs: linea alba and the tendinous intersections.
  float absLines(vec3 p) {
    float l = abs(p.x);
    ${ABS_ROWS.slice(1).map(([cy, hh]) => `l = min(l, abs(p.y - ${(cy - hh - 0.002).toFixed(4)}));`).join('\n    ')}
    return l;
  }`;
// leg: the material is on the thighs (shorts end at the hem); otherwise on the torso (below the waist).
function withShorts(material, U, paint = null, leg = false) {
  material.userData.shortsU = U; material.userData.paint = paint; material.userData.leg = leg;
  material.defines = { ...(material.defines || {}), ...(leg ? { SHORTS_LEG: '' } : {}) };
  if (paint) Object.assign(material.defines, { PAINT: '' }, paint.rest ? { REST: '' } : {});
  if (paint?.rest) material.side = THREE.DoubleSide; // the stretched buttocks can fold over when the hip bends
  material.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, U, paint || {});
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vShortsPos;\n#ifdef REST\nattribute vec3 aRest; varying vec3 vRest;\n#endif')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvShortsPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n#ifdef REST\nvRest = aRest;\n#endif');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vShortsPos;
        #ifdef REST
        varying vec3 vRest;
        #endif
        uniform mat4 uPelvisInv, uThighInvL, uThighInvR; uniform float uWaist, uHem, uShade; uniform vec3 uInk;
        // Position in the frame of the nearer thigh.
        vec3 thighPos(vec3 p) {
          vec3 a = (uThighInvL * vec4(p, 1.0)).xyz, b = (uThighInvR * vec4(p, 1.0)).xyz;
          return length(a.xz) < length(b.xz) ? a : b;
        }
        float shortsField(vec3 p) {
          #ifdef SHORTS_LEG
          return thighPos(p).y - uHem;
          #elif defined(REST)
          return uWaist - vRest.y; // pinned to the torso surface
          #else
          return uWaist - (uPelvisInv * vec4(p, 1.0)).y;
          #endif
        }
        #ifdef PAINT
        ${PAINT_GLSL}
        #endif`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 bare = diffuseColor.rgb;
        float sv = shortsField(vShortsPos), sfw = max(fwidth(sv), 1e-6);
        diffuseColor.rgb *= mix(1.0, uShade, smoothstep(-sfw, sfw, sv));
        float pink = 0.0; // ink from painted muscle edges
        #ifdef PAINT
        {
          // Glutes: pelvis frame, so they also cover the thighs where those come through the buttocks.
          #ifdef REST
          vec3 p = vRest;
          #else
          vec3 p = (uPelvisInv * vec4(vShortsPos, 1.0)).xyz;
          #endif
          if (uGlute.a > 0.5) {
            #ifdef SHORTS_LEG
            // On the thigh: its top at the back, where the glute wraps over when the hip bends.
            vec3 t = thighPos(vShortsPos);
            float back = -t.z / max(length(t.xz), 1e-4); // 1 straight behind the thigh
            float fh = min(t.y + 0.1, (back - 0.45) * 0.08), fg = gluteField(p);
            float f = max(fg, fh), w = max(fwidth(f), 1e-6);
            vec2 uv = fh > fg ? vec2(atan(t.x, -t.z) * 1.2, t.y * 3.0) // fibres along the thigh
                              : vec2(abs(p.x) * 0.8 + p.y * 0.6, p.y * 0.8 - abs(p.x) * 0.6) * vec2(14.0, 3.0);
            #else
            float f = gluteField(p), w = max(fwidth(f), 1e-6);
            vec2 uv = vec2(abs(p.x) * 0.8 + p.y * 0.6, p.y * 0.8 - abs(p.x) * 0.6) * vec2(14.0, 3.0);
            #endif
            vec3 col = bare * uGlute.rgb * texture2D(uFibres, uv).rgb;
            diffuseColor.rgb = mix(diffuseColor.rgb, col, smoothstep(-w, w, f));
            float inside = smoothstep(-w, w, f), cw = max(fwidth(p.x), 1e-6);
            pink = max(pink, max(1.0 - smoothstep(w * 0.7, w * 2.0, abs(f)), inside * 0.8 * (1.0 - smoothstep(cw * 0.5, cw * 1.5, abs(p.x)))));
          }
          #ifdef REST
          p = vRest;
          if (uAbs.a > 0.5) {
            float f = absField(p), w = max(fwidth(f), 1e-6);
            vec3 col = bare * uAbs.rgb * texture2D(uFibres, vec2(p.x * 14.0, p.y * 3.0)).rgb;
            float inside = smoothstep(-w, w, f);
            diffuseColor.rgb = mix(diffuseColor.rgb, col, inside);
            float l = absLines(p), lw = max(fwidth(l), 1e-6);
            pink = max(pink, max(1.0 - smoothstep(w * 0.7, w * 2.0, abs(f)), inside * 0.45 * (1.0 - smoothstep(lw * 0.5, lw * 1.5, l))));
          }
          #endif
        }
        #endif`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, uInk, max(pink, 1.0 - smoothstep(sfw * 0.7, sfw * 2.0, abs(sv))));`);
  };
  material.customProgramCacheKey = () => 'shorts' + (leg ? '-leg' : '') + (paint ? '-paint' : '') + (paint?.rest ? '-rest' : '');
  return material;
}

const ARM_GROUPS = new Set(['front_delts', 'side_delts', 'rear_delts', 'biceps', 'brachialis', 'triceps', 'forearms', 'neck']);

// ---- Head: one lofted surface (cranium, face, jaw and chin); +Z is the face ----
// Rings: [y, half width, z of the front surface, z of the back surface, front squareness].
const HEAD_RINGS = [
  [0.000, 0.028, 0.080, 0.058, 0.55], // underside of the chin
  [0.010, 0.040, 0.086, 0.004, 0.55], // chin
  [0.030, 0.051, 0.090, -0.030, 0.6],  // mouth
  [0.052, 0.059, 0.093, -0.052, 0.65], // jaw angle
  [0.075, 0.065, 0.095, -0.072, 0.7],
  [0.098, 0.070, 0.096, -0.086, 0.72], // cheekbones
  [0.122, 0.074, 0.094, -0.097, 0.75], // eyes
  [0.146, 0.076, 0.090, -0.102, 0.78], // brow
  [0.170, 0.075, 0.085, -0.102, 0.8],
  [0.194, 0.068, 0.071, -0.094, 0.85],
  [0.214, 0.054, 0.049, -0.077, 0.9],
  [0.229, 0.032, 0.016, -0.047, 0.9],
  [0.236, 0.010, -0.006, -0.022, 0.9],
];
function headGeometry(R = HEAD_RINGS, N = 72, sub = 4) {
  const rings = [];
  for (let i = 0; i < R.length - 1; i++) for (let k = 0; k < sub; k++) {
    const t = k / sub, p0 = R[Math.max(i - 1, 0)], p1 = R[i], p2 = R[i + 1], p3 = R[Math.min(i + 2, R.length - 1)];
    rings.push(p1.map((_, j) => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t * t + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t * t * t)));
  }
  rings.push(R.at(-1));
  const sp = (v, e) => Math.sign(v) * Math.abs(v) ** e, pos = [], idx = [];
  for (const [y, a, zF, zB, eF] of rings) {
    const c = (zF + zB) / 2, hf = zF - c;
    for (let j = 0; j < N; j++) {
      const th = j / N * Math.PI * 2, co = Math.cos(th), e = co > 0 ? eF : 0.9;
      pos.push(a * sp(Math.sin(th), e), y, c + hf * sp(co, e));
    }
  }
  const nr = rings.length;
  for (let r = 0; r < nr - 1; r++) for (let j = 0; j < N; j++) { const a = r * N + j, b = r * N + (j + 1) % N; idx.push(a, b, a + N, b, b + N, a + N); }
  const bot = pos.length / 3; pos.push(0, rings[0][0] - 0.003, (rings[0][2] + rings[0][3]) / 2);
  const top = bot + 1; pos.push(0, rings.at(-1)[0] + 0.002, (rings.at(-1)[2] + rings.at(-1)[3]) / 2);
  for (let j = 0; j < N; j++) { idx.push(bot, (j + 1) % N, j); const t0 = (nr - 1) * N; idx.push(top, t0 + j, t0 + (j + 1) % N); }
  // Facial relief: eye sockets, brow ridge, cheekbones (only on the face side).
  const bump = (x, y, cx, cy, rx, ry) => Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
  for (let i = 0; i < pos.length; i += 3) {
    const x = Math.abs(pos[i]), y = pos[i + 1], z = pos[i + 2];
    if (z <= 0.02) continue;
    const front = THREE.MathUtils.smoothstep(z, 0.02, 0.07);
    const d = -0.007 * bump(x, y, 0.031, 0.118, 0.019, 0.013)   // eye socket
      + 0.004 * bump(x, y, 0.03, 0.142, 0.03, 0.009)            // brow ridge
      + 0.004 * bump(x, y, 0.052, 0.092, 0.018, 0.014)          // cheekbone
      + 0.003 * bump(x, y, 0.0, 0.006, 0.022, 0.012)            // chin point
      + 0.003 * bump(x, y, 0.0, 0.045, 0.02, 0.006)             // lips
      + 0.004 * bump(x, y, 0.014, 0.081, 0.006, 0.005);         // nostril wings
    // Nose: a ridge from the brow to the tip, then a quick fall to its base.
    const t = THREE.MathUtils.clamp((0.128 - y) / 0.04, 0, 1);
    const a = y >= 0.088 ? 0.003 + 0.019 * t ** 1.5 : 0.022 * THREE.MathUtils.smoothstep(y, 0.074, 0.088);
    const sx = 0.006 + 0.006 * t;
    pos[i + 2] += (d + a * Math.exp(-((x / sx) ** 2))) * front;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

function ellipsoid(c, r, m, rot) {
  const e = new THREE.Mesh(SPHERE, m);
  e.position.set(...c); e.scale.set(...r);
  if (rot) e.rotation.set(D(rot[0]), D(rot[1]), D(rot[2]));
  return e;
}
// Tapered limb along -Y from the origin, with rounded ends (left out where another part covers them).
function taper(len, r0, r1, m, { top = true, bottom = true } = {}) {
  const g = new THREE.Group();
  const cyl = new THREE.Mesh(new THREE.CylinderGeometry(r0, r1, len, 24, 1, true), m);
  cyl.position.y = -len / 2;
  g.add(cyl);
  if (top) g.add(ellipsoid([0, 0, 0], [r0, r0, r0], m));
  if (bottom) g.add(ellipsoid([0, -len, 0], [r1, r1, r1], m));
  return g;
}

export class Figure {
  constructor(highlight = {}) {
    this.U = { uPelvisInv: { value: new THREE.Matrix4() }, uThighInvL: { value: new THREE.Matrix4() }, uThighInvR: { value: new THREE.Matrix4() },
      uWaist: { value: SHORTS.waist }, uHem: { value: SHORTS.hem }, uShade: { value: SHORTS.shade }, uInk: { value: new THREE.Color(0x1a1a1a) } };
    // skin: body with shorts painted on; plain: arms, neck and head (never inside the shorts).
    this.mats = { skin: null, plain: mat(COLORS.skin), primary: muscleMat(COLORS.primary), secondary: muscleMat(COLORS.secondary) };
    this.hl = {};
    for (const g of highlight.primary || []) this.hl[g] = this.mats.primary;
    for (const g of highlight.secondary || []) this.hl[g] = this.mats.secondary;
    const tint = g => { const m = this.hl[g]; return new THREE.Vector4(...(m ? m.color.toArray() : [1, 1, 1]), m ? 1 : 0); };
    this.paint = { uGlute: { value: tint('glutes') }, uAbs: { value: tint('abs') }, uFibres: { value: fibres() } };
    this.mats.skin = withShorts(mat(COLORS.skin), this.U, this.paint);      // torso parts
    this.mats.leg = withShorts(mat(COLORS.skin), this.U, this.paint, true); // thighs
    this.root = new THREE.Group();
    this.build();
  }
  m(group, leg = false) { return this.hl[group] || (ARM_GROUPS.has(group) ? this.mats.plain : leg ? this.mats.leg : this.mats.skin); }
  seg(name, side) {
    const L = this.limbs[side];
    return { pelvis: this.pelvis, abdomen: this.abdomen, chest: this.chest, neck: this.neck, head: this.head,
      upperArm: L.ua, forearm: L.fa, thigh: L.th, shin: L.sh, foot: L.ft }[name];
  }
  muscles(parent, list, side = 1, mirror = false, leg = false) {
    for (const [g, c, r, rot] of list) {
      const add = s => parent.add(ellipsoid([c[0] * s, c[1], c[2]], r, this.m(g, leg), rot && [rot[0], rot[1] * s, rot[2] * s]));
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
    this.torso = new Torso(withShorts(mat(COLORS.skin), this.U, { ...this.paint, rest: true }), [this.pelvis, this.abdomen, this.chest]);
    this.root.add(this.torso.mesh);
    this.muscles(this.chest, B.chest.muscles, 1, true);
    this.neck = new THREE.Group(); this.neck.position.set(...B.neck.at); this.chest.add(this.neck);
    const H = this.mats.plain;
    const nk = taper(0.1, 0.052, 0.056, H, { top: false }); nk.rotation.x = Math.PI; this.neck.add(nk); // lower end inside the torso
    this.head = new THREE.Group(); this.head.position.set(...B.head.at); this.neck.add(this.head);
    this.head.add(new THREE.Mesh(headGeometry(), H));
    for (const s of [1, -1]) this.head.add(ellipsoid([0.072 * s, 0.11, -0.012], [0.012, 0.027, 0.018], H)); // ears

    // Limbs (posed in world space by IK)
    this.limbs = {};
    for (const [side, s] of [['L', 1], ['R', -1]]) {
      const ua = new THREE.Group(); ua.matrixAutoUpdate = false;
      const A = this.mats.plain;
      ua.add(taper(B.upperArm.length, ...B.upperArm.r, A, { top: false, bottom: false }), ellipsoid([0, 0, 0], [0.05, 0.05, 0.05], A)); // elbow: forearm's end
      this.muscles(ua, B.upperArm.muscles, s);
      const fa = new THREE.Group(); fa.matrixAutoUpdate = false;
      fa.add(taper(B.forearm.length, ...B.forearm.r, A, { bottom: false })); // wrist inside the fist
      this.muscles(fa, B.forearm.muscles, s);
      const fist = new THREE.Mesh(new RoundedBoxGeometry(0.075, 0.1, 0.085, 3, 0.03), A); fist.position.set(0, -B.forearm.grip + 0.005, 0.006); fa.add(fist);
      // Open hand (flat on a floor, bench or wall): palm and fingers as one paddle, plus a thumb.
      const open = new THREE.Group(); open.matrixAutoUpdate = false; open.visible = false; this.root.add(open);
      open.add(new THREE.Mesh(new RoundedBoxGeometry(0.085, 0.026, 0.175, 3, 0.012), A));
      const thumb = new THREE.Mesh(new RoundedBoxGeometry(0.024, 0.022, 0.07, 2, 0.01), A); thumb.position.set(-0.045 * s, 0, -0.02); thumb.rotation.y = 0.5 * s; open.add(thumb);
      const th = new THREE.Group(); th.matrixAutoUpdate = false;
      th.add(taper(B.thigh.length, ...B.thigh.r, this.mats.leg, { bottom: false })); // knee: shin's end
      this.muscles(th, B.thigh.muscles, s, false, true);
      const sh = new THREE.Group(); sh.matrixAutoUpdate = false;
      const P = this.mats.plain; // below the shorts
      sh.add(taper(B.shin.length, ...B.shin.r, P, { bottom: false })); // ankle inside the foot
      this.muscles(sh, B.shin.muscles, s, false, true);
      sh.add(ellipsoid([0, 0, 0.045], [0.032, 0.036, 0.02], P)); // knee cap
      const ft = new THREE.Group(); ft.matrixAutoUpdate = false;
      ft.add(ellipsoid([0, -0.05, 0.06], [0.04, 0.028, 0.105], P), ellipsoid([0, -0.035, 0.0], [0.034, 0.04, 0.05], P));
      
      this.root.add(ua, fa, th, sh, ft);
      this.limbs[side] = { ua, fa, th, sh, ft, s, fist, open };
    }
    this.torso.segments.push(this.limbs.L.th, this.limbs.R.th);
  }

  // Mirror a world point or direction through the body's mid-plane (pelvis frame).
  mirror(v, isDir) {
    const M = this.pelvis.matrixWorld, inv = M.clone().invert();
    if (isDir) { const r = new THREE.Matrix4().extractRotation(M); const l = v.clone().applyMatrix4(new THREE.Matrix4().extractRotation(inv)); l.x = -l.x; return l.applyMatrix4(r); }
    const l = v.clone().applyMatrix4(inv); l.x = -l.x; return l.applyMatrix4(M);
  }
  // Targets: [x,y,z] world | {at: segment, p: [x,y,z]} | {hang: fraction} (straight down from the shoulder).
  point(t, side, mirrored, from) {
    if (Array.isArray(t)) { const v = V(t); return mirrored ? this.mirror(v) : v; }
    if (t.at) { const p = V(t.p); if (mirrored) p.x = -p.x; return p.applyMatrix4(this.seg(t.at, side).matrixWorld); }
    if (t.hang) return from.clone().add(new THREE.Vector3(0, -(BODY.upperArm.length + BODY.forearm.grip) * t.hang, 0));
  }
  dir(d, side, mirrored) {
    if (Array.isArray(d)) { const v = V(d); return mirrored ? this.mirror(v, true) : v; }
    const v = V(d.d); if (mirrored) v.x = -v.x;
    return v.applyMatrix4(new THREE.Matrix4().extractRotation(this.seg(d.in, side).matrixWorld));
  }
  limbSpec(group, side) {
    if (!group) return null;
    if (group[side]) return { spec: group[side], mirrored: false };
    if (group.both) return { spec: group.both, mirrored: side === 'R' };
    return null;
  }

  // pose: { position, rotation, spine, chest, neck, head, arms: {L:{target,pole}}, legs: {L:{target,pole,forward}} }
  pose(p) {
    this.pelvis.position.set(...(p.position || [0, 0, 0]));
    const rot = (o, r) => r && o.rotation.set(D(r[0]), D(r[1]), D(r[2]));
    rot(this.pelvis, p.rotation); rot(this.abdomen, p.spine); rot(this.chest, p.chest);
    // orient: {up, front} — the pelvis's up (towards the head) and front, in world directions.
    if (p.orient) {
      const y = V(p.orient.up).normalize(), z = V(p.orient.front); z.addScaledVector(y, -z.dot(y)).normalize();
      this.pelvis.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(y, z), y, z));
    }
    rot(this.neck, p.neck); rot(this.head, p.head);
    this.root.updateMatrixWorld(true);
    const B = BODY;
    for (const side of ['L', 'R']) {
      const L = this.limbs[side], s = L.s;
      const a = this.limbSpec(p.arms, side), l = this.limbSpec(p.legs, side);
      if (a) {
        const sh = V([B.chest.shoulder[0] * s, B.chest.shoulder[1], B.chest.shoulder[2]]).applyMatrix4(this.chest.matrixWorld);
        const T = this.point(a.spec.target, side, a.mirrored, sh), pole = this.dir(a.spec.pole, side, a.mirrored);
        const o = a.spec.open;
        // elbow: where the elbow rests (world or {at, p}); the upper arm points at it, the forearm at the hand.
        const E = a.spec.elbow && this.point(a.spec.elbow, side, a.mirrored);
        const reach = (end, len) => E ? chain(sh, E, end, B.upperArm.length, len, pole, -1, L.ua, L.fa) : solve(sh, end, B.upperArm.length, len, pole, -1, L.ua, L.fa);
        L.fist.visible = !o; L.open.visible = !!o; L.palm = null;
        if (o) {
          // Open hand: the target is the middle of the palm on the surface; normal points out of the
          // back of the hand, fingers along the hand.
          const n = this.dir(o.normal || [0, 1, 0], side, a.mirrored).normalize();
          const f = this.dir(o.fingers || [0, 0, 1], side, a.mirrored); f.addScaledVector(n, -f.dot(n)).normalize();
          const wrist = T.clone().addScaledVector(n, 0.013).addScaledVector(f, -0.07);
          reach(wrist, B.forearm.length);
          // Hang the hand on the wrist actually reached (the target may be out of reach).
          const reached = new THREE.Vector3(0, -B.forearm.length, 0).applyMatrix4(L.fa.matrix), c = reached.addScaledVector(f, 0.07);
          L.open.matrix.makeBasis(new THREE.Vector3().crossVectors(n, f), n, f).setPosition(c);
          L.palm = { p: c.clone().addScaledVector(n, -0.013), axis: new THREE.Vector3().crossVectors(n, f) };
        } else reach(T, B.forearm.grip);
        // Twist (deg): turns the forearm and fist about the forearm's axis (e.g. a neutral grip).
        if (a.spec.twist) L.fa.matrix.multiply(new THREE.Matrix4().makeRotationY(D(a.spec.twist * (a.mirrored ? -1 : 1))));
        // palm: the direction the palm faces (world or {in, d}); turns the forearm about its axis to match.
        // The fist's palm is the forearm frame's -Z; a held bar or dumbbell lies along its X.
        if (a.spec.palm && !o) {
          const m = L.fa.matrix, y = new THREE.Vector3().setFromMatrixColumn(m, 1).normalize();
          const want = this.dir(a.spec.palm, side, a.mirrored).normalize().negate(); // desired +Z
          want.addScaledVector(y, -want.dot(y));
          if (want.lengthSq() > 1e-6) {
            want.normalize();
            const z = new THREE.Vector3().setFromMatrixColumn(m, 2).normalize();
            const ang = Math.atan2(new THREE.Vector3().crossVectors(z, want).dot(y), z.dot(want));
            m.multiply(new THREE.Matrix4().makeRotationY(ang));
          }
        }
      }
      if (l) {
        const hip = V([HIP * s, 0, 0]).applyMatrix4(this.pelvis.matrixWorld);
        const target = this.point(l.spec.target, side, l.mirrored);
        solve(hip, target, B.thigh.length, B.shin.length, this.dir(l.spec.pole, side, l.mirrored), 1, L.th, L.sh);
        const ankle = new THREE.Vector3(0, -B.shin.length, 0).applyMatrix4(L.sh.matrix); // reached, not the target
        const f = this.dir(l.spec.forward || [0, 0, 1], side, l.mirrored).normalize();
        // sole: the direction the sole faces (default down), e.g. up for a foot resting on its top.
        const up = l.spec.sole ? this.dir(l.spec.sole, side, l.mirrored).normalize().negate() : new THREE.Vector3(0, 1, 0);
        const y = up.addScaledVector(f, -up.dot(f)).normalize(), x = new THREE.Vector3().crossVectors(y, f);
        L.ft.matrix.makeBasis(x, y, f).setPosition(ankle);
      } else L.th.matrix.copy(this.pelvis.matrix).multiply(new THREE.Matrix4().makeTranslation(HIP * s, 0, 0));
    }
    this.root.updateMatrixWorld(true);
    this.torso.update(this.root); // after the legs: the buttocks partly follow the thighs
    // Frames for the painted-on shorts
    this.U.uPelvisInv.value.copy(this.pelvis.matrixWorld).invert();
    this.U.uThighInvL.value.copy(this.limbs.L.th.matrixWorld).invert();
    this.U.uThighInvR.value.copy(this.limbs.R.th.matrixWorld).invert();
  }
  // Fist centre and grip axis (world), for placing a bar or dumbbell.
  hand(side) {
    if (this.limbs[side].palm) return this.limbs[side].palm;
    const fa = this.limbs[side].fa;
    return { p: new THREE.Vector3(0, -BODY.forearm.grip, 0).applyMatrix4(fa.matrixWorld), axis: new THREE.Vector3().setFromMatrixColumn(fa.matrixWorld, 0).normalize() };
  }
}

// Two bones through a given elbow (or knee) direction: the upper bone points at E, the lower at T.
function chain(S, E, T, a, b, pole, frontSign, upper, lower) {
  const E2 = S.clone().add(E.clone().sub(S).setLength(a)), T2 = E2.clone().add(T.clone().sub(E2).setLength(b));
  const frame = (from, to, obj) => {
    const y = from.clone().sub(to).normalize();
    const z = pole.clone().addScaledVector(y, -pole.dot(y)).normalize().multiplyScalar(frontSign);
    obj.matrix.makeBasis(new THREE.Vector3().crossVectors(y, z), y, z).setPosition(from);
  };
  frame(S, E2, upper); frame(E2, T2, lower);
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

// ---- Equipment (builders in equipment.js) -----------------------------------
// Place equipment: at 'hands' (between the fists), 'handL' / 'handR', or at position/rotation
// (in a body segment's frame with on: 'chest', etc., so it moves with the body).
// 'cable' and 'jumpRope' are drawn between fixed points and the hands.
function placeEquipment(e, fig) {
  if (e.type === 'cable') return cable(e, fig);
  if (e.type === 'jumpRope') return jumpRope(fig);
  if (e.type === 'link') return link(e, fig);
  if (e.type === 'roller') return roller(e, fig);
  const g = EQUIPMENT[e.type](e), Z = new THREE.Vector3(0, 0, 1);
  if (e.at === 'hands') {
    const L = fig.hand('L').p, R = fig.hand('R').p;
    g.position.copy(L).add(R).multiplyScalar(0.5);
    g.quaternion.setFromUnitVectors(Z, L.clone().sub(R).normalize());
  } else if (e.at === 'handL' || e.at === 'handR') {
    const h = fig.hand(e.at.slice(-1));
    g.position.copy(h.p); g.quaternion.setFromUnitVectors(Z, h.axis);
  } else {
    if (e.position) g.position.set(...e.position);
    if (e.rotation) g.rotation.set(...e.rotation.map(D));
  }
  if (e.on) { g.updateMatrix(); g.matrix.premultiply(fig.seg(e.on, e.side || 'L').matrixWorld); g.matrix.decompose(g.position, g.quaternion, g.scale); } // coordinates in a body segment's frame
  return g;
}

// Cable from a pulley (on a tower column unless tower: false) to the hands, with a handle:
// 'bar' between the fists, 'rope' (two ends), or 'd' (one hand: hands 'L' or 'R').
function cable(e, fig) {
  const g = new THREE.Group(), P = V(e.pulley), handle = e.handle || 'd';
  const L = fig.hand('L').p, R = fig.hand('R').p;
  const hands = e.hands === 'L' ? [L] : e.hands === 'R' ? [R] : [L, R];
  const mid = hands.reduce((a, h) => a.add(h), new THREE.Vector3()).multiplyScalar(1 / hands.length);
  let attach = mid.clone();
  if (handle === 'bar' && hands.length === 2) {
    const d = L.clone().sub(R).normalize();
    g.add(tube(R.clone().addScaledVector(d, -0.06).toArray(), L.clone().addScaledVector(d, 0.06).toArray(), 0.014, 'bar'));
  } else if (handle === 'rope' && hands.length === 2) {
    attach = mid.clone().add(P.clone().sub(mid).normalize().multiplyScalar(e.rope || 0.14)); // rope: length from the hands to the knot
    for (const h of hands) g.add(rope([attach, attach.clone().lerp(h, 0.5).addScaledVector(P.clone().sub(mid).normalize(), -0.02), h], 0.012, 'grip'));
  } else for (const h of hands) g.add(tube(h.clone().add(new THREE.Vector3(0, 0.05, 0)).toArray(), h.clone().add(new THREE.Vector3(0, -0.05, 0)).toArray(), 0.012, 'grip'));
  g.add(tube(P.toArray(), attach.toArray(), 0.007, 'cable', 8));
  g.add(disc(0.045, 0.025, P.toArray(), [1, 0, 0], 'hub', 24));
  if (e.tower !== false) {
    // Column behind the pulley, away from the figure.
    const away = P.clone().sub(mid); away.y = 0; away.normalize();
    const c = P.clone().addScaledVector(away, 0.07), top = Math.max(0.5, P.y + 0.2);
    g.add(tube([c.x, 0, c.z], [c.x, top, c.z], 0.045, 'frame', 12));
    g.add(tube([c.x - 0.15, 0.02, c.z], [c.x + 0.15, 0.02, c.z], 0.025, 'frame', 8)); // foot
  }
  return g;
}

// Machine handle: a grip in the hand ('h' along the fist, 'v' upright) and a lever arm to a fixed
// pivot. hand: 'L', 'R' or 'both' (pivot mirrored in X for the right hand).
function link(e, fig) {
  const g = new THREE.Group(), sides = e.hand === 'both' ? ['L', 'R'] : [e.hand || 'L'];
  for (const side of sides) {
    const h = fig.hand(side), P = V(e.to); if (side === 'R' && e.hand === 'both') P.x = -P.x;
    // outside: the lever starts `out` (default 0.07) beyond the fist, so it clears the arm.
    const outward = new THREE.Vector3().setFromMatrixColumn(fig.pelvis.matrixWorld, 0).multiplyScalar(side === 'L' ? 1 : -1);
    const ax = e.grip === 'v' ? new THREE.Vector3(0, 1, 0) : h.axis.clone().multiplyScalar(Math.sign(h.axis.dot(outward)) || 1);
    const out = e.grip === 'v' ? 0.07 : e.outside ? (e.out || 0.07) : 0;
    if (e.grip !== 'none') g.add(tube(h.p.clone().addScaledVector(ax, Math.max(0.07, out)).toArray(), h.p.clone().addScaledVector(ax, -0.07).toArray(), 0.016, 'grip'));
    const end = h.p.clone().addScaledVector(ax, out);
    g.add(tube(end.toArray(), P.toArray(), e.r || 0.022, 'frame'));
    g.add(disc(0.045, 0.05, P.toArray(), e.axis || [1, 0, 0], 'hub', 20));
  }
  if (e.cross) g.add(tube(fig.hand('L').p.toArray(), fig.hand('R').p.toArray(), 0.016, 'grip')); // one bar between the hands
  return g;
}

// Roller pad across the shins (leg curl / extension): p is a point in the shin's frame
// (Z = front of the shin), mirrored for the right leg; a lever arm runs from the pad to `to`.
function roller(e, fig) {
  const g = new THREE.Group(), sides = e.sides || ['L', 'R'];
  const pts = sides.map(sd => { const p = V(e.p); if (sd === 'R') p.x = -p.x; return p.applyMatrix4(fig.seg('shin', sd).matrixWorld); });
  let a = pts[0], b = pts[1] || pts[0];
  const across = new THREE.Vector3().setFromMatrixColumn(fig.seg('shin', sides[0]).matrixWorld, 0).normalize();
  if (sides.length === 1) { a = a.clone().addScaledVector(across, -0.03); b = b.clone().addScaledVector(across, 0.03); }
  const d = b.clone().sub(a).normalize(), A = a.clone().addScaledVector(d, -0.09), Bp = b.clone().addScaledVector(d, 0.09);
  g.add(tube(A.toArray(), Bp.toArray(), 0.042, 'pad', 20));
  if (e.to) { const end = d.dot(across) * (sides[0] === 'L' ? 1 : -1) > 0 ? Bp : A; g.add(tube(end.toArray(), e.to, 0.022, 'frame')); g.add(disc(0.045, 0.05, e.to, [1, 0, 0], 'hub', 20)); }
  return g;
}

// Jump rope from hand to hand, passing under the feet.
function jumpRope(fig) {
  const g = new THREE.Group(), L = fig.hand('L').p, R = fig.hand('R').p;
  const fz = (L.z + R.z) / 2 - 0.05;
  g.add(rope([L, [L.x * 1.25, 0.35, L.z - 0.02], [L.x * 0.6, 0.012, fz], [R.x * 0.6, 0.012, fz], [R.x * 1.25, 0.35, R.z - 0.02], R], 0.005));
  for (const h of [L, R]) g.add(tube(h.clone().add(new THREE.Vector3(0, 0.06, 0)).toArray(), h.clone().add(new THREE.Vector3(0, -0.06, 0)).toArray(), 0.014, 'grip'));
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

  const fig = new Figure(spec.muscles); window.lastFigure = fig;
  fig.pose(frame.pose);
  scene.add(fig.root);
  for (const e of [...(spec.equipment || []), ...(frame.equipment || [])]) scene.add(placeEquipment(e, fig));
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
    const m = o.material, U = m.userData.shortsU, P = m.userData.paint, leg = m.userData.leg;
    const key = m.userData.muscle ? m.color.getHex() : U ? `white-shorts${leg ? '-leg' : ''}${P ? '-paint' : ''}${P?.rest ? '-rest' : ''}` : 'white';
    if (!cache.has(key)) cache.set(key, m.userData.muscle ? make(m.color, m.map) : U ? withShorts(make(0xffffff), U, P, leg) : make(0xffffff));
    o.material = cache.get(key);
  });
}
