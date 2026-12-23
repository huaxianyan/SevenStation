// Enter in the composer: default sends; "换行" lets the textarea insert a newline (phones have no
// Shift key to hold); an IME composition Enter must neither send nor accept a completion.
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__input = document.getElementById('input');
  window.__press = (init = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    for (const [field, value] of Object.entries(init)) {
      Object.defineProperty(event, field, { value });
    }
    window.__input.dispatchEvent(event);
    return event.defaultPrevented;
  };
  window.__enterKey = () => appearance.enterKey;
  window.__hint = () => window.__input.getAttribute('enterkeyhint');
  window.__apply = (patch) => window.__SSApplyAppearance(JSON.stringify(patch));
  window.__adopt = (patch) => adoptAppearance(patch);
  window.__queue = () => {
    onSessionState({
      key: 'c-q',
      state: { sessionName: '队列', model: { provider: 'magpie', id: 'auto' }, queue: [{ id: 'q1', text: '排队中' }] },
      messages: [],
    });
    startQueueEdit(null, app.byKey.get('c-q').queue[0]);
  };
  window.__endQueue = () => finishQueueEdit(true);
`);

const { ok, done } = checker();

window.__input.value = 'hi';
ok(window.__enterKey() === 'send', '默认 Enter 发送');
ok(window.__hint() === 'send', '发送模式下输入法显示发送键');
ok(window.__press() === true, '发送模式下 Enter 被拦下当发送');

window.__adopt({ enterKey: 'newline' });
ok(window.__enterKey() === 'newline', 'adopt 接受 newline');
ok(window.__press() === false, '换行模式下 Enter 放行给 textarea');
window.__apply({ enterKey: 'newline' });
ok(window.__hint() === 'enter', '换行模式下输入法显示回车换行键');

window.__queue();
ok(window.__hint() === 'send', '队列编辑时 Enter 保存，输入法显示发送键');
window.__endQueue();
ok(window.__hint() === 'enter', '退出队列编辑后恢复换行键');

window.__apply({ enterKey: 'send' });
ok(window.__hint() === 'send', '切回发送模式后恢复发送键');
ok(window.__press({ isComposing: true }) === false, '组字中的 Enter 不发送');
ok(window.__enterKey() === 'send', '回到发送模式');

window.__adopt({ enterKey: 'bogus' });
ok(window.__enterKey() === 'send', '未知值不生效');

done();
