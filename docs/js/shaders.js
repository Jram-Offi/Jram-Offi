export const HOLOGRAM_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uFormProgress;
  uniform float uDissolveProgress;
  uniform float uScanY;
  uniform float uScanIntensity;
  uniform float uPixelRatio;
  uniform float uPointScale;
  uniform float uDistortion;

  attribute vec3 aNormal;
  attribute vec3 aVoidPos;
  attribute vec4 aSeed;   // x: stagger [0..1], y: swirlAngle, z: swirlRadius, w: speed
  attribute vec3 aProps;  // x: lum, y: size, z: colorMix

  varying float vAlpha;
  varying float vColorMix;
  varying float vScanGlow;
  varying float vFacing;

  const float PI = 3.14159265359;

  float easeOutCubic(float t) {
    float inv = 1.0 - t;
    return 1.0 - inv * inv * inv;
  }

  float easeInOutCubic(float t) {
    return t < 0.5 ? 4.0 * t * t * t : 1.0 - pow(-2.0 * t + 2.0, 3.0) / 2.0;
  }

  void main() {
    float stagger = aSeed.x;
    float swirlAngle = aSeed.y;
    float swirlRadius = aSeed.z;
    float driftSpeed = aSeed.w;

    // 1. PHASE 01: Organic 3D void floating field
    vec3 voidDrift = vec3(
      sin(uTime * 0.55 * driftSpeed + aVoidPos.y * 1.4 + swirlAngle) * 0.14,
      cos(uTime * 0.48 * driftSpeed + aVoidPos.x * 1.2 + swirlAngle * 0.7) * 0.14,
      sin(uTime * 0.50 * driftSpeed + aVoidPos.z * 1.1 - swirlAngle) * 0.14
    );
    vec3 voidPos = aVoidPos + voidDrift;

    // 2. PHASE 02 & 03: Staggered magnetic attraction with curved 3D spiral arc
    float formSpan = 0.56;
    float localForm = clamp((uFormProgress - stagger * (1.0 - formSpan)) / formSpan, 0.0, 1.0);
    float formEase = easeInOutCubic(localForm);

    vec3 toTarget = position - voidPos;
    vec3 tangent = normalize(cross(toTarget + vec3(0.001, 0.002, 0.001), vec3(0.0, 1.0, 0.25)));
    float arc = sin(formEase * PI) * swirlRadius * 0.55;
    vec3 swirlOffset = tangent * arc + vec3(
      cos(swirlAngle + formEase * 4.2) * arc * 0.35,
      sin(formEase * PI) * 0.16 * (stagger - 0.5),
      sin(swirlAngle + formEase * 4.2) * arc * 0.35
    );

    vec3 assembledPos = position;
    // Subtle micro-breathing and controlled horizontal scan distortion in complete hologram state
    float holoAlive = smoothstep(0.65, 1.0, uFormProgress) * (1.0 - smoothstep(0.0, 0.25, uDissolveProgress));
    float scanDist = abs(assembledPos.y - uScanY);
    float scanWave = exp(-pow(scanDist / 0.085, 2.0)) * uScanIntensity;

    // Very restrained holographic scan jitter only right on the thin laser line
    float glitchRipple = sin(assembledPos.y * 42.0 + uTime * 9.0) * 0.0055 * uDistortion * scanWave;
    assembledPos.x += glitchRipple;
    assembledPos += aNormal * (scanWave * 0.012 * holoAlive);

    vec3 basePos = mix(voidPos, assembledPos, formEase) + swirlOffset * (1.0 - formEase * 0.92);

    // 3. PHASE 05: Organic particle dissolution breaking apart naturally into 3D space
    float dissSpan = 0.66;
    float localDiss = clamp((uDissolveProgress - (1.0 - stagger) * (1.0 - dissSpan)) / dissSpan, 0.0, 1.0);
    float dissEase = easeInOutCubic(localDiss);

    vec3 scatterDir = normalize(aNormal + vec3(cos(swirlAngle) * 0.65, 0.28 + (stagger - 0.5) * 0.75, sin(swirlAngle) * 0.65));
    vec3 dissArc = scatterDir * (sin(dissEase * PI) * (0.45 + swirlRadius * 0.35));
    vec3 finalPos = mix(basePos, voidPos, dissEase) + dissArc;

    // View-space & normal-facing occlusion fade so 360-degree rotation remains clean
    vec4 mvPosition = modelViewMatrix * vec4(finalPos, 1.0);
    vec3 viewNormal = normalize(normalMatrix * aNormal);
    float viewFacing = smoothstep(-0.28, 0.36, viewNormal.z);
    float normalFactor = mix(mix(1.0, 0.06, formEase * (1.0 - dissEase)), 1.0, viewFacing);

    // Depth-based atmospheric brightness
    float depthFade = clamp(1.22 - (-mvPosition.z) * 0.12, 0.42, 1.05);

    // Void particles twinkle softly; reconstructed face keeps crisp dark-to-cyan contrast (no whiteout)
    float voidGlow = 0.24 + 0.26 * (0.5 + 0.5 * sin(uTime * 2.1 * driftSpeed + swirlAngle * 6.0));
    float faceLum = pow(aProps.x, 1.35) * 0.62;
    float lum = mix(voidGlow, faceLum, formEase * (1.0 - dissEase * 0.78));

    vScanGlow = scanWave * holoAlive;
    vFacing = viewFacing;
    vColorMix = aProps.z;
    vAlpha = clamp((lum * normalFactor * depthFade) + vScanGlow * 0.22, 0.02, 0.68);

    // Point sizing: compact razor-sharp pinpoints so facial features never blur together
    float baseSize = mix(0.95, aProps.y * 0.95, formEase * (1.0 - dissEase * 0.6));
    float distScale = (285.0 / max(1.0, -mvPosition.z));
    gl_PointSize = clamp(baseSize * uPointScale * uPixelRatio * distScale * (1.0 + vScanGlow * 0.22) * 0.014, 1.2, 4.6);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

export const HOLOGRAM_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;
  varying float vColorMix;
  varying float vScanGlow;
  varying float vFacing;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;

    // Tight pinpoint core + delicate micro-halo
    float core = exp(-r2 * 6.2);
    float halo = pow(1.0 - sqrt(r2), 3.0) * 0.16;
    float intensity = core + halo;

    vec3 electricCyan = vec3(0.0, 0.851, 1.0);    // #00D9FF
    vec3 electricBlue = vec3(0.0, 0.482, 1.0);    // #007BFF
    vec3 goldAmber    = vec3(1.0, 0.710, 0.278);  // #FFB547
    vec3 hotWhite     = vec3(0.86, 0.96, 1.0);

    vec3 baseColor = mix(electricCyan, electricBlue, clamp(vColorMix / 0.75, 0.0, 1.0));
    float isGold = smoothstep(0.82, 0.94, vColorMix);
    baseColor = mix(baseColor, goldAmber, isGold);

    // Scanner intersection highlight (controlled cyan-white with gold sparkle)
    vec3 scanTint = mix(hotWhite, goldAmber, 0.32);
    vec3 finalColor = mix(baseColor, scanTint, clamp(vScanGlow * 0.55, 0.0, 0.6));

    float alpha = intensity * vAlpha;
    gl_FragColor = vec4(finalColor * (0.72 + vScanGlow * 0.32), alpha);
  }
