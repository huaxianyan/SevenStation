// 扩展页要显示更新状态：有新版的行带「有新版」徽标，钉住的标明不检查，侧栏橙点跟着 updates 走。
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__dispatch = dispatch;
  window.__updates = (pi, packages) => dispatch({
    type: 'updates',
    pi: pi,
    packages: packages,
    checkedAt: '2026-12-01T08:00:00Z',
  });
  window.__extensions = (packages) => dispatch({
    type: 'extensions',
    cwd: 'E:/Dev/SevenStation',
    settingsPath: 'C:/x/settings.json',
    packages: packages,
    commands: [],
    problems: [],
  });
  window.__openPage = () => { app.view = 'extensions'; renderPage('extensions'); };
  window.__badges = () => Array.from(document.querySelectorAll('.item-row')).map((row) =>
    Array.from(row.querySelectorAll('.badge')).map((b) => b.textContent).join(' | '));
  window.__names = () => Array.from(document.querySelectorAll('.item-row .item-name')).map((n) => n.textContent);
  window.__note = () => {
    const n = document.querySelector('.page-head .page-note');
    return n ? n.textContent : '';
  };
  window.__updDotHidden = () => document.getElementById('extensionsUpdate').hidden;
`);

const { ok, done } = checker();

const exts = [
  { source: 'npm:pi-web-access', kind: 'npm', name: 'pi-web-access', path: 'C:/x/pi-web-access', installed: true, version: '0.48.0' },
  { source: 'git:github.com/microsoft/TokenEconomizer', kind: 'git', name: 'TokenEconomizer', path: 'C:/x/TokenEconomizer', installed: true, version: '' },
  { source: 'git:github.com/huaxianyan/pi-smart-compact@v2ex-recovery', kind: 'git', name: 'pi-smart-compact', path: 'C:/x/pi-smart-compact', installed: true, version: '' },
];

// 1. 没有 updates 快照：页头说明去哪查，行不带更新徽标
window.__extensions(exts);
window.__openPage();
ok(window.__names().length === 3, '三行扩展都渲染了');
ok(window.__note().includes('还没检查过更新'), '没有快照时页头说明去哪查：' + window.__note());
ok(!window.__badges().some((b) => b.includes('有新版')), '没有快照时不显示更新徽标');
ok(window.__badges()[2].includes('钉住') === false, '没有快照时也不标钉住（不知道 pinned）');

// 2. 快照到了：TokenEconomizer 有新版，pi-smart-compact 钉住
window.__updates({ hasUpdate: false, installed: '1.7.0', latest: '1.7.0' }, [
  { source: 'npm:pi-web-access', name: 'pi-web-access', kind: 'npm', hasUpdate: false, pinned: false, installed: '0.48.0', latest: '0.48.0' },
  { source: 'git:github.com/microsoft/TokenEconomizer', name: 'TokenEconomizer', kind: 'git', hasUpdate: true, pinned: false, installed: '4a04fe4', latest: '747b801' },
  { source: 'git:github.com/huaxianyan/pi-smart-compact@v2ex-recovery', name: 'pi-smart-compact', kind: 'git', hasUpdate: false, pinned: true, installed: 'abc1234' },
]);
ok(window.__note() === '', '有快照后页头不再提示');
const badges = window.__badges();
ok(badges[1].includes('有新版 747b801'), '有新版的行带徽标和远端提交：' + badges[1]);
ok(badges[2].includes('钉住，不检查更新'), '钉住的行写明不检查：' + badges[2]);
ok(!badges[0].includes('有新版'), '最新的行不带更新徽标：' + badges[0]);

// 3. 侧栏橙点：任一扩展有更新就亮
ok(window.__updDotHidden() === false, '有更新时侧栏橙点显示');

// 4. 全部最新：橙点隐藏、徽标消失
window.__updates({ hasUpdate: false, installed: '1.7.0', latest: '1.7.0' }, [
  { source: 'npm:pi-web-access', name: 'pi-web-access', kind: 'npm', hasUpdate: false, pinned: false, installed: '0.48.0', latest: '0.48.0' },
  { source: 'git:github.com/microsoft/TokenEconomizer', name: 'TokenEconomizer', kind: 'git', hasUpdate: false, pinned: false, installed: '747b801', latest: '747b801' },
  { source: 'git:github.com/huaxianyan/pi-smart-compact@v2ex-recovery', name: 'pi-smart-compact', kind: 'git', hasUpdate: false, pinned: true, installed: 'abc1234' },
]);
ok(window.__updDotHidden() === true, '全部最新时橙点隐藏');
ok(!window.__badges().some((b) => b.includes('有新版')), '全部最新时没有更新徽标');

done();
