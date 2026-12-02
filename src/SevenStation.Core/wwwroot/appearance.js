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
};

(function loadAppearance() {
  try {
    const theme = localStorage.getItem('sevenstation.theme');
    const palette = localStorage.getItem('sevenstation.palette');
    const bubble = localStorage.getItem('sevenstation.bubble');
    if (THEMES.some((entry) => entry.id === theme)) appearance.theme = theme;
    if (PALETTES.some((entry) => entry.id === palette)) appearance.palette = palette;
    if (BUBBLE_TONES.some((entry) => entry.id === bubble)) appearance.bubble = bubble;

    const fonts = JSON.parse(localStorage.getItem('sevenstation.fonts') || '{}');
    for (const region of FONT_REGIONS) {
      if (FONT_STEPS.some((step) => step.id === fonts[region.id])) {
        appearance.fonts[region.id] = fonts[region.id];
      }
    }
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

  // Every font size in CSS is calc(base * var(--fs-region)); changing these three variables moves the whole set.
  for (const region of FONT_REGIONS) {
    root.style.setProperty('--fs-' + region.id, String(fontScale(region.id)));
  }
}

function setAppearance(patch) {
  if (patch.theme) appearance.theme = patch.theme;
  if (patch.palette) appearance.palette = patch.palette;
  if (patch.bubble) appearance.bubble = patch.bubble;
  if (patch.fonts) {
    for (const region of FONT_REGIONS) {
      if (FONT_STEPS.some((step) => step.id === patch.fonts[region.id])) {
        appearance.fonts[region.id] = patch.fonts[region.id];
      }
    }
  }
  try {
    localStorage.setItem('sevenstation.theme', appearance.theme);
    localStorage.setItem('sevenstation.palette', appearance.palette);
    localStorage.setItem('sevenstation.bubble', appearance.bubble);
    localStorage.setItem('sevenstation.fonts', JSON.stringify(appearance.fonts));
  } catch {
    /* Storage unavailable: applies to this session only. */
  }
  applyAppearance();
}

applyAppearance();

/* The follow-system choice must track the system switch. */
systemDark.addEventListener('change', () => {
  if (appearance.theme === 'system') applyAppearance();
});
