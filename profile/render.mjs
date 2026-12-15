import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const ROOT = process.cwd();
const CONFIG_PATH = path.join(ROOT, 'profile', 'config.json');
const DATA_PATH = path.join(ROOT, 'profile', 'data', 'github.json');
const CARDS_DIR = path.join(ROOT, 'profile', 'cards');
const README_PATH = path.join(ROOT, 'README.md');

// ---------- Helpers ----------

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function shortHash(text) {
  return crypto.createHash('sha1').update(String(text)).digest('hex').slice(0, 7);
}

function seededRand(seed) {
  let x = Math.sin(seed * 9301 + 49297) * 233280;
  return x - Math.floor(x);
}

function fmtNum(n) {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}m`;
  if (n >= 10_000) return `${(n / 1_000).toFixed(1)}k`;
  return Number(n || 0).toLocaleString('en-US');
}

function fmtDate(iso) {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00Z`);
  return d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

function truncate(str, max) {
  const s = String(str ?? '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

// ---------- Font Subsetting (JetBrains Mono) ----------

let font400Buf = null;
let font700Buf = null;

async function loadFonts() {
  const base = path.join(ROOT, 'node_modules', '@fontsource', 'jetbrains-mono', 'files');
  const f400 = path.join(base, 'jetbrains-mono-latin-400-normal.woff2');
  const f700 = path.join(base, 'jetbrains-mono-latin-700-normal.woff2');
  if (existsSync(f400)) font400Buf = await readFile(f400);
  if (existsSync(f700)) font700Buf = await readFile(f700);
}

async function fontFaceCss(usedText) {
  const uniqueChars = [...new Set(`${usedText} 0123456789.-—→`)].join('');
  let css = '';
  try {
    if (font400Buf) {
      const sub400 = await subsetFont(font400Buf, uniqueChars, { targetFormat: 'woff2' });
      css += `@font-face{font-family:'JetBrains Mono';font-weight:400;font-style:normal;src:url('data:font/woff2;base64,${sub400.toString('base64')}') format('woff2');}\n`;
    }
    if (font700Buf) {
      const sub700 = await subsetFont(font700Buf, uniqueChars, { targetFormat: 'woff2' });
      css += `@font-face{font-family:'JetBrains Mono';font-weight:700;font-style:normal;src:url('data:font/woff2;base64,${sub700.toString('base64')}') format('woff2');}\n`;
    }
  } catch (err) {
    console.warn('Font subsetting warning (falling back to monospace):', err.message);
  }
  return css;
}

// ---------- Icon Resolver (simple-icons + safe inline fallbacks) ----------

const ICON_INDEX = new Map();
for (const val of Object.values(simpleIcons)) {
  if (val && typeof val === 'object' && val.slug && val.path) {
    ICON_INDEX.set(val.slug.toLowerCase(), val.path);
    ICON_INDEX.set(val.title.toLowerCase(), val.path);
  }
}

const SLUG_ALIASES = {
  'c++': 'cplusplus',
  'c#': 'sharp',
  'node.js': 'nodedotjs',
  nodejs: 'nodedotjs',
  'next.js': 'nextdotjs',
  nextjs: 'nextdotjs',
  'vs code': 'visualstudiocode',
  vscode: 'visualstudiocode',
  bash: 'gnubash',
  postgres: 'postgresql',
  tailwind: 'tailwindcss',
};

const FALLBACK_PATHS = {
  linkedin:
    'M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3V9zm7 0h3.8v1.7h.1c.5-1 1.8-2 3.7-2 4 0 4.7 2.6 4.7 6V21h-4v-5.5c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9V21h-4V9z',
  email:
    'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm9 7.2L4.8 7h14.4L12 12.2zm0 2.3l8-5.8V17H4V8.7l8 5.8z',
  vscode:
    'M17.5 2.2L8.9 10.1 4.2 6.5 2 7.8v8.4l2.2 1.3 4.7-3.6 8.6 7.9 4.5-2.1V4.3l-4.5-2.1zm0 4.5v10.6L11.7 12l5.8-5.3z',
  terminal:
    'M3 4h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 3v10h16V7H4zm3 2.5l3 2.5-3 2.5-1-1.2L7.7 12 6 10.7l1-1.2zM11 14h5v1.5h-5V14z',
};

function getIconPath(name) {
  const key = String(name || '').trim().toLowerCase();
  const alias = SLUG_ALIASES[key] || key.replace(/[^a-z0-9]/g, '');
  return (
    ICON_INDEX.get(key) ||
    ICON_INDEX.get(alias) ||
    FALLBACK_PATHS[alias] ||
    FALLBACK_PATHS[key] ||
    FALLBACK_PATHS.terminal
  );
}

// ---------- 5x7 Pixel Font ----------

const FONT_5X7 = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

// ---------- Sample Data Fallback ----------

function buildSampleData(username) {
  const weeks = [];
  const today = new Date();
  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 52 * 7);

  let total = 0;
  for (let w = 0; w < 52; w++) {
    const days = [];
    for (let d = 0; d < 7; d++) {
      const dt = new Date(start);
      dt.setUTCDate(start.getUTCDate() + w * 7 + d);
      const iso = dt.toISOString().slice(0, 10);
      const inStreak = w >= 24 && w <= 26;
      const r = seededRand(w * 11 + d * 3 + 7);
      const count = inStreak ? Math.floor(r * 8) + 3 : r > 0.45 ? Math.floor(r * 9) : 0;
      total += count;
      days.push({ date: iso, contributionCount: count });
    }
    weeks.push(days);
  }

  return {
    username,
    isSample: true,
    stats: { commits: 412, prs: 28, issues: 19, stars: 46, repos: 18, followers: 32 },
    contributions: {
      total,
      weeks,
      streaks: {
        current: 5,
        currentStart: weeks[51][2].date,
        currentEnd: weeks[51][6].date,
        longest: 21,
        longestStart: weeks[24][0].date,
        longestEnd: weeks[26][6].date,
      },
    },
    languages: [
      { name: 'Python', percent: 48 },
      { name: 'C++', percent: 24 },
      { name: 'JavaScript', percent: 14 },
      { name: 'Shell', percent: 8 },
      { name: 'Markdown', percent: 6 },
    ],
  };
}

// ---------- Avatar Grid (40x40) ----------

async function readAvatarGrid(avatarRelPath) {
  const candidates = [
    avatarRelPath,
    'profile/avatar.jpg',
    'profile/avatar.jpeg',
    'profile/avatar.png',
  ].filter(Boolean);

  const found = candidates.map((p) => path.join(ROOT, p)).find((p) => existsSync(p));
  if (!found) {
    // Clean placeholder silhouette so build never crashes before photo upload
    const grid = [];
    for (let y = 0; y < 40; y++) {
      const row = [];
      for (let x = 0; x < 40; x++) {
        const dx = (x - 19.5) / 10;
        const dy = (y - 14) / 11;
        const head = dx * dx + dy * dy < 1;
        const shoulders = y > 26 && Math.abs(x - 19.5) < (y - 17) * 1.1;
        row.push(head ? 4 : shoulders ? 3 : 0);
      }
      grid.push(row);
    }
    return grid;
  }

  const raw = await sharp(found)
    .rotate()
    .resize(40, 40, { fit: 'cover', position: 'attention' })
    .grayscale()
    .normalise()
    .raw()
    .toBuffer();

  // Map pixel brightness (0=darkest, 255=plain light background) into levels 0..6
  // Level 0 = background (empty square); 1..6 = face contours & features
  const grid = [];
  for (let y = 0; y < 40; y++) {
    const row = [];
    for (let x = 0; x < 40; x++) {
      const lum = raw[y * 40 + x];
      if (lum >= 225) {
        row.push(0);
      } else {
        const shade = Math.min(6, Math.max(1, Math.ceil(((225 - lum) / 225) * 6)));
        row.push(shade);
      }
    }
    grid.push(row);
  }
  return grid;
}

// ---------- SVG Frame Wrapper ----------

async function wrapSvg({ width, height, palette, extraCss = '', body, textUsed }) {
  const fontCss = await fontFaceCss(textUsed);
  const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
  <style>
    ${fontCss}
    text { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    .card-bg { fill: ${palette.card}; stroke: ${palette.border}; stroke-width: 2; }
    .txt { fill: ${palette.text}; }
    .muted { fill: ${palette.muted}; }
    .sq { opacity: 1; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes popCycle {
        0%, 2% { opacity: 0; transform: scale(0.45); }
        10%, 84% { opacity: 1; transform: scale(1); }
        93%, 100% { opacity: 0; transform: scale(0.45); }
      }
      @keyframes fadeCycle {
        0%, 3% { opacity: 0; transform: translateY(6px); }
        12%, 84% { opacity: 1; transform: translateY(0); }
        94%, 100% { opacity: 0; transform: translateY(-4px); }
      }
      .sq-pop { transform-box: fill-box; transform-origin: center; animation: popCycle 12s cubic-bezier(.22,.9,.3,1) infinite backwards; }
      .fade-in { animation: fadeCycle 12s ease infinite backwards; }
      ${extraCss}
    }
  </style>
  <rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" />
  ${body}
</svg>`;
  return svg;
}

function sampleBadge(palette, x, y) {
  return `<g transform="translate(${x}, ${y})">
    <rect width="102" height="22" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
    <text x="51" y="15" text-anchor="middle" font-size="11" class="muted">Sample data</text>
  </g>`;
}

// ---------- 1. Header Card (1280 x 420) ----------

async function renderHeader(config, avatarGrid, palette, mode) {
  const name = (config.name || config.username || 'DEV').toUpperCase().slice(0, 8);
  const role = config.role || '';
  const location = config.location || '';

  // Left: 40x40 avatar grid (320x320 box at x=44, y=50)
  const cell = 8;
  const sq = 6.5;
  const ox = 44;
  const oy = 50;
  const shades = palette.avatarShades;
  const avatarParts = [];

  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const level = avatarGrid[y][x];
      // Invert inner shades on dark mode so facial lighting stays natural
      const mapped = level === 0 ? 0 : mode === 'dark' ? 7 - level : level;
      const fill = shades[mapped] || shades[0];
      const delay = ((x + y) * 0.015).toFixed(2);
      avatarParts.push(
        `<rect class="sq sq-pop" x="${(ox + x * cell).toFixed(1)}" y="${(oy + y * cell).toFixed(1)}" width="${sq}" height="${sq}" rx="1.6" fill="${fill}" style="animation-delay:${delay}s"/>`
      );
    }
  }

  // Right: 5x7 pixel font name on a contribution grid
  const cols = 48;
  const rows = 9;
  const gx = 414;
  const gy = 82;
  const gStep = 17;
  const gSize = 13.5;

  const nameBitmap = new Set();
  const totalNameCols = name.length * 6 - 1;
  const startCol = Math.max(0, Math.floor((cols - totalNameCols) / 2));

  for (let i = 0; i < name.length; i++) {
    const glyph = FONT_5X7[name[i]] || FONT_5X7[' '];
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 5; c++) {
        if (glyph[r][c] === '1') {
          nameBitmap.add(`${startCol + i * 6 + c},${r + 1}`);
        }
      }
    }
  }

  const gridParts = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const isLetter = nameBitmap.has(`${c},${r}`);
      const x = gx + c * gStep;
      const y = gy + r * gStep;
      const randLevel = Math.floor(seededRand(c * 19 + r * 31) * 3);
      const baseFill = palette.squares[randLevel === 2 ? 1 : 0];

      if (isLetter) {
        const delay = (c * 0.032).toFixed(2);
        const litColor = palette.squares[mode === 'dark' ? 4 : 3];
        const sweepColor = palette.squares[mode === 'dark' ? 3 : 4];
        gridParts.push(
          `<rect x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${baseFill}"/>` +
            `<rect class="name-sq" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${litColor}" style="--sweep:${sweepColor};animation-delay:${delay}s"/>`
        );
      } else {
        const delay = (seededRand(c * 7 + r * 13) * 0.9).toFixed(2);
        gridParts.push(
          `<rect class="bg-sq" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${baseFill}" style="animation-delay:${delay}s"/>`
        );
      }
    }
  }

  const extraCss = `
    @keyframes nameSpell {
      0%, 8% { opacity: 0; transform: scale(0.5); }
      16% { opacity: 1; transform: scale(1.08); }
      24%, 82% { opacity: 1; transform: scale(1); }
      92%, 100% { opacity: 0; transform: scale(0.5); }
    }
    @keyframes bgPulse {
      0%, 10% { opacity: 0.95; }
      22%, 82% { opacity: 0.32; }
      94%, 100% { opacity: 0.95; }
    }
    .name-sq { transform-box: fill-box; transform-origin: center; animation: nameSpell 12s ease infinite backwards; }
    .bg-sq { animation: bgPulse 12s ease infinite backwards; }
  `;

  const body = `
    <g>${avatarParts.join('')}</g>
    <g>${gridParts.join('')}</g>
    <text class="txt fade-in" x="414" y="294" font-size="24" font-weight="700" style="animation-delay:0.8s">${esc(truncate(role, 54))}</text>
    <text class="muted fade-in" x="414" y="330" font-size="17" style="animation-delay:1.05s">${esc(location)}  ·  @${esc(config.username)}</text>
    <text class="muted" x="414" y="366" font-size="13">40×40 contribution-grid avatar  ·  auto-synced daily</text>
  `;

  return wrapSvg({
    width: 1280,
    height: 420,
    palette,
    extraCss,
    body,
    textUsed: `${role}${location}@${config.username}40×40 contribution-grid avatar · auto-synced daily`,
  });
}

