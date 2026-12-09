// Muscle bellies, left side (the right side is mirrored).
// Each muscle runs from a (origin) through optional m (a bend point) to b (insertion).
// A point is [segment, [x, y, z]] in that segment's frame (+Y up / towards the
// body, +Z front, +X the body's left), or ['torso', y, angle, inset]: a point on
// the torso surface at height y (pelvis frame), angle in degrees (0 front,
// 90 left side, 180 back), pushed inwards by inset.
// w, d: half width and half depth (m); belly: where along a→b it is thickest;
// lift: extra bulge outwards at the belly; face: the direction the muscle bulges
// towards ([segment, direction]); defaults to outwards from the torso at a.
// Six-pack blocks: [y (pelvis frame), angle, half width, half height]; mirrored.
export const ABS = [[0.07, 9, 0.025, 0.038], [0.155, 9, 0.026, 0.033], [0.228, 9, 0.027, 0.031], [0.295, 9, 0.028, 0.029]];

export const MUSCLES = [
  // ---- Chest: pectoralis major, fanning from the breastbone and collarbone to the upper arm
  { g: 'chest', a: ['torso', 0.56, 4, 0.004], m: ['torso', 0.545, 62, -0.01], b: ['upperArm', [0.02, -0.07, 0.034]], w: 0.034, d: 0.018, belly: 0.3, lift: 0.006 },
  { g: 'chest', a: ['torso', 0.47, -10, 0.006], m: ['torso', 0.48, 40, -0.02], b: ['upperArm', [0.012, -0.08, 0.028]], w: 0.06, d: 0.026, belly: 0.32, lift: 0.008 },
  { g: 'chest', a: ['torso', 0.385, 2, 0.006], m: ['torso', 0.42, 52, -0.014], b: ['upperArm', [0.004, -0.09, 0.022]], w: 0.032, d: 0.018, belly: 0.3, lift: 0.004 },

  // ---- Shoulders: three deltoid heads converging on the outside of the upper arm
  { g: 'front_delts', a: ['torso', 0.565, 56, 0], b: ['upperArm', [0.026, -0.15, 0.012]], w: 0.032, d: 0.026, belly: 0.4, lift: 0.022, face: ['upperArm', [0.4, 0, 1]] },
  { g: 'side_delts', a: ['chest', [0.19, 0.315, -0.005]], b: ['upperArm', [0.033, -0.15, 0.0]], w: 0.034, d: 0.026, belly: 0.4, lift: 0.024, face: ['upperArm', [1, 0, 0]] },
  { g: 'rear_delts', a: ['torso', 0.57, 124, 0], b: ['upperArm', [0.024, -0.15, -0.012]], w: 0.032, d: 0.024, belly: 0.4, lift: 0.02, face: ['upperArm', [0.4, 0, -1]] },

  // ---- Upper arm
  { g: 'biceps', a: ['upperArm', [0.0, -0.065, 0.018]], b: ['forearm', [0.0, -0.035, 0.014]], w: 0.03, d: 0.028, belly: 0.55, lift: 0.01, face: ['upperArm', [0, 0, 1]] },
  { g: 'brachialis', a: ['upperArm', [0.022, -0.15, 0.006]], b: ['forearm', [0.004, -0.035, 0.006]], w: 0.022, d: 0.02, belly: 0.5, lift: 0.004, face: ['upperArm', [1, 0, 0.4]] },
  { g: 'triceps', a: ['upperArm', [-0.012, -0.035, -0.02]], b: ['upperArm', [0.0, -0.285, -0.026]], w: 0.028, d: 0.026, belly: 0.42, lift: 0.01, face: ['upperArm', [-0.35, 0, -1]] },
  { g: 'triceps', a: ['upperArm', [0.024, -0.05, -0.012]], b: ['upperArm', [0.008, -0.25, -0.026]], w: 0.025, d: 0.024, belly: 0.38, lift: 0.01, face: ['upperArm', [0.8, 0, -0.6]] },
  { g: 'triceps', a: ['upperArm', [-0.02, -0.14, -0.01]], b: ['upperArm', [-0.008, -0.28, -0.02]], w: 0.018, d: 0.016, belly: 0.55, lift: 0.004, face: ['upperArm', [-0.8, 0, -0.5]] },

  // ---- Forearm
  { g: 'forearms', a: ['upperArm', [0.026, -0.2, 0.0]], b: ['forearm', [0.016, -0.21, 0.01]], w: 0.022, d: 0.02, belly: 0.3, lift: 0.006, face: ['forearm', [1, 0, 0.3]] },
  { g: 'forearms', a: ['upperArm', [-0.028, -0.285, 0.0]], b: ['forearm', [-0.008, -0.22, 0.01]], w: 0.026, d: 0.02, belly: 0.3, lift: 0.004, face: ['forearm', [-0.5, 0, 1]] },
  { g: 'forearms', a: ['upperArm', [0.028, -0.285, -0.005]], b: ['forearm', [0.012, -0.22, -0.01]], w: 0.024, d: 0.019, belly: 0.3, lift: 0.004, face: ['forearm', [0.4, 0, -1]] },

  // ---- Trunk, front and sides
  { g: 'obliques', a: ['torso', 0.33, 78, 0], m: ['torso', 0.2, 70, -0.004], b: ['torso', 0.07, 48, 0], w: 0.034, d: 0.016, belly: 0.45, lift: 0.004 },
  { g: 'obliques', a: ['torso', 0.27, 94, 0], m: ['torso', 0.16, 86, -0.004], b: ['torso', 0.06, 72, 0], w: 0.03, d: 0.016, belly: 0.45, lift: 0.004 },
  { g: 'serratus', a: ['torso', 0.46, 74, 0], b: ['torso', 0.40, 86, 0], w: 0.014, d: 0.009, belly: 0.4, lift: 0.004 },
  { g: 'serratus', a: ['torso', 0.41, 70, 0], b: ['torso', 0.35, 84, 0], w: 0.014, d: 0.009, belly: 0.4, lift: 0.004 },

  // ---- Back
  { g: 'traps', a: ['neck', [0.02, 0.07, -0.034]], m: ['torso', 0.6, 118, -0.006], b: ['chest', [0.165, 0.31, -0.03]], w: 0.032, d: 0.022, belly: 0.4, lift: 0.006, face: ['chest', [0.4, 1, -0.6]] },
  { g: 'traps', a: ['torso', 0.47, 179, 0], m: ['torso', 0.52, 150, -0.006], b: ['chest', [0.155, 0.3, -0.05]], w: 0.05, d: 0.014, belly: 0.3, lift: 0.004 },
  { g: 'traps', a: ['torso', 0.30, 178, 0], m: ['torso', 0.42, 162, -0.004], b: ['chest', [0.12, 0.3, -0.066]], w: 0.03, d: 0.012, belly: 0.4, lift: 0.004 },
  { g: 'upper_back', a: ['torso', 0.45, 152, 0], m: ['torso', 0.47, 128, -0.004], b: ['upperArm', [0.0, -0.02, -0.03]], w: 0.032, d: 0.016, belly: 0.4, lift: 0.006 },
  { g: 'upper_back', a: ['torso', 0.39, 142, 0], m: ['torso', 0.42, 118, -0.006], b: ['upperArm', [-0.01, -0.07, -0.012]], w: 0.022, d: 0.016, belly: 0.4, lift: 0.006 },
  { g: 'lats', a: ['torso', 0.26, 168, 0], m: ['torso', 0.33, 118, -0.01], b: ['upperArm', [-0.01, -0.08, 0.0]], w: 0.07, d: 0.02, belly: 0.3, lift: 0.008, face: ['chest', [0.8, 0, -1]] },
  { g: 'lats', a: ['torso', 0.12, 152, 0], m: ['torso', 0.26, 102, -0.008], b: ['upperArm', [-0.012, -0.085, 0.004]], w: 0.04, d: 0.018, belly: 0.35, lift: 0.006, face: ['chest', [1, 0, -0.3]] },
  { g: 'lower_back', a: ['torso', 0.0, 170, 0], m: ['torso', 0.16, 172, -0.004], b: ['torso', 0.36, 174, 0], w: 0.026, d: 0.016, belly: 0.4, lift: 0.006 },

  // ---- Hips: gluteus maximus as a rounded mass on the buttock, medius on the side
  { g: 'glutes', a: ['torso', 0.07, 160, 0], b: ['pelvis', [0.12, -0.105, -0.06]], w: 0.068, d: 0.042, belly: 0.5, lift: 0.014, face: ['pelvis', [0.4, -0.3, -1]] },
  { g: 'glutes', a: ['torso', 0.085, 104, 0], b: ['pelvis', [0.14, -0.035, -0.01]], w: 0.04, d: 0.018, belly: 0.4, lift: 0.004, face: ['pelvis', [1, 0, -0.3]] },

  // ---- Thigh
  { g: 'quads', a: ['pelvis', [0.085, 0.03, 0.066]], m: ['thigh', [0.0, -0.22, 0.05]], b: ['thigh', [0.0, -0.42, 0.04]], w: 0.036, d: 0.032, belly: 0.5, lift: 0.006, face: ['thigh', [0, 0, 1]] },
  { g: 'quads', a: ['thigh', [0.05, -0.04, 0.0]], m: ['thigh', [0.056, -0.22, -0.004]], b: ['thigh', [0.026, -0.4, 0.016]], w: 0.046, d: 0.04, belly: 0.45, lift: 0.006, face: ['thigh', [1, 0, 0.2]] },
  { g: 'quads', a: ['thigh', [-0.03, -0.18, 0.024]], b: ['thigh', [-0.012, -0.42, 0.03]], w: 0.036, d: 0.032, belly: 0.72, lift: 0.006, face: ['thigh', [-0.7, 0, 0.7]] },
  { g: 'adductors', a: ['pelvis', [0.025, -0.08, 0.035]], m: ['thigh', [-0.05, -0.12, 0.006]], b: ['thigh', [-0.026, -0.3, 0.0]], w: 0.044, d: 0.036, belly: 0.35, lift: 0.006, face: ['thigh', [-1, 0, 0.2]] },
  { g: 'hamstrings', a: ['pelvis', [0.058, -0.08, -0.066]], m: ['thigh', [0.03, -0.22, -0.05]], b: ['shin', [0.03, -0.03, -0.018]], w: 0.032, d: 0.032, belly: 0.45, lift: 0.006, face: ['thigh', [0.4, 0, -1]] },
  { g: 'hamstrings', a: ['pelvis', [0.045, -0.09, -0.058]], m: ['thigh', [-0.02, -0.22, -0.05]], b: ['shin', [-0.03, -0.04, -0.018]], w: 0.034, d: 0.032, belly: 0.45, lift: 0.006, face: ['thigh', [-0.4, 0, -1]] },

  // ---- Lower leg
  { g: 'calves', a: ['thigh', [-0.028, -0.42, -0.026]], m: ['shin', [-0.022, -0.11, -0.042]], b: ['shin', [-0.005, -0.25, -0.034]], w: 0.03, d: 0.03, belly: 0.38, lift: 0.006, face: ['shin', [-0.4, 0, -1]] },
  { g: 'calves', a: ['thigh', [0.028, -0.42, -0.026]], m: ['shin', [0.02, -0.1, -0.04]], b: ['shin', [0.005, -0.22, -0.034]], w: 0.026, d: 0.026, belly: 0.38, lift: 0.006, face: ['shin', [0.4, 0, -1]] },
  { g: 'calves', a: ['shin', [0.0, -0.1, -0.016]], b: ['shin', [0.0, -0.35, -0.024]], w: 0.038, d: 0.018, belly: 0.55, lift: 0.004, face: ['shin', [0, 0, -1]] },
  { g: 'tibialis', a: ['shin', [0.016, -0.04, 0.026]], b: ['shin', [0.01, -0.35, 0.024]], w: 0.018, d: 0.016, belly: 0.35, lift: 0.004, face: ['shin', [0.3, 0, 1]] },

  // ---- Neck
  { g: 'neck', a: ['head', [0.055, 0.07, -0.02]], b: ['chest', [0.022, 0.305, 0.058]], w: 0.013, d: 0.011, belly: 0.5, lift: 0.004, face: ['chest', [0.4, 0, 1]] },
];
