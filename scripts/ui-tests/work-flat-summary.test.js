// 展开样式的一条统一规则：**展开的步骤不显示摘要，收起的才显示**。
//
// 起因是思考块重复显示两遍：行头一遍摘要、下面又铺一遍全文。规则做在 CSS 里
// （`.st-item.st-flat:not(.is-collapsed) .st-sum { display: none }`），这样思考、正在跑的
// 步骤、以及以后新加的步骤种类都自动符合，不用逐个特判。
//
// jsdom 不计算样式表层叠，所以这里锁两件事：
//   1. 那条规则确实在 styles.css 里（防误删，规则一没就退回重复显示）；
//   2. 收起态的 class 切换是对的（规则靠 is-collapsed 生效，class 错了规则也白搭）。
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

// 1. 规则在样式表里，且作用域限定在 flat 样式，不会波及折叠样式
ok(
  /\.st-item\.st-flat:not\(\.is-collapsed\)\s+\.st-sum\s*\{\s*display:\s*none/.test(css),
  '样式表里有「展开不显示摘要」这条规则',
);
const ruleLine = css.split('\n').find((line) => line.includes('.st-item.st-flat:not(.is-collapsed) .st-sum'));
ok(Boolean(ruleLine), '规则写法是 flat 专属（不会被折叠样式命中）：' + (ruleLine || '').trim());

// 2. 渲染一轮：思考 + 工具调用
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

// 3. 思考永远铺开 → 不带 is-collapsed → 规则生效（摘要被藏掉），全文在下面
ok(!thinking.classList.contains('is-collapsed'), '思考默认展开');
ok(tool.querySelector('.st-sum'), '思考行头仍渲染摘要节点（由 CSS 藏起，不靠 JS 删）');
ok(window.__thinkText().includes('先看一眼目录结构'), '思考全文铺在下面');

// 4. 跑完的工具步骤默认收起 → 带 is-collapsed → 摘要显示
ok(tool.classList.contains('is-collapsed'), '跑完的工具步骤收起');
ok(tool.querySelector('.st-sum'), '收起态保留摘要（收起后靠它交代这步在干什么）');

// 5. 手动点开工具步骤：变成展开 → is-collapsed 消失 → 摘要跟着被藏
window.__clickRow(tool);
ok(!tool.classList.contains('is-collapsed'), '点一下展开该步');
ok(tool.classList.contains('is-collapsed') === false, '展开后不再有 is-collapsed');

// 6. 再点一下收回：摘要又回来
window.__clickRow(tool);
ok(tool.classList.contains('is-collapsed'), '再点一下收起');

// 7. 思考也能手动收起（这是「未知情况」的兜底：收起后它该有摘要）
window.__clickRow(thinking);
ok(thinking.classList.contains('is-collapsed'), '思考手动收起后带 is-collapsed');
ok(thinking.querySelector('.st-sum'), '收起的思考也有摘要节点可用');

done();
