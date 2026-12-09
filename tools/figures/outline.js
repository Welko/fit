// Screen-space outlines for the figure only: edges come from the figure's own
// depth and normals; lines are hidden where equipment is in front of the figure.
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

export function outlinePass(renderer, scene, camera, w, h, thickness = 1.5) {
  const fig = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
  const all = new THREE.WebGLRenderTarget(w, h, { depthTexture: new THREE.DepthTexture(w, h, THREE.FloatType) });
  const normalMat = new THREE.MeshNormalMaterial();
  const pass = new ShaderPass({
    uniforms: {
      tDiffuse: { value: null }, tNormal: { value: null }, tDepth: { value: null }, tScene: { value: null },
      resolution: { value: new THREE.Vector2(w, h) }, near: { value: camera.near }, far: { value: camera.far },
      thickness: { value: thickness }, ink: { value: new THREE.Color(0x1a1a1a) },
    },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `
      uniform sampler2D tDiffuse, tNormal, tDepth, tScene; uniform vec2 resolution; uniform float near, far, thickness; uniform vec3 ink;
      varying vec2 vUv;
      float lin(float d) { float z = d * 2.0 - 1.0; return 2.0 * near * far / (far + near - z * (far - near)); }
      void main() {
        vec4 col = texture2D(tDiffuse, vUv);
        vec2 t = thickness / resolution;
        float dc = lin(texture2D(tDepth, vUv).x);
        vec3 nc = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
        float e = 0.0, nearest = dc;
        for (int i = 0; i < 8; i++) {
          float a = float(i) * 0.785398;
          vec2 uv = vUv + vec2(cos(a), sin(a)) * t;
          float d = lin(texture2D(tDepth, uv).x);
          vec3 n = texture2D(tNormal, uv).xyz * 2.0 - 1.0;
          nearest = min(nearest, d);
          e = max(e, smoothstep(0.012, 0.03, abs(d - dc) / min(d, dc)));
          e = max(e, smoothstep(0.30, 0.55, 1.0 - dot(n, nc)));
        }
        float front = lin(texture2D(tScene, vUv).x);
        if (front < nearest * 0.985) e = 0.0;   // something is in front of the figure here
        gl_FragColor = vec4(mix(col.rgb, ink, e), col.a);
      }`,
  });
  Object.assign(pass.uniforms, {});
  pass.uniforms.tNormal.value = fig.texture; pass.uniforms.tDepth.value = fig.depthTexture; pass.uniforms.tScene.value = all.depthTexture;
  pass.renderNormals = () => {
    const figure = scene.userData.figure, bg = scene.background;
    scene.background = null; scene.overrideMaterial = normalMat;
    renderer.setClearColor(0x8080ff, 1);
    renderer.setRenderTarget(all); renderer.clear(); renderer.render(scene, camera);
    const hidden = scene.children.filter(o => o !== figure && o.visible && !o.isLight);
    hidden.forEach(o => (o.visible = false));
    renderer.setRenderTarget(fig); renderer.clear(); renderer.render(scene, camera);
    hidden.forEach(o => (o.visible = true));
    renderer.setRenderTarget(null); renderer.setClearColor(0xffffff, 1); scene.overrideMaterial = null; scene.background = bg;
  };
  return pass;
}
