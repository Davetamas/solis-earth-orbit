import * as THREE from 'three';

/**
 * Custom physically-inspired GLSL material for Earth (logarithmic-depth-buffer compatible):
 * - Parallel-ray solar lighting (true 50/50 terminator accuracy regardless of visual scale)
 * - Warm copper-amber twilight terminator scattering band
 * - Glistening Blinn-Phong ocean specular highlight
 * - Smooth emergence of golden city lights on the night hemisphere
 * - Subtle atmospheric Rayleigh Fresnel rim scatter
 */
export function createEarthShaderMaterial(
  dayMap: THREE.Texture,
  nightMap: THREE.Texture,
  specularMap: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: dayMap },
      uNightMap: { value: nightMap },
      uSpecMap: { value: specularMap },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uShowNightLights: { value: 1.0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>

      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uSpecMap;
      uniform vec3 uSunDir;
      uniform float uShowNightLights;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);

        float ndotl = dot(N, L);

        vec3 dayTex = texture2D(uDayMap, vUv).rgb;
        vec3 nightTex = texture2D(uNightMap, vUv).rgb;
        float specMask = texture2D(uSpecMap, vUv).r;

        // Smooth day/night transition across astronomical twilight (~-10° to +8°)
        float dayFactor = smoothstep(-0.14, 0.14, ndotl);
        float diffuse = max(ndotl, 0.0);
        float litCurve = pow(diffuse, 0.82);

        // Day hemisphere color
        vec3 dayColor = dayTex * (0.12 + 1.06 * litCurve);

        // Ocean sun-glint specular reflection
        vec3 H = normalize(L + V);
        float specAngle = max(dot(N, H), 0.0);
        float specular = pow(specAngle, 36.0) * specMask * smoothstep(0.0, 0.25, ndotl) * 0.55;
        dayColor += vec3(1.0, 0.94, 0.84) * specular;

        // Subtle atmospheric blue Fresnel scatter on the sunlit limb
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);
        vec3 atmoRim = vec3(0.24, 0.58, 1.0) * fresnel * smoothstep(-0.18, 0.35, ndotl) * 0.65;

        // Night hemisphere: faint blue-indigo starlight earthshine + glowing city lights
        vec3 nightBase = dayTex * vec3(0.055, 0.075, 0.13);
        float nightLightFade = smoothstep(0.04, -0.22, ndotl) * uShowNightLights;
        vec3 nightColor = nightBase + nightTex * vec3(1.15, 0.95, 0.72) * nightLightFade * 1.45;

        // Golden-copper sunset/sunrise twilight band strictly along the terminator
        float terminatorBand = exp(-pow((ndotl + 0.015) / 0.095, 2.0));
        vec3 twilightGlow = vec3(0.95, 0.36, 0.12) * terminatorBand * 0.22;

        vec3 color = mix(nightColor, dayColor, dayFactor) + twilightGlow + atmoRim;
        gl_FragColor = vec4(color, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
  });
}

/**
 * Custom GLSL cloud layer material that respects the Sun terminator cleanly.
 */
export function createCloudsShaderMaterial(cloudsMap: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCloudsMap: { value: cloudsMap },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uOpacity: { value: 0.72 },
    },
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>

      varying vec2 vUv;
      varying vec3 vWorldNormal;

      void main() {
        vUv = uv;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>

      uniform sampler2D uCloudsMap;
      uniform vec3 uSunDir;
      uniform float uOpacity;

      varying vec2 vUv;
      varying vec3 vWorldNormal;

      void main() {
        vec4 tex = texture2D(uCloudsMap, vUv);
        float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
        float dayLit = smoothstep(-0.16, 0.22, ndotl);
        float sunset = exp(-pow((ndotl + 0.02) / 0.11, 2.0));

        vec3 cloudColor = mix(vec3(0.06, 0.08, 0.14), vec3(0.97, 0.99, 1.0), dayLit);
        cloudColor += vec3(0.95, 0.48, 0.22) * sunset * 0.32;

        float alpha = tex.a * uOpacity * mix(0.22, 1.0, dayLit);
        gl_FragColor = vec4(cloudColor, alpha);
        #include <logdepthbuf_fragment>
      }
    `,
  });
}

/**
 * Outer Rayleigh atmospheric glow shell (BackSide additive halo).
 */
export function createAtmosphereShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    },
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>

      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * worldPos;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>

      uniform vec3 uSunDir;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float rim = pow(clamp(0.68 - dot(N, -V), 0.0, 1.0), 3.2);
        float sunSide = smoothstep(-0.35, 0.45, dot(N, L));
        float dusk = exp(-pow((dot(N, L) + 0.05) / 0.24, 2.0));

        vec3 dayBlue = vec3(0.26, 0.64, 1.0);
        vec3 duskOrange = vec3(1.0, 0.46, 0.18);
        vec3 glowColor = mix(dayBlue, duskOrange, dusk * 0.42) * (0.12 + 0.92 * sunSide);

        gl_FragColor = vec4(glowColor, rim * (0.25 + 0.75 * sunSide));
        #include <logdepthbuf_fragment>
      }
    `,
  });
}

