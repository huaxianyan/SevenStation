// Opening a conversation that is not in the cache must ask for git state at once.
// (It used to ask only on the "already in cache" path, so the branch pill appeared only after opening, switching away and coming back.)
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__sent = [];
  const rawSend = send;
  send = function (payload) {
    window.__sent.push(payload);
    return rawSend(payload);
  };
  window.__reset = () => { window.__sent.length = 0; };
  window.__openFirst = (key = 'c-first', cwd = 'E:/Dev/SevenStation') => onSessionState({
    type: 'session_state',
    key,
    cwd,
    state: { sessionName: '第一次打开' },
    messages: [],
  });
`);

const { ok, done } = checker();
const sent = () => window.__sent.filter((m) => m.type === 'git_status');

window.__reset();
window.__openFirst();
ok(sent().length === 1, '第一次打开就问了一次 git 状态：' + sent().length);
ok(sent()[0] && sent()[0].key === 'c-first', '问的是这条会话：' + (sent()[0] && sent()[0].key));

// Same conversation pushes state again: throttled, do not hit git on every reconnect
window.__reset();
window.__openFirst();
ok(sent().length === 0, '同一条会话 20 秒内不重复问');

// Switch conversation: ask about the new one immediately
window.__reset();
window.__openFirst();
window.__openFirst('c-second', 'E:/Dev/Android');
ok(sent().length === 1 && sent()[0].key === 'c-second', '换会话会重新问：' + JSON.stringify(sent()[0]));

done();