// ---------- 2. About Card (git log --graph) ----------

async function renderAbout(config, palette) {
  const items = (config.about || []).slice(0, 5);
  const rowH = 48;
  const height = 104 + items.length * rowH;
  const lineStartY = 98;
  const lineEndY = 98 + (items.length - 1) * rowH;
  const lineLen = Math.max(1, lineEndY - lineStartY);

  const rows = items.map((item, idx) => {
    const y = lineStartY + idx * rowH;
    const hash = shortHash(`${item.date}:${item.message}`);
    const delay = (0.25 + idx * 0.25).toFixed(2);
    const headTag = idx === 0 ? ' (HEAD -> main)' : '';
    const dotColor = idx === 0 ? palette.squares[4] : palette.squares[3];

    return `
      <g class="fade-in" style="animation-delay:${delay}s">
        <rect x="46" y="${y - 7}" width="14" height="14" rx="3.5" fill="${dotColor}"/>
        <text x="78" y="${y + 5}" font-size="15" font-weight="700" fill="${palette.squares[3]}">${hash}</text>
        <text x="156" y="${y + 5}" font-size="15" font-weight="700" fill="${palette.squares[4]}">${esc(headTag)}</text>
        <text x="${idx === 0 ? 314 : 160}" y="${y + 5}" font-size="16" class="txt">${esc(truncate(item.message, idx === 0 ? 64 : 76))}</text>
        <text x="1236" y="${y + 5}" text-anchor="end" font-size="14" class="muted">${esc(item.date)}</text>
      </g>
    `;
  });

  const extraCss = `
    @keyframes drawBranch {
      0%, 3% { stroke-dashoffset: ${lineLen}; }
      20%, 84% { stroke-dashoffset: 0; }
      94%, 100% { stroke-dashoffset: ${lineLen}; }
    }
    .branch-line { stroke-dasharray: ${lineLen}; animation: drawBranch 12s ease infinite backwards; }
  `;

  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">$ git log --graph --oneline about.md</text>
    <line class="branch-line" x1="53" y1="${lineStartY}" x2="53" y2="${lineEndY}" stroke="${palette.squares[2]}" stroke-width="3" stroke-linecap="round"/>
    ${rows.join('')}
  `;

  const textUsed =
    '$ git log --graph --oneline about.md (HEAD -> main)' +
    items.map((i) => `${shortHash(`${i.date}:${i.message}`)}${i.message}${i.date}`).join('');

  return wrapSvg({ width: 1280, height, palette, extraCss, body, textUsed });
}

// ---------- 3. Stack Card (8 tiles per row) ----------

async function renderStack(config, palette) {
  const tools = (config.stack || []).slice(0, 16);
  const cols = 8;
  const rows = Math.max(1, Math.ceil(tools.length / cols));
  const tileW = 136;
  const tileH = 92;
  const gap = 14;
  const startX = 44;
  const startY = 74;
  const height = startY + rows * (tileH + gap) + 26;

  const tiles = tools.map((tool, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = startX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const delay = (i * 0.08).toFixed(2);
    const iconPath = getIconPath(tool);

    return `
      <g class="tile-flip" style="animation-delay:${delay}s">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="12" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1.5"/>
        <g transform="translate(${x + tileW / 2 - 14}, ${y + 18}) scale(1.16)">
          <path d="${iconPath}" fill="${palette.squares[3]}"/>
        </g>
        <text x="${x + tileW / 2}" y="${y + 74}" text-anchor="middle" font-size="13" font-weight="700" class="txt">${esc(truncate(tool, 12))}</text>
      </g>
    `;
  });

  const extraCss = `
    @keyframes flipIn {
      0%, 2% { opacity: 0; transform: scaleX(0.15); }
      11%, 84% { opacity: 1; transform: scaleX(1); }
      94%, 100% { opacity: 0; transform: scaleX(0.15); }
    }
    .tile-flip { transform-box: fill-box; transform-origin: center; animation: flipIn 12s ease infinite backwards; }
  `;

  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">STACK  ·  ${tools.length} TOOLS</text>
    ${tiles.join('')}
  `;

  return wrapSvg({
    width: 1280,
    height,
    palette,
    extraCss,
    body,
    textUsed: `STACK · ${tools.length} TOOLS ${tools.join(' ')}`,
  });
}

