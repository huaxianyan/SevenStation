// Links in message bodies: URLs stop at punctuation and CJK text; bare Windows paths keep spaces inside folder names.
const { boot, checker } = require('./boot');

const { window } = boot(`
  window.__renderMd = function (text) { return renderMarkdown(text); };
`);

const { ok, done } = checker();
const md = (text) => window.__renderMd(text);

// A folder name with spaces must not cut the path short.
{
  const out = md('看 E:\\Dev\\My Folder\\README.md 这里。');
  ok(
    out.includes('data-path="E:\\Dev\\My Folder\\README.md"'),
    '带空格的路径完整成链：' + out,
  );
  ok(!out.includes('data-path="E:\\Dev\\My"'), '不截断在第一个空格');
  ok(out.endsWith(' 这里。</p>'), '路径后的正文原样保留');
}

// Middle segments with separators stay together, Chinese prose after a space does not.
{
  const out = md('看 E:\\Program Files\\Seven Station\\x.txt 结尾。');
  ok(
    out.includes('data-path="E:\\Program Files\\Seven Station\\x.txt"'),
    '多段空格路径完整：' + out,
  );
  const cn = md('看 E:\\Dev\\单 词\\文件.txt 结尾。');
  ok(cn.includes('data-path="E:\\Dev\\单 词\\文件.txt"'), '含中文的带空格路径完整');
  const end = md('看 E:\\Dev\\My Folder 里。');
  ok(end.includes('data-path="E:\\Dev\\My Folder"'), '路径以空格目录结尾时不吃掉后面的中文');
  const en = md('看 E:\\Dev\\My Folder\\README.md and then more。');
  ok(
    en.includes('data-path="E:\\Dev\\My Folder\\README.md"') && en.includes('</a> and then more'),
    '路径后的英文正文不被吞进链接：' + en,
  );
}

// Inline code paths and quoted paths.
{
  const code = md('看 `E:\\Dev\\My Folder\\README.md` 这里。');
  ok(
    code.includes('<code><a class="link-path" href="#" data-path="E:\\Dev\\My Folder\\README.md"'),
    '行内代码里的带空格路径完整：' + code,
  );
  const quoted = md('看 "E:\\Dev\\My Folder\\README.md" 这里。');
  ok(
    quoted.includes('data-path="E:\\Dev\\My Folder\\README.md"') &&
      !quoted.includes('</a>d') &&
      quoted.endsWith(' 这里。</p>'),
    '带引号路径后面不残留字符：' + quoted,
  );
}

// Two paths separated only by a space stay two links.
{
  const out = md('两个 E:\\a\\b.txt E:\\c\\d.txt 路径');
  ok(
    (out.match(/class="link-path"/g) || []).length === 2 &&
      out.includes('data-path="E:\\a\\b.txt"') &&
      out.includes('data-path="E:\\c\\d.txt"'),
    '空格分隔的两个路径各自成链：' + out,
  );
}

// URLs: CJK punctuation or text glued after the URL stays outside the link.
{
  const cases = [
    ['网址 https://example.com/path，后面。', 'https://example.com/path', '，后面。'],
    ['网址 https://example.com/path然后。', 'https://example.com/path', '然后。'],
    ['网址 https://example.com/path.', 'https://example.com/path', '.'],
    ['网址 https://example.com/path)', 'https://example.com/path', ')'],
    ['网址（https://example.com/path）', 'https://example.com/path', '）'],
  ];
  for (const [input, href, tail] of cases) {
    const out = md(input);
    ok(
      out.includes('href="' + href + '"') && out.endsWith(tail + '</p>'),
      '只链接网址本身（' + input + '）：' + out,
    );
  }
  const query = md('网址 https://example.com/a-b?x=1&y=2#frag，看');
  ok(
    query.includes('href="https://example.com/a-b?x=1&amp;y=2#frag"') && query.endsWith('，看</p>'),
    '查询串与锚点完整保留、中文逗号留外面',
  );
  const paren = md('网址 https://en.wikipedia.org/wiki/Foo_(bar) 正常');
  ok(
    paren.includes('href="https://en.wikipedia.org/wiki/Foo_(bar)"'),
    'URL 里成对的括号保留',
  );
}

// Markdown links still work.
{
  const out = md('链接 [文字](https://example.com/x) 正常');
  ok(
    out.includes('<a href="https://example.com/x" target="_blank" rel="noreferrer">文字</a>'),
    'markdown 链接不受影响：' + out,
  );
}

done();
