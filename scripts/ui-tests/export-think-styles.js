// Thinking block: how each grey level looks now that italic is gone. Generates a static page for screenshot comparison.
const fs = require('node:fs');
const path = require('node:path');
const { boot } = require('./boot');

const root = path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

const thinking =
  '先列目录看看结构，再决定读哪个文件。README 只有 2KB，直接读完就知道怎么跑。' +
  '如果里面有 pnpm 的 workspace 配置，还得确认子包是不是共用同一个 lockfile。';

const { window, document } = boot(`
  window.__render = function () {
    const session = makeSession('c1', { isStreaming: false }, [{ role: 'user', content: [{ type: 'text', text: '看一下目录' }], timestamp: Date.now() - 5000 }], 'E:/Dev/SevenStation');
    app.byKey.set('c1', session);
    app.currentKey = 'c1';
    session.streaming = false;
    renderThread();
  };
`);
window.__render();

const CANDIDATES = [
  { id: 'a', label: 'A：--text-dim（最接近现在，只去掉斜体）', css: 'color: var(--text-dim);' },
  { id: 'b', label: 'B：--text-soft（明显偏灰，仍好读）', css: 'color: var(--text-soft);' },
  { id: 'c', label: 'C：--text-mute（更淡，最轻）', css: 'color: var(--text-mute);' },
];

function block(theme) {
  return CANDIDATES.map((cand) => `
    <section class="case">
      <h3>${cand.label}</h3>
      <p class="body-ref">这是正文。过程区的思考要在不抢它的前提下可读。</p>
      <p class="think-demo" style="${cand.css}">${thinking}</p>
    </section>`).join('');
}

function page(theme, extra) {
  return `<!doctype html>
<html data-theme="${theme}" data-palette="paper">
<head>
<meta charset="utf-8">
<style>${css}</style>
<style>
  body { margin: 0; background: var(--bg); padding: 24px 28px 40px; max-width: 720px; }
  .case { margin: 0 0 26px; }
  .case h3 {
    margin: 0 0 10px;
    font: 600 12px/1.4 var(--font);
    color: var(--text-faint);
    letter-spacing: .02em;
  }
  .body-ref {
    margin: 0 0 6px;
    font-family: var(--font);
    font-size: calc(14px * var(--fs-body));
    line-height: 1.75;
    color: var(--text);
  }
  /* Same as .st-flat-think, only the colour differs */
  .think-demo {
    margin: 0 0 0 24px;
    font-family: var(--font);
    font-size: calc(14px * var(--fs-body));
    line-height: 1.75;
    white-space: pre-wrap;
    word-break: break-word;
  }
  ${extra || ''}
</style>
</head>
<body>
${block(theme)}
</body>
</html>`;
}

const out = path.join(__dirname, '..', '..', 'work', 'pr-panel');
fs.writeFileSync(path.join(out, 'think-light.html'), page('light'), 'utf8');
fs.writeFileSync(path.join(out, 'think-dark.html'), page('dark'), 'utf8');

// Reference: the previous look (italic + --text-dim)
fs.writeFileSync(
  path.join(out, 'think-before.html'),
  page('light', '.think-demo { font-style: italic; color: var(--text-dim); } .case h3 { display: none; } .case:not(:first-child) { display: none; }'),
  'utf8',
);

console.log('已生成 think-light.html / think-dark.html / think-before.html');
