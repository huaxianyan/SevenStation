// Attachment display after feedback: message B (uniform tiles + file pills, right aligned)
// and composer A (lightweight chips with system open / path menu). Files are references only;
// the prompt tells the model what file exists instead of inlining its text.
const fs = require('node:fs');
const path = require('node:path');
const { boot, checker } = require('./boot');

const { window, document } = boot(`
  window.__split = splitPromptFileRefs;
  window.__user = userNode;
  window.__turn = turnNode;
  window.__paint = renderAttachments;
  window.__attachments = function (list) {
    app.attachments = list;
    renderAttachments();
  };
  window.__submit = function (text, attachments) {
    const session = makeSession('c-echo', { isStreaming: false }, [], 'E:/Dev/SevenStation');
    app.byKey.set('c-echo', session);
    app.currentKey = 'c-echo';
    renderThread();
    app.attachments = attachments;
    el.input.value = text;
    submitPrompt();
    return session;
  };
`);

const { ok, done } = checker();
const click = (node) => node.dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true }));
const key = (node, value) => {
  const event = new window.KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true });
  node.dispatchEvent(event);
  return event;
};

const css = fs.readFileSync(
  path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot', 'styles.css'),
  'utf8',
);

// ── Prompt file list is parsed for display only
{
  const text = '看这两个文件\n\n需要读取这些文件：\n- E:\\Dev\\SevenStation\\README.md\n- D:\\My Docs\\说明 书.txt';
  const split = window.__split(text);
  ok(split.body === '看这两个文件', '气泡正文去掉文件清单');
  ok(split.files.length === 2, '两条文件路径被拆出来');
  ok(split.files[0].name === 'README.md' && split.files[0].path === 'E:\\Dev\\SevenStation\\README.md', '文件名取路径末段');
  ok(split.files[1].name === '说明 书.txt', '带空格的文件名完整保留');

  const only = window.__split('需要读取这些文件：\n- C:\\a\\b.txt');
  ok(only.body === '' && only.files.length === 1, '只发文件时正文为空、胶囊还在');

  const inline = '看这一份\n\n需要读取这些文件：\n- note.txt（无路径，内容如下）\n```\nhello\n```';
  const kept = window.__split(inline);
  ok(kept.files.length === 1 && kept.body === '看这一份', '内联文件也被拆出来');
  ok(kept.files[0].name === 'note.txt' && kept.files[0].path === '' && kept.files[0].text === 'hello', '内联文件名与内容都保留');

  const mixed = '一起看\n\n需要读取这些文件：\n- E:\\Dev\\SevenStation\\README.md\n- note.txt（无路径，内容如下）\n```\nhello\n```\n- data.json（无路径，内容如下）\n```\n{"a":1}\n```';
  const both = window.__split(mixed);
  ok(both.body === '一起看' && both.files.length === 3, '有路径与无路径文件可以混在一起');
  ok(both.files[0].path === 'E:\\Dev\\SevenStation\\README.md' && both.files[1].text === 'hello' && both.files[2].text === '{"a":1}', '混排时各自的路径与内容没有串位');

  const refOnly = '看文件\n\n需要读取这些文件：\n- report.pdf（无路径，大小 2 KB，类型 application/pdf）\n- bare.bin（无路径）';
  const refs = window.__split(refOnly);
  ok(refs.files.length === 2 && refs.files[0].name === 'report.pdf' && refs.files[0].path === '', '只有文件信息的引用也能拆出来');
  ok(refs.files[0].text === null && refs.files[0].detail === '大小 2 KB，类型 application/pdf', '保留大小与类型信息');
  ok(refs.files[1].name === 'bare.bin' && refs.files[1].detail === '', '没有元信息的引用也保留文件名');
}

