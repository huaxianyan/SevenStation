'use strict';

/* ------------------------------------------------------------------ *
 * Appearance: theme (follow system / light / dark) and palette (four sets)
 *
 * Loaded synchronously in <head> so <html data-theme data-palette> is set before the page
 * renders; otherwise dark mode flashes a white background first. app.js only consumes this
 * and never infers it.
 * ------------------------------------------------------------------ */

const PALETTES = [
  /* dot is this palette marker colour; it stays readable on both light and dark. */
  { id: 'paper', name: '纸白', dot: '#9aa0aa' },
  { id: 'sand', name: '暖砂', dot: '#c08a55' },
  { id: 'mist', name: '雾蓝', dot: '#5a99dd' },
  { id: 'pine', name: '松绿', dot: '#4fa879' },
];

const THEMES = [
  { id: 'system', name: '跟随系统' },
  { id: 'light', name: '浅色' },
  { id: 'dark', name: '深色' },
];

/* User bubble has three choices: follow the accent by default, plus two fixed greens. */
const BUBBLE_TONES = [
  { id: 'tint', name: '跟随主题', dot: 'var(--accent)' },
  { id: 'wechat', name: '微信绿', dot: '#d7f0c4' },
  { id: 'mint', name: '薄荷', dot: '#dff1e6' },
];

/* Font size: four levels, chosen per region. The value is a multiplier used directly in CSS calc(). */
const FONT_STEPS = [
  { id: 's', name: '小', scale: 0.9 },
  { id: 'm', name: '标准', scale: 1 },
  { id: 'l', name: '大', scale: 1.12 },
  { id: 'xl', name: '特大', scale: 1.24 },
];

/* The three regions are independent: body text grows for reading, the work panel often shrinks to look back, and the UI should not change with either. */
const FONT_REGIONS = [
  { id: 'body', name: '对话正文', hint: '提问与回答的正文、正文里的代码' },
  { id: 'work', name: '过程区', hint: '工作步骤、步骤详情、命令与输出' },
  { id: 'ui', name: '界面', hint: '侧栏、输入框、设置页与各种面板' },
];

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');

const appearance = {
  theme: 'system',
  palette: 'paper',
  bubble: 'tint',
  fonts: { body: 'm', work: 'm', ui: 'm' },
  /* Only the phone can compute this: Android derives it from the wallpaper, so the shell sends
   * the resulting colours along with the rest of the appearance state. Everywhere else stays
   * false and the stylesheet's own blue applies. */
  dynamicColor: false,
  colors: null,
  /* What Enter does in the composer: "send" on keyboards with Shift, "newline" on phones where there is no Shift to hold. */
  enterKey: 'send',
};

/**
 * Take a set of values from wherever they came from (native settings or localStorage), keeping
 * only the known ids so a stale or partial source cannot put the page in an unknown state.
 */
function adoptAppearance(raw) {
  if (!raw || typeof raw !== 'object') return;
  if (THEMES.some((entry) => entry.id === raw.theme)) appearance.theme = raw.theme;
  if (PALETTES.some((entry) => entry.id === raw.palette)) appearance.palette = raw.palette;
  if (BUBBLE_TONES.some((entry) => entry.id === raw.bubble)) appearance.bubble = raw.bubble;
  if (typeof raw.dynamicColor === 'boolean') appearance.dynamicColor = raw.dynamicColor;
  if (raw.enterKey === 'send' || raw.enterKey === 'newline') appearance.enterKey = raw.enterKey;
  appearance.colors = sanitizeColors(raw.colors);
  const fonts = raw.fonts || {};
  for (const region of FONT_REGIONS) {
    if (FONT_STEPS.some((step) => step.id === fonts[region.id])) {
      appearance.fonts[region.id] = fonts[region.id];
    }
  }
}

/** Only accept plain CSS colours; anything else would be injected into a style property. */
function sanitizeColors(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const name of ['accent', 'onAccent', 'accentSoft', 'focus', 'upd']) {
    const value = raw[name];
    if (typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value)) out[name] = value;
  }
  return Object.keys(out).length ? out : null;
}

