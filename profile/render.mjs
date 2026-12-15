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
  const x = Math.sin(seed * 9301 + 49297) * 233280;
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

function shiftHex(hex, amount) {
  const clean = String(hex || '#E1141A').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const clamp = (v) => Math.max(0, Math.min(255, v));
  const r = clamp(((num >> 16) & 255) + amount);
  const g = clamp(((num >> 8) & 255) + amount);
  const b = clamp((num & 255) + amount);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

function hexLuminance(hex) {
  const clean = String(hex || '#888888').replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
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

// ---------- Icon & Original Brand Color Resolver ----------

const ICON_INDEX = new Map();
for (const val of Object.values(simpleIcons)) {
  if (val && typeof val === 'object' && val.slug && val.path) {
    const entry = { path: val.path, hex: `#${val.hex || '3B82F6'}` };
    ICON_INDEX.set(val.slug.toLowerCase(), entry);
    ICON_INDEX.set(val.title.toLowerCase(), entry);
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
  'data structures & algorithms': 'dsa',
  'data structures and algorithms': 'dsa',
  'artificial intelligence': 'ai',
  'machine learning': 'ml',
  llm: 'llms',
  llms: 'llms',
};

const CUSTOM_BRANDS = {
  java: {
    path: 'M18.5 3.5c0 1.4-1.2 2.2-2.2 3-.8.6-1.3 1.2-1.3 2h-1.8c0-1.5.9-2.4 1.9-3.2.8-.6 1.6-1.1 1.6-1.8h1.8zM14.2 2c0 1.5-1.1 2.3-2 3.1-.7.6-1.2 1.1-1.2 1.9H9.2c0-1.5.9-2.5 1.8-3.3.7-.6 1.4-1 1.4-1.7h1.8zM4 10h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-5zm12 1h2a2.5 2.5 0 0 1 0 5h-2v-1.8h2a.7.7 0 0 0 0-1.4h-2V11zM3 21h14v1.6H3V21z',
    hex: '#F89820',
  },
  dsa: {
    path: 'M12 2a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm-6 8a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zm12 0a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM3 17.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM10.4 6.2l-3.4 4.3 1.4 1.1 3.4-4.3-1.4-1.1zm3.2 0l-1.4 1.1 3.4 4.3 1.4-1.1-3.4-4.3zM4.9 14.4l-1.4 3.2 1.5.7 1.4-3.2-1.5-.7zm2.2 0l1.4 3.2 1.5-.7-1.4-3.2-1.5.7zm9.8 0l-1.4 3.2 1.5.7 1.4-3.2-1.5-.7zm2.2 0l1.4 3.2 1.5-.7-1.4-3.2-1.5.7z',
    hex: '#10B981',
  },
  ai: {
    path: 'M12 2l2.2 6.8L21 11l-6.8 2.2L12 20l-2.2-6.8L3 11l6.8-2.2L12 2zm7 14l1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3zM5 3l.8 2.2L8 6l-2.2.8L5 9l-.8-2.2L2 6l2.2-.8L5 3z',
    hex: '#8B5CF6',
  },
  ml: {
    path: 'M9 2h2v2h2V2h2v2.1A3 3 0 0 1 17.9 7H20v2h-2v2h2v2h-2v2h2v2h-2.1A3 3 0 0 1 15 19.9V22h-2v-2h-2v2H9v-2.1A3 3 0 0 1 6.1 17H4v-2h2v-2H4v-2h2V9H4V7h2.1A3 3 0 0 1 9 4.1V2zm0 5a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2H9zm1 2h4v6h-4V9z',
    hex: '#06B6D4',
  },
  llms: {
    path: 'M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H8.5L4 21.5V18a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm8 3.2l-1.3 3.5-3.5 1.3 3.5 1.3L12 15.8l1.3-3.5 3.5-1.3-3.5-1.3L12 6.2z',
    hex: '#F59E0B',
  },
  linkedin: {
    path: 'M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM3 9h4v12H3V9zm7 0h3.8v1.7h.1c.5-1 1.8-2 3.7-2 4 0 4.7 2.6 4.7 6V21h-4v-5.5c0-1.3 0-3-1.8-3s-2.1 1.4-2.1 2.9V21h-4V9z',
    hex: '#0A66C2',
  },
  email: {
    path: 'M3 5h18a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm9 7.2L4.8 7h14.4L12 12.2zm0 2.3l8-5.8V17H4V8.7l8 5.8z',
    hex: '#EA4335',
  },
  vscode: {
    path: 'M17.5 2.2L8.9 10.1 4.2 6.5 2 7.8v8.4l2.2 1.3 4.7-3.6 8.6 7.9 4.5-2.1V4.3l-4.5-2.1zm0 4.5v10.6L11.7 12l5.8-5.3z',
    hex: '#007ACC',
  },
  terminal: {
    path: 'M3 4h18a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zm1 3v10h16V7H4zm3 2.5l3 2.5-3 2.5-1-1.2L7.7 12 6 10.7l1-1.2zM11 14h5v1.5h-5V14z',
    hex: '#6366F1',
  },
};

function getBrandInfo(name, mode = 'dark') {
  const key = String(name || '').trim().toLowerCase();
  const alias = SLUG_ALIASES[key] || key.replace(/[^a-z0-9]/g, '');
  const found =
    CUSTOM_BRANDS[alias] ||
    CUSTOM_BRANDS[key] ||
    ICON_INDEX.get(key) ||
    ICON_INDEX.get(alias) ||
    CUSTOM_BRANDS.terminal;

  let color = found.hex;
  const lum = hexLuminance(color);
  if (mode === 'dark' && lum < 55) {
    color = '#F0F6FC';
  } else if (mode === 'light' && lum > 205) {
    color = shiftHex(color, -45);
  }
  return { path: found.path, color, rawHex: found.hex };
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

// ---------- Sharp 40x40 Avatar Grid (Background OFF, Crisp Dark Facial Contrast) ----------

async function readAvatarGrid(avatarRelPath) {
  const candidates = [
    avatarRelPath,
    'profile/avatar.jpg',
    'profile/avatar.jpeg',
    'profile/avatar.png',
  ].filter(Boolean);

  const found = candidates.map((p) => path.join(ROOT, p)).find((p) => existsSync(p));
  if (!found) {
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

  const size = 40;
  const rgba = await sharp(found)
    .rotate()
    .resize(size, size, { fit: 'cover', position: 'top' })
    .sharpen({ sigma: 1.25 })
    .ensureAlpha()
    .raw()
    .toBuffer();

  const getPx = (x, y) => {
    const i = (y * size + x) * 4;
    return [rgba[i], rgba[i + 1], rgba[i + 2], rgba[i + 3]];
  };

  const rgbDist = (a, b) =>
    Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  const samples = [];
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      samples.push(getPx(x, y));
      samples.push(getPx(size - 1 - x, y));
    }
  }
  const bgRef = [0, 1, 2].map(
    (c) => samples.reduce((sum, p) => sum + p[c], 0) / samples.length
  );

  const isBg = new Uint8Array(size * size);
  const queue = [];

  const trySeed = (x, y) => {
    const idx = y * size + x;
    if (isBg[idx]) return;
    const px = getPx(x, y);
    if (px[3] < 128 || rgbDist(px, bgRef) < 54) {
      isBg[idx] = 1;
      queue.push([x, y, px]);
    }
  };

  for (let x = 0; x < size; x++) trySeed(x, 0);
  for (let y = 0; y < 28; y++) {
    trySeed(0, y);
    trySeed(size - 1, y);
  }

  while (queue.length > 0) {
    const [cx, cy, cpx] = queue.shift();
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
      const nIdx = ny * size + nx;
      if (isBg[nIdx]) continue;
      const npx = getPx(nx, ny);
      if (npx[3] < 128 || (rgbDist(npx, bgRef) < 52 && rgbDist(npx, cpx) < 28)) {
        isBg[nIdx] = 1;
        queue.push([nx, ny, npx]);
      }
    }
  }

  const fgLums = [];
  const lumMap = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      const [r, g, b, a] = getPx(x, y);
      if (a < 128) isBg[idx] = 1;
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      lumMap[idx] = lum;
      if (!isBg[idx]) fgLums.push(lum);
    }
  }

  fgLums.sort((a, b) => a - b);
  const pLow = fgLums[Math.floor(fgLums.length * 0.04)] ?? 20;
  const pHigh = fgLums[Math.floor(fgLums.length * 0.96)] ?? 235;
  const span = Math.max(1, pHigh - pLow);

  const grid = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    for (let x = 0; x < size; x++) {
      const idx = y * size + x;
      if (isBg[idx]) {
        row.push(0);
      } else {
        const norm = Math.max(0, Math.min(1, (lumMap[idx] - pLow) / span));
        const darkness = Math.pow(1 - norm, 0.9);
        const shade = Math.min(6, Math.max(1, Math.ceil(darkness * 6)));
        row.push(shade);
      }
    }
    grid.push(row);
  }
  return grid;
}

