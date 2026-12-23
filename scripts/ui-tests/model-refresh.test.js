// Refreshing the model panel: a click must do something, and the button must come back instead of staying on "refreshing...".
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__sent = [];
  send = (message) => window.__sent.push(message);

  window.__seed = () => {
    onSessionState({
      type: 'session_state',
      key: 'c-r',
      cwd: 'E:/Dev/SevenStation',
      state: { sessionName: '刷新', model: { provider: 'magpie', id: 'auto' } },
      messages: [],
    });
    // The model pill needs two or more models and the panel only opens from the pill: with one model renderModelPill closes the panel.
    app.agent = { capabilities: { models: true } };
    app.models = {
      models: [
        { provider: 'magpie', id: 'auto', name: 'auto' },
        { provider: 'magpie', id: 'x', name: 'X' },
      ],
    };
    app.recentModels = [];
    app.currentKey = 'c-r';
    openModelPanel();
  };

  window.__button = () => document.querySelector('.model-refresh');
  window.__again = () => openModelPanel();
  window.__models = (forceName) => dispatch({
    type: 'models',
    key: 'c-r',
    data: {
      models: [
        { provider: 'magpie', id: 'auto', name: forceName || 'auto' },
        { provider: 'magpie', id: 'x', name: 'X' },
      ],
    },
    thinkingLevels: null,
    recent: [],
  });
  window.__sentList = () => window.__sent.slice();
  window.__other = () => onSessionState({ key: 'other', state: { model: { provider: 'magpie', id: 'x' } }, messages: [] });
  window.__visible = () => [modelEntries()[0]?.name, current().state.model.id].join('/');
  window.__remote = () => dispatch({ type: 'models', key: 'unopened', data: { models: [
    { provider: 'magpie', id: 'auto', name: 'remote' }, { provider: 'magpie', id: 'x', name: 'X' }
  ] } });
`);

const { ok, done } = checker();

window.__seed();
const button = window.__button();
ok(Boolean(button), '面板底部有刷新按钮');
ok(button.textContent === '刷新' && !button.disabled, '初始可用：' + button.textContent);

// 1. Click: command sent, button busy
button.click();
const sent = window.__sentList();
const ask = sent.filter((item) => item.type === 'list_models').pop();
ok(Boolean(ask) && ask.force === true, '发了强制重取的请求：' + JSON.stringify(ask));
ok(button.disabled === true, '按钮变灰');
ok(button.textContent === '正在刷新…', '文案变成正在刷新：' + button.textContent);

// 2. List arrives: panel redrawn, button restored
window.__models('auto-新');
const fresh = window.__button();
ok(fresh && !fresh.disabled, '回来的按钮是可用的');
ok(fresh && fresh.textContent === '刷新', '文案复位：' + (fresh && fresh.textContent));
ok(Boolean(fresh) && fresh !== button, '是重画过的新节点（旧节点的忙态不会留着）');

// 3. Reopening the panel is clean too
window.__again();
const reopened = window.__button();
ok(reopened && !reopened.disabled && reopened.textContent === '刷新', '重开面板按钮正常');

window.__other();
window.__models('updated');
ok(window.__visible() === 'updated/x', '切换后收到原对话的刷新结果，保留当前选择');
window.__remote();
ok(window.__visible() === 'remote/x', '其他设备从未打开的对话刷新也能同步');

done();
