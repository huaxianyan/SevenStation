// 展开样式里的思考块：正体 + 淡灰，不用斜体。
//
// 斜体的大段中文读着费劲（用户 2026-12-02 要求改掉，改用颜色和正文拉开距离）。
// jsdom 不算样式，所以直接读 styles.css 断言那两条声明，防止以后被改回去。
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
