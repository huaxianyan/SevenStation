// Notice cards are slot-based: repeated errors replace each other, retries replace the error card,
// success clears everything, and a final failure stays only until the next user message starts.
const { boot, checker } = require('./boot');

const { window, document } = boot(`
  window.__open = (key) => onSessionState({
    type: 'session_state',
    key,
    cwd: 'E:/Dev/SevenStation',
    state: { sessionName: '提示卡片', isStreaming: true },
    messages: [],
  });
  window.__event = (key, ev) => onEvent(key, ev);
  window.__dispatch = (msg) => dispatch(msg);
  window.__get = (key) => app.byKey.get(key);
  window.__render = () => renderThread(true);
  window.__echo = echoPrompt;
  window.__cards = () => [...document.querySelectorAll('.notice-card')].map((n) => n.textContent);
`);

const { ok, done } = checker();
const open = window.__open;
const event = window.__event;
const dispatch = window.__dispatch;
const get = window.__get;
const render = window.__render;
const echo = window.__echo;
const cards = window.__cards;
const notices = (key) => get(key).items.filter((item) => item.kind === 'notice');

open('c1');
render();

// 1. Repeated provider/core errors replace each other in the same error slot.
dispatch({ type: 'error', key: 'c1', message: 'Request timed out after 60s' });
ok(notices('c1').length === 1 && cards().length === 1, '第一次错误只出现一张卡片');
ok(cards()[0].includes('Request timed out after 60s'), '错误卡片显示原文：' + cards()[0]);
dispatch({ type: 'error', key: 'c1', message: '第二次错误' });
ok(notices('c1').length === 1 && cards().length === 1, '第二次错误覆盖同一张卡片，不叠加');
ok(cards()[0].includes('第二次错误'), '卡片更新成最新错误：' + cards()[0]);
event('c1', { type: 'error', error: { message: '会话内错误' } });
ok(notices('c1').length === 1 && cards().length === 1, '事件流错误也复用同一张错误卡片');
ok(cards()[0].includes('会话内错误'), '事件错误替换旧内容：' + cards()[0]);

// 2. Starting a retry replaces the error card with the warning card; success clears it.
event('c1', { type: 'auto_retry_start', attempt: 1, maxAttempts: 3, errorMessage: 'ECONNRESET' });
ok(notices('c1').length === 1 && cards().length === 1, '开始重试后仍只有一张卡片');
ok(cards()[0].includes('正在重试（1/3）'), '卡片变成重试提示：' + cards()[0]);
event('c1', { type: 'auto_retry_end', success: true, attempt: 1 });
event('c1', { type: 'agent_settled', aborted: false });
ok(notices('c1').length === 0 && cards().length === 0, '重试成功并结束后没有残留卡片：' + cards().join(' | '));
render();

// 3. A final failure stays as one error card after settling.
event('c1', { type: 'error', error: { message: 'timeout' } });
event('c1', { type: 'auto_retry_start', attempt: 3, maxAttempts: 3, errorMessage: 'ECONNRESET' });
event('c1', { type: 'auto_retry_end', success: false, attempt: 3, finalError: 'still broken' });
event('c1', { type: 'agent_settled', aborted: false });
ok(notices('c1').length === 1 && cards().length === 1, '最终失败后保留一张错误卡片');
ok(cards()[0].includes('重试 3 次后仍然失败') && cards()[0].includes('still broken'), '错误卡片写明最终失败原因：' + cards()[0]);
render();

// 4. Starting the next user round clears the previous failure card.
get('c1').streaming = false;
echo(get('c1'), '下一句', [], []);
ok(notices('c1').length === 0 && cards().length === 0, '新的一轮开始后清掉上一轮错误卡片：' + cards().join(' | '));

// 5. An incoming user message (queued/other device) clears the previous error too.
open('c2');
render();
event('c2', { type: 'error', error: { message: '超时' } });
ok(cards().length === 1, 'c2 出现错误卡片');
event('c2', { type: 'message_end', message: { role: 'user', content: [{ type: 'text', text: '来了' }], timestamp: 1000 } });
ok(notices('c2').length === 0 && cards().length === 0, '收到新的用户消息后清掉上一轮错误卡片：' + cards().join(' | '));

done();
