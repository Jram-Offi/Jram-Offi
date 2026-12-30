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

function cornerBrackets(x, y, w, h, len = 16, color = "#22d3ee") {
  const x2 = x + w;
  const y2 = y + h;
  return [
    `<path d="M ${x} ${y + len} L ${x} ${y} L ${x + len} ${y}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" />`,
    `<path d="M ${x2 - len} ${y} L ${x2} ${y} L ${x2} ${y + len}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" />`,
    `<path d="M ${x} ${y2 - len} L ${x} ${y2} L ${x + len} ${y2}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" />`,
    `<path d="M ${x2 - len} ${y2} L ${x2} ${y2} L ${x2} ${y2 - len}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="square" />`,
  ].join("\n    ");
}

function renderDottedRows(rows, { xKey, xValue, startY, rowGap = 22, lineGap = 17, maxValChars = 54 }) {
  const elements = [];
  let y = startY;

  for (const item of rows) {
    const key = String(item.key ?? "");
    const valueLines = wrapText(item.value ?? "", maxValChars);
    const estKeyWidth = Math.max(24, key.length * 7.6);
    const dotStart = Math.min(xValue - 14, xKey + estKeyWidth + 10);
    const dotEnd = xValue - 10;

    elements.push(
      `<text x="${xKey}" y="${y}" fill="#60a5fa" font-family="${FONT_MONO}" font-size="12.5" font-weight="500">${escapeXml(key)}</text>`
    );

    if (dotEnd > dotStart + 6) {
      elements.push(
        `<line x1="${dotStart.toFixed(1)}" y1="${y - 4}" x2="${dotEnd.toFixed(1)}" y2="${y - 4}" stroke="#475569" stroke-width="1.4" stroke-dasharray="1.2 5.5" stroke-linecap="round" />`
      );
    }

    valueLines.forEach((line, idx) => {
      const ly = y + idx * lineGap;
      elements.push(
        `<text x="${xValue}" y="${ly}" fill="#e2e8f0" font-family="${FONT_MONO}" font-size="12.5">${escapeXml(line)}</text>`
      );
    });

    y += Math.max(rowGap, valueLines.length * lineGap + 6);
  }

  return { svg: elements.join("\n    "), endY: y };
}

function renderCodeParticleCloud(cx, cy) {
  // Deterministic PRNG so regenerated SVGs remain clean and stable across runs.
  let seed = 42197;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const segments = [
    // "<" chevron
    [-92, 0, -44, -38],
    [-92, 0, -44, 38],
    // "/" slash
    [-18, 52, 18, -52],
    // ">" chevron
    [92, 0, 44, -38],
    [92, 0, 44, 38],
  ];

  const palette = ["#a855f7", "#c084fc", "#e879f9", "#f472b6", "#38bdf8", "#818cf8"];
  const dots = [];

  for (const [x1, y1, x2, y2] of segments) {
    const steps = 68;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const bx = x1 + (x2 - x1) * t;
      const by = y1 + (y2 - y1) * t;
      const count = 3;
      for (let k = 0; k < count; k++) {
        const px = cx + bx + (rand() - 0.5) * 18;
        const py = cy + by + (rand() - 0.5) * 18;
        const r = (1.1 + rand() * 1.8).toFixed(2);
        const color = palette[Math.floor(rand() * palette.length)];
        const group = Math.floor(rand() * 3) + 1;
        dots.push(
          `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${r}" fill="${color}" class="spark-${group}" />`
        );
      }
    }
  }

  return dots.join("\n    ");
}