/**
 * Procedural cratered lunar regolith shader lit by the Sun (shows real lunar phases!).
 */
export function createMoonShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>

      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;

      void main() {
        vLocalPos = normalize(position);
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>

      uniform vec3 uSunDir;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;

      float hash3(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x),
              mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x),
              mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z
        );
      }

      void main() {
        vec3 p = vLocalPos;
        float maria = noise3(p * 3.2) * 0.6 + noise3(p * 7.5) * 0.4;
        float craters = noise3(p * 24.0);
        vec3 highland = vec3(0.76, 0.75, 0.72);
        vec3 mare = vec3(0.42, 0.43, 0.46);
        vec3 albedo = mix(mare, highland, smoothstep(0.36, 0.64, maria));
        albedo *= 0.86 + 0.24 * craters;

        float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
        float lit = smoothstep(-0.04, 0.04, ndotl) * pow(max(ndotl, 0.0), 0.72);
        vec3 col = albedo * (0.045 + 1.02 * lit);

        gl_FragColor = vec4(col, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
  });
}

/**
 * Animated solar photosphere shader with swirling plasma granulation.
 */
export function createSunShaderMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>

      varying vec3 vPos;
      varying vec3 vNormal;
      varying vec3 vWorldPos;

      void main() {
        vPos = position;
        vNormal = normalize(mat3(modelMatrix) * normal);
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>

      uniform float uTime;
      varying vec3 vPos;
      varying vec3 vNormal;
      varying vec3 vWorldPos;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }

      float noise(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x),
              mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
          mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x),
              mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z
        );
      }

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p = p * 2.06 + vec3(0.13, -0.17, 0.21);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 p = normalize(vPos) * 3.8;
        float n1 = fbm(p + vec3(uTime * 0.08, -uTime * 0.05, uTime * 0.06));
        float n2 = fbm(p * 2.2 - vec3(uTime * 0.12, uTime * 0.07, -uTime * 0.09) + n1 * 1.4);
        float plasma = clamp(n1 * 0.55 + n2 * 0.65, 0.0, 1.0);

        vec3 V = normalize(cameraPosition - vWorldPos);
        float limb = clamp(dot(normalize(vNormal), V), 0.0, 1.0);
        float limbDark = pow(limb, 0.45);

        vec3 deepOrange = vec3(0.96, 0.34, 0.04);
        vec3 brightGold = vec3(1.0, 0.78, 0.26);
        vec3 whiteHot = vec3(1.0, 0.97, 0.86);

        vec3 col = mix(deepOrange, brightGold, smoothstep(0.25, 0.68, plasma));
        col = mix(col, whiteHot, smoothstep(0.65, 0.95, plasma) * limbDark);
        col *= (0.72 + 0.48 * limbDark);

        gl_FragColor = vec4(col, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
  });
}

/**
 * Creates a soft multi-stop radial glow texture for the Sun's volumetric corona sprite.
 */
export function createSunCoronaTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size / 2;

  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 252, 232, 1.0)');
  grad.addColorStop(0.18, 'rgba(255, 212, 118, 0.82)');
  grad.addColorStop(0.36, 'rgba(255, 146, 46, 0.36)');
  grad.addColorStop(0.62, 'rgba(245, 98, 22, 0.11)');
  grad.addColorStop(1.0, 'rgba(245, 80, 10, 0.0)');

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Crisp screen-space beacon reticle texture for locating Earth & Moon across 150M km of True 1:1 Scale space.
 */
export function createReticleTexture(colorHex: string, label: string): THREE.CanvasTexture {
  const w = 256;
  const h = 112;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = 64;

  // Pulsing crosshair ring around body center
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 20, 0, Math.PI * 2);
  ctx.stroke();

  // Inner bright dot
  ctx.fillStyle = colorHex;
  ctx.beginPath();
  ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Corner reticle ticks
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24);
    ctx.lineTo(cx + Math.cos(a) * 32, cy + Math.sin(a) * 32);
    ctx.stroke();
  }

  // Label pill right above ring
  ctx.font = '600 22px "Space Grotesk", Inter, sans-serif';
  const metrics = ctx.measureText(label);
  const pillW = metrics.width + 24;
  ctx.fillStyle = 'rgba(5, 10, 22, 0.85)';
  ctx.strokeStyle = colorHex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(cx - pillW / 2, 4, pillW, 30, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, cx, 19);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
