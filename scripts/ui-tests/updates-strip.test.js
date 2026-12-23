// Update notice: only shown when something is new; "later" silences this open only; nothing at all when everything is current.
const { boot, checker } = require('./boot');

const { document, window } = boot(`
  window.__dispatch = dispatch;
  window.__session = function (key, models) {
    const session = makeSession(key, { isStreaming: false }, [], 'E:/Dev/SevenStation');
    app.models = { models };
    app.byKey.set(key, session);
    app.currentKey = key;
    return session;
  };
  window.__switchView = switchView;
  window.__undismiss = function () { app.updDismissed = false; };
`);

const { ok, done } = checker();

const strip = () => document.getElementById('updStrip');
const text = () => document.getElementById('updText').textContent;
const navIcon = () => document.getElementById('extensionsUpdate').hidden;
const button = (id) => document.getElementById(id);

const piUpdate = {
  type: 'updates',
  checkedAt: '2026-11-22T16:00:00.000Z',
  pi: { name: 'Pi', installed: '1.5.2', latest: '1.6.0', hasUpdate: true, pinned: false, error: '' },
  packages: [
    { name: 'pi-btw', installed: '0.8.1', latest: '0.8.1', hasUpdate: false },
    { name: 'TokenEconomizer', installed: '4a04fe4', latest: '1bfeccd', hasUpdate: true },
  ],
};

// Nothing at first: no strip and no sidebar mark.
ok(strip().hidden, '还没查过的时候不露提示条');
ok(navIcon(), '还没查过的时候侧栏没有标记');

// New version available: one strip, in plain words, no internal jargon.
window.__dispatch(piUpdate);
ok(!strip().hidden, '查到 Pi 有新版就露出来');
ok(text().includes('1.5.2 → 1.6.0'), '提示条里写着从哪个版本到哪个版本：' + text());
ok(text().includes('1 个扩展'), '顺带说清还有几个扩展：' + text());
ok(!/\u5192\u70df|registry|PATH|semver/.test(text()), '提示条里不出现内部术语');
ok(!navIcon(), '侧栏「扩展」前面出现升级标记');

// "Later" silences this open only; the sidebar mark stays (it states a fact).
button('updLater').click();
ok(strip().hidden, '点「稍后」提示条收起来');
window.__dispatch(piUpdate);
ok(strip().hidden, '同一轮里再收到推送也不再弹');
ok(!navIcon(), '侧栏标记不受「稍后」影响');

// All current: nothing shown.
window.__dispatch({
  type: 'updates',
  checkedAt: '2026-11-22T17:00:00.000Z',
  pi: { installed: '1.6.0', latest: '1.6.0', hasUpdate: false },
  packages: [{ name: 'pi-btw', installed: '0.8.1', latest: '0.8.1', hasUpdate: false }],
});
ok(navIcon(), '都没更新时侧栏标记收起来');

// Only an extension has an update: do not mention Pi. (New round: reopening the client makes "later" expire)
window.__undismiss();
window.__dispatch({
  type: 'updates',
  checkedAt: '2026-11-22T18:00:00.000Z',
  pi: { installed: '1.6.0', latest: '1.6.0', hasUpdate: false },
  packages: [
    { name: 'a', installed: '1.0.0', latest: '1.1.0', hasUpdate: true },
    { name: 'b', installed: '2.0.0', latest: '3.0.0', hasUpdate: true },
  ],
});
ok(text() === '2 个扩展有新版本', '只有扩展有更新时只说扩展：' + text());
ok(!navIcon(), '侧栏标记亮着');

// Runtime card in settings: version, badge, updatable list.
window.__switchView('settings');
const card = document.getElementById('runtimeCard');
ok(Boolean(card), '设置页里有「运行时」卡片');
const cardText = card.textContent;
ok(cardText.includes('1.6.0'), '卡片里写着装着的 Pi 版本');
const piRow = [...card.querySelectorAll('.kv-row')].find((row) => row.querySelector('.kv-key').textContent === 'Pi');
ok(!piRow.querySelector('.upd-badge'), 'Pi 是最新时不挂「有新版」徽标');
const rows = [...card.querySelectorAll('.upd-detail-row')].map((row) => row.textContent);
ok(rows.length === 2, '可更新的扩展逐条列出来：' + rows.join(' | '));
ok(rows.some((line) => line.includes('1.0.0') && line.includes('1.1.0')), '清单里带着版本对');
const check = [...card.querySelectorAll('button')].find((node) => node.textContent.includes('检查'));
ok(Boolean(check), '卡片上有个「检查更新」');

// Model catalog row: when cached, say how many entries and when they were fetched. Redrawing replaces the whole card, so it is looked up fresh here.
const fresh = () => document.getElementById('runtimeCard');
const modelRow = () => [...fresh().querySelectorAll('.kv-row')]
  .find((row) => row.querySelector('.kv-key').textContent === '模型目录');
window.__dispatch({
  type: 'updates',
  checkedAt: '2026-11-22T18:00:00.000Z',
  pi: { installed: '1.6.0', latest: '1.6.0', hasUpdate: false },
  packages: [],
  models: { count: 24, cachedAt: new Date(Date.now() - 2 * 3600 * 1000).toISOString() },
});
ok(Boolean(modelRow()), '卡片里有「模型目录」一行');
ok(modelRow().textContent.includes('24 个'), '写着有几个模型：' + modelRow().textContent);
ok(!/小时前|分钟前/.test(modelRow().textContent), '计数后面不再挂时间：' + modelRow().textContent);
const refetch = [...fresh().querySelectorAll('button')].find((node) => node.textContent.includes('重取'));
ok(Boolean(refetch), '有个重取模型的按钮');
ok(refetch.disabled, '没有打开的对话时按钮按住（取清单要问 Pi）');

// The card must still render after "re-fetch models": this once referenced a function that did not exist, threw on click, and everything from the runtime card down vanished from settings.
const session = window.__session('c-models', [
  { provider: 'magpie', id: 'auto/deepseek-v4.1-flash', name: 'DeepSeek' },
  { provider: 'magpie', id: 'auto/glm-5.2', name: 'GLM' },
]);
window.__dispatch({
  type: 'updates',
  checkedAt: '2026-11-22T19:00:00.000Z',
  pi: { installed: '1.6.0', latest: '1.6.0', hasUpdate: false },
  packages: [],
  models: { count: 2, cachedAt: new Date(Date.now() - 3600 * 1000).toISOString() },
});
const refetchButton = () => [...document.getElementById('runtimeCard').querySelectorAll('button')]
  .find((node) => node.textContent.includes('重取'));
ok(!refetchButton().disabled, '有对话时「重取模型」可以点');
refetchButton().click();
window.__dispatch({
  type: 'models',
  key: session.key,
  data: { models: [{ provider: 'magpie', id: 'a', name: 'A' }, { provider: 'magpie', id: 'b', name: 'B' }, { provider: 'magpie', id: 'c', name: 'C' }] },
  thinkingLevels: {},
});
ok(Boolean(document.getElementById('runtimeCard')), '重取之后「运行时」卡片还在（不再整段消失）');
const after = [...document.getElementById('runtimeCard').querySelectorAll('.kv-row')]
  .find((row) => row.querySelector('.kv-key').textContent === '模型目录');
ok(after.textContent.includes('3 个'), '条数换成新的了：' + after.textContent);
ok(!/刚刚|小时前|分钟前/.test(after.textContent), '重取之后也不显示时间：' + after.textContent);

done();
