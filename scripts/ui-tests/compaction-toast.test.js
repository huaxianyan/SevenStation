// The compaction notice belongs to the conversation being compacted only: other conversations must not see "compacting context".
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__dispatch = dispatch;
  window.__sent = [];
  send = (message) => window.__sent.push(message);
  window.__seed = (key, name) => onSessionState({
    type: 'session_state',
    key: key,
    cwd: 'E:/Dev/SevenStation',
    state: { sessionName: name },
    messages: [],
  });
  window.__fire = (key, type) => window.__dispatch({
    type: 'event',
    key: key,
    event: { type: type },
  });
  window.__toasts = () => Array.from(document.querySelectorAll('.toast')).map((n) => n.textContent);
  window.__sentList = () => window.__sent;
  window.__currentKey = () => app.currentKey;
  window.__switch = (key) => openSession({ id: key, cwd: 'E:/Dev/SevenStation' });
  // Look at the compaction card only: dismissToast depends on the animation onfinish, which never fires in jsdom, so old dismissed cards linger in the DOM.
  window.__toastVisible = () => {
    const t = Array.from(document.querySelectorAll('.toast')).find((n) =>
      n.textContent.includes('正在压缩') && !n.dataset.leaving);
    return Boolean(t) && !t.hidden;
  };
  window.__toastHidden = () => {
    const t = Array.from(document.querySelectorAll('.toast')).find((n) =>
      n.textContent.includes('正在压缩') && !n.dataset.leaving);
    return Boolean(t) && t.hidden;
  };
  window.__compactBtn = () => {
    const b = document.getElementById('compactBtn');
    if (b) b.click();
    return Boolean(b);
  };
`);

window.Element.prototype.animate = window.Element.prototype.animate || function () { return { cancel() {} }; };

const { ok, done } = checker();

// A is current, B is in the background
// onSessionState points currentKey at whichever arrives last: seed A last to make A current.
window.__seed('c-b', 'B');
window.__seed('c-a', 'A');

// 1. Background B starts compacting: no notice here
ok(window.__currentKey() === 'c-a', '当前对话是 A：' + window.__currentKey());
window.__fire('c-b', 'compaction_start');
ok(!window.__toasts().some((t) => t.includes('压缩')), '别的对话压缩，这里没有提示：' + JSON.stringify(window.__toasts()));

// 2. Current conversation A starts compacting: "compacting context" appears
window.__fire('c-a', 'compaction_start');
let toasts = window.__toasts();
ok(toasts.some((t) => t.includes('正在压缩上下文')), '当前对话压缩时出现提示：' + JSON.stringify(toasts));

// 3. B finishes: the A card is untouched (it is not A result)
window.__fire('c-b', 'compaction_end');
toasts = window.__toasts();
ok(toasts.some((t) => t.includes('正在压缩上下文')), 'B 的结束不会动 A 的卡片：' + JSON.stringify(toasts));
ok(!toasts.some((t) => t.includes('已压缩')), '没有 B 的「已压缩」弹这里：' + JSON.stringify(toasts));

// 4. A finishes: the card flips to "context compacted"
window.__fire('c-a', 'compaction_end');
toasts = window.__toasts();
ok(toasts.some((t) => t.includes('上下文已压缩')), 'A 的卡片翻成已压缩：' + JSON.stringify(toasts));
ok(!toasts.some((t) => t.includes('正在压缩')), '「正在压缩」不见了：' + JSON.stringify(toasts));
const stats = window.__sentList().filter((m) => m.type === 'refresh_stats');
ok(stats.some((m) => m.key === 'c-a'), '刷新了 A 的用量');

// 5. Pi auto-compaction (no button clicked): still reported at the end
window.__fire('c-a', 'compaction_start');
window.__fire('c-a', 'compaction_end');
ok(window.__toasts().some((t) => t.includes('上下文已压缩')), '自动压缩结束时也有提示');


// 6. The card follows the conversation on switch: hidden on B, back on A (still compacting), removed when B finishes
window.__fire('c-a', 'compaction_start');
ok(window.__toastVisible(), 'A 压缩时卡片可见');
window.__switch('c-b');
ok(window.__toastHidden(), '切到 B 后 A 的卡片藏起来');
window.__switch('c-a');
ok(window.__toastVisible(), '切回 A 卡片又显出来（压缩还在进行）');
window.__switch('c-b');
window.__fire('c-a', 'compaction_end');
ok(!window.__toastVisible() && !window.__toastHidden(), '后台压缩结束时卡片收走（标记 leaving）');
window.__switch('c-a');
ok(!window.__toastVisible() && !window.__toastHidden(), '切回 A 也没有残留卡片');

done();
