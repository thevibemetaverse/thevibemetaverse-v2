// @ts-check
import * as THREE from 'three';
import { palette, keyDir } from './sky.js';

/**
 * Reflections for wet streets, puddles and the lake: a short march through last frame's picture, falling back
 * to the sky. postfx.js keeps the picture (rgb: light, a: distance). Low quality reflects only the sky.
 */
export const reflection = {
  uMirror: { value: /** @type {THREE.Texture | null} */ (null) },
  uMirrorView: { value: new THREE.Matrix4() },
  /** 0 until there is a last frame to look at. */
  uMirrorOn: { value: 0 },
  uSkyZenith: { value: palette.zenith },
  uSkyMid: { value: palette.mid },
  uSkyHorizon: { value: palette.horizon },
  uSkyGlow: { value: palette.glow },
  uSkyKey: { value: palette.key },
  uSkyKeyDir: { value: keyDir },
};

/** `mirror(from, dir, blur)`: light arriving at `from` along `dir`, both world space. blur: 0 glass, 1 wet asphalt. */
export const REFLECT_GLSL = /* glsl */ `
  uniform sampler2D uMirror;
  uniform mat4 uMirrorView;
  uniform float uMirrorOn;
  uniform vec3 uSkyZenith, uSkyMid, uSkyHorizon, uSkyGlow, uSkyKey, uSkyKeyDir;

  vec3 skyAt(vec3 dir) {
    float h = max(dir.y, 0.0);
    vec3 c = mix(uSkyHorizon, uSkyMid, 1.0 - exp(-h * 5.5));
    c = mix(c, uSkyZenith, smoothstep(0.08, 0.8, h));
    float around = dot(normalize(dir.xz + 1e-5), normalize(uSkyKeyDir.xz + 1e-5)) * 0.5 + 0.5;
    return mix(c, uSkyGlow, around * around * around * 0.9 * exp(-h * 4.5));
  }

  vec3 mirror(vec3 from, vec3 dir, float blur) {
    vec3 sky = skyAt(dir);
    if (uMirrorOn < 0.5) return sky;
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float t = 1.5 + jitter;
    float last = 0.0;
    for (int i = 0; i < 14; i++) {
      vec4 clip = uMirrorView * vec4(from + dir * t, 1.0);
      if (clip.w <= 0.1) break;
      vec2 uv = clip.xy / clip.w * 0.5 + 0.5;
      if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) break;
      float behind = clip.w - textureLod(uMirror, uv, 0.0).a;
      if (behind > 0.0) {
        if (behind > 6.0 + t * 0.35) { last = t; t += t * 0.32 + 1.0; continue; }
        float lo = last, hi = t;
        for (int j = 0; j < 4; j++) {
          float m = (lo + hi) * 0.5;
          clip = uMirrorView * vec4(from + dir * m, 1.0);
          uv = clip.xy / clip.w * 0.5 + 0.5;
          if (clip.w > textureLod(uMirror, uv, 0.0).a) hi = m; else lo = m;
        }
        vec2 off = vec2(0.0035, 0.011) * blur;
        vec3 c = textureLod(uMirror, uv, 0.0).rgb;
        if (blur > 0.02) {
          c += textureLod(uMirror, uv + off, 0.0).rgb + textureLod(uMirror, uv - off, 0.0).rgb;
          c += textureLod(uMirror, uv + off * vec2(-1.6, 2.1), 0.0).rgb + textureLod(uMirror, uv - off * vec2(-1.6, 2.1), 0.0).rgb;
          c *= 0.2;
        }
        vec2 rim = smoothstep(vec2(0.0), vec2(0.09), uv) * smoothstep(vec2(0.0), vec2(0.09), 1.0 - uv);
        return mix(sky, min(c, vec3(8.0)), rim.x * rim.y);
      }
      last = t;
      t += t * 0.32 + 1.0;
    }
    return sky;
  }
`;