// ---------- SVG Frame Wrapper ----------

async function wrapSvg({
  width,
  height,
  palette,
  defs = '',
  extraCss = '',
  body,
  textUsed,
  hideFrame = false,
}) {
  const fontCss = await fontFaceCss(textUsed);
  const frameRect = hideFrame
    ? ''
    : `<rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" />`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img">
  ${defs ? `<defs>${defs}</defs>` : ''}
  <style>
    ${fontCss}
    text { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    .card-bg { fill: ${palette.card}; stroke: ${palette.border}; stroke-width: 2; }
    .txt { fill: ${palette.text}; }
    .muted { fill: ${palette.muted}; }
    .sq { opacity: 1; }
    @media (prefers-reduced-motion: no-preference) {
      @keyframes springPop {
        0% { opacity: 0; transform: scale(0.25); }
        68% { opacity: 1; transform: scale(1.12); }
        100% { opacity: 1; transform: scale(1); }
      }
      @keyframes smoothRise {
        0% { opacity: 0; transform: translateY(14px); }
        100% { opacity: 1; transform: translateY(0); }
      }
      @keyframes slideRight {
        0% { opacity: 0; transform: translateX(-18px); }
        100% { opacity: 1; transform: translateX(0); }
      }
      .sq-pop { transform-box: fill-box; transform-origin: center; animation: springPop 0.65s cubic-bezier(.22,1,.36,1) both; }
      .fade-in { animation: smoothRise 0.72s cubic-bezier(.22,1,.36,1) both; }
      .slide-in { animation: slideRight 0.68s cubic-bezier(.22,1,.36,1) both; }
      ${extraCss}
    }
  </style>
  ${frameRect}
  ${body}
</svg>`;
}

function sampleBadge(palette, x, y) {
  return `<g transform="translate(${x}, ${y})">
    <rect width="102" height="22" rx="6" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
    <text x="51" y="15" text-anchor="middle" font-size="11" class="muted">Sample data</text>
  </g>`;
}

// ---------- 1. Header Card (Biometric Laser Scan + Matrix Rain + Terminal Cursor) ----------

async function renderHeader(config, avatarGrid, palette, mode) {
  const firstName = (config.name || config.username || 'DEV')
    .trim()
    .split(/\s+/)[0]
    .toUpperCase()
    .slice(0, 8);
  const role = config.role || '';
  const location = config.location || '';

  const cell = 8;
  const sq = 6.8;
  const ox = 44;
  const oy = 50;

  const portraitShades =
    mode === 'dark'
      ? [null, '#F5DDD9', '#D6A19E', '#A86264', '#6E2E33', '#3D1518', '#1C0A0C']
      : [null, '#E7C1BC', '#C7807D', '#943F42', '#5E1E22', '#310F11', '#140607'];

  // Avatar pixels materialize row-by-row right behind the biometric laser scanner
  const avatarParts = [];
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const level = avatarGrid[y][x];
      if (level === 0) continue; // Background completely OFF
      const fill = portraitShades[level] || portraitShades[6];
      const delay = (0.08 + y * 0.028 + Math.abs(x - 20) * 0.004).toFixed(2);
      avatarParts.push(
        `<rect class="sq bio-px" x="${(ox + x * cell).toFixed(1)}" y="${(oy + y * cell).toFixed(1)}" width="${sq}" height="${sq}" rx="1.4" fill="${fill}" style="animation-delay:${delay}s"/>`
      );
    }
  }

  // Right: 5x7 pixel font name with Matrix rain background & holographic energy ripple
  const cols = 48;
  const rows = 9;
  const gx = 414;
  const gy = 86;
  const gStep = 17;
  const gSize = 13.5;

  const nameBitmap = new Set();
  const totalNameCols = firstName.length * 6 - 1;
  const startCol = Math.max(0, Math.floor((cols - totalNameCols) / 2));

  for (let i = 0; i < firstName.length; i++) {
    const glyph = FONT_5X7[firstName[i]] || FONT_5X7[' '];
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
      const colSeed = seededRand(c * 29 + 11);
      const baseFill = palette.squares[colSeed > 0.65 ? 2 : 1];

      if (isLetter) {
        const enterDelay = (0.18 + c * 0.024).toFixed(2);
        const rippleDelay = (c * 0.065 + r * 0.04).toFixed(2);
        const litColor = palette.squares[mode === 'dark' ? 4 : 3];
        gridParts.push(
          `<rect x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${palette.squares[0]}" opacity="0.45"/>` +
            `<g class="name-enter" style="animation-delay:${enterDelay}s">` +
            `<rect class="name-wave" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${litColor}" style="animation-delay:${rippleDelay}s"/>` +
            `</g>`
        );
      } else {
        // Matrix digital rain: staggered top-to-bottom column drops
        const rainDelay = ((colSeed * 4.2 + r * 0.16) % 4.5).toFixed(2);
        gridParts.push(
          `<rect class="rain-sq" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${baseFill}" style="animation-delay:${rainDelay}s"/>`
        );
      }
    }
  }

  const laserColor = palette.squares[mode === 'dark' ? 4 : 3];
  const cursorX = Math.round(414 + location.length * 10.3 + 8);

  const defs = `
    <clipPath id="avatar-box">
      <rect x="${ox}" y="${oy}" width="320" height="320" rx="12"/>
    </clipPath>
    <linearGradient id="laser-grad" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${laserColor}" stop-opacity="0"/>
      <stop offset="48%" stop-color="${laserColor}" stop-opacity="0.9"/>
      <stop offset="52%" stop-color="#FFFFFF" stop-opacity="0.95"/>
      <stop offset="100%" stop-color="${laserColor}" stop-opacity="0"/>
    </linearGradient>
    <filter id="hdr-glow" x="-20%" y="-40%" width="140%" height="180%">
      <feGaussianBlur stdDeviation="3.5" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const extraCss = `
    @keyframes bioReveal {
      0% { opacity: 0; transform: scale(0.15); }
      72% { opacity: 1; transform: scale(1.16); }
      100% { opacity: 1; transform: scale(1); }
    }
    @keyframes laserSweep {
      0% { transform: translateY(-28px); opacity: 0; }
      5% { opacity: 1; }
      22% { transform: translateY(336px); opacity: 0.95; }
      25%, 100% { transform: translateY(336px); opacity: 0; }
    }
    @keyframes nameEnter {
      0% { opacity: 0; transform: scale(0.25); }
      68% { opacity: 1; transform: scale(1.14); }
      100% { opacity: 1; transform: scale(1); }
    }
    @keyframes nameWave {
      0%, 72%, 100% { opacity: 1; transform: scale(1); }
      82% { opacity: 0.52; transform: scale(0.82); }
      90% { opacity: 1; transform: scale(1.12); }
    }
    @keyframes matrixRain {
      0%, 62%, 100% { opacity: 0.16; }
      74% { opacity: 0.82; }
      86% { opacity: 0.28; }
    }
    @keyframes cursorBlink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    .bio-px { transform-box: fill-box; transform-origin: center; animation: bioReveal 0.45s cubic-bezier(.22,1,.36,1) both; }
    .scan-beam { animation: laserSweep 6.2s cubic-bezier(.35,0,.25,1) infinite; }
    .name-enter { transform-box: fill-box; transform-origin: center; animation: nameEnter 0.65s cubic-bezier(.22,1,.36,1) both; }
    .name-wave { transform-box: fill-box; transform-origin: center; animation: nameWave 4.6s ease-in-out infinite; }
    .rain-sq { animation: matrixRain 4.5s ease-in-out infinite; }
    .cursor-blk { animation: cursorBlink 1.05s steps(1) infinite; }
  `;

  const body = `
    <g clip-path="url(#avatar-box)">
      <g>${avatarParts.join('')}</g>
      <rect class="scan-beam" x="${ox}" y="${oy}" width="320" height="22" fill="url(#laser-grad)" filter="url(#hdr-glow)"/>
    </g>
    <g>${gridParts.join('')}</g>
    <text class="txt fade-in" x="414" y="302" font-size="24" font-weight="700" style="animation-delay:0.65s">${esc(truncate(role, 54))}</text>
    <g class="fade-in" style="animation-delay:0.88s">
      <text class="muted" x="414" y="340" font-size="17">${esc(location)}</text>
      <rect class="cursor-blk" x="${cursorX}" y="325" width="9" height="17" rx="1.5" fill="${laserColor}"/>
    </g>
  `;

  return wrapSvg({
    width: 1280,
    height: 420,
    palette,
    defs,
    extraCss,
    body,
    textUsed: `${role}${location}`,
  });
}

// ---------- 2. About Card (Fiber-Optic Data Conduit + HEAD Sonar Shockwave) ----------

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
    const delay = (0.18 + idx * 0.2).toFixed(2);
    const headTag = idx === 0 ? ' (HEAD -> main)' : '';
    const dotColor = idx === 0 ? palette.squares[4] : palette.squares[3];

    const sonarRing =
      idx === 0
        ? `<rect class="sonar-ring" x="46" y="${y - 7}" width="14" height="14" rx="4" fill="none" stroke="${palette.squares[4]}" stroke-width="2.2"/>`
        : '';

    return `
      <g class="slide-in" style="animation-delay:${delay}s">
        ${sonarRing}
        <rect x="46" y="${y - 7}" width="14" height="14" rx="3.5" fill="${dotColor}"/>
        <text x="78" y="${y + 5}" font-size="15" font-weight="700" fill="${palette.squares[3]}">${hash}</text>
        <text x="156" y="${y + 5}" font-size="15" font-weight="700" fill="${palette.squares[4]}">${esc(headTag)}</text>
        <text x="${idx === 0 ? 314 : 160}" y="${y + 5}" font-size="16" class="txt">${esc(truncate(item.message, idx === 0 ? 64 : 76))}</text>
        <text x="1236" y="${y + 5}" text-anchor="end" font-size="14" class="muted">${esc(item.date)}</text>
      </g>
    `;
  });

  const defs = `
    <filter id="git-glow" x="-80%" y="-20%" width="260%" height="140%">
      <feGaussianBlur stdDeviation="3" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const packetGap = lineLen + 56;
  const extraCss = `
    @keyframes drawBranch {
      0% { stroke-dashoffset: ${lineLen}; }
      100% { stroke-dashoffset: 0; }
    }
    @keyframes dataPacket {
      0% { stroke-dashoffset: ${lineLen + 28}; opacity: 0; }
      10% { opacity: 1; }
      72% { stroke-dashoffset: -28; opacity: 1; }
      82%, 100% { stroke-dashoffset: -28; opacity: 0; }
    }
    @keyframes sonarPing {
      0%, 62% { transform: scale(1); opacity: 0; }
      68% { transform: scale(1.05); opacity: 0.95; }
      100% { transform: scale(2.8); opacity: 0; }
    }
    .branch-line { stroke-dasharray: ${lineLen}; animation: drawBranch 0.95s cubic-bezier(.22,1,.36,1) both; }
    .fiber-packet { stroke-dasharray: 28 ${packetGap}; animation: dataPacket 3.2s cubic-bezier(.4,0,.2,1) infinite; }
    .sonar-ring { transform-box: fill-box; transform-origin: center; animation: sonarPing 3.2s ease-out infinite; }
  `;

  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">ABOUT  ·  git log --graph</text>
    <line class="branch-line" x1="53" y1="${lineStartY}" x2="53" y2="${lineEndY}" stroke="${palette.squares[2]}" stroke-width="3" stroke-linecap="round"/>
    <line class="fiber-packet" x1="53" y1="${lineEndY}" x2="53" y2="${lineStartY}" stroke="${palette.squares[4]}" stroke-width="3.6" stroke-linecap="round" filter="url(#git-glow)"/>
    ${rows.join('')}
  `;

  const textUsed =
    'ABOUT · git log --graph (HEAD -> main)' +
    items.map((i) => `${shortHash(`${i.date}:${i.message}`)}${i.message}${i.date}`).join('');

  return wrapSvg({ width: 1280, height, palette, defs, extraCss, body, textUsed });
}

// ---------- 3. Stack Card (3D Mechanical Keycap Press + Holographic Foil + OG Orbiting Border) ----------

async function renderStack(config, palette, mode) {
  const tools = (config.stack || []).slice(0, 16);
  const cols = tools.length <= 10 ? 5 : 8;
  const rows = Math.max(1, Math.ceil(tools.length / cols));
  const gap = cols === 5 ? 18 : 14;
  const startX = 44;
  const startY = 76;
  const innerW = 1280 - startX * 2;
  const tileW = Math.floor((innerW - gap * (cols - 1)) / cols);
  const tileH = cols === 5 ? 108 : 96;
  const faceH = tileH - 6;
  const perim = Math.round(2 * (tileW + faceH) - 18);
  const height = startY + rows * (tileH + gap) + 30;

  const defs = [
    `<linearGradient id="holo-sheen" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
      <stop offset="45%" stop-color="#FFFFFF" stop-opacity="${mode === 'dark' ? '0.24' : '0.68'}"/>
      <stop offset="55%" stop-color="#FFFFFF" stop-opacity="${mode === 'dark' ? '0.24' : '0.68'}"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>`,
  ];

  const tiles = tools.map((tool, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = startX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const enterDelay = (0.06 + (r + c) * 0.07).toFixed(2);
    const waveDelay = (i * 0.42).toFixed(2);
    const orbitDelay = (i * 0.35).toFixed(2);
    const { path: iconPath, color } = getBrandInfo(tool, mode);

    const faceTop = mode === 'dark' ? '#25181B' : '#FFFFFF';
    const faceBot = mode === 'dark' ? '#160D0F' : '#F4E8E2';
    const baseColor = mode === 'dark' ? shiftHex(color, -68) : shiftHex(color, -32);
    const shadowFill = mode === 'dark' ? '#050203' : '#C4ACA6';
    const labelFont = tool.length > 18 ? 11 : 13;
    const displayLabel = truncate(tool, cols === 5 ? 28 : 13);

    defs.push(`
      <clipPath id="tile-clip-${i}">
        <rect x="${x}" y="${y}" width="${tileW}" height="${faceH}" rx="14"/>
      </clipPath>
      <linearGradient id="tile-face-${i}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="${faceTop}"/>
        <stop offset="100%" stop-color="${faceBot}"/>
      </linearGradient>
      <linearGradient id="tile-topgloss-${i}" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#FFFFFF" stop-opacity="${mode === 'dark' ? '0.16' : '0.88'}"/>
        <stop offset="60%" stop-color="#FFFFFF" stop-opacity="0"/>
      </linearGradient>
    `);

    const podSize = 46;
    const podX = x + tileW / 2 - podSize / 2;
    const podY = y + 14;
    const iconX = podX + 11;
    const iconY = podY + 11;

    return `
      <g class="tile-enter" style="animation-delay:${enterDelay}s">
        <rect class="tile-shadow" x="${x + 3}" y="${y + 10}" width="${tileW - 6}" height="${faceH}" rx="14" fill="${shadowFill}" opacity="0.48" style="animation-delay:${waveDelay}s"/>
        <rect x="${x}" y="${y + 6}" width="${tileW}" height="${faceH}" rx="14" fill="${baseColor}"/>
        <g class="keycap-press" style="animation-delay:${waveDelay}s">
          <g clip-path="url(#tile-clip-${i})">
            <rect x="${x}" y="${y}" width="${tileW}" height="${faceH}" rx="14" fill="url(#tile-face-${i})"/>
            <rect x="${x + 1.5}" y="${y + 1.5}" width="${tileW - 3}" height="${Math.round(faceH * 0.46)}" rx="12" fill="url(#tile-topgloss-${i})"/>
            <g class="foil-glare" style="animation-delay:${waveDelay}s">
              <polygon points="${x - 80},${y - 10} ${x - 24},${y - 10} ${x - 62},${y + faceH + 10} ${x - 118},${y + faceH + 10}" fill="url(#holo-sheen)"/>
            </g>
          </g>
          <rect x="${x}" y="${y}" width="${tileW}" height="${faceH}" rx="14" fill="none" stroke="${color}" stroke-opacity="${mode === 'dark' ? '0.35' : '0.32'}" stroke-width="1.5"/>
          <rect class="orbit-beam" x="${x}" y="${y}" width="${tileW}" height="${faceH}" rx="14" fill="none" stroke="${color}" stroke-width="2.2" stroke-linecap="round" style="animation-delay:${orbitDelay}s"/>
          <rect x="${podX}" y="${podY}" width="${podSize}" height="${podSize}" rx="12" fill="${color}" fill-opacity="${mode === 'dark' ? '0.18' : '0.14'}" stroke="${color}" stroke-opacity="0.42" stroke-width="1.1"/>
          <g class="icon-kinetic" style="animation-delay:${waveDelay}s">
            <g transform="translate(${iconX}, ${iconY}) scale(1)">
              <path d="${iconPath}" fill="${color}"/>
            </g>
          </g>
          <text x="${x + tileW / 2}" y="${y + faceH - 18}" text-anchor="middle" font-size="${labelFont}" font-weight="700" class="txt">${esc(displayLabel)}</text>
          <rect x="${x + tileW / 2 - 24}" y="${y + faceH - 8}" width="48" height="3" rx="1.5" fill="${color}" opacity="0.9"/>
        </g>
      </g>
    `;
  });

  const extraCss = `
    @keyframes tileEnter3d {
      0% { opacity: 0; transform: translateY(22px) scale(0.88); }
      72% { opacity: 1; transform: translateY(-4px) scale(1.03); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }
    @keyframes keycapPress {
      0%, 10%, 34%, 100% { transform: translateY(0); }
      17% { transform: translateY(4px); }
      24% { transform: translateY(-2.5px); }
    }
    @keyframes shadowCompress {
      0%, 10%, 34%, 100% { opacity: 0.48; transform: scaleX(1); }
      17% { opacity: 0.24; transform: scaleX(0.95); }
    }
    @keyframes foilSweep {
      0%, 12% { transform: translateX(0); opacity: 0; }
      16% { opacity: 1; }
      32% { transform: translateX(${tileW + 170}px); opacity: 0.9; }
      36%, 100% { transform: translateX(${tileW + 170}px); opacity: 0; }
    }
    @keyframes iconPop {
      0%, 14%, 36%, 100% { transform: scale(1) rotate(0deg); }
      20% { transform: scale(1.22) rotate(-8deg); }
      27% { transform: scale(1.1) rotate(6deg); }
    }
    @keyframes borderOrbit {
      0% { stroke-dashoffset: ${perim}; }
      100% { stroke-dashoffset: 0; }
    }
    .tile-enter { transform-box: fill-box; transform-origin: center; animation: tileEnter3d 0.72s cubic-bezier(.22,1,.36,1) both; }
    .keycap-press { animation: keycapPress 5.4s cubic-bezier(.34,1.56,.64,1) infinite; }
    .tile-shadow { transform-box: fill-box; transform-origin: center; animation: shadowCompress 5.4s ease-in-out infinite; }
    .foil-glare { animation: foilSweep 5.4s ease-in-out infinite; }
    .icon-kinetic { transform-box: fill-box; transform-origin: center; animation: iconPop 5.4s cubic-bezier(.22,1,.36,1) infinite; }
    .orbit-beam { stroke-dasharray: 64 ${perim - 64}; animation: borderOrbit 4.2s linear infinite; }
  `;

  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">STACK  ·  ${tools.length} SKILLS</text>
    ${tiles.join('')}
  `;

  return wrapSvg({
    width: 1280,
    height,
    palette,
    defs: defs.join(''),
    extraCss,
    body,
    textUsed: `STACK · ${tools.length} SKILLS ${tools.join(' ')}`,
  });
}

