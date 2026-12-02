// Thinking in the flat style: upright + muted grey by default; italic is a setting (prefs.thinkItalic).
// Long CJK runs in italic are tiring, so it is off by default; some readers prefer it, hence the switch.
// jsdom does not compute styles, so this reads styles.css directly and asserts those declarations, to keep the defaults from being changed back.
const fs = require('node:fs');
const path = require('node:path');
const { checker } = require('./boot');

const css = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot', 'styles.css'),
  'utf8',
);

// Take every declaration of the .st-flat-think rule
function rule(selector) {
  const at = css.indexOf(selector + ' {');
  if (at < 0) return null;
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  return css.slice(open + 1, close);
}

const { ok, done } = checker();

const body = rule('.st-flat-think');
ok(body !== null, '.st-flat-think 规则还在');

if (body) {
  const decl = body.replace(/\/\*[\s\S]*?\*\//g, ''); // 去掉注释再判断
  ok(!/font-style\s*:\s*italic/.test(decl), '思考块不用斜体');
  ok(/color\s*:\s*var\(--text-mute\)/.test(decl), '思考块用 --text-mute 淡灰');
  ok(/font-size\s*:\s*calc\(/.test(decl), '字号仍跟着 --fs-body 走');
}

done();
