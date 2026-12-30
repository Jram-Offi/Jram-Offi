import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcBase = path.join(rootDir, "node_modules", "three");
const destBase = path.join(rootDir, "docs", "vendor", "three");

const files = [
  "build/three.module.js",
  "build/three.core.js",
  "examples/jsm/postprocessing/EffectComposer.js",
  "examples/jsm/postprocessing/Pass.js",
  "examples/jsm/postprocessing/MaskPass.js",
  "examples/jsm/postprocessing/ShaderPass.js",
  "examples/jsm/postprocessing/RenderPass.js",
  "examples/jsm/postprocessing/UnrealBloomPass.js",
  "examples/jsm/postprocessing/OutputPass.js",
  "examples/jsm/shaders/CopyShader.js",
  "examples/jsm/shaders/LuminosityHighPassShader.js",
  "examples/jsm/shaders/OutputShader.js",
];

for (const rel of files) {
  const from = path.join(srcBase, rel);
  const to = path.join(destBase, rel);
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
}

console.log(`Synced ${files.length} Three.js vendor modules -> docs/vendor/three`);
