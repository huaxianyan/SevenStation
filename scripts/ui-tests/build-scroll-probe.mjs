// Run the real app.js in a real browser (not the exported HTML snapshot) to inspect work-body
// scrolling. Use it for "does back-to-latest disappear after scrolling to the bottom" - jsdom
// cannot judge this (no styles, no real sizes).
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
// 20 tool steps: enough to push work-body past max-height
const messages = [{ role: 'user', content: [{ type: 'text', text: '跑一堆命令' }], timestamp: Date.now() - 60000 }];
let t = Date.now() - 50000;
for (let i = 0; i < 20; i++) {
  // Alternate bash / read: consecutive same-kind steps merge into one row, alternating stacks up height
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
// Expand this segment, otherwise work-body is display:none and cannot scroll
const s = app.byKey.get('c1');
if (s) { s.streaming = false; s.ui.work.set([...s.ui.work.keys()][0] || '', true); }
renderThread();
`;

const page = html
  .replace('</head>', () => `<style>${css}</style></head>`)
  .replace('</body>', () => `<script>
// No Core to connect to in a real browser: replace WebSocket with a stub so app.js does not throw during init.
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