// ---------- 4. Stats Card (630 x 340, log-scale towers) ----------

async function renderStats(data, palette) {
  const s = data.stats;
  const items = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.prs },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];

  const maxBlocks = 10;
  const logVals = items.map((i) => Math.log10((i.value || 0) + 1));
  const maxLog = Math.max(1, ...logVals);

  const colW = 104;
  const startX = 56;
  const baseY = 266;
  const blockW = 54;
  const blockH = 14;
  const blockGap = 4;

  const towers = items.map((item, idx) => {
    const x = startX + idx * colW;
    const count =
      item.value > 0
        ? Math.max(1, Math.min(maxBlocks, Math.round((logVals[idx] / maxLog) * maxBlocks)))
        : 0;

    const blocks = [];
    for (let b = 0; b < count; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
      const delay = (idx * 0.14 + b * 0.06).toFixed(2);
      blocks.push(
        `<rect class="drop-blk" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3.5" fill="${palette.squares[shadeIdx]}" style="animation-delay:${delay}s"/>`
      );
    }

    const labelTopY = baseY - count * (blockH + blockGap) - 12;
    const numDelay = (idx * 0.14 + count * 0.06 + 0.08).toFixed(2);

    return `
      ${blocks.join('')}
      <text class="txt fade-in" x="${x + blockW / 2}" y="${labelTopY}" text-anchor="middle" font-size="16" font-weight="700" style="animation-delay:${numDelay}s">${esc(fmtNum(item.value))}</text>
      <text class="muted" x="${x + blockW / 2}" y="298" text-anchor="middle" font-size="13">${item.label}</text>
    `;
  });

  const extraCss = `
    @keyframes dropBlock {
      0%, 2% { opacity: 0; transform: translateY(-28px); }
      10%, 84% { opacity: 1; transform: translateY(0); }
      94%, 100% { opacity: 0; transform: translateY(10px); }
    }
    .drop-blk { animation: dropBlock 12s cubic-bezier(.22,.9,.3,1) infinite backwards; }
  `;

  const body = `
    <text x="34" y="44" font-size="14" font-weight="700" class="muted">STATS  ·  LOG SCALE</text>
    ${data.isSample ? sampleBadge(palette, 496, 26) : ''}
    <line x1="34" y1="${baseY + 4}" x2="596" y2="${baseY + 4}" stroke="${palette.border}" stroke-width="1.5"/>
    ${towers.join('')}
  `;

  const textUsed =
    'STATS · LOG SCALE Sample data ' +
    items.map((i) => `${i.label} ${fmtNum(i.value)}`).join(' ');

  return wrapSvg({ width: 630, height: 340, palette, extraCss, body, textUsed });
}