function renderSocialIcon(kind, cx, cy) {
  if (kind === "github") {
    return `<circle cx="${cx}" cy="${cy}" r="11" fill="#1e293b" stroke="#6366f1" stroke-width="1.2" />
    <path d="M ${cx} ${cy - 5} C ${cx - 3.2} ${cy - 5} ${cx - 5.5} ${cy - 2.6} ${cx - 5.5} ${cy + 0.5} C ${cx - 5.5} ${cy + 3} ${cx - 3.9} ${cy + 5.1} ${cx - 1.7} ${cy + 5.8} C ${cx - 1.4} ${cy + 5.9} ${cx - 1.3} ${cy + 5.7} ${cx - 1.3} ${cy + 5.5} L ${cx - 1.3} ${cy + 4.4} C ${cx - 2.9} ${cy + 4.7} ${cx - 3.2} ${cy + 3.7} ${cx - 3.2} ${cy + 3.7} C ${cx - 3.5} ${cy + 3.1} ${cx - 3.9} ${cy + 2.9} ${cx - 3.9} ${cy + 2.9} C ${cx - 4.4} ${cy + 2.5} ${cx - 3.8} ${cy + 2.5} ${cx - 3.8} ${cy + 2.5} C ${cx - 3.2} ${cy + 2.6} ${cx - 2.9} ${cy + 3.2} ${cx - 2.9} ${cy + 3.2} C ${cx - 2.4} ${cy + 4.1} ${cx - 1.5} ${cy + 3.8} ${cx - 1.2} ${cy + 3.7} C ${cx - 1.1} ${cy + 3.3} ${cx - 1} ${cy + 3.1} ${cx - 0.8} ${cy + 2.9} C ${cx - 2.1} ${cy + 2.8} ${cx - 3.4} ${cy + 2.3} ${cx - 3.4} ${cy + 0.1} C ${cx - 3.4} ${cy - 0.5} ${cx - 3.2} ${cy - 1} ${cx - 2.8} ${cy - 1.4} C ${cx - 2.9} ${cy - 1.6} ${cx - 3.1} ${cy - 2.2} ${cx - 2.7} ${cy - 3} C ${cx - 2.7} ${cy - 3} ${cx - 2.2} ${cy - 3.2} ${cx - 1.2} ${cy - 2.5} C ${cx - 0.8} ${cy - 2.6} ${cx - 0.4} ${cy - 2.7} ${cx} ${cy - 2.7} C ${cx + 0.4} ${cy - 2.7} ${cx + 0.8} ${cy - 2.6} ${cx + 1.2} ${cy - 2.5} C ${cx + 2.2} ${cy - 3.2} ${cx + 2.7} ${cy - 3} ${cx + 2.7} ${cy - 3} C ${cx + 3.1} ${cy - 2.2} ${cx + 2.9} ${cy - 1.6} ${cx + 2.8} ${cy - 1.4} C ${cx + 3.2} ${cy - 1} ${cx + 3.4} ${cy - 0.5} ${cx + 3.4} ${cy + 0.1} C ${cx + 3.4} ${cy + 2.3} ${cx + 2.1} ${cy + 2.8} ${cx + 0.8} ${cy + 2.9} C ${cx + 1} ${cy + 3.1} ${cx + 1.2} ${cy + 3.5} ${cx + 1.2} ${cy + 4.1} L ${cx + 1.2} ${cy + 5.5} C ${cx + 1.2} ${cy + 5.7} ${cx + 1.4} ${cy + 5.9} ${cx + 1.7} ${cy + 5.8} C ${cx + 3.9} ${cy + 5.1} ${cx + 5.5} ${cy + 3} ${cx + 5.5} ${cy + 0.5} C ${cx + 5.5} ${cy - 2.6} ${cx + 3.2} ${cy - 5} ${cx} ${cy - 5} Z" fill="#e2e8f0" />`;
  }
  if (kind === "instagram") {
    return `<rect x="${cx - 10}" y="${cy - 10}" width="20" height="20" rx="6" fill="none" stroke="#ec4899" stroke-width="1.6" />
    <circle cx="${cx}" cy="${cy}" r="4.2" fill="none" stroke="#a855f7" stroke-width="1.5" />
    <circle cx="${cx + 5.2}" cy="${cy - 5.2}" r="1.2" fill="#f472b6" />`;
  }
  return `<circle cx="${cx}" cy="${cy}" r="10" fill="none" stroke="#38bdf8" stroke-width="1.5" />
  <ellipse cx="${cx}" cy="${cy}" rx="4.5" ry="10" fill="none" stroke="#38bdf8" stroke-width="1.1" />
  <line x1="${cx - 10}" y1="${cy}" x2="${cx + 10}" y2="${cy}" stroke="#38bdf8" stroke-width="1.1" />`;
}

