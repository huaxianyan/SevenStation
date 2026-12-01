// 在真浏览器里跑真实的 app.js（不是导出的 HTML 快照），用来看 work-body 的滚动行为。
// 用途：验证「滚到底后『回到最新』是否消失」，这类问题 jsdom 判不出来（不算样式、没有真实尺寸）。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const root = path.join(__dirname, '..', '..', 'src', 'SevenStation.Core', 'wwwroot');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8')
  .replace(/<script[^>]*src=[^>]*><\/script>/g, '');
const appearance = fs.readFileSync(path.join(root, 'appearance.js'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const css = fs.readFileSync(path.join(root, 'styles.css'), 'utf8');

const seed = `
// 20 个工具步骤：足够把 work-body 撑到 max-height 以上
const messages = [{ role: 'user', content: [{ type: 'text', text: '跑一堆命令' }], timestamp: Date.now() - 60000 }];
let t = Date.now() - 50000;
for (let i = 0; i < 20; i++) {
  // 交替 bash / read：连续同类步骤会被合并成一行，交替才能堆出可滚动的高度
  const tool = i % 2 === 0
    ? { type: 'toolCall', id: 't' + i, name: 'bash', arguments: { command: 'echo ' + i } }
    : { type: 'toolCall', id: 't' + i, name: 'read', arguments: { path: 'src/file' + i + '.txt' } };
  messages.push({ role: 'assistant', content: [tool], timestamp: t });
  t += 100;
  messages.push({
    role: 'toolResult',
    toolCallId: 't' + i,
    content: [{ type: 'text', text: 'output line ' + i + '\\nsecond line ' + i }],
    timestamp: t,
    durationMs: 40,
  });
  t += 100;
}
onSessionState({
  type: 'session_state',
  key: 'c1',
  cwd: 'E:/Dev/SevenStation',
  state: { sessionName: '滚动测试' },
  messages: messages,
});
app.currentKey = 'c1';
// 把这一段工作展开，否则 work-body 是 display:none，没法滚
const s = app.byKey.get('c1');
if (s) { s.streaming = false; s.ui.work.set([...s.ui.work.keys()][0] || '', true); }
renderThread();
`;

const page = html
  .replace('</head>', () => `<style>${css}</style></head>`)
  .replace('</body>', () => `<script>
// 真实浏览器里没有 Core 可连：把 WebSocket 换成空壳，别让 app.js 在初始化时抛。
window.WebSocket = class {
  constructor() { this.readyState = 1; }
  send() {}
  close() {}
  addEventListener() {}
  removeEventListener() {}
};
</script>
<script>${appearance}
${app}</script>
<script>${seed}</script></body>`);

const out = path.join(__dirname, '..', '..', 'work', 'pr-panel', 'scroll-probe.html');
fs.writeFileSync(out, page, 'utf8');
console.log('已生成', out);