function saveAppearance() {
  try {
    localStorage.setItem('sevenstation.theme', appearance.theme);
    localStorage.setItem('sevenstation.palette', appearance.palette);
    localStorage.setItem('sevenstation.bubble', appearance.bubble);
    localStorage.setItem('sevenstation.fonts', JSON.stringify(appearance.fonts));
    localStorage.setItem('sevenstation.enterKey', appearance.enterKey);
  } catch {
    /* Storage unavailable: applies to this session only. */
  }
}

(function loadAppearance() {
  // On the phone the native settings screen owns these values and stores them itself; localStorage
  // is the desktop and browser path.
  const shell = window.SSNative;
  if (shell && typeof shell.readAppearance === 'function') {
    try {
      const json = shell.readAppearance();
      if (json) {
        adoptAppearance(JSON.parse(json));
        return;
      }
    } catch {
      /* Bridge unavailable: fall through to storage. */
    }
  }
  try {
    adoptAppearance({
      theme: localStorage.getItem('sevenstation.theme'),
      palette: localStorage.getItem('sevenstation.palette'),
      bubble: localStorage.getItem('sevenstation.bubble'),
      fonts: JSON.parse(localStorage.getItem('sevenstation.fonts') || '{}'),
      enterKey: localStorage.getItem('sevenstation.enterKey') || 'send',
    });
  } catch {
    /* Storage unavailable: fall back to follow-system, paper, follow-theme. */
  }
})();

function resolvedTheme() {
  if (appearance.theme === 'light' || appearance.theme === 'dark') return appearance.theme;
  return systemDark.matches ? 'dark' : 'light';
}

function fontScale(regionId) {
  const step = FONT_STEPS.find((entry) => entry.id === appearance.fonts[regionId]);
  return step ? step.scale : 1;
}

function applyAppearance() {
  const root = document.documentElement;
  root.dataset.theme = resolvedTheme();
  root.dataset.palette = appearance.palette;
  root.dataset.bubble = appearance.bubble;
  root.dataset.dynamic = appearance.dynamicColor ? 'on' : 'off';

  // Dynamic colour comes from the wallpaper, so the shell has to supply it; the stylesheet's blue
  // is the fallback and applies whenever the shell does not send one.
  const overrides = appearance.dynamicColor && appearance.colors ? appearance.colors : null;
  const mappings = [
    ['--accent', overrides && overrides.accent],
    ['--on-accent', overrides && overrides.onAccent],
    ['--accent-soft', overrides && overrides.accentSoft],
    ['--focus', overrides && overrides.focus],
    ['--upd', overrides && overrides.upd],
  ];
  for (const [name, value] of mappings) {
    if (value) root.style.setProperty(name, value);
    else root.style.removeProperty(name);
  }

  // Every font size in CSS is calc(base * var(--fs-region)); changing these three variables moves the whole set.
  for (const region of FONT_REGIONS) {
    root.style.setProperty('--fs-' + region.id, String(fontScale(region.id)));
  }
}

function setAppearance(patch) {
  if (patch.theme) appearance.theme = patch.theme;
  if (patch.palette) appearance.palette = patch.palette;
  if (patch.bubble) appearance.bubble = patch.bubble;
  if (typeof patch.dynamicColor === 'boolean') appearance.dynamicColor = patch.dynamicColor;
  if (patch.enterKey === 'send' || patch.enterKey === 'newline') appearance.enterKey = patch.enterKey;
  if ('colors' in patch) appearance.colors = sanitizeColors(patch.colors);
  if (patch.fonts) {
    for (const region of FONT_REGIONS) {
      if (FONT_STEPS.some((step) => step.id === patch.fonts[region.id])) {
        appearance.fonts[region.id] = patch.fonts[region.id];
      }
    }
  }
  try {
    saveAppearance();
  } catch {
    /* Storage unavailable: applies to this session only. */
  }
  applyAppearance();
}

applyAppearance();

/* The follow-system choice must track the system switch. */
systemDark.addEventListener('change', () => {
  if (appearance.theme !== 'system') return;
  applyAppearance();
  // The native bar and the system bars read their colours from the page, so they need the news too.
  if (typeof syncNativeHeader === 'function') syncNativeHeader();
});