function buildMarqueeRow(items, y, minWidth = 960) {
  const pillHeight = 38;
  const pillGap = 14;
  const expanded = [];
  let baseWidth = 0;

  // Repeat sequence until one full cycle is wider than the visible viewport.
  while (baseWidth < minWidth) {
    for (const item of items) {
      const name = String(item.name ?? "");
      const badge = String(item.badge ?? name.slice(0, 2).toUpperCase());
      const badgeW = Math.max(26, badge.length * 7.5 + 10);
      const pillW = Math.round(18 + badgeW + 10 + name.length * 7.8 + 18);
      expanded.push({ ...item, name, badge, badgeW, pillW });
      baseWidth += pillW + pillGap;
    }
    if (items.length === 0) break;
  }

  const renderSequence = (offsetX) => {
    let cursorX = offsetX;
    const chunks = [];
    for (const item of expanded) {
      const accent = item.accent || "#38bdf8";
      const borderStroke = item.highlight ? accent : "rgba(148, 163, 184, 0.25)";
      const fillBg = item.highlight ? "#111936" : "#0b1229";
      const badgeTextColor = item.highlight ? "#090d1a" : "#e2e8f0";
      const badgeFill = item.highlight ? accent : "rgba(56, 189, 248, 0.14)";

      chunks.push(`
      <g transform="translate(${cursorX}, ${y})">
        <rect x="0" y="0" width="${item.pillW}" height="${pillHeight}" rx="19" fill="${fillBg}" stroke="${borderStroke}" stroke-width="1.2" />
        <rect x="10" y="8" width="${item.badgeW}" height="22" rx="6" fill="${badgeFill}" stroke="${accent}" stroke-opacity="0.55" stroke-width="0.8" />
        <text x="${10 + item.badgeW / 2}" y="23" text-anchor="middle" fill="${badgeTextColor}" font-family="${FONT_MONO}" font-size="10.5" font-weight="700">${escapeXml(item.badge)}</text>
        <text x="${10 + item.badgeW + 10}" y="23.5" fill="#e2e8f0" font-family="${FONT_SANS}" font-size="13" font-weight="600">${escapeXml(item.name)}</text>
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
  const outerMargin = 16;
  const winX = outerMargin;
  const winY = outerMargin;
  const winW = 1008;
  const headerH = 48;

  const leftX = 40;
  const leftW = 332;
  const rightX = 396;
  const rightW = 604;
  const topY = winY + headerH + 22; // 86

  // Right column: SYSTEM.INFO + groups + social pills + highlights
  let ry = topY + 14;
  const sysLabelY = ry;
  ry += 16;
  const badgeY = ry;
  ry += 48;

  const groupSvgs = [];
  const groups = config.systemInfoGroups || [];
  groups.forEach((group, idx) => {
    const res = renderDottedRows(group, {
      xKey: rightX,
      xValue: rightX + 146,
      startY: ry,
      rowGap: 21,
      lineGap: 16,
      maxValChars: 56,
    });
    groupSvgs.push(res.svg);
    ry = res.endY + (idx < groups.length - 1 ? 10 : 8);
  });

  // Social pills
  const socialSvgs = [];
  for (const btn of config.socialButtons || []) {
    socialSvgs.push(`
      <g>
        <rect x="${rightX}" y="${ry}" width="${rightW}" height="38" rx="19" fill="url(#pillGrad)" stroke="url(#pillBorder)" stroke-width="1.1" />
        ${renderSocialIcon(btn.icon, rightX + 24, ry + 19)}
        <text x="${rightX + 46}" y="${ry + 23.5}" fill="#e2e8f0" font-family="${FONT_MONO}" font-size="13">${escapeXml(btn.label)}</text>
        <rect x="${rightX + rightW - 88}" y="${ry + 8}" width="74" height="22" rx="11" fill="rgba(56, 189, 248, 0.08)" stroke="rgba(148, 163, 184, 0.25)" stroke-width="0.9" />
        <text x="${rightX + rightW - 51}" y="${ry + 22.5}" text-anchor="middle" fill="#cbd5e1" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1">${escapeXml(btn.actionText || "OPEN")}</text>
      </g>`);
    ry += 48;
  }

  // Highlights / Certified section
  ry += 8;
  const certTitleY = ry;
  ry += 20;
  const certLines = [];
  for (const line of config.highlights || []) {
    certLines.push(
      `<text x="${rightX}" y="${ry}" fill="#38bdf8" font-family="${FONT_MONO}" font-size="12.5" font-weight="700">&gt;</text>
       <text x="${rightX + 16}" y="${ry}" fill="#cbd5e1" font-family="${FONT_MONO}" font-size="12.5">${escapeXml(line)}</text>`
    );
    ry += 21;
  }
  const cursorY = ry + 2;
  ry += 22;

  // Left column: PROFILE.IMG + VISUAL.MAP (aligned to bottom of right column)
  const profileImgH = 380;
  const visualGap = 18;
  const visualMapY = topY + profileImgH + visualGap;
  const topBottomY = Math.max(ry, visualMapY + 250);
  const visualMapH = topBottomY - visualMapY;

  // Avatar inside PROFILE.IMG
  const avatarDataUri = resolveAvatarDataUri(config.avatarPath);
  const avatarInner = avatarDataUri
    ? `<image href="${avatarDataUri}" x="${leftX + 10}" y="${topY + 10}" width="${leftW - 20}" height="${profileImgH - 20}" preserveAspectRatio="xMidYMin slice" clip-path="url(#avatarClip)" />`
    : `<g clip-path="url(#avatarClip)">
        <rect x="${leftX + 10}" y="${topY + 10}" width="${leftW - 20}" height="${profileImgH - 20}" fill="url(#avatarFallbackGrad)" />
        <g opacity="0.16" stroke="#38bdf8" stroke-width="0.7">
          <line x1="${leftX + 10}" y1="${topY + 80}" x2="${leftX + leftW - 10}" y2="${topY + 80}" />
          <line x1="${leftX + 10}" y1="${topY + 160}" x2="${leftX + leftW - 10}" y2="${topY + 160}" />
          <line x1="${leftX + 10}" y1="${topY + 240}" x2="${leftX + leftW - 10}" y2="${topY + 240}" />
          <line x1="${leftX + 114}" y1="${topY + 10}" x2="${leftX + 114}" y2="${topY + profileImgH - 10}" />
          <line x1="${leftX + 218}" y1="${topY + 10}" x2="${leftX + 218}" y2="${topY + profileImgH - 10}" />
        </g>
        <circle cx="${leftX + leftW / 2}" cy="${topY + 170}" r="76" fill="none" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="1.5" stroke-dasharray="6 4" />
        <circle cx="${leftX + leftW / 2}" cy="${topY + 170}" r="58" fill="rgba(15, 23, 42, 0.78)" stroke="#a855f7" stroke-opacity="0.75" stroke-width="1.8" />
        <text x="${leftX + leftW / 2}" y="${topY + 183}" text-anchor="middle" fill="#e2e8f0" font-family="${FONT_MONO}" font-size="36" font-weight="700" letter-spacing="3">${escapeXml(config.profile?.initials || "DEV")}</text>
        <text x="${leftX + leftW / 2}" y="${topY + 266}" text-anchor="middle" fill="#64748b" font-family="${FONT_MONO}" font-size="10.5">add assets/avatar.jpg</text>
      </g>`;

  // Middle Section: ABOUT.ME & PROFILE.DATA
  const midY = topBottomY + 26;
  const midX = 40;
  const midW = 960;
  const bioLines = wrapText(config.about?.bio || "", 52);

  let aboutCursorY = midY + 56;
  const bioSvg = bioLines.map((line, i) => {
    const y = aboutCursorY + i * 19;
    return `<text x="${midX + 28}" y="${y}" fill="#e2e8f0" font-family="${FONT_MONO}" font-size="12.5">${escapeXml(line)}</text>`;
  });
  aboutCursorY += bioLines.length * 19 + 22;

  const principlesTitleY = aboutCursorY;
  aboutCursorY += 22;
  const principlesSvg = [];
  for (const p of config.about?.principles || []) {
    const pLines = wrapText(p, 49);
    pLines.forEach((line, idx) => {
      if (idx === 0) {
        principlesSvg.push(
          `<text x="${midX + 28}" y="${aboutCursorY}" fill="#38bdf8" font-family="${FONT_MONO}" font-size="12.5" font-weight="700">&gt;</text>`
        );
      }
      principlesSvg.push(
        `<text x="${midX + 44}" y="${aboutCursorY}" fill="#cbd5e1" font-family="${FONT_MONO}" font-size="12.5">${escapeXml(line)}</text>`
      );
      aboutCursorY += 19;
    });
    aboutCursorY += 3;
  }

  const profileDataRes = renderDottedRows(config.profileData || [], {
    xKey: midX + 510,
    xValue: midX + 610,
    startY: midY + 56,
    rowGap: 24,
    lineGap: 17,
    maxValChars: 38,
  });

  const midH = Math.max(220, Math.max(aboutCursorY, profileDataRes.endY) - midY + 18);

  // Bottom Section: STACK.STREAM
  const stackY = midY + midH + 22;
  const stackH = 166;
  const streamInnerX = midX + 18;
  const streamInnerW = midW - 36;
  const row1 = buildMarqueeRow(config.stackStream?.row1 || [], stackY + 52, streamInnerW);
  const row2 = buildMarqueeRow(config.stackStream?.row2 || [], stackY + 102, streamInnerW);

  const winH = stackY + stackH + 28 - winY;
  const totalH = winY + winH + outerMargin;
  const totalW = 1040;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${totalW}" height="${totalH}" viewBox="0 0 ${totalW} ${totalH}" fill="none">
  <defs>
    <linearGradient id="winBorder" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.9" />
      <stop offset="45%" stop-color="#3b82f6" stop-opacity="0.8" />
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0.95" />
    </linearGradient>

    <linearGradient id="cardBorder" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.6" />
      <stop offset="50%" stop-color="#6366f1" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0.65" />
    </linearGradient>

    <linearGradient id="winBg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#050816" />
      <stop offset="50%" stop-color="#0a1026" />
      <stop offset="100%" stop-color="#09071d" />
    </linearGradient>

    <radialGradient id="glowLeft" cx="20%" cy="22%" r="48%">
      <stop offset="0%" stop-color="#0ea5e9" stop-opacity="0.16" />
      <stop offset="100%" stop-color="#0ea5e9" stop-opacity="0" />
    </radialGradient>

    <radialGradient id="glowRight" cx="84%" cy="52%" r="50%">
      <stop offset="0%" stop-color="#8b5cf6" stop-opacity="0.18" />
      <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0" />
    </radialGradient>

    <linearGradient id="handleGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#7c3aed" />
      <stop offset="100%" stop-color="#6366f1" />
    </linearGradient>

    <linearGradient id="pillGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#0f172a" stop-opacity="0.95" />
      <stop offset="100%" stop-color="#141836" stop-opacity="0.95" />
    </linearGradient>

    <linearGradient id="pillBorder" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.45" />
      <stop offset="100%" stop-color="#a855f7" stop-opacity="0.5" />
    </linearGradient>

    <linearGradient id="scrimGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#050816" stop-opacity="0" />
      <stop offset="65%" stop-color="#050816" stop-opacity="0.15" />
      <stop offset="100%" stop-color="#050816" stop-opacity="0.92" />
    </linearGradient>

    <linearGradient id="avatarFallbackGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#0b132b" />
      <stop offset="100%" stop-color="#151030" />
    </linearGradient>

    <linearGradient id="fadeLeft" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#070b1e" stop-opacity="1" />
      <stop offset="100%" stop-color="#070b1e" stop-opacity="0" />
    </linearGradient>

    <linearGradient id="fadeRight" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#070b1e" stop-opacity="0" />
      <stop offset="100%" stop-color="#070b1e" stop-opacity="1" />
    </linearGradient>

    <filter id="outerGlow" x="-4%" y="-4%" width="108%" height="108%">
      <feDropShadow dx="0" dy="0" stdDeviation="6" flood-color="#38bdf8" flood-opacity="0.22" />
    </filter>

    <clipPath id="avatarClip">
      <rect x="${leftX + 10}" y="${topY + 10}" width="${leftW - 20}" height="${profileImgH - 20}" rx="10" />
    </clipPath>

    <clipPath id="streamClip">
      <rect x="${streamInnerX}" y="${stackY + 46}" width="${streamInnerW}" height="104" rx="8" />
    </clipPath>

    <style><![CDATA[
      @keyframes cursorBlink {
        0%, 49% { opacity: 1; }
        50%, 100% { opacity: 0; }
      }
      @keyframes marqueeLeft {
        0% { transform: translateX(0px); }
        100% { transform: translateX(-${row1.baseWidth}px); }
      }
      @keyframes marqueeRight {
        0% { transform: translateX(-${row2.baseWidth}px); }
        100% { transform: translateX(0px); }
      }
      @keyframes twinkleA {
        0%, 100% { opacity: 0.95; }
        50% { opacity: 0.35; }
      }
      @keyframes twinkleB {
        0%, 100% { opacity: 0.45; }
        50% { opacity: 1; }
      }
      .cursor-blink { animation: cursorBlink 1.1s steps(2, start) infinite; }
      .marquee-left { animation: marqueeLeft 26s linear infinite; }
      .marquee-right { animation: marqueeRight 30s linear infinite; }
      .spark-1 { animation: twinkleA 2.8s ease-in-out infinite; }
      .spark-2 { animation: twinkleB 3.4s ease-in-out infinite; }
      .spark-3 { opacity: 0.85; }
    ]]></style>
  </defs>

  <!-- Outer Window -->
  <g filter="url(#outerGlow)">
    <rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="20" fill="url(#winBg)" stroke="url(#winBorder)" stroke-width="1.8" />
  </g>
  <rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="20" fill="url(#glowLeft)" />
  <rect x="${winX}" y="${winY}" width="${winW}" height="${winH}" rx="20" fill="url(#glowRight)" />

  <!-- Top Bar -->
  <circle cx="${winX + 26}" cy="${winY + 24}" r="5.5" fill="#ff5f56" />
  <circle cx="${winX + 44}" cy="${winY + 24}" r="5.5" fill="#ffbd2e" />
  <circle cx="${winX + 62}" cy="${winY + 24}" r="5.5" fill="#27c93f" />
  <text x="${winX + 86}" y="${winY + 28.5}" fill="#cbd5e1" font-family="${FONT_MONO}" font-size="13" font-weight="500">${escapeXml(config.username)} / README.md</text>
  <text x="${winX + winW - 26}" y="${winY + 28.5}" text-anchor="end" fill="#64748b" font-family="${FONT_MONO}" font-size="12">${escapeXml(config.headerRight || "")}</text>
  <line x1="${winX}" y1="${winY + headerH}" x2="${winX + winW}" y2="${winY + headerH}" stroke="#94a3b8" stroke-opacity="0.14" stroke-width="1" />

  <!-- Left Column: PROFILE.IMG -->
  <rect x="${leftX}" y="${topY}" width="${leftW}" height="${profileImgH}" rx="12" fill="#070b1e" stroke="#1e293b" stroke-width="1" />
  ${avatarInner}
  <rect x="${leftX + 10}" y="${topY + 10}" width="${leftW - 20}" height="${profileImgH - 20}" rx="10" fill="url(#scrimGrad)" />
  <rect x="${leftX + 20}" y="${topY + 20}" width="102" height="22" rx="4" fill="#0f172a" fill-opacity="0.82" stroke="#38bdf8" stroke-opacity="0.35" stroke-width="0.9" />
  <text x="${leftX + 71}" y="${topY + 34.5}" text-anchor="middle" fill="#e2e8f0" font-family="${FONT_MONO}" font-size="10.5" letter-spacing="1.2">PROFILE.IMG</text>
  <text x="${leftX + 22}" y="${topY + profileImgH - 38}" fill="#f8fafc" font-family="${FONT_MONO}" font-size="15.5" font-weight="700" letter-spacing="1">${escapeXml(config.profile?.name || config.username)}</text>
  <text x="${leftX + 22}" y="${topY + profileImgH - 20}" fill="#cbd5e1" font-family="${FONT_MONO}" font-size="11.5">${escapeXml(config.profile?.subtitle || "")}</text>
  ${cornerBrackets(leftX, topY, leftW, profileImgH)}

  <!-- Left Column: VISUAL.MAP -->
  <rect x="${leftX}" y="${visualMapY}" width="${leftW}" height="${visualMapH}" rx="12" fill="#060a1b" stroke="#1e293b" stroke-width="1" />
  <text x="${leftX + 18}" y="${visualMapY + 26}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.2">VISUAL.MAP</text>
  ${renderCodeParticleCloud(leftX + leftW / 2, visualMapY + visualMapH / 2)}
  <text x="${leftX + leftW / 2}" y="${visualMapY + visualMapH - 18}" text-anchor="middle" fill="#475569" font-family="${FONT_MONO}" font-size="11">file.out()</text>
  ${cornerBrackets(leftX, visualMapY, leftW, visualMapH)}

  <!-- Right Column: SYSTEM.INFO -->
  <text x="${rightX}" y="${sysLabelY}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.5">SYSTEM.INFO</text>
  <rect x="${rightX}" y="${badgeY}" width="${Math.max(106, String(config.username).length * 9.5 + 28)}" height="28" rx="8" fill="url(#handleGrad)" />
  <text x="${rightX + Math.max(106, String(config.username).length * 9.5 + 28) / 2}" y="${badgeY + 18.5}" text-anchor="middle" fill="#ffffff" font-family="${FONT_MONO}" font-size="13" font-weight="700">${escapeXml(config.username)}</text>

  ${groupSvgs.join("\n  ")}
  ${socialSvgs.join("\n  ")}

  <text x="${rightX}" y="${certTitleY}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.5">${escapeXml(config.highlightsTitle || "CERTIFIED")}</text>
  ${certLines.join("\n  ")}
  <rect x="${rightX}" y="${cursorY}" width="8" height="14" rx="1.5" fill="#22d3ee" class="cursor-blink" />

  <!-- Middle Section: ABOUT.ME & PROFILE.DATA -->
  <rect x="${midX}" y="${midY}" width="${midW}" height="${midH}" rx="16" fill="#070b1e" fill-opacity="0.88" stroke="url(#cardBorder)" stroke-width="1.2" />
  <text x="${midX + 28}" y="${midY + 30}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.5">ABOUT.ME</text>
  ${bioSvg.join("\n  ")}
  <text x="${midX + 28}" y="${principlesTitleY}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.5">${escapeXml(config.about?.principlesTitle || "PRINCIPLES")}</text>
  ${principlesSvg.join("\n  ")}

  <line x1="${midX + 482}" y1="${midY + 24}" x2="${midX + 482}" y2="${midY + midH - 24}" stroke="#94a3b8" stroke-opacity="0.12" stroke-width="1" />
  <text x="${midX + 510}" y="${midY + 30}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.5">PROFILE.DATA</text>
  ${profileDataRes.svg}

  <!-- Bottom Section: STACK.STREAM -->
  <rect x="${midX}" y="${stackY}" width="${midW}" height="${stackH}" rx="16" fill="#070b1e" fill-opacity="0.88" stroke="url(#cardBorder)" stroke-width="1.2" />
  <text x="${midX + 28}" y="${stackY + 30}" fill="#64748b" font-family="${FONT_MONO}" font-size="11" letter-spacing="1.5">STACK.STREAM</text>

  <g clip-path="url(#streamClip)">
    <g transform="translate(${streamInnerX}, 0)">
      <g class="marquee-left">
        ${row1.svg}
      </g>
      <g class="marquee-right">
        ${row2.svg}
      </g>
    </g>
    <rect x="${streamInnerX}" y="${stackY + 46}" width="56" height="104" fill="url(#fadeLeft)" />
    <rect x="${streamInnerX + streamInnerW - 56}" y="${stackY + 46}" width="56" height="104" fill="url(#fadeRight)" />
  </g>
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

  console.log("Generated profile.svg and README.md successfully.");
}

main();
