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
  const uniqueChars = [...new Set(`${usedText} 0123456789.-—→›[]`)].join('');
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
      { name: 'Python', percent: 48, color: '#3572A5' },
      { name: 'C++', percent: 24, color: '#f34b7d' },
      { name: 'Java', percent: 14, color: '#b07219' },
      { name: 'Shell', percent: 8, color: '#89e051' },
      { name: 'Markdown', percent: 6, color: '#083fa1' },
    ],
  };
}

// ---------- Sharp 40x40 Avatar Grid (Background OFF, Crisp Dark Face Blocks) ----------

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
  <style><![CDATA[
    ${fontCss}
    text { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
    .card-bg { fill: ${palette.card}; stroke: ${palette.border}; stroke-width: 2; }
    .txt { fill: ${palette.text}; }
    .muted { fill: ${palette.muted}; }
    .type-shutter { opacity: 0; }
    @media (prefers-reduced-motion: no-preference) {
      ${extraCss}
    }
  ]]></style>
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

// ---------- 1. Header Card (Magnetic Scatter Implosion + RGB Chromatic Glitch + Typewriter) ----------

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

  // 12 deterministic magnetic scatter trajectories so face blocks implode from all angles
  const vectors = [
    [-58, -44, -48],
    [62, -38, 52],
    [-64, 34, 42],
    [54, 46, -55],
    [0, -62, 35],
    [0, 62, -35],
    [-70, 0, -60],
    [70, 0, 60],
    [-42, -56, 30],
    [46, 52, -30],
    [-48, 50, -40],
    [52, -50, 40],
  ];

  const scatterCss = vectors
    .map(
      ([dx, dy, rot], idx) => `
      @keyframes mag-${idx} {
        0% { opacity: 0; transform: translate(${dx}px, ${dy}px) rotate(${rot}deg) scale(0.18); }
        68% { opacity: 1; transform: translate(${(-dx * 0.06).toFixed(1)}px, ${(-dy * 0.06).toFixed(1)}px) rotate(${(-rot * 0.08).toFixed(1)}deg) scale(1.1); }
        100% { opacity: 1; transform: translate(0, 0) rotate(0deg) scale(1); }
      }
      .s-${idx} { transform-box: fill-box; transform-origin: center; animation: mag-${idx} 0.95s cubic-bezier(.16,1,.3,1) both; }`
    )
    .join('\n');

  // Split avatar into normal rows + 2 narrow glitch-slice bands that twitch horizontally
  const staticAvatar = [];
  const sliceA = [];
  const sliceB = [];

  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const level = avatarGrid[y][x];
      if (level === 0) continue; // Background completely OFF
      const fill = portraitShades[level] || portraitShades[6];
      const vIdx = (x * 7 + y * 13) % vectors.length;
      const distFromCenter = Math.hypot(x - 19.5, y - 19.5);
      const delay = (0.04 + distFromCenter * 0.022).toFixed(2);
      const rect = `<rect class="s-${vIdx}" x="${(ox + x * cell).toFixed(1)}" y="${(oy + y * cell).toFixed(1)}" width="${sq}" height="${sq}" rx="1.4" fill="${fill}" style="animation-delay:${delay}s"/>`;
      if (y >= 11 && y <= 14) {
        sliceA.push(rect);
      } else if (y >= 24 && y <= 26) {
        sliceB.push(rect);
      } else {
        staticAvatar.push(rect);
      }
    }
  }

  // Right: 5x7 pixel font name with RGB Chromatic Aberration Glitch (Cyan + Red + Foreground)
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

  const bgCells = [];
  const letterCyan = [];
  const letterRed = [];
  const letterMain = [];
  const litColor = palette.squares[mode === 'dark' ? 4 : 3];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = gx + c * gStep;
      const y = gy + r * gStep;
      const isLetter = nameBitmap.has(`${c},${r}`);
      const baseFill = palette.squares[seededRand(c * 17 + r * 23) > 0.6 ? 1 : 0];
      bgCells.push(
        `<rect x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${baseFill}" opacity="${isLetter ? '0.35' : '0.42'}"/>`
      );
      if (isLetter) {
        const flipDelay = (0.15 + c * 0.022).toFixed(2);
        letterCyan.push(`<rect x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="#00E5FF"/>`);
        letterRed.push(`<rect x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="#FF1744"/>`);
        letterMain.push(
          `<rect class="flip-px" x="${x}" y="${y}" width="${gSize}" height="${gSize}" rx="3" fill="${litColor}" style="animation-delay:${flipDelay}s"/>`
        );
      }
    }
  }

  const roleTrunc = truncate(role, 54);
  const cursorX = Math.round(414 + location.length * 10.3 + 8);

  const defs = `
    <clipPath id="hdr-avatar-clip">
      <rect x="14" y="16" width="380" height="388" rx="16"/>
    </clipPath>
    <pattern id="crt-lines" width="4" height="6" patternUnits="userSpaceOnUse">
      <rect width="4" height="1.5" fill="${mode === 'dark' ? '#000000' : '#FFFFFF'}" opacity="${mode === 'dark' ? '0.28' : '0.22'}"/>
    </pattern>
  `;

  const extraCss = `
    ${scatterCss}
    @keyframes pixelSlam {
      0% { opacity: 0; transform: scaleY(0.05) skewX(-24deg); }
      72% { opacity: 1; transform: scaleY(1.15) skewX(6deg); }
      100% { opacity: 1; transform: scaleY(1) skewX(0deg); }
    }
    @keyframes glitchCyan {
      0%, 82%, 95%, 100% { transform: translate(0, 0); opacity: 0; }
      84% { transform: translate(-7px, -2px); opacity: 0.85; }
      86% { transform: translate(4px, 1px); opacity: 0.65; }
      88% { transform: translate(-5px, 2px); opacity: 0.9; }
      91% { transform: translate(2px, -1px); opacity: 0.5; }
    }
    @keyframes glitchRed {
      0%, 82%, 95%, 100% { transform: translate(0, 0); opacity: 0; }
      84% { transform: translate(7px, 2px); opacity: 0.85; }
      86% { transform: translate(-4px, -1px); opacity: 0.65; }
      88% { transform: translate(5px, -2px); opacity: 0.9; }
      91% { transform: translate(-2px, 1px); opacity: 0.5; }
    }
    @keyframes glitchMain {
      0%, 82%, 95%, 100% { transform: translate(0, 0); }
      85% { transform: translate(2px, 0); }
      88% { transform: translate(-3px, 0); }
      90% { transform: translate(1px, 0); }
    }
    @keyframes faceTwitchA {
      0%, 83%, 93%, 100% { transform: translateX(0); }
      85% { transform: translateX(6px); }
      88% { transform: translateX(-4px); }
    }
    @keyframes faceTwitchB {
      0%, 84%, 94%, 100% { transform: translateX(0); }
      86% { transform: translateX(-5px); }
      89% { transform: translateX(3px); }
    }
    @keyframes shutterType {
      0% { opacity: 1; transform: scaleX(1); }
      99% { opacity: 1; transform: scaleX(0); }
      100% { opacity: 0; transform: scaleX(0); }
    }
    @keyframes caretBlink {
      0%, 49% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    .flip-px { transform-box: fill-box; transform-origin: center; animation: pixelSlam 0.55s cubic-bezier(.22,1,.36,1) both; }
    .rgb-c { animation: glitchCyan 5.2s steps(1) infinite; }
    .rgb-r { animation: glitchRed 5.2s steps(1) infinite; }
    .rgb-m { animation: glitchMain 5.2s steps(1) infinite; }
    .slice-a { animation: faceTwitchA 5.2s steps(1) infinite; }
    .slice-b { animation: faceTwitchB 5.2s steps(1) infinite; }
    .type-role { transform-box: fill-box; transform-origin: right center; animation: shutterType 1.15s steps(32) 0.55s both; }
    .type-loc { transform-box: fill-box; transform-origin: right center; animation: shutterType 0.55s steps(14) 1.55s both; }
    .caret { animation: caretBlink 0.95s steps(1) infinite; }
  `;

  const body = `
    <g clip-path="url(#hdr-avatar-clip)">
      <g>${staticAvatar.join('')}</g>
      <g class="slice-a">${sliceA.join('')}</g>
      <g class="slice-b">${sliceB.join('')}</g>
    </g>
    <g>${bgCells.join('')}</g>
    <g class="rgb-c">${letterCyan.join('')}</g>
    <g class="rgb-r">${letterRed.join('')}</g>
    <g class="rgb-m">${letterMain.join('')}</g>
    <rect x="${gx}" y="${gy}" width="${cols * gStep}" height="${rows * gStep}" fill="url(#crt-lines)" pointer-events="none"/>

    <text class="txt" x="414" y="302" font-size="24" font-weight="700">${esc(roleTrunc)}</text>
    <rect class="type-shutter type-role" x="412" y="276" width="830" height="36" fill="${palette.card}"/>

    <text class="muted" x="414" y="340" font-size="17">${esc(location)}</text>
    <rect class="type-shutter type-loc" x="412" y="318" width="420" height="30" fill="${palette.card}"/>
    <rect class="caret" x="${cursorX}" y="325" width="9" height="17" rx="1.5" fill="${litColor}"/>
  `;

  return wrapSvg({
    width: 1280,
    height: 420,
    palette,
    defs,
    extraCss,
    body,
    textUsed: `${roleTrunc}${location}`,
  });
}