// ── User bubble: tiles and file pills all start from the left edge of the bubble
{
  const text = '看看这几张图和两个文件\n\n需要读取这些文件：\n- E:\\Dev\\SevenStation\\docs\\README.md\n- E:\\Dev\\SevenStation\\src\\Foo.cs';
  const node = window.__user({
    id: 'u1',
    kind: 'user',
    text,
    images: ['data:image/png;base64,AAA', 'data:image/png;base64,BBB'],
  });
  document.body.appendChild(node);

  ok(node.querySelector('.md').textContent.includes('看看这几张图和两个文件'), '原话仍在');
  ok(!node.querySelector('.md').textContent.includes('需要读取这些文件'), '正文里不再显示文件清单字样');
  ok(!node.querySelector('.md').textContent.includes('README.md'), '文件路径不再以正文行出现');

  const images = node.querySelectorAll('.images img');
  ok(images.length === 2, '两张图片都画成缩略格');
  ok([...images].every((img) => img.dataset.zoom === '1'), '图片都带点击放大标记');
  ok(node.querySelectorAll('.msg-file').length === 2, '两个文件画成胶囊');
  const first = node.querySelector('.msg-file');
  ok(first.querySelector('.msg-file-name').textContent === 'README.md', '胶囊显示文件名');
  ok(first.dataset.path === 'E:\\Dev\\SevenStation\\docs\\README.md', '胶囊保存完整路径');
  ok(first.title === 'E:\\Dev\\SevenStation\\docs\\README.md', '悬停提示显示完整路径');

  // File pill click opens the existing path menu (and does not get closed by the document click).
  click(first);
  const menu = document.querySelector('.ctx-menu');
  ok(Boolean(menu), '点文件胶囊打开路径菜单');
  ok([...menu.querySelectorAll('.ctx-item')].map((item) => item.textContent).includes('复制路径'), '路径菜单里有操作项');
  click(document.body);
  ok(!document.querySelector('.ctx-menu'), '点别处收起路径菜单');

  // Image click opens the viewer; close button / Esc / backdrop all close it.
  click(images[0]);
  let zoom = document.querySelector('.image-zoom');
  ok(Boolean(zoom) && zoom.querySelector('img').src.endsWith('AAA'), '点用户消息里的图片打开查看器');
  const close = zoom.querySelector('.image-zoom-close');
  ok(Boolean(close), '查看器有关闭按钮');
  click(close);
  ok(!document.querySelector('.image-zoom'), '关闭按钮能关闭查看器');

  click(images[1]);
  const esc = key(document, 'Escape');
  ok(!document.querySelector('.image-zoom') && esc.defaultPrevented, 'Esc 关闭查看器');

  click(images[0]);
  zoom = document.querySelector('.image-zoom');
  click(zoom);
  ok(!document.querySelector('.image-zoom'), '点查看器背景能关闭');

  node.remove();
}

// ── Legacy pathless inline file in a sent message: same pill, click previews its content
{
  const text = '文件内容\n\n需要读取这些文件：\n- note.sha256（无路径，内容如下）\n```\n839ca4d0b8c2f3495fae990b193cfdc6b4449b8358f9885ad265d9ba7753103e\n\n```';
  const node = window.__user({ id: 'u-inline', kind: 'user', text, images: [] });
  document.body.appendChild(node);

  ok(!node.querySelector('.md').textContent.includes('需要读取这些文件'), '无路径文件也不把清单留在正文');
  ok(!node.querySelector('.md').textContent.includes('839ca4d0'), '内联内容收进文件胶囊的预览里');
  const chip = node.querySelector('.msg-file');
  ok(Boolean(chip) && chip.querySelector('.msg-file-name').textContent === 'note.sha256', '无路径文件也画成文件胶囊');
  ok(!chip.dataset.path, '无路径胶囊不伪造路径');
  click(chip);
  ok(!document.getElementById('modal').hidden, '点无路径文件打开内容预览');
  ok(document.querySelector('.modal-text-preview').textContent.includes('839ca4d0b8c2f3495fae990b193cfdc6b4449b8358f9885ad265d9ba7753103e'), '预览里是文件原文');
  click(document.querySelector('.modal-actions .ghost-btn'));
  ok(document.getElementById('modal').hidden, '关闭无路径文件预览');
  node.remove();
}