// ---------- 4. Stats Card (Hydraulic Equalizer + Upward Energy Surge) ----------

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
      const enterDelay = (idx * 0.1 + b * 0.045).toFixed(2);
      const surgeDelay = (idx * 0.38 + b * 0.12).toFixed(2);
      blocks.push(
        `<g class="drop-blk" style="animation-delay:${enterDelay}s">` +
          `<rect class="surge-blk" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3.5" fill="${palette.squares[shadeIdx]}" style="animation-delay:${surgeDelay}s"/>` +
          `</g>`
      );
    }

    const labelTopY = baseY - count * (blockH + blockGap) - 12;
    const numDelay = (idx * 0.1 + count * 0.045 + 0.08).toFixed(2);

    return `
      ${blocks.join('')}
      <text class="txt fade-in" x="${x + blockW / 2}" y="${labelTopY}" text-anchor="middle" font-size="16" font-weight="700" style="animation-delay:${numDelay}s">${esc(fmtNum(item.value))}</text>
      <text class="muted" x="${x + blockW / 2}" y="298" text-anchor="middle" font-size="13">${item.label}</text>
    `;
  });

  const extraCss = `
    @keyframes dropBlock {
      0% { opacity: 0; transform: translateY(-28px) scaleY(0.6); }
      100% { opacity: 1; transform: translateY(0) scaleY(1); }
    }
    @keyframes energySurge {
      0%, 66%, 100% { opacity: 1; transform: scaleX(1); }
      78% { opacity: 0.55; transform: scaleX(1.07); }
      88% { opacity: 1; transform: scaleX(1); }
    }
    .drop-blk { animation: dropBlock 0.55s cubic-bezier(.22,1,.36,1) both; }
    .surge-blk { transform-box: fill-box; transform-origin: center; animation: energySurge 3.4s ease-in-out infinite; }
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

// ---------- 5. Languages Card (Diagonal Shockwave Waffle Matrix) ----------

async function renderLanguages(data, palette) {
  const langs = (data.languages || []).slice(0, 5);
  const sumPct = langs.reduce((a, b) => a + b.percent, 0) || 1;
  const counts = langs.map((l) => Math.max(1, Math.round((l.percent / sumPct) * 100)));

  const diff = 100 - counts.reduce((a, b) => a + b, 0);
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
    const enterDelay = ((r + c) * 0.042).toFixed(2);
    const waveDelay = ((r + c) * 0.11).toFixed(2);
    gridRects.push(
      `<g class="sq-pop" style="animation-delay:${enterDelay}s">` +
        `<rect class="prism-sq" x="${ox + c * step}" y="${oy + r * step}" width="${size}" height="${size}" rx="4" fill="${cells[i]}" style="animation-delay:${waveDelay}s"/>` +
        `</g>`
    );
  }

  const legend = langs.map((lang, idx) => {
    const y = 104 + idx * 42;
    const delay = (0.25 + idx * 0.12).toFixed(2);
    return `
      <g class="slide-in" style="animation-delay:${delay}s">
        <rect x="304" y="${y - 13}" width="15" height="15" rx="4" fill="${shades[idx % shades.length]}"/>
        <text x="330" y="${y}" font-size="16" font-weight="700" class="txt">${esc(truncate(lang.name, 14))}</text>
        <text x="594" y="${y}" text-anchor="end" font-size="15" class="muted">${counts[idx]}%</text>
      </g>
    `;
  });

  const extraCss = `
    @keyframes prismWave {
      0%, 72%, 100% { transform: scale(1); opacity: 1; }
      84% { transform: scale(0.76); opacity: 0.62; }
      92% { transform: scale(1.08); opacity: 1; }
    }
    .prism-sq { transform-box: fill-box; transform-origin: center; animation: prismWave 4.8s ease-in-out infinite; }
  `;

  const body = `
    <text x="34" y="44" font-size="14" font-weight="700" class="muted">LANGUAGES  ·  1 SQUARE = 1%</text>
    ${data.isSample ? sampleBadge(palette, 496, 26) : ''}
    ${gridRects.join('')}
    ${legend.join('')}
  `;

  const textUsed =
    'LANGUAGES · 1 SQUARE = 1% Sample data %' +
    langs.map((l, i) => `${l.name} ${counts[i]}%`).join(' ');

  return wrapSvg({ width: 630, height: 340, palette, extraCss, body, textUsed });
}

// ---------- 6. Streak Card (Burning Plasma Fuse Along Longest Streak) ----------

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
  const baseCells = [];
  const streakCells = [];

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
        const enterDelay = (0.35 + streakDayIdx * 0.04).toFixed(2);
        const fuseDelay = (streakDayIdx * 0.1).toFixed(2);
        streakDayIdx += 1;
        baseCells.push(
          `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${palette.squares[1]}"/>`
        );
        streakCells.push(
          `<g class="sq-pop" style="animation-delay:${enterDelay}s">` +
            `<rect class="plasma-sq" x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${fill}" style="animation-delay:${fuseDelay}s"/>` +
            `</g>`
        );
      } else {
        const delay = (wIdx * 0.012).toFixed(2);
        baseCells.push(
          `<rect class="sq sq-pop" x="${x}" y="${y}" width="${size}" height="${size}" rx="3" fill="${fill}" style="animation-delay:${delay}s"/>`
        );
      }
    });
  });

  const defs = `
    <filter id="streak-glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="2.4" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const extraCss = `
    @keyframes plasmaFuse {
      0%, 66%, 100% { transform: scale(1); opacity: 0.92; }
      78% { transform: scale(1.26); opacity: 1; }
      90% { transform: scale(0.92); opacity: 0.72; }
    }
    .plasma-sq { transform-box: fill-box; transform-origin: center; animation: plasmaFuse 3.2s ease-in-out infinite; }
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
    ${baseCells.join('')}
    <g filter="url(#streak-glow)">${streakCells.join('')}</g>
    <line x1="918" y1="74" x2="918" y2="254" stroke="${palette.border}" stroke-width="1.5"/>

    <g class="fade-in" style="animation-delay:0.25s">
      <text x="${statsX}" y="98" font-size="13" class="muted">TOTAL CONTRIBUTIONS</text>
      <text x="${statsX}" y="128" font-size="28" font-weight="700" class="txt">${esc(fmtNum(data.contributions.total))}</text>
    </g>

    <g class="fade-in" style="animation-delay:0.45s">
      <text x="${statsX}" y="168" font-size="13" class="muted">CURRENT STREAK</text>
      <text x="${statsX}" y="194" font-size="22" font-weight="700" fill="${palette.squares[3]}">${streaks.current} days</text>
      <text x="${statsX + 128}" y="194" font-size="12" class="muted">${esc(currentRange)}</text>
    </g>

    <g class="fade-in" style="animation-delay:0.65s">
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

  return wrapSvg({ width: 1280, height: 300, palette, defs, extraCss, body, textUsed });
}

