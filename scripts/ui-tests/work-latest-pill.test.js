// "Back to latest" must not become a card that cannot be dismissed.
//
// Cause: stuck (the user scrolled up) is stored per conversation in workScroll and restored
// after a redraw. With content shorter than one screen, work-body never emits a scroll event,
// so stuck stayed true forever and the pill hung there until clicked.
// Now syncPill and the first-frame restore both check whether scrolling is actually possible.
const { boot, checker } = require('./boot');

const { window, document } = boot(`
  window.__render = function (messages) {
    const session = makeSession('c1', { isStreaming: false }, messages, 'E:/Dev/SevenStation');
    app.byKey.set('c1', session);
    app.currentKey = 'c1';
    session.streaming = false;
    renderThread();
    return session;
  };
  window.__body = () => document.querySelector('.work-body');
  window.__pill = () => document.querySelector('.work-latest');
  window.__openAll = () => {
    document.querySelectorAll('.work-head').forEach((h) => h.click());
  };
  // jsdom has no layout: pin the scroll sizes as needed
  window.__size = (el, scrollHeight, clientHeight) => {
    Object.defineProperty(el, 'scrollHeight', { value: scrollHeight, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: clientHeight, configurable: true });
    let top = 0;
    // Clamp like a browser does: [0, scrollHeight - clientHeight]
    const max = Math.max(0, scrollHeight - clientHeight);
    Object.defineProperty(el, 'scrollTop', {
      get: () => top,
      set: (v) => { top = Math.max(0, Math.min(Number(v) || 0, max)); },
      configurable: true,
    });
  };
  window.__scrollTo = (el, top) => {
    el.scrollTop = top;
    el.dispatchEvent(new window.Event('scroll'));
  };
`);

const messages = [{ role: 'user', content: [{ type: 'text', text: '跑一堆' }], timestamp: 1 }];
for (let i = 0; i < 12; i++) {
  messages.push({
    role: 'assistant',
    content: [
      i % 2 === 0
        ? { type: 'toolCall', id: 't' + i, name: 'bash', arguments: { command: 'echo ' + i } }
        : { type: 'toolCall', id: 't' + i, name: 'read', arguments: { path: 'f' + i } },
    ],
    timestamp: 10 + i,
  });
  messages.push({
    role: 'toolResult',
    toolCallId: 't' + i,
    content: [{ type: 'text', text: 'ok ' + i }],
    timestamp: 11 + i,
    durationMs: 5,
  });
}

const tick = () => new Promise((r) => setTimeout(r, 25));

(async () => {
  const { ok, done } = checker();

  // -- Case 1: when scrollable, show after scrolling up and hide at the bottom --
  window.__render(messages);
  window.__openAll();
  let body = window.__body();
  let pill = window.__pill();
  window.__size(body, 900, 320);

  window.__scrollTo(body, 200); // 翻到中间
  ok(pill.hidden === false, '能滚 + 翻上去：pill 出现');

  window.__scrollTo(body, 580); // 900-320 = 580，正好到底
  ok(pill.hidden === true, '能滚 + 拉到底：pill 消失');

  // -- Case 2: leave a stale "scrolled up" state, then shrink the content (not scrollable) --
  window.__scrollTo(body, 200); // 再翻上去，stuck=true 被记下来
  ok(pill.hidden === false, '再翻上去：pill 又出现');

  window.__render(messages); // 重画：stuck 从 workScroll 恢复
  window.__openAll();
  body = window.__body();
  pill = window.__pill();
  // Content shorter than one screen: scrollHeight == clientHeight
  window.__size(body, 300, 300);
  await tick(); // 等首帧 rAF

  ok(pill.hidden === true, '内容不足一屏：pill 不显示（原来会留下点不掉的卡片）');
  ok(body.scrollTop === 0, '不可滚动时停在原位：' + body.scrollTop);

  // -- Case 3: content grows again, but the state was already reset, so the pill must not reappear by itself --
  window.__render(messages);
  window.__openAll();
  body = window.__body();
  pill = window.__pill();
  window.__size(body, 900, 320);
  await tick();
  ok(pill.hidden === true, '复位之后内容变长：pill 不自己冒出来');
  ok(body.scrollTop >= 579, '内容变长时贴底：' + body.scrollTop);

  done();
})();