// ---------- 5. Languages Card (630 x 340, 10x10 = 100 squares) ----------

async function renderLanguages(data, palette) {
  const langs = (data.languages || []).slice(0, 5);
  const sumPct = langs.reduce((a, b) => a + b.percent, 0) || 1;
  const counts = langs.map((l) => Math.max(1, Math.round((l.percent / sumPct) * 100)));

  // Normalize strictly to 100 squares
  let diff = 100 - counts.reduce((a, b) => a + b, 0);
  if (counts.length > 0) counts[0] = Math.max(1, counts[0] + diff);

  const shades = [
    palette.squares[4],
    palette.squares[3],
    palette.squares[2],
    palette.squares[1],
    palette.muted,
  ];

  const cells = [];
  langs.forEach((lang, idx) => {
    for (let k = 0; k < counts[idx]; k++) {
      cells.push(shades[idx % shades.length]);
    }
  });
  while (cells.length < 100) cells.push(palette.squares[0]);

  const ox = 36;
  const oy = 76;
  const step = 23;
  const size = 18;
  const gridRects = [];

  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const delay = (i * 0.018).toFixed(2);
    gridRects.push(
      `<rect class="sq sq-pop" x="${ox + c * step}" y="${oy + r * step}" width="${size}" height="${size}" rx="4" fill="${cells[i]}" style="animation-delay:${delay}s"/>`
    );
  }

  const legend = langs.map((lang, idx) => {
    const y = 104 + idx * 42;
    const delay = (0.3 + idx * 0.16).toFixed(2);
    return `
      <g class="fade-in" style="animation-delay:${delay}s">
        <rect x="304" y="${y - 13}" width="15" height="15" rx="4" fill="${shades[idx % shades.length]}"/>
        <text x="330" y="${y}" font-size="16" font-weight="700" class="txt">${esc(truncate(lang.name, 14))}</text>
        <text x="594" y="${y}" text-anchor="end" font-size="15" class="muted">${counts[idx]}%</text>
      </g>
    `;
  });

  const body = `
    <text x="34" y="44" font-size="14" font-weight="700" class="muted">LANGUAGES  ·  1 SQUARE = 1%</text>
    ${data.isSample ? sampleBadge(palette, 496, 26) : ''}
    ${gridRects.join('')}
    ${legend.join('')}
  `;

  const textUsed =
    'LANGUAGES · 1 SQUARE = 1% Sample data %' +
    langs.map((l, i) => `${l.name} ${counts[i]}%`).join(' ');

  return wrapSvg({ width: 630, height: 340, palette, body, textUsed });
}

