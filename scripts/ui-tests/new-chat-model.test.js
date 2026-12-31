// The empty new-chat page must let people pick model and thinking level before the first message.
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__sent = [];
  send = (message) => {
    window.__sent.push(JSON.parse(JSON.stringify(message)));
    return true;
  };
  app.agent = { capabilities: { models: true, thinkingLevels: true } };

  window.__models = (models, defaults) => dispatch({
    type: 'models',
    data: { models },
    thinkingLevels: { levels: ['off', 'low', 'high'] },
    recent: [
      { provider: 'magpie', id: 'auto/b' },
      { provider: 'other', id: 'c' },
    ],
    defaults,
  });

  window.__pillText = () => document.getElementById('modelPillText').textContent;
  window.__pillHidden = () => document.getElementById('modelPill').hidden;
  window.__thinking = () => document.getElementById('thinkingSelect');
  window.__openPanel = () => openModelPanel();
  window.__panelRows = () => Array.from(document.querySelectorAll('.model-row'))
    .map((node) => node.querySelector('.model-row-name').textContent);
  window.__panelRefresh = () => Boolean(document.querySelector('.model-refresh'));
  window.__panelHidden = () => document.getElementById('modelPanel').hidden;
  window.__pick = (name) => {
    const row = Array.from(document.querySelectorAll('.model-row'))
      .find((node) => node.querySelector('.model-row-name').textContent === name);
    if (row) row.click();
    return Boolean(row);
  };
  window.__newChat = () => app.newChat;
  window.__newSession = () => newSession();
  window.__start = (cwd) => startSession(cwd);
  window.__open = (id) => openSession({ id, cwd: 'E:/Dev/SevenStation' });
  window.__recent = () => app.recentModels.map((item) => item.id);
  window.__sessionState = (payload) => dispatch(payload);
  window.__modelsRaw = (payload) => dispatch(payload);
  window.__current = () => ({ key: app.currentKey, state: current() ? current().state : null });
`);

const { ok, done } = checker();
const sent = window.__sent;
const modelA = { provider: 'magpie', id: 'auto/a', name: 'Model A' };
const modelB = { provider: 'magpie', id: 'auto/b', name: 'Model B' };
const modelC = { provider: 'other', id: 'c', name: 'Model C' };
const models = [modelA, modelB, modelC];

ok(window.__pillHidden(), '没有模型清单时先不显示模型胶囊');
window.__models(models, { model: modelA, thinkingLevel: 'high' });

ok(!window.__pillHidden(), '空白新对话也显示模型胶囊');
ok(window.__pillText() === 'Model A', '默认模型来自 Core 的 defaults：' + window.__pillText());
const thinking = window.__thinking();
ok(!thinking.hidden, '空白新对话也显示思考等级');
ok(thinking.value === 'high', '默认思考等级来自 Core 的 defaults：' + thinking.value);

window.__openPanel();
ok(window.__panelRows().includes('Model A') && window.__panelRows().includes('Model B'),
  '空白新对话能打开模型面板：' + JSON.stringify(window.__panelRows()));
ok(!window.__panelRefresh(), '空白新对话没有会话可刷新，不摆刷新按钮');

sent.length = 0;
ok(window.__pick('Model B'), '能选 Model B');
ok(window.__newChat().model && window.__newChat().model.id === 'auto/b',
  '选择先暂存在新对话状态里：' + JSON.stringify(window.__newChat().model));
ok(window.__pillText() === 'Model B', '胶囊立即跟着换：' + window.__pillText());
ok(!sent.some((item) => item.type === 'set_model'), '空白新对话选模型不发 set_model');
ok(window.__panelHidden(), '选完面板关闭');

thinking.value = 'low';
thinking.dispatchEvent(new window.Event('change', { bubbles: true }));
ok(window.__newChat().thinkingLevel === 'low', '选思考等级先暂存：' + window.__newChat().thinkingLevel);
ok(!sent.some((item) => item.type === 'set_thinking'), '空白新对话选思考等级不发 set_thinking');

window.__start('E:/Dev/SevenStation');
const created = sent.filter((item) => item.type === 'new_conversation').pop();
ok(Boolean(created), '发出了 new_conversation');
ok(created && created.model && created.model.provider === 'magpie' && created.model.id === 'auto/b' && created.model.name === 'Model B',
  '建会话带上暂存的模型：' + JSON.stringify(created && created.model));
ok(created && created.thinkingLevel === 'low', '建会话带上暂存的思考等级：' + JSON.stringify(created && created.thinkingLevel));

window.__sessionState({
  type: 'session_state',
  key: 'c-new',
  cwd: 'E:/Dev/SevenStation',
  state: { sessionName: '新对话', model: created.model, thinkingLevel: created.thinkingLevel },
  messages: [],
});
ok(window.__newChat().model === null && window.__newChat().thinkingLevel === null,
  '会话建好后清掉暂存：' + JSON.stringify(window.__newChat()));
ok(window.__current().state.model.id === 'auto/b' && window.__current().state.thinkingLevel === 'low',
  '新会话保留选中的模型和思考等级');

window.__newSession();
const asked = sent.filter((item) => item.type === 'list_models').pop();
ok(Boolean(asked) && !asked.key, '回到新对话时向 Core 要不带会话的模型清单与默认值：' + JSON.stringify(asked));
ok(window.__current().key === null, '已经回到空白新对话');

window.__modelsRaw({
  type: 'models',
  data: { models },
  thinkingLevels: { levels: ['off', 'low', 'high'] },
  recent: [{ provider: 'other', id: 'c' }],
  defaults: { model: modelB, thinkingLevel: 'low' },
});
ok(window.__pillText() === 'Model B', '新对话默认取上次用过的模型：' + window.__pillText());
ok(window.__thinking().value === 'low', '新对话默认取上次用过的思考等级：' + window.__thinking().value);
ok(window.__recent()[0] === 'c', '常用名单仍按 Core 推来的记录');

window.__openPanel();
window.__pick('Model C');
ok(window.__newChat().model.id === 'c', '暂存了 Model C');
window.__open('c-new');
ok(window.__newChat().model === null && window.__newChat().thinkingLevel === null,
  '离开新对话打开已有会话后清掉暂存：' + JSON.stringify(window.__newChat()));

done();