// ── Pathless file reference in a sent message: pill with metadata, no empty preview
{
  const text = '看看这个\n\n需要读取这些文件：\n- report.pdf（无路径，大小 2 KB，类型 application/pdf）';
  const node = window.__user({ id: 'u-ref', kind: 'user', text, images: [] });
  document.body.appendChild(node);

  ok(node.querySelector('.md').textContent === '看看这个', '文件引用从正文里拆出来');
  const chip = node.querySelector('.msg-file');
  ok(Boolean(chip) && chip.querySelector('.msg-file-name').textContent === 'report.pdf', '文件引用画成胶囊');
  click(chip);
  const note = document.querySelector('.modal-message');
  ok(Boolean(note) && note.textContent.includes('大小 2 KB，类型 application/pdf'), '点开显示文件信息');
  ok(note.textContent.includes('没有本机路径'), '说明模型只收到文件信息');
  ok(!document.querySelector('.modal-text-preview'), '不画空的内容预览');
  click(document.querySelector('.modal-actions .ghost-btn'));
  node.remove();
}

// ── Assistant image block keeps its aspect ratio and has a height cap
{
  const turn = {
    items: [
      { id: 'u2', kind: 'user', text: '问题', images: [], ts: 1000 },
      { id: 'a2', kind: 'assistant', blocks: [{ type: 'image', url: 'data:image/png;base64,CCC' }], ts: 1100, endTs: 1200 },
    ],
  };
  const node = window.__turn(turn, { streaming: false }, false);
  document.body.appendChild(node);
  const img = node.querySelector('img.msg-image');
  ok(Boolean(img) && img.dataset.zoom === '1', '助手消息里的图片块可点开');
  click(img);
  ok(Boolean(document.querySelector('.image-zoom')), '助手图片打开查看器');
  key(document, 'Escape');

  const rule = css.match(/\.msg\.assistant \.msg-image\s*\{([^}]*)\}/);
  ok(Boolean(rule) && /max-height:\s*280px/.test(rule[1]), '助手图片有高度上限');
  ok(/\.msg\.assistant \.msg-image\s*\{[^}]*object-fit:\s*contain/.test(css), '助手图片保持比例');
  node.remove();
}

// ── Composer chips: image preview, file path menu or inline preview, remove still only removes
{
  const calls = [];
  window.__TAURI__ = {
    core: {
      invoke: (command, args) => {
        calls.push([command, args]);
        return Promise.resolve();
      },
    },
  };

  window.__attachments([
    { kind: 'image', name: '截图.png', mimeType: 'image/png', data: 'AAA', dataUrl: 'data:image/png;base64,AAAA' },
    { kind: 'file', name: 'README.md', path: 'E:\\Dev\\SevenStation\\README.md', size: 0, mimeType: '' },
    { kind: 'file', name: 'note.txt', path: '', size: 10, mimeType: 'text/plain' },
  ]);

  const chips = document.querySelectorAll('#attachments .attachment');
  ok(chips.length === 3, '三条附件都画出');
  ok(chips[0].classList.contains('is-image'), '图片胶囊带图片标记');
  ok(chips[1].querySelector('.attachment-icon'), '文件胶囊仍是图标');

  // Image chip click opens the image, not the path menu.
  click(chips[0]);
  let zoom = document.querySelector('.image-zoom');
  ok(Boolean(zoom) && zoom.querySelector('img').src.endsWith('AAAA'), '输入区图片胶囊点击看大图');
  key(document, 'Escape');
  ok(!document.querySelector('.image-zoom'), 'Esc 关闭输入区看大图');

  // File chip with a path opens the shell path menu.
  click(chips[1]);
  let menu = document.querySelector('.ctx-menu');
  ok(Boolean(menu), '输入区文件胶囊点击打开路径菜单');
  const reveal = [...menu.querySelectorAll('.ctx-item')].find((item) => item.textContent === '打开所在目录');
  ok(Boolean(reveal), '壳里提供打开所在目录');
  click(reveal);
  ok(calls.length === 1 && calls[0][0] === 'reveal_in_explorer', '菜单项调到 reveal_in_explorer');
  ok(calls[0][1].path === 'E:\\Dev\\SevenStation\\README.md', '传的是完整路径');

  // File without a path: show its metadata instead of pretending to read it.
  click(chips[2]);
  ok(!document.querySelector('.ctx-menu'), '无路径文件不弹路径菜单');
  ok(!document.getElementById('modal').hidden, '无路径文件打开信息预览');
  const note = document.querySelector('.modal-message');
  ok(Boolean(note) && note.textContent.includes('大小 10 B') && note.textContent.includes('类型 text/plain'), '信息里带大小与类型');
  ok(note.textContent.includes('没有本机路径'), '说明没有本机路径');
  ok(!document.querySelector('.modal-text-preview'), '没有内容时不画空预览框');
  click(document.querySelector('.modal-actions .ghost-btn'));
  ok(document.getElementById('modal').hidden, '关闭文件信息');

  // × removes the chip and must not open the viewer / menu.
  click(chips[0].querySelector('.attachment-remove'));
  ok(document.querySelectorAll('#attachments .attachment').length === 2, '× 只移除对应附件');
  ok(!document.querySelector('.image-zoom'), '点 × 不会顺带打开大图');
  ok(!document.querySelector('.ctx-menu'), '点 × 不会顺带打开路径菜单');
}

