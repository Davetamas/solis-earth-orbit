import * as THREE from 'three';

/**
 * High-fidelity physically-inspired GLSL material for Earth (logarithmic-depth-buffer compatible):
 * - 4K NASA Blue Marble albedo + analytical TBN tangent-space normal-map mountain relief
 * - Real-time drifting cloud drop shadows projected onto sunlit oceans & continents
 * - Parallel-ray solar lighting (true 50/50 terminator accuracy)
 * - Warm copper-amber twilight terminator scattering band
 * - Glistening Blinn-Phong ocean & lake specular reflection
 * - Smooth emergence of NASA Black Marble golden city lights on the night hemisphere
 * - Subtle atmospheric Rayleigh Fresnel rim scatter
 */
export function createEarthShaderMaterial(
  dayMap: THREE.Texture,
  nightMap: THREE.Texture,
  specularMap: THREE.Texture,
  normalMap: THREE.Texture,
  cloudsMap: THREE.Texture,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uDayMap: { value: dayMap },
      uNightMap: { value: nightMap },
      uSpecMap: { value: specularMap },
      uNormalMap: { value: normalMap },
      uCloudsMap: { value: cloudsMap },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uShowNightLights: { value: 1.0 },
      uNormalScale: { value: 0.0 }, // Raised smoothly to ~1.35 once real 2K SRTM normal map loads
      uCloudShadowStrength: { value: 0.28 },
      uCloudUseLuma: { value: 0.0 },
      uCloudOffsetU: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      #include <common>
      #include <logdepthbuf_pars_vertex>

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;
      varying vec3 vWorldPos;

      void main() {
        vUv = uv;
        vec3 N_obj = normalize(normal);
        vec3 upRef = abs(N_obj.y) < 0.998 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
        vec3 T_obj = normalize(cross(upRef, N_obj));
        vec3 B_obj = normalize(cross(N_obj, T_obj));

        mat3 worldMat = mat3(modelMatrix);
        vec4 worldPos = modelMatrix * vec4(position, 1.0);
        vWorldPos = worldPos.xyz;
        vWorldNormal = normalize(worldMat * N_obj);
        vWorldTangent = normalize(worldMat * T_obj);
        vWorldBitangent = normalize(worldMat * B_obj);

        gl_Position = projectionMatrix * viewMatrix * worldPos;
        #include <logdepthbuf_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <logdepthbuf_pars_fragment>

      uniform sampler2D uDayMap;
      uniform sampler2D uNightMap;
      uniform sampler2D uSpecMap;
      uniform sampler2D uNormalMap;
      uniform sampler2D uCloudsMap;
      uniform vec3 uSunDir;
      uniform float uShowNightLights;
      uniform float uNormalScale;
      uniform float uCloudShadowStrength;
      uniform float uCloudUseLuma;
      uniform float uCloudOffsetU;

      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldTangent;
      varying vec3 vWorldBitangent;
      varying vec3 vWorldPos;

      void main() {
        vec3 N_smooth = normalize(vWorldNormal);
        vec3 T = normalize(vWorldTangent);
        vec3 B = normalize(vWorldBitangent);
        vec3 L = normalize(uSunDir);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Apply SRTM tangent-space mountain relief normal map on land
        vec3 N = N_smooth;
        if (uNormalScale > 0.01) {
          vec3 mapN = texture2D(uNormalMap, vUv).xyz * 2.0 - 1.0;
          mapN.xy *= uNormalScale;
          N = normalize(T * mapN.x + B * mapN.y + N_smooth * mapN.z);
        }

        // Smooth geometric terminator from true spherical normal; fine 3D mountain shading from perturbed N
        float ndotlSmooth = dot(N_smooth, L);
        float ndotlRelief = dot(N, L);

        vec3 dayTex = texture2D(uDayMap, vUv).rgb;
        vec3 nightTex = texture2D(uNightMap, vUv).rgb;
        float specMask = texture2D(uSpecMap, vUv).r;

        // Real drifting cloud drop shadows offset subtly away from incoming sunbeam direction
        float cloudShadow = 1.0;
        if (uCloudShadowStrength > 0.01 && ndotlSmooth > -0.05) {
          vec2 shadowUv = vec2(fract(vUv.x - uCloudOffsetU + dot(L, T) * 0.0024), clamp(vUv.y + dot(L, B) * 0.0024, 0.001, 0.999));
          vec4 cTex = texture2D(uCloudsMap, shadowUv);
          float cDensity = mix(cTex.a, cTex.r, uCloudUseLuma);
          cloudShadow = 1.0 - smoothstep(0.18, 0.85, cDensity) * uCloudShadowStrength * smoothstep(-0.02, 0.2, ndotlSmooth);
        }

        // Smooth day/night transition across astronomical twilight
        float dayFactor = smoothstep(-0.14, 0.14, ndotlSmooth);
        float diffuse = max(ndotlRelief, 0.0);
        float litCurve = pow(diffuse, 0.84);

        // Day hemisphere color with subtle mountain contrast & cloud drop shadows
        vec3 dayColor = dayTex * (0.09 + 1.12 * litCurve) * cloudShadow;

        // Crisp glistening ocean & inland-lake specular sun-glint
        vec3 H = normalize(L + V);
        float specAngle = max(dot(N_smooth, H), 0.0);
        float specularBroad = pow(specAngle, 22.0) * specMask * 0.24;
        float specularSharp = pow(specAngle, 96.0) * specMask * 0.52;
        float specular = (specularBroad + specularSharp) * smoothstep(0.0, 0.22, ndotlSmooth) * cloudShadow;
        dayColor += vec3(1.0, 0.95, 0.86) * specular;

        // Subtle atmospheric Rayleigh Fresnel limb scatter on sunlit horizon edge
        float fresnel = pow(1.0 - max(dot(N_smooth, V), 0.0), 3.1);
        vec3 atmoRim = vec3(0.24, 0.58, 1.0) * fresnel * smoothstep(-0.18, 0.35, ndotlSmooth) * 0.68;

        // Night hemisphere: faint blue-indigo starlight earthshine + crisp NASA Black Marble golden city lights
        vec3 nightBase = dayTex * vec3(0.05, 0.072, 0.125);
        float nightLightFade = smoothstep(0.04, -0.22, ndotlSmooth) * uShowNightLights;
        // Strip faint dark-indigo background from NASA Black Marble so pure golden city networks sparkle
        vec3 pureLights = max(nightTex - vec3(0.09, 0.09, 0.19), 0.0) * 1.45;
        vec3 warmLights = pureLights * vec3(1.25, 0.98, 0.72) * 1.55;
        vec3 nightColor = nightBase + warmLights * nightLightFade;

        // Golden-copper sunset/sunrise twilight band strictly along the terminator
        float terminatorBand = exp(-pow((ndotlSmooth + 0.015) / 0.095, 2.0));
        vec3 twilightGlow = vec3(0.95, 0.36, 0.12) * terminatorBand * 0.22;

        vec3 color = mix(nightColor, dayColor, dayFactor) + twilightGlow + atmoRim;
        gl_FragColor = vec4(color, 1.0);
        #include <logdepthbuf_fragment>
      }
    `,
  });
}

/**
 * Custom GLSL cloud layer material supporting both RGBA PNG & NASA grayscale JPEG cloud maps.
 */
export function createCloudsShaderMaterial(cloudsMap: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uCloudsMap: { value: cloudsMap },
      uSunDir: { value: new THREE.Vector3(1, 0, 0) },
      uOpacity: { value: 0.56 },
      uCloudUseLuma: { value: 0.0 },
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
      uniform float uCloudUseLuma;

      varying vec2 vUv;
      varying vec3 vWorldNormal;

      void main() {
        vec4 tex = texture2D(uCloudsMap, vUv);
        float rawAlpha = mix(tex.a, tex.r, uCloudUseLuma);
        // Clean curve so clear sky stays 100% transparent while crisp cloud wisps shine
        float density = smoothstep(0.06, 0.92, rawAlpha);
        if (density < 0.01) discard;

        float ndotl = dot(normalize(vWorldNormal), normalize(uSunDir));
        float dayLit = smoothstep(-0.16, 0.22, ndotl);
        float sunset = exp(-pow((ndotl + 0.02) / 0.11, 2.0));

        vec3 cloudColor = mix(vec3(0.05, 0.07, 0.13), vec3(0.98, 0.99, 1.0), dayLit);
        cloudColor += vec3(0.96, 0.48, 0.22) * sunset * 0.36;

        float alpha = density * uOpacity * mix(0.18, 1.0, dayLit);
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