// ---------- 7. Projects Heading + Project Cards (Orbiting Perimeter Laser + Live Beacon) ----------

async function renderProjectsHeading(palette) {
  const squares = Array.from({ length: 12 }, (_, i) => {
    const shade = palette.squares[(i % 4) + 1];
    const delay = (i * 0.08).toFixed(2);
    return `<rect class="sq wave-sq" x="${1020 + i * 18}" y="34" width="13" height="13" rx="3" fill="${shade}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const extraCss = `
    @keyframes waveDot {
      0%, 100% { transform: translateY(0) scale(1); opacity: 0.65; }
      50% { transform: translateY(-5px) scale(1.18); opacity: 1; }
    }
    .wave-sq { transform-box: fill-box; transform-origin: center; animation: waveDot 2.2s ease-in-out infinite; }
  `;

  const body = `
    <text x="44" y="48" font-size="16" font-weight="700" class="txt">FEATURED PROJECTS</text>
    <text x="242" y="48" font-size="13" class="muted">click any card to open repository</text>
    ${squares}
  `;

  return wrapSvg({
    width: 1280,
    height: 82,
    palette,
    extraCss,
    body,
    textUsed: 'FEATURED PROJECTS click any card to open repository',
  });
}

async function renderProjectCard(project, index, palette, mode) {
  const tags = (project.tags || []).slice(0, 3);
  const desc = truncate(project.description || '', 84);
  const line1 = desc.slice(0, 44);
  const line2 = desc.slice(44);
  const langBrand = getBrandInfo(project.language || 'Code', mode);

  let tagX = 34;
  const tagEls = tags.map((tag, i) => {
    const w = Math.max(58, tag.length * 9 + 22);
    const el = `<g class="fade-in" style="animation-delay:${(0.32 + i * 0.08).toFixed(2)}s">
      <rect x="${tagX}" y="158" width="${w}" height="28" rx="7" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${tagX + w / 2}" y="177" text-anchor="middle" font-size="12" font-weight="700" class="muted">${esc(tag)}</text>
    </g>`;
    tagX += w + 10;
    return el;
  });

  const cornerSq = Array.from({ length: 4 }, (_, i) => {
    const delay = (i * 0.14).toFixed(2);
    return `<rect class="sq corner-pulse" x="${532 + i * 16}" y="30" width="12" height="12" rx="3" fill="${palette.squares[i + 1]}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const perim = 1650;
  const defs = `
    <clipPath id="proj-clip">
      <rect x="2" y="2" width="626" height="210" rx="17"/>
    </clipPath>
    <linearGradient id="proj-sheen" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
      <stop offset="50%" stop-color="#FFFFFF" stop-opacity="${mode === 'dark' ? '0.09' : '0.45'}"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
    <filter id="proj-glow" x="-10%" y="-10%" width="120%" height="120%">
      <feGaussianBlur stdDeviation="2.5" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const extraCss = `
    @keyframes projLaser {
      0% { stroke-dashoffset: ${perim}; }
      100% { stroke-dashoffset: 0; }
    }
    @keyframes liveSonar {
      0% { transform: scale(1); opacity: 0.9; }
      100% { transform: scale(2.8); opacity: 0; }
    }
    @keyframes projSheen {
      0%, 55% { transform: translateX(0); opacity: 0; }
      62% { opacity: 1; }
      86% { transform: translateX(840px); opacity: 0.9; }
      92%, 100% { transform: translateX(840px); opacity: 0; }
    }
    @keyframes cornerWave {
      0%, 70%, 100% { transform: scale(1); opacity: 0.78; }
      84% { transform: scale(1.24); opacity: 1; }
    }
    .proj-laser { stroke-dasharray: 140 ${perim - 140}; animation: projLaser 4.8s linear infinite; }
    .live-ring { transform-box: fill-box; transform-origin: center; animation: liveSonar 2.2s ease-out infinite; }
    .proj-glare { animation: projSheen 6.5s ease-in-out infinite; }
    .corner-pulse { transform-box: fill-box; transform-origin: center; animation: cornerWave 3s ease-in-out infinite; }
  `;

  const body = `
    <g clip-path="url(#proj-clip)">
      <g class="proj-glare">
        <polygon points="-140,0 -40,0 -110,214 -210,214" fill="url(#proj-sheen)"/>
      </g>
    </g>
    <rect class="proj-laser" x="1" y="1" width="628" height="212" rx="18" fill="none" stroke="${palette.squares[4]}" stroke-width="2.4" stroke-linecap="round" filter="url(#proj-glow)"/>
    ${cornerSq}
    <g class="fade-in" style="animation-delay:0.1s">
      <circle class="live-ring" cx="42" cy="39" r="5.5" fill="none" stroke="${palette.squares[4]}" stroke-width="1.8"/>
      <circle cx="42" cy="39" r="5" fill="${palette.squares[4]}"/>
      <text class="txt" x="58" y="46" font-size="22" font-weight="700">${esc(truncate(project.name, 26))}</text>
    </g>
    <text class="muted fade-in" x="34" y="88" font-size="15" style="animation-delay:0.2s">${esc(line1)}</text>
    ${line2 ? `<text class="muted fade-in" x="34" y="112" font-size="15" style="animation-delay:0.26s">${esc(line2)}</text>` : ''}
    ${tagEls.join('')}
    <g class="fade-in" style="animation-delay:0.45s">
      <rect x="478" y="165" width="12" height="12" rx="3" fill="${langBrand.color}"/>
      <text x="498" y="176" font-size="13" font-weight="700" class="txt">${esc(truncate(project.language || 'Code', 12))}</text>
    </g>
  `;

  return wrapSvg({
    width: 630,
    height: 214,
    palette,
    defs,
    extraCss,
    body,
    textUsed: `${project.name} ${desc} ${tags.join(' ')} ${project.language || 'Code'}`,
  });
}

// ---------- 8. Link Button Cards (3D Arcade Press + Metallic Sheen + Kinetic Icon & Arrow) ----------

async function renderLinkCard(link, index, palette, mode) {
  const key = String(link.icon || link.label || '').trim().toLowerCase();
  const brand = getBrandInfo(key, mode);
  const enterDelay = (0.1 + index * 0.12).toFixed(2);
  const waveDelay = (index * 1.4).toFixed(2);

  let topColor;
  let botColor;
  let baseColor;
  let borderColor;

  if (key.includes('github')) {
    topColor = '#343B46';
    botColor = '#181C22';
    baseColor = '#07090D';
    borderColor = mode === 'dark' ? '#525B66' : '#24292F';
  } else if (key.includes('linkedin')) {
    topColor = '#1B86EE';
    botColor = '#0A66C2';
    baseColor = '#003D7A';
    borderColor = '#4BA3FA';
  } else {
    topColor = shiftHex(brand.rawHex, 24);
    botColor = brand.rawHex;
    baseColor = shiftHex(brand.rawHex, -48);
    borderColor = shiftHex(brand.rawHex, 44);
  }

  const defs = `
    <clipPath id="btn-clip-${index}">
      <rect x="4" y="3" width="297" height="68" rx="16"/>
    </clipPath>
    <linearGradient id="link-face-${index}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${topColor}"/>
      <stop offset="100%" stop-color="${botColor}"/>
    </linearGradient>
    <linearGradient id="link-gloss-${index}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.3"/>
      <stop offset="60%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="btn-sheen-${index}" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0"/>
      <stop offset="50%" stop-color="#FFFFFF" stop-opacity="0.45"/>
      <stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  `;

  const extraCss = `
    @keyframes btnSwitchPress {
      0%, 14%, 44%, 100% { transform: translateY(0); }
      22% { transform: translateY(4px); }
      32% { transform: translateY(-2px); }
    }
    @keyframes btnShadowDip {
      0%, 14%, 44%, 100% { opacity: ${mode === 'dark' ? '0.48' : '0.24'}; transform: scaleX(1); }
      22% { opacity: 0.14; transform: scaleX(0.95); }
    }
    @keyframes btnSheenSweep {
      0%, 14% { transform: translateX(0); opacity: 0; }
      20% { opacity: 1; }
      44% { transform: translateX(420px); opacity: 0.9; }
      48%, 100% { transform: translateX(420px); opacity: 0; }
    }
    @keyframes btnIconKick {
      0%, 18%, 48%, 100% { transform: scale(1) rotate(0deg); }
      26% { transform: scale(1.22) rotate(-10deg); }
      35% { transform: scale(1.08) rotate(6deg); }
    }
    @keyframes arrowKinetic {
      0%, 100% { transform: translateX(0); opacity: 0.85; }
      50% { transform: translateX(6px); opacity: 1; }
    }
    .btn-press { animation: btnSwitchPress 4.4s cubic-bezier(.34,1.56,.64,1) infinite; }
    .btn-shadow { transform-box: fill-box; transform-origin: center; animation: btnShadowDip 4.4s ease-in-out infinite; }
    .btn-glare { animation: btnSheenSweep 4.4s ease-in-out infinite; }
    .btn-icon { transform-box: fill-box; transform-origin: center; animation: btnIconKick 4.4s ease-in-out infinite; }
    .arrow-move { animation: arrowKinetic 1.8s ease-in-out infinite; }
  `;

  const body = `
    <g class="fade-in" style="animation-delay:${enterDelay}s">
      <rect class="btn-shadow" x="6" y="14" width="293" height="68" rx="16" fill="#000000" style="animation-delay:${waveDelay}s"/>
      <rect x="4" y="9" width="297" height="68" rx="16" fill="${baseColor}"/>
      <g class="btn-press" style="animation-delay:${waveDelay}s">
        <g clip-path="url(#btn-clip-${index})">
          <rect x="4" y="3" width="297" height="68" rx="16" fill="url(#link-face-${index})"/>
          <rect x="6" y="5" width="293" height="31" rx="14" fill="url(#link-gloss-${index})"/>
          <g class="btn-glare" style="animation-delay:${waveDelay}s">
            <polygon points="-70,0 -15,0 -50,76 -105,76" fill="url(#btn-sheen-${index})"/>
          </g>
        </g>
        <rect x="4" y="3" width="297" height="68" rx="16" fill="none" stroke="${borderColor}" stroke-width="1.5"/>
        <rect x="18" y="15" width="44" height="44" rx="11" fill="#FFFFFF" fill-opacity="0.16" stroke="#FFFFFF" stroke-opacity="0.3" stroke-width="1"/>
        <g class="btn-icon" style="animation-delay:${waveDelay}s">
          <g transform="translate(28, 25) scale(1)">
            <path d="${brand.path}" fill="#FFFFFF"/>
          </g>
        </g>
        <text x="80" y="44" font-size="19" font-weight="700" fill="#FFFFFF">${esc(link.label)}</text>
        <g class="arrow-move">
          <text x="276" y="44" text-anchor="end" font-size="21" font-weight="700" fill="#FFFFFF">→</text>
        </g>
      </g>
    </g>
  `;

  return wrapSvg({
    width: 305,
    height: 86,
    palette,
    defs,
    extraCss,
    body,
    textUsed: `${link.label} →`,
    hideFrame: true,
  });
}

// ---------- 9. Footer Card (Warp-Speed Plasma Commit Stream) ----------

async function renderFooter(palette) {
  const bars = 28;
  const barEls = Array.from({ length: bars }, (_, i) => {
    const shade = palette.squares[Math.min(4, Math.floor((i / bars) * 4) + 1)];
    const enterDelay = (0.08 + i * 0.025).toFixed(2);
    const warpDelay = (i * 0.065).toFixed(2);
    return `<g class="sq-pop" style="animation-delay:${enterDelay}s">
      <rect class="warp-bar" x="${356 + i * 20}" y="47" width="15" height="15" rx="3.5" fill="${shade}" style="animation-delay:${warpDelay}s"/>
    </g>`;
  }).join('');

  const defs = `
    <filter id="ft-glow" x="-10%" y="-40%" width="120%" height="180%">
      <feGaussianBlur stdDeviation="2.2" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const extraCss = `
    @keyframes warpPulse {
      0%, 62%, 100% { opacity: 0.35; transform: scale(0.84); }
      74% { opacity: 1; transform: scale(1.25); }
      86% { opacity: 0.72; transform: scale(1); }
    }
    @keyframes ackFlash {
      0%, 68%, 100% { opacity: 0.75; }
      82% { opacity: 1; }
    }
    .warp-bar { transform-box: fill-box; transform-origin: center; animation: warpPulse 2.8s ease-in-out infinite; }
    .ack-txt { animation: ackFlash 2.8s ease-in-out 1.75s infinite; }
  `;

  const body = `
    <text class="txt fade-in" x="44" y="61" font-size="18" font-weight="700" style="animation-delay:0.05s">$ git push origin main</text>
    <g filter="url(#ft-glow)">${barEls}</g>
    <text class="ack-txt" x="1236" y="61" text-anchor="end" font-size="16" font-weight="700" fill="${palette.squares[4]}">Everything up-to-date</text>
  `;

  return wrapSvg({
    width: 1280,
    height: 110,
    palette,
    defs,
    extraCss,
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

  const projectRows = [];
  if (projects.length > 0) {
    projectRows.push(`<p align="center">
${projects
  .slice(0, 2)
  .map((p, i) => linkedPic(p.url, `project-${i + 1}`, p.name, '49%'))
  .join('\n')}
</p>`);
  }
  if (projects.length > 2) {
    projectRows.push(`<p align="center">
${projects
  .slice(2, 4)
  .map((p, i) => linkedPic(p.url, `project-${i + 3}`, p.name, '49%'))
  .join('\n')}
</p>`);
  }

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

${projectRows.join('\n\n')}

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
    await saveCard(`stack-${mode}.svg`, await renderStack(config, palette, mode));
    await saveCard(`stats-${mode}.svg`, await renderStats(data, palette));
    await saveCard(`languages-${mode}.svg`, await renderLanguages(data, palette));
    await saveCard(`streak-${mode}.svg`, await renderStreak(data, palette));
    await saveCard(`projects-heading-${mode}.svg`, await renderProjectsHeading(palette));

    const projects = (config.projects || []).slice(0, 4);
    for (let i = 0; i < projects.length; i++) {
      await saveCard(
        `project-${i + 1}-${mode}.svg`,
        await renderProjectCard(projects[i], i, palette, mode)
      );
    }

    const links = (config.links || []).slice(0, 4);
    for (let i = 0; i < links.length; i++) {
      await saveCard(
        `link-${i + 1}-${mode}.svg`,
        await renderLinkCard(links[i], i, palette, mode)
      );
    }

    await saveCard(`footer-${mode}.svg`, await renderFooter(palette));
  }

  if (!process.env.CI) {
    await writeFile(README_PATH, buildReadme(config), 'utf8');
  }

  console.log(`Rendered all dark & light SVG cards into ${CARDS_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});