// ── While sending, files must not be drawn as broken image tiles and the file pills are already visible
{
  const image = {
    kind: 'image',
    name: '截图.png',
    mimeType: 'image/png',
    data: 'AAA',
    dataUrl: 'data:image/png;base64,AAAA',
  };
  const file = { kind: 'file', name: 'README.md', path: 'E:\\Dev\\SevenStation\\README.md', size: 0, mimeType: '' };
  const inline = { kind: 'file', name: 'note.txt', path: '', text: 'hello', size: 5, mimeType: 'text/plain' };
  const session = window.__submit('发送中的附件', [image, file, inline]);
  const echo = session.items.find((item) => item.echo);
  ok(Boolean(echo), '发出后立即画出临时消息');
  ok(echo.images.length === 1 && echo.images[0] === image.dataUrl, '临时消息只带图片预览，不带空文件 URL');

  const bubble = document.querySelector('#threadInner .msg.user');
  ok(Boolean(bubble), '临时消息已渲染进对话');
  const imgs = [...bubble.querySelectorAll('.images img')];
  ok(imgs.length === 1 && imgs[0].getAttribute('src') === image.dataUrl, '发送中只有真实图片显示为缩略格');
  ok(imgs.every((img) => !/undefined$/.test(img.getAttribute('src') || '')), '发送中不出现破图');
  const names = [...bubble.querySelectorAll('.msg-file-name')].map((node) => node.textContent);
  ok(names.join(',') === 'README.md,note.txt', '发送中的文件已经显示成文件胶囊：' + names.join(','));
  ok(!bubble.querySelector('.md').textContent.includes('需要读取这些文件'), '发送中也不把文件清单铺在正文里');

  document.getElementById('threadInner').innerHTML = '';
}

// ── Layout choices locked to feedback (message B, right aligned)
{
  ok(/\.msg\.user \.images\s*\{[^}]*justify-content:\s*flex-end/.test(css), '消息图片靠气泡右侧排');
  ok(/\.msg-files\s*\{[^}]*justify-content:\s*flex-end/.test(css), '文件胶囊也靠气泡右侧排');
  ok(/\.msg\.user \.images img\s*\{[^}]*width:\s*88px;[^}]*height:\s*88px;[^}]*object-fit:\s*cover/.test(css), '消息图片是 88px 方形 cover 缩略格');
}

done();
