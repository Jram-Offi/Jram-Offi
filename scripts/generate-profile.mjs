import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");

const FONT_MONO =
  "'JetBrains Mono', 'Fira Code', 'Cascadia Code', ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace";
const FONT_SANS =
  "ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";

function escapeXml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function wrapText(text, maxChars) {
  const words = String(text ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [""];
  const lines = [];
  let current = "";
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function detectImageMime(buf, ext) {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return "image/png";
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return "image/webp";
  }
  const mimeByExt = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
  };
  return mimeByExt[ext] || null;
}

function resolveAvatarDataUri(configuredPath) {
  const candidates = [
    configuredPath,
    "assets/avatar.jpg",
    "assets/avatar.jpeg",
    "assets/avatar.png",
    "assets/avatar.webp",
  ].filter(Boolean);

  for (const rel of candidates) {
    const abs = path.resolve(rootDir, rel);
    if (!fs.existsSync(abs)) continue;
    const ext = path.extname(abs).toLowerCase();
    const buf = fs.readFileSync(abs);
    const mime = detectImageMime(buf, ext);
    if (!mime) continue;
    return `data:${mime};base64,${buf.toString("base64")}`;
  }
  return null;
}

function chamferPath(x, y, w, h, cut = 14) {
  const c = Math.min(cut, w / 3, h / 3);
  return [
    `M ${x + c} ${y}`,
    `L ${x + w - c} ${y}`,
    `L ${x + w} ${y + c}`,
    `L ${x + w} ${y + h - c}`,
    `L ${x + w - c} ${y + h}`,
    `L ${x + c} ${y + h}`,
    `L ${x} ${y + h - c}`,
    `L ${x} ${y + c}`,
    "Z",
  ].join(" ");
}

function chamferBrackets(x, y, w, h, len = 16, primary = "#00A3FF", secondary = "#FFB547") {
  const x2 = x + w;
  const y2 = y + h;
  return [
    `<path d="M ${x} ${y + len} L ${x} ${y} L ${x + len} ${y}" fill="none" stroke="${primary}" stroke-width="2" />`,
    `<path d="M ${x2 - len} ${y} L ${x2} ${y} L ${x2} ${y + len}" fill="none" stroke="${secondary}" stroke-width="2" />`,
    `<path d="M ${x} ${y2 - len} L ${x} ${y2} L ${x + len} ${y2}" fill="none" stroke="${secondary}" stroke-width="2" />`,
    `<path d="M ${x2 - len} ${y2} L ${x2} ${y2} L ${x2} ${y2 - len}" fill="none" stroke="${primary}" stroke-width="2" />`,
  ].join("\n    ");
}

function renderDottedRows(
  rows,
  { xKey, xValue, startY, rowGap = 21, lineGap = 16, maxValChars = 60, keyColor = "#00A3FF", textColor = "#E8EDF5" }
) {
  const elements = [];
  let y = startY;

  for (const item of rows) {
    const key = String(item.key ?? "");
    const valueLines = wrapText(item.value ?? "", maxValChars);
    const estKeyWidth = Math.max(24, key.length * 7.4);
    const dotStart = Math.min(xValue - 14, xKey + estKeyWidth + 10);
    const dotEnd = xValue - 10;

    elements.push(
      `<text x="${xKey}" y="${y}" fill="${keyColor}" font-family="${FONT_MONO}" font-size="12" font-weight="600">${escapeXml(key)}</text>`
    );

    if (dotEnd > dotStart + 6) {
      elements.push(
        `<line x1="${dotStart.toFixed(1)}" y1="${y - 4}" x2="${dotEnd.toFixed(1)}" y2="${y - 4}" stroke="#334155" stroke-width="1.4" stroke-dasharray="1.2 5.2" stroke-linecap="round" />`
      );
    }

    valueLines.forEach((line, idx) => {
      const ly = y + idx * lineGap;
      elements.push(
        `<text x="${xValue}" y="${ly}" fill="${textColor}" font-family="${FONT_MONO}" font-size="12">${escapeXml(line)}</text>`
      );
    });

    y += Math.max(rowGap, valueLines.length * lineGap + 5);
  }

  return { svg: elements.join("\n    "), endY: y };
}