// ---------- 2. About Card (Curved 2-Lane Git Merge Graph + Stepped Typewriter) ----------

async function renderAbout(config, palette) {
  const items = (config.about || []).slice(0, 5);
  const rowH = 50;
  const height = 108 + items.length * rowH;
  const startY = 100;
  const endY = startY + (items.length - 1) * rowH;
  const midY = startY + Math.floor((endY - startY) / 2);
  const mainLen = Math.max(1, endY - startY);
  const mergePath = `M 52 ${endY} C 88 ${endY}, 88 ${midY + 14}, 88 ${midY} C 88 ${midY - 14}, 88 ${startY}, 52 ${startY}`;
  const mergeLen = Math.round(mainLen * 1.45 + 70);

  const rows = items.map((item, idx) => {
    const y = startY + idx * rowH;
    const hash = shortHash(`${item.date}:${item.message}`);
    const typeDelay = (0.25 + idx * 0.65).toFixed(2);
    const headTag = idx === 0 ? ' (HEAD -> main)' : '';
    const dotColor = idx === 0 ? palette.squares[4] : palette.squares[3];
    const msgX = idx === 0 ? 344 : 190;
    const msgText = truncate(item.message, idx === 0 ? 58 : 72);
    const steps = Math.max(14, Math.min(44, msgText.length));
    const nodeX = idx === 1 ? 88 : 52;

    return `
      <g>
        <circle class="node-pop" cx="${nodeX}" cy="${y}" r="${idx === 0 ? 7.5 : 6}" fill="${dotColor}" stroke="${palette.card}" stroke-width="2" style="animation-delay:${(0.15 + idx * 0.22).toFixed(2)}s"/>
        <text x="110" y="${y + 5}" font-size="15" font-weight="700" fill="${palette.squares[3]}">${hash}</text>
        <text x="186" y="${y + 5}" font-size="15" font-weight="700" fill="${palette.squares[4]}">${esc(headTag)}</text>
        <text x="${msgX}" y="${y + 5}" font-size="16" class="txt">${esc(msgText)}</text>
        <rect class="type-shutter row-type" x="${msgX - 2}" y="${y - 14}" width="${1120 - msgX}" height="26" fill="${palette.card}" style="animation-timing-function:steps(${steps});animation-delay:${typeDelay}s"/>
        <text x="1236" y="${y + 5}" text-anchor="end" font-size="14" class="muted">${esc(item.date)}</text>
      </g>
    `;
  });

  const defs = `
    <filter id="ab-glow" x="-40%" y="-40%" width="180%" height="180%">
      <feGaussianBlur stdDeviation="2.5" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const extraCss = `
    @keyframes drawRail {
      0% { stroke-dashoffset: ${mergeLen}; }
      100% { stroke-dashoffset: 0; }
    }
    @keyframes mergePacket {
      0% { stroke-dashoffset: ${mergeLen + 36}; opacity: 0; }
      8% { opacity: 1; }
      82% { stroke-dashoffset: -36; opacity: 1; }
      92%, 100% { stroke-dashoffset: -36; opacity: 0; }
    }
    @keyframes nodeSnap {
      0% { opacity: 0; transform: scale(0); }
      72% { opacity: 1; transform: scale(1.3); }
      100% { opacity: 1; transform: scale(1); }
    }
    @keyframes peelType {
      0% { opacity: 1; transform: scaleX(1); }
      99% { opacity: 1; transform: scaleX(0); }
      100% { opacity: 0; transform: scaleX(0); }
    }
    .rail-main { stroke-dasharray: ${mainLen}; animation: drawRail 0.8s cubic-bezier(.22,1,.36,1) both; }
    .rail-branch { stroke-dasharray: ${mergeLen}; animation: drawRail 1.1s cubic-bezier(.22,1,.36,1) 0.15s both; }
    .rail-packet { stroke-dasharray: 32 ${mergeLen + 60}; animation: mergePacket 3.8s cubic-bezier(.45,0,.25,1) infinite; }
    .node-pop { transform-box: fill-box; transform-origin: center; animation: nodeSnap 0.45s cubic-bezier(.22,1,.36,1) both; }
    .row-type { transform-box: fill-box; transform-origin: right center; animation: peelType 0.85s both; }
  `;

  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">ABOUT  ·  git log --graph</text>
    <line class="rail-main" x1="52" y1="${startY}" x2="52" y2="${endY}" stroke="${palette.squares[2]}" stroke-width="3" stroke-linecap="round"/>
    <path class="rail-branch" d="${mergePath}" fill="none" stroke="${palette.squares[3]}" stroke-width="2.6" stroke-linecap="round" opacity="0.65"/>
    <path class="rail-packet" d="${mergePath}" fill="none" stroke="${palette.squares[4]}" stroke-width="3.8" stroke-linecap="round" filter="url(#ab-glow)"/>
    ${rows.join('')}
  `;

  const textUsed =
    'ABOUT · git log --graph (HEAD -> main)' +
    items.map((i) => `${shortHash(`${i.date}:${i.message}`)}${i.message}${i.date}`).join('');

  return wrapSvg({ width: 1280, height, palette, defs, extraCss, body, textUsed });
}

