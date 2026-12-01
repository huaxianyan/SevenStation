// 平铺模式：一条命令跑完，当场就自动收起——不用等整轮重画。
const { boot, checker } = require('./boot');

const { window, document } = boot(`
  window.__boot = function (messages) {
    const session = makeSession('c1', { isStreaming: true }, messages, 'E:/Dev/S');
    app.byKey.set('c1', session);
    app.currentKey = 'c1';
    session.streaming = true;
    renderThread();
    return session;
  };
  window.__flat = function () { prefs.workFlat = true; renderThread(); };
  window.__patch = function () { patchItem(current().items[current().items.length - 1]); };
`);

const { ok, done } = checker();

// 一条正在跑的 bash，还没有 toolResult
const messages = [
  { role: 'user', content: [{ type: 'text', text: '跑一下' }], timestamp: 1000 },
  {
    role: 'assistant',
    content: [{ type: 'toolCall', id: 'a1', name: 'bash', arguments: { command: 'sleep 1' } }],
    timestamp: 1100,
  },
];

const session = window.__boot(messages);
window.__flat();

const rowOf = (id) => [...document.querySelectorAll('.work')]
  .flatMap((wrap) => [...wrap.querySelectorAll('.st-item')])
  .find((node) => node.dataset.step === id);

const running = rowOf('a1');
ok(Boolean(running), '正在跑的步骤在 DOM 里');
ok(running.querySelector('.st-row').classList.contains('is-open'), '正在跑：内容是铺开的');

// Pi 回报结果：这一步完成（就地更新，不走整轮重画）
const hit = session.toolIndex.get('a1');
hit.block.output = 'done';
hit.block.done = true;
hit.block.running = false;
hit.block.durationMs = 1000;
window.__patch();

const finished = rowOf('a1');
ok(finished && !finished.querySelector('.st-row').classList.contains('is-open'), '跑完当场收起（不等整轮重画）');
ok(finished && finished.classList.contains('is-collapsed'), '收起态带 is-collapsed');
ok(finished && finished.querySelector('.st-flat-block').hidden, '内容块跟着隐藏');

// 用户手动点开完成的步骤：之后再有更新也不该被压回去
finished.querySelector('.st-row').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
ok(finished.querySelector('.st-row').classList.contains('is-open'), '手动点开');
window.__patch();
const afterManual = rowOf('a1');
ok(afterManual && afterManual.querySelector('.st-row').classList.contains('is-open'), '手动展开后，后续更新不再自动收起');

// 思考不受影响：一直铺开
const thinkMessages = [
  { role: 'user', content: [{ type: 'text', text: '想想' }], timestamp: 1000 },
  { role: 'assistant', content: [{ type: 'thinking', thinking: '让我想想这个问题。' }], timestamp: 1100 },
  { role: 'toolResult', toolCallId: 'none', content: [{ type: 'text', text: '' }], timestamp: 1200 },
];
const s2 = window.__boot(thinkMessages);
window.__flat();
const thinkRow = document.querySelector('.st-row.is-thinking');
ok(Boolean(thinkRow), '思考行在 DOM 里');
ok(thinkRow && thinkRow.classList.contains('is-open'), '思考跑完也不收起');

done();