function samplePolylinePoints(segments, targetCount, jitter = 1.6, seedInit = 9187) {
  let seed = seedInit;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const lengths = segments.map(([x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1));
  const totalLen = lengths.reduce((a, b) => a + b, 0) || 1;

  const pts = [];
  segments.forEach(([x1, y1, x2, y2], idx) => {
    const share = Math.max(1, Math.round((lengths[idx] / totalLen) * targetCount));
    for (let i = 0; i < share; i++) {
      const t = share === 1 ? 0.5 : i / (share - 1);
      pts.push({
        x: x1 + (x2 - x1) * t + (rand() - 0.5) * jitter * 2,
        y: y1 + (y2 - y1) * t + (rand() - 0.5) * jitter * 2,
      });
    }
  });

  while (pts.length < targetCount) {
    const base = pts[pts.length % Math.max(1, pts.length)] || { x: 0, y: 0 };
    pts.push({ x: base.x + (rand() - 0.5) * 3, y: base.y + (rand() - 0.5) * 3 });
  }
  return pts.slice(0, targetCount);
}

/**
 * Generates 6-stage morphing particle keyframes:
 * </> -> >_ -> { } -> AI / NEURAL -> ∞ -> JRAM
 */
function buildVisualMapAnimation(cx, cy, labelY, primary, secondary, textWhite) {
  const N = 168;

  // Stage 1: </>
  const s1 = samplePolylinePoints(
    [
      [-86, 0, -44, -34],
      [-86, 0, -44, 34],
      [-15, 44, 15, -44],
      [86, 0, 44, -34],
      [86, 0, 44, 34],
    ],
    N,
    2.8,
    101
  );

  // Stage 2: >_
  const s2 = samplePolylinePoints(
    [
      [-68, -36, -16, 0],
      [-68, 36, -16, 0],
      [4, 36, 72, 36],
      [4, 32, 72, 32],
    ],
    N,
    2.4,
    202
  );

  // Stage 3: { }
  const s3 = samplePolylinePoints(
    [
      [-34, -44, -54, -38],
      [-54, -38, -54, -10],
      [-54, -10, -72, 0],
      [-72, 0, -54, 10],
      [-54, 10, -54, 38],
      [-54, 38, -34, 44],
      [34, -44, 54, -38],
      [54, -38, 54, -10],
      [54, -10, 72, 0],
      [72, 0, 54, 10],
      [54, 10, 54, 38],
      [54, 38, 34, 44],
      [-8, 0, 8, 0],
    ],
    N,
    2.1,
    303
  );

  // Stage 4: AI / NEURAL network
  const inNodes = [
    [-82, -32],
    [-82, 0],
    [-82, 32],
  ];
  const midNodes = [
    [-8, -42],
    [-8, -14],
    [-8, 14],
    [-8, 42],
  ];
  const outNodes = [
    [76, -20],
    [76, 20],
  ];
  const neuralSegs = [];
  for (const [ax, ay] of inNodes) {
    for (const [bx, by] of midNodes) {
      neuralSegs.push([ax, ay, bx, by]);
    }
  }
  for (const [ax, ay] of midNodes) {
    for (const [bx, by] of outNodes) {
      neuralSegs.push([ax, ay, bx, by]);
    }
  }
  const s4 = samplePolylinePoints(neuralSegs, N, 1.5, 404);
  // Pin first 18 particles tightly around the 9 neural hub nodes for crisp focal points
  const hubs = [...inNodes, ...midNodes, ...outNodes];
  for (let i = 0; i < 18; i++) {
    const h = hubs[i % hubs.length];
    s4[i] = { x: h[0] + (i % 2 === 0 ? -1.5 : 1.5), y: h[1] + (i < 9 ? -1.5 : 1.5) };
  }

  // Stage 5: ∞ Lemniscate infinity curve
  const s5 = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const denom = 1 + Math.sin(t) * Math.sin(t);
    const x = (90 * Math.cos(t)) / denom;
    const y = ((90 * Math.sin(t) * Math.cos(t)) / denom) * 1.35;
    const jitter = (i % 3) - 1;
    s5.push({ x: x + jitter * 1.4, y: y + jitter * 1.4 });
  }

  // Stage 6: JRAM
  const s6 = samplePolylinePoints(
    [
      // J
      [-94, -28, -64, -28],
      [-74, -28, -74, 20],
      [-74, 20, -84, 30],
      [-84, 30, -96, 20],
      // R
      [-48, 30, -48, -28],
      [-48, -28, -22, -28],
      [-22, -28, -18, -14],
      [-18, -14, -24, 0],
      [-24, 0, -48, 0],
      [-34, 0, -16, 30],
      // A
      [0, 30, 18, -28],
      [18, -28, 36, 30],
      [6, 8, 30, 8],
      // M
      [54, 30, 54, -28],
      [54, -28, 74, 6],
      [74, 6, 94, -28],
      [94, -28, 94, 30],
    ],
    N,
    1.5,
    606
  );

  const palette = [primary, primary, primary, "#38BDF8", secondary, secondary, textWhite];
  const cssRules = [];
  const circles = [];

  for (let i = 0; i < N; i++) {
    const p1 = s1[i];
    const p2 = s2[i];
    const p3 = s3[i];
    const p4 = s4[i];
    const p5 = s5[i];
    const p6 = s6[i];

    cssRules.push(
      `@keyframes vm${i}{` +
        `0%,10%{transform:translate(${(cx + p1.x).toFixed(1)}px,${(cy + p1.y).toFixed(1)}px)}` +
        `17%,27%{transform:translate(${(cx + p2.x).toFixed(1)}px,${(cy + p2.y).toFixed(1)}px)}` +
        `33%,43%{transform:translate(${(cx + p3.x).toFixed(1)}px,${(cy + p3.y).toFixed(1)}px)}` +
        `50%,60%{transform:translate(${(cx + p4.x).toFixed(1)}px,${(cy + p4.y).toFixed(1)}px)}` +
        `67%,77%{transform:translate(${(cx + p5.x).toFixed(1)}px,${(cy + p5.y).toFixed(1)}px)}` +
        `83%,93%{transform:translate(${(cx + p6.x).toFixed(1)}px,${(cy + p6.y).toFixed(1)}px)}` +
        `100%{transform:translate(${(cx + p1.x).toFixed(1)}px,${(cy + p1.y).toFixed(1)}px)}}`
    );

    const r = i < 18 ? "2.4" : (1.35 + (i % 4) * 0.35).toFixed(2);
    const col = palette[i % palette.length];
    circles.push(`<circle cx="0" cy="0" r="${r}" fill="${col}" style="animation:vm${i} 18s ease-in-out infinite" />`);
  }

  const labels = [
    "[01/06] CODE // </>",
    "[02/06] CLI // >_",
    "[03/06] ARCH // { }",
    "[04/06] AI // NEURAL",
    "[05/06] SCALE // ∞",
    "[06/06] LEAD // JRAM",
  ];
  const labelRules = [];
  const labelNodes = [];

  labels.forEach((lbl, idx) => {
    const start = idx * 16.66;
    const holdEnd = start + 10.5;
    const fadeOut = start + 14.5;
    if (idx === 0) {
      labelRules.push(
        `@keyframes vml0{0%,10.5%{opacity:1}14.5%,93%{opacity:0}96.5%,100%{opacity:1}}`
      );
    } else {
      labelRules.push(
        `@keyframes vml${idx}{0%,${Math.max(0, start - 2).toFixed(1)}%{opacity:0}` +
          `${start.toFixed(1)}%,${holdEnd.toFixed(1)}%{opacity:1}` +
          `${fadeOut.toFixed(1)}%,100%{opacity:0}}`
      );
    }
    labelNodes.push(
      `<text x="${cx}" y="${labelY}" text-anchor="middle" fill="${idx >= 3 ? secondary : primary}" font-family="${FONT_MONO}" font-size="11" font-weight="600" letter-spacing="1.2" style="animation:vml${idx} 18s linear infinite">${escapeXml(lbl)}</text>`
    );
  });

  return {
    css: [...cssRules, ...labelRules].join("\n      "),
    particlesSvg: circles.join("\n    "),
    labelsSvg: labelNodes.join("\n    "),
  };
}

/**
 * Generates the Continuous Scanner + Dot -> Biometric Skeleton -> HD Portrait animation for PROFILE.IMG.
 */
