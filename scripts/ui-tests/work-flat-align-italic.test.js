// Flat style: content is left-aligned with body text; thinking italic is a setting.
//
// jsdom does not compute styles, so alignment only asserts that the rules in styles.css have
// no left indent; the italic switch asserts real DOM (the render path adds the class from
// prefs.thinkItalic) and that the setting only appears in the flat style.
const fs = require('node:fs');
const path = require('node:path');
const { boot, checker } = require('./boot');

const css = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot', 'styles.css'),
  'utf8',
);

function rule(selector) {
  const at = css.indexOf(selector + ' {');
  if (at < 0) return null;
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close).replace(/\/\*[\s\S]*?\*\//g, '');
}

const { window, document } = boot(`
  window.__render = function (flat) {
    prefs.workFlat = flat;
    const messages = [
      { role: 'user', content: [{ type: 'text', text: '跑一下' }], timestamp: 1000 },
      { role: 'assistant', content: [
        { type: 'thinking', thinking: '先看看目录结构，再决定读哪个文件。' },
        { type: 'toolCall', id: 't1', name: 'bash', arguments: { command: 'ls -la' } },
      ], timestamp: 1100 },
      { role: 'toolResult', toolCallId: 't1', content: [{ type: 'text', text: 'total 24' }], timestamp: 1200, durationMs: 90 },
    ];
    const session = makeSession('c1', { isStreaming: false }, messages, 'E:/Dev/SevenStation');
    app.byKey.set('c1', session);
    app.currentKey = 'c1';
    session.streaming = false;
    renderThread();
  };
  window.__think = () => document.querySelector('.st-flat-think');
  window.__setItalic = (v) => { prefs.thinkItalic = v; renderThread(); };
  window.__appearanceText = function (flat) {
    prefs.workFlat = flat;
    const card = renderAppearanceCard();
    return card.textContent;
  };
`);

const { ok, done } = checker();

// -- Alignment: flat content no longer indents --
const think = rule('.st-flat-think');
const block = rule('.st-flat-block');
ok(think !== null && block !== null, '思考和工具内容两条规则都在');
if (think) ok(!/margin:[^;]*\s24px/.test(think), '思考不缩进 24px');
if (block) ok(!/margin:[^;]*\s24px/.test(block), '工具内容不缩进 24px');
ok(/\.st-flat-think\.is-italic\s*\{[^}]*font-style:\s*italic/.test(css), '斜体是一条可选的 is-italic 规则，不是默认样式');

// -- Italic switch: upright by default, only when turned on --
window.__render(true);
let el = window.__think();
ok(el !== null, '展开样式有思考块');
ok(el && !el.classList.contains('is-italic'), '默认不是斜体');

window.__setItalic(true);
el = window.__think();
ok(el && el.classList.contains('is-italic'), '打开开关后思考变斜体');

window.__setItalic(false);
el = window.__think();
ok(el && !el.classList.contains('is-italic'), '关掉后回到正体');

// -- Settings: the switch only appears in the flat style --
const collapsedText = window.__appearanceText(false);
ok(collapsedText.indexOf('思考用斜体') < 0, '折叠样式下不显示斜体开关');

const flatText = window.__appearanceText(true);
ok(flatText.indexOf('思考用斜体') >= 0, '展开样式下显示斜体开关');

// Cleanup: do not leave state behind for later tests
window.__setItalic(false);

done();
