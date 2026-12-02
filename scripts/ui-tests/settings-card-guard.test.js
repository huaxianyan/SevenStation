// One card failing to render in settings must not take the following cards with it.
// 2026-11-23: the runtime card referenced a wrong function and every setting after it vanished, with no message.
const { boot, checker } = require('./boot');

const { document, window } = boot(`
  window.__render = function () { renderPage('settings'); };
  // The function is declared in script scope, so patching window does not help; the binding itself has to be replaced.
  window.__errors = [];
  console.error = function (...args) { window.__errors.push(args.join(' ')); };
  window.__break = function () { renderRuntimeCard = function () { throw new Error('故意画崩'); }; };
`);

const { ok, done } = checker();

window.__render();
ok(Boolean(document.getElementById('runtimeCard')), '正常时「运行时」卡片在');
ok(document.body.textContent.includes('Seven Station Core'), '「连接」卡片也在');

// Make the runtime card throw, the rest still renders.
window.__break('renderRuntimeCard');
window.__render();

ok(!document.getElementById('runtimeCard'), '画崩的那张卡片不在（预期）');
ok(document.body.textContent.includes('Seven Station Core'), '崩了之后「连接」卡片还在');
ok(document.body.textContent.includes('最近工作区'), '后面的卡片也照画');
ok(window.__errors.some((line) => line.includes('没画出来')), '控制台里留了一行原因：' + window.__errors.join(' / '));

done();