function buildDotToSkeletonProfile(boxX, boxY, boxW, boxH, primary, secondary, textWhite) {
  const p = (u, v) => [+(boxX + u * boxW).toFixed(1), +(boxY + v * boxH).toFixed(1)];
  const poly = (pts) => pts.map(([u, v], i) => `${i === 0 ? "M" : "L"} ${p(u, v).join(" ")}`).join(" ");

  const [dotX, dotY] = p(0.46, 0.48); // Upper chest / clavicle core seed dot

  // Layer A: Core structural skeleton (spine, clavicle, arm bones, rib vectors)
  const bonePaths = [
    poly([[0.45, 0.39], [0.46, 0.48], [0.46, 0.72], [0.45, 0.94]]), // Spine axis
    poly([[0.20, 0.52], [0.46, 0.47], [0.78, 0.50]]), // Clavicle / Shoulders
    poly([[0.20, 0.52], [0.11, 0.77], [0.29, 0.78], [0.37, 0.74]]), // Left arm -> mic hand
    poly([[0.78, 0.50], [0.89, 0.76], [0.61, 0.85], [0.47, 0.84]]), // Right arm -> lower mic hand
    poly([[0.34, 0.54], [0.46, 0.56], [0.58, 0.54]]), // Rib 1
    poly([[0.36, 0.62], [0.46, 0.64], [0.56, 0.62]]), // Rib 2
    poly([[0.38, 0.70], [0.46, 0.72], [0.54, 0.70]]), // Rib 3
    poly([[0.45, 0.39], [0.43, 0.24], [0.43, 0.17]]), // Cranial axis
  ];

  // Layer B: Facial biometric wireframe, silhouette & microphone wireframe
  const meshPaths = [
    // Face & jawline contour
    poly([[0.43, 0.19], [0.33, 0.23], [0.32, 0.31], [0.40, 0.40], [0.51, 0.36], [0.56, 0.27], [0.51, 0.21], [0.43, 0.19]]),
    // Facial triangulation mesh (brows, eyes, nose, mouth, cheeks)
    poly([[0.325, 0.242], [0.372, 0.238], [0.388, 0.245], [0.405, 0.236], [0.465, 0.233]]),
    poly([[0.33, 0.262], [0.365, 0.262], [0.365, 0.305], [0.395, 0.314], [0.435, 0.258], [0.405, 0.258]]),
    poly([[0.32, 0.31], [0.365, 0.305], [0.365, 0.344], [0.43, 0.341], [0.51, 0.36]]),
    poly([[0.365, 0.344], [0.40, 0.40], [0.43, 0.341], [0.395, 0.314], [0.388, 0.245]]),
    poly([[0.345, 0.262], [0.32, 0.31], [0.40, 0.40]]),
    poly([[0.435, 0.258], [0.51, 0.36], [0.56, 0.27], [0.465, 0.233]]),
    // Curly hair outer wireframe
    poly([[0.30, 0.29], [0.28, 0.20], [0.36, 0.13], [0.48, 0.11], [0.59, 0.16], [0.62, 0.24], [0.58, 0.33]]),
    // Blazer shoulders, sleeves & lapels
    poly([[0.37, 0.44], [0.17, 0.50], [0.10, 0.72], [0.12, 0.88], [0.24, 0.94]]),
    poly([[0.55, 0.40], [0.81, 0.49], [0.90, 0.73], [0.93, 0.86], [0.84, 0.94]]),
    poly([[0.38, 0.42], [0.37, 0.60], [0.45, 0.71]]),
    poly([[0.55, 0.40], [0.56, 0.57], [0.48, 0.71]]),
    // Microphone handle wireframe
    poly([[0.435, 0.78], [0.435, 0.88]]),
  ];

  // Key skeletal & biometric joint vertices
  const jointCoords = [
    [0.46, 0.47, 3.8, secondary], // Core chest
    [0.44, 0.39, 3.0, primary],   // Neck base
    [0.20, 0.52, 3.4, secondary], // Left shoulder
    [0.78, 0.50, 3.4, secondary], // Right shoulder
    [0.11, 0.77, 3.2, primary],   // Left elbow
    [0.89, 0.76, 3.2, primary],   // Right elbow
    [0.29, 0.78, 3.0, secondary], // Left wrist
    [0.61, 0.85, 3.0, secondary], // Right wrist
    [0.345, 0.262, 2.5, textWhite], // Left eye
    [0.435, 0.258, 2.5, textWhite], // Right eye
    [0.365, 0.305, 2.4, secondary], // Nose tip
    [0.40, 0.40, 2.6, primary],   // Chin
    [0.56, 0.27, 2.5, primary],   // Ear
    [0.435, 0.75, 3.2, secondary], // Mic core
  ];

  const [micX, micY] = p(0.435, 0.75);

  const css = `
      @keyframes coreDot {
        0%, 10% { opacity: 1; transform: scale(1); }
        16%, 90% { opacity: 0.25; transform: scale(0.75); }
        96%, 100% { opacity: 1; transform: scale(1); }
      }
      @keyframes corePing {
        0% { transform: scale(1); opacity: 0.95; }
        14% { transform: scale(12); opacity: 0; }
        14.1%, 90% { transform: scale(1); opacity: 0; }
        95% { transform: scale(7); opacity: 0.5; }
        100% { transform: scale(1); opacity: 0; }
      }
      @keyframes skelBox {
        0%, 4% { opacity: 0; transform: scale(0.02); }
        11% { opacity: 1; transform: scale(1); }
        38% { opacity: 1; transform: scale(1); }
        46%, 84% { opacity: 0; transform: scale(1); }
        89% { opacity: 1; transform: scale(1); }
        95% { opacity: 1; transform: scale(1); }
        100% { opacity: 0; transform: scale(0.02); }
      }
      @keyframes drawBone {
        0%, 7% { stroke-dashoffset: 100; }
        18%, 92% { stroke-dashoffset: 0; }
        99%, 100% { stroke-dashoffset: 100; }
      }
      @keyframes drawMesh {
        0%, 14% { stroke-dashoffset: 100; opacity: 0.25; }
        28%, 91% { stroke-dashoffset: 0; opacity: 0.95; }
        99%, 100% { stroke-dashoffset: 100; opacity: 0; }
      }
      @keyframes nodePop {
        0%, 11% { opacity: 0; transform: scale(0.2); }
        18%, 92% { opacity: 1; transform: scale(1); }
        98%, 100% { opacity: 0; transform: scale(0.2); }
      }
      @keyframes hdReveal {
        0%, 38% { opacity: 0; }
        47%, 84% { opacity: 1; }
        90%, 100% { opacity: 0; }
      }
      @keyframes scanBeam {
        0% { transform: translateY(${boxY + 2}px); }
        50% { transform: translateY(${boxY + boxH - 22}px); }
        100% { transform: translateY(${boxY + 2}px); }
      }
      .core-dot { transform-box: fill-box; transform-origin: center; animation: coreDot 14s ease-in-out infinite; }
      .core-ping { transform-box: fill-box; transform-origin: center; animation: corePing 14s ease-out infinite; }
      .skel-box { transform-origin: ${dotX}px ${dotY}px; animation: skelBox 14s ease-in-out infinite; }
      .skel-bone { stroke-dasharray: 100; animation: drawBone 14s ease-in-out infinite; }
      .skel-mesh { stroke-dasharray: 100; animation: drawMesh 14s ease-in-out infinite; }
      .skel-node { transform-box: fill-box; transform-origin: center; animation: nodePop 14s ease-out infinite; }
      .hd-photo { animation: hdReveal 14s ease-in-out infinite; }
      .scan-bar { animation: scanBeam 3.8s ease-in-out infinite; }
  `;

  const svg = `
    <!-- Initial single core dot + expanding biometric sonar -->
    <circle cx="${dotX}" cy="${dotY}" r="3" fill="none" stroke="${primary}" stroke-width="1.5" class="core-ping" />
    <circle cx="${dotX}" cy="${dotY}" r="4.5" fill="${secondary}" stroke="${primary}" stroke-width="1.5" class="core-dot" />

    <!-- Expanding Skeleton Wireframe (Dot -> Skeleton) -->
    <g class="skel-box">
      ${bonePaths
        .map(
          (d) =>
            `<path d="${d}" fill="none" stroke="${primary}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" pathLength="100" class="skel-bone" />`
        )
        .join("\n      ")}
      ${meshPaths
        .map(
          (d) =>
            `<path d="${d}" fill="none" stroke="#38BDF8" stroke-opacity="0.85" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" pathLength="100" class="skel-mesh" />`
        )
        .join("\n      ")}
      <circle cx="${micX}" cy="${micY}" r="11" fill="none" stroke="${secondary}" stroke-width="1.2" stroke-dasharray="3 2" pathLength="100" class="skel-mesh" />
      ${jointCoords
        .map(([u, v, r, col]) => {
          const [jx, jy] = p(u, v);
          return `<circle cx="${jx}" cy="${jy}" r="${r}" fill="${col}" stroke="#080B12" stroke-width="0.9" class="skel-node" />`;
        })
        .join("\n      ")}
    </g>
  `;

  return { css, svg };
}

function renderSocialIcon(kind, cx, cy, primary, secondary) {
  if (kind === "github") {
    return `<circle cx="${cx}" cy="${cy}" r="11" fill="#0B1120" stroke="${primary}" stroke-width="1.2" />
    <path d="M ${cx} ${cy - 5} C ${cx - 3.2} ${cy - 5} ${cx - 5.5} ${cy - 2.6} ${cx - 5.5} ${cy + 0.5} C ${cx - 5.5} ${cy + 3} ${cx - 3.9} ${cy + 5.1} ${cx - 1.7} ${cy + 5.8} C ${cx - 1.4} ${cy + 5.9} ${cx - 1.3} ${cy + 5.7} ${cx - 1.3} ${cy + 5.5} L ${cx - 1.3} ${cy + 4.4} C ${cx - 2.9} ${cy + 4.7} ${cx - 3.2} ${cy + 3.7} ${cx - 3.2} ${cy + 3.7} C ${cx - 3.5} ${cy + 3.1} ${cx - 3.9} ${cy + 2.9} ${cx - 3.9} ${cy + 2.9} C ${cx - 4.4} ${cy + 2.5} ${cx - 3.8} ${cy + 2.5} ${cx - 3.8} ${cy + 2.5} C ${cx - 3.2} ${cy + 2.6} ${cx - 2.9} ${cy + 3.2} ${cx - 2.9} ${cy + 3.2} C ${cx - 2.4} ${cy + 4.1} ${cx - 1.5} ${cy + 3.8} ${cx - 1.2} ${cy + 3.7} C ${cx - 1.1} ${cy + 3.3} ${cx - 1} ${cy + 3.1} ${cx - 0.8} ${cy + 2.9} C ${cx - 2.1} ${cy + 2.8} ${cx - 3.4} ${cy + 2.3} ${cx - 3.4} ${cy + 0.1} C ${cx - 3.4} ${cy - 0.5} ${cx - 3.2} ${cy - 1} ${cx - 2.8} ${cy - 1.4} C ${cx - 2.9} ${cy - 1.6} ${cx - 3.1} ${cy - 2.2} ${cx - 2.7} ${cy - 3} C ${cx - 2.7} ${cy - 3} ${cx - 2.2} ${cy - 3.2} ${cx - 1.2} ${cy - 2.5} C ${cx - 0.8} ${cy - 2.6} ${cx - 0.4} ${cy - 2.7} ${cx} ${cy - 2.7} C ${cx + 0.4} ${cy - 2.7} ${cx + 0.8} ${cy - 2.6} ${cx + 1.2} ${cy - 2.5} C ${cx + 2.2} ${cy - 3.2} ${cx + 2.7} ${cy - 3} ${cx + 2.7} ${cy - 3} C ${cx + 3.1} ${cy - 2.2} ${cx + 2.9} ${cy - 1.6} ${cx + 2.8} ${cy - 1.4} C ${cx + 3.2} ${cy - 1} ${cx + 3.4} ${cy - 0.5} ${cx + 3.4} ${cy + 0.1} C ${cx + 3.4} ${cy + 2.3} ${cx + 2.1} ${cy + 2.8} ${cx + 0.8} ${cy + 2.9} C ${cx + 1} ${cy + 3.1} ${cx + 1.2} ${cy + 3.5} ${cx + 1.2} ${cy + 4.1} L ${cx + 1.2} ${cy + 5.5} C ${cx + 1.2} ${cy + 5.7} ${cx + 1.4} ${cy + 5.9} ${cx + 1.7} ${cy + 5.8} C ${cx + 3.9} ${cy + 5.1} ${cx + 5.5} ${cy + 3} ${cx + 5.5} ${cy + 0.5} C ${cx + 5.5} ${cy - 2.6} ${cx + 3.2} ${cy - 5} ${cx} ${cy - 5} Z" fill="#E8EDF5" />`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="11" fill="#0B1120" stroke="${secondary}" stroke-width="1.2" />
  <circle cx="${cx}" cy="${cy}" r="6.5" fill="none" stroke="${secondary}" stroke-width="1.2" />
  <ellipse cx="${cx}" cy="${cy}" rx="3" ry="6.5" fill="none" stroke="${secondary}" stroke-width="1" />
  <line x1="${cx - 6.5}" y1="${cy}" x2="${cx + 6.5}" y2="${cy}" stroke="${secondary}" stroke-width="1" />`;
}

