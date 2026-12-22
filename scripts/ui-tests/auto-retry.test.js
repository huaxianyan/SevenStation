// Auto-retry notices: one card per retry sequence that updates in place, disappears when the retry succeeds,
// and turns into an error record only when every attempt failed.
const { boot, checker } = require('./boot');

const { window, document } = boot(`
  window.__open = (key) => onSessionState({
    type: 'session_state',
    key,
    cwd: 'E:/Dev/SevenStation',
    state: { sessionName: '某条会话', isStreaming: true },
    messages: [],
  });
  window.__event = (key, ev) => onEvent(key, ev);
  window.__get = (key) => app.byKey.get(key);
  window.__render = () => renderThread(true);
  window.__cards = () => [...document.querySelectorAll('.notice-card')].map((n) => n.textContent);
`);

const { ok, done } = checker();
const open = window.__open;
const event = window.__event;
const get = window.__get;
const render = window.__render;
const cards = window.__cards;
const notices = (key) => get(key).items.filter((i) => i.kind === 'notice');

open('c1');
render();

// 1. First attempt shows one warning card.
event('c1', { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, errorMessage: 'ECONNRESET' });
ok(notices('c1').length === 1, '首次重试出现一张提示卡');
ok(notices('c1')[0].level === 'warning', '重试中是 warning 级');
ok(notices('c1')[0].text.includes('正在重试（1/3）') && notices('c1')[0].text.includes('ECONNRESET'), '文案带次数与原因');
ok(cards().length === 1 && cards()[0].includes('正在重试（1/3）'), 'DOM 里也只画一张：' + cards().join(' | '));

// 2. Second attempt updates the same card instead of stacking another one.
event('c1', { type: 'auto_retry_start', attempt: 2, maxAttempts: 3, errorMessage: 'ECONNRESET' });
ok(notices('c1').length === 1, '第二次重试不新增卡片');
ok(notices('c1')[0].text.includes('（2/3）'), '同一张卡改成 2/3');
ok(cards().length === 1 && cards()[0].includes('（2/3）'), 'DOM 也是同一张卡更新：' + cards().join(' | '));

// 3. Retry succeeded: the card goes away at once.
event('c1', { type: 'auto_retry_end', success: true, attempt: 2 });
ok(notices('c1').length === 0, '重试成功后提示移除');
ok(cards().length === 0, 'DOM 里的提示卡也消失：' + cards().join(' | '));

// 4. A later retry sequence in the same turn starts fresh.
event('c1', { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, errorMessage: 'timeout' });
ok(notices('c1').length === 1, '之后再次重试重新出一张');
event('c1', { type: 'auto_retry_end', success: true, attempt: 1 });
ok(notices('c1').length === 0 && cards().length === 0, '第二次重试成功同样清掉');

// 5. All attempts failed: keep one error card with the final reason.
event('c1', { type: 'auto_retry_start', attempt: 3, maxAttempts: 3, errorMessage: 'ECONNRESET' });
event('c1', { type: 'auto_retry_end', success: false, attempt: 3, finalError: 'still broken' });
ok(notices('c1').length === 1, '最终失败保留一条记录');
ok(notices('c1')[0].level === 'error', '最终失败是 error 级');
ok(notices('c1')[0].text.includes('重试 3 次后仍然失败') && notices('c1')[0].text.includes('still broken'), '错误卡写明次数与最终原因：' + notices('c1')[0].text);
ok(cards().length === 1 && cards()[0].includes('still broken'), 'DOM 换成错误卡：' + cards().join(' | '));

// 6. User-aborted retry: clear the card instead of reporting an error.
open('c2');
render();
event('c2', { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, errorMessage: 'ECONNRESET' });
event('c2', { type: 'auto_retry_end', success: false, attempt: 1, finalError: 'Retry cancelled' });
ok(notices('c2').length === 0 && cards().length === 0, '用户中止重试不留提示卡');

// 7. Settled turn with a missed end event does not leave a warning card behind.
open('c3');
render();
event('c3', { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, errorMessage: 'ECONNRESET' });
event('c3', { type: 'agent_settled', aborted: true });
ok(notices('c3').length === 0 && cards().length === 0, '本轮结束兜底清掉未收尾的重试提示');

done();