// ---------- 3. Stack Card (PCB Signal Bus + 3D Isometric Extruded Tiles + Coin-Flip Icons) ----------

async function renderStack(config, palette, mode) {
  const tools = (config.stack || []).slice(0, 16);
  const cols = tools.length <= 10 ? 5 : 8;
  const rows = Math.max(1, Math.ceil(tools.length / cols));
  const gap = cols === 5 ? 24 : 16;
  const startX = 44;
  const startY = 78;
  const innerW = 1280 - startX * 2;
  const tileW = Math.floor((innerW - gap * (cols - 1)) / cols);
  const tileH = cols === 5 ? 106 : 94;
  const faceH = tileH - 6;
  const height = startY + rows * (tileH + gap) + 22;

  // Printed Circuit Board (PCB) bus wiring between rows and columns behind the 3D tiles
  const busY = rows > 1 ? startY + tileH + Math.floor(gap / 2) : startY + Math.floor(faceH / 2);
  const firstColX = startX + Math.floor(tileW / 2);
  const lastColX = startX + (cols - 1) * (tileW + gap) + Math.floor(tileW / 2);
  const busLen = lastColX - firstColX;

  const pcbStubs = [];
  for (let c = 0; c < cols; c++) {
    const cx = startX + c * (tileW + gap) + Math.floor(tileW / 2);
    const stubTop = startY + Math.floor(faceH / 2);
    const stubBot = rows > 1 ? startY + tileH + gap + Math.floor(faceH / 2) : busY;
    pcbStubs.push(
      `<line x1="${cx}" y1="${stubTop}" x2="${cx}" y2="${stubBot}" stroke="${palette.border}" stroke-width="2"/>`,
      `<circle cx="${cx}" cy="${busY}" r="3.5" fill="${palette.squares[3]}"/>`
    );
  }

  const defs = [
    `<filter id="pcb-glow" x="-20%" y="-80%" width="140%" height="260%">
      <feGaussianBlur stdDeviation="2.5" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>`,
  ];

  const tiles = tools.map((tool, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    const x = startX + c * (tileW + gap);
    const y = startY + r * (tileH + gap);
    const enterDelay = (0.08 + (r + c) * 0.08).toFixed(2);
    // Synced to the PCB electrical signal moving column-by-column
    const triggerDelay = (c * 0.55 + r * 0.25).toFixed(2);
    const { path: iconPath, color } = getBrandInfo(tool, mode);

    const faceTop = mode === 'dark' ? '#24181B' : '#FFFFFF';
    const faceBot = mode === 'dark' ? '#150D0F' : '#F4E9E4';
    const extrudeColor = mode === 'dark' ? shiftHex(color, -58) : shiftHex(color, -26);
    const shadowFill = mode === 'dark' ? '#040203' : '#BEAAA4';
    const labelFont = tool.length > 18 ? 11 : 13;
    const displayLabel = truncate(tool, cols === 5 ? 28 : 13);

    defs.push(`
      <linearGradient id="st-face-${i}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${faceTop}"/>
        <stop offset="100%" stop-color="${faceBot}"/>
      </linearGradient>
    `);

    const podSize = 46;
    const podX = x + tileW / 2 - podSize / 2;
    const podY = y + 13;
    const iconX = podX + 11;
    const iconY = podY + 11;

    return `
      <g class="st-flip-in" style="animation-delay:${enterDelay}s">
        <rect class="iso-shadow" x="${x + 8}" y="${y + 10}" width="${tileW}" height="${faceH}" rx="14" fill="${shadowFill}" opacity="0.42" style="animation-delay:${triggerDelay}s"/>
        <rect x="${x + 5}" y="${y + 6}" width="${tileW}" height="${faceH}" rx="14" fill="${extrudeColor}"/>
        <g class="iso-press" style="animation-delay:${triggerDelay}s">
          <rect x="${x}" y="${y}" width="${tileW}" height="${faceH}" rx="14" fill="url(#st-face-${i})" stroke="${color}" stroke-opacity="${mode === 'dark' ? '0.68' : '0.52'}" stroke-width="1.6"/>
          <path d="M ${x + 14} ${y + 1.2} L ${x + tileW - 14} ${y + 1.2}" stroke="#FFFFFF" stroke-opacity="${mode === 'dark' ? '0.22' : '0.9'}" stroke-width="1.4" stroke-linecap="round"/>
          <rect x="${podX}" y="${podY}" width="${podSize}" height="${podSize}" rx="12" fill="${color}" fill-opacity="${mode === 'dark' ? '0.18' : '0.14'}" stroke="${color}" stroke-opacity="0.45" stroke-width="1.2"/>
          <g class="coin-flip" style="animation-delay:${triggerDelay}s">
            <g transform="translate(${iconX}, ${iconY}) scale(1)">
              <path d="${iconPath}" fill="${color}"/>
            </g>
          </g>
          <text x="${x + tileW / 2}" y="${y + faceH - 18}" text-anchor="middle" font-size="${labelFont}" font-weight="700" class="txt">${esc(displayLabel)}</text>
          <rect x="${x + 22}" y="${y + faceH - 7}" width="${tileW - 44}" height="3" rx="1.5" fill="${color}" opacity="0.88"/>
        </g>
      </g>
    `;
  });

  const extraCss = `
    @keyframes splitFlapIn {
      0% { opacity: 0; transform: scaleY(0.08) skewX(-10deg); }
      72% { opacity: 1; transform: scaleY(1.06) skewX(2deg); }
      100% { opacity: 1; transform: scaleY(1) skewX(0deg); }
    }
    @keyframes isoDiagonalPress {
      0%, 10%, 34%, 100% { transform: translate(0, 0); }
      18% { transform: translate(4.5px, 5.5px); }
      26% { transform: translate(-1.5px, -1.5px); }
    }
    @keyframes isoShadowSnap {
      0%, 10%, 34%, 100% { opacity: 0.42; }
      18% { opacity: 0.14; }
    }
    @keyframes coinSpin {
      0%, 14%, 38%, 100% { transform: scaleX(1); }
      22% { transform: scaleX(0.06); }
      30% { transform: scaleX(-1); }
      34% { transform: scaleX(0.06); }
    }
    @keyframes pcbSignalFwd {
      0% { stroke-dashoffset: ${busLen + 90}; }
      100% { stroke-dashoffset: -90; }
    }
    @keyframes pcbSignalRev {
      0% { stroke-dashoffset: -90; }
      100% { stroke-dashoffset: ${busLen + 90}; }
    }
    .st-flip-in { transform-box: fill-box; transform-origin: center; animation: splitFlapIn 0.65s cubic-bezier(.22,1,.36,1) both; }
    .iso-press { animation: isoDiagonalPress 5.5s cubic-bezier(.34,1.56,.64,1) infinite; }
    .iso-shadow { animation: isoShadowSnap 5.5s ease-in-out infinite; }
    .coin-flip { transform-box: fill-box; transform-origin: center; animation: coinSpin 5.5s ease-in-out infinite; }
    .pcb-fwd { stroke-dasharray: 85 ${busLen + 110}; animation: pcbSignalFwd 2.75s linear infinite; }
    .pcb-rev { stroke-dasharray: 55 ${busLen + 140}; animation: pcbSignalRev 3.6s linear infinite; }
  `;

  const body = `
    <text x="44" y="46" font-size="14" font-weight="700" class="muted">STACK  ·  ${tools.length} SKILLS</text>
    <g>
      ${pcbStubs.join('')}
      <line x1="${firstColX}" y1="${busY}" x2="${lastColX}" y2="${busY}" stroke="${palette.border}" stroke-width="2.5"/>
      <line class="pcb-fwd" x1="${firstColX}" y1="${busY}" x2="${lastColX}" y2="${busY}" stroke="${palette.squares[4]}" stroke-width="3.2" stroke-linecap="round" filter="url(#pcb-glow)"/>
      <line class="pcb-rev" x1="${firstColX}" y1="${busY}" x2="${lastColX}" y2="${busY}" stroke="#06B6D4" stroke-width="2.4" stroke-linecap="round" filter="url(#pcb-glow)"/>
    </g>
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

// ---------- 4. Stats Card (True 3D Isometric Stacked Bricks + Hydraulic Floor-Slot Launch) ----------

async function renderStats(data, palette) {
  const s = data.stats;
  const items = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.prs },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];

  const maxBlocks = 9;
  const logVals = items.map((i) => Math.log10((i.value || 0) + 1));
  const maxLog = Math.max(1, ...logVals);

  const colW = 108;
  const startX = 48;
  const baseY = 264;
  const blockW = 48;
  const blockH = 12;
  const stepY = 17;
  const isoDx = 11;
  const isoDy = 6;

  const towers = items.map((item, idx) => {
    const x = startX + idx * colW;
    const count =
      item.value > 0
        ? Math.max(1, Math.min(maxBlocks, Math.round((logVals[idx] / maxLog) * maxBlocks)))
        : 0;

    const bricks = [];
    for (let b = 0; b < count; b++) {
      const y = baseY - (b + 1) * stepY;
      const shadeIdx = Math.min(4, Math.max(1, Math.ceil(((b + 1) / maxBlocks) * 4)));
      const front = palette.squares[shadeIdx];
      const top = shiftHex(front, 34);
      const side = shiftHex(front, -36);
      const isCap = b === count - 1;
      const capDelay = (idx * 0.45).toFixed(2);

      const brickSvg = `
        <polygon points="${x},${y} ${x + isoDx},${y - isoDy} ${x + blockW + isoDx},${y - isoDy} ${x + blockW},${y}" fill="${top}"/>
        <polygon points="${x + blockW},${y} ${x + blockW + isoDx},${y - isoDy} ${x + blockW + isoDx},${y + blockH - isoDy} ${x + blockW},${y + blockH}" fill="${side}"/>
        <rect x="${x}" y="${y}" width="${blockW}" height="${blockH}" fill="${front}"/>
      `;

      bricks.push(
        isCap
          ? `<g class="cap-levitate" style="animation-delay:${capDelay}s">${brickSvg}</g>`
          : brickSvg
      );
    }

    const launchDelay = (0.1 + idx * 0.14).toFixed(2);
    const labelTopY = baseY - count * stepY - 18;

    return `
      <g clip-path="url(#floor-slot)">
        <g class="piston-rise" style="animation-delay:${launchDelay}s">
          ${bricks.join('')}
        </g>
      </g>
      <text class="txt num-pop" x="${x + blockW / 2 + 4}" y="${labelTopY}" text-anchor="middle" font-size="16" font-weight="700" style="animation-delay:${(0.45 + idx * 0.14).toFixed(2)}s">${esc(fmtNum(item.value))}</text>
      <text class="muted" x="${x + blockW / 2 + 4}" y="298" text-anchor="middle" font-size="13">${item.label}</text>
    `;
  });

  const defs = `
    <clipPath id="floor-slot">
      <rect x="24" y="60" width="584" height="${baseY - 58}"/>
    </clipPath>
  `;

  const extraCss = `
    @keyframes pistonLaunch {
      0% { transform: translateY(185px); }
      72% { transform: translateY(-6px); }
      100% { transform: translateY(0); }
    }
    @keyframes capHover {
      0%, 100% { transform: translateY(0); }
      50% { transform: translateY(-7px); }
    }
    @keyframes numSnap {
      0% { opacity: 0; transform: translateY(10px); }
      100% { opacity: 1; transform: translateY(0); }
    }
    .piston-rise { animation: pistonLaunch 0.9s cubic-bezier(.16,1,.3,1) both; }
    .cap-levitate { animation: capHover 2.8s ease-in-out infinite; }
    .num-pop { animation: numSnap 0.45s ease-out both; }
  `;

  const body = `
    <text x="34" y="44" font-size="14" font-weight="700" class="muted">STATS  ·  3D LOG TOWERS</text>
    ${data.isSample ? sampleBadge(palette, 496, 26) : ''}
    <polygon points="34,${baseY + 2} 596,${baseY + 2} 584,${baseY + 12} 22,${baseY + 12}" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1.2"/>
    ${towers.join('')}
  `;

  const textUsed =
    'STATS · 3D LOG TOWERS Sample data ' +
    items.map((i) => `${i.label} ${fmtNum(i.value)}`).join(' ');

  return wrapSvg({ width: 630, height: 340, palette, defs, extraCss, body, textUsed });
}

// ---------- 5. Languages Card (Radial Flip-Dot Matrix + OG Language Colors) ----------

async function renderLanguages(data, palette, mode) {
  const langs = (data.languages || []).slice(0, 5);
  const sumPct = langs.reduce((a, b) => a + b.percent, 0) || 1;
  const counts = langs.map((l) => Math.max(1, Math.round((l.percent / sumPct) * 100)));

  const diff = 100 - counts.reduce((a, b) => a + b, 0);
  if (counts.length > 0) counts[0] = Math.max(1, counts[0] + diff);

  const fallbackShades = [
    palette.squares[4],
    palette.squares[3],
    palette.squares[2],
    palette.squares[1],
    palette.muted,
  ];

  const langColors = langs.map((lang, idx) => {
    if (lang.color) {
      const lum = hexLuminance(lang.color);
      if (mode === 'dark' && lum < 55) return shiftHex(lang.color, 65);
      if (mode === 'light' && lum > 205) return shiftHex(lang.color, -45);
      return lang.color;
    }
    const brand = getBrandInfo(lang.name, mode);
    return brand.color || fallbackShades[idx % fallbackShades.length];
  });

  const cells = [];
  langs.forEach((lang, idx) => {
    for (let k = 0; k < counts[idx]; k++) {
      cells.push(langColors[idx]);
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
    // Radial distance from center (4.5, 4.5) creates an expanding flip-dot shockwave
    const radial = Math.hypot(r - 4.5, c - 4.5);
    const delay = (radial * 0.14).toFixed(2);
    gridRects.push(
      `<rect class="flip-dot" x="${ox + c * step}" y="${oy + r * step}" width="${size}" height="${size}" rx="4" fill="${cells[i]}" style="animation-delay:${delay}s"/>`
    );
  }

  const legend = langs.map((lang, idx) => {
    const y = 104 + idx * 42;
    const delay = (0.2 + idx * 0.12).toFixed(2);
    return `
      <g class="leg-slide" style="animation-delay:${delay}s">
        <rect x="304" y="${y - 13}" width="15" height="15" rx="4" fill="${langColors[idx]}"/>
        <text x="330" y="${y}" font-size="16" font-weight="700" class="txt">${esc(truncate(lang.name, 14))}</text>
        <text x="594" y="${y}" text-anchor="end" font-size="15" class="muted">${counts[idx]}%</text>
      </g>
    `;
  });

  const extraCss = `
    @keyframes radialFlipDot {
      0%, 70%, 100% { transform: scaleY(1); opacity: 1; }
      79% { transform: scaleY(0.06); opacity: 0.45; }
      88% { transform: scaleY(1.1); opacity: 1; }
    }
    @keyframes legIn {
      0% { opacity: 0; transform: translateX(18px); }
      100% { opacity: 1; transform: translateX(0); }
    }
    .flip-dot { transform-box: fill-box; transform-origin: center; animation: radialFlipDot 5.2s cubic-bezier(.4,0,.2,1) infinite; }
    .leg-slide { animation: legIn 0.55s cubic-bezier(.22,1,.36,1) both; }
  `;

  const body = `
    <text x="34" y="44" font-size="14" font-weight="700" class="muted">LANGUAGES  ·  FLIP-DOT MATRIX</text>
    ${data.isSample ? sampleBadge(palette, 496, 26) : ''}
    ${gridRects.join('')}
    ${legend.join('')}
  `;

  const textUsed =
    'LANGUAGES · FLIP-DOT MATRIX Sample data %' +
    langs.map((l, i) => `${l.name} ${counts[i]}%`).join(' ');

  return wrapSvg({ width: 630, height: 340, palette, extraCss, body, textUsed });
}

// ---------- 6. Streak Card (Thermal Ignition + Rising Ember Sparks) ----------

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

  const baseCells = [];
  const streakCells = [];
  const streakCoords = [];

  weeks.forEach((week, wIdx) => {
    week.forEach((day, dIdx) => {
      const x = ox + wIdx * step;
      const y = oy + dIdx * step;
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
        streakCoords.push([x, y]);
        const fuseDelay = (streakCoords.length * 0.09).toFixed(2);
        baseCells.push(
          `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size}" height="${size}" rx="3" fill="${palette.squares[1]}"/>`
        );
        streakCells.push(
          `<rect class="hot-sq" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size}" height="${size}" rx="3" fill="${fill}" style="animation-delay:${fuseDelay}s"/>`
        );
      } else {
        baseCells.push(
          `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${size}" height="${size}" rx="3" fill="${fill}"/>`
        );
      }
    });
  });

  // Rising ember sparks launching off the longest streak squares
  const sparks = [];
  const sparkCount = Math.min(14, Math.max(0, streakCoords.length));
  for (let i = 0; i < sparkCount; i++) {
    const [sx, sy] = streakCoords[Math.floor((i / sparkCount) * streakCoords.length)];
    const delay = ((i * 0.31) % 2.8).toFixed(2);
    const sparkColor = i % 2 === 0 ? '#FF9800' : palette.squares[4];
    const cls = i % 3 === 0 ? 'ember-l' : i % 3 === 1 ? 'ember-r' : 'ember-c';
    sparks.push(
      `<rect class="${cls}" x="${(sx + 5).toFixed(1)}" y="${(sy + 2).toFixed(1)}" width="3.5" height="3.5" rx="1" fill="${sparkColor}" style="animation-delay:${delay}s"/>`
    );
  }

  const defs = `
    <filter id="heat-glow" x="-30%" y="-30%" width="160%" height="160%">
      <feGaussianBlur stdDeviation="2.4" result="blur"/>
      <feMerge>
        <feMergeNode in="blur"/>
        <feMergeNode in="SourceGraphic"/>
      </feMerge>
    </filter>
  `;

  const extraCss = `
    @keyframes heatPulse {
      0%, 66%, 100% { transform: scale(1); opacity: 0.92; }
      78% { transform: scale(1.22); opacity: 1; }
    }
    @keyframes emberLeft {
      0% { transform: translate(0, 0) scale(1); opacity: 0; }
      15% { opacity: 1; }
      100% { transform: translate(-14px, -48px) scale(0.2); opacity: 0; }
    }
    @keyframes emberRight {
      0% { transform: translate(0, 0) scale(1); opacity: 0; }
      15% { opacity: 1; }
      100% { transform: translate(14px, -52px) scale(0.2); opacity: 0; }
    }
    @keyframes emberCenter {
      0% { transform: translate(0, 0) scale(1); opacity: 0; }
      15% { opacity: 1; }
      100% { transform: translate(3px, -56px) scale(0.15); opacity: 0; }
    }
    .hot-sq { transform-box: fill-box; transform-origin: center; animation: heatPulse 2.8s ease-in-out infinite; }
    .ember-l { transform-box: fill-box; transform-origin: center; animation: emberLeft 2.4s ease-out infinite; }
    .ember-r { transform-box: fill-box; transform-origin: center; animation: emberRight 2.7s ease-out infinite; }
    .ember-c { transform-box: fill-box; transform-origin: center; animation: emberCenter 2.2s ease-out infinite; }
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
    <g filter="url(#heat-glow)">
      ${streakCells.join('')}
      ${sparks.join('')}
    </g>
    <line x1="918" y1="74" x2="918" y2="254" stroke="${palette.border}" stroke-width="1.5"/>

    <text x="${statsX}" y="98" font-size="13" class="muted">TOTAL CONTRIBUTIONS</text>
    <text x="${statsX}" y="128" font-size="28" font-weight="700" class="txt">${esc(fmtNum(data.contributions.total))}</text>

    <text x="${statsX}" y="168" font-size="13" class="muted">CURRENT STREAK</text>
    <text x="${statsX}" y="194" font-size="22" font-weight="700" fill="${palette.squares[3]}">${streaks.current} days</text>
    <text x="${statsX + 128}" y="194" font-size="12" class="muted">${esc(currentRange)}</text>

    <text x="${statsX}" y="232" font-size="13" class="muted">LONGEST STREAK</text>
    <text x="${statsX}" y="258" font-size="22" font-weight="700" fill="${palette.squares[4]}">${streaks.longest} days</text>
    <text x="${statsX + 128}" y="258" font-size="12" class="muted">${esc(longestRange)}</text>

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

// ---------- 7. Projects Heading + Project Card (HUD Targeting Reticle + Counter-Rotating Dual-Gate) ----------

async function renderProjectsHeading(palette) {
  const ticks = Array.from({ length: 14 }, (_, i) => {
    const h = i % 2 === 0 ? 18 : 10;
    const delay = (i * 0.08).toFixed(2);
    return `<rect class="eq-bar" x="${998 + i * 16}" y="${41 - h / 2}" width="6" height="${h}" rx="3" fill="${palette.squares[(i % 4) + 1]}" style="animation-delay:${delay}s"/>`;
  }).join('');

  const extraCss = `
    @keyframes eqStretch {
      0%, 100% { transform: scaleY(0.5); opacity: 0.6; }
      50% { transform: scaleY(1.45); opacity: 1; }
    }
    .eq-bar { transform-box: fill-box; transform-origin: center; animation: eqStretch 1.9s ease-in-out infinite; }
  `;

  const body = `
    <text x="44" y="48" font-size="16" font-weight="700" class="txt">FEATURED PROJECTS</text>
    <text x="242" y="48" font-size="13" class="muted">click any card to open repository</text>
    ${ticks}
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

  let tagX = 36;
  const tagEls = tags.map((tag) => {
    const w = Math.max(58, tag.length * 9 + 22);
    const el = `<g>
      <rect x="${tagX}" y="156" width="${w}" height="28" rx="7" fill="${palette.squares[0]}" stroke="${palette.border}" stroke-width="1"/>
      <text x="${tagX + w / 2}" y="175" text-anchor="middle" font-size="12" font-weight="700" class="muted">${esc(tag)}</text>
    </g>`;
    tagX += w + 10;
    return el;
  });

  const defs = `
    <pattern id="bp-grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M 24 0 L 0 0 0 24" fill="none" stroke="${palette.border}" stroke-width="0.8" opacity="${mode === 'dark' ? '0.45' : '0.65'}"/>
    </pattern>
  `;

  const extraCss = `
    @keyframes spinCW {
      0% { transform: rotate(0deg); }
      100% { transform: rotate(360deg); }
    }
    @keyframes spinCCW {
      0% { transform: rotate(360deg); }
      100% { transform: rotate(0deg); }
    }
    @keyframes hudLockTL {
      0%, 100% { transform: translate(0, 0); opacity: 0.55; }
      50% { transform: translate(4px, 4px); opacity: 1; }
    }
    @keyframes hudLockTR {
      0%, 100% { transform: translate(0, 0); opacity: 0.55; }
      50% { transform: translate(-4px, 4px); opacity: 1; }
    }
    @keyframes hudLockBL {
      0%, 100% { transform: translate(0, 0); opacity: 0.55; }
      50% { transform: translate(4px, -4px); opacity: 1; }
    }
    @keyframes hudLockBR {
      0%, 100% { transform: translate(0, 0); opacity: 0.55; }
      50% { transform: translate(-4px, -4px); opacity: 1; }
    }
    .gate-outer { transform-box: fill-box; transform-origin: center; animation: spinCW 8s linear infinite; }
    .gate-inner { transform-box: fill-box; transform-origin: center; animation: spinCCW 5s linear infinite; }
    .hud-tl { animation: hudLockTL 2.6s ease-in-out infinite; }
    .hud-tr { animation: hudLockTR 2.6s ease-in-out infinite; }
    .hud-bl { animation: hudLockBL 2.6s ease-in-out infinite; }
    .hud-br { animation: hudLockBR 2.6s ease-in-out infinite; }
  `;

  const body = `
    <rect x="10" y="10" width="610" height="194" rx="14" fill="url(#bp-grid)"/>

    <!-- Breathing HUD corner lock brackets -->
    <path class="hud-tl" d="M 16 32 L 16 16 L 32 16" fill="none" stroke="${palette.squares[4]}" stroke-width="2.2" stroke-linecap="round"/>
    <path class="hud-tr" d="M 598 16 L 614 16 L 614 32" fill="none" stroke="${palette.squares[4]}" stroke-width="2.2" stroke-linecap="round"/>
    <path class="hud-bl" d="M 16 182 L 16 198 L 32 198" fill="none" stroke="${palette.squares[4]}" stroke-width="2.2" stroke-linecap="round"/>
    <path class="hud-br" d="M 598 198 L 614 198 L 614 182" fill="none" stroke="${palette.squares[4]}" stroke-width="2.2" stroke-linecap="round"/>

    <!-- Counter-rotating Dual-Gate emblem -->
    <g transform="translate(566, 54)">
      <circle class="gate-outer" cx="0" cy="0" r="22" fill="none" stroke="${palette.squares[3]}" stroke-width="2" stroke-dasharray="18 8 6 8"/>
      <circle class="gate-inner" cx="0" cy="0" r="13" fill="none" stroke="${palette.squares[4]}" stroke-width="2.2" stroke-dasharray="24 16"/>
      <circle cx="0" cy="0" r="4" fill="${palette.squares[4]}"/>
    </g>

    <text class="txt" x="36" y="52" font-size="23" font-weight="700">${esc(truncate(project.name, 26))}</text>
    <text class="muted" x="36" y="92" font-size="15">${esc(line1)}</text>
    ${line2 ? `<text class="muted" x="36" y="116" font-size="15">${esc(line2)}</text>` : ''}
    ${tagEls.join('')}
    <g>
      <rect x="478" y="163" width="12" height="12" rx="3" fill="${langBrand.color}"/>
      <text x="498" y="174" font-size="13" font-weight="700" class="txt">${esc(truncate(project.language || 'Code', 12))}</text>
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

// ---------- 8. Link Button Cards (3D Isometric Diagonal Switch + Coin-Flip Icon + Conveyor Chevrons) ----------

async function renderLinkCard(link, index, palette, mode) {
  const key = String(link.icon || link.label || '').trim().toLowerCase();
  const brand = getBrandInfo(key, mode);
  const phaseDelay = (index * 1.5).toFixed(2);

  let topColor;
  let botColor;
  let extrudeColor;
  let borderColor;

  if (key.includes('github')) {
    topColor = '#343B46';
    botColor = '#181C22';
    extrudeColor = '#07090D';
    borderColor = mode === 'dark' ? '#586270' : '#24292F';
  } else if (key.includes('linkedin')) {
    topColor = '#1C88F2';
    botColor = '#0A66C2';
    extrudeColor = '#003A75';
    borderColor = '#54ABFF';
  } else {
    topColor = shiftHex(brand.rawHex, 24);
    botColor = brand.rawHex;
    extrudeColor = shiftHex(brand.rawHex, -48);
    borderColor = shiftHex(brand.rawHex, 44);
  }

  const defs = `
    <clipPath id="chev-win-${index}">
      <rect x="242" y="20" width="40" height="34"/>
    </clipPath>
    <linearGradient id="lk-face-${index}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${topColor}"/>
      <stop offset="100%" stop-color="${botColor}"/>
    </linearGradient>
    <linearGradient id="lk-top-${index}" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#FFFFFF" stop-opacity="0.28"/>
      <stop offset="55%" stop-color="#FFFFFF" stop-opacity="0"/>
    </linearGradient>
  `;

  const extraCss = `
    @keyframes diagSwitch {
      0%, 16%, 44%, 100% { transform: translate(0, 0); }
      24% { transform: translate(4.5px, 5.5px); }
      34% { transform: translate(-1px, -1px); }
    }
    @keyframes diagShadow {
      0%, 16%, 44%, 100% { opacity: ${mode === 'dark' ? '0.48' : '0.24'}; }
      24% { opacity: 0.12; }
    }
    @keyframes linkCoin {
      0%, 18%, 46%, 100% { transform: scaleX(1); }
      27% { transform: scaleX(0.06); }
      35% { transform: scaleX(-1); }
      41% { transform: scaleX(0.06); }
    }
    @keyframes chevConveyor {
      0% { transform: translateX(0); }
      100% { transform: translateX(12px); }
    }
    .diag-btn { animation: diagSwitch 4.2s cubic-bezier(.34,1.56,.64,1) infinite; }
    .diag-shd { animation: diagShadow 4.2s ease-in-out infinite; }
    .link-coin { transform-box: fill-box; transform-origin: center; animation: linkCoin 4.2s ease-in-out infinite; }
    .chev-run { animation: chevConveyor 0.85s linear infinite; }
  `;

  const body = `
    <rect class="diag-shd" x="11" y="13" width="290" height="66" rx="16" fill="#000000" style="animation-delay:${phaseDelay}s"/>
    <rect x="8" y="9" width="290" height="66" rx="16" fill="${extrudeColor}"/>
    <g class="diag-btn" style="animation-delay:${phaseDelay}s">
      <rect x="3" y="3" width="290" height="66" rx="16" fill="url(#lk-face-${index})" stroke="${borderColor}" stroke-width="1.5"/>
      <rect x="5" y="5" width="286" height="30" rx="14" fill="url(#lk-top-${index})"/>
      <rect x="17" y="14" width="44" height="44" rx="11" fill="#FFFFFF" fill-opacity="0.16" stroke="#FFFFFF" stroke-opacity="0.32" stroke-width="1"/>
      <g class="link-coin" style="animation-delay:${phaseDelay}s">
        <g transform="translate(27, 24) scale(1)">
          <path d="${brand.path}" fill="#FFFFFF"/>
        </g>
      </g>
      <text x="78" y="43" font-size="19" font-weight="700" fill="#FFFFFF">${esc(link.label)}</text>
      <g clip-path="url(#chev-win-${index})">
        <g class="chev-run">
          <text x="234" y="44" font-size="22" font-weight="700" fill="#FFFFFF" opacity="0.35">›</text>
          <text x="246" y="44" font-size="22" font-weight="700" fill="#FFFFFF" opacity="0.65">›</text>
          <text x="258" y="44" font-size="22" font-weight="700" fill="#FFFFFF" opacity="1">›</text>
          <text x="270" y="44" font-size="22" font-weight="700" fill="#FFFFFF" opacity="0.65">›</text>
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
    textUsed: `${link.label} ›`,
    hideFrame: true,
  });
}