function buildMarqueeRow(items, y, minWidth = 980) {
  const pillHeight = 36;
  const pillGap = 12;
  const expanded = [];
  let baseWidth = 0;

  while (baseWidth < minWidth) {
    for (const item of items) {
      const name = String(item.name ?? "");
      const badge = String(item.badge ?? name.slice(0, 2).toUpperCase());
      const badgeW = Math.max(26, badge.length * 7.4 + 10);
      const pillW = Math.round(16 + badgeW + 10 + name.length * 7.6 + 16);
      expanded.push({ ...item, name, badge, badgeW, pillW });
      baseWidth += pillW + pillGap;
    }
    if (items.length === 0) break;
  }

  const renderSequence = (offsetX) => {
    let cursorX = offsetX;
    const chunks = [];
    for (const item of expanded) {
      const accent = item.accent || "#00A3FF";
      const borderStroke = item.highlight ? accent : "rgba(137, 147, 164, 0.28)";
      const fillBg = item.highlight ? "#10192B" : "#0A101C";
      const badgeTextColor = item.highlight ? "#080B12" : "#E8EDF5";
      const badgeFill = item.highlight ? accent : "rgba(0, 163, 255, 0.14)";

      chunks.push(`
      <g transform="translate(${cursorX}, ${y})">
        <path d="${chamferPath(0, 0, item.pillW, pillHeight, 8)}" fill="${fillBg}" stroke="${borderStroke}" stroke-width="1.15" />
        <rect x="9" y="7" width="${item.badgeW}" height="22" rx="4" fill="${badgeFill}" stroke="${accent}" stroke-opacity="0.6" stroke-width="0.8" />
        <text x="${9 + item.badgeW / 2}" y="22" text-anchor="middle" fill="${badgeTextColor}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${escapeXml(item.badge)}</text>
        <text x="${9 + item.badgeW + 10}" y="22.5" fill="#E8EDF5" font-family="${FONT_SANS}" font-size="12.5" font-weight="600">${escapeXml(item.name)}</text>
      </g>`);
      cursorX += item.pillW + pillGap;
    }
    return chunks.join("");
  };

  return {
    baseWidth,
    svg: `${renderSequence(0)}${renderSequence(baseWidth)}`,
  };
}

