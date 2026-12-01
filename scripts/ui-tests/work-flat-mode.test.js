// 过程区平铺模式：思考与工具内容直接铺开，折叠头保留，代码框是唯一嵌套层。
const { boot, checker } = require('./boot');

const { window, document } = boot(`
  window.__boot = function (messages) {
    const session = makeSession('c1', { isStreaming: false }, messages, 'E:/Dev/SevenStation');
    app.byKey.set('c1', session);
    app.currentKey = 'c1';
    session.streaming = false;
    renderThread();
    return session;
  };
  window.__flat = function (on) {
    prefs.workFlat = on;
    if (on) localStorage.setItem('sevenstation.workFlat', '1');
    else localStorage.removeItem('sevenstation.workFlat');
    renderThread();
  };
  window.__patch = function () { patchItem(current().items[current().items.length - 1]); };
  window.__rerender = function () { renderThread(); };
`);

const { ok, done } = checker();

const messages = [
  { role: 'user', content: [{ type: 'text', text: '看看目录' }], timestamp: 1000 },
  {
    role: 'assistant',
    content: [
      { type: 'thinking', thinking: '先列一下目录，看看有什么。' },
      { type: 'toolCall', id: 't1', name: 'bash', arguments: { command: 'ls -la\necho done' } },
    ],
    timestamp: 1100,
  },
  { role: 'toolResult', toolCallId: 't1', content: [{ type: 'text', text: 'a.txt\nb.txt' }], timestamp: 1200, durationMs: 9 },
  { role: 'assistant', content: [{ type: 'text', text: '目录里有两个文件。' }], timestamp: 1300 },
];

const session = window.__boot(messages);

// ── 默认紧凑模式：现状不变 ──
ok(!document.querySelector('.work.is-flat'), '默认不开平铺：没有 is-flat 段');
ok(document.querySelector('.work .st-more'), '紧凑模式：详情面板存在');
ok(!document.querySelector('.st-flat-think'), '紧凑模式：没有平铺思考块');

// ── 切到平铺（非流式：跑完自动收的默认值生效，先手动点开再测折叠） ──
window.__flat(true);

const work = document.querySelector('.work');
ok(work.classList.contains('is-flat'), '平铺模式：段带 is-flat 类');
ok(!work.querySelector('.st-more'), '平铺模式：没有详情面板');
ok(!work.querySelector('.st-open'), '平铺模式：没有「详情」悬停标签');
ok(!work.querySelector('.st-count'), '平铺模式：不合并同类（无 ×N）');

// 思考：正文式文本区，内容完整，不进代码框
const think = work.querySelector('.st-flat-think');
ok(Boolean(think), '平铺模式：思考块存在');
ok(think && think.textContent === '先列一下目录，看看有什么。', '思考全文直接可见');
ok(think && !think.closest('.st-flat-block'), '思考不进代码框');

// bash：行头 + 内容直接铺在下面（不藏在详情里）
const bashItem = [...work.querySelectorAll('.st-item')].find((node) => node.dataset.step === 't1');
ok(Boolean(bashItem), '找到 bash 步骤');
const flatBlock = bashItem && bashItem.querySelector('.st-flat-block');
ok(Boolean(flatBlock), 'bash 内容平铺在行头下面');
ok(flatBlock && flatBlock.textContent.includes('ls -la'), '命令全文可见');
ok(flatBlock && flatBlock.textContent.includes('a.txt'), '输出也直接可见');

// 折叠头还在；平铺模式下跑完的段不再自动收，保持展开
let head = work.querySelector('.work-head');
ok(Boolean(head), '折叠头保留');
ok(!work.classList.contains('is-collapsed'), '平铺模式：跑完的段保持展开，不自动收');
ok(!work.querySelector('.work-body').hidden, '内容直接可见');
ok(Boolean(work.querySelector('.st-flat-think')), '思考仍然在');
head.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok(work.classList.contains('is-collapsed'), '点折叠头仍可手动收起');
ok(work.querySelector('.work-body').hidden, '手动收起后内容隐藏');
head.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok(!work.classList.contains('is-collapsed'), '再点展开');
ok(Boolean(work.querySelector('.st-flat-think')), '展开后思考仍然在');
// 手动收起再重画：记忆生效，不回弹
head.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
window.__rerender();
ok(document.querySelector('.work').classList.contains('is-collapsed'), '重画后保持手动收起的状态');
head = document.querySelector('.work').querySelector('.work-head');
head.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));

