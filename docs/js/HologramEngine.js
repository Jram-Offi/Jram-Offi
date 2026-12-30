import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import {
  HOLOGRAM_VERTEX_SHADER,
  HOLOGRAM_FRAGMENT_SHADER,
  AMBIENT_VERTEX_SHADER,
  AMBIENT_FRAGMENT_SHADER,
} from "./shaders.js";

const CYCLE_DURATION = 22.5; // Seconds across all 5 phases

export class HologramEngine {
  constructor(container, cloud, options = {}) {
    this.container = container;
    this.cloud = cloud;
    this.onPhaseUpdate = options.onPhaseUpdate || null;
    this.embedMode = Boolean(options.embedMode);

    this.totalParticles = cloud.count;
    this.quality = options.initialQuality || "auto";
    this.activeCount = this.computeTargetParticleCount();

    this.clockTime = 0;
    this.cycleTime = 0;
    this.manualTimeLock = false;

    // Camera orbit / parallax state
    this.targetYaw = 0.0;
    this.currentYaw = 0.0;
    this.targetPitch = 0.04;
    this.currentPitch = 0.04;
    this.targetDistance = this.embedMode ? 3.10 : 3.50;
    this.currentDistance = this.targetDistance;
    this.parallaxX = 0;
    this.parallaxY = 0;
    this.targetParallaxX = 0;
    this.targetParallaxY = 0;
    this.autoYaw = 0;
    this.dragging = false;
    this.dragDist = 0;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.lastFrameTs = performance.now();
    this.rafId = 0;

    this.initRenderer();
    this.initScene();
    this.initPostProcessing();
    this.bindEvents();
    this.onResize();

    this.loop = this.loop.bind(this);
    this.rafId = requestAnimationFrame(this.loop);
  }

  computeTargetParticleCount() {
    if (this.quality === "high") return this.totalParticles;
    if (this.quality === "lite") return Math.min(this.totalParticles, 8500);
    const cores = navigator.hardwareConcurrency || 4;
    const isNarrow = (this.container.clientWidth || window.innerWidth) < 680;
    if (isNarrow || cores <= 2) return Math.min(this.totalParticles, 10500);
    if (cores <= 4) return Math.min(this.totalParticles, 16000);
    return this.totalParticles;
  }

  setQuality(mode) {
    this.quality = mode;
    this.activeCount = this.computeTargetParticleCount();
    if (this.faceGeometry) {
      this.faceGeometry.setDrawRange(0, this.activeCount);
    }
    if (this.bloomPass) {
      this.bloomPass.enabled = mode !== "lite";
    }
  }

  initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: this.embedMode,
    });
    this.renderer.setClearColor(0x080b12, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.container.appendChild(this.renderer.domElement);
  }

  initScene() {
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x080b12, 0.055);

    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(40, w / Math.max(1, h), 0.1, 40);
    this.camera.position.set(0, -0.15, this.currentDistance);

    this.holoRoot = new THREE.Group();
    this.holoRoot.position.set(0, 0.12, 0);
    this.scene.add(this.holoRoot);

    this.buildFaceCloud();
    this.buildAmbientParticles();
    this.buildEmitterBase();
  }

  buildFaceCloud() {
    const n = this.totalParticles;
    const positions = new Float32Array(n * 3);
    const normals = new Float32Array(n * 3);
    const voidPositions = new Float32Array(n * 3);
    const seeds = new Float32Array(n * 4);
    const props = new Float32Array(n * 3);

    const { x, y, z, nx, ny, nz, l, s, c } = this.cloud;

    // Deterministic PRNG for void cloud distribution
    let seed = 88421;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < n; i++) {
      const i3 = i * 3;
      const i4 = i * 4;

      positions[i3] = x[i];
      positions[i3 + 1] = y[i];
      positions[i3 + 2] = z[i];

      normals[i3] = nx[i];
      normals[i3 + 1] = ny[i];
      normals[i3 + 2] = nz[i];

      // Full 3D surrounding void distribution kept well within camera frustum (left, right, top, bottom, front, back)
      const theta = rand() * Math.PI * 2;
      const cosPhi = rand() * 2 - 1;
      const sinPhi = Math.sqrt(Math.max(0, 1 - cosPhi * cosPhi));
      const radius = 1.15 + Math.pow(rand(), 0.78) * 1.85;

      voidPositions[i3] = radius * sinPhi * Math.cos(theta) * 1.18;
      voidPositions[i3 + 1] = radius * cosPhi * 0.88 - 0.10;
      voidPositions[i3 + 2] = radius * sinPhi * Math.sin(theta) * 1.05;

      // Central face landmarks assemble slightly earlier than outer void edges
      const centerBias = Math.min(1, Math.hypot(x[i], y[i]) / 1.55);
      seeds[i4] = Math.min(1, centerBias * 0.65 + rand() * 0.35);
      seeds[i4 + 1] = rand() * Math.PI * 2;
      seeds[i4 + 2] = 0.25 + rand() * 0.95;
      seeds[i4 + 3] = 0.6 + rand() * 0.85;

      props[i3] = l[i];
      props[i3 + 1] = s[i];
      props[i3 + 2] = c[i];
    }

    this.faceGeometry = new THREE.BufferGeometry();
    this.faceGeometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    this.faceGeometry.setAttribute("aNormal", new THREE.BufferAttribute(normals, 3));
    this.faceGeometry.setAttribute("aVoidPos", new THREE.BufferAttribute(voidPositions, 3));
    this.faceGeometry.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 4));
    this.faceGeometry.setAttribute("aProps", new THREE.BufferAttribute(props, 3));
    this.faceGeometry.setDrawRange(0, this.activeCount);

    this.faceUniforms = {
      uTime: { value: 0 },
      uFormProgress: { value: 0 },
      uDissolveProgress: { value: 0 },
      uScanY: { value: 1.0 },
      uScanIntensity: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uPointScale: { value: this.embedMode ? 0.52 : 0.95 },
      uDistortion: { value: 1.0 },
    };

    this.faceMaterial = new THREE.ShaderMaterial({
      uniforms: this.faceUniforms,
      vertexShader: HOLOGRAM_VERTEX_SHADER,
      fragmentShader: HOLOGRAM_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.facePoints = new THREE.Points(this.faceGeometry, this.faceMaterial);
    this.holoRoot.add(this.facePoints);
  }

  buildAmbientParticles() {
    const count = 950;
    const pos = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);

    let seed = 19417;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };

    for (let i = 0; i < count; i++) {
      const ang = rand() * Math.PI * 2;
      const rad = 0.85 + rand() * 2.1;
      pos[i * 3] = Math.cos(ang) * rad;
      pos[i * 3 + 1] = (rand() - 0.5) * 2.6;
      pos[i * 3 + 2] = Math.sin(ang) * rad;
      phases[i] = rand();
      sizes[i] = 0.7 + rand() * 1.15;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
    geo.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));

    this.ambientUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.ambientUniforms,
      vertexShader: AMBIENT_VERTEX_SHADER,
      fragmentShader: AMBIENT_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.ambientPoints = new THREE.Points(geo, mat);
    this.holoRoot.add(this.ambientPoints);
  }

  buildEmitterBase() {
    this.emitterGroup = new THREE.Group();
    this.emitterGroup.position.set(0, -1.42, 0);

    const mkRing = (radius, color, opacity) => {
      const pts = [];
      const segs = 96;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius));
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({ color, transparent: true, opacity });
      return new THREE.Line(geo, mat);
    };

    this.ringOuter = mkRing(1.05, 0x00d9ff, 0.25);
    this.ringMid = mkRing(0.76, 0x007bff, 0.35);
    this.ringInner = mkRing(0.45, 0xffb547, 0.28);
    this.emitterGroup.add(this.ringOuter, this.ringMid, this.ringInner);

    // Delicate vertical scanning field ring
    this.scanRing = mkRing(0.95, 0x00d9ff, 0.0);
    this.holoRoot.add(this.scanRing);
    this.holoRoot.add(this.emitterGroup);
  }

  initPostProcessing() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.composer = new EffectComposer(this.renderer);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.20, 0.65);
    this.outputPass = new OutputPass();

    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(this.outputPass);
  }

  bindEvents() {
    this._onResize = () => this.onResize();
    window.addEventListener("resize", this._onResize);

    const dom = this.renderer.domElement;
    dom.addEventListener("pointerdown", (e) => {
      this.dragging = true;
      this.dragDist = 0;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener("pointermove", (e) => {
      const w = this.container.clientWidth || window.innerWidth;
      const h = this.container.clientHeight || window.innerHeight;
      this.targetParallaxX = ((e.clientX / w) - 0.5) * 0.26;
      this.targetParallaxY = ((e.clientY / h) - 0.5) * 0.16;

      if (!this.dragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.dragDist += Math.hypot(dx, dy);
      this.targetYaw += dx * 0.0085;
      this.targetPitch = Math.max(-0.55, Math.min(0.55, this.targetPitch + dy * 0.0055));
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    });

    window.addEventListener("pointerup", () => {
      if (this.dragging && this.dragDist < 6) {
        this.triggerDissolveOrReconstruct();
      }
      this.dragging = false;
    });

    dom.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.targetDistance = Math.max(2.1, Math.min(6.0, this.targetDistance + e.deltaY * 0.0018));
      },
      { passive: false }
    );
  }

  triggerDissolveOrReconstruct() {
    this.manualTimeLock = false;
    if (this.cycleTime >= 3.2 && this.cycleTime < 18.8) {
      // Trigger immediate dissolution -> void -> reconstruction
      this.cycleTime = 18.8;
    } else {
      // Jump straight to attraction
      this.cycleTime = 2.5;
    }
  }

  onResize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);

    if (this.faceUniforms) this.faceUniforms.uPixelRatio.value = dpr;
    if (this.ambientUniforms) this.ambientUniforms.uPixelRatio.value = dpr;

    if (this.quality === "auto") {
      this.activeCount = this.computeTargetParticleCount();
      if (this.faceGeometry) this.faceGeometry.setDrawRange(0, this.activeCount);
    }
  }

  evaluateTimeline(t) {
    // 5-Phase Cycle:
    // 0.0 - 2.5s : PHASE 01 — INITIAL VOID
    // 2.5 - 7.0s : PHASE 02 — PARTICLE ATTRACTION
    // 7.0 - 9.8s : PHASE 03 — FACE RECONSTRUCTION
    // 9.8 - 18.8s: PHASE 04 — COMPLETE HOLOGRAM (360° slow rotation + vertical scan beam)
    // 18.8 - 22.0s: PHASE 05 — PARTICLE DISSOLUTION
    // 22.0 - 22.5s: Reset settle into Void
    let form = 0;
    let dissolve = 0;
    let scanIntensity = 0;
    let scanY = 0.85;
    let title = "PHASE 01 // INITIAL VOID";
    let sub = "Unbound 3D particle field floating in deep space";

    if (t >= 2.5 && t < 7.0) {
      form = ((t - 2.5) / 4.5) * 0.62;
      scanIntensity = 0.45 * ((t - 2.5) / 4.5);
      scanY = -1.2 + ((t - 2.5) / 4.5) * 2.1;
      title = "PHASE 02 // PARTICLE ATTRACTION";
      sub = "Holographic magnetic field pulling particles into 3D structure";
    } else if (t >= 7.0 && t < 9.8) {
      form = 0.62 + ((t - 7.0) / 2.8) * 0.38;
      scanIntensity = 0.75;
      scanY = 0.85 - ((t - 7.0) / 2.8) * 2.0;
      title = "PHASE 03 // FACE RECONSTRUCTION";
      sub = "Crystallizing volumetric depth, facial landmarks & contours";
    } else if (t >= 9.8 && t < 18.8) {
      form = 1.0;
      scanIntensity = 0.92;
      // Smooth continuous vertical scan wave across complete hologram
      const p = (t - 9.8) / 9.0;
      scanY = Math.sin(p * Math.PI * 3.0) * 0.92;
      title = "PHASE 04 // COMPLETE HOLOGRAM";
      sub = "360° volumetric sculpture locked — drag to inspect";
    } else if (t >= 18.8 && t < 22.0) {
      form = 1.0;
      dissolve = (t - 18.8) / 3.2;
      scanIntensity = Math.max(0, 0.55 * (1.0 - dissolve));
      scanY = -0.9 + dissolve * 1.9;
      title = "PHASE 05 // PARTICLE DISSOLUTION";
      sub = "Detaching facial structure back into 3D spatial drift";
    }

    return { form, dissolve, scanIntensity, scanY, title, sub };
  }

  renderAtState(clockSec, cycleSec, overrideYaw = null) {
    this.clockTime = clockSec;
    this.cycleTime = cycleSec % CYCLE_DURATION;
    const state = this.evaluateTimeline(this.cycleTime);

    this.faceUniforms.uTime.value = this.clockTime;
    this.faceUniforms.uFormProgress.value = state.form;
    this.faceUniforms.uDissolveProgress.value = state.dissolve;
    this.faceUniforms.uScanY.value = state.scanY;
    this.faceUniforms.uScanIntensity.value = state.scanIntensity;
    this.ambientUniforms.uTime.value = this.clockTime;

    if (overrideYaw !== null) {
      this.facePoints.rotation.y = overrideYaw;
    } else {
      // Smooth 360° rotation during Phase 04, subtle gentle drift in other phases
      if (this.cycleTime >= 9.8 && this.cycleTime < 18.8) {
        const p = (this.cycleTime - 9.8) / 9.0;
        this.autoYaw = p * Math.PI * 2;
      } else if (this.cycleTime >= 18.8) {
        this.autoYaw = 0;
      } else {
        this.autoYaw = Math.sin(this.clockTime * 0.35) * 0.12;
      }
      this.facePoints.rotation.y = this.autoYaw + this.currentYaw;
    }

    this.facePoints.rotation.x = this.currentPitch;

    // Subtle emitter ring pulse + vertical scan ring alignment
    const emitterScale = 0.96 + 0.04 * Math.sin(this.clockTime * 2.2);
    this.emitterGroup.scale.set(emitterScale, 1, emitterScale);
    this.ringOuter.material.opacity = 0.16 + state.form * 0.18;
    this.ringMid.material.opacity = 0.22 + state.scanIntensity * 0.25;

    this.scanRing.position.y = state.scanY;
    this.scanRing.material.opacity = state.scanIntensity * 0.28;
    const scanRingRadiusScale = Math.max(0.45, 1.0 - Math.abs(state.scanY) * 0.35);
    this.scanRing.scale.set(scanRingRadiusScale, 1, scanRingRadiusScale);

    // Camera parallax + zoom smoothing
    this.camera.position.x = this.parallaxX;
    this.camera.position.y = -0.14 - this.parallaxY;
    this.camera.position.z = this.currentDistance;
    this.camera.lookAt(0, -0.12, 0);

    if (this.onPhaseUpdate) {
      this.onPhaseUpdate({
        title: state.title,
        sub: state.sub,
        progress: this.cycleTime / CYCLE_DURATION,
        particleCount: this.activeCount,
        mode: this.quality.toUpperCase(),
      });
    }

    this.composer.render();
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrameTs) / 1000);
    this.lastFrameTs = now;

    if (!this.manualTimeLock) {
      this.clockTime += dt;
      this.cycleTime = (this.cycleTime + dt) % CYCLE_DURATION;
    }

    this.currentYaw += (this.targetYaw - this.currentYaw) * 0.08;
    this.currentPitch += (this.targetPitch - this.currentPitch) * 0.08;
    this.currentDistance += (this.targetDistance - this.currentDistance) * 0.09;
    this.parallaxX += (this.targetParallaxX - this.parallaxX) * 0.06;
    this.parallaxY += (this.targetParallaxY - this.parallaxY) * 0.06;

    this.renderAtState(this.clockTime, this.cycleTime);
    this.rafId = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener("resize", this._onResize);
    this.renderer.dispose();
  }
}