// ---------- 6. Streak Card (1280 x 300) ----------

async function renderStreak(data, palette) {
  const weeks = (data.contributions.weeks || []).slice(-52);
  const streaks = data.contributions.streaks;
  const maxCount = Math.max(
    1,
    ...weeks.flat().map((d) => d.contributionCount || 0)
  );

  const ox = 44;
  const oy = 84;
  const step = 16.5;
  const size = 13;

  let streakDayIdx = 0;
  const cells = [];

  weeks.forEach((week, wIdx) => {
    week.forEach((day, dIdx) => {
      const x = (ox + wIdx * step).toFixed(1);
      const y = (oy + dIdx * step).toFixed(1);
      const inLongest =
        streaks.longestStart &&
        streaks.longestEnd &&
        day.date >= streaks.longestStart &&
        day.date <= streaks.longestEnd;

      const level =
        day.contributionCount === 0
          ? 0
          : Math.min(4, Math.ceil((day.contributionCount / maxCount) * 4));
      const fill = palette.squares[inLongest ? 4 : level];

      if (inLongest) {
        const delay = (0.65 + streakDayIdx * 0.045).toFixed(2);
        streakDayIdx += 1;
        cells.push(
          `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${palette.squares[1]}"/>` +
            `<rect class="streak-sq" x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${fill}" style="animation-delay:${delay}s"/>`
        );
      } else {
        const delay = (wIdx * 0.014).toFixed(2);
        cells.push(
          `<rect class="sq sq-pop" x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${fill}" style="animation-delay:${delay}s"/>`
        );
      }
    });
  });

  const extraCss = `
    @keyframes streakLit {
      0%, 10% { opacity: 0; transform: scale(0.4); }
      18% { opacity: 1; transform: scale(1.18); }
      25%, 84% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.4); }
    }
    .streak-sq { transform-box: fill-box; transform-origin: center; animation: streakLit 12s ease infinite backwards; }
  `;

  const currentRange =
    streaks.current > 0
      ? `${fmtDate(streaks.currentStart)} – ${fmtDate(streaks.currentEnd)}`
      : 'No active streak';
  const longestRange =
    streaks.longest > 0
      ? `${fmtDate(streaks.longestStart)} – ${fmtDate(streaks.longestEnd)}`
      : '—';

  const statsX = 944;
  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">STREAK  ·  LAST 52 WEEKS (LONGEST STREAK HIGHLIGHTED)</text>
    ${data.isSample ? sampleBadge(palette, 1138, 26) : ''}
    ${cells.join('')}
    <line x1="918" y1="74" x2="918" y2="254" stroke="${palette.border}" stroke-width="1.5"/>

    <g class="fade-in" style="animation-delay:0.4s">
      <text x="${statsX}" y="98" font-size="13" class="muted">TOTAL CONTRIBUTIONS</text>
      <text x="${statsX}" y="128" font-size="28" font-weight="700" class="txt">${esc(fmtNum(data.contributions.total))}</text>
    </g>

    <g class="fade-in" style="animation-delay:0.65s">
      <text x="${statsX}" y="168" font-size="13" class="muted">CURRENT STREAK</text>
      <text x="${statsX}" y="194" font-size="22" font-weight="700" fill="${palette.squares[3]}">${streaks.current} days</text>
      <text x="${statsX + 128}" y="194" font-size="12" class="muted">${esc(currentRange)}</text>
    </g>

    <g class="fade-in" style="animation-delay:0.9s">
      <text x="${statsX}" y="232" font-size="13" class="muted">LONGEST STREAK</text>
      <text x="${statsX}" y="258" font-size="22" font-weight="700" fill="${palette.squares[4]}">${streaks.longest} days</text>
      <text x="${statsX + 128}" y="258" font-size="12" class="muted">${esc(longestRange)}</text>
    </g>

    <text x="44" y="238" font-size="12" class="muted">Less</text>
    ${palette.squares
      .map(
        (c, i) =>
          `<rect x="${84 + i * 18}" y="226" width="13" height="13" rx="3" fill="${c}"/>`
      )
      .join('')}
    <text x="180" y="238" font-size="12" class="muted">More</text>
  `;

  const textUsed = `STREAK · LAST 52 WEEKS (LONGEST STREAK HIGHLIGHTED) Sample data TOTAL CONTRIBUTIONS CURRENT STREAK LONGEST STREAK Less More days ${fmtNum(data.contributions.total)} ${streaks.current} ${streaks.longest} ${currentRange} ${longestRange}`;

  return wrapSvg({ width: 1280, height: 300, palette, extraCss, body, textUsed });
}

// ---------- 7. Projects Heading + 4 Half-Width Project Cards ----------

async function renderProjectsHeading(palette) {
  const squares = Array.from({ length: 12 }, (_, i) => {
    const shade = palette.squares[(i % 4) + 1];
    const delay = (i * 0.06).toFixed(2);
    return `<rect class="sq sq-pop" x="${1020 + i * 18}" y="34" width="13" height="13" rx="3" fill="${shade}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const body = `
    <text x="44" y="48" font-size="16" font-weight="700" class="txt">FEATURED PROJECTS</text>
    <text x="242" y="48" font-size="13" class="muted">click any card to open repository</text>
    ${squares}
  `;

  return wrapSvg({
    width: 1280,
    height: 82,
    palette,
    body,
    textUsed: 'FEATURED PROJECTS click any card to open repository',
  });
}

async function renderProjectCard(project, index, palette) {
  const tags = (project.tags || []).slice(0, 3);
  const desc = truncate(project.description || '', 84);
  const line1 = desc.slice(0, 44);
  const line2 = desc.slice(44);

  let tagX = 34;
  const tagEls = tags.map((tag, i) => {
    const w = Math.max(58, tag.length * 9 + 22);
    const el = `<g class="fade-in" style="animation-delay:${(0.45 + i * 0.1).toFixed(2)}s">
      <rect x="${tagX}" y="158" width="${w}" height="28" rx="7" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${tagX + w / 2}" y="177" text-anchor="middle" font-size="12" font-weight="700" class="muted">${esc(tag)}</text>
    </g>`;
    tagX += w + 10;
    return el;
  });

  // Small decorative corner contribution squares
  const cornerSq = Array.from({ length: 4 }, (_, i) => {
    const delay = (index * 0.1 + i * 0.08).toFixed(2);
    return `<rect class="sq sq-pop" x="${532 + i * 16}" y="30" width="12" height="12" rx="3" fill="${palette.squares[i + 1]}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const body = `
    ${cornerSq}
    <text class="txt fade-in" x="34" y="46" font-size="22" font-weight="700" style="animation-delay:0.12s">${esc(truncate(project.name, 28))}</text>
    <text class="muted fade-in" x="34" y="88" font-size="15" style="animation-delay:0.25s">${esc(line1)}</text>
    ${line2 ? `<text class="muted fade-in" x="34" y="112" font-size="15" style="animation-delay:0.32s">${esc(line2)}</text>` : ''}
    ${tagEls.join('')}
    <g class="fade-in" style="animation-delay:0.6s">
      <rect x="478" y="165" width="12" height="12" rx="3" fill="${palette.squares[3]}"/>
      <text x="498" y="176" font-size="13" font-weight="700" class="txt">${esc(truncate(project.language || 'Code', 12))}</text>
    </g>
  `;

  return wrapSvg({
    width: 630,
    height: 214,
    palette,
    body,
    textUsed: `${project.name} ${desc} ${tags.join(' ')} ${project.language || 'Code'}`,
  });
}

// ---------- 8. Link Button Cards (305 x 82 each) ----------

async function renderLinkCard(link, index, palette) {
  const iconPath = getIconPath(link.icon || link.label);
  const delay = (index * 0.12).toFixed(2);

  const body = `
    <g class="fade-in" style="animation-delay:${delay}s">
      <rect x="20" y="19" width="44" height="44" rx="10" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <g transform="translate(30, 29) scale(1)">
        <path d="${iconPath}" fill="${palette.squares[3]}"/>
      </g>
      <text x="82" y="48" font-size="18" font-weight="700" class="txt">${esc(link.label)}</text>
      <text x="278" y="48" text-anchor="end" font-size="18" fill="${palette.squares[3]}">→</text>
    </g>
  `;

  return wrapSvg({
    width: 305,
    height: 82,
    palette,
    body,
    textUsed: `${link.label} →`,
  });
}

// ---------- 9. Footer Card (1280 x 110) ----------

async function renderFooter(palette) {
  const bars = 28;
  const barEls = Array.from({ length: bars }, (_, i) => {
    const shade = palette.squares[Math.min(4, Math.floor((i / bars) * 4) + 1)];
    const delay = (0.2 + i * 0.045).toFixed(2);
    return `<rect class="sq sq-pop" x="${356 + i * 20}" y="47" width="15" height="15" rx="3.5" fill="${shade}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const body = `
    <text class="txt fade-in" x="44" y="61" font-size="18" font-weight="700" style="animation-delay:0.05s">$ git push origin main</text>
    ${barEls}
    <text class="fade-in" x="1236" y="61" text-anchor="end" font-size="16" font-weight="700" fill="${palette.squares[4]}" style="animation-delay:1.6s">Everything up-to-date</text>
  `;

  return wrapSvg({
    width: 1280,
    height: 110,
    palette,
    body,
    textUsed: '$ git push origin main Everything up-to-date',
  });
}

// ---------- README Generator ----------

function buildReadme(config) {
  const u = config.username;
  const base = `https://raw.githubusercontent.com/${u}/${u}/output/profile/cards`;

  const pic = (name, alt, width) => `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="${base}/${name}-dark.svg">
  <source media="(prefers-color-scheme: light)" srcset="${base}/${name}-light.svg">
  <img alt="${esc(alt)}" src="${base}/${name}-dark.svg" width="${width}">
</picture>`;

  const linkedPic = (href, name, alt, width) =>
    `<a href="${href}">${pic(name, alt, width)}</a>`;

  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  return `<p align="center">
${pic('header', `${config.name} GitHub profile header`, '100%')}
</p>

<p align="center">
${pic('about', 'About me git log', '100%')}
</p>

<p align="center">
${pic('stack', 'Tech stack', '100%')}
</p>

<p align="center">
${pic('stats', 'GitHub stats', '49%')}
${pic('languages', 'Top languages', '49%')}
</p>

<p align="center">
${pic('streak', 'Contribution streak', '100%')}
</p>

<p align="center">
${pic('projects-heading', 'Featured projects', '100%')}
</p>

<p align="center">
${projects
  .slice(0, 2)
  .map((p, i) => linkedPic(p.url, `project-${i + 1}`, `Project ${p.name}`, '49%'))
  .join('\n')}
</p>

<p align="center">
${projects
  .slice(2, 4)
  .map((p, i) => linkedPic(p.url, `project-${i + 3}`, `Project ${p.name}`, '49%'))
  .join('\n')}
</p>

<p align="center">
${links
  .map((l, i) => linkedPic(l.url, `link-${i + 1}`, l.label, '23%'))
  .join('\n')}
</p>

<p align="center">
${pic('footer', 'git push origin main Everything up-to-date', '100%')}
</p>
`;
}