`;

export const AMBIENT_VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uPixelRatio;
  attribute float aPhase;
  attribute float aSize;
  varying float vAlpha;

  void main() {
    vec3 p = position;
    p.y += mod(uTime * 0.14 + aPhase * 3.0, 3.6) - 1.8;
    p.x += sin(uTime * 0.45 + aPhase * 6.2831) * 0.18;
    p.z += cos(uTime * 0.42 + aPhase * 6.2831) * 0.18;

    vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
    float fadeY = smoothstep(1.8, 1.1, abs(p.y));
    vAlpha = (0.10 + 0.16 * (0.5 + 0.5 * sin(uTime * 1.9 + aPhase * 12.0))) * fadeY;
    gl_PointSize = clamp(aSize * uPixelRatio * (48.0 / max(1.0, -mvPos.z)), 1.0, 2.4);
    gl_Position = projectionMatrix * mvPos;
  }
`;

export const AMBIENT_FRAGMENT_SHADER = /* glsl */ `
  varying float vAlpha;

  void main() {
    vec2 uv = gl_PointCoord * 2.0 - 1.0;
    float r2 = dot(uv, uv);
    if (r2 > 1.0) discard;
    float falloff = exp(-r2 * 4.0);
    gl_FragColor = vec4(vec3(0.0, 0.85, 1.0), falloff * vAlpha);
  }
`;
