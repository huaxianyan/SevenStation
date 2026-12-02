// Render both work panel styles as real DOM (through the real render path in app.js) and export
// static pages for screenshot comparison in a real browser. jsdom does no layout, so this only
// handles structure; styles come from styles.css.
const fs = require('node:fs');
const path = require('node:path');
const { boot } = require('./boot');

const root = path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

const messages = [
  { role: 'user', content: [{ type: 'text', text: '看一下这个目录里有什么，然后读 README' }], timestamp: 1000 },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '先列目录看看结构，再决定读哪个文件。这里故意写长一点，好看出思考块在两种样式下各占多少空间、会不会被截断成摘要。' },
      { type: 'toolCall', id: 't1', name: 'bash', arguments: { command: 'ls -la' } },
    ],
    timestamp: 1100,
  },
  { role: 'toolResult', toolCallId: 't1', content: [{ type: 'text', text: 'total 24\ndrwxr-xr-x 1 user 197609 0 Dec 2 00:00 .\ndrwxr-xr-x 1 user 197609 0 Dec 2 00:00 ..\n-rw-r--r-- 1 user 197609 2311 README.md\n-rw-r--r-- 1 user 197609 118 src.txt' }], timestamp: 1200, durationMs: 320 },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: 'README 只有 2KB，直接读完。' },
      { type: 'toolCall', id: 't2', name: 'read', arguments: { path: 'README.md' } },
    ],
    timestamp: 1300,
  },
  { role: 'toolResult', toolCallId: 't2', content: [{ type: 'text', text: '# 示例项目\n\n这是一个用来演示过程区样式的假项目。\n\n## 怎么跑\n\n```bash\npnpm dev\n```\n' }], timestamp: 1400, durationMs: 120 },
  { role: 'assistant', content: [{ type: 'text', text: '目录里只有 README 和一个源码文件。README 说明了怎么启动：`pnpm dev`。' }], timestamp: 1500 },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '再确认一下源码文件有多大。' },
      { type: 'toolCall', id: 't3', name: 'bash', arguments: { command: 'wc -l src.txt' } },
    ],
    timestamp: 1600,
  },
  { role: 'toolResult', toolCallId: 't3', content: [{ type: 'text', text: '118 src.txt' }], timestamp: 1700, durationMs: 180 },
];

function render(flat) {
  const { window, document } = boot(`
    prefs.workFlat = ${flat ? 'true' : 'false'};
    window.__render = function (messages) {
      const session = makeSession('c1', { isStreaming: false }, messages, 'E:/Dev/SevenStation');
      app.byKey.set('c1', session);
      app.currentKey = 'c1';
      session.streaming = false;
      renderThread();
    };
  `);

  window.__render(messages);

  // Keep only the conversation column, drop the sidebar and the rest, so screenshots stay focused.
  const thread = document.getElementById('threadInner') || document.querySelector('.thread-inner');
  return thread ? thread.outerHTML : '';
}

function page(title, body) {
  return `<!doctype html>
<html data-theme="light" data-palette="paper">
<head>
<meta charset="utf-8">
<title>${title}</title>
<style>${css}</style>
<style>
  body { margin: 0; background: var(--bg); }
  .shot { padding: 16px 20px 40px; max-width: 760px; }
  .shot h2 { font: 600 13px/1.4 var(--font, sans-serif); color: var(--text-mute); margin: 0 0 12px; }
</style>
</head>
<body>
<div class="shot">
<h2>${title}</h2>
${body}
</div>
</body>
</html>`;
}

const out = path.join(__dirname, '..', '..', 'work', 'pr-panel');
fs.writeFileSync(path.join(out, 'preview-collapse.html'), page('折叠样式（默认）', render(false)), 'utf8');
fs.writeFileSync(path.join(out, 'preview-flat.html'), page('展开样式（prefs.workFlat）', render(true)), 'utf8');
console.log('已生成 preview-collapse.html / preview-flat.html');