// ---------- SVG Validator & Main ----------

function validateSvg(filename, content) {
  const trimmed = content.trim();
  if (!trimmed.startsWith('<?xml') || !trimmed.includes('<svg') || !trimmed.endsWith('</svg>')) {
    throw new Error(`Invalid SVG structure in ${filename}`);
  }
}

async function saveCard(name, content) {
  validateSvg(name, content);
  await writeFile(path.join(CARDS_DIR, name), content, 'utf8');
}

async function main() {
  await loadFonts();
  await mkdir(CARDS_DIR, { recursive: true });

  const config = JSON.parse(await readFile(CONFIG_PATH, 'utf8'));
  const data = existsSync(DATA_PATH)
    ? JSON.parse(await readFile(DATA_PATH, 'utf8'))
    : buildSampleData(config.username);

  const avatarGrid = await readAvatarGrid(config.avatar);

  for (const mode of ['dark', 'light']) {
    const palette = config.theme[mode];

    await saveCard(`header-${mode}.svg`, await renderHeader(config, avatarGrid, palette, mode));
    await saveCard(`about-${mode}.svg`, await renderAbout(config, palette));
    await saveCard(`stack-${mode}.svg`, await renderStack(config, palette));
    await saveCard(`stats-${mode}.svg`, await renderStats(data, palette));
    await saveCard(`languages-${mode}.svg`, await renderLanguages(data, palette));
    await saveCard(`streak-${mode}.svg`, await renderStreak(data, palette));
    await saveCard(`projects-heading-${mode}.svg`, await renderProjectsHeading(palette));

    const projects = (config.projects || []).slice(0, 4);
    for (let i = 0; i < projects.length; i++) {
      await saveCard(
        `project-${i + 1}-${mode}.svg`,
        await renderProjectCard(projects[i], i, palette)
      );
    }

    const links = (config.links || []).slice(0, 4);
    for (let i = 0; i < links.length; i++) {
      await saveCard(
        `link-${i + 1}-${mode}.svg`,
        await renderLinkCard(links[i], i, palette)
      );
    }

    await saveCard(`footer-${mode}.svg`, await renderFooter(palette));
  }

  // Only rewrite README locally; GitHub Actions publishes cards to the orphan "output" branch
  if (!process.env.CI) {
    await writeFile(README_PATH, buildReadme(config), 'utf8');
  }

  console.log(`Rendered all dark & light SVG cards into ${CARDS_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});