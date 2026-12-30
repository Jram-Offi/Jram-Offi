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

function resolveImageDataUri(relPath) {
  if (!relPath) return null;
  const abs = path.resolve(rootDir, relPath);
  if (!fs.existsSync(abs)) return null;
  const ext = path.extname(abs).toLowerCase();
  const buf = fs.readFileSync(abs);
  const mime = detectImageMime(buf, ext);
  if (!mime) return null;
  return `data:${mime};base64,${buf.toString("base64")}`;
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
    const uri = resolveImageDataUri(rel);
    if (uri) return uri;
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
 * Generates 6-stage structured vector + morphing particle evolution for VISUAL.MAP:
 * </> -> >_ -> { } -> AI / NEURAL -> ∞ -> JRAM
 */
function buildVisualMapAnimation(cx, cy, vmY, vmH, leftX, leftW, primary, secondary, textWhite, muted) {
  const N = 96;

  // Particle swarm targets around each stage for background motion
  const s1 = samplePolylinePoints(
    [
      [-90, 0, -52, -32],
      [-90, 0, -52, 32],
      [-14, 40, 14, -40],
      [90, 0, 52, -32],
      [90, 0, 52, 32],
    ],
    N,
    3.5,
    101
  );
  const s2 = samplePolylinePoints(
    [
      [-56, -22, -20, 0],
      [-56, 22, -20, 0],
      [-2, 22, 54, 22],
      [-88, -50, 88, -50],
      [-88, 50, 88, 50],
    ],
    N,
    3.0,
    202
  );
  const s3 = samplePolylinePoints(
    [
      [-38, -46, -58, -32],
      [-58, -32, -58, -12],
      [-58, -12, -76, 0],
      [-76, 0, -58, 12],
      [-58, 12, -58, 32],
      [-58, 32, -38, 46],
      [38, -46, 58, -32],
      [58, -32, 58, -12],
      [58, -12, 76, 0],
      [76, 0, 58, 12],
      [58, 12, 58, 32],
      [58, 32, 38, 46],
    ],
    N,
    3.0,
    303
  );
  const inNodes = [[-74, -34], [-74, 0], [-74, 34]];
  const midNodes = [[0, -44], [0, -15], [0, 15], [0, 44]];
  const outNodes = [[74, -22], [74, 22]];
  const neuralSegs = [];
  for (const [ax, ay] of inNodes) for (const [bx, by] of midNodes) neuralSegs.push([ax, ay, bx, by]);
  for (const [ax, ay] of midNodes) for (const [bx, by] of outNodes) neuralSegs.push([ax, ay, bx, by]);
  const s4 = samplePolylinePoints(neuralSegs, N, 2.5, 404);

  const s5 = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * Math.PI * 2;
    const denom = 1 + Math.sin(t) * Math.sin(t);
    s5.push({
      x: (86 * Math.cos(t)) / denom,
      y: ((86 * Math.sin(t) * Math.cos(t)) / denom) * 1.25,
    });
  }
  const s6 = samplePolylinePoints(
    [
      [-92, -26, -64, -26],
      [-74, -26, -74, 18],
      [-74, 18, -92, 18],
      [-46, 26, -46, -26],
      [-46, -26, -20, -26],
      [-20, -26, -20, 0],
      [-20, 0, -46, 0],
      [-32, 0, -16, 26],
      [2, 26, 20, -26],
      [20, -26, 38, 26],
      [54, 26, 54, -26],
      [54, -26, 74, 4],
      [74, 4, 94, -26],
      [94, -26, 94, 26],
    ],
    N,
    2.5,
    606
  );

  const palette = [primary, "#38BDF8", secondary, textWhite];
  const cssRules = [];
  const circles = [];

  for (let i = 0; i < N; i++) {
    const p1 = s1[i], p2 = s2[i], p3 = s3[i], p4 = s4[i], p5 = s5[i], p6 = s6[i];
    cssRules.push(
      `@keyframes vm${i}{` +
        `0%,11%{transform:translate(${(cx + p1.x).toFixed(1)}px,${(cy + p1.y).toFixed(1)}px)}` +
        `17%,28%{transform:translate(${(cx + p2.x).toFixed(1)}px,${(cy + p2.y).toFixed(1)}px)}` +
        `33%,44%{transform:translate(${(cx + p3.x).toFixed(1)}px,${(cy + p3.y).toFixed(1)}px)}` +
        `50%,61%{transform:translate(${(cx + p4.x).toFixed(1)}px,${(cy + p4.y).toFixed(1)}px)}` +
        `67%,78%{transform:translate(${(cx + p5.x).toFixed(1)}px,${(cy + p5.y).toFixed(1)}px)}` +
        `83%,94%{transform:translate(${(cx + p6.x).toFixed(1)}px,${(cy + p6.y).toFixed(1)}px)}` +
        `100%{transform:translate(${(cx + p1.x).toFixed(1)}px,${(cy + p1.y).toFixed(1)}px)}}`
    );
    const r = (1.1 + (i % 3) * 0.35).toFixed(2);
    circles.push(
      `<circle cx="0" cy="0" r="${r}" fill="${palette[i % palette.length]}" fill-opacity="0.48" style="animation:vm${i} 18s ease-in-out infinite" />`
    );
  }

  // Stage visibility keyframes (crisp fade + slight scale pop)
  const stageCss = [
    `@keyframes vmS0{0%,11%{opacity:1;transform:scale(1)}15%,95%{opacity:0;transform:scale(0.9)}99%,100%{opacity:1;transform:scale(1)}}`,
    `@keyframes vmS1{0%,12%{opacity:0;transform:scale(0.9)}17%,28%{opacity:1;transform:scale(1)}32%,100%{opacity:0;transform:scale(0.9)}}`,
    `@keyframes vmS2{0%,29%{opacity:0;transform:scale(0.9)}33%,44%{opacity:1;transform:scale(1)}48%,100%{opacity:0;transform:scale(0.9)}}`,
    `@keyframes vmS3{0%,46%{opacity:0;transform:scale(0.9)}50%,61%{opacity:1;transform:scale(1)}65%,100%{opacity:0;transform:scale(0.9)}}`,
    `@keyframes vmS4{0%,62%{opacity:0;transform:scale(0.9)}67%,78%{opacity:1;transform:scale(1)}82%,100%{opacity:0;transform:scale(0.9)}}`,
    `@keyframes vmS5{0%,79%{opacity:0;transform:scale(0.9)}83%,94%{opacity:1;transform:scale(1)}98%,100%{opacity:0;transform:scale(0.9)}}`,
    `@keyframes dashRace{0%{stroke-dashoffset:100}100%{stroke-dashoffset:0}}`,
    `@keyframes pulseEdge{0%{stroke-dashoffset:45}100%{stroke-dashoffset:0}}`,
    `@keyframes termBlink{0%,49%{opacity:1}50%,100%{opacity:0.15}}`,
  ];

  // Crisp structured vector stages centered at (0, 0) inside <g transform="translate(cx, cy)">
  const stagesSvg = `
    <g transform="translate(${cx}, ${cy})">
      <!-- STAGE 1: </> -->
      <g style="transform-origin:0 0;animation:vmS0 18s ease-in-out infinite">
        <path d="M -52 -32 L -90 0 L -52 32" fill="none" stroke="${primary}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.32" />
        <path d="M -52 -32 L -90 0 L -52 32" fill="none" stroke="${primary}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <path d="M -14 40 L 14 -40" fill="none" stroke="${secondary}" stroke-width="6.5" stroke-linecap="round" stroke-opacity="0.3" />
        <path d="M -14 40 L 14 -40" fill="none" stroke="${secondary}" stroke-width="3" stroke-linecap="round" />
        <path d="M 52 -32 L 90 0 L 52 32" fill="none" stroke="${primary}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.32" />
        <path d="M 52 -32 L 90 0 L 52 32" fill="none" stroke="${primary}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <circle cx="-90" cy="0" r="3" fill="${textWhite}" />
        <circle cx="90" cy="0" r="3" fill="${textWhite}" />
      </g>

      <!-- STAGE 2: >_ -->
      <g style="transform-origin:0 0;animation:vmS1 18s ease-in-out infinite">
        <path d="M -78 -50 L 78 -50 L 88 -40 L 88 40 L 78 50 L -78 50 L -88 40 L -88 -40 Z" fill="#070C17" fill-opacity="0.82" stroke="${primary}" stroke-opacity="0.5" stroke-width="1.2" />
        <line x1="-88" y1="-32" x2="88" y2="-32" stroke="${primary}" stroke-opacity="0.28" stroke-width="1" />
        <circle cx="-74" cy="-41" r="2.2" fill="${secondary}" />
        <circle cx="-64" cy="-41" r="2.2" fill="${primary}" />
        <text x="74" y="-38" text-anchor="end" fill="${muted}" font-family="${FONT_MONO}" font-size="8.5">SH // ZSH</text>
        <path d="M -52 -16 L -18 6 L -52 28" fill="none" stroke="${primary}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.3" />
        <path d="M -52 -16 L -18 6 L -52 28" fill="none" stroke="${primary}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" />
        <line x1="-2" y1="26" x2="54" y2="26" stroke="${secondary}" stroke-width="5" stroke-linecap="round" style="animation:termBlink 0.9s steps(2,start) infinite" />
      </g>

      <!-- STAGE 3: { } -->
      <g style="transform-origin:0 0;animation:vmS2 18s ease-in-out infinite">
        <path d="M -38 -46 C -60 -46 -56 -14 -76 0 C -56 14 -60 46 -38 46" fill="none" stroke="${primary}" stroke-width="7" stroke-linecap="round" stroke-opacity="0.28" />
        <path d="M -38 -46 C -60 -46 -56 -14 -76 0 C -56 14 -60 46 -38 46" fill="none" stroke="${primary}" stroke-width="3" stroke-linecap="round" />
        <path d="M 38 -46 C 60 -46 56 -14 76 0 C 56 14 60 46 38 46" fill="none" stroke="${primary}" stroke-width="7" stroke-linecap="round" stroke-opacity="0.28" />
        <path d="M 38 -46 C 60 -46 56 -14 76 0 C 56 14 60 46 38 46" fill="none" stroke="${primary}" stroke-width="3" stroke-linecap="round" />
        <path d="M 0 -22 L 22 0 L 0 22 L -22 0 Z" fill="#0A1222" stroke="${secondary}" stroke-width="1.8" />
        <circle cx="0" cy="0" r="4.5" fill="${secondary}" />
        <line x1="-40" y1="0" x2="-26" y2="0" stroke="${primary}" stroke-opacity="0.5" stroke-dasharray="2 3" />
        <line x1="26" y1="0" x2="40" y2="0" stroke="${primary}" stroke-opacity="0.5" stroke-dasharray="2 3" />
      </g>

      <!-- STAGE 4: AI / NEURAL -->
      <g style="transform-origin:0 0;animation:vmS3 18s ease-in-out infinite">
        ${neuralSegs
          .map(
            ([x1, y1, x2, y2], idx) =>
              `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${primary}" stroke-opacity="0.35" stroke-width="1.15" />` +
              (idx % 3 === 0
                ? `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${secondary}" stroke-width="1.4" stroke-dasharray="9 36" style="animation:pulseEdge 1.6s linear infinite" />`
                : "")
          )
          .join("\n        ")}
        ${[...inNodes, ...midNodes, ...outNodes]
          .map(([nx, ny], idx) => {
            const col = idx >= 7 ? secondary : primary;
            return `<circle cx="${nx}" cy="${ny}" r="6.5" fill="#080B12" stroke="${col}" stroke-width="1.8" /><circle cx="${nx}" cy="${ny}" r="2.4" fill="${textWhite}" />`;
          })
          .join("\n        ")}
      </g>

      <!-- STAGE 5: ∞ -->
      <g style="transform-origin:0 0;animation:vmS4 18s ease-in-out infinite">
        <path d="M 0 0 C 28 -44 86 -44 86 0 C 86 44 28 44 0 0 C -28 -44 -86 -44 -86 0 C -86 44 -28 44 0 0 Z" fill="none" stroke="${primary}" stroke-opacity="0.28" stroke-width="8" stroke-linecap="round" />
        <path d="M 0 0 C 28 -44 86 -44 86 0 C 86 44 28 44 0 0 C -28 -44 -86 -44 -86 0 C -86 44 -28 44 0 0 Z" fill="none" stroke="${primary}" stroke-width="2.4" />
        <path d="M 0 0 C 28 -44 86 -44 86 0 C 86 44 28 44 0 0 C -28 -44 -86 -44 -86 0 C -86 44 -28 44 0 0 Z" fill="none" stroke="${secondary}" stroke-width="3.2" stroke-linecap="round" pathLength="100" stroke-dasharray="22 78" style="animation:dashRace 2.2s linear infinite" />
        <circle cx="0" cy="0" r="4" fill="${textWhite}" />
      </g>

      <!-- STAGE 6: JRAM -->
      <g style="transform-origin:0 0;animation:vmS5 18s ease-in-out infinite">
        <path d="M -98 -40 L -86 -40 M -98 -40 L -98 -28 M 98 -40 L 86 -40 M 98 -40 L 98 -28 M -98 40 L -86 40 M -98 40 L -98 28 M 98 40 L 86 40 M 98 40 L 98 28" fill="none" stroke="${primary}" stroke-opacity="0.6" stroke-width="1.4" />
        <!-- J -->
        <path d="M -88 -24 L -62 -24 M -71 -24 L -71 14 C -71 23 -83 25 -90 16" fill="none" stroke="${secondary}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.32" />
        <path d="M -88 -24 L -62 -24 M -71 -24 L -71 14 C -71 23 -83 25 -90 16" fill="none" stroke="${secondary}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <!-- R -->
        <path d="M -46 24 L -46 -24 L -24 -24 C -14 -24 -14 -2 -24 -2 L -46 -2 M -30 -2 L -16 24" fill="none" stroke="${textWhite}" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.22" />
        <path d="M -46 24 L -46 -24 L -24 -24 C -14 -24 -14 -2 -24 -2 L -46 -2 M -30 -2 L -16 24" fill="none" stroke="${textWhite}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />
        <!-- A -->
        <path d="M 0 24 L 18 -24 L 36 24 M 6 9 L 30 9" fill="none" stroke="${primary}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.32" />
        <path d="M 0 24 L 18 -24 L 36 24 M 6 9 L 30 9" fill="none" stroke="${primary}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
        <!-- M -->
        <path d="M 52 24 L 52 -24 L 72 4 L 92 -24 L 92 24" fill="none" stroke="${secondary}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.32" />
        <path d="M 52 24 L 52 -24 L 72 4 L 92 -24 L 92 24" fill="none" stroke="${secondary}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
      </g>
    </g>
  `;

  // Stage labels & synchronized 6-node timeline pills at bottom of VISUAL.MAP
  const stageMeta = [
    { short: "</>", full: "[01/06] CODE // </>" },
    { short: ">_", full: "[02/06] CLI // >_" },
    { short: "{ }", full: "[03/06] ARCH // { }" },
    { short: "AI", full: "[04/06] AI // NEURAL" },
    { short: "∞", full: "[05/06] SCALE // ∞" },
    { short: "JRAM", full: "[06/06] LEAD // JRAM" },
  ];

  const labelRules = [];
  const labelNodes = [];
  const stepNodes = [];
  const stepBarY = vmY + vmH - 22;
  const stepStartX = leftX + 34;
  const stepEndX = leftX + leftW - 34;
  const stepSpan = (stepEndX - stepStartX) / (stageMeta.length - 1);

  stageMeta.forEach((meta, idx) => {
    const start = idx * 16.66;
    const holdEnd = start + 11.0;
    const fadeOut = start + 14.5;
    if (idx === 0) {
      labelRules.push(`@keyframes vml0{0%,11%{opacity:1}15%,95%{opacity:0}99%,100%{opacity:1}}`);
    } else {
      labelRules.push(
        `@keyframes vml${idx}{0%,${Math.max(0, start - 2).toFixed(1)}%{opacity:0}` +
          `${start.toFixed(1)}%,${holdEnd.toFixed(1)}%{opacity:1}` +
          `${fadeOut.toFixed(1)}%,100%{opacity:0}}`
      );
    }

    labelNodes.push(
      `<text x="${cx}" y="${vmY + vmH - 48}" text-anchor="middle" fill="${idx >= 3 ? secondary : primary}" font-family="${FONT_MONO}" font-size="11" font-weight="700" letter-spacing="1.2" style="animation:vml${idx} 18s linear infinite">${escapeXml(meta.full)}</text>`
    );

    const sx = +(stepStartX + idx * stepSpan).toFixed(1);
    const activeCol = idx >= 3 ? secondary : primary;
    stepNodes.push(`
      <circle cx="${sx}" cy="${stepBarY}" r="3.5" fill="#0C1324" stroke="${muted}" stroke-opacity="0.45" stroke-width="1" />
      <circle cx="${sx}" cy="${stepBarY}" r="4.5" fill="${activeCol}" style="animation:vml${idx} 18s linear infinite" />
      <text x="${sx}" y="${stepBarY + 13}" text-anchor="middle" fill="${muted}" font-family="${FONT_MONO}" font-size="8.5">${escapeXml(meta.short)}</text>
      <text x="${sx}" y="${stepBarY + 13}" text-anchor="middle" fill="${activeCol}" font-family="${FONT_MONO}" font-size="8.5" font-weight="700" style="animation:vml${idx} 18s linear infinite">${escapeXml(meta.short)}</text>
    `);
  });

  const timelineTrack = `
    <line x1="${stepStartX}" y1="${stepBarY}" x2="${stepEndX}" y2="${stepBarY}" stroke="#1E293B" stroke-width="1.5" />
    ${stepNodes.join("")}
  `;

  return {
    css: [...cssRules, ...stageCss, ...labelRules].join("\n      "),
    svg: `${circles.join("\n    ")}\n    ${stagesSvg}\n    ${labelNodes.join("\n    ")}\n    ${timelineTrack}`,
  };
}

/**
 * Generates a professional 3-pass biometric reveal & auto-hiding laser scanner for PROFILE.IMG.
 */
function buildPortraitScannerCss(boxX, boxY, boxW, boxH) {
  const cx = +(boxX + boxW / 2).toFixed(1);
  const cy = +(boxY + boxH / 2).toFixed(1);
  const startY = boxY - 11; // Laser line aligns exact with top edge boxY
  const endY = boxY + boxH - 11;
  const endLockY = boxY + boxH - 78;

  return `
      @keyframes revealCurtain {
        0%, 3% { transform: translateY(0px); opacity: 1; }
        32% { transform: translateY(${boxH}px); opacity: 1; }
        35%, 100% { transform: translateY(${boxH}px); opacity: 0; }
      }
      @keyframes portraitFocus {
        0% { transform: scale(1.045); opacity: 0.72; }
        34%, 100% { transform: scale(1); opacity: 1; }
      }
      @keyframes scanThreePass {
        0% { transform: translateY(${startY}px); opacity: 0; }
        3% { transform: translateY(${startY}px); opacity: 1; }
        32% { transform: translateY(${endY}px); opacity: 1; }
        58% { transform: translateY(${startY}px); opacity: 1; }
        84% { transform: translateY(${endLockY}px); opacity: 1; }
        100% { transform: translateY(${endLockY + 26}px); opacity: 0; }
      }
      @keyframes reticleGuide {
        0%, 4% { opacity: 0; }
        12%, 78% { opacity: 0.75; }
        100% { opacity: 0; }
      }
      .reveal-curtain { animation: revealCurtain 7.2s cubic-bezier(0.4, 0, 0.2, 1) 1 forwards; }
      .portrait-focus { transform-origin: ${cx}px ${cy}px; animation: portraitFocus 7.2s cubic-bezier(0.22, 1, 0.36, 1) 1 forwards; }
      .scan-bar { animation: scanThreePass 7.2s ease-in-out 1 forwards; }
      .reticle-guide { animation: reticleGuide 7.2s ease-in-out 1 forwards; }
  `;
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
  const vmCenterY = vmY + vmH / 2 - 18;
  const visualMapAnim = buildVisualMapAnimation(
    vmCenterX,
    vmCenterY,
    vmY,
    vmH,
    leftX,
    leftW,
    theme.primary,
    theme.secondary,
    theme.text,
    theme.muted
  );

  // [01] PROFILE.IMG professional 3-pass reveal + auto-hide scanner
  const avatarDataUri = resolveAvatarDataUri(config.avatarPath);
  const profileScannerCss = buildPortraitScannerCss(pBoxX, pBoxY, pBoxW, pBoxH);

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

    <linearGradient id="curtainTopGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${theme.primary}" stop-opacity="0.32" />
      <stop offset="100%" stop-color="#060A14" stop-opacity="0" />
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
      ${profileScannerCss}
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

  <!-- [01] PROFILE.IMG — Professional 3-Pass Biometric Scan Reveal -->
  <path d="${chamferPath(leftX, row1Y, leftW, pCardH, 14)}" fill="${theme.cardBgAlt}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <g clip-path="url(#portraitClip)">
    <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="#060A14" />
    <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="url(#pixelGrid)" />
    <!-- Crisp HD portrait with subtle optical settle -->
    ${avatarDataUri ? `<image href="${avatarDataUri}" x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" preserveAspectRatio="xMidYMin slice" class="portrait-focus" />` : ""}
    <!-- Sliding reveal curtain synchronized with Scan Pass 1 -->
    <g class="reveal-curtain">
      <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="#060A14" />
      <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="${pBoxH}" fill="url(#pixelGrid)" />
      <rect x="${pBoxX}" y="${pBoxY}" width="${pBoxW}" height="28" fill="url(#curtainTopGrad)" />
    </g>
    <!-- Subtle calibration reticle active only during 3 scan passes -->
    <g class="reticle-guide" stroke="${theme.primary}" stroke-opacity="0.45" stroke-width="1">
      <line x1="${pBoxX + 18}" y1="${pBoxY + pBoxH / 2}" x2="${pBoxX + 34}" y2="${pBoxY + pBoxH / 2}" />
      <line x1="${pBoxX + pBoxW - 34}" y1="${pBoxY + pBoxH / 2}" x2="${pBoxX + pBoxW - 18}" y2="${pBoxY + pBoxH / 2}" />
      <circle cx="${pBoxX + pBoxW * 0.43}" cy="${pBoxY + pBoxH * 0.27}" r="42" fill="none" stroke-dasharray="4 6" />
    </g>
    <!-- 3-pass scanner beam that fades smoothly out after Pass 3 -->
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

  <!-- [02] VISUAL.MAP — Structured 6-Stage Evolution -->
  <path d="${chamferPath(leftX, vmY, leftW, vmH, 14)}" fill="${theme.cardBgAlt}" stroke="url(#cardEdge)" stroke-width="1.1" />
  <clipPath id="vmClip"><path d="${chamferPath(leftX + 2, vmY + 2, leftW - 4, vmH - 4, 12)}" /></clipPath>
  <g clip-path="url(#vmClip)">
    <rect x="${leftX}" y="${vmY}" width="${leftW}" height="${vmH}" fill="url(#pixelGrid)" opacity="0.65" />
    <circle cx="${vmCenterX}" cy="${vmCenterY}" r="88" fill="none" stroke="${theme.primary}" stroke-opacity="0.14" stroke-width="1" stroke-dasharray="6 6" class="ring-cw" />
    <circle cx="${vmCenterX}" cy="${vmCenterY}" r="64" fill="none" stroke="${theme.secondary}" stroke-opacity="0.16" stroke-width="1" stroke-dasharray="3 9" class="ring-ccw" />
    <line x1="${leftX + 18}" y1="${vmCenterY}" x2="${leftX + leftW - 18}" y2="${vmCenterY}" stroke="${theme.primary}" stroke-opacity="0.08" stroke-width="1" />
    <line x1="${vmCenterX}" y1="${vmY + 42}" x2="${vmCenterX}" y2="${vmY + vmH - 68}" stroke="${theme.primary}" stroke-opacity="0.08" stroke-width="1" />
    ${visualMapAnim.svg}
  </g>
  <text x="${leftX + 18}" y="${vmY + 24}" fill="${theme.muted}" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.2">VISUAL.MAP</text>
  <text x="${leftX + leftW - 18}" y="${vmY + 24}" text-anchor="end" fill="${theme.primary}" font-family="${FONT_MONO}" font-size="10" font-weight="700">[MORPH.6X]</text>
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
