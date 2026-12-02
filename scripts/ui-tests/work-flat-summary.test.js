// One rule for the flat style: an expanded step shows no summary, a collapsed one does.
//
// It started with thinking showing twice: summary in the header and the full text below. The
// rule lives in CSS (`.st-item.st-flat:not(.is-collapsed) .st-sum { display: none }`), so
// thinking, running steps and any future step kind follow automatically without special cases.
//
// jsdom does not compute style layers, so two things are locked here:
//   1. the rule really is in styles.css (if it disappears, duplicates come back);
//   2. the collapsed class is toggled correctly (the rule keys on is-collapsed).
const fs = require('node:fs');
const path = require('node:path');
const { boot, checker } = require('./boot');

const css = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot', 'styles.css'),
  'utf8',
);

const { window, document } = boot(`
  prefs.workFlat = true;
  window.__render = function (messages) {
    const session = makeSession('c1', { isStreaming: false }, messages, 'E:/Dev/SevenStation');
    app.byKey.set('c1', session);
    app.currentKey = 'c1';
    session.streaming = false;
    renderThread();
    return session;
  };
  window.__items = () => [...document.querySelectorAll('.st-item.st-flat')];
  window.__row = (item) => item.querySelector('.st-row');
  window.__clickRow = (item) => item.querySelector('.st-row').dispatchEvent(
    new window.MouseEvent('click', { bubbles: true }),
  );
  window.__thinkText = () => {
    const t = document.querySelector('.st-flat-think');
    return t ? t.textContent : '';
  };
`);

const { ok, done } = checker();

// 1. The rule exists and is scoped to the flat style, so the collapsed style is unaffected
ok(
  /\.st-item\.st-flat:not\(\.is-collapsed\)\s+\.st-sum\s*\{\s*display:\s*none/.test(css),
  '样式表里有「展开不显示摘要」这条规则',
);
const ruleLine = css.split('\n').find((line) => line.includes('.st-item.st-flat:not(.is-collapsed) .st-sum'));
ok(Boolean(ruleLine), '规则写法是 flat 专属（不会被折叠样式命中）：' + (ruleLine || '').trim());

// 2. Render one turn: thinking + a tool call
window.__render([
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '先看一眼目录结构，再决定读哪个文件。' },
      { type: 'toolCall', id: 't1', name: 'bash', arguments: { command: 'ls -la' } },
    ],
    timestamp: 1000,
  },
  { role: 'toolResult', toolCallId: 't1', content: [{ type: 'text', text: 'a.txt' }], timestamp: 1100, durationMs: 12 },
]);

const items = window.__items();
ok(items.length === 2, '两个步骤都渲染了：' + items.length);

const thinking = items[0];
const tool = items[1];

// 3. Thinking is always open -> no is-collapsed -> rule applies (summary hidden), full text below
ok(!thinking.classList.contains('is-collapsed'), '思考默认展开');
ok(tool.querySelector('.st-sum'), '思考行头仍渲染摘要节点（由 CSS 藏起，不靠 JS 删）');
ok(window.__thinkText().includes('先看一眼目录结构'), '思考全文铺在下面');

// 4. A finished tool step is collapsed by default -> has is-collapsed -> summary shown
ok(tool.classList.contains('is-collapsed'), '跑完的工具步骤收起');
ok(tool.querySelector('.st-sum'), '收起态保留摘要（收起后靠它交代这步在干什么）');

// 5. Manually open a tool step: it becomes expanded -> is-collapsed gone -> summary hidden
window.__clickRow(tool);
ok(!tool.classList.contains('is-collapsed'), '点一下展开该步');
ok(tool.classList.contains('is-collapsed') === false, '展开后不再有 is-collapsed');

// 6. Click again to collapse: the summary comes back
window.__clickRow(tool);
ok(tool.classList.contains('is-collapsed'), '再点一下收起');

// 7. Thinking can be collapsed manually too (the fallback for the unknown case: then it should show a summary)
window.__clickRow(thinking);
ok(thinking.classList.contains('is-collapsed'), '思考手动收起后带 is-collapsed');
ok(thinking.querySelector('.st-sum'), '收起的思考也有摘要节点可用');

done();
