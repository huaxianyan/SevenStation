// 展开样式里的思考块：默认正体 + 淡灰，斜体是设置里的开关（prefs.thinkItalic）。
//
// 大段中文斜体读着费劲，所以默认不用；但有人偏好斜体，所以留了开关。
// jsdom 不算样式，这里直接读 styles.css 断言那几条声明，防止默认值被改回去。
const fs = require('node:fs');
const path = require('node:path');
const { checker } = require('./boot');

const css = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot', 'styles.css'),
  'utf8',
);

// 取出 .st-flat-think 那条规则的全部声明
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
