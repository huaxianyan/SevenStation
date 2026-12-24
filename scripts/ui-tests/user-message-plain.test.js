// User messages are plain text: asterisks and Markdown markers must stay visible, line breaks stay,
// and bare URLs / absolute paths remain clickable.
const fs = require('node:fs');
const path = require('node:path');
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__user = userNode;
`);

const { ok, done } = checker();
const user = (text) => window.__user({ id: 'u-plain', kind: 'user', text, images: [] });
const body = (node) => node.querySelector('.md').textContent;

{
  const single = user('S*E*');
  ok(body(single) === 'S*E*', '成对星号原样保留：' + body(single));
  ok(!single.querySelector('em, strong, code'), '不生成强调或代码标签');

  const spaced = user('a * b * c');
  ok(body(spaced) === 'a * b * c', '两个星号不被吃掉：' + body(spaced));

  const many = user('*******');
  ok(body(many) === '*******', '连续星号原样保留：' + body(many));

  const markdown = user('**粗体** 与 `代码` 与 # 标题');
  ok(
    body(markdown) === '**粗体** 与 `代码` 与 # 标题' &&
      !markdown.querySelector('strong, em, code, h1'),
    'Markdown 标记在用户消息里只当普通字符：' + body(markdown),
  );

  const html = user('<b>不是标签</b>');
  ok(
    body(html) === '<b>不是标签</b>' && !html.querySelector('b'),
    '尖括号按原文显示、不注入标签',
  );
}

{
  const multiline = user('第一行\n第二行\n\n第四行');
  ok(body(multiline) === '第一行\n第二行\n\n第四行', '换行原样保留');
  const css = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot', 'styles.css'),
    'utf8',
  );
  ok(/\.msg\.user \.md\s*\{[^}]*white-space:\s*pre-wrap/.test(css), '用户气泡用 pre-wrap 显示换行');
}

{
  const text = '看 https://example.com/a 和 E:\\Dev\\SevenStation\\README.md 以及 S*E*';
  const node = user(text);
  const url = node.querySelector('a.link-out');
  const file = node.querySelector('a.link-path');
  ok(Boolean(url) && url.getAttribute('href') === 'https://example.com/a', 'URL 仍可点击');
  ok(file && file.dataset.path === 'E:\\Dev\\SevenStation\\README.md', '绝对路径仍可点击');
  ok(body(node) === text, '加链接后正文仍是原话：' + body(node));
}

{
  const node = user('看*这*个\n\n需要读取这些文件：\n- E:\\Dev\\SevenStation\\README.md');
  ok(body(node) === '看*这*个', '文件清单拆走后正文不丢星号');
  ok(Boolean(node.querySelector('.msg-file')), '文件胶囊照常显示');
}

done();
