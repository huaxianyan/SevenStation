// Ask a running Core directly whether Pi and its extensions have updates.
//
// Usage: node scripts/check-updates.mjs --port 8899 --token <token>
//   --port   port of a temporary instance, not 8787 (never ask the one serving the user)
//   --token  contents of token.txt in that instance core home
// Read-only: sends check_updates, waits for one updates message and exits; changes nothing.


import { createRequire } from 'node:module';

const require = createRequire('E:/Dev/SevenStation/scripts/ui-tests/');
const WebSocket = require('ws');

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf('--' + name);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const port = flag('port', '8899');
const token = flag('token', '');
const timeout = Number(flag('timeout', '30000'));

if (!token) {
  console.error('要带 --token（<core home>/token.txt 里的内容）');
  process.exit(2);
}

const socket = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(token)}`);
const timer = setTimeout(() => {
  console.error('等超时了，没收到 updates');
  process.exit(1);
}, timeout);

socket.on('open', () => {
  socket.send(JSON.stringify({ type: 'check_updates', force: true }));
});

socket.on('message', (raw) => {
  let message;
  try {
    message = JSON.parse(String(raw));
  } catch {
    return;
  }

  if (message.type !== 'updates') {
    return;
  }

  clearTimeout(timer);
  const pi = message.pi || {};
  console.log(`检查时间：${message.checkedAt || '未知'}`);
  console.log(`Pi：${pi.installed || '未知'} → ${pi.latest || '未知'}${pi.hasUpdate ? '（有新版）' : '（最新）'}${pi.error ? ' ' + pi.error : ''}`);
  for (const item of message.packages || []) {
    const state = item.pinned ? '钉住，不查' : item.error || (item.hasUpdate ? '有新版' : '最新');
    console.log(`  ${item.name}：${item.installed || '未装'} → ${item.latest || '-'} ${state}`);
  }

  socket.close();
  process.exit(0);
});

socket.on('error', (error) => {
  clearTimeout(timer);
  console.error('连不上：' + error.message);
  process.exit(1);
});
