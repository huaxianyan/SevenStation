// Sidebar conversation context menu: "refresh" sends reload_session, "rename conversation" opens the rename box. The rename button in the top-right corner is gone.
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__sent = [];
  send = (message) => window.__sent.push(message);
  window.__seed = () => {
    onSessionState({
      type: 'session_state',
      key: 'c-a',
      cwd: 'E:/Dev/SevenStation',
      state: { sessionName: '第一条' },
      messages: [],
    });
    app.currentKey = 'c-a';
    app.sessions = [
      { id: 'c-a', title: '第一条', cwd: 'E:/Dev/SevenStation', updatedAt: Date.now() },
      { id: 'c-b', title: '第二条', cwd: 'E:/Dev/SevenStation', updatedAt: Date.now() - 1000 },
    ];
    renderSessionList();
  };
  window.__items = () => Array.from(document.querySelectorAll('.session-item .session-open'));
  window.__right = (index) => {
    window.__items()[index].dispatchEvent(new MouseEvent('contextmenu', {
      bubbles: true, cancelable: true, clientX: 40, clientY: 60,
    }));
  };
  window.__menuLabels = () => Array.from(document.querySelectorAll('.ctx-menu .ctx-item')).map((n) => n.textContent);
  window.__click = (label) => {
    const item = Array.from(document.querySelectorAll('.ctx-menu .ctx-item')).find((n) => n.textContent === label);
    if (item) item.click();
    return Boolean(item);
  };
  window.__modalTitle = () => {
    const h = document.querySelector('.modal h3');
    return h ? h.textContent : '';
  };
  window.__modalValue = () => {
    const i = document.querySelector('.modal input');
    return i ? i.value : null;
  };
  window.__modalInput = () => document.querySelector('.modal input');
  window.__modalSave = () => {
    const b = Array.from(document.querySelectorAll('.modal button')).find((n) => n.textContent === '保存');
    if (b) b.click();
  };
  window.__menuOpen = () => Boolean(document.querySelector('.ctx-menu'));
  window.__sentList = () => window.__sent.slice();
  window.__currentName = () => (app.byKey.get('c-a').state && app.byKey.get('c-a').state.sessionName) || '';
`);

const { ok, done } = checker();

window.__seed();
ok(!window.document.getElementById('renameBtn'), '右上角不再有改名按钮');

// 1. Right-click the current conversation: two items, fixed order
window.__right(0);
const labels = window.__menuLabels();
ok(JSON.stringify(labels) === JSON.stringify(['刷新', '重命名对话']), '菜单两项：' + JSON.stringify(labels));

// 2. Refresh: sends reload_session with the right-clicked key
window.__click('刷新');
const reload = window.__sentList().find((m) => m.type === 'reload_session');
ok(reload && reload.key === 'c-a', '刷新发 reload_session：' + JSON.stringify(reload));
ok(!window.__menuOpen(), '点完菜单收起');

// 3. Rename the current conversation: dialog opens, prefilled with the current name
window.__right(0);
window.__click('重命名对话');
ok(window.__modalTitle() === '给这个对话改个名字', '弹出改名框');
ok(window.__modalValue() === '第一条', '预填当前名字：' + window.__modalValue());
const input = window.__modalInput();
input.value = '新名字';
window.__modalSave();
const rename = window.__sentList().filter((m) => m.type === 'rename_conversation').pop();
ok(rename && rename.id === 'c-a' && rename.title === '新名字', '改名发给当前对话：' + JSON.stringify(rename));

// 4. Right-clicked a conversation that is not current: rename sends that id, leaves the visible title alone
window.__right(1);
window.__click('重命名对话');
ok(window.__modalValue() === '第二条', '右键别的对话预填它自己的名字：' + window.__modalValue());
const input2 = window.__modalInput();
input2.value = '第二条改名';
window.__modalSave();
const rename2 = window.__sentList().filter((m) => m.type === 'rename_conversation').pop();
ok(rename2 && rename2.id === 'c-b' && rename2.title === '第二条改名', '改名发的是右键那条：' + JSON.stringify(rename2));
ok(window.__currentName() === '第一条', '当前对话的标题没被改');

// 5. Esc closes the menu
window.__right(0);
ok(window.__menuOpen(), '菜单开着');
window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
ok(!window.__menuOpen(), 'Esc 收起');

// 6. The context menu suppresses the browser default menu (preventDefault)
let defaultPrevented = null;
const target = window.__items()[0];
target.addEventListener('contextmenu', (event) => { defaultPrevented = event.defaultPrevented; }, false);
window.__right(0);
ok(defaultPrevented === true, '拦下了浏览器默认菜单');

done();
