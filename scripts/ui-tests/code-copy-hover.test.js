// The code-block copy button must not blink because streaming rebuilds the block: the pointer
// has not moved, so the hover state must be restored right after the rebuild. Also, when the
// user is selecting text in that block, a rebuild would wipe the selection, so skip it first.
const { boot, checker } = require('./boot');

const { document, window } = boot(`
  window.__markdown = renderMarkdown;
  window.__refreshHover = refreshCodeHover;
  window.__selectionInside = selectionInside;
`);

const { ok, done } = checker();

const host = document.createElement('div');
host.className = 'md';
document.body.appendChild(host);

const source = '先看一眼这段：\n\n```js\nconst a = 1;\n```\n';
host.innerHTML = window.__markdown(source);
const block = host.querySelector('.code-block');
const copy = host.querySelector('.code-copy');
ok(Boolean(block) && Boolean(copy), '正文里渲染出了代码块和复制按钮');

// Pointer rests on the copy button.
copy.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true, clientX: 12, clientY: 34 }));
ok(block.classList.contains('is-hover'), '指针停在代码块上时标上 is-hover');

// Simulate a streaming rebuild: innerHTML replaced, the old node and its hover are gone.
host.innerHTML = window.__markdown(source);
const rebuilt = host.querySelector('.code-block');
ok(!rebuilt.classList.contains('is-hover'), '重建出来的新节点没有 hover（这就是闪烁的原因）');

// Restore from the pointer position after the rebuild.
document.elementFromPoint = () => rebuilt.querySelector('.code-copy');
window.__refreshHover();
ok(rebuilt.classList.contains('is-hover'), '补回之后按钮立刻可见，不再闪');

// Pointer moves away: other code blocks must not keep is-hover.
const other = document.createElement('div');
other.className = 'code-block';
host.appendChild(other);
document.elementFromPoint = () => other;
window.__refreshHover();
ok(!rebuilt.classList.contains('is-hover') && other.classList.contains('is-hover'), 'hover 跟着指针走，只留一个');

// Selection guard: do not redraw this text while text is selected.
const md = host;
const range = document.createRange();
range.selectNodeContents(host.querySelector('pre'));
const selection = window.getSelection();
selection.removeAllRanges();
selection.addRange(range);
ok(window.__selectionInside(md), '选区在这段正文里时认得出来');

selection.removeAllRanges();
ok(!window.__selectionInside(md), '选区没了就不再拦着重画');

done();
