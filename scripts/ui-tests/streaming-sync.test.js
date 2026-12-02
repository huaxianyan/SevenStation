// The sidebar "working" and the stop button in the thread must agree.
// A Core restart (installing does that) takes the running turn with it while the UI still shows "running" - the two disagree.
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__open = (key, streaming) => onSessionState({
    type: 'session_state',
    key,
    cwd: 'E:/Dev/SevenStation',
    state: { sessionName: '某条会话', isStreaming: streaming },
    messages: [],
  });
  window.__list = (items) => dispatch({ type: 'conversation_list', items: items });
  window.__get = (key) => app.byKey.get(key);
  window.__drop = () => dropStaleStreaming();
`);

const { ok, done } = checker();
const open = window.__open;
const list = window.__list;
const get = window.__get;

// 1. Local says running, Core says not: follow Core (this is the "sidebar idle, thread still spinning" mismatch)
open('c-a', true);
ok(get('c-a').streaming === true, '先按 Core 给的 isStreaming=true 建出来');
list([{ id: 'c-a', title: 'A', working: false }]);
ok(get('c-a').streaming === false, 'Core 说没在跑，界面也放掉：' + get('c-a').streaming);

// 2. Core says running: follow at once (Core claimed it after the UI did)
open('c-b', false);
list([{ id: 'c-b', title: 'B', working: true }]);
ok(get('c-b').streaming === true, 'Core 说在跑，界面也认：' + get('c-b').streaming);

// 3. Just sent, Core has not claimed it yet: must not be pushed back to idle
open('c-c', true);
get('c-c').sentAt = Date.now();
list([{ id: 'c-c', title: 'C', working: false }]);
ok(get('c-c').streaming === true, '刚发出去的那条不给打回空闲');

// 4. Same with an unacknowledged bubble
open('c-d', true);
get('c-d').items.push({ id: 'echo1', kind: 'user', text: 'hi', echo: true, state: 'sending' });
list([{ id: 'c-d', title: 'D', working: false }]);
ok(get('c-d').streaming === true, '气泡还在转圈时不判空闲');

// 5. Just connected: drop every local "running" flag
open('c-e', true);
window.__drop();
ok(get('c-e').streaming === false, '重连后本地不复用旧的「正在跑」');

// 6. Conversations missing from the list are unaffected (never-seen ones are not in the cache)
list([{ id: 'c-unknown', title: '没人打开过', working: true }]);
ok(get('c-unknown') === undefined, '没打开过的会话不会凭空建出来');

done();