function generateSvg(config) {
  const theme = {
    bg: config.theme?.bg || "#080B12",
    cardBg: config.theme?.cardBg || "#0C111D",
    cardBgAlt: config.theme?.cardBgAlt || "#0A0F1A",
    primary: config.theme?.primary || "#00A3FF",
    secondary: config.theme?.secondary || "#FFB547",
    text: config.theme?.text || "#E8EDF5",
    muted: config.theme?.muted || "#8993A4",
  };

  const totalW = 1080;
  const outerX = 16;
  const outerY = 16;
  const outerW = 1048;

  // Top Telemetry Header Bar
  const navX = 28;
  const navY = 26;
  const navW = 1024;
  const navH = 42;

  // Bento Grid Row 1
  const row1Y = 82;
  const leftX = 28;
  const leftW = 324;
  const rightX = 368;
  const rightW = 684;

  // [01] PROFILE.IMG
  const pCardH = 384;
  const pBoxX = leftX + 12;
  const pBoxY = row1Y + 12;
  const pBoxW = 300;
  const pBoxH = 360;

  // [03] SYSTEM.TELEMETRY
  let ry = row1Y + 20;
  const badgeRowY = ry;
  ry += 44;

  const sysGroupSvgs = [];
  const groups = config.systemInfoGroups || [];
  groups.forEach((group, idx) => {
    const res = renderDottedRows(group, {
      xKey: rightX + 22,
      xValue: rightX + 138,
      startY: ry,
      rowGap: 20,
      lineGap: 15.5,
      maxValChars: 65,
      keyColor: theme.primary,
      textColor: theme.text,
    });
    sysGroupSvgs.push(res.svg);
    ry = res.endY + (idx < groups.length - 1 ? 8 : 6);
  });

  // Two tactical quick-link pills side-by-side
  const pillsY = ry + 4;
  const pillW = (rightW - 44 - 14) / 2;
  const socialSvgs = (config.socialButtons || []).slice(0, 2).map((btn, idx) => {
    const bx = rightX + 22 + idx * (pillW + 14);
    const accent = idx === 0 ? theme.secondary : theme.primary;
    return `
      <g>
        <path d="${chamferPath(bx, pillsY, pillW, 36, 9)}" fill="#0A101C" stroke="${accent}" stroke-opacity="0.45" stroke-width="1.1" />
        ${renderSocialIcon(btn.icon, bx + 24, pillsY + 18, theme.primary, theme.secondary)}
        <text x="${bx + 44}" y="${pillsY + 22}" fill="${theme.text}" font-family="${FONT_MONO}" font-size="11.5">${escapeXml(btn.label)}</text>
        <rect x="${bx + pillW - 76}" y="${pillsY + 8}" width="64" height="20" rx="3" fill="${accent}" fill-opacity="0.14" stroke="${accent}" stroke-opacity="0.55" stroke-width="0.8" />
        <text x="${bx + pillW - 44}" y="${pillsY + 21.5}" text-anchor="middle" fill="${accent}" font-family="${FONT_MONO}" font-size="9.5" font-weight="700" letter-spacing="0.8">${escapeXml(btn.actionText || "LINK")}</text>
      </g>`;
  });
  const sysCardH = pillsY + 36 + 18 - row1Y;

  // [04] HIGHLIGHTS & VENTURE METRICS
  const hlY = row1Y + sysCardH + 14;
  let hy = hlY + 42;
  const hlSvgs = [];
  for (const item of config.highlights || []) {
    hlSvgs.push(
      `<text x="${rightX + 22}" y="${hy}" fill="${theme.secondary}" font-family="${FONT_MONO}" font-size="12" font-weight="700">&gt;</text>` +
        `<text x="${rightX + 38}" y="${hy}" fill="${theme.text}" font-family="${FONT_MONO}" font-size="12" font-weight="700">${escapeXml(item.title)}</text>` +
        `<text x="${rightX + 38}" y="${hy + 15.5}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="11.5">${escapeXml(item.detail)}</text>`
    );
    hy += 37;
  }

  // Company Portfolio Metrics strip (explicitly attributed to Jram Groups)
  const cmY = hy + 6;
  const cmLabel = config.companyMetrics?.label || "JRAM GROUPS // COMPANY PORTFOLIO";
  const cmItems = config.companyMetrics?.items || [];
  const metricW = (rightW - 44 - 14) / 2;
  const metricSvgs = cmItems.slice(0, 2).map((m, idx) => {
    const mx = rightX + 22 + idx * (metricW + 14);
    const accent = idx === 0 ? theme.primary : theme.secondary;
    return `
      <g>
        <path d="${chamferPath(mx, cmY + 18, metricW, 40, 8)}" fill="#080D18" stroke="${accent}" stroke-opacity="0.45" stroke-width="1" />
        <text x="${mx + 16}" y="${cmY + 44}" fill="${accent}" font-family="${FONT_MONO}" font-size="19" font-weight="800">${escapeXml(m.value)}</text>
        <text x="${mx + 68}" y="${cmY + 42}" fill="${theme.text}" font-family="${FONT_MONO}" font-size="11" letter-spacing="0.9">${escapeXml(m.caption)}</text>
      </g>`;
  });
  const hlCardH = cmY + 68 - hlY;

  // [02] VISUAL.MAP aligned flush with bottom of [04]
  const vmY = row1Y + pCardH + 14;
  const row1Bottom = hlY + hlCardH;
  const vmH = Math.max(248, row1Bottom - vmY);
  const vmCenterX = leftX + leftW / 2;
  const vmCenterY = vmY + vmH / 2 - 10;
  const vmLabelY = vmY + vmH - 22;
  const visualMapAnim = buildVisualMapAnimation(vmCenterX, vmCenterY, vmLabelY, theme.primary, theme.secondary, theme.text);

  // [01] PROFILE.IMG dot -> skeleton -> HD reveal + continuous scanner
  const avatarDataUri = resolveAvatarDataUri(config.avatarPath);
  const profileAnim = buildDotToSkeletonProfile(pBoxX, pBoxY, pBoxW, pBoxH, theme.primary, theme.secondary, theme.text);

  // Row 2: [05] ABOUT.ME & [06] PRINCIPLES
  const row2Y = Math.max(row1Bottom, vmY + vmH) + 16;
  const halfW = 504;
  const aboutX = 28;
  const prinX = 548;

  let ay = row2Y + 52;
  const aboutLinesSvg = [];
  for (const para of config.about?.paragraphs || []) {
    const lines = wrapText(para, 60);
    for (const line of lines) {
      aboutLinesSvg.push(
        `<text x="${aboutX + 22}" y="${ay}" fill="${theme.text}" font-family="${FONT_MONO}" font-size="11.5">${escapeXml(line)}</text>`
      );
      ay += 17;
    }
    ay += 8;
  }
  const coreIdY = ay + 4;
  ay += 44;

  let py = row2Y + 54;
  const prinSvgs = [];
  for (const p of config.principles || []) {
    prinSvgs.push(
      `<text x="${prinX + 22}" y="${py}" fill="${theme.secondary}" font-family="${FONT_MONO}" font-size="12" font-weight="700">&gt;</text>` +
        `<text x="${prinX + 38}" y="${py}" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="12" font-weight="700">${escapeXml(p.title)}</text>` +
        `<text x="${prinX + 38}" y="${py + 16}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="11.5">${escapeXml(p.desc)}</text>`
    );
    py += 40;
  }
  const row2H = Math.max(ay - row2Y, py - row2Y + 14);

  // Row 3: [07] STACK.STREAM
  const stackY = row2Y + row2H + 16;
  const stackX = 28;
  const stackW = 1024;
  const stackH = 160;
  const streamInnerX = stackX + 16;
  const streamInnerW = stackW - 32;
  const row1 = buildMarqueeRow(config.stackStream?.row1 || [], stackY + 52, streamInnerW);
  const row2 = buildMarqueeRow(config.stackStream?.row2 || [], stackY + 100, streamInnerW);

  // Bottom Footer Bar
  const footY = stackY + stackH + 14;
  const footH = 34;
  const outerH = footY + footH + 14 - outerY;
  const totalH = outerY + outerH + 16;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" fill="none">
  <defs>
    <linearGradient id="hudBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${theme.primary}" stop-opacity="0.9" />
      <stop offset="55%" stop-color="#1D4ED8" stop-opacity="0.6" />
      <stop offset="100%" stop-color="${theme.secondary}" stop-opacity="0.9" />
    </linearGradient>

    <linearGradient id="cardEdge" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${theme.primary}" stop-opacity="0.45" />
      <stop offset="50%" stop-color="#1E293B" stop-opacity="0.6" />
      <stop offset="100%" stop-color="${theme.secondary}" stop-opacity="0.45" />
    </linearGradient>

    <linearGradient id="scanGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${theme.primary}" stop-opacity="0" />
      <stop offset="45%" stop-color="${theme.primary}" stop-opacity="0.45" />
      <stop offset="85%" stop-color="${theme.secondary}" stop-opacity="0.95" />
      <stop offset="100%" stop-color="${theme.primary}" stop-opacity="0" />
    </linearGradient>

    <linearGradient id="scrimGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${theme.bg}" stop-opacity="0" />
      <stop offset="68%" stop-color="${theme.bg}" stop-opacity="0.2" />
      <stop offset="100%" stop-color="${theme.bg}" stop-opacity="0.95" />
    </linearGradient>

    <linearGradient id="fadeLeft" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${theme.cardBg}" stop-opacity="1" />
      <stop offset="100%" stop-color="${theme.cardBg}" stop-opacity="0" />
    </linearGradient>

    <linearGradient id="fadeRight" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="${theme.cardBg}" stop-opacity="0" />
      <stop offset="100%" stop-color="${theme.cardBg}" stop-opacity="1" />
    </linearGradient>

    <radialGradient id="hudGlowA" cx="15%" cy="15%" r="48%">
      <stop offset="0%" stop-color="${theme.primary}" stop-opacity="0.14" />
      <stop offset="100%" stop-color="${theme.primary}" stop-opacity="0" />
    </radialGradient>

    <radialGradient id="hudGlowB" cx="88%" cy="80%" r="45%">
      <stop offset="0%" stop-color="${theme.secondary}" stop-opacity="0.12" />
      <stop offset="100%" stop-color="${theme.secondary}" stop-opacity="0" />
    </radialGradient>

    <pattern id="pixelGrid" width="10" height="10" patternUnits="userSpaceOnUse">
      <path d="M 10 0 L 0 0 0 10" fill="none" stroke="${theme.primary}" stroke-opacity="0.11" stroke-width="0.6" />
    </pattern>

    <filter id="outerGlow" x="-4%" y="-4%" width="108%" height="108%">
      <feDropShadow dx="0" dy="0" stdDeviation="5" flood-color="${theme.primary}" flood-opacity="0.18" />
    </filter>

    <clipPath id="portraitClip">
      <path d="${chamferPath(pBoxX, pBoxY, pBoxW, pBoxH, 10)}" />
    </clipPath>

    <clipPath id="streamClip">
      <rect x="${streamInnerX}" y="${stackY + 46}" width="${streamInnerW}" height="100" />
    </clipPath>

    <style><![CDATA[
      @keyframes pulseDot {
        0%, 100% { opacity: 1; }
        50% { opacity: 0.3; }
      }
      @keyframes cursorBlink {
        0%, 49% { opacity: 1; }
        50%, 100% { opacity: 0; }
      }
      @keyframes spinSlow {
        0% { transform: rotate(0deg); }
        100% { transform: rotate(360deg); }
      }
      @keyframes spinRev {
        0% { transform: rotate(360deg); }
        100% { transform: rotate(0deg); }
      }
      @keyframes marqueeLeft {
        0% { transform: translateX(0px); }
        100% { transform: translateX(-${row1.baseWidth}px); }
      }
      @keyframes marqueeRight {
        0% { transform: translateX(-${row2.baseWidth}px); }
        100% { transform: translateX(0px); }
      }
      .live-dot { animation: pulseDot 1.8s ease-in-out infinite; }
      .cursor-blink { animation: cursorBlink 1.1s steps(2, start) infinite; }
      .ring-cw { transform-origin: ${vmCenterX}px ${vmCenterY}px; animation: spinSlow 24s linear infinite; }
      .ring-ccw { transform-origin: ${vmCenterX}px ${vmCenterY}px; animation: spinRev 18s linear infinite; }
      .marquee-left { animation: marqueeLeft 32s linear infinite; }
      .marquee-right { animation: marqueeRight 36s linear infinite; }
      ${profileAnim.css}
      ${visualMapAnim.css}
    ]]></style>
  </defs>

  <!-- Outer Sci-Fi Tactical Chassis -->
  <g filter="url(#outerGlow)">
    <path d="${chamferPath(outerX, outerY, outerW, outerH, 20)}" fill="${theme.bg}" stroke="url(#hudBorder)" stroke-width="1.8" />
  </g>
  <path d="${chamferPath(outerX, outerY, outerW, outerH, 20)}" fill="url(#hudGlowA)" />
  <path d="${chamferPath(outerX, outerY, outerW, outerH, 20)}" fill="url(#hudGlowB)" />

  <!-- Top Live Telemetry Bar -->
  <path d="${chamferPath(navX, navY, navW, navH, 10)}" fill="${theme.cardBg}" stroke="${theme.primary}" stroke-opacity="0.38" stroke-width="1" />
  <circle cx="${navX + 20}" cy="${navY + 21}" r="4.5" fill="#22C55E" class="live-dot" />
  <text x="${navX + 34}" y="${navY + 25}" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700">SYS.ONLINE</text>
  <text x="${navX + 122}" y="${navY + 25}" fill="${theme.text}" font-family="${FONT_MONO}" font-size="11.5">${escapeXml(config.headerTag)}</text>
  <text x="${navX + navW / 2 + 24}" y="${navY + 25}" text-anchor="middle" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.4">${escapeXml(config.identityBanner)}</text>
  <path d="${chamferPath(navX + navW - 118, navY + 9, 104, 24, 6)}" fill="${theme.secondary}" fill-opacity="0.14" stroke="${theme.secondary}" stroke-opacity="0.65" stroke-width="0.9" />
  <text x="${navX + navW - 66}" y="${navY + 24.5}" text-anchor="middle" fill="${theme.secondary}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${escapeXml(config.locationTag)}</text>

  <!-- [01] PROFILE.IMG — Dot -> Biometric Skeleton -> HD Portrait + Continuous Scanner -->
  <path d="${chamferPath(leftX, row1Y, leftW, pCardH, 14)}" fill="${theme.cardBgAlt}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <g clip-path="url(#portraitClip)">
    <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="#060A14" />
    <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="url(#pixelGrid)" />
    <!-- Dot -> Skeleton wireframe layer -->
    ${profileAnim.svg}
    <!-- Full crisp HD photo layer revealed after skeleton formation -->
    ${avatarDataUri ? `<image href="${avatarDataUri}" x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" preserveAspectRatio="xMidYMin slice" class="hd-photo" />` : ""}
    <!-- Always-on continuous laser scanning line -->
    <g class="scan-bar">
      <rect x="${pBoxX}" y="0" width="${pBoxW}" height="22" fill="url(#scanGrad)" />
      <line x1="${pBoxX}" y1="11" x2="${pBoxX + pBoxW}" y2="11" stroke="${theme.primary}" stroke-width="1.8" stroke-opacity="0.95" />
      <line x1="${pBoxX + 24}" y1="11" x2="${pBoxX + pBoxW - 24}" y2="11" stroke="${theme.secondary}" stroke-width="1.1" stroke-opacity="0.9" />
      <rect x="${pBoxX}" y="8" width="7" height="6" fill="${theme.secondary}" />
      <rect x="${pBoxX + pBoxW - 7}" y="8" width="7" height="6" fill="${theme.secondary}" />
    </g>
    <!-- Bottom scrim -->
    <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="url(#scrimGrad)" />
  </g>
  <path d="${chamferPath(pBoxX + 10, pBoxY + 10, 138, 22, 5)}" fill="${theme.bg}" fill-opacity="0.86" stroke="${theme.primary}" stroke-opacity="0.6" stroke-width="0.9" />
  <text x="${pBoxX + 79}" y="${pBoxY + 24.5}" text-anchor="middle" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="10" font-weight="700" letter-spacing="1.1">BIO.SCAN // LIVE</text>
  <text x="${pBoxX + 14}" y="${pBoxY + pBoxH - 32}" fill="${theme.text}" font-family="${FONT_MONO}" font-size="16" font-weight="800" letter-spacing="1.2">${escapeXml(config.profile?.name || "JRAM")}</text>
  <text x="${pBoxX + 14}" y="${pBoxY + pBoxH - 14}" fill="${theme.secondary}" font-family="${FONT_MONO}" font-size="11" font-weight="600">${escapeXml(config.tagline || "Creating Beyond Limits.")}</text>
  ${chamferBrackets(leftX, row1Y, leftW, pCardH, 16, theme.primary, theme.secondary)}

  <!-- [02] VISUAL.MAP — 6-Stage Continuous Morphing Particles -->
  <path d="${chamferPath(leftX, vmY, leftW, vmH, 14)}" fill="${theme.cardBgAlt}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <text x="${leftX + 18}" y="${vmY + 24}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.2">VISUAL.MAP</text>
  <text x="${leftX + leftW - 18}" y="${vmY + 24}" text-anchor="end" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="10" font-weight="700">[MORPH.6X]</text>
  <circle cx="${vmCenterX}" cy="${vmCenterY}" r="74" fill="none" stroke="${theme.primary}" stroke-opacity="0.16" stroke-width="1" stroke-dasharray="6 6" class="ring-cw" />
  <circle cx="${vmCenterX}" cy="${vmCenterY}" r="56" fill="none" stroke="${theme.secondary}" stroke-opacity="0.18" stroke-width="1" stroke-dasharray="3 9" class="ring-ccw" />
  ${visualMapAnim.particlesSvg}
  ${visualMapAnim.labelsSvg}
  ${chamferBrackets(leftX, vmY, leftW, vmH, 14, theme.primary, theme.secondary)}

  <!-- [03] SYSTEM.TELEMETRY -->
  <path d="${chamferPath(rightX, row1Y, rightW, sysCardH, 14)}" fill="${theme.cardBg}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <path d="${chamferPath(rightX + 22, badgeRowY, 74, 26, 6)}" fill="${theme.secondary}" />
  <text x="${rightX + 59}" y="${badgeRowY + 17}" text-anchor="middle" fill="${theme.bg}" font-family="${FONT_MONO}" font-size="12.5" font-weight="800">${escapeXml(config.displayName || "JRAM")}</text>
  <path d="${chamferPath(rightX + 106, badgeRowY, 108, 26, 6)}" fill="#0A101C" stroke="${theme.primary}" stroke-opacity="0.7" stroke-width="1" />
  <text x="${rightX + 160}" y="${badgeRowY + 17}" text-anchor="middle" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700">${escapeXml(config.username)}</text>
  <text x="${rightX + rightW - 22}" y="${badgeRowY + 17}" text-anchor="end" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1">SYSTEM.TELEMETRY</text>

  ${sysGroupSvgs.join("\n  ")}
  ${socialSvgs.join("\n  ")}

  <!-- [04] HIGHLIGHTS & JRAM GROUPS COMPANY PORTFOLIO -->
  <path d="${chamferPath(rightX, hlY, rightW, hlCardH, 14)}" fill="${theme.cardBg}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <text x="${rightX + 22}" y="${hlY + 23}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.4">${escapeXml(config.highlightsTitle || "HIGHLIGHTS & IMPACT")}</text>
  <rect x="${rightX + rightW - 30}" y="${hlY + 13}" width="8" height="12" fill="${theme.secondary}" class="cursor-blink" />
  ${hlSvgs.join("\n  ")}
  <line x1="${rightX + 22}" y1="${cmY - 2}" x2="${rightX + rightW - 22}" y2="${cmY - 2}" stroke="#1E293B" stroke-width="1" />
  <text x="${rightX + 22}" y="${cmY + 12}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10" letter-spacing="1.2">${escapeXml(cmLabel)}</text>
  ${metricSvgs.join("\n  ")}

  <!-- [05] ABOUT.ME -->
  <path d="${chamferPath(aboutX, row2Y, halfW, row2H, 14)}" fill="${theme.cardBg}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <text x="${aboutX + 22}" y="${row2Y + 26}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.4">ABOUT.ME</text>
  ${aboutLinesSvg.join("\n  ")}
  <path d="${chamferPath(aboutX + 22, coreIdY, halfW - 44, 30, 7)}" fill="#080D18" stroke="${theme.secondary}" stroke-opacity="0.55" stroke-width="1" />
  <text x="${aboutX + halfW / 2}" y="${coreIdY + 19.5}" text-anchor="middle" fill="${theme.secondary}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="1.1">CORE IDENTITY // ${escapeXml(config.about?.coreIdentity || "Build. Lead. Teach. Innovate.")}</text>

  <!-- [06] PRINCIPLES -->
  <path d="${chamferPath(prinX, row2Y, halfW, row2H, 14)}" fill="${theme.cardBg}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <text x="${prinX + 22}" y="${row2Y + 26}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.4">PRINCIPLES</text>
  <text x="${prinX + halfW - 22}" y="${row2Y + 26}" text-anchor="end" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="10" font-weight="700">[05 CORE]</text>
  ${prinSvgs.join("\n  ")}
  <path d="${chamferPath(prinX + 22, coreIdY, halfW - 44, 30, 7)}" fill="#080D18" stroke="${theme.primary}" stroke-opacity="0.55" stroke-width="1" />
  <text x="${prinX + halfW / 2}" y="${coreIdY + 19.5}" text-anchor="middle" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="11.5" font-weight="700" letter-spacing="1.1">MINDSET // PURPOSE · CLARITY · EXCELLENCE</text>

  <!-- [07] STACK.STREAM -->
  <path d="${chamferPath(stackX, stackY, stackW, stackH, 14)}" fill="${theme.cardBg}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <text x="${stackX + 22}" y="${stackY + 26}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.4">STACK.STREAM</text>
  <text x="${stackX + stackW - 22}" y="${stackY + 26}" text-anchor="end" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="10" font-weight="700">FULL STACK · CLOUD · AI</text>
  <g clip-path="url(#streamClip)">
    <g transform="translate(${streamInnerX}, 0)">
      <g class="marquee-left">
        ${row1.svg}
      </g>
      <g class="marquee-right">
        ${row2.svg}
      </g>
    </g>
    <rect x="${streamInnerX}" y="${stackY + 46}" width="58" height="100" fill="url(#fadeLeft)" />
    <rect x="${streamInnerX + streamInnerW - 58}" y="${stackY + 46}" width="58" height="100" fill="url(#fadeRight)" />
  </g>

  <!-- Tactical Bottom Bar -->
  <path d="${chamferPath(stackX, footY, stackW, footH, 8)}" fill="#0A0F1A" stroke="#1E293B" stroke-width="1" />
  <text x="${stackX + 20}" y="${footY + 21}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.2">${escapeXml(config.identityBanner)}</text>
  <text x="${stackX + stackW - 20}" y="${footY + 21}" text-anchor="end" fill="${theme.secondary}" font-family="${FONT_MONO}" font-size="11" font-weight="700">${escapeXml(config.tagline)}</text>
</svg>
`;
}

function generateReadme(config) {
  const links = (config.footerLinks || [])
    .map((l) => `<a href="${escapeXml(l.url)}">${escapeXml(l.label)}</a>`)
    .join(" &nbsp;&middot;&nbsp; ");

  return `<div align="center">
  <img src="./profile.svg" alt="${escapeXml(config.username)} GitHub Profile" width="100%" />
  ${links ? `<br /><br />\n  <sub>${links}</sub>` : ""}
</div>
`;
}

function main() {
  const configPath = path.join(rootDir, "config.json");
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));

  const svg = generateSvg(config);
  const readme = generateReadme(config);

  fs.writeFileSync(path.join(rootDir, "profile.svg"), svg, "utf8");
  fs.writeFileSync(path.join(rootDir, "README.md"), readme, "utf8");

  console.log("Generated tactical Bento profile.svg and README.md successfully.");
}

main();
