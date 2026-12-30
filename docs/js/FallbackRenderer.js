/**
 * Graceful Canvas 2D software 3D projector fallback when WebGL is unavailable.
 * Renders the exact same 3D volumetric FACE_CLOUD coordinates & 5-phase lifecycle.
 */
export class FallbackRenderer {
  constructor(container, cloud, onPhaseUpdate) {
    this.container = container;
    this.cloud = cloud;
    this.onPhaseUpdate = onPhaseUpdate;
    this.canvas = document.createElement("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.container.appendChild(this.canvas);

    this.yaw = 0;
    this.pitch = 0.05;
    this.distance = 3.85;
    this.dragging = false;
    this.dragDist = 0;
    this.lastX = 0;
    this.lastY = 0;
    this.cycleTime = 0;
    this.lastFrame = performance.now();
    this.rafId = 0;

    // Precompute deterministic void coordinates
    const n = Math.min(cloud.count, 9000);
    this.n = n;
    this.voidX = new Float32Array(n);
    this.voidY = new Float32Array(n);
    this.voidZ = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i * 2.39996) % (Math.PI * 2);
      const r = 1.6 + ((i * 137) % 100) * 0.025;
      this.voidX[i] = Math.cos(a) * r;
      this.voidY[i] = (((i * 73) % 200) / 100 - 1.0) * 1.8;
      this.voidZ[i] = Math.sin(a) * r;
    }

    this.bindEvents();
    this.resize();
    this.loop = this.loop.bind(this);
    this.rafId = requestAnimationFrame(this.loop);
  }

  bindEvents() {
    window.addEventListener("resize", () => this.resize());
    this.canvas.addEventListener("pointerdown", (e) => {
      this.dragging = true;
      this.dragDist = 0;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener("pointermove", (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.dragDist += Math.hypot(dx, dy);
      this.yaw += dx * 0.008;
      this.pitch = Math.max(-0.55, Math.min(0.55, this.pitch + dy * 0.006));
      this.lastX = e.clientX;
      this.lastY = e.clientY;
    });
    window.addEventListener("pointerup", () => {
      if (this.dragging && this.dragDist < 6) {
        this.cycleTime = this.cycleTime > 4.0 && this.cycleTime < 18.8 ? 18.8 : 2.5;
      }
      this.dragging = false;
    });
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.w = w;
    this.h = h;
  }

  loop(now) {
    const dt = Math.min(0.05, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    this.cycleTime = (this.cycleTime + dt) % 22.5;
    if (!this.dragging) this.yaw += dt * 0.35;

    let form = 0;
    let diss = 0;
    let phaseTitle = "PHASE 01 // INITIAL VOID";
    if (this.cycleTime >= 2.5 && this.cycleTime < 9.8) {
      form = (this.cycleTime - 2.5) / 7.3;
      phaseTitle = this.cycleTime < 7.0 ? "PHASE 02 // PARTICLE ATTRACTION" : "PHASE 03 // FACE RECONSTRUCTION";
    } else if (this.cycleTime >= 9.8 && this.cycleTime < 18.8) {
      form = 1;
      phaseTitle = "PHASE 04 // COMPLETE HOLOGRAM";
    } else if (this.cycleTime >= 18.8) {
      form = 1;
      diss = Math.min(1, (this.cycleTime - 18.8) / 3.2);
      phaseTitle = "PHASE 05 // PARTICLE DISSOLUTION";
    }

    if (this.onPhaseUpdate) {
      this.onPhaseUpdate({ title: phaseTitle, progress: this.cycleTime / 22.5, particleCount: this.n, mode: "CANVAS-2D FALLBACK" });
    }

    const ctx = this.ctx;
    ctx.fillStyle = "#080B12";
    ctx.fillRect(0, 0, this.w, this.h);

    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const cp = Math.cos(this.pitch);
    const sp = Math.sin(this.pitch);
    const scale = Math.min(this.w, this.h) * 0.42;

    const { x, y, z, l, c } = this.cloud;
    const tMorph = form * (1 - diss);

    for (let i = 0; i < this.n; i++) {
      const px = this.voidX[i] + (x[i] - this.voidX[i]) * tMorph;
      const py = this.voidY[i] + (y[i] - this.voidY[i]) * tMorph;
      const pz = this.voidZ[i] + (z[i] - this.voidZ[i]) * tMorph;

      const rx = px * cy + pz * sy;
      const rz1 = -px * sy + pz * cy;
      const ry = py * cp - rz1 * sp;
      const rz = py * sp + rz1 * cp;

      const proj = this.distance / Math.max(0.8, this.distance - rz);
      const sx = this.w * 0.5 + rx * proj * scale;
      const sy2 = this.h * 0.46 - ry * proj * scale;

      const alpha = Math.max(0.08, Math.min(0.95, l[i] * ((rz + 1.4) / 2.6)));
      ctx.fillStyle = c[i] > 0.85 ? `rgba(255,181,71,${alpha})` : `rgba(0,217,255,${alpha})`;
      ctx.fillRect(sx, sy2, 1.5, 1.5);
    }

    this.rafId = requestAnimationFrame(this.loop);
  }

  destroy() {
    cancelAnimationFrame(this.rafId);
  }
}
