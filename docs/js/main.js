import { FACE_CLOUD } from "../data/face-cloud.js";
import { HologramEngine } from "./HologramEngine.js";
import { FallbackRenderer } from "./FallbackRenderer.js";

function supportsWebGL() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(window.WebGLRenderingContext && (canvas.getContext("webgl2") || canvas.getContext("webgl")));
  } catch {
    return false;
  }
}

function bootstrap() {
  const params = new URLSearchParams(window.location.search);
  const embedMode = params.get("embed") === "1";
  if (embedMode) {
    document.body.classList.add("embed-mode");
  }

  const host = document.getElementById("canvas-host");
  const phaseTitleEl = document.getElementById("phase-title");
  const phaseSubEl = document.getElementById("phase-sub");
  const countEl = document.getElementById("particle-count");
  const progressBarEl = document.getElementById("phase-bar");
  const rebuildBtn = document.getElementById("btn-rebuild");
  const qualityBtns = document.querySelectorAll(".q-btn");

  const onPhaseUpdate = ({ title, sub, progress, particleCount, mode }) => {
    if (phaseTitleEl) phaseTitleEl.textContent = title;
    if (phaseSubEl && sub) phaseSubEl.textContent = sub;
    if (countEl) countEl.textContent = `${particleCount.toLocaleString()} PARTICLES · ${mode}`;
    if (progressBarEl) progressBarEl.style.width = `${(progress * 100).toFixed(1)}%`;
  };

  let engine;
  if (supportsWebGL()) {
    try {
      engine = new HologramEngine(host, FACE_CLOUD, {
        embedMode,
        initialQuality: embedMode ? "high" : "auto",
        onPhaseUpdate,
      });
    } catch (err) {
      console.warn("WebGL init failed, switching to Canvas2D fallback:", err);
      engine = new FallbackRenderer(host, FACE_CLOUD, onPhaseUpdate);
    }
  } else {
    engine = new FallbackRenderer(host, FACE_CLOUD, onPhaseUpdate);
  }

  if (rebuildBtn && engine instanceof HologramEngine) {
    rebuildBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      engine.triggerDissolveOrReconstruct();
    });
  }

  qualityBtns.forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      qualityBtns.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      if (engine instanceof HologramEngine) {
        engine.setQuality(btn.dataset.quality);
      }
    });
  });

  // Expose deterministic state hook for automated WebGL preview recording
  window.__HOLO_DEBUG__ = {
    setFrame(clockSec, cycleSec, overrideYaw = null) {
      if (engine instanceof HologramEngine) {
        engine.manualTimeLock = true;
        engine.renderAtState(clockSec, cycleSec, overrideYaw);
      }
    },
    getCount() {
      return FACE_CLOUD.count;
    },
  };
}

bootstrap();