// ---------- 9. Footer Card (Seamless Clipped Commit Conveyor into [main] Port) ----------

async function renderFooter(palette) {
  // 34 blocks at 20px pitch (4-shade repeating cycle = 80px exact seamless loop)
  const blocks = Array.from({ length: 34 }, (_, i) => {
    const shade = palette.squares[(i % 4) + 1];
    return `<rect x="${276 + i * 20}" y="47" width="14" height="14" rx="3.5" fill="${shade}"/>`;
  }).join('');

  const defs = `
    <clipPath id="pipe-window">
      <rect x="348" y="40" width="584" height="28" rx="6"/>
    </clipPath>
    <linearGradient id="pipe-fade-l" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${palette.card}" stop-opacity="1"/>
      <stop offset="100%" stop-color="${palette.card}" stop-opacity="0"/>
    </linearGradient>
    <linearGradient id="pipe-fade-r" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="${palette.card}" stop-opacity="0"/>
      <stop offset="100%" stop-color="${palette.card}" stop-opacity="1"/>
    </linearGradient>
  `;

  const extraCss = `
    @keyframes conveyorShift {
      0% { transform: translateX(0); }
      100% { transform: translateX(80px); }
    }
    @keyframes portBeat {
      0%, 100% { opacity: 0.75; }
      50% { opacity: 1; }
    }
    .pipe-stream { animation: conveyorShift 1.8s linear infinite; }
    .port-ack { animation: portBeat 1.8s ease-in-out infinite; }
  `;

  const body = `
    <text class="txt" x="44" y="61" font-size="18" font-weight="700">$ git push origin main</text>
    <g clip-path="url(#pipe-window)">
      <g class="pipe-stream">${blocks}</g>
      <rect x="348" y="40" width="44" height="28" fill="url(#pipe-fade-l)"/>
      <rect x="888" y="40" width="44" height="28" fill="url(#pipe-fade-r)"/>
    </g>
    <rect x="942" y="40" width="66" height="28" rx="7" fill="${palette.squares[0]}" stroke="${palette.squares[3]}" stroke-width="1.4"/>
    <text class="port-ack" x="975" y="59" text-anchor="middle" font-size="13" font-weight="700" fill="${palette.squares[4]}">[main]</text>
    <text class="port-ack" x="1236" y="61" text-anchor="end" font-size="16" font-weight="700" fill="${palette.squares[4]}">Everything up-to-date</text>
  `;

  return wrapSvg({
    width: 1280,
    height: 110,
    palette,
    defs,
    extraCss,
    body,
    textUsed: '$ git push origin main [main] Everything up-to-date',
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
    await saveCard(`languages-${mode}.svg`, await renderLanguages(data, palette, mode));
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