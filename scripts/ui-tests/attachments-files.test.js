// Files and images both attach, and each reaches Pi the right way: images as image blocks,
// files by path, or by name and metadata when the browser hides the path. Paste, drop and the
// picker all go through the same entry point.
const { boot, checker } = require('./boot');

const { document, window } = boot(`
  window.__app = app;
  window.__addFiles = addFiles;
  window.__addPaths = addPaths;
  window.__paint = renderAttachments;
  window.__compose = composePromptMessage;
  window.__submit = function () {
    const session = makeSession('c-A', { isStreaming: false }, [], 'E:/Dev/SevenStation');
    app.byKey.set('c-A', session);
    app.currentKey = 'c-A';
    return session;
  };
`);

// jsdom never decodes an image: prepareImage probes with new Image(), which neither fires onload
// nor onerror, so the await would hang forever. Failing the probe takes the "use the original"
// path, which is what a real undecodable image does too.
window.Image = class {
  set src(_value) {
    setTimeout(() => this.onerror && this.onerror(new Error('no decode in jsdom')), 0);
  }
};

// jsdom ships neither: both exist in every real browser.
window.TextDecoder = global.TextDecoder;

const { ok, done } = checker();

(async () => {
const app = window.__app;

// ── 图片：照旧走 image block
const png = new window.File([new Uint8Array([137, 80, 78, 71])], 'a.png', { type: 'image/png' });
await window.__addFiles([png], []);
ok(app.attachments.length === 1, '图片成为一条附件');
ok(app.attachments[0].kind === 'image', '图片的 kind 是 image');
ok(typeof app.attachments[0].data === 'string', '图片带 base64 数据');

// ── 有路径的文件：只留路径，不读内容
window.__addPaths(['E:\\Dev\\SevenStation\\src\\Foo.cs']);
const withPath = app.attachments[app.attachments.length - 1];
ok(withPath.kind === 'file', '路径成为 file 附件');
ok(withPath.path === 'E:\\Dev\\SevenStation\\src\\Foo.cs', '路径原样保留');
ok(withPath.name === 'Foo.cs', '名字从路径取末段');
ok(withPath.text === undefined, '有路径时不读内容');

// ── 重复路径不重复添加
window.__addPaths(['E:\\Dev\\SevenStation\\src\\Foo.cs']);
ok(app.attachments.filter((a) => a.path).length === 1, '同一个路径加两次只留一条');

// ── 无路径的文本文件：照样作为文件附件，不自动读内容
const textFile = new window.File(['hello 世界'], 'note.txt', { type: 'text/plain' });
await window.__addFiles([textFile], []);
const pathless = app.attachments[app.attachments.length - 1];
ok(pathless.kind === 'file', '无路径的文本文件也进附件');
ok(pathless.path === '', '它没有路径');
ok(pathless.text === undefined, '无路径文件不自动把内容读进附件');
ok(pathless.size === textFile.size && pathless.mimeType === 'text/plain', '保留大小与类型');

// ── 无路径的二进制和超大文件：照常发送，不拒绝
const before = app.attachments.length;
const binary = new window.File([new Uint8Array([0, 1, 2, 3, 255])], 'x.bin', { type: 'application/octet-stream' });
const big = new window.File([new Uint8Array(300 * 1024).fill(65)], 'big.txt', { type: 'text/plain' });
await window.__addFiles([binary, big], []);
ok(app.attachments.length === before + 2, '二进制与超大文件也进入附件');
ok(app.attachments[before].text === undefined && app.attachments[before + 1].text === undefined, '它们都不带正文内容');

// ── 渲染：两种 chip 都在
window.__paint();
const chips = document.querySelectorAll('#attachments .attachment');
ok(chips.length === app.attachments.length, '每条附件都画了出来');
ok(document.querySelectorAll('#attachments .attachment-icon').length >= 1, '文件用图标，不用缩略图');
ok(document.querySelectorAll('#attachments img').length === 1, '图片仍是缩略图');

// ── 组装：图片走 images，文件拼成路径清单
const composed = window.__compose('看看这个', [
  { kind: 'image', name: 'a.png', data: 'AAA', mimeType: 'image/png', dataUrl: 'data:image/png;base64,AAA' },
  { kind: 'file', name: 'Foo.cs', path: 'E:\\Dev\\SevenStation\\src\\Foo.cs', size: 0, mimeType: '' },
  { kind: 'file', name: 'note.txt', path: '', text: 'hello', size: 5, mimeType: 'text/plain' },
]);

ok(composed.images.length === 1, '只有图片进 images');
ok(composed.images[0].type === 'image', '图片块的类型正确');
ok(composed.text.startsWith('看看这个'), '原话还在最前面');
ok(composed.text.includes('E:\\Dev\\SevenStation\\src\\Foo.cs'), '正文里带上文件路径');
ok(composed.text.includes('- note.txt（无路径，大小 5 B，类型 text/plain）'), '没有路径的文件带上文件名与信息');
ok(!composed.text.includes('hello'), '没有路径的文件不自动内联内容');
ok(!JSON.stringify(composed.images).includes('Foo.cs'), '文件没有混进 images');

// ── 无路径且没有大小/类型时只留文件名
const bare = window.__compose('', [{ kind: 'file', name: 'a.bin', path: '', size: 0, mimeType: '' }]);
ok(bare.text === '需要读取这些文件：\n- a.bin（无路径）', '没有元信息时仍告诉模型有这个文件');

// ── 只有图片时不改动正文
const onlyImages = window.__compose('看图', [
  { kind: 'image', name: 'a.png', data: 'AAA', mimeType: 'image/png' },
]);
ok(onlyImages.text === '看图', '没有文件时正文保持原样');

// ── 只有文件时不留空行
const onlyFiles = window.__compose('', [
  { kind: 'file', name: 'a.cs', path: 'E:\\a.cs', size: 0, mimeType: '' },
]);
ok(onlyFiles.text.startsWith('需要读取这些文件'), '没有输入文字也能发文件');
ok(!onlyFiles.text.startsWith('\n'), '不留前导空行');

done();
})();