// ── 流式追加：新步骤进来只追加，已有的思考块节点不重建 ──
session.streaming = true;
const live = session.items[session.items.length - 1];
live.blocks.push({ type: 'toolCall', id: 't2', name: 'read', args: { path: 'README.md' }, argsText: '', output: '', running: true, done: false, isError: false, durationMs: null });
session.toolIndex.set('t2', { item: live, block: live.blocks[live.blocks.length - 1] });
window.__patch();

const thinkNode = work.querySelector('.st-flat-think');
const items = work.querySelectorAll('.st-item');
ok(items.length === 2, '新步骤追加成第二行');
ok(thinkNode && work.contains(thinkNode), '思考块节点没有被重建');

// 平铺模式下详情恢复逻辑不干扰（没有 .st-more 可恢复）
ok(!document.querySelector('.st-more'), '平铺模式全程无详情面板');

// ── 切回紧凑：一切照旧 ──
window.__flat(false);
ok(!document.querySelector('.work.is-flat'), '切回紧凑：没有 is-flat');
ok(document.querySelector('.work .st-more'), '切回紧凑：详情面板回来');

// ── 单步折叠：思考不自动折叠；工具步骤跑完自动收；手动优先 ──
window.__flat(true);
const w2 = document.querySelector('.work');

// 思考（t1 之前那条 thinking，跑完了也不收）
const thinkRow = w2.querySelector('.st-row.is-thinking');
console.log('DEBUG think item:', Boolean(thinkRow) ? thinkRow.parentElement.className : '(none)', '| row:', Boolean(thinkRow) ? thinkRow.className : '(none)');
ok(Boolean(thinkRow) && thinkRow.classList.contains('is-open'), '思考块展开（不自动折叠）');
ok(!w2.querySelector('.st-flat-think').hidden, '思考全文可见');

// bash t1 已跑完（done=true）：自动收起，只留行头
const bashItem2 = [...w2.querySelectorAll('.st-item')].find((node) => node.dataset.step === 't1');
const bashRow = bashItem2.querySelector('.st-row');
ok(!bashRow.classList.contains('is-open'), '跑完的工具步骤自动收起');
ok(bashItem2.querySelector('.st-flat-block').hidden, '收起后内容隐藏');
ok(bashItem2.classList.contains('is-collapsed'), '收起态带 is-collapsed（紧凑显示）');

// 手动展开优先：点开跑完的步骤，重画后不回弹（否则自动收会把人点开的又压回去）
bashRow.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok(bashRow.classList.contains('is-open'), '手动点开跑完的步骤');
window.__rerender();
const bashRow2 = [...document.querySelector('.work').querySelectorAll('.st-item')]
  .find((node) => node.dataset.step === 't1').querySelector('.st-row');
ok(bashRow2.classList.contains('is-open'), '重画后保持手动展开');

// 手动收起也优先：再点收起，重画后不回弹
bashRow2.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok(!bashRow2.classList.contains('is-open'), '手动收起');
window.__rerender();
ok(![...document.querySelector('.work').querySelectorAll('.st-item')]
  .find((node) => node.dataset.step === 't1').querySelector('.st-row').classList.contains('is-open'), '重画后保持手动收起');

// 正在跑的步骤保持铺开：t1 有手动收起记录（manual 优先，上面刚收的），
// 所以用全新步骤 t9 验证 running 的默认行为——无记录 → 铺开。
session.streaming = true;
const liveItem = session.items[session.items.length - 1];
liveItem.blocks.push({ type: 'toolCall', id: 't9', name: 'bash', args: {}, argsText: '', output: '', running: true, done: false, isError: false, durationMs: null });
session.toolIndex.set('t9', { item: liveItem, block: liveItem.blocks[liveItem.blocks.length - 1] });
window.__rerender();
const t9row = [...document.querySelectorAll('.work')]
  .flatMap((wrap) => [...wrap.querySelectorAll('.st-item')])
  .find((node) => node.dataset.step === 't9');
ok(Boolean(t9row), 't9 行在 DOM');
ok(t9row && t9row.querySelector('.st-row').classList.contains('is-open'), '正在跑的步骤保持铺开（不自动收）');
// t9 跑完 → 自动收（无手动记录）
const t9block = session.toolIndex.get('t9').block;
t9block.done = true;
t9block.running = false;
window.__rerender();
const t9rowDone = [...document.querySelectorAll('.work')]
  .flatMap((wrap) => [...wrap.querySelectorAll('.st-item')])
  .find((node) => node.dataset.step === 't9');
ok(t9rowDone && !t9rowDone.querySelector('.st-row').classList.contains('is-open'), 't9 跑完自动收起');

window.__flat(false);
done();
