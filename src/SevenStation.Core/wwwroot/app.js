'use strict';

/* ------------------------------------------------------------------ *
 * Core communication
 * Pages are served by Core; commands and events share one WebSocket, so the desktop
 * shell and mobile browsers run the same front-end. The token comes from Core: the
 * shell appends it to the URL, phones pass it manually.
 * ------------------------------------------------------------------ */

/* Android injects SSNative: the header and settings then live in Compose and the page keeps only the thread. */
const nativeShell = window.SSNative || null;
if (nativeShell) document.documentElement.classList.add('native-shell');

/* UI preferences: local to this device, they do not follow you. */
const prefs = { interrupt: false, notifyDone: true, workFlat: false, thinkItalic: false };
try {
  prefs.interrupt = localStorage.getItem('sevenstation.interruptCtrlEnter') === '1';
  // Only an explicit "off" turns it off: anyone who never touched the setting should still be notified when a turn ends.
  prefs.notifyDone = localStorage.getItem('sevenstation.notifyDone') !== '0';
  // Work panel style: true = flat (thinking always open, each tool step collapses on its
  // own); false = collapsed (upstream default, the whole segment folds).
  // They differ by more than folding: flat also unifies type scale, thinking layout and code boxes.
  prefs.workFlat = localStorage.getItem('sevenstation.workFlat') === '1';
  // Whether thinking uses italic in the flat style. Default off: long CJK runs in italic are tiring.
  prefs.thinkItalic = localStorage.getItem('sevenstation.thinkItalic') === '1';
} catch {
  prefs.interrupt = false;
}

function savePrefs() {
  try {
    localStorage.setItem('sevenstation.interruptCtrlEnter', prefs.interrupt ? '1' : '0');
    localStorage.setItem('sevenstation.notifyDone', prefs.notifyDone ? '1' : '0');
    localStorage.setItem('sevenstation.workFlat', prefs.workFlat ? '1' : '0');
    localStorage.setItem('sevenstation.thinkItalic', prefs.thinkItalic ? '1' : '0');
  } catch {
    /* Private mode cannot store; lasting for this session is enough. */
  }
}

const TOKEN_KEY = 'sevenstation.token';

/**
 * Token sources: ?token= in the URL (scanned code or a link someone sent) -> local
 * storage. The URL copy is only a handover: it is stripped after storing, so it does
 * not stay in browser history.
 */
function readToken() {
  let fromUrl = '';
  try {
    fromUrl = new URLSearchParams(location.search).get('token') || '';
  } catch {
    fromUrl = '';
  }

  if (fromUrl) {
    try {
      localStorage.setItem(TOKEN_KEY, fromUrl);
    } catch {
      // Storage blocked: this session still works.
    }

    try {
      const clean = new URL(location.href);
      clean.searchParams.delete('token');
      history.replaceState(null, '', clean.pathname + (clean.search ? clean.search : ''));
    } catch {
    }

    return fromUrl;
  }

  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function saveToken(value) {
  try {
    localStorage.setItem(TOKEN_KEY, value);
  } catch {
  }
  transport.token = value;
}

const transport = {
  socket: null,
  connected: false,
  attempts: 0,
  queue: [],
  token: readToken(),
};

function send(message) {
  if (transport.connected && transport.socket && transport.socket.readyState === WebSocket.OPEN) {
    transport.socket.send(JSON.stringify(message));
    return true;
  }

  // Offline: keep only requests that can heal themselves; tell the user everything else did not go through.
  if (message.type === 'list_conversations' && !transport.queue.some((item) => item.type === 'list_conversations')) {
    transport.queue.push(message);
  }
  return false;
}

function setConnectionState(text, ok) {
  el.connStatus.textContent = text;
  el.connStatus.title = app.centerName ? 'Seven Station Core：' + app.centerName : '';
  el.connStatus.className = 'conn' + (ok === true ? ' ok' : ok === false ? ' off' : '');
}

function connect() {
  if (!transport.token) {
    setConnectionState('还没有访问令牌：去「设置」里填一个', false);
    if (app.view !== 'settings') switchView('settings');
    return;
  }

  const scheme = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${scheme}://${location.host}/ws?token=${encodeURIComponent(transport.token)}`);
  transport.socket = socket;
  setConnectionState(transport.attempts ? '正在重连…' : '正在连接…');

  socket.addEventListener('open', () => {
    transport.connected = true;
    transport.attempts = 0;
    setConnectionState('已连接', true);
    while (transport.queue.length) {
      socket.send(JSON.stringify(transport.queue.shift()));
    }
    send({ type: 'list_conversations' });

    // Core may have restarted while disconnected (installing does that), so local "running"
    // flags are not trustworthy: drop them all first, the real one comes back via
    // session_state and the working flag in the conversation list.
    dropStaleStreaming();
    dropStaleToasts();
    app.models = null;
    if (!app.currentKey) send({ type: 'list_models' });

    // After reconnecting, ask again for the conversation being viewed: otherwise the step freezes at the state it had when the connection dropped.
    if (app.currentKey) {
      send({ type: 'open_conversation', id: app.currentKey });
    }
  });

  socket.addEventListener('message', (event) => {
    let data;
    try {
      data = JSON.parse(event.data);
    } catch {
      return;
    }
    if (data && typeof data === 'object') {
      dispatch(data);
    }
  });

  socket.addEventListener('close', () => {
    transport.connected = false;
    transport.attempts += 1;
    setConnectionState('连接断开，正在自动重连', false);
    const delay = Math.min(1000 * 2 ** (transport.attempts - 1), 15000);
    setTimeout(connect, delay);
  });

  socket.addEventListener('error', () => {
  });
}

/* ---- State ---- */

const app = {
  view: 'chat',
  skills: null,
  extensions: null,
  updates: null,
  /* "Later" lasts for this open only: reopening the client asks again. */
  updDismissed: false,
  models: null,
  modelsAt: 0,
  thinkingLevels: null,
  modelDefaults: null,
  newChat: { model: null, thinkingLevel: null },
  logTail: null,
  sessions: [],
  sessionRoot: '',
  storePath: '',
  centerVersion: '',
  pendingPrompt: '',
  centerName: '',
  filter: '',
  currentKey: null,
  byKey: new Map(),
  lastEventAt: new Map(),
  renderedKey: null,
  // Drafts are per conversation: text left unsent in A must not follow you to B.
  drafts: new Map(),
  /* Attachments are per conversation too: an image pasted in A must not appear in B. */
  attachmentDrafts: new Map(),
  activeCwd: '',
  lastCwd: '',
  pendingCwd: '',
  openRequest: null,
  attachments: [],
  extStatus: new Map(),
  widgets: new Map(),
  dirty: new Set(),
  frame: 0,
  nodeCache: new Map(),
  restore: null,
};

function current() {
  return app.currentKey ? app.byKey.get(app.currentKey) : null;
}

function makeSession(key, state, messages, cwd) {
  const raw = messages || [];
  const built = buildItems(raw);
  return {
    key,
    state: state || {},
    cwd: cwd || '',
    raw,
    items: built.items,
    toolIndex: built.toolIndex,
    hasMore: false,
    loadingOlder: false,
    streaming: false,
    stats: null,
    levels: null,
    liveId: null,
    seq: built.items.length,
  };
}

const el = {
  sessionList: document.getElementById('sessionList'),
  sessionFilter: document.getElementById('sessionFilter'),
  filterToggle: document.getElementById('filterToggle'),
  filterbar: document.getElementById('filterbar'),
  navCount: document.getElementById('navCount'),
  settingsBtn: document.getElementById('settingsBtn'),
  threadsNav: document.getElementById('threadsNav'),
  skillsNav: document.getElementById('skillsNav'),
  extensionsNav: document.getElementById('extensionsNav'),
  skillsCount: document.getElementById('skillsCount'),
  extensionsCount: document.getElementById('extensionsCount'),
  extensionsUpdate: document.getElementById('extensionsUpdate'),
  updStrip: document.getElementById('updStrip'),
  updText: document.getElementById('updText'),
  updLater: document.getElementById('updLater'),
  updGo: document.getElementById('updGo'),
  topbar: document.querySelector('.topbar'),
  pageView: document.getElementById('pageView'),
  pageInner: document.getElementById('pageInner'),
  collapseBtn: document.getElementById('collapseBtn'),
  sidebarToggle: document.getElementById('sidebarToggle'),
  exportBtn: document.getElementById('exportBtn'),
  filesBtn: document.getElementById('filesBtn'),
  filePanel: document.getElementById('filePanel'),
  filesPath: document.getElementById('filesPath'),
  filesBody: document.getElementById('filesBody'),
  filesUp: document.getElementById('filesUp'),
  filesClose: document.getElementById('filesClose'),
  terminalBtn: document.getElementById('terminalBtn'),
  jumpBottom: document.getElementById('jumpBottom'),
  content: document.getElementById('content'),
  terminalPanel: document.getElementById('terminalPanel'),
  terminalShell: document.getElementById('terminalShell'),
  terminalBody: document.getElementById('terminalBody'),
  terminalInput: document.getElementById('terminalInput'),
  terminalClear: document.getElementById('terminalClear'),
  terminalStop: document.getElementById('terminalStop'),
  terminalClose: document.getElementById('terminalClose'),
  branchPill: document.getElementById('branchPill'),
  branchPillText: document.getElementById('branchPillText'),
  branchPillCount: document.getElementById('branchPillCount'),
  branchPillAb: document.getElementById('branchPillAb'),
  gitPanel: document.getElementById('gitPanel'),
  pills: document.querySelector('.pills'),
  wsSelectText: document.getElementById('wsSelectText'),
  windowEl: document.getElementById('app'),
  main: document.querySelector('.main'),
  crumbSep: document.getElementById('crumbSep'),
  sessionTitle: document.getElementById('sessionTitle'),
  sessionCwd: document.getElementById('sessionCwd'),
  thread: document.getElementById('thread'),
  threadInner: document.getElementById('threadInner'),
  composer: document.getElementById('composer'),
  queuePanel: document.getElementById('queuePanel'),
  queueTitle: document.getElementById('queueTitle'),
  queueList: document.getElementById('queueList'),
  queueClear: document.getElementById('queueClear'),
  empty: document.getElementById('empty'),
  input: document.getElementById('input'),
  sendBtn: document.getElementById('sendBtn'),
  attachBtn: document.getElementById('attachBtn'),
  attachments: document.getElementById('attachments'),
  hint: document.getElementById('hint'),
  modelPill: document.getElementById('modelPill'),
  modelPillRoute: document.getElementById('modelPillRoute'),
  modelPillSlash: document.getElementById('modelPillSlash'),
  modelPillText: document.getElementById('modelPillText'),
  modelPanel: document.getElementById('modelPanel'),
  thinkingSelect: document.getElementById('thinkingSelect'),
  compactBtn: document.getElementById('compactBtn'),
  ctxUsage: document.getElementById('ctxUsage'),
  ctxRing: document.getElementById('ctxRing'),
  ctxRingFill: document.getElementById('ctxRingFill'),
  newSessionBtn: document.getElementById('newSessionBtn'),
  restoreSessionBtn: document.getElementById('restoreSessionBtn'),
  emptyNewBtn: document.getElementById('emptyNewBtn'),
  overlay: document.getElementById('overlay'),
  overlayText: document.getElementById('overlayText'),
  modal: document.getElementById('modal'),
  toasts: document.getElementById('toasts'),
  extStatus: document.getElementById('extStatus'),
  connStatus: document.getElementById('connStatus'),
  widgetStrip: document.getElementById('widgetStrip'),
  completions: document.getElementById('completions'),
  fileInput: document.getElementById('fileInput'),
};

const DEFAULT_CSS = `body,
input,
textarea,
keygen,
select,
button {
  text-shadow: 0px 0px 1px rgba(0, 0, 0, 0.16) !important;
  -webkit-font-smoothing: subpixel-antialiased !important;
  font-family: 'Microsoft Yahei';
}

@font-face {
  font-family: 'Microsoft YaHei';
  src: local('Microsoft Yahei');
}

@font-face {
  font-family: 'Microsoft YaHei';
  src: local('Segoe UI');
}

@font-face {
  font-family: '微软雅黑';
  src: local('Microsoft Yahei');
}

@font-face {
  font-family: '微软雅黑';
  src: local('Segoe UI');
}

@font-face {
  font-family: 'Segoe UI';
  src: local('Microsoft Yahei');
}

@font-face {
  font-family: 'Segoe UI';
  src: local('Segoe UI');
}
`;

/* ---- Small helpers ---- */

const ANSI = /\x1b\[[0-9;]*m/g;
const stripAnsi = (text) => (text || '').replace(ANSI, '');

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeAttr(text) {
  return escapeHtml(text).replace(/'/g, '&#39;');
}

function formatBytes(n) {
  if (!n) return '';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(0) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}

function relativeTime(ms) {
  const diff = Date.now() - ms;
  if (diff < 60_000) return '刚刚';
  if (diff < 3_600_000) return Math.floor(diff / 60_000) + ' 分钟前';
  if (diff < 86_400_000) return Math.floor(diff / 3_600_000) + ' 小时前';
  if (diff < 7 * 86_400_000) return Math.floor(diff / 86_400_000) + ' 天前';
  const d = new Date(ms);
  return `${d.getMonth() + 1}-${String(d.getDate()).padStart(2, '0')}`;
}

function sessionTimeText(conversation) {
  if (conversation && conversation.working) return '工作中';
  return relativeTime(conversation && conversation.updatedAt);
}

/**
 * "12 minutes ago" has to keep moving on its own: update the text only, never rebuild the
 * list (rebuilding breaks hover and bounces the scrollbar back). Every 30s is enough and
 * cheap.
 */
function refreshSessionTimes() {
  if (!el.sessionList) return;
  for (const node of el.sessionList.querySelectorAll('.time[data-at]')) {
    const item = node.closest('.session-item');
    if (item && item.querySelector('.session-spin')) continue;
    const next = relativeTime(Number(node.dataset.at) || 0);
    if (node.textContent !== next) node.textContent = next;
  }
}

window.setInterval(refreshSessionTimes, 30000);
function baseName(path) {
  const parts = String(path || '').split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : path;
}

function toast(message, kind) {
  const node = buildToast(message, kind, false);
  setTimeout(() => dismissToast(node), kind === 'error' ? 9000 : 4500);
}

function buildToast(text, kind, busy) {
  const node = document.createElement('div');
  node.className = 'toast' + (busy ? ' is-busy' : '') + (kind ? ' ' + kind : '');

  if (busy) {
    const spin = document.createElement('span');
    spin.className = 'toast-spin';
    node.appendChild(spin);
  }

  const label = document.createElement('span');
  label.className = 'toast-text';
  label.textContent = text;
  node.appendChild(label);

  el.toasts.appendChild(node);
  return node;
}

/**
 * Enter from below, leave symmetrically by sinking. Two phases: fade and move the whole
 * block (text and frame travel together), then collapse the height once it is
 * transparent, so the cards below close the gap without a visible jump.
 */
function dismissToast(node) {
  if (!node.isConnected || node.dataset.leaving) return;
  node.dataset.leaving = '1';

  const fade = node.animate(
    [
      { opacity: 1, transform: 'none' },
      { opacity: 0, transform: 'translateY(6px)' },
    ],
    { duration: 150, easing: 'ease-in', fill: 'forwards' },
  );

  fade.onfinish = () => {
    node.style.overflow = 'hidden';
    const collapse = node.animate(
      [{ height: node.getBoundingClientRect().height + 'px' }, { height: '0px' }],
      { duration: 120, easing: 'ease-out' },
    );
    collapse.onfinish = () => node.remove();
  };
}

function setToastText(node, text) {
  const label = node.querySelector('.toast-text') || node;
  if (label.textContent === text) return;

  const labelHeight = label.getBoundingClientRect().height;
  const before = node.getBoundingClientRect().height;
  label.textContent = text;
  const after = node.getBoundingClientRect().height;

  label.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, easing: 'ease-out' });

  if (Math.abs(after - before) < 1) return;
  if (Math.abs(labelHeight - label.getBoundingClientRect().height) < 1) return;
  node.style.overflow = 'hidden';
  const animation = node.animate(
    [{ height: before + 'px' }, { height: after + 'px' }],
    { duration: 200, easing: 'ease-out' },
  );
  animation.onfinish = () => {
    node.style.overflow = '';
  };
}

/**
 * A persistent status notice for anything that takes longer than a second (compaction,
 * stop). One card flips from "running + spinner" to the result: never one card at the
 * start and another at the end.
 */
function statusToast(text) {
  const node = buildToast(text, '', true);
  let timer = 0;

  return {
    node,
    update(next, kind) {
      window.clearTimeout(timer);
      node.className = 'toast' + (kind ? ' ' + kind : '');
      const spin = node.querySelector('.toast-spin');
      if (spin) spin.remove();
      setToastText(node, next);
      timer = window.setTimeout(() => dismissToast(node), kind === 'error' ? 9000 : 3200);
    },
    remove() {
      window.clearTimeout(timer);
      dismissToast(node);
    },
  };
}

function setOverlay(text) {
  if (!text) {
    el.overlay.hidden = true;
    return;
  }
  el.overlayText.textContent = text;
  el.overlay.hidden = false;
}

/* ---- Minimal Markdown (enough for chat text and tool output) ---- */

function renderInline(text) {
  const source = String(text == null ? '' : text);
  const pattern = /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\*[^*\n]+\*)|(\[[^\]\n]+\]\([^)\s]+\))/g;
  let out = '';
  let last = 0;
  for (const match of source.matchAll(pattern)) {
    out += escapeHtml(source.slice(last, match.index));
    const token = match[0];
    if (token.startsWith('`')) {
      out += '<code>' + escapeHtml(token.slice(1, -1)) + '</code>';
    } else if (token.startsWith('**')) {
      out += '<strong>' + escapeHtml(token.slice(2, -2)) + '</strong>';
    } else if (token.startsWith('*')) {
      out += '<em>' + escapeHtml(token.slice(1, -1)) + '</em>';
    } else if (token.startsWith('[')) {
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token);
      out += '<a href="' + escapeAttr(link[2]) + '" target="_blank" rel="noreferrer">' +
        escapeHtml(link[1]) + '</a>';
    }
    last = match.index + token.length;
  }
  out += escapeHtml(source.slice(last));
  return out;
}

/** URLs and absolute paths in the text must be clickable: a URL opens the browser, a path opens directly (folder for directories, default program for files). */
// Quoted paths are consumed whole (Windows paths often contain spaces), so they come before bare paths.
// A bare path must not swallow Chinese punctuation, otherwise "E:\a\b，然后" becomes one link.
// Bare paths may contain spaces ("E:\My Folder\a.txt"); trimPathCandidate drops trailing prose pieces.
const PATH_RUN = '[^\\s<>"\'`|?*，。；：！？、（）【】《》「」『』]+';
const LINKABLE = new RegExp(
  'https?:\\/\\/[A-Za-z0-9\\-._~:\\/?#\\[\\]@!$&()*+,;=%]+' +
  '|"[A-Za-z]:\\\\[^"]*"' +
  '|\\b[A-Za-z]:\\\\' + PATH_RUN + '(?: ' + PATH_RUN + ')*' +
  '|\\\\\\\\' + PATH_RUN + '(?: ' + PATH_RUN + ')*',
  'g');

function trimLinkTail(value) {
  return value.replace(/[.,;:!?，。；：！？、）)】\]》」』"'”’]+$/, '');
}

/** Sentence punctuation and unbalanced closing brackets stay outside the URL. */
function trimUrlTail(value) {
  let url = value;
  for (;;) {
    const last = url[url.length - 1];
    if (!last) return url;
    if ('.,;:!?'.includes(last)) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ')' && (url.match(/\(/g) || []).length < (url.match(/\)/g) || []).length) {
      url = url.slice(0, -1);
      continue;
    }
    if (last === ']' && (url.match(/\[/g) || []).length < (url.match(/\]/g) || []).length) {
      url = url.slice(0, -1);
      continue;
    }
    return url;
  }
}

/** A space-separated piece continues a bare path while it looks like a file or folder name, not prose. */
function pathPieceContinues(piece, kept) {
  if (/^[A-Za-z]:\\/.test(piece) || piece.startsWith('\\\\')) return false;
  if (/[\\/]/.test(piece)) return true;
  if (/[^\x00-\x7F]/.test(piece)) return false;
  if (piece.includes('.')) return true;
  return !/\.[A-Za-z0-9]{1,6}$/.test(kept);
}

function trimPathCandidate(raw) {
  const pieces = raw.split(' ');
  let kept = pieces[0];
  for (let index = 1; index < pieces.length; index++) {
    const piece = pieces[index];
    if (!piece || !pathPieceContinues(piece, kept)) break;
    kept += ' ' + piece;
  }
  return trimLinkTail(kept);
}

function decorateLinks(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const targets = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.nodeValue || !node.nodeValue.trim()) continue;
    // Existing links and code blocks are left alone; inline code is processed, since paths are often wrapped in backticks.
    const parent = node.parentElement;
    if (!parent || parent.closest('a, pre')) continue;
    LINKABLE.lastIndex = 0;
    if (LINKABLE.test(node.nodeValue)) targets.push(node);
  }

  for (const node of targets) {
    const text = node.nodeValue;
    const inlineCode = node.parentElement.tagName === 'CODE';
    const fragment = document.createDocumentFragment();
    let last = 0;
    let match;
    LINKABLE.lastIndex = 0;

    while ((match = LINKABLE.exec(text))) {
      const raw = match[0];
      const start = match.index;
      const isUrl = /^https?:\/\//i.test(raw);
      const quoted = !isUrl && raw.length > 2 && raw.startsWith('"');
      // Quotes are separators only, not part of the link; content inside them is not trimmed by sentence punctuation.
      let url;
      let consumed;
      if (isUrl) {
        url = trimUrlTail(raw);
        consumed = url.length;
      } else if (quoted) {
        url = raw.slice(1, -1);
        consumed = raw.length;
      } else {
        url = inlineCode && raw === text.trim() ? trimLinkTail(raw) : trimPathCandidate(raw);
        consumed = url.length;
      }
      if (!url) {
        LINKABLE.lastIndex = start + raw.length;
        continue;
      }

      if (start > last) fragment.appendChild(document.createTextNode(text.slice(last, start)));

      const link = document.createElement('a');
      link.textContent = url;
      if (isUrl) {
        link.className = 'link-out';
        link.href = url;
        link.target = '_blank';
        link.rel = 'noreferrer noopener';
      } else {
        link.className = 'link-path';
        link.href = '#';
        link.dataset.path = url;
        link.title = '打开这个路径';
      }
      fragment.appendChild(link);

      last = start + consumed;
      LINKABLE.lastIndex = last;
    }

    if (last === 0) continue;
    if (last < text.length) fragment.appendChild(document.createTextNode(text.slice(last)));
    node.parentNode.replaceChild(fragment, node);
  }
}

/**
 * Open a path: a directory opens the folder, a file opens with its default program.
 * The desktop client lets the shell do it (the shell runs in the user session, so the
 * window is visible); in a browser, or when the shell refuses, fall back to Core, which
 * at least answers "path not found".
 */
function revealPath(path) {
  const shell = window.__TAURI__ && window.__TAURI__.core;
  if (shell && typeof shell.invoke === 'function') {
    shell.invoke('reveal_path', { path }).catch(() => send({ type: 'reveal_path', path }));
    return;
  }
  send({ type: 'reveal_path', path });
}

/**
 * Open a URL. In the desktop client target="_blank" does nothing: WebView2 hands
 * new-window requests to the shell, and a shell that ignores them makes the click
 * silently vanish (the cursor turned into a hand but nothing opened). Browsers open a
 * new tab as usual.
 */
function openUrl(url) {
  const shell = window.__TAURI__ && window.__TAURI__.core;
  if (shell && typeof shell.invoke === 'function') {
    shell.invoke('open_url', { url }).catch(() => window.open(url, '_blank', 'noopener'));
    return;
  }
  window.open(url, '_blank', 'noopener');
}

function renderMarkdown(text) {
  const holder = document.createElement('div');
  holder.innerHTML = renderMarkdownInner(text);
  decorateLinks(holder);
  return holder.innerHTML;
}

function renderMarkdownInner(text) {
  const source = String(text == null ? '' : text).replace(/\r\n/g, '\n');
  const chunks = [];
  const fence = /```([\w+-]*)\n([\s\S]*?)(?:```|$)/g;
  let last = 0;
  for (const match of source.matchAll(fence)) {
    if (match.index > last) {
      chunks.push({ code: false, body: source.slice(last, match.index) });
    }
    const lang = match[1] ? ' data-lang="' + escapeAttr(match[1]) + '"' : '';
    chunks.push({ code: true, body: match[2], lang });
    last = match.index + match[0].length;
  }
  if (last < source.length) {
    chunks.push({ code: false, body: source.slice(last) });
  }

  let html = '';
  for (const chunk of chunks) {
    if (chunk.code) {
      const code = chunk.body.replace(/\n$/, '');
      html += '<div class="code-block"><button class="code-copy" data-code="' +
        escapeAttr(encodeURIComponent(code)) + '">复制</button><pre><code>' + escapeHtml(code) +
        '</code></pre></div>';
    } else {
      html += renderBlocks(chunk.body);
    }
  }
  return html;
}

function renderBlocks(body) {
  const lines = body.split('\n');
  const out = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (paragraph.length) {
      out.push('<p>' + renderInline(paragraph.join('\n')).replace(/\n/g, '<br />') + '</p>');
      paragraph = [];
    }
  };
  const flushList = () => {
    if (list && list.items.length) {
      out.push(renderListTree(list.items, 0).html);
      list = null;
    }
  };
  const pushListEntry = (tag, depth, text) => {
    if (!list) list = { items: [] };
    list.items.push({ tag, depth, text });
  };

  const tableCells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim());
  const isTableRow = (line) => /^\|.*\|$/.test(line.trim());
  const isSeparator = (line) => /^\|?[\s:|-]*-{2,}[\s:|-]*\|?$/.test(line.trim()) && line.includes('-');

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      flushParagraph();
      flushList();
      continue;
    }

    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (heading) {
      flushParagraph();
      flushList();
      const level = Math.min(heading[1].length + 1, 4);
      out.push('<h' + level + '>' + renderInline(heading[2]) + '</h' + level + '>');
      continue;
    }

    if (/^([-*_])\1{2,}$/.test(trimmed)) {
      flushParagraph();
      flushList();
      out.push('<hr />');
      continue;
    }

    const quote = /^>\s?(.*)$/.exec(trimmed);
    if (quote) {
      flushParagraph();
      flushList();
      out.push('<blockquote>' + renderInline(quote[1]) + '</blockquote>');
      continue;
    }

    if (isTableRow(trimmed) && i + 1 < lines.length && isSeparator(lines[i + 1])) {
      flushParagraph();
      flushList();

      const header = tableCells(trimmed);
      const aligns = tableCells(lines[i + 1]).map((cell) => {
        const left = cell.startsWith(':');
        const right = cell.endsWith(':');
        if (left && right) return 'center';
        if (right) return 'right';
        if (left) return 'left';
        return '';
      });

      const alignAttr = (index) => (aligns[index] ? ' class="align-' + aligns[index] + '"' : '');
      let html = '<div class="table-wrap"><table><thead><tr>' +
        header.map((cell, index) => '<th' + alignAttr(index) + '>' + renderInline(cell) + '</th>').join('') +
        '</tr></thead><tbody>';

      i += 2;
      for (; i < lines.length && isTableRow(lines[i]); i++) {
        const cells = tableCells(lines[i]);
        html += '<tr>' + header.map((_, index) =>
          '<td' + alignAttr(index) + '>' + renderInline(cells[index] || '') + '</td>').join('') + '</tr>';
      }
      i--;
      out.push(html + '</tbody></table></div>');
      continue;
    }

    const bullet = /^([-*+])\s+(.*)$/.exec(trimmed);
    if (bullet) {
      flushParagraph();
      const depth = Math.floor((line.length - line.trimStart().length) / 2);
      pushListEntry('ul', depth, bullet[2]);
      continue;
    }

    const ordered = /^\d+[.)]\s+(.*)$/.exec(trimmed);
    if (ordered) {
      flushParagraph();
      const depth = Math.floor((line.length - line.trimStart().length) / 2);
      pushListEntry('ol', depth, ordered[1]);
      continue;
    }

    if (list) {
      list.items[list.items.length - 1].text += '\n' + trimmed;
      continue;
    }

    paragraph.push(trimmed);
  }

  flushParagraph();
  flushList();
  return out.join('');
}

function renderListTree(entries, index) {
  const tag = entries[index].tag;
  let html = '<' + tag + '>';
  const depth = entries[index].depth;

  while (index < entries.length && entries[index].depth >= depth) {
    if (entries[index].depth > depth) {
      const nested = renderListTree(entries, index);
      html += nested.html;
      index = nested.index;
      continue;
    }

    let inner = renderInline(entries[index].text);
    index += 1;

    if (index < entries.length && entries[index].depth > depth) {
      const nested = renderListTree(entries, index);
      inner += nested.html;
      index = nested.index;
    }

    html += '<li>' + inner + '</li>';
  }

  return { html: html + '</' + tag + '>', index };
}

function blocksFromMessage(message) {
  const content = message && message.content;
  if (typeof content === 'string') {
    return [{ type: 'text', text: content }];
  }
  if (!Array.isArray(content)) return [];
  return content.map((block) => {
    if (block.type === 'text') return { type: 'text', text: block.text || '' };
    if (block.type === 'thinking') return { type: 'thinking', text: block.thinking || '' };
    if (block.type === 'toolCall') {
      return {
        type: 'toolCall',
        id: block.id,
        name: block.name,
        args: block.arguments || {},
        argsText: JSON.stringify(block.arguments || {}, null, 2),
        output: '',
        running: false,
        done: false,
        interrupted: Boolean(block.interrupted),
        isError: false,
        durationMs: null,
      };
    }
    if (block.type === 'image') {
      return { type: 'image', url: 'data:' + block.mimeType + ';base64,' + block.data };
    }
    return null;
  }).filter(Boolean);
}

/** Whether a step still counts as running: a result means done, interrupted means not running, everything else is running. */
function stepRunning(entry) {
  return entry.kind === 'tool' && !entry.block.done && !entry.block.interrupted;
}

function messageTimestamp(message) {
  const value = message && message.timestamp;
  return typeof value === 'number' && value > 0 ? value : 0;
}

function buildItems(messages) {
  const items = [];
  const toolIndex = new Map();
  let seq = 0;

  for (const message of messages) {
    if (!message) continue;
    if (message.role === 'user') {
      items.push({
        id: 'i' + seq++,
        kind: 'user',
        text: contentText(message.content),
        images: contentImages(message.content),
        ts: messageTimestamp(message),
      });
    } else if (message.role === 'assistant') {
      const item = {
        id: 'i' + seq++,
        kind: 'assistant',
        blocks: blocksFromMessage(message),
        streaming: false,
        ts: messageTimestamp(message),
        endTs: messageTimestamp(message) + (Number(message.durationMs) || 0),
      };
      items.push(item);
      for (const block of item.blocks) {
        if (block.type === 'toolCall' && block.id) toolIndex.set(block.id, { item, block });
      }
    } else if (message.role === 'toolResult') {
      const hit = toolIndex.get(message.toolCallId);
      if (hit) {
        hit.block.output = contentText(message.content);
        hit.block.isError = Boolean(message.isError);
        hit.block.done = true;
        // Per-step duration comes with the result from Pi and was never sent for history, so a finished turn only shows the step count.
        hit.block.durationMs =
          typeof message.durationMs === 'number' ? Math.round(message.durationMs) : null;
        const end = messageTimestamp(message);
        if (end) hit.item.endTs = Math.max(hit.item.endTs || 0, end);
      }
    }
  }

  return { items, toolIndex };
}

/* ---- Rendering: conversation list ---- */

function dateGroup(ms) {
  const today = new Date();
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  if (ms >= startOfToday) return '今天';
  if (ms >= startOfToday - 86_400_000) return '昨天';
  if (ms >= startOfToday - 7 * 86_400_000) return '本周';
  return '更早';
}

function renderSessionList() {
  const typed = app.filter.trim();
  const filter = typed.toLowerCase();
  const searching = Boolean(typed) && app.searchResults?.query === typed;
  const pool = searching ? app.searchResults.items : app.sessions;
  const groups = new Map();

  for (const conversation of pool) {
    if (filter && !searching) {
      const haystack = [(conversation.title || ''), conversation.cwd].join(' ').toLowerCase();
      if (!haystack.includes(filter)) continue;
    }
    const label = searching ? '搜索结果' : dateGroup(conversation.updatedAt);
    if (!groups.has(label)) groups.set(label, []);
    groups.get(label).push(conversation);
  }

  el.navCount.textContent = app.sessions.length ? String(app.sessions.length) : '';


  el.sessionList.innerHTML = '';

  if (searching && groups.size) {
    const hint = document.createElement('div');
    hint.className = 'group-label';
    hint.textContent = '按内容命中 ' + pool.length + ' 条';
    el.sessionList.appendChild(hint);
  }

  if (!groups.size) {
    const empty = document.createElement('div');
    empty.className = 'group-label';
    empty.textContent = typed ? '没有匹配的对话' : '还没有对话';
    el.sessionList.appendChild(empty);
    return;
  }

  for (const [label, conversations] of groups) {
    if (!searching) {
      const groupLabel = document.createElement('div');
      groupLabel.className = 'group-label';
      groupLabel.textContent = label;
      el.sessionList.appendChild(groupLabel);
    }

    for (const conversation of conversations) {
      const item = document.createElement('div');
      item.className = 'session-item' + (conversation.id === app.currentKey ? ' active' : '');
      item.title = conversation.cwd;

      const open = document.createElement('div');
      open.className = 'session-open';
      open.setAttribute('role', 'button');
      open.setAttribute('tabindex', '0');
      const marker = conversation.working
        ? '<span class="session-spin" aria-hidden="true" style="animation-delay:' + spinPhase(900) + '"></span>'
        : '<span class="session-dot' + (conversation.status === 'ready' ? ' is-ready' : '') +
          '" aria-hidden="true"></span>';
      open.innerHTML =
        '<span class="session-gutter">' + marker + '</span>' +
        '<span class="session-text">' +
        '<span class="name">' + escapeHtml(conversation.title || '新对话') + '</span>' +
        '<span class="row2"><span class="ws">' + escapeHtml(baseName(conversation.cwd) || '未知目录') + '</span>' +
        '<span class="time" data-at="' + (conversation.updatedAt || 0) + '">' +
          sessionTimeText(conversation) + '</span></span>' +
        (conversation.snippet
          ? '<span class="row3">' + escapeHtml(conversation.snippet) + '</span>'
          : '') +
        '</span>';
      open.addEventListener('click', () => openSession(conversation));
      open.addEventListener('keydown', (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        openSession(conversation);
      });
      open.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        showSessionMenu(event.clientX, event.clientY, conversation);
      });

      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'session-delete';
      remove.title = '删除对话';
      remove.setAttribute('aria-label', '删除对话');
      remove.innerHTML =
        '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8"/></svg>';
      remove.addEventListener('click', (event) => {
        event.stopPropagation();
        confirmDelete(conversation);
      });
      open.querySelector('.row2').appendChild(remove);
      item.appendChild(open);

      el.sessionList.appendChild(item);
    }
  }
}

function confirmDelete(conversation) {
  closeModal();
  const card = document.createElement('div');
  card.className = 'modal';

  const title = document.createElement('h3');
  title.textContent = '删除这个对话';
  card.appendChild(title);

  const note = document.createElement('div');
  note.className = 'modal-message';
  note.textContent = '「' + (conversation.title || '未命名对话') + '」会从列表里移除，Pi 那边的原始记录还在。';
  card.appendChild(note);

  const actions = document.createElement('div');
  actions.className = 'modal-actions';

  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', closeModal);

  const remove = document.createElement('button');
  remove.className = 'primary-btn danger';
  remove.textContent = '删除';
  remove.addEventListener('click', () => {
    closeModal();
    send({ type: 'delete_conversation', id: conversation.id });
    if (app.currentKey === conversation.id) {
      app.currentKey = null;
      rememberConversation(null);
      app.attachments = [];
      renderAttachments();
      app.sessions = app.sessions.filter((item) => item.id !== conversation.id);
      showWorkspace(false);
      renderSessionList();
    }
  });

  actions.appendChild(cancel);
  actions.appendChild(remove);
  card.appendChild(actions);

  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
}

/* ---- Rendering: thread ---- */

function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((block) => block && block.type === 'text')
      .map((block) => block.text || '')
      .join('\n');
  }
  return '';
}

function contentImages(content) {
  if (!Array.isArray(content)) return [];
  return content
    .filter((block) => block && block.type === 'image' && block.data)
    .map((block) => 'data:' + (block.mimeType || 'image/png') + ';base64,' + block.data);
}

/** Stable key for a turn: the first message id, so the same work block survives a redraw. */
function turnKeyOf(turn) {
  return String(turn?.items?.[0]?.id || '');
}

function turnsOf(session) {
  const turns = [];
  for (const item of session.items) {
    if (item.kind === 'user' || !turns.length) {
      turns.push({ items: [] });
    }
    turns[turns.length - 1].items.push(item);
  }
  return turns;
}

/**
 * Provider and command errors stay in the thread instead of only flashing a toast: by the time
 * anyone wants to report what happened, the toast is gone and the error has to be reproduced.
 */
function noticeNode(item) {
  const wrap = document.createElement('div');
  wrap.className = 'notice-card' + (item.level === 'warning' ? ' warning' : '');
  wrap.dataset.item = item.id;

  const text = document.createElement('div');
  text.className = 'notice-text';
  text.textContent = item.text;
  wrap.appendChild(text);

  return wrap;
}

function upsertNotice(session, slot, text, level) {
  if (!session || !text) return null;
  const item = session.items.find((entry) => entry.kind === 'notice' && entry.slot === slot);
  if (item) {
    item.text = text;
    item.level = level || item.level;
    item.ts = Date.now();
    return item;
  }
  const created = {
    id: 'n' + session.seq++,
    kind: 'notice',
    slot,
    level: level || 'error',
    text,
    ts: Date.now(),
  };
  session.items.push(created);
  return created;
}

function pushNotice(session, text, level) {
  return upsertNotice(session, 'error', text, level);
}

function retryNotice(session) {
  return session.items.find((item) => item.kind === 'notice' && item.slot === 'retry') || null;
}

function dropNoticeSlots(session, key, slots) {
  const wanted = new Set(slots);
  let removed = false;
  for (let index = session.items.length - 1; index >= 0; index -= 1) {
    const item = session.items[index];
    if (item.kind !== 'notice') continue;
    const slot = item.slot || (item.retry ? 'retry' : 'error');
    if (!wanted.has(slot)) continue;
    session.items.splice(index, 1);
    removed = true;
  }
  if (removed && key === app.currentKey) renderThread(true);
  return removed;
}

function dropRetryNotice(session, key) {
  dropNoticeSlots(session, key, ['retry']);
}

/**
 * The prompt carries files in a trailing "需要读取这些文件：" list because Pi takes text and
 * images only. Split that list off for display so the bubble can draw the same file pills with
 * or without a path; legacy inline contents stay on the entry for the click preview.
 */
function splitPromptFileRefs(text) {
  const source = String(text || '').replace(/\r\n/g, '\n');
  const marker = '需要读取这些文件：\n';
  const inlineSuffix = '（无路径，内容如下）';
  const found = source.startsWith(marker) ? 0 : source.lastIndexOf('\n\n' + marker);
  if (found < 0) return { body: source, files: [] };

  const blockAt = found === 0 ? marker.length : found + 2 + marker.length;
  const lines = source.slice(blockAt).split('\n');
  const files = [];
  let index = 0;
  while (index < lines.length) {
    const line = lines[index];
    if (!line.startsWith('- ')) return { body: source, files: [] };
    const reference = line.slice(2);

    if (reference.endsWith(inlineSuffix)) {
      const name = reference.slice(0, -inlineSuffix.length);
      if (!name || lines[index + 1] !== '```') return { body: source, files: [] };
      index += 2;
      const content = [];
      let closed = false;
      while (index < lines.length) {
        if (lines[index] === '```' &&
            (index + 1 === lines.length || lines[index + 1].startsWith('- '))) {
          closed = true;
          index += 1;
          break;
        }
        content.push(lines[index]);
        index += 1;
      }
      if (!closed) return { body: source, files: [] };
      files.push({ name, path: '', text: content.join('\n') });
      continue;
    }

    const noPathAt = reference.lastIndexOf('（无路径');
    if (noPathAt > 0 && reference.endsWith('）')) {
      const name = reference.slice(0, noPathAt);
      if (!/[\\/]/.test(name)) {
        const detail = reference.slice(noPathAt + 4, -1).replace(/^，/, '');
        files.push({ name, path: '', text: null, detail });
        index += 1;
        continue;
      }
    }

    if (!reference || !/[\\/]/.test(reference)) return { body: source, files: [] };
    const parts = reference.split(/[\\/]/).filter(Boolean);
    files.push({ name: parts[parts.length - 1] || reference, path: reference });
    index += 1;
  }

  return { body: found === 0 ? '' : source.slice(0, found), files };
}

function fileGlyph(className) {
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('class', className);
  icon.setAttribute('aria-hidden', 'true');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', 'M4 2.5h5L12.5 6v7.5H4zM9 2.5V6h3.5');
  icon.appendChild(shape);
  return icon;
}

function showPathMenuFor(anchor, path) {
  if (!anchor || !path) return;
  const rect = anchor.getBoundingClientRect();
  showPathMenu(rect.left, rect.bottom + 6, path);
}

function userNode(item) {
  const wrapper = document.createElement('div');
  wrapper.className = 'msg user';
  wrapper.dataset.item = item.id;

  const bubble = document.createElement('div');
  bubble.className = 'bubble';
  const md = document.createElement('div');
  md.className = 'md';
  const refs = splitPromptFileRefs(item.text);
  // 用户消息展示原文，不按 Markdown 解析：星号、标题、列表符号等字符都要原样保留。
  md.textContent = refs.body;
  decorateLinks(md);
  bubble.appendChild(md);

  if (item.echo) bubble.appendChild(sendStateNode(item));

  if (item.images && item.images.length) {
    const wrap = document.createElement('div');
    wrap.className = 'images';
    for (const url of item.images) {
      const img = document.createElement('img');
      img.src = url;
      img.alt = '';
      img.dataset.zoom = '1';
      wrap.appendChild(img);
    }
    bubble.appendChild(wrap);
  }

  if (refs.files.length) {
    const files = document.createElement('div');
    files.className = 'msg-files';
    for (const file of refs.files) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'msg-file';
      chip.title = file.path || file.name;
      if (file.path) chip.dataset.path = file.path;
      const name = document.createElement('span');
      name.className = 'msg-file-name';
      name.textContent = file.name;
      chip.append(fileGlyph('msg-file-icon'), name);
      chip.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (file.path) showPathMenuFor(chip, file.path);
        else previewInlineFile(file);
      });
      files.appendChild(chip);
    }
    bubble.appendChild(files);
  }

  wrapper.appendChild(bubble);
  return wrapper;
}

/**
 * One turn = one user message plus every assistant action after it. While the model is
 * still working only the latest step is shown; once text appears those steps collapse
 * into one "work" line.
 */
function turnNode(turn, session, isLast) {
  const node = document.createElement('div');
  node.className = 'turn';

  const notices = [];
  for (const item of turn.items) {
    if (item.kind === 'notice') {
      notices.push(item);
      continue;
    }
    if (item.kind !== 'user') continue;
    node.appendChild(userNode(item));
  }

  const { ask, segments, images, turnMs } = turnParts(turn);

  const streaming = Boolean(session.streaming) && isLast;
  const base = turnKeyOf(turn);

  const assistant = document.createElement('div');
  assistant.className = 'msg assistant';

  // Draw in order: work, text, work, text...
  // Each segment keeps its own folded state and scroll position; the key carries the index
  // (one turn can hold several work segments).
  // The flat style never auto-collapses a segment: it stays open after the turn (the header
  // and per-step folding are still there, closing is up to the reader).
  segments.forEach((segment, index) => {
    const live = streaming && index === segments.length - 1;

    if (segment.kind === 'work') {
      const since = live ? stampOf(segment.entries[0]) || (ask ? ask.ts : 0) : 0;
      const collapsed = prefs.workFlat ? false : !live;
      const wrap = prefs.workFlat
        ? flatWorkGroup(segment.entries, collapsed, turnMs, since, session, base + '#' + index)
        : workGroup(segment.entries, collapsed, turnMs, since, session, base + '#' + index);
      wrap.dataset.seg = String(index);
      assistant.appendChild(wrap);
      return;
    }

    const md = document.createElement('div');
    md.className = 'md';
    md.innerHTML = renderMarkdown(segment.text);
    assistant.appendChild(md);
  });

  for (const block of images) {
    const img = document.createElement('img');
    img.className = 'msg-image';
    img.src = block.url;
    img.alt = '';
    img.dataset.zoom = '1';
    assistant.appendChild(img);
  }

  if (assistant.childElementCount) {
    node.appendChild(assistant);
  }

  // Notices come last: they describe what happened to the turn above them.
  for (const item of notices) {
    node.appendChild(noticeNode(item));
  }

  return node;
}

/**
 * Split a turn into ordered segments: work -> text -> work -> text..., plus the user
 * question, images and duration.
 *
 * The rule is what makes this UI readable: once the model starts answering, the work
 * before it is finished. If it calls tools after answering, that is a new segment placed
 * after the text, never appended to the earlier one. Otherwise readers cannot tell which
 * steps came before the answer and which came after (obvious when it answers several times).
 */
function turnParts(turn) {
  const segments = [];
  const work = [];
  const texts = [];
  const images = [];

  let group = null;

  for (const item of turn.items) {
    if (item.kind === 'user') continue;
    for (const block of item.blocks || []) {
      // A text block with only whitespace (a space, a newline) is not text: models sometimes put one between thinking and a tool call, which would render as an empty paragraph and split the surrounding work into two segments.
      if (block.type === 'text' && String(block.text || '').trim()) {
        segments.push({ kind: 'text', text: block.text });
        texts.push(block.text);
        group = null;
      } else if (block.type === 'thinking') {
        // Some models emit a thinking block holding a single space. It renders as an empty step that opens to nothing and inflates the step count, so it is skipped.
        if (!String(block.text || '').trim()) continue;

        if (!group) {
          group = { kind: 'work', entries: [] };
          segments.push(group);
        }

        const entry = { kind: 'thinking', block, item };
        group.entries.push(entry);
        work.push(entry);
      } else if (block.type === 'toolCall') {
        if (!group) {
          group = { kind: 'work', entries: [] };
          segments.push(group);
        }

        const entry = { kind: 'tool', block, item };
        group.entries.push(entry);
        work.push(entry);
      } else if (block.type === 'image') {
        images.push(block);
      }
    }
  }

  // Turn duration is computed from the messages' own timestamps, which we stored, so it does not depend on Pi reporting it now.
  const ask = turn.items.find((item) => item.kind === 'user');
  let turnMs = null;
  if (ask && ask.ts) {
    let end = 0;
    for (const item of turn.items) {
      if (item.endTs > end) end = item.endTs;
      if (item.ts > end) end = item.ts;
    }
    if (end > ask.ts) turnMs = end - ask.ts;
  }

  return { ask, segments, work, texts, images, turnMs };
}

function stampOf(entry) {
  const raw = entry?.block?.ts ?? entry?.block?.startedAt ?? entry?.item?.ts ?? entry?.ts;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

/** "Work 9 steps - 47s": the time is the actual duration of the turn, not the sum of the steps. */
function workLabel(totalMs, count, live) {
  const spent = formatSpent(totalMs);
  const steps = count + ' 步';
  const prefix = live ? '工作中 ' : '工作 ';
  return spent ? prefix + steps + ' · ' + spent : prefix + steps;
}

/**
 * Under a second, nothing is shown: such a turn has little to say anyway. Seconds within
 * a minute, then "M min S s", then "H h M min", then "D d H h". Only two levels: nobody
 * reads "8h 30m 12s", and when something is stuck "8h 30m" is enough.
 */
function formatSpent(totalMs) {
  if (!(totalMs >= 1000)) return '';

  const total = Math.round(totalMs / 1000);
  if (total < 60) return total + ' 秒';

  if (total < 3600) {
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return seconds ? minutes + ' 分 ' + seconds + ' 秒' : minutes + ' 分';
  }

  if (total < 86400) {
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    return minutes ? hours + ' 小时 ' + minutes + ' 分' : hours + ' 小时';
  }

  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  return hours ? days + ' 天 ' + hours + ' 小时' : days + ' 天';
}

/** Folding state lives on the conversation so it can be restored after a full redraw (the old bug: the node is replaced and everything springs back). */
function uiOf(session) {
  if (!session.ui) session.ui = { work: new Map() };
  return session.ui;
}

/**
 * Where each turn work panel is scrolled (stuck to bottom, and where it stopped when
 * scrolled up). The panel scrolls on its own now, so after a redraw (new step, reconnect)
 * both the position and the "follow" flag have to be restored.
 */
const workScroll = new Map();

function rememberScroll(key, value) {
  if (!key) return;
  workScroll.set(key, value);
  if (workScroll.size > 200) workScroll.delete(workScroll.keys().next().value);
}

function nearBottom(box) {
  return box.scrollHeight - box.scrollTop - box.clientHeight < 24;
}

const STEP_KINDS = {
  bash: { label: '执行命令', icon: 'term' },
  shell: { label: '执行命令', icon: 'term' },
  read: { label: '读取文件', icon: 'read' },
  write: { label: '写入文件', icon: 'write' },
  edit: { label: '修改文件', icon: 'edit' },
  multi_edit: { label: '修改文件', icon: 'edit' },
  grep: { label: '搜索内容', icon: 'find' },
  search: { label: '搜索内容', icon: 'find' },
  glob: { label: '找文件', icon: 'find' },
  list_dir: { label: '列目录', icon: 'find' },
  web_search: { label: '搜索网页', icon: 'web' },
  fetch_content: { label: '打开网页', icon: 'web' },
  get_search_content: { label: '查看搜索结果', icon: 'web' },
  source_check: { label: '核对来源', icon: 'web' },
  codemode: { label: 'Codemode', icon: 'term' },
  subagent: { label: '分派子任务', icon: 'list' },
  sevenstation_delegate: { label: '交给其他对话', icon: 'list' },
  lsp_diagnostics: { label: '检查代码', icon: 'find' },
  lsp_fix: { label: '修复代码', icon: 'edit' },
  todo: { label: '列计划', icon: 'list' },
  thinking: { label: '思考', icon: 'think' },
};

const STEP_ICONS = {
  // Aligned to the text baseline: the arrow is centred in the 24 box (7.5-16.5) and the underline sits at 18, near the bottom of a CJK glyph.
  term: '<path d="M5 7.5 10 12 5 16.5"/><path d="M13 18h7"/>',
  read: '<path d="M6.5 4.5h7l4 4v11h-11z"/><path d="M9.5 12h5M9.5 15.5h5"/>',
  write: '<path d="M6.5 4.5h11v15h-11z"/><path d="M9.5 9h5M9.5 12.5h5M9.5 16h3"/>',
  edit: '<path d="M6.5 4.5h7l4 4v11h-11z"/><path d="M13.5 4.5v4h4"/><path d="M9.5 14.5h5"/>',
  find: '<circle cx="11" cy="10.5" r="5.2"/><path d="m15 14.5 4 4"/>',
  web: '<circle cx="12" cy="12" r="7.5"/><path d="M4.5 12h15M12 4.5c2.2 2.4 2.2 12.6 0 15M12 4.5c-2.2 2.4-2.2 12.6 0 15"/>',
  list: '<path d="M5 7h3M10 7h9M5 12h3M10 12h9M5 17h3M10 17h9"/>',
  think: '<path d="M12 4.5a5.2 5.2 0 0 1 3.2 9.3c-.5.4-.7.9-.7 1.4v.3H9.5v-.3c0-.5-.2-1-.7-1.4A5.2 5.2 0 0 1 12 4.5Z"/><path d="M10 18.5h4"/>',
  other: '<path d="M12 5.5v13M5.5 12h13"/>',
};

function stepKindKey(entry) {
  if (entry.kind === 'thinking') return 'thinking';
  const name = String(entry.block?.name || '');
  return STEP_KINDS[name] ? name : 'other';
}

function stepMeta(entry) {
  return STEP_KINDS[stepKindKey(entry)] || { label: toolLabel(entry.block?.name) || '工具', icon: 'other' };
}

function stepIcon(icon) {
  return '<svg viewBox="0 0 24 24" aria-hidden="true">' + (STEP_ICONS[icon] || STEP_ICONS.other) + '</svg>';
}

function stepSummaryText(entry) {
  if (entry.kind === 'thinking') {
    return { text: String(entry.block?.text || '').replace(/\s+/g, ' ').trim().slice(0, 60), mono: false };
  }

  const block = entry.block || {};
  const args = block.args || {};
  const name = String(block.name || '');

  if (name === 'codemode') {
    const calls = codemodeCallText(args.code, true);
    if (calls) return { text: clipSummary(calls), mono: false };
    const line = firstCodeLine(args.code);
    if (line) return { text: clipSummary(flatSummary(line)), mono: true };
  }

  if (name === 'subagent') {
    const tasks = Array.isArray(args.tasks) ? args.tasks : [];
    const chain = Array.isArray(args.chain) ? args.chain : [];
    let text = '';
    if (tasks.length) {
      const names = tasks.map((item) => (item && typeof item.agent === 'string' ? item.agent.trim() : '')).filter(Boolean);
      text = `并行 ${tasks.length} 个` + (names.length ? ` · ${names.join('、')}` : '');
    } else if (chain.length) {
      const names = chain.map((item) => (item && typeof item.agent === 'string' ? item.agent.trim() : '')).filter(Boolean);
      text = `依次 ${chain.length} 步` + (names.length ? ` · ${names.join(' → ')}` : '');
    } else {
      const agent = typeof args.agent === 'string' ? args.agent.trim() : '';
      const task = flatSummary(args.task);
      if (agent && task) text = `${agent} · ${task}`;
      else if (task) text = task;
      else if (agent) text = agent;
    }
    if (text) return { text: clipSummary(text), mono: false };
  }

  if (name === 'sevenstation_delegate') {
    const target = typeof args.conversation === 'string' ? args.conversation.trim() : '';
    const message = flatSummary(args.message);
    if (target || message) {
      return { text: clipSummary((target ? `「${target}」` : '') + (message ? (target ? ' · ' : '') + message : '')), mono: false };
    }
  }

  if (name === 'source_check') {
    const claim = flatSummary(args.claim);
    if (claim) return { text: clipSummary(claim), mono: false };
    const queries = Array.isArray(args.queries)
      ? args.queries.filter((value) => typeof value === 'string').join('、')
      : (typeof args.queries === 'string' ? args.queries : '');
    if (queries.trim()) return { text: clipSummary(flatSummary(queries)), mono: false };
  }

  if (name === 'lsp_diagnostics') {
    const paths = Array.isArray(args.paths)
      ? args.paths.filter((value) => typeof value === 'string' && value.trim())
      : (typeof args.paths === 'string' && args.paths.trim() ? [args.paths] : []);
    const server = typeof args.server === 'string' ? args.server.trim() : '';
    let base = '整个工作区';
    if (paths.length) base = paths.map(shortenPath).join('、');
    else if (typeof args.root === 'string' && args.root.trim()) base = shortenPath(args.root);
    const text = server ? `${base} · ${server}` : base;
    return { text: clipSummary(text), mono: Boolean(paths.length || args.root) };
  }

  if (name === 'lsp_fix') {
    const fixPath = args.path || args.file_path;
    if (typeof fixPath === 'string' && fixPath) {
      const kind = typeof args.kind === 'string' ? args.kind.trim() : '';
      return { text: clipSummary(shortenPath(fixPath) + (kind ? ` · ${kind}` : '')), mono: true };
    }
  }

  if (name === 'get_search_content') {
    const find = Array.isArray(args.findText)
      ? args.findText.filter((value) => typeof value === 'string').join('、')
      : (typeof args.findText === 'string' ? args.findText : '');
    const query = find.trim() ? find : (typeof args.query === 'string' ? args.query : '');
    if (query.trim()) return { text: clipSummary(flatSummary(query)), mono: true };
    if (typeof args.url === 'string' && args.url.trim()) return { text: clipSummary(args.url.trim()), mono: true };
    if (Number.isInteger(args.urlIndex) && args.urlIndex >= 0) return { text: `第 ${args.urlIndex + 1} 个来源`, mono: false };
  }

  const path = args.path || args.file_path;
  if (typeof path === 'string' && path) return { text: shortenPath(path), mono: true };

  const raw = [args.command, args.pattern, args.query, args.url, args.directory]
    .find((value) => typeof value === 'string' && value.trim());
  if (raw) {
    const flat = String(raw).replace(/\s+/g, ' ').trim();
    return { text: flat.length > 90 ? flat.slice(0, 90) + '…' : flat, mono: true };
  }

  if (block.running) return { text: '进行中…', mono: false };
  if (block.isError) return { text: '出错', mono: false };
  return { text: '', mono: false };
}

function flatSummary(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function clipSummary(text, max = 90) {
  return text.length > max ? text.slice(0, max) + '…' : text;
}

function firstCodeLine(code) {
  for (const line of String(code || '').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return '';
}

function codemodeCallText(code, withTotal = false) {
  const counts = new Map();
  const pattern = /\btools\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*['"]([^'"]+)['"]\s*\])/g;
  let match;
  while ((match = pattern.exec(String(code || '')))) {
    const name = match[1] || match[2];
    if (name) counts.set(name, (counts.get(name) || 0) + 1);
  }
  if (!counts.size) return '';
  let total = 0;
  const parts = [];
  for (const [name, count] of counts) {
    total += count;
    parts.push(count > 1 ? `${name} ${count} 次` : name);
  }
  return (withTotal ? `调用工具 ${total} 次：` : '') + parts.join('、');
}

function stepStateNode(entry) {
  const span = document.createElement('span');
  span.className = 'st-state';

  if (stepRunning(entry)) {
    const spin = document.createElement('span');
    spin.className = 'spin';
    spin.style.animationDelay = spinPhase(900);
    span.appendChild(spin);
    span.title = '正在跑';
    return span;
  }

  if (entry.block?.isError) {
    span.classList.add('is-error');
    span.textContent = '!';
    span.title = '这一步出错了';
    return span;
  }

  if (entry.block?.interrupted && !entry.block?.done) {
    span.classList.add('is-aborted');
    span.textContent = '—';
    span.title = '这一轮被中断了';
    return span;
  }

  span.classList.add('is-ok');
  span.textContent = '✓';
  span.title = '完成';
  return span;
}

/** Status of a merged group takes the most noticeable one: running > error > the last entry. */
function groupStateEntry(entries) {
  return entries.find((entry) => stepRunning(entry))
    || entries.find((entry) => entry.block?.isError)
    || entries[entries.length - 1];
}

/** Consecutive identical calls merge into "run command x3". Thinking and unknown tools never merge. */
function groupWork(work) {
  const rows = [];
  for (const entry of work) {
    const kind = stepKindKey(entry);
    const last = rows[rows.length - 1];
    if (kind !== 'thinking' && kind !== 'other' && last && last.kind === kind) {
      last.entries.push(entry);
      continue;
    }
    rows.push({ kind, entries: [entry] });
  }
  return rows;
}

/** Opening one row closes the others: only one is open per block. */
/* ---- Flat work style (prefs.workFlat) ----
 *
 * An alternative to the default collapsed style:
 * - collapsed (upstream default): one summary line per step, click for details, the whole
 *   segment folds when the turn ends.
 * - flat (this file): thinking always open, tool output laid out directly under the row,
 *   each step collapses on its own once it finishes.
 * The difference is more than folding: type scale matches the body, thinking uses body
 * layout, code boxes are height-capped and scroll inside.
 * "collapsed" / "flat" are internal names; they can be renamed if this ships as an option.
 */

function flatRowNode(row) {
  const entry = row.entries[row.entries.length - 1];
  const meta = stepMeta(entry);
  const summary = stepSummaryText(entry);
  const state = groupStateEntry(row.entries);

  const item = document.createElement('div');
  item.className = 'st-item st-flat';
  item.dataset.step = String(entry.block?.id || '');
  item.rowData = row;

  const node = document.createElement('div');
  node.className = 'st-row' + (row.kind === 'thinking' ? ' is-thinking' : '');
  node.dataset.step = String(entry.block?.id || '');
  node.dataset.lastStep = String(entry.block?.id || '');

  node.innerHTML =
    '<span class="st-icon">' + stepIcon(meta.icon) + '</span>' +
    '<span class="st-name">' + escapeHtml(meta.label) + '</span>' +
    '<span class="st-sum' + (summary.mono ? ' mono' : '') + '">' + escapeHtml(summary.text) + '</span>';

  const targetPath = entry.block?.args?.path || entry.block?.args?.file_path;
  const sum = node.querySelector('.st-sum');
  if (typeof targetPath === 'string' && targetPath && sum) {
    sum.classList.add('is-link');
    sum.title = '在文件面板里打开 ' + targetPath;
    sum.addEventListener('click', (event) => {
      event.stopPropagation();
      openPathInPanel(targetPath);
    });
  }

  node.appendChild(stepStateNode(state));
  item.appendChild(node);

  // Thinking never auto-collapses (a drifting model must stay visible); tool steps collapse
  // once they finish. Most steps never need a second look, so a finished segment keeps only
  // row headers while the running step and thinking stay open.
  // Manual open/close wins: it is recorded on the conversation and survives a redraw.
  node.setAttribute('role', 'button');
  node.tabIndex = 0;
  node.title = '点行头收起或展开这一步';

  const body = document.createElement(row.kind === 'thinking' ? 'pre' : 'div');
  if (row.kind === 'thinking') {
    body.className = 'st-flat-think' + (prefs.thinkItalic ? ' is-italic' : '');
    body.textContent = String(entry.block?.text || '');
  } else {
    body.className = 'st-flat-block';
    appendSections(body, entry.block || {});
  }
  item.appendChild(body);

  const stepId = String(entry.block?.id || '');
  const manual = (() => {
    const session = current();
    if (!session) return null;
    const ui = uiOf(session);
    if (!ui.flatSteps) ui.flatSteps = new Map();
    return ui.flatSteps.get(stepId);
  })();

  // If the user clicked this step (recorded in manual), that state wins.
  // Otherwise a step they opened would be auto-collapsed again on the next redraw, making
  // the click pointless.
  const autoCollapsed = row.kind !== 'thinking' && entry.block?.done && !entry.block?.running;
  const open = manual === undefined || manual === null ? !autoCollapsed : Boolean(manual);
  node.classList.toggle('is-open', open);
  item.classList.toggle('is-collapsed', !open);
  body.hidden = !open;

  node.addEventListener('click', () => {
    const next = !node.classList.contains('is-open');
    node.classList.toggle('is-open', next);
    item.classList.toggle('is-collapsed', !next);
    body.hidden = !next;
    // Manual state lives on the conversation so a full redraw keeps it. It records the open/closed value after the click.
    const session = current();
    if (!session) return;
    const ui = uiOf(session);
    if (!ui.flatSteps) ui.flatSteps = new Map();
    ui.flatSteps.set(stepId, next);
  });

  return item;
}

function flatWorkGroup(work, collapsed, turnMs, since, session, turnKey) {
  const wrap = document.createElement('div');
  wrap.className = 'work is-flat';
  wrap.dataset.key = turnKey || '';

  const ui = session ? uiOf(session) : null;

  const live = since > 0;
  const first = stampOf(work[0]);
  const tail = stampOf(work[work.length - 1]);
  const span = first && tail && tail >= first ? tail - first : 0;
  const totalMs = live
    ? Date.now() - since
    : span > 0
      ? span
      : work.reduce((sum, entry) => sum + (entry.block.durationMs || 0), 0) || turnMs || 0;

  const head = document.createElement('button');
  head.className = 'work-head';
  if (live) {
    head.dataset.since = String(since);
    head.dataset.steps = String(work.length);
  }
  head.innerHTML =
    '<span class="work-caret">▸</span>' +
    '<span class="work-title">' + escapeHtml(workLabel(totalMs, work.length, live)) + '</span>';

  const body = document.createElement('div');
  body.className = 'work-body';
  for (const entry of work) body.appendChild(flatRowNode({ kind: stepKindKey(entry), entries: [entry] }));

  const setOpen = (value, silent) => {
    wrap.classList.toggle('is-collapsed', !value);
    body.hidden = !value;
    head.querySelector('.work-caret').textContent = value ? '▾' : '▸';
    if (!silent && ui && turnKey) ui.work.set(turnKey, value);
  };

  const stored = ui && turnKey ? ui.work.get(turnKey) : undefined;
  setOpen(typeof stored === 'boolean' ? stored : !collapsed, true);
  head.addEventListener('click', () => setOpen(wrap.classList.contains('is-collapsed')));

  wrap.appendChild(head);
  wrap.appendChild(body);
  return wrap;
}

function workGroup(work, collapsed, turnMs, since, session, turnKey) {
  const wrap = document.createElement('div');
  wrap.className = 'work';
  wrap.dataset.key = turnKey || '';

  const ui = session ? uiOf(session) : null;

  // A running segment counts from its start and refreshes every second; a finished one uses
  // its own span. Do not use the whole turn: one turn can hold several work segments, and
  // the turn duration would make each look far longer than it was.
  const live = since > 0;
  const first = stampOf(work[0]);
  const tail = stampOf(work[work.length - 1]);
  const span = first && tail && tail >= first ? tail - first : 0;
  const totalMs = live
    ? Date.now() - since
    : span > 0
      ? span
      : work.reduce((sum, entry) => sum + (entry.block.durationMs || 0), 0) || turnMs || 0;

  const head = document.createElement('button');
  head.className = 'work-head';
  if (live) {
    head.dataset.since = String(since);
    head.dataset.steps = String(work.length);
  }
  head.innerHTML =
    '<span class="work-caret">▸</span>' +
    '<span class="work-title">' + escapeHtml(workLabel(totalMs, work.length, live)) + '</span>';

  const rows = groupWork(work);
  const key = turnKey || '';

  const scroll = document.createElement('div');
  scroll.className = 'work-scroll';

  const body = document.createElement('div');
  body.className = 'work-body';
  rows.forEach((row, index) => body.appendChild(workRowNode(rows, index)));

  const pill = document.createElement('button');
  pill.type = 'button';
  pill.className = 'work-latest';
  pill.hidden = true;
  pill.innerHTML =
    '<span class="work-latest-arrow" aria-hidden="true">↓</span>' +
    '<span>回到最新</span>' +
    '<span class="work-latest-count"></span>';

  scroll.append(body, pill);

  const saved = workScroll.get(key);
  let stuck = Boolean(saved && saved.stuck);
  let seen = saved ? saved.seen : rows.length;

  // With content shorter than one screen there is no "back to latest" to speak of: the body
  // never produces a scroll event, so stuck would stay true forever and the pill becomes a
  // card that cannot be dismissed.
  const scrollable = () => body.scrollHeight - body.clientHeight > 1;

  const syncPill = () => {
    const fresh = rows.length - seen;
    pill.hidden = !stuck || !scrollable();
    pill.querySelector('.work-latest-count').textContent = stuck && fresh > 0 ? fresh + ' 条' : '';
    scroll.classList.toggle('is-scrolled', stuck);
  };

  const save = () => rememberScroll(key, { stuck, seen, top: body.scrollTop });

  // Stuck to bottom follows new steps; scrolled up freezes, so the reader is never dragged.
  body.addEventListener('scroll', () => {
    stuck = !nearBottom(body);
    if (!stuck) seen = rows.length;
    syncPill();
    save();
  }, { passive: true });

  pill.addEventListener('click', () => {
    stuck = false;
    seen = rows.length;
    body.scrollTop = body.scrollHeight;
    syncPill();
    save();
  });

  wrap.follow = () => {
    if (stuck) {
      syncPill();
      return;
    }
    seen = rows.length;
    body.scrollTop = body.scrollHeight;
  };

  requestAnimationFrame(() => {
    if (!scrollable()) {
      // Scrolled up last time, but the content got shorter since: drop that state instead of leaving a pill that cannot be dismissed.
      stuck = false;
      seen = rows.length;
      save();
    }
    body.scrollTop = stuck ? Number(saved && saved.top) || 0 : body.scrollHeight;
    syncPill();
  });

  const setOpen = (value, silent) => {
    wrap.classList.toggle('is-collapsed', !value);
    scroll.hidden = !value;
    head.querySelector('.work-caret').textContent = value ? '▾' : '▸';
    if (!silent && ui && turnKey) ui.work.set(turnKey, value);
  };

  // Restore what was open last time; only untouched steps follow the default (open while running, closed when done).
  const stored = ui && turnKey ? ui.work.get(turnKey) : undefined;
  setOpen(typeof stored === 'boolean' ? stored : !collapsed, true);
  head.addEventListener('click', () => setOpen(wrap.classList.contains('is-collapsed')));

  wrap.appendChild(head);
  wrap.appendChild(scroll);
  return wrap;
}

/**
 * One row: icon + kind + summary + status mark. Clicking expands the full content
 * underneath. The detail lives inside the work panel own scroller, so long output scrolls
 * there instead of stretching the turn.
 */
function workRowNode(rows, index) {
  const row = rows[index];
  const many = row.entries.length > 1;
  const first = row.entries[0];
  const last = row.entries[row.entries.length - 1];
  const meta = stepMeta(first);
  const summary = stepSummaryText(first);
  const state = groupStateEntry(row.entries);

  const item = document.createElement('div');
  item.className = 'st-item';
  item.dataset.step = String(first.block?.id || '');
  item.rowData = row;

  const node = document.createElement('div');
  node.className = 'st-row' + (row.kind === 'thinking' ? ' is-thinking' : '');
  node.dataset.step = String(first.block?.id || '');
  node.dataset.lastStep = String(last.block?.id || '');

  node.innerHTML =
    '<span class="st-icon">' + stepIcon(meta.icon) + '</span>' +
    '<span class="st-name">' + escapeHtml(meta.label) + '</span>' +
    (many ? '<span class="st-count">×' + row.entries.length + '</span>' : '') +
    '<span class="st-sum' + (summary.mono ? ' mono' : '') + '">' + escapeHtml(summary.text) + '</span>' +
    '<span class="st-open" aria-hidden="true">详情</span>';

  node.tabIndex = 0;
  node.setAttribute('role', 'button');
  node.title = '点开看这一步的完整内容';
  node.addEventListener('click', () => toggleStepDetail(item));
  node.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      node.click();
    }
  });

  const targetPath = first.block?.args?.path || first.block?.args?.file_path;
  const sum = node.querySelector('.st-sum');
  if (typeof targetPath === 'string' && targetPath && sum) {
    sum.classList.add('is-link');
    sum.title = '在文件面板里打开 ' + targetPath;
    sum.addEventListener('click', (event) => {
      event.stopPropagation();
      openPathInPanel(targetPath);
    });
  }

  node.appendChild(stepStateNode(state));

  const detail = document.createElement('div');
  detail.className = 'st-more';
  detail.hidden = true;

  item.append(node, detail);
  return item;
}

function openPathInPanel(targetPath) {
  const session = current();
  if (!session) return;

  el.filePanel.hidden = false;
  document.querySelector('.main').classList.add('files-open');
  paintFilesPath(targetPath);
  el.filesBody.innerHTML = '<div class="files-note">读取中…</div>';
  send({ type: 'read_file', key: session.key, path: targetPath });
}

/* ---- Step detail (expanded in place) ----
 *
 * Clicking a row expands its whole content below: command, output, diff, duration.
 * No separate window: that would be another "page" covering the conversation and would
 * have to remember where you were. Expanding in place does not stretch the turn either,
 * because it lives inside the work panel own scroller. Only one is open at a time.
 */

let openStep = null;

function stepStateText(entry) {
  if (stepRunning(entry)) return { text: '正在跑', cls: '' };
  if (entry.block?.isError) return { text: '出错', cls: 'is-error' };
  if (entry.block?.interrupted && !entry.block?.done) return { text: '被中断', cls: 'is-aborted' };
  return { text: '完成', cls: 'is-ok' };
}

function clockOf(entry) {
  const value = stampOf(entry);
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return String(date.getHours()).padStart(2, '0') + ':' +
    String(date.getMinutes()).padStart(2, '0') + ':' +
    String(date.getSeconds()).padStart(2, '0');
}

function closeStepDetail() {
  if (!openStep) return;
  openStep.detail.hidden = true;
  openStep.item.classList.remove('is-open');
  openStep = null;
}

function openStepDetail(item) {
  const detail = item.querySelector('.st-more');
  if (!detail || !item.rowData) return;
  renderStepDetail(detail, item.rowData);
  detail.hidden = false;
  item.classList.add('is-open');
  openStep = { item, detail, key: item.closest('.work')?.dataset.key || '', step: item.dataset.step || '' };
}

function toggleStepDetail(item) {
  const detail = item.querySelector('.st-more');

  if (openStep && openStep.detail === detail) {
    closeStepDetail();
    return;
  }

  closeStepDetail();
  openStepDetail(item);
}

/**
 * After a full redraw (new step, streaming text, session refresh) re-attach the row the
 * user had expanded. Previously a redraw meant "auto-collapse": any new step closed what
 * the reader was looking at.
 */
function restoreOpenDetail() {
  if (!openStep) return;

  const wanted = { key: openStep.key, step: openStep.step };
  openStep = null;
  if (!wanted.step) return;

  const wrap = Array.from(el.thread.querySelectorAll('.work')).find((node) => node.dataset.key === wanted.key);
  if (!wrap) return;

  const item = Array.from(wrap.querySelectorAll('.st-item')).find((node) => node.dataset.step === wanted.step);
  if (item) openStepDetail(item);
}

function renderStepDetail(detail, row) {
  if (!row) return;

  const first = row.entries[0];
  const meta = stepMeta(first);
  const state = groupStateEntry(row.entries);
  const status = stepStateText(state);
  const duration = row.entries.reduce((sum, entry) => sum + (entry.block.durationMs || 0), 0);
  const cwd = current()?.cwd || '';

  // The running row refreshes constantly; do not wipe the scroll position inside it.
  const keep = (() => {
    const body = detail.querySelector('.st-more-body');
    return body ? body.scrollTop : 0;
  })();

  detail.innerHTML = '';

  const line = document.createElement('div');
  line.className = 'st-more-meta';
  const statusNode = document.createElement('span');
  statusNode.className = status.cls;
  statusNode.textContent = status.text;
  line.appendChild(statusNode);
  if (duration > 0) {
    const used = document.createElement('span');
    used.textContent = '用时 ' + formatDuration(duration);
    line.append('·', used);
  }
  const clock = clockOf(first);
  if (clock) {
    const when = document.createElement('span');
    when.textContent = clock;
    line.append('·', when);
  }
  if (cwd) {
    const where = document.createElement('span');
    where.className = 'st-more-cwd';
    where.textContent = cwd;
    line.append('·', where);
  }

  const body = document.createElement('div');
  body.className = 'st-more-body';
  for (const entry of row.entries) {
    if (row.entries.length > 1) {
      const tag = document.createElement('div');
      tag.className = 'st-more-tag';
      const stamp = clockOf(entry);
      tag.textContent = (stamp ? stamp + ' · ' : '') + stepStateText(entry).text;
      body.appendChild(tag);
    }

    if (row.kind === 'thinking') {
      const pre = document.createElement('pre');
      pre.className = 'st-more-code';
      pre.textContent = String(entry.block?.text || '');
      body.appendChild(pre);
    } else {
      const block = document.createElement('div');
      block.className = 'st-more-block';
      appendSections(block, entry.block || {});
      body.appendChild(block);
    }
  }

  detail.append(line, body);
  body.scrollTop = keep;
}

function refreshStepDetail(entry) {
  if (!openStep) return;
  const row = openStep.item.rowData;
  if (!row || !row.entries.some((candidate) => candidate.block === entry.block)) return;
  renderStepDetail(openStep.detail, row);
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && openStep) closeStepDetail();
});

/** Single-step duration: one decimal under a minute, then the same conversion as "work X" (a long command should not read 612.4s). */
function formatDuration(ms) {
  if (!(ms >= 1000)) return Math.round(ms) + ' 毫秒';
  if (ms < 60000) return (ms / 1000).toFixed(1) + ' 秒';
  return formatSpent(ms);
}

/** Long paths in the body keep only the tail with an ellipsis in front, so one path cannot fill the line. */
function shortenPath(value) {
  const text = String(value || '').replace(/\\/g, '/');
  const cwd = (current()?.cwd || '').replace(/\\/g, '/');
  if (cwd && text.toLowerCase().startsWith(cwd.toLowerCase() + '/')) {
    return text.slice(cwd.length + 1);
  }
  return text.length > 58 ? '…' + text.slice(-57) : text;
}

/** Long output keeps head and tail with a note of how many lines were cut: better than scrolling thousands. */
function trimOutput(value, head = 60, tail = 20) {
  const text = String(value ?? '').replace(/\r\n/g, '\n').replace(/\s+$/, '');
  const lines = text.split('\n');
  if (lines.length <= head + tail) return text;
  const skipped = lines.length - head - tail;
  return lines.slice(0, head).join('\n') + '\n…省略 ' + skipped + ' 行…\n' + lines.slice(-tail).join('\n');
}

/** Turn a tool call into human terms: label/content pairs the front-end lays out. */
function toolSections(block) {
  const args = block.args || {};
  const sections = [];
  const add = (label, text, mono = true) => {
    if (text === undefined || text === null || text === '') return;
    sections.push({ label, text: String(text), mono });
  };

  const path = args.path || args.file_path;
  const output = block.output;

  switch (block.name) {
    case 'read': {
      add('文件', path);
      const from = Number(args.offset) || 0;
      const count = Number(args.limit) || 0;
      if (from || count) {
        add('范围', '第 ' + (from + 1) + ' 行起' + (count ? '，共 ' + count + ' 行' : ''));
      }
      add('内容', trimOutput(output));
      break;
    }
    case 'write': {
      add('写入', path);
      add('内容', trimOutput(args.content));
      add('结果', block.isError ? '' : '已写入');
      break;
    }
    case 'edit':
    case 'multi_edit': {
      add('修改', path);
      const edits = Array.isArray(args.edits) ? args.edits : [args];
      for (const [index, edit] of edits.entries()) {
        if (edits.length > 1) add('第 ' + (index + 1) + ' 处', '');
        add('- 原来', trimOutput(edit.oldText ?? edit.old_string, 30, 6));
        add('+ 换成', trimOutput(edit.newText ?? edit.new_string, 30, 6));
      }
      break;
    }
    case 'bash':
    case 'shell': {
      add('命令', args.command);
      add(block.isError ? '输出（出错）' : '输出', trimOutput(output));
      break;
    }
    case 'web_search': {
      add('查询', args.queries ? [].concat(args.queries).join('、') : args.query);
      add('结果', trimOutput(output));
      break;
    }
    case 'get_search_content': {
      const find = Array.isArray(args.findText) ? args.findText.join('、') : args.findText;
      add('查找', find || args.query);
      if (typeof args.url === 'string' && args.url) add('来源', args.url);
      else if (Number.isInteger(args.urlIndex) && args.urlIndex >= 0) add('来源', `第 ${args.urlIndex + 1} 个来源`);
      const offset = Number(args.offset) || 0;
      const limit = Number(args.limit) || 0;
      if (offset > 0 || limit > 0) {
        const start = offset > 0 ? `从第 ${offset + 1} 个字符开始` : '从头开始';
        add('位置', start + (limit > 0 ? `，最多读取 ${limit} 个字符` : ''));
      }
      add('结果', trimOutput(output));
      break;
    }
    case 'source_check': {
      add('说法', args.claim);
      add('查询', Array.isArray(args.queries) ? args.queries.join('、') : args.queries);
      add('结果', trimOutput(output));
      break;
    }
    case 'codemode': {
      add('调用的工具', codemodeCallText(args.code));
      add('代码', trimOutput(args.code));
      add('输出', trimOutput(output));
      break;
    }
    case 'subagent': {
      const tasks = Array.isArray(args.tasks) ? args.tasks : [];
      const chain = Array.isArray(args.chain) ? args.chain : [];
      const lines = (items) => items.map((item, index) => {
        const entry = item || {};
        const agent = typeof entry.agent === 'string' && entry.agent.trim() ? entry.agent.trim() : '未指定';
        const task = typeof entry.task === 'string' ? entry.task : '';
        const dir = typeof entry.cwd === 'string' && entry.cwd.trim() ? '\n   目录：' + entry.cwd : '';
        return `${index + 1}. ${agent}：${task}${dir}`;
      }).join('\n');
      if (tasks.length) {
        add('方式', `并行 ${tasks.length} 个`);
        add('任务', lines(tasks));
      } else if (chain.length) {
        add('方式', `依次 ${chain.length} 步`);
        add('任务', lines(chain));
      } else {
        add('执行者', args.agent);
        add('任务', args.task);
        add('目录', args.cwd);
      }
      add('结果', trimOutput(output));
      break;
    }
    case 'sevenstation_delegate': {
      add('对话', args.conversation);
      add('内容', args.message);
      add('回复', trimOutput(output));
      break;
    }
    case 'lsp_diagnostics': {
      const paths = Array.isArray(args.paths) ? args.paths : (typeof args.paths === 'string' ? [args.paths] : []);
      if (paths.length) add('路径', paths.join('\n'));
      else if (typeof args.root === 'string') add('路径', args.root);
      add('服务', args.server);
      add('结果', trimOutput(output));
      break;
    }
    case 'lsp_fix': {
      add('文件', path);
      add('操作', lspFixAction(args.kind));
      add('写入', args.write ? '是' : '否');
      add('结果', trimOutput(output));
      break;
    }
    case 'fetch_content': {
      add('地址', args.url || (args.urls ? [].concat(args.urls).join('\n') : ''));
      add('结果', trimOutput(output));
      break;
    }
    case 'grep':
    case 'search': {
      add('模式', args.pattern || args.query);
      add('目录', path);
      add('结果', trimOutput(output));
      break;
    }
    case 'glob':
    case 'list_dir': {
      add('要找', args.pattern);
      add('目录', path || args.directory);
      add('结果', trimOutput(output));
      break;
    }
    default: {
      const keys = Object.keys(args);
      if (keys.length) add('参数', JSON.stringify(args, null, 2));
      add(block.isError ? '输出（出错）' : '输出', trimOutput(output));
    }
  }

  if (!sections.some((section) => section.label !== '结果' && section.label !== '范围' && section.text)) {
    add('输出', trimOutput(output));
  }
  return sections.filter((section) => section.text !== '' || section.label.startsWith('第 '));
}

function appendSections(container, block) {
  for (const section of toolSections(block)) {
    if (section.label) {
      const label = document.createElement('div');
      label.className = 'st-label';
      label.textContent = section.label;
      container.appendChild(label);
    }

    const pre = document.createElement('pre');
    pre.className = 'st-code';
    if (section.label === '- 原来') pre.classList.add('is-removed');
    if (section.label === '+ 换成') pre.classList.add('is-added');
    if (block.isError && section.label.startsWith('输出')) pre.classList.add('err-text');
    pre.textContent = section.text;
    container.appendChild(pre);
  }

  if (!container.childNodes.length) {
    const empty = document.createElement('div');
    empty.className = 'st-label';
    empty.textContent = block.running ? '进行中…' : '没有更多细节';
    container.appendChild(empty);
  }
}

function lspFixAction(kind) {
  const value = typeof kind === 'string' ? kind.trim() : '';
  if (!value || value === 'source.fixAll') return '自动修复';
  if (value === 'source.organizeImports') return '整理导入';
  return value;
}

const TOOL_LABELS = {
  read: '读',
  write: '写',
  edit: '改',
  multi_edit: '改',
  bash: 'bash',
  shell: 'bash',
  web_search: '搜索',
  fetch_content: '取网页',
  get_search_content: '查看搜索结果',
  source_check: '核对来源',
  codemode: 'Codemode',
  subagent: '分派子任务',
  sevenstation_delegate: '交给其他对话',
  lsp_diagnostics: '检查代码',
  lsp_fix: '修复代码',
  list_dir: '列目录',
  grep: '搜文件',
  glob: '找文件',
  todo: '列计划',
};

function toolLabel(name) {
  if (!name) return '工具';
  return TOOL_LABELS[name] || name;
}

function toolSummary(block) {
  const args = block.args || {};
  const path = args.path || args.file_path;
  if (typeof path === 'string' && path) {
    const limit = Number(args.limit) || 0;
    const offset = Number(args.offset) || 0;
    const range = limit || offset ? ' · 第 ' + (offset + 1) + ' 行' + (limit ? '起 ' + limit + ' 行' : '起') : '';
    return shortenPath(path) + range;
  }

  const pick = args.command || args.pattern || args.query || args.url;
  if (typeof pick === 'string' && pick) {
    const flat = pick.replace(/\s+/g, ' ').trim();
    return flat.length > 110 ? flat.slice(0, 110) + '…' : flat;
  }

  if (block.running) return '进行中…';
  if (block.isError) return '出错';
  return '';
}

/** Draw the whole thread. keepAnchor keeps the distance to the bottom, used when paging back so new content above does not yank the view. */
function renderThread(keepAnchor) {
  const session = current();
  const anchor = keepAnchor && session ? el.thread.scrollHeight - el.thread.scrollTop : 0;
  // Redrawing the same conversation: follow to the bottom only if it was already there, otherwise stay put (an event must not drag the reader down).
  const sameSession = app.renderedKey === (session ? session.key : null);
  const stayAtBottom = !sameSession || atBottom();
  app.turnNodes = [];
  el.threadInner.innerHTML = '';
  if (!session) return;

  if (session.hasMore) el.threadInner.appendChild(olderRow(session));

  const turns = turnsOf(session);
  turns.forEach((turn, index) => {
    const node = turnNode(turn, session, index === turns.length - 1);
    app.turnNodes.push({ items: turn.items, node });
    el.threadInner.appendChild(node);
  });

  if (keepAnchor) {
    el.thread.scrollTop = el.thread.scrollHeight - anchor;
  } else if (stayAtBottom) {
    scrollToBottom(true);
  }

  app.renderedKey = session ? session.key : null;
  restoreOpenDetail();
  renderQueue();
}

/* ---- Queued input ----
 *
 * Enter while working lands in Core queue; this only draws that state: visible, editable,
 * removable. Core delivers them in order when the turn ends.
 * ---------------------------------------------------------------- */

const ICON_EDIT =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10.6 2.9l2.5 2.5-7.2 7.2-2.9.4.4-2.9z"/><path d="M9.4 4.1l2.5 2.5"/></svg>';
const ICON_CHECK =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.4l3 3 6.2-6.8"/></svg>';
const ICON_CANCEL =
  '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.6 4.6l6.8 6.8M11.4 4.6l-6.8 6.8"/></svg>';

let queueEditId = null;

function renderQueue() {
  const session = current();
  const entries = (session && session.queue) || [];

  el.queuePanel.hidden = entries.length === 0;
  if (!entries.length) {
    if (el.queueList.childElementCount) el.queueList.innerHTML = '';
    return;
  }

  if (queueEditId && !entries.some((entry) => entry.id === queueEditId)) {
    queueEditId = null;
    el.input.value = '';
    rememberDraft();
    autoGrow();
    updateSendReady();
    syncEnterKeyHint();
  }

  const editing = queueEditId ? entries.findIndex((entry) => entry.id === queueEditId) : -1;
  el.queueTitle.textContent = editing >= 0
    ? '正在编辑第 ' + (editing + 1) + ' 条 · Enter 保存，Esc 取消'
    : '已追加 ' + entries.length + ' 条 · 送出前可以改';

  // Same set of entries: update the text only. Rebuilding mid-edit loses focus.
  const shown = [...el.queueList.children].map((node) => node.dataset.id);
  const wanted = entries.map((entry) => entry.id);
  if (shown.join('\u0000') !== wanted.join('\u0000')) {
    el.queueList.innerHTML = '';
    for (const entry of entries) {
      const row = queueRow(entry);
      row.classList.toggle('is-editing', entry.id === queueEditId);
      el.queueList.appendChild(row);
    }
  } else {
    entries.forEach((entry, index) => {
      const node = el.queueList.children[index];
      const label = node.querySelector('.queue-index');
      if (label) label.textContent = String(index + 1);
      node.classList.toggle('is-editing', entry.id === queueEditId);
      const text = node.querySelector('.queue-text');
      if (text) text.textContent = entry.text;
    });
  }
}

function queueRow(entry) {
  const row = document.createElement('li');
  row.className = 'queue-item';
  row.dataset.id = entry.id;
  row.innerHTML =
    '<span class="queue-index"></span>' +
    '<span class="queue-text"></span>' +
    '<div class="queue-actions">' +
    '<button class="queue-btn" type="button" data-act="edit" title="编辑" aria-label="编辑">' + ICON_EDIT + '</button>' +
    '<button class="queue-btn danger" type="button" data-act="remove" title="取消这条" aria-label="取消这条">' + ICON_CANCEL + '</button>' +
    '</div>';
  row.querySelector('.queue-text').textContent = entry.text;

  row.addEventListener('click', (event) => {
    const action = event.target.closest('[data-act]');
    if (!action) return;
    if (action.dataset.act === 'edit') startQueueEdit(row, entry);
    if (action.dataset.act === 'remove') send({ type: 'queue_remove', key: app.currentKey, id: entry.id });
  });

  return row;
}

/**
 * Editing = pull it back into the composer: the text moves down to the input box, Enter
 * saves it back into place. No inline textarea in the panel: it is only one line tall, so
 * a long sentence cannot be read while editing.
 */
function startQueueEdit(row, entry) {
  if (queueEditId === entry.id) {
    el.input.focus();
    return;
  }

  queueEditId = entry.id;
  el.input.value = entry.text;
  autoGrow();
  updateSendReady();
  syncEnterKeyHint();
  el.input.focus();
  el.input.setSelectionRange(entry.text.length, entry.text.length);
  renderQueue();
}

function finishQueueEdit(silent) {
  queueEditId = null;
  syncEnterKeyHint();
  if (!silent) {
    el.input.value = '';
    autoGrow();
    updateSendReady();
  }
  renderQueue();
}

el.queueClear.addEventListener('click', () => {
  send({ type: 'queue_clear', key: app.currentKey });
});

function olderRow(session) {
  const row = document.createElement('div');
  row.className = 'older-row';
  const button = document.createElement('button');
  button.className = 'ghost-btn small';
  button.textContent = session.loadingOlder ? '正在读…' : '加载更早的消息';
  button.disabled = Boolean(session.loadingOlder);
  button.addEventListener('click', () => loadOlder());
  row.appendChild(button);
  return row;
}

function loadOlder() {
  const session = current();
  if (!session || !session.hasMore || session.loadingOlder) return;
  session.loadingOlder = true;
  const button = el.threadInner.querySelector('.older-row button');
  if (button) {
    button.textContent = '正在读…';
    button.disabled = true;
  }
  // The Core pages by message count, while items is what the thread renders: one message can become
  // several items, and notices live only in items. Sending the item count shifted the window and the
  // pages overlapped, which showed up as duplicated history.
  send({ type: 'load_older', key: session.key, loaded: session.raw.length });
}

function patchItem(item) {
  const session = current();
  if (!session) return;

  const turns = turnsOf(session);
  const index = turns.findIndex((turn) => turn.items.includes(item));
  if (index < 0) {
    renderThread();
    return;
  }

  const turn = turns[index];
  const isLast = index === turns.length - 1;
  const known = app.turnNodes[index];

  if (!known || !known.node.isConnected) {
    renderThread();
    return;
  }

  // Replacing the whole node swaps the one under the pointer, which reads as a flicker.
  if (isLast && session.streaming && item.kind === 'assistant' && updateLiveTurn(known.node, turn)) {
    known.items = turn.items;
    return;
  }

  const node = turnNode(turn, session, isLast);
  known.node.replaceWith(node);
  known.node = node;
  known.items = turn.items;
  restoreOpenDetail();
}

/**
 * A running turn only ever grows, so it can be updated in place. The expanded step is no
 * longer redrawn either: only the detail content is swapped, the node and its open state
 * stay.
 */
/* ---- Code-block copy button: visibility cannot rest on CSS :hover alone ----
 * Streaming replaces the innerHTML of the text block on every chunk, and a fresh node has
 * no hover state, so the button blinks. The pointer position is tracked in app state and
 * .is-hover is restored after a rebuild.
 * ------------------------------------------------------------------ */

let pointerPoint = null;
let pendingTextUpdate = null;

document.addEventListener('mousemove', (event) => {
  pointerPoint = { x: event.clientX, y: event.clientY };
  markCodeHover(event.target);
}, { passive: true });

function markCodeHover(target) {
  const block = target && target.closest ? target.closest('.code-block') : null;
  document.querySelectorAll('.code-block.is-hover').forEach((node) => {
    if (node !== block) node.classList.remove('is-hover');
  });
  if (block) block.classList.add('is-hover');
}

function refreshCodeHover() {
  if (!pointerPoint || typeof document.elementFromPoint !== 'function') return;
  const node = document.elementFromPoint(pointerPoint.x, pointerPoint.y);
  markCodeHover(node);

  // After a rebuild the pointer has not moved, so the button must be there immediately: no fade-in, which is what left the flicker.
  const block = node && node.closest ? node.closest('.code-block') : null;
  if (block) {
    block.classList.add('is-hover-instant');
    requestAnimationFrame(() => block.classList.remove('is-hover-instant'));
  }
}

function selectionInside(node) {
  const selection = window.getSelection && window.getSelection();
  if (!selection || selection.isCollapsed || !selection.rangeCount) return false;
  const range = selection.getRangeAt(0);
  return node.contains(range.startContainer) || node.contains(range.endContainer);
}

document.addEventListener('selectionchange', () => {
  if (!pendingTextUpdate) return;
  const { node, html } = pendingTextUpdate;
  if (!node.isConnected) {
    pendingTextUpdate = null;
    return;
  }

  if (selectionInside(node)) return;
  pendingTextUpdate = null;
  node.innerHTML = html;
  refreshCodeHover();
});

function updateLiveTurn(node, turn) {
  const assistant = node.querySelector('.msg.assistant');
  if (!assistant) return false;

  const { segments } = turnParts(turn);
  if (!segments.length) return false;

  const last = segments[segments.length - 1];
  const groups = assistant.querySelectorAll('.work');
  const texts = segments.filter((segment) => segment.kind === 'text').length;

  if (last.kind === 'text') {
    const mds = assistant.querySelectorAll('.md');
    if (mds.length !== texts) return false;
    const target = mds[mds.length - 1];
    const html = renderMarkdown(last.text);
    if (target.innerHTML === html) return false;
    // The user is selecting text in this block: do not redraw yet, apply the update afterwards (a redraw wipes the selection).
    if (selectionInside(target)) {
      pendingTextUpdate = { node: target, html };
      return false;
    }

    target.innerHTML = html;
    // Fresh node, pointer still where it was: restore the code-block hover so the copy button does not blink.
    refreshCodeHover();
    return true;
  }

  const wrap = groups[groups.length - 1];
  if (!wrap || wrap.dataset.seg !== String(segments.length - 1)) return false;

  const body = wrap.querySelector('.work-body');
  if (!body) return false;

  if (prefs.workFlat) {
    const flatRows = last.entries.map((entry) => ({ kind: stepKindKey(entry), entries: [entry] }));

    if (body.children.length !== flatRows.length) {
      if (body.children.length > flatRows.length) {
        body.innerHTML = '';
        flatRows.forEach((row) => body.appendChild(flatRowNode(row)));
      } else {
        for (let index = body.children.length; index < flatRows.length; index++) {
          body.appendChild(flatRowNode(flatRows[index]));
        }
      }
      updateWorkHead(wrap, last.entries);
      return true;
    }

    flatRows.forEach((row, index) => {
      const node = body.children[index];
      if (!node) return;
      node.rowData = row;
      updateFlatRow(node, row.entries[row.entries.length - 1], row);
    });
    updateWorkHead(wrap, last.entries);
    return true;
  }

  const rows = groupWork(last.entries);

  // The step count changed. Usually it grew: append, leaving earlier rows (including the one
  // with an open detail) untouched. Only redraw the group when it shrank.
  if (body.children.length !== rows.length) {
    if (body.children.length > rows.length) {
      body.innerHTML = '';
      rows.forEach((row, index) => body.appendChild(workRowNode(rows, index)));
    } else {
      for (let index = body.children.length; index < rows.length; index++) {
        body.appendChild(workRowNode(rows, index));
      }
    }

    if (typeof wrap.follow === 'function') wrap.follow();
    updateWorkHead(wrap, last.entries);
    restoreOpenDetail();
    return true;
  }

  // Update every row, not just the last one: with several tools in parallel the first to
  // finish is often not the last row, so updating only the last leaves it spinning until the
  // next full redraw (the user sees "finished but still running").
  rows.forEach((row, index) => {
    const node = body.children[index];
    if (!node) return;
    node.rowData = row;
    updateLiveRow(node, row.entries[row.entries.length - 1], row);
  });

  if (typeof wrap.follow === 'function') wrap.follow();
  updateWorkHead(wrap, last.entries);
  return true;
}

function updateFlatRow(item, entry, row) {
  item.dataset.lastStep = String(entry.block?.id || '');

  const summary = stepSummaryText(entry);
  const sum = item.querySelector('.st-row .st-sum');
  if (sum) {
    sum.textContent = summary.text;
    sum.classList.toggle('mono', summary.mono);
  }

  const state = item.querySelector('.st-row .st-state');
  if (state) {
    const next = stepStateNode(entry);
    if (!sameState(state, next)) state.replaceWith(next);
  }

  // This step just finished: collapse it now instead of waiting for the next full redraw.
  // Thinking never collapses (it must stay visible); a manual click wins.
  const stepId = String(entry.block?.id || '');
  const justFinished = row.kind !== 'thinking' && entry.block?.done && !entry.block?.running;
  const session = current();
  const manual = session && session.ui && session.ui.flatSteps
    ? session.ui.flatSteps.get(stepId)
    : undefined;
  const hasManual = manual !== undefined && manual !== null;

  if (justFinished && !hasManual) {
    const rowNode = item.querySelector('.st-row');
    if (rowNode && rowNode.classList.contains('is-open')) {
      rowNode.classList.remove('is-open');
      item.classList.add('is-collapsed');
    }
  }

  const block = item.querySelector(row.kind === 'thinking' ? '.st-flat-think' : '.st-flat-block');
  if (!block) return;
  if (row.kind === 'thinking') {
    block.textContent = String(entry.block?.text || '');
    return;
  }
  const fresh = document.createElement('div');
  fresh.className = 'st-flat-block';
  appendSections(fresh, entry.block || {});
  block.replaceWith(fresh);
  if (justFinished && !hasManual) fresh.hidden = true;
}

function updateWorkHead(wrap, entries) {
  const head = wrap.querySelector('.work-head');
  if (!head) return;

  head.dataset.steps = String(entries.length);
  const title = head.querySelector('.work-title');
  if (!title) return;

  const since = Number(head.dataset.since || 0);
  title.textContent = since
    ? workLabel(Date.now() - since, entries.length, true)
    : workLabel(0, entries.length, false);
}

/** Whether two status nodes look the same: if so keep the old one, so the animation is not reset. */
/**
 * Pin the spinner phase to the wall clock. Every event in the work panel may redraw this
 * row (or the whole turn), and a fresh node restarts the animation at 0deg; with events
 * arriving fast that looks frozen. A negative animation-delay pins the phase, so any
 * number of redraws shows the same angle and keeps turning.
 */
function spinPhase(durationMs) {
  const now = typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now();
  return '-' + Math.round(now % durationMs) + 'ms';
}

function sameState(left, right) {
  if (left.className !== right.className) return false;
  if ((left.title || '') !== (right.title || '')) return false;
  if (left.textContent !== right.textContent) return false;
  return Boolean(left.querySelector('.spin')) === Boolean(right.querySelector('.spin'));
}

function updateLiveRow(row, entry, group) {
  row.dataset.lastStep = String(entry.block?.id || '');

  const summary = stepSummaryText(entry);
  const sum = row.querySelector('.st-sum');
  if (sum) {
    sum.textContent = summary.text;
    sum.classList.toggle('mono', summary.mono);
  }

  const total = group ? group.entries.length : 1;
  const count = row.querySelector('.st-count');
  if (total > 1) {
    if (count) {
      count.textContent = '×' + total;
    } else if (sum) {
      const node = document.createElement('span');
      node.className = 'st-count';
      node.textContent = '×' + total;
      sum.parentElement.insertBefore(node, sum);
    }
  } else if (count) {
    count.remove();
  }

  const state = row.querySelector('.st-state');
  if (state) {
    const next = stepStateNode(entry);
    // Every event of a running step lands here. Replacing the status node restarts the spinner
    // at 0deg, which looks frozen when events are dense (not CSS, not the backend). Leave it
    // alone when the content is unchanged.
    if (!sameState(state, next)) state.replaceWith(next);
  }

  refreshStepDetail(entry);
}


/* Within 24px of the bottom counts as "at the bottom". It used to be 90, so a slight drag
 * up still counted and every new step yanked the reader back down. */
function atBottom() {
  return el.thread.scrollHeight - el.thread.scrollTop - el.thread.clientHeight < 24;
}

function scrollToBottom(force) {
  if (force || atBottom()) {
    el.thread.scrollTop = el.thread.scrollHeight;
  }
}

function schedule(itemId) {
  app.dirty.add(itemId);
  if (app.frame) return;
  app.frame = requestAnimationFrame(() => {
    app.frame = 0;
    const session = current();
    const pinned = atBottom();
    for (const id of app.dirty) {
      const item = session && session.items.find((candidate) => candidate.id === id);
      if (item) patchItem(item);
    }
    app.dirty.clear();
    if (pinned) scrollToBottom(true);
  });
}

/* ---- Rendering: header and composer ---- */

function resetNewChat() {
  app.newChat = { model: null, thinkingLevel: null };
}

function renderThinkingSelect(levels, wanted) {
  const capabilities = agentCapabilities();
  const options = capabilities.thinkingLevels ? ((levels && levels.levels) || []) : [];
  if (options.length <= 1) {
    el.thinkingSelect.hidden = true;
    return;
  }
  // The stored level may not be in the current model option list (happens after switching models); show it as it is.
  const value = wanted || options[0];
  const values = options.includes(value) ? options : [...options, value];
  if (el.thinkingSelect.dataset.values !== values.join(',')) {
    el.thinkingSelect.innerHTML = '';
    for (const level of values) {
      const option = document.createElement('option');
      option.value = level;
      option.textContent = level;
      el.thinkingSelect.appendChild(option);
    }
    el.thinkingSelect.dataset.values = values.join(',');
  }
  el.thinkingSelect.value = value;
  el.thinkingSelect.hidden = false;
}

function renderHeader() {
  const session = current();
  if (!session) {
    el.sessionTitle.textContent = '新对话';
    el.sessionCwd.textContent = '';
    el.crumbSep.hidden = true;
    el.wsSelectText.textContent = baseName(app.lastCwd || app.activeCwd) || '选择工作区';
    renderModelPill();
    el.branchPill.hidden = true;
    closeGitPanel();
    const wanted = app.newChat.thinkingLevel || (app.modelDefaults && app.modelDefaults.thinkingLevel) || '';
    renderThinkingSelect(app.thinkingLevels, wanted);
    el.compactBtn.hidden = true;
    el.ctxUsage.hidden = true;
    el.exportBtn.hidden = true;
    el.terminalBtn.hidden = true;
    el.filesBtn.hidden = true;
    renderContext();
    return;
  }

  const state = session.state || {};
  const firstUser = session.items.find((item) => item.kind === 'user');
  const title = state.sessionName || (firstUser && firstUser.text ? firstUser.text.split('\n')[0] : '') || '新对话';
  el.sessionTitle.textContent = title;
  el.sessionTitle.title = title;
  el.sessionCwd.textContent = baseName(session.cwd) || '';
  el.sessionCwd.title = session.cwd || '';
  el.crumbSep.hidden = !session.cwd;
  el.wsSelectText.textContent = baseName(session.cwd) || '选择工作区';

  renderModelPill();
  renderBranchPill();
  renderThinkingSelect(session.levels || app.thinkingLevels, state.thinkingLevel || '');

  el.compactBtn.hidden = false;
  el.exportBtn.hidden = false;
  el.terminalBtn.hidden = false;
  el.filesBtn.hidden = false;
  renderContext();
  syncNativeHeader();
}

/* ---- Native shell (Android) ---- */

// Compose draws the top bar, so it needs the same facts the page header has: title, workspace,
// whether a turn is running, and which actions currently apply.
function syncNativeHeader() {
  if (!nativeShell) return;
  const session = current();
  const state = session ? session.state || {} : {};
  const firstUser = session ? session.items.find((item) => item.kind === 'user') : null;
  const title = session
    ? state.sessionName || (firstUser && firstUser.text ? firstUser.text.split('\n')[0] : '') || '新对话'
    : '新对话';
  const cwd = session ? session.cwd || '' : app.lastCwd || app.activeCwd || '';
  // The page owns the theme; the bar reads the resolved colours instead of assuming a palette.
  const css = getComputedStyle(document.documentElement);
  const token = (name) => css.getPropertyValue(name).trim();
  try {
    nativeShell.syncState(JSON.stringify({
      title,
      cwd,
      busy: Boolean(session && session.streaming),
      usage: el.ctxUsage.hidden ? '' : el.ctxUsage.textContent,
      sidebar: !el.windowEl.classList.contains('sidebar-collapsed'),
      files: !el.filesBtn.hidden,
      terminal: !el.terminalBtn.hidden,
      export: !el.exportBtn.hidden,
      compact: !el.compactBtn.hidden,
      address: location.origin,
      version: app.centerVersion || '',
      agent: agentLabel(),
      workspaces: (app.recentWorkspaces || []).slice(0, 8).map(windowsPath),
      /* The native drawer mirrors these; every action still goes back through __SSList. */
      conversations: app.sessions.slice(0, 100).map((conversation) => ({
        id: conversation.id,
        title: conversation.title || '',
        cwd: conversation.cwd || '',
        at: conversation.updatedAt || 0,
        working: Boolean(conversation.working),
        ready: conversation.status === 'ready',
      })),
      currentId: app.currentKey || '',
      total: app.sessions.length,
      bg: token('--panel'),
      fg: token('--text'),
      muted: token('--text-mute'),
      border: token('--border'),
      card: token('--card'),
      active: token('--active'),
    }));
  } catch {
  }
}

// Actions the native top bar sends back into the page.
window.__SSRun = (action) => {
  switch (action) {
    case 'files': el.filesBtn.click(); break;
    case 'terminal': el.terminalBtn.click(); break;
    case 'export': el.exportBtn.click(); break;
    case 'compact': el.compactBtn.click(); break;
    case 'newSession': newSession(); break;
    case 'settings': el.settingsBtn.click(); break;
    case 'sidebar':
      setSidebar(el.windowEl.classList.contains('sidebar-collapsed'));
      break;
    case 'closeSidebar':
      if (!el.windowEl.classList.contains('sidebar-collapsed')) setSidebar(false);
      break;
    default: break;
  }
};

// Native drawer actions. The drawer only mirrors the list the page sent, so every action comes
// back here and the page stays the single owner of conversations and their dialogs.
window.__SSList = (payload) => {
  let request;
  try {
    request = JSON.parse(payload);
  } catch {
    return;
  }
  const find = (id) => app.sessions.find((conversation) => conversation.id === id) || null;
  switch (request.op) {
    case 'open': {
      const conversation = find(request.id);
      if (conversation) openSession(conversation);
      break;
    }
    case 'new': newSession(); break;
    case 'reload': {
      // Same as the page's own context-menu item: the Core reloads every idle conversation,
      // not only this one.
      send({ type: 'reload_session', key: request.id });
      toast('正在让空闲对话重新加载 agents、skills 与扩展…', 'info');
      break;
    }
    case 'delete': {
      const conversation = find(request.id);
      if (conversation) confirmDelete(conversation);
      break;
    }
    case 'rename': {
      const conversation = find(request.id);
      // renameConversation expects an open conversation (key + state), while a list item only
      // carries id and title. Handing it the list item made session.key undefined and Core
      // answered "缺少对话标识".
      if (conversation) {
        renameConversation({
          key: conversation.id,
          state: { sessionName: conversation.title || '' },
        });
      }
      break;
    }
    default: break;
  }
};

// The native settings screen owns appearance on the phone; every change lands here so the page
// repaints without a reload, and the top bar picks up the new colours.
window.__SSApplyAppearance = (json) => {
  try {
    adoptAppearance(JSON.parse(json));
    saveAppearance();
    applyAppearance();
    syncEnterKeyHint();
    if (typeof autoGrow === 'function') autoGrow();
    syncNativeHeader();
  } catch {
  }
};

/** Windows paths get backslashes so the interface can turn them into links. */
function windowsPath(dir) {
  return /^[A-Za-z]:[\\/]/.test(dir) ? dir.replace(/\//g, '\\') : dir;
}

/** "Pi 1.6.0", or empty when the agent has not reported yet. */
function agentLabel() {
  const agent = app.agent;
  if (!agent) return '';
  const rows = Array.isArray(agent.info) ? agent.info : [];
  const versionRow = rows.find((row) => /版本|version/i.test(row.label || ''));
  return [agent.name, versionRow ? versionRow.value : ''].filter(Boolean).join(' ');
}

/* ---- Model selection ---- */

const modelState = { open: false, provider: '常用', query: '', focus: 0, rows: [] };

/** The recent list is global (across conversations and devices): one change must be visible in every open panel. */
app.recentModels = app.recentModels || [];
app.compactionToasts = app.compactionToasts || {};

/** How long to wait after clicking refresh: Core waits up to 20s for Pi, plus some margin. */
let modelRefreshTimer = 0;

/** How many recents to show: older ones drop off the end. Kept in sync with RecentModelLimit in Core. */
const RECENT_LIMIT = 7;

function modelEntries() {
  const entries = app.models?.models || [];
  // Pi 1.9 给模型加了 rank：同 provider 内越小越靠前，用来把次等条目压下去（llama.cpp 的缓存副本、
  // preset 的 draft）。没给 rank 的一律按 0，所以旧版 Pi 与手写 models.json 的顺序不受影响。
  return entries.slice().sort((a, b) => (a.rank || 0) - (b.rank || 0));
}

function routeOf(entry) {
  const segments = String(entry.id || '').split('/');
  return segments.length > 1 ? segments[0] : '';
}

function modelName(entry) {
  const name = entry.name || entry.id || '';
  const cut = name.indexOf(' · ');
  return cut > 0 ? name.slice(0, cut) : name;
}

function formatContext(size) {
  if (!size) return '';
  if (size >= 100000) {
    return Math.round(size / 10000) + ' 万';
  }
  if (size >= 10000) {
    return Math.round(size / 1000) / 10 + ' 万';
  }
  return Math.round(size / 1000) + ' 千';
}

function modelMeta(entry) {
  const parts = [];
  // label 是 Pi 1.9 的短注记（preset / models-dir / hf cache / draft for <preset>），
  // 说明这个条目在列表里的身份，放在副行最前面。
  if (entry.label) parts.push(entry.label);
  const context = formatContext(entry.contextWindow);
  if (context) parts.push(context);
  if ((entry.input || []).includes('image')) parts.push('看图');
  if (entry.reasoning) parts.push('思考');
  return parts.join(' · ');
}

function modelPrice(entry) {
  const cost = entry.cost || {};
  const input = Number(cost.input || 0);
  const output = Number(cost.output || 0);
  if (!input && !output) return '';
  return '$' + input + ' / $' + output;
}

function agentCapabilities() {
  const agent = app.agent;
  const caps = (agent && agent.capabilities) || {};
  return {
    tools: caps.tools !== false,
    thinkingLevels: Boolean(caps.thinkingLevels),
    models: Boolean(caps.models),
    contextUsage: Boolean(caps.contextUsage),
    compaction: Boolean(caps.compaction),
    extensions: Boolean(caps.extensions),
    skills: Boolean(caps.skills),
    commands: Boolean(caps.commands),
    attachments: Boolean(caps.attachments),
  };
}

function selectedModel() {
  const session = current();
  if (session) return (session.state && session.state.model) || null;
  return app.newChat.model || (app.modelDefaults && app.modelDefaults.model) || null;
}

function currentModel() {
  return selectedModel() || modelEntries()[0] || null;
}

function renderModelPill() {
  const entries = modelEntries();
  if (entries.length < 2 || !agentCapabilities().models) {
    el.modelPill.hidden = true;
    closeModelPanel();
    return;
  }

  const model = currentModel();
  if (!model) {
    el.modelPill.hidden = true;
    return;
  }

  const route = routeOf(model);
  el.modelPill.hidden = false;
  el.modelPillRoute.hidden = !route;
  el.modelPillSlash.hidden = !route;
  el.modelPillRoute.textContent = route;
  el.modelPillText.textContent = modelName(model);
  el.modelPill.title = route ? route + '/' + model.id : String(model.id || '');
}

/**
 * Recently used models, newest first, at most 7. When the current model is not in the list
 * (new conversation inheriting the default, or just picked on another device) it is pinned
 * on top: the first glance must show which model is running. Entries deleted in Pi are
 * skipped, so no dead row is left behind.
 */
function recentModels(entries) {
  const recent = app.recentModels || [];
  const byKey = new Map();
  for (const entry of entries) {
    byKey.set((entry.provider || '') + '/' + entry.id, entry);
  }

  const rows = [];
  const seen = new Set();
  const chosen = selectedModel();
  const chosenKey = chosen ? (chosen.provider || '') + '/' + chosen.id : '';
  if (chosenKey && byKey.has(chosenKey)) {
    rows.push(byKey.get(chosenKey));
    seen.add(chosenKey);
  }

  for (const item of recent) {
    if (rows.length >= RECENT_LIMIT) break;
    const key = (item.provider || '') + '/' + (item.id || '');
    if (seen.has(key)) continue;
    const entry = byKey.get(key);
    if (!entry) continue;
    rows.push(entry);
    seen.add(key);
  }

  return rows;
}

function modelProviders(entries) {
  const counts = new Map();
  for (const entry of entries) {
    const provider = entry.provider || '其它';
    counts.set(provider, (counts.get(provider) || 0) + 1);
  }
  return [['常用', recentModels(entries).length], ...counts];
}

function visibleModels() {
  const entries = modelEntries();
  const query = modelState.query.trim().toLowerCase();
  if (query) {
    return entries.filter((entry) => {
      const hay = ((entry.provider || '') + ' ' + entry.id + ' ' + (entry.name || '') + ' ' +
        (entry.label || '')).toLowerCase();
      return hay.includes(query);
    });
  }
  if (modelState.provider === '常用') {
    const rows = recentModels(entries);
    return rows.length ? rows : entries;
  }
  return entries.filter((entry) => (entry.provider || '其它') === modelState.provider);
}

function buildModelRow(entry, index, selectedKey) {
  const row = document.createElement('button');
  row.className = 'model-row';
  row.type = 'button';
  const key = entry.provider + '/' + entry.id;
  if (key === selectedKey) row.classList.add('is-selected');
  if (index === modelState.focus) row.classList.add('is-focus');
  row.dataset.key = key;

  const text = document.createElement('span');
  text.className = 'model-row-text';
  const name = document.createElement('span');
  name.className = 'model-row-name';
  name.textContent = modelName(entry);
  const meta = document.createElement('span');
  meta.className = 'model-row-meta';
  const provider = modelState.provider === '常用' && !modelState.query
    ? (entry.provider || '') + ' · '
    : '';
  meta.textContent = provider + modelMeta(entry);
  text.appendChild(name);
  text.appendChild(meta);
  row.appendChild(text);

  const price = modelPrice(entry);
  if (price) {
    const tag = document.createElement('span');
    tag.className = 'model-row-price';
    tag.textContent = price;
    row.appendChild(tag);
  }

  if (key === selectedKey) {
    const check = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    check.setAttribute('class', 'model-row-check');
    check.setAttribute('viewBox', '0 0 24 24');
    check.setAttribute('aria-hidden', 'true');
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', 'M5 12.6 9.6 17.2 19 7.8');
    check.appendChild(path);
    row.appendChild(check);
  } else {
    const pad = document.createElement('span');
    pad.className = 'model-row-pad';
    row.appendChild(pad);
  }

  row.addEventListener('click', () => pickModel(entry));
  return row;
}

function renderModelPanel() {
  const entries = modelEntries();
  el.modelPanel.innerHTML = '';

  const search = document.createElement('div');
  search.className = 'model-search';
  search.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16.2 16.2 21 21"/></svg>';
  const input = document.createElement('input');
  input.type = 'search';
  input.id = 'modelSearchInput';
  input.placeholder = '搜索模型';
  input.setAttribute('aria-label', '搜索模型');
  input.value = modelState.query;
  input.addEventListener('input', () => {
    modelState.query = input.value;
    modelState.focus = 0;
    renderModelPanel();
    const again = document.getElementById('modelSearchInput');
    if (again) {
      again.focus();
      again.setSelectionRange(again.value.length, again.value.length);
    }
  });
  search.appendChild(input);
  el.modelPanel.appendChild(search);

  const body = document.createElement('div');
  body.className = 'model-body';

  if (!modelState.query) {
    const providers = document.createElement('div');
    providers.className = 'model-providers';
    for (const [name, count] of modelProviders(entries)) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'model-provider' + (name === modelState.provider ? ' is-active' : '');
      const label = document.createElement('span');
      label.textContent = name;
      const badge = document.createElement('span');
      badge.className = 'count';
      badge.textContent = String(count);
      button.appendChild(label);
      button.appendChild(badge);
      button.addEventListener('click', () => {
        modelState.provider = name;
        modelState.focus = 0;
        renderModelPanel();
      });
      providers.appendChild(button);
    }
    body.appendChild(providers);
  }

  const list = document.createElement('div');
  list.className = 'model-list';

  const session = current();
  const chosen = selectedModel();
  const selectedKey = chosen ? (chosen.provider || '') + '/' + chosen.id : '';

  const rows = visibleModels();
  modelState.rows = rows;

  if (!rows.length) {
    const empty = document.createElement('p');
    empty.className = 'model-empty';
    empty.textContent = '没有匹配的模型';
    list.appendChild(empty);
  } else {
    const recents = recentModels(entries);
    // Recents are ordered by last use; grouping by route would make that order unreadable.
    const grouped = modelState.provider !== '常用' || recents.length === 0;
    if (modelState.provider === '常用' && !modelState.query && recents.length === 0) {
      const hint = document.createElement('p');
      hint.className = 'model-hint';
      hint.textContent = '还没有常用记录，选过的模型会自动出现在这里。';
      list.appendChild(hint);
    }

    let lastRoute = null;
    rows.forEach((entry, index) => {
      const route = routeOf(entry);
      if (grouped && route && route !== lastRoute) {
        const head = document.createElement('div');
        head.className = 'model-group';
        head.textContent = route;
        list.appendChild(head);
      }
      lastRoute = route;
      list.appendChild(buildModelRow(entry, index, selectedKey));
    });
  }

  body.appendChild(list);
  el.modelPanel.appendChild(body);

  const foot = document.createElement('div');
  foot.className = 'model-foot';
  const keys = document.createElement('span');
  keys.textContent = '↑↓ 移动 · Enter 选中 · Esc 关闭';

  // The cache expires, but what people usually care about is "I just changed the config", so there is an explicit refresh.
  const refresh = document.createElement('button');
  refresh.type = 'button';
  refresh.className = 'model-refresh';
  refresh.textContent = '刷新';
  refresh.title = '重新向 Pi 取一次模型列表';
  refresh.addEventListener('click', (event) => {
    event.stopPropagation();
    const session = current();
    if (!session) return;
    refresh.disabled = true;
    refresh.textContent = '正在刷新…';
    send({ type: 'list_models', key: session.key, force: true });

    // Once the command is sent nothing waits on it: Core replies when Pi does not answer, but
    // a dropped connection returns nothing at all. Time out and re-enable the button instead
    // of leaving the panel on "refreshing...".
    clearTimeout(modelRefreshTimer);
    modelRefreshTimer = setTimeout(() => {
      if (!modelState.open) return;
      toast('模型清单还没回来，等这一轮结束再点刷新。', 'info');
      renderModelPanel();
    }, 25000);
  });

  const count = document.createElement('span');
  count.textContent = rows.length + ' 个模型';
  foot.appendChild(keys);
  if (session) foot.appendChild(refresh);
  foot.appendChild(count);
  el.modelPanel.appendChild(foot);
}

function pickModel(entry) {
  const session = current();

  // Move it to the top of recents locally: the panel reopens with the new order right away, without a round trip to Core.
  const key = (entry.provider || '') + '/' + entry.id;
  const rest = (app.recentModels || []).filter((item) => (item.provider || '') + '/' + item.id !== key);
  app.recentModels = [{ provider: entry.provider, id: entry.id }, ...rest].slice(0, RECENT_LIMIT);

  if (!session) {
    app.newChat.model = { provider: entry.provider || '', id: entry.id, name: entry.name || entry.id };
    closeModelPanel();
    renderHeader();
    return;
  }

  send({ type: 'set_model', key: session.key, provider: entry.provider, modelId: entry.id });
  closeModelPanel();
}

/* ---- Git branch: read-only display ----
 * Data comes from Core git_status (rev-parse / status --porcelain=v2 / for-each-ref).
 * Nothing here writes the repository: switching or creating branches is out of scope.
 * ------------------------------------------------------------------ */

const gitState = { open: false, snapshot: null };

function sinceText(seconds) {
  if (!seconds) return '';
  const diff = Math.max(0, Math.round(Date.now() / 1000 - Number(seconds)));
  if (diff < 60) return '刚刚';
  if (diff < 3600) return Math.round(diff / 60) + ' 分钟前';
  if (diff < 86400) return Math.round(diff / 3600) + ' 小时前';
  if (diff < 86400 * 30) return Math.round(diff / 86400) + ' 天前';
  return Math.round(diff / 86400 / 30) + ' 个月前';
}

function changeMark(flag) {
  switch (flag) {
    case 'new':
    case 'A': return { letter: 'A', cls: 'new' };
    case 'D': return { letter: 'D', cls: 'del' };
    case 'R': return { letter: 'R', cls: 'move' };
    case 'C': return { letter: 'C', cls: 'move' };
    case 'U': return { letter: 'U', cls: 'conflict' };
    default: return { letter: 'M', cls: 'edit' };
  }
}

function shortPath(path) {
  const parts = String(path).split(/[\\/]/);
  if (parts.length <= 3) return path;
  return parts.slice(0, 2).join('/') + '/…/' + parts[parts.length - 1];
}

function renderBranchPill() {
  const session = current();
  const git = session && session.git;
  if (!session || !git || !git.repo || !git.branch) {
    el.branchPill.hidden = true;
    closeGitPanel();
    return;
  }

  el.branchPill.hidden = false;
  el.branchPillText.textContent = git.branch;

  const changes = Array.isArray(git.files) ? git.files.length : 0;
  el.branchPillCount.hidden = changes === 0;
  el.branchPillCount.textContent = String(changes);

  const ahead = Number(git.ahead) || 0;
  const behind = Number(git.behind) || 0;
  el.branchPillAb.hidden = ahead === 0 && behind === 0;
  el.branchPillAb.textContent = (ahead ? '↑' + ahead : '') + (behind ? '↓' + behind : '');

  el.branchPill.title = [
    git.detached ? '分离头指针' : git.branch,
    changes ? changes + ' 处改动' : '没有改动',
    ahead ? '领先 ' + ahead : '',
    behind ? '落后 ' + behind : '',
  ].filter(Boolean).join(' · ');

  // Measure after this frame lays out: the width changes with the name, so measuring synchronously reads the old size.
  fitPills();
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(fitPills);
}

/**
 * When space runs out, the directory gives way first, then the branch. The directory is
 * visible in the sidebar and the breadcrumb; the branch exists only here.
 */
/**
 * Only the branch name shrinks: the model name and thinking level keep their content.
 * When the branch name would get an ellipsis it gets a floor (a few characters); below
 * that only the icon and the change count remain.
 */
function fitPills() {
  if (!el.pills) return;
  const cut = (node) => Boolean(node) && node.scrollWidth > node.clientWidth + 1;
  el.pills.classList.toggle('floors', cut(el.branchPillText));
}

function closeGitPanel() {
  if (!gitState.open) return;
  gitState.open = false;
  el.gitPanel.hidden = true;
  el.branchPill.setAttribute('aria-expanded', 'false');
}

function placeGitPanel() {
  const rect = el.branchPill.getBoundingClientRect();
  el.gitPanel.style.left = Math.max(8, Math.min(rect.left, window.innerWidth - 316)) + 'px';
  el.gitPanel.style.bottom = Math.round(window.innerHeight - rect.top + 10) + 'px';
}

function makeGitSep(text) {
  const sep = document.createElement('div');
  sep.className = 'git-sep';
  sep.textContent = text;
  return sep;
}

function renderGitPanel() {
  const git = gitState.snapshot;
  el.gitPanel.innerHTML = '';
  if (!git || !git.repo) return;

  const head = document.createElement('div');
  head.className = 'git-head';
  head.textContent = git.detached ? '分离头指针' : '当前分支';
  el.gitPanel.appendChild(head);

  const current = document.createElement('div');
  current.className = 'git-row is-current';
  current.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.4 8.2 6.4 11 12.4 5"/></svg>';
  const name = document.createElement('span');
  name.className = 'git-name';
  name.textContent = git.branch || '(未知)';
  name.title = git.branch || '';
  current.appendChild(name);
  const ahead = Number(git.ahead) || 0;
  const behind = Number(git.behind) || 0;
  if (ahead || behind) {
    const ab = document.createElement('span');
    ab.className = 'git-meta';
    ab.textContent = (ahead ? '↑' + ahead : '') + (behind ? '↓' + behind : '');
    current.appendChild(ab);
  }
  el.gitPanel.appendChild(current);

  const others = (git.branches || []).filter((item) => !item.current);
  if (others.length) {
    el.gitPanel.appendChild(makeGitSep('本地分支'));
    others.slice(0, 8).forEach((item) => {
      const row = document.createElement('div');
      row.className = 'git-row';
      row.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="4.6" cy="3.4" r="1.6"/><circle cx="4.6" cy="12.6" r="1.6"/><circle cx="11.4" cy="6.4" r="1.6"/><path d="M4.6 5v6M11.4 8V5.4c0-1.1-.9-2-2-2H6.2"/></svg>';
      const label = document.createElement('span');
      label.className = 'git-name';
      label.textContent = item.name;
      label.title = item.name;
      row.appendChild(label);
      const since = document.createElement('span');
      since.className = 'git-meta';
      since.textContent = sinceText(item.at);
      row.appendChild(since);
      el.gitPanel.appendChild(row);
    });
  }

  const files = Array.isArray(git.files) ? git.files : [];
  el.gitPanel.appendChild(makeGitSep(files.length ? files.length + ' 处改动' : '没有改动'));
  if (files.length) {
    files.slice(0, 12).forEach((file) => {
      const row = document.createElement('div');
      row.className = 'git-file';
      const mark = changeMark(file.flag);
      const letter = document.createElement('span');
      letter.className = 'git-flag ' + mark.cls;
      letter.textContent = mark.letter;
      const path = document.createElement('span');
      path.className = 'git-path';
      path.textContent = shortPath(file.path);
      path.title = file.path;
      row.appendChild(letter);
      row.appendChild(path);
      el.gitPanel.appendChild(row);
    });
    if (files.length > 12) {
      const more = document.createElement('div');
      more.className = 'git-note';
      more.textContent = '还有 ' + (files.length - 12) + ' 个文件没列出来，看 git status。';
      el.gitPanel.appendChild(more);
    }
  }

}

let gitAsked = { key: '', at: 0 };

function requestGitStatus(force) {
  const session = current();
  if (!session || !session.cwd) return;
  // Ask at most once per conversation per 20s; opening the panel forces a refresh (a commit may have happened in a terminal).
  if (!force && gitAsked.key === session.key && Date.now() - gitAsked.at < 20000) return;
  gitAsked = { key: session.key, at: Date.now() };
  send({ type: 'git_status', key: session.key });
}

function toggleGitPanel() {
  if (gitState.open) {
    closeGitPanel();
    return;
  }
  const session = current();
  const git = session && session.git;
  if (!git || !git.repo) return;

  gitState.snapshot = git;
  gitState.open = true;
  renderGitPanel();
  if (el.gitPanel.parentElement !== document.body) document.body.appendChild(el.gitPanel);
  el.gitPanel.hidden = false;
  el.branchPill.setAttribute('aria-expanded', 'true');
  placeGitPanel();
  // Opening it also refreshes once: a commit may have happened in a terminal just now.
  requestGitStatus(true);
}

el.branchPill.addEventListener('click', (event) => {
  event.stopPropagation();
  toggleGitPanel();
});

document.addEventListener('click', (event) => {
  if (!gitState.open) return;
  if (el.gitPanel.contains(event.target)) return;
  closeGitPanel();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && gitState.open) closeGitPanel();
}, true);

window.addEventListener('resize', () => {
  if (gitState.open) placeGitPanel();
  fitPills();
});

if (typeof ResizeObserver === 'function' && el.pills) {
  new ResizeObserver(() => fitPills()).observe(el.pills);
}

/* Attached to body with fixed positioning, so the composer clipping and stacking order cannot swallow it. */
function placeModelPanel() {
  const rect = el.modelPill.getBoundingClientRect();
  el.modelPanel.style.left = Math.max(8, rect.left) + 'px';
  el.modelPanel.style.bottom = Math.round(window.innerHeight - rect.top + 10) + 'px';
}

function openModelPanel() {
  if (!modelEntries().length) return;
  modelState.open = true;
  modelState.focus = 0;
  modelState.query = '';
  modelState.provider = '常用';
  if (el.modelPanel.parentElement !== document.body) {
    document.body.appendChild(el.modelPanel);
  }
  el.modelPanel.hidden = false;
  el.modelPill.setAttribute('aria-expanded', 'true');
  placeModelPanel();
  renderModelPanel();
  const input = document.getElementById('modelSearchInput');
  if (input) input.focus();
}

function closeModelPanel() {
  if (!modelState.open) return;
  modelState.open = false;
  modelState.query = '';
  el.modelPanel.hidden = true;
  el.modelPill.setAttribute('aria-expanded', 'false');
}

function moveModelFocus(delta) {
  const rows = modelState.rows || [];
  if (!rows.length) return;
  modelState.focus = (modelState.focus + delta + rows.length) % rows.length;
  renderModelPanel();
}

function modelLabel(entry) {
  const name = entry.name || entry.id;
  const segments = String(entry.id || '').split('/');
  if (segments.length < 2) {
    return name;
  }

  const route = segments[0];
  return name.toLowerCase().includes(route.toLowerCase()) ? name : name + ' · ' + route;
}

function contextNumbers(usage) {
  const percent = Number(usage.percent).toFixed(1).replace(/\.0$/, '');
  const used = (usage.tokens / 1000).toFixed(0);
  const total = Math.round(usage.contextWindow / 1000);
  return { percent, used, total, text: percent + '% · ' + used + 'k/' + total + 'k' };
}

/* Ring circumference: the radius 7.4 lives on the circle in index.html; keep the two in sync. */
const CTX_RING_LENGTH = 2 * Math.PI * 7.4;

function renderContext() {
  const session = current();
  const usage = session && session.stats && session.stats.contextUsage;
  if (!usage || usage.percent == null) {
    el.ctxUsage.hidden = true;
    el.ctxUsage.textContent = '';
    el.ctxUsage.removeAttribute('title');
    if (el.ctxRing) el.ctxRing.hidden = true;
    return;
  }

  const numbers = contextNumbers(usage);
  el.ctxUsage.hidden = false;
  el.ctxUsage.textContent = numbers.text;
  el.ctxUsage.title = '上下文用量';

  if (!el.ctxRing || !el.ctxRingFill) return;
  const fraction = Math.min(1, Math.max(0, Number(usage.percent) / 100));
  el.ctxRingFill.style.strokeDasharray = CTX_RING_LENGTH.toFixed(2);
  el.ctxRingFill.style.strokeDashoffset = (CTX_RING_LENGTH * (1 - fraction)).toFixed(2);
  el.ctxRing.dataset.level = Number(usage.percent) >= 85 ? 'high' : 'normal';
  el.ctxRing.hidden = false;
  el.ctxRing.title = '上下文已用 ' + numbers.text;
  el.ctxRing.setAttribute('aria-label', '上下文已用 ' + numbers.text);
}

/*
 * When the conversation last showed any sign of life. Stuck inside a tool, Pi sends neither
 * agent_end nor an exit, so the UI stays on "working" with only the seconds climbing: it
 * looks busy while nothing has been output for a long time.
 */
const QUIET_AFTER_MS = 3 * 60 * 1000;   // 3 分钟没动静：说一句「没动静」
const STUCK_AFTER_MS = 10 * 60 * 1000;  // 10 分钟没动静：明说可能卡住了

function touchSession(key) {
  app.lastEventAt.set(key, Date.now());
}

function quietFor(session) {
  const since = session && app.lastEventAt.get(session.key);
  return since ? Date.now() - since : 0;
}
let workTicker = null;
let workStartedAt = 0;

function stopWorkTicker() {
  if (workTicker) {
    window.clearInterval(workTicker);
    workTicker = null;
  }
  workStartedAt = 0;
}

function turnStartedAt(session) {
  if (!session) return 0;
  for (let index = session.items.length - 1; index >= 0; index -= 1) {
    const item = session.items[index];
    if (item.kind === 'user' && item.ts > 0) return item.ts;
  }
  return 0;
}

function paintWorkHint() {
  const session = current();
  // Stop already pressed: Pi has to finish the current step (possibly a long command) before
  // it winds down, so stop counting seconds here. Otherwise it looks like stop did nothing.
  if (session && stopPending && stopPending.key === session.key) {
    el.hint.textContent = '正在停止 · 等 Pi 收尾';
    return;
  }

  const started = turnStartedAt(session) || workStartedAt;
  if (!started) return;
  // Same conversion as the work panel row: a long run reads "8h 30m", not "30620s".
  const spent = formatSpent(Date.now() - started) || '不到 1 秒';

  // When Pi says nothing, do not pretend to work: "working 8h" alone cannot tell running from stuck.
  const quiet = quietFor(session);
  if (quiet >= QUIET_AFTER_MS) {
    const idle = formatSpent(quiet);
    const tail = quiet >= STUCK_AFTER_MS ? '，可能卡住了' : '';
    el.hint.textContent = '工作 ' + spent + ' · ' + idle + '没动静' + tail;
    return;
  }

  el.hint.textContent = '工作 ' + spent + ' · Enter 排队';

  const head = document.querySelector('.work-head[data-since]');
  if (head) {
    const title = head.querySelector('.work-title');
    if (title) {
      title.textContent = workLabel(Date.now() - Number(head.dataset.since), Number(head.dataset.steps), true);
    }
  }
}

function startWorkTicker() {
  if (workTicker) return;
  workStartedAt = Date.now();
  paintWorkHint();
  workTicker = window.setInterval(paintWorkHint, 1000);
}

function updateSendReady() {
  const session = current();
  const streaming = Boolean(session && session.streaming);
  el.sendBtn.classList.toggle('ready', !streaming && el.input.value.trim().length > 0);
}

function renderComposerState() {
  const session = current();
  const streaming = Boolean(session && session.streaming);
  el.sendBtn.innerHTML = streaming
    ? '<span class="send-stop-mark"></span>'
    : '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 13V3.4"/><path d="M4.2 7.2 8 3.4l3.8 3.8"/></svg>';
  el.sendBtn.title = streaming ? '停止' : '发送';
  el.sendBtn.classList.toggle('stop', streaming);
  updateSendReady();
  syncNativeHeader();
  if (streaming) {
    startWorkTicker();
  } else {
    stopWorkTicker();
    el.hint.textContent = '';
  }
}

function renderAttachments() {
  el.attachments.innerHTML = '';
  el.attachments.hidden = app.attachments.length === 0;
  app.attachments.forEach((attachment, index) => {
    const isFile = attachment.kind === 'file';
    const chip = document.createElement('div');
    chip.className = 'attachment' + (isFile ? ' attachment-file' : ' is-image');
    chip.setAttribute('role', 'button');
    chip.tabIndex = 0;

    if (isFile) {
      // No thumbnail for a file; a page glyph says "document" in the same vocabulary as the file panel.
      chip.appendChild(fileGlyph('attachment-icon'));
    } else {
      const img = document.createElement('img');
      img.src = attachment.dataUrl;
      img.alt = '';
      chip.appendChild(img);
    }

    const label = document.createElement('span');
    label.className = 'attachment-name';
    label.textContent = attachment.name || 'image';
    // Pi receives the path, not the chip, so the tooltip carries what will actually be read.
    label.title = attachment.path || attachment.name || 'image';
    const remove = document.createElement('button');
    remove.className = 'attachment-remove';
    remove.type = 'button';
    remove.title = isFile ? '移除这个文件' : '移除这张图';
    remove.setAttribute('aria-label', isFile ? '移除这个文件' : '移除这张图');
    remove.innerHTML = '<svg viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>';
    remove.addEventListener('click', (event) => {
      event.stopPropagation();
      app.attachments.splice(index, 1);
      renderAttachments();
    });
    chip.appendChild(label);
    chip.appendChild(remove);

    const activate = () => {
      if (isFile) {
        if (attachment.path) showPathMenuFor(chip, attachment.path);
        else previewInlineFile(attachment);
      } else {
        openImageZoom(attachment.dataUrl);
      }
    };
    chip.addEventListener('click', (event) => {
      if (event.target.closest('.attachment-remove')) return;
      event.stopPropagation();
      activate();
    });
    chip.addEventListener('keydown', (event) => {
      if (event.target !== chip) return;
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      activate();
    });
    el.attachments.appendChild(chip);
  });
}

function renderExtStatus() {
  el.extStatus.innerHTML = '';
  for (const [, text] of app.extStatus) {
    const clean = text.trim();
    if (!clean) continue;
    const chip = document.createElement('span');
    chip.textContent = clean;
    el.extStatus.appendChild(chip);
  }

  const lines = [];
  for (const [, widget] of app.widgets) {
    for (const line of widget) {
      const clean = stripAnsi(line).trim();
      if (clean) lines.push(clean);
    }
  }
  el.widgetStrip.textContent = lines.join('\n');
  el.widgetStrip.hidden = lines.length === 0;
}

function showWorkspace(hasSession) {
  // While a settings / skills / extensions page occupies the right side, the conversation flow must not scroll the thread back.
  if (app.view !== 'chat') return;
  el.thread.hidden = !hasSession;
  el.empty.hidden = hasSession;
  el.content.classList.toggle('is-empty', !hasSession);
}

/* ---- Conversation flow ---- */

function rememberConversation(key) {
  try {
    if (key) localStorage.setItem('sevenstation.lastConversation', key);
    else localStorage.removeItem('sevenstation.lastConversation');
  } catch {
  }
}

// Each client keeps its own last conversation in localStorage: desktop and phone must not
// pull each other around. Runs once, after the first list arrives.
function restoreLastConversation() {
  if (app.restoredConversation) return;
  app.restoredConversation = true;
  if (app.currentKey) return;
  let last = null;
  try {
    last = localStorage.getItem('sevenstation.lastConversation');
  } catch {
  }
  if (!last) return;
  const conversation = app.sessions.find((item) => item.id === last);
  if (conversation) openSession(conversation);
}

function openSession(conversation) {
  if (!conversation || !conversation.id) return;
  resetNewChat();
  rememberConversation(conversation.id);
  switchView('chat');
  if (isNarrow()) setSidebar(false);
  rememberDraft();
  const known = app.byKey.get(conversation.id);
  if (known) {
    app.currentKey = conversation.id;
    if (!app.models) send({ type: 'list_models', key: conversation.id });
    restoreDraft(conversation.id);
    app.activeCwd = conversation.cwd || '';
    showWorkspace(true);
    renderThread();
    renderHeader();
    requestGitStatus();
    renderComposerState();
    renderSessionList();
    syncCompactionToasts();
    return;
  }

  // History is read straight from the Core database; no Pi process is started for it, so old conversations open instantly.
  setOverlay('正在打开对话…');
  send({ type: 'open_conversation', id: conversation.id });
  app.pendingCwd = conversation.cwd || '';
}

function newSession() {
  switchView('chat');
  closeModal();
  if (isNarrow()) setSidebar(false);
  rememberDraft();
  resetNewChat();
  app.currentKey = null;
  showWorkspace(false);
  renderHeader();
  renderComposerState();
  renderSessionList();
  send({ type: 'list_models' });
  el.input.focus();
}

/**
 * Pick a directory: in the desktop shell the system dialog handles it; in a browser that
 * path does not exist, so fall back to the directory tree inside the page.
 */
async function pickFolder(initial, onPick) {
  if (shell) {
    try {
      const picked = await shell.invoke('pick_folder', { initial: initial || '' });
      onPick(picked || '');
      return;
    } catch (error) {
      console.warn('系统的选目录窗口没打开，改用这里的目录树', error);
    }
  }

  openDirPicker(initial, onPick);
}

/**
 * Workspace directory picker: the list comes from Core (browse_dir), so it works in a
 * browser too and does not depend on the desktop shell native dialog.
 */
function openDirPicker(startPath, onPick) {
  closeModal();
  app.dirPicker = { onPick, path: startPath || '' };

  const card = document.createElement('div');
  card.className = 'modal dir-picker';

  const title = document.createElement('h3');
  title.textContent = '选一个目录当工作区';
  card.appendChild(title);

  const where = document.createElement('div');
  where.className = 'dir-where';
  card.appendChild(where);

  const list = document.createElement('div');
  list.className = 'dir-list';
  card.appendChild(list);

  const actions = document.createElement('div');
  actions.className = 'modal-actions';

  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', () => {
    app.dirPicker = null;
    closeModal();
  });

  const use = document.createElement('button');
  use.className = 'primary-btn';
  use.textContent = '就用这个目录';
  use.addEventListener('click', () => {
    const chosen = app.dirPicker && app.dirPicker.path;
    const callback = app.dirPicker && app.dirPicker.onPick;
    app.dirPicker = null;
    closeModal();
    if (chosen && callback) callback(chosen);
  });

  actions.appendChild(cancel);
  actions.appendChild(use);
  card.appendChild(actions);
  el.modal.appendChild(card);
  el.modal.hidden = false;

  app.dirPicker.where = where;
  app.dirPicker.list = list;
  app.dirPicker.use = use;
  renderDirListing({ path: '', parent: null, drives: [], dirs: [], error: '', pending: true });
  send({ type: 'browse_dir', path: startPath || '' });
}

function renderDirListing(payload) {
  const picker = app.dirPicker;
  if (!picker) return;

  picker.path = payload.path || '';
  picker.where.textContent = picker.path || '这台机器上的盘符';
  picker.use.disabled = !picker.path;

  const list = picker.list;
  list.innerHTML = '';

  if (payload.error) {
    const note = document.createElement('div');
    note.className = 'dir-empty';
    note.textContent = payload.error;
    list.appendChild(note);
    return;
  }

  if (payload.pending) {
    const note = document.createElement('div');
    note.className = 'dir-empty';
    note.textContent = '正在读目录…';
    list.appendChild(note);
    return;
  }

  if (payload.parent) {
    const up = document.createElement('button');
    up.className = 'dir-row dir-up';
    up.textContent = '上一级';
    up.addEventListener('click', () => {
      send({ type: 'browse_dir', path: payload.parent });
    });
    list.appendChild(up);
  }

  const entries = picker.path ? payload.dirs || [] : payload.drives || [];
  if (!entries.length) {
    const note = document.createElement('div');
    note.className = 'dir-empty';
    note.textContent = picker.path ? '这个目录下面没有子目录' : '没有可用的盘符';
    list.appendChild(note);
    return;
  }

  entries.forEach((entry) => {
    const row = document.createElement('button');
    row.className = 'dir-row';
    row.title = entry.path;
    row.textContent = entry.name;
    row.addEventListener('click', () => {
      send({ type: 'browse_dir', path: entry.path });
    });
    list.appendChild(row);
  });
}

/* ---- Restoring sessions ---- */

/**
 * Pull old sessions back from Pi: grouped by workspace on the left, and on the right a
 * look at what the session was about before restoring. magpie hands over the whole
 * `pi --session <id>` command; paste it into that column and Core parses it.
 */
function openRestoreDialog() {
  app.restore = {
    source: 'pi',
    items: null,
    loading: true,
    filter: '',
    selectedId: null,
    command: '',
    commandBusy: false,
    commandResult: null,
    commandError: '',
    restoring: false,
    progress: null,
    progressVisible: false,
    progressTimer: 0,
  };

  const card = document.createElement('div');
  card.className = 'modal is-restore';
  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;

  send({ type: 'list_restore_candidates' });
  renderRestoreDialog();
}

function renderRestoreDialog() {
  const state = app.restore;
  const card = el.modal.querySelector('.is-restore');
  if (!state || !card) return;

  card.innerHTML = '';

  const head = document.createElement('div');
  head.className = 'restore-head';
  const title = document.createElement('h3');
  title.textContent = '恢复会话';
  head.appendChild(title);

  const sources = document.createElement('div');
  sources.className = 'restore-sources';

  const piChip = document.createElement('button');
  piChip.className = 'chip' + (state.source === 'pi' ? ' is-on' : '');
  piChip.textContent = state.items ? 'Pi · ' + state.items.length + ' 段' : 'Pi';
  piChip.addEventListener('click', () => {
    if (state.source === 'pi') return;
    state.source = 'pi';
    renderRestoreDialog();
  });
  sources.appendChild(piChip);

  const magpieChip = document.createElement('button');
  magpieChip.className = 'chip' + (state.source === 'magpie' ? ' is-on' : '');
  magpieChip.textContent = 'magpie 命令';
  magpieChip.addEventListener('click', () => {
    if (state.source === 'magpie') return;
    state.source = 'magpie';
    renderRestoreDialog();
  });
  sources.appendChild(magpieChip);
  head.appendChild(sources);
  card.appendChild(head);

  if (state.source === 'pi') {
    card.appendChild(makeRestoreSearch(state));
  } else {
    card.appendChild(makeRestoreCommandBar(state));
  }

  const body = document.createElement('div');
  body.className = 'restore-body' + (state.source === 'magpie' ? ' is-single' : '');

  if (state.source === 'pi') {
    body.appendChild(makeRestoreList(state));
  }

  const preview = document.createElement('div');
  preview.className = 'restore-preview';
  body.appendChild(preview);
  card.appendChild(body);

  renderRestorePreview(state, preview);
  if (state.restoring && state.progressVisible) {
    card.appendChild(makeRestoreProgress(state));
  }
  card.appendChild(makeRestoreFoot(state));
}

function makeRestoreSearch(state) {
  const row = document.createElement('div');
  row.className = 'restore-search';

  const mag = document.createElement('span');
  mag.className = 'mag';
  mag.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="7.2" cy="7.2" r="4.2"/><path d="m10.4 10.4 3 3"/></svg>';
  row.appendChild(mag);

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = '搜标题或工作区';
  input.value = state.filter;
  row.appendChild(input);

  // While typing, redraw the list only, never the input: otherwise the caret jumps to the start on every keystroke.
  input.addEventListener('input', () => {
    state.filter = input.value;
    const list = el.modal.querySelector('.restore-list');
    const preview = el.modal.querySelector('.restore-preview');
    if (!list || !preview) return;
    const fresh = makeRestoreList(state);
    list.replaceWith(fresh);
    renderRestorePreview(state, preview);
    const foot = el.modal.querySelector('.restore-count');
    if (foot) foot.textContent = restoreCountText(state);
    const btn = el.modal.querySelector('.restore-buttons .primary-btn');
    if (btn) btn.disabled = !currentRestoreTarget(state);
  });

  return row;
}

function makeRestoreCommandBar(state) {
  const wrap = document.createElement('div');
  wrap.className = 'restore-command';

  const box = document.createElement('textarea');
  box.className = 'restore-command-input';
  box.rows = 2;
  box.spellcheck = false;
  box.placeholder = "Set-Location -LiteralPath 'E:\\Dev\\Android'; pi --session 01a1ed4e-…";
  box.value = state.command;
  box.addEventListener('input', () => {
    state.command = box.value;
    state.commandResult = null;
    state.commandError = '';
  });
  wrap.appendChild(box);

  const actions = document.createElement('div');
  actions.className = 'restore-command-actions';

  const hint = document.createElement('span');
  hint.className = 'restore-hint' + (state.commandError ? ' is-bad' : '');
  hint.textContent = state.commandError || (state.commandResult?.item ? '' : '粘贴 magpie 的命令');
  actions.appendChild(hint);

  const pick = document.createElement('button');
  pick.className = 'ghost-btn small';
  pick.textContent = state.commandBusy ? '正在找…' : '找这段会话';
  pick.disabled = state.commandBusy;
  pick.addEventListener('click', () => {
    const command = state.command.trim();
    if (!command) {
      state.commandError = '先粘贴命令';
      renderRestoreDialog();
      return;
    }

    state.commandBusy = true;
    state.commandError = '';
    renderRestoreDialog();
    send({ type: 'resolve_resume_command', command });
  });
  actions.appendChild(pick);

  wrap.appendChild(actions);
  return wrap;
}

function makeRestoreList(state) {
  const list = document.createElement('div');
  list.className = 'restore-list';

  const notice = document.createElement('div');
  notice.className = 'restore-empty';
  if (state.loading) {
    notice.textContent = '正在读 Pi 那边的会话…';
    list.appendChild(notice);
    return list;
  }

  const items = filterRestoreItems(state);
  if (!items.length) {
    notice.textContent = state.filter ? '没有匹配的会话，换个词试试' : 'Pi 那边还没有会话记录';
    list.appendChild(notice);
    return list;
  }

  if (!state.selectedId || !items.some((item) => item.id === state.selectedId)) {
    const first = items.find((item) => !item.imported) || items[0];
    state.selectedId = first.id;
  }

  let currentGroup = null;
  for (const item of items) {
    const group = workspaceName(item.cwd);
    if (group !== currentGroup) {
      currentGroup = group;
      const head = document.createElement('div');
      head.className = 'restore-group';
      head.textContent = group;
      const path = document.createElement('span');
      path.textContent = ' · ' + (item.cwd || '（没记工作区）');
      head.appendChild(path);
      list.appendChild(head);
    }

    const row = document.createElement('button');
    row.className = 'restore-row';
    row.classList.toggle('is-selected', item.id === state.selectedId);
    row.classList.toggle('is-imported', Boolean(item.imported));

    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = item.title || '（空会话）';
    row.appendChild(name);

    const when = document.createElement('span');
    when.className = 'when';
    when.textContent = shortWhen(item.startedAt);
    row.appendChild(when);

    if (item.imported) {
      const badge = document.createElement('span');
      badge.className = 'badge';
      badge.textContent = '已恢复';
      row.appendChild(badge);
    }

    row.addEventListener('click', () => {
      state.selectedId = item.id;
      renderRestoreDialog();
    });
    list.appendChild(row);
  }

  return list;
}

function currentRestoreTarget(state) {
  if (state.source === 'magpie') {
    return state.commandResult && state.commandResult.item;
  }

  return filterRestoreItems(state).find((item) => item.id === state.selectedId) || null;
}

function filterRestoreItems(state) {
  const items = state.items || [];
  const needle = state.filter.trim().toLowerCase();
  if (!needle) return items;

  return items.filter((item) =>
    String(item.title || '').toLowerCase().includes(needle) ||
    String(item.cwd || '').toLowerCase().includes(needle) ||
    workspaceName(item.cwd).toLowerCase().includes(needle));
}

function renderRestorePreview(state, preview) {
  preview.innerHTML = '';
  const item = currentRestoreTarget(state);

  if (!item) {
    const hint = document.createElement('div');
    hint.className = 'restore-empty';
    hint.textContent = state.source === 'magpie' ? '粘贴命令后在这里预览' : '挑一段看看';
    preview.appendChild(hint);
    return;
  }

  const title = document.createElement('p');
  title.className = 'preview-title';
  title.textContent = item.title || '（空会话）';
  preview.appendChild(title);

  const facts = document.createElement('div');
  facts.className = 'preview-facts';
  for (const text of [
    item.messageCount + ' 条消息',
    formatBytes(item.sizeBytes),
    shortDate(item.startedAt),
    item.model || '',
  ]) {
    if (!text) continue;
    const part = document.createElement('span');
    part.textContent = text;
    facts.appendChild(part);
  }
  preview.appendChild(facts);

  const cwd = document.createElement('div');
  cwd.className = 'preview-cwd';
  cwd.textContent = item.cwd || '没记工作区';
  preview.appendChild(cwd);

  if (item.lastMessage) {
    const quote = document.createElement('p');
    quote.className = 'preview-quote';
    const who = document.createElement('span');
    who.className = 'who';
    who.textContent = '最近一条回复';
    quote.appendChild(who);
    quote.appendChild(document.createTextNode(item.lastMessage));
    preview.appendChild(quote);
  }

  if (item.imported) {
    const done = document.createElement('div');
    done.className = 'preview-done';
    done.textContent = '已在对话库里，恢复会打开原来那段';
    preview.appendChild(done);
  }
}

/**
 * Restore progress: large files report by bytes, database writes by row count. It only
 * appears after 250ms, so a fast restore does not flash a bar.
 */
function makeRestoreProgress(state) {
  const card = document.createElement('div');
  card.className = 'restore-progress';

  const line = document.createElement('div');
  line.className = 'line';
  const label = document.createElement('span');
  label.className = 'label';
  line.appendChild(label);
  const meta = document.createElement('span');
  meta.className = 'meta';
  line.appendChild(meta);
  card.appendChild(line);

  const bar = document.createElement('div');
  bar.className = 'bar';
  const fill = document.createElement('i');
  bar.appendChild(fill);
  card.appendChild(bar);

  const sub = document.createElement('div');
  sub.className = 'sub';
  card.appendChild(sub);

  applyRestoreProgress(card, state);
  return card;
}

function updateRestoreProgress(state) {
  const card = el.modal.querySelector('.restore-progress');
  if (!card) return;
  applyRestoreProgress(card, state);
}

function applyRestoreProgress(card, state) {
  const progress = state.progress || { stage: 'read', done: 0, total: 0, messages: 0 };
  const reading = progress.stage === 'read';
  const ratio = progress.total > 0 ? Math.min(1, progress.done / progress.total) : 0;

  card.querySelector('.label').textContent = reading ? '正在读会话' : '正在写入对话库';
  card.querySelector('.meta').textContent = reading
    ? formatBytes(progress.done) + ' / ' + formatBytes(progress.total)
    : progress.done + ' 条';
  card.querySelector('.bar i').style.width = Math.round((reading ? ratio : 1) * 100) + '%';
  card.querySelector('.sub').textContent = reading
    ? '已收 ' + (progress.messages || 0) + ' 条消息'
    : '';
}

function beginRestore(state) {
  state.restoring = true;
  state.progress = null;
  state.progressVisible = false;
  clearTimeout(state.progressTimer);
  state.progressTimer = setTimeout(() => {
    if (!app.restore || !app.restore.restoring) return;
    app.restore.progressVisible = true;
    renderRestoreDialog();
  }, 250);
}

function endRestore(state) {
  clearTimeout(state.progressTimer);
  state.progressTimer = 0;
  state.restoring = false;
  state.progressVisible = false;
  state.progress = null;
}

function restoreCountText(state) {
  if (state.source === 'pi' && state.items) {
    const imported = state.items.filter((item) => item.imported).length;
    return state.items.length + ' 段 · 已恢复 ' + imported + ' 段';
  }

  if (state.source === 'magpie' && state.commandResult?.item) {
    return state.commandResult.item.imported ? '这段已经恢复过' : '这段还没恢复';
  }

  return '';
}

function makeRestoreFoot(state) {
  const foot = document.createElement('div');
  foot.className = 'restore-foot';

  const count = document.createElement('span');
  count.className = 'restore-count';
  count.textContent = restoreCountText(state);
  foot.appendChild(count);

  const buttons = document.createElement('div');
  buttons.className = 'restore-buttons';

  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  // Restoring continues on the Core side and closing the window does not cancel it, so the button tells the truth.
  cancel.textContent = state.restoring ? '关掉这个窗口' : '取消';
  cancel.addEventListener('click', () => {
    if (state.restoring) endRestore(state);
    closeModal();
    app.restore = null;
  });
  buttons.appendChild(cancel);

  const target = currentRestoreTarget(state);
  const restore = document.createElement('button');
  restore.className = 'primary-btn';
  restore.textContent = state.restoring ? '正在恢复…' : '恢复这段';
  restore.disabled = state.restoring || !target;
  restore.addEventListener('click', () => {
    const chosen = currentRestoreTarget(state);
    if (!chosen) return;
    restore.disabled = true;
    restore.textContent = '正在恢复…';
    beginRestore(state);
    send({ type: 'restore_session', sessionId: chosen.id });
  });
  buttons.appendChild(restore);

  foot.appendChild(buttons);
  return foot;
}

function workspaceName(cwd) {
  if (!cwd) return '（没记工作区）';
  const parts = String(cwd).split(/[\\/]/).filter(Boolean);
  return parts.length ? parts[parts.length - 1] : cwd;
}

function formatBytes(bytes) {
  const size = Number(bytes) || 0;
  if (size >= 1024 * 1024) return (size / 1024 / 1024).toFixed(1) + ' MB';
  if (size >= 1024) return Math.round(size / 1024) + ' KB';
  return size + ' B';
}

function shortDate(ms) {
  const value = Number(ms) || 0;
  if (!value) return '';
  const date = new Date(value);
  const pad = (number) => String(number).padStart(2, '0');
  const day = pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  const time = pad(date.getHours()) + ':' + pad(date.getMinutes());
  return date.getFullYear() === new Date().getFullYear() ? day + ' ' + time : date.getFullYear() + '-' + day;
}

function shortWhen(ms) {
  const value = Number(ms) || 0;
  if (!value) return '';
  const date = new Date(value);
  const now = new Date();
  const pad = (number) => String(number).padStart(2, '0');
  if (date.toDateString() === now.toDateString()) {
    return pad(date.getHours()) + ':' + pad(date.getMinutes());
  }
  return date.getFullYear() === now.getFullYear()
    ? pad(date.getMonth() + 1) + '-' + pad(date.getDate())
    : String(date.getFullYear());
}

function askCwd(onPick) {
  const done = typeof onPick === 'function' ? onPick : startSession;
  if (shell) {
    pickFolder(app.cwdDraft || app.lastCwd || app.activeCwd || '', (picked) => {
      if (picked) done(picked);
    });
    return;
  }

  closeModal();
  const card = document.createElement('div');
  card.className = 'modal';

  const title = document.createElement('h3');
  title.textContent = '在哪个工作区新建对话';
  card.appendChild(title);

  const inputRow = document.createElement('div');
  inputRow.className = 'path-row';

  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = 'D:\\work\\project';
  input.value = app.cwdDraft || app.lastCwd || app.activeCwd || '';
  app.cwdDraft = null;
  inputRow.appendChild(input);

  const browse = document.createElement('button');
  browse.className = 'ghost-btn';
  browse.textContent = '浏览…';
  browse.addEventListener('click', () => {
    pickFolder(input.value, (picked) => {
      if (!picked) return;
      app.cwdDraft = picked;
      askCwd(done);
    });
  });
  inputRow.appendChild(browse);

  card.appendChild(inputRow);

  const recent = [...new Set([...(app.recentWorkspaces || []), ...app.sessions.map((session) => session.cwd)])]
    .filter(Boolean)
    .slice(0, 6);
  if (recent.length) {
    const list = document.createElement('div');
    list.className = 'options';
    for (const cwd of recent) {
      const option = document.createElement('button');
      option.className = 'option';
      option.textContent = cwd;
      option.addEventListener('click', () => {
        input.value = cwd;
        input.focus();
      });
      list.appendChild(option);
    }
    card.appendChild(list);
  }

  const check = document.createElement('div');
  check.className = 'modal-hint';
  card.appendChild(check);

  const checkPath = (value) => {
    if (!value) {
      check.textContent = '';
      return;
    }

    app.pathCheck = value;
    send({ type: 'check_path', path: value });
  };
  let checkTimer = 0;
  input.addEventListener('input', () => {
    window.clearTimeout(checkTimer);
    const value = input.value.trim();
    checkTimer = window.setTimeout(() => checkPath(value), 260);
  });
  checkPath(input.value.trim());

  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', closeModal);
  const start = document.createElement('button');
  start.className = 'primary-btn';
  start.textContent = '开始';
  const pick = () => {
    const value = input.value.trim();
    if (!value) return;
    closeModal();
    done(value);
  };
  start.addEventListener('click', pick);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') pick();
  });
  actions.appendChild(cancel);
  actions.appendChild(start);
  card.appendChild(actions);

  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
  setTimeout(() => input.focus(), 0);
}

function startSession(cwd) {
  if (!cwd) return;
  closeModal();
  setOverlay('正在打开对话…');
  pendingCwd = cwd;
  app.lastCwd = cwd;
  const payload = { type: 'new_conversation', cwd };
  if (app.newChat.model) {
    payload.model = {
      provider: app.newChat.model.provider || '',
      id: app.newChat.model.id,
      name: app.newChat.model.name || app.newChat.model.id,
    };
  }
  if (app.newChat.thinkingLevel) payload.thinkingLevel = app.newChat.thinkingLevel;
  if (!send(payload)) {
    setOverlay(null);
    toast('还没连上 Seven Station Core，等连接恢复再试', 'warning');
  }
}

function applySidebar(open) {
  closeModelPanel();
  el.windowEl.classList.toggle('sidebar-collapsed', !open);
  el.sidebarToggle.hidden = open;
  // The native back button closes the drawer before it leaves the app, so the shell needs to
  // know whether the drawer is open.
  syncNativeHeader();
}

function setSidebar(open) {
  applySidebar(open);
  try {
    localStorage.setItem('sevenstation.sidebar', open ? '1' : '0');
  } catch {
  }
}

// Phone: the sidebar is a drawer covering the thread, so it has to close on its own.
// Keep the breakpoint in sync with the media query in styles.css.
function isNarrow() {
  return window.matchMedia('(max-width: 860px)').matches;
}

el.collapseBtn.addEventListener('click', () => setSidebar(false));
el.sidebarToggle.addEventListener('click', () => setSidebar(true));

/* ---- Desktop shell: window frame and minimize are the system (Tauri uses the system ----
 * title bar). The page keeps one shell-related job: opening the system folder dialog.
 * ------------------------------------------------------------------ */

const shell = window.__TAURI__ && window.__TAURI__.core ? window.__TAURI__.core : null;

// The drawer covers the thread on a phone, so it starts closed there whatever the desktop last
// chose. Going through applySidebar keeps that decision out of localStorage - otherwise opening
// the page once on a phone would also collapse the sidebar on the desktop.
let sidebarOpen = true;
try {
  sidebarOpen = isNarrow() ? false : localStorage.getItem('sevenstation.sidebar') !== '0';
} catch {
  sidebarOpen = !isNarrow();
}
applySidebar(sidebarOpen);

el.filterToggle.addEventListener('click', () => {
  el.filterbar.hidden = !el.filterbar.hidden;
  if (!el.filterbar.hidden) el.sessionFilter.focus();
});


el.settingsBtn.addEventListener('click', () => {
  // On the phone settings are a native screen; the page never renders its own version.
  if (nativeShell && typeof nativeShell.openSettings === 'function') {
    try {
      nativeShell.openSettings();
      return;
    } catch {
      /* Fall through to the web page if the bridge is gone. */
    }
  }
  switchView('settings');
});
el.threadsNav.addEventListener('click', () => switchView('chat'));
el.skillsNav.addEventListener('click', () => switchView('skills'));
el.extensionsNav.addEventListener('click', () => switchView('extensions'));

/* ---- Page views: settings / skills / extensions (whole right side switches, no dialogs) ---- */

const PAGE_TITLES = { settings: '设置', skills: '技能', extensions: '扩展' };

function switchView(view) {
  app.view = view;
  closeModelPanel();
  const chat = view === 'chat';

  el.main.classList.toggle('is-page', !chat);
  el.threadsNav.classList.toggle('is-active', chat);
  el.skillsNav.classList.toggle('is-active', view === 'skills');
  el.extensionsNav.classList.toggle('is-active', view === 'extensions');
  el.settingsBtn.classList.toggle('is-active', view === 'settings');
  el.composer.hidden = !chat;
  el.pageView.hidden = chat;

  if (chat) {
    showWorkspace(Boolean(app.currentKey));
    renderHeader();
    return;
  }

  el.thread.hidden = true;
  el.empty.hidden = true;
  el.jumpBottom.hidden = true;
  el.content.classList.remove('is-empty');
  el.sessionTitle.textContent = PAGE_TITLES[view] || '';
  el.sessionTitle.title = '';
  el.sessionCwd.textContent = '';
  el.crumbSep.hidden = true;
  el.pageView.scrollTop = 0;
  if (view === 'skills' && !app.skills) requestSkills();
  if (view === 'extensions' && !app.extensions) requestExtensions();
  renderPage(view);
}

function renderPage(view) {
  el.pageInner.innerHTML = '';
  if (view === 'settings') renderSettingsPage();
  if (view === 'skills') renderSkillsPage();
  if (view === 'extensions') renderExtensionsPage();
}

function makePageHead(title, note, action) {
  const head = document.createElement('div');
  head.className = 'page-head';

  const text = document.createElement('div');
  const heading = document.createElement('h2');
  heading.textContent = title;
  text.appendChild(heading);

  if (note) {
    const line = document.createElement('p');
    line.className = 'page-note';
    line.textContent = note;
    text.appendChild(line);
  }

  head.appendChild(text);
  if (action) head.appendChild(action);
  return head;
}

function makePageCard(title, note) {
  const card = document.createElement('section');
  card.className = 'page-card';

  if (title) {
    const heading = document.createElement('h3');
    heading.textContent = title;
    card.appendChild(heading);
  }

  if (note) {
    const line = document.createElement('p');
    line.className = 'page-note';
    line.textContent = note;
    card.appendChild(line);
  }

  return card;
}

/** Accidental key presses must not stop a run: off by default, and when on it only interrupts while the model works. */
function makeInterruptToggle() {
  const row = document.createElement('div');
  row.className = 'kv-row kv-row-toggle';

  const left = document.createElement('div');
  left.className = 'kv-toggle-text';
  const label = document.createElement('span');
  label.className = 'kv-toggle-label';
  label.textContent = 'Ctrl+Enter 直接打断';
  left.appendChild(label);

  const toggle = document.createElement('button');
  toggle.className = 'switch' + (prefs.interrupt ? ' is-on' : '');
  toggle.type = 'button';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', prefs.interrupt ? 'true' : 'false');
  toggle.setAttribute('aria-label', 'Ctrl+Enter 直接打断');
  const knob = document.createElement('span');
  knob.className = 'switch-knob';
  toggle.appendChild(knob);
  toggle.addEventListener('click', () => {
    prefs.interrupt = !prefs.interrupt;
    savePrefs();
    toggle.classList.toggle('is-on', prefs.interrupt);
    toggle.setAttribute('aria-checked', prefs.interrupt ? 'true' : 'false');
  });

  row.appendChild(left);
  row.appendChild(toggle);
  return row;
}

/**
 * Notification toggle: only the desktop client can show one (a browser has no shell), so
 * this card only appears when a shell is present, and the setting is stored per device:
 * phones do not show it and it is never synced through Core.
 */
function renderNotifyCard() {
  if (!clientInvoke()) return null;

  const card = makePageCard('通知');
  const row = document.createElement('div');
  row.className = 'kv-row kv-row-toggle';

  const left = document.createElement('div');
  left.className = 'kv-toggle-text';
  const label = document.createElement('span');
  label.className = 'kv-toggle-label';
  label.textContent = '完成时弹系统通知';
  const note = document.createElement('span');
  note.className = 'kv-toggle-note';
  note.textContent = '窗口不在最前时才提醒';
  left.appendChild(label);
  left.appendChild(note);

  const toggle = document.createElement('button');
  toggle.className = 'switch' + (prefs.notifyDone ? ' is-on' : '');
  toggle.type = 'button';
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', prefs.notifyDone ? 'true' : 'false');
  toggle.setAttribute('aria-label', '完成时弹系统通知');
  const knob = document.createElement('span');
  knob.className = 'switch-knob';
  toggle.appendChild(knob);
  toggle.addEventListener('click', () => {
    prefs.notifyDone = !prefs.notifyDone;
    savePrefs();
    toggle.classList.toggle('is-on', prefs.notifyDone);
    toggle.setAttribute('aria-checked', prefs.notifyDone ? 'true' : 'false');
  });

  row.appendChild(left);
  row.appendChild(toggle);
  card.appendChild(row);
  return card;
}

function addKeyValues(card, rows) {
  const list = document.createElement('div');
  list.className = 'kv';

  rows.forEach(([key, value]) => {
    const row = document.createElement('div');
    row.className = 'kv-row';

    const label = document.createElement('span');
    label.className = 'kv-key';
    label.textContent = key;

    const text = document.createElement('span');
    text.className = 'kv-value';
    text.textContent = value || '未知';
    text.title = value || '';

    row.appendChild(label);
    row.appendChild(text);
    list.appendChild(row);
  });

  card.appendChild(list);
}

function makeRefreshButton(label, onClick) {
  const button = document.createElement('button');
  button.className = 'ghost-btn';
  button.textContent = label || '刷新';
  button.addEventListener('click', onClick);
  return button;
}

function makeBadge(text, tone) {
  const badge = document.createElement('span');
  badge.className = 'badge' + (tone ? ' badge-' + tone : '');
  badge.textContent = text;
  return badge;
}

function listenText() {
  const listen = app.listen || '';
  if (!listen) return '未知';
  return listen + (/127\.0\.0\.1|localhost/.test(listen) ? '（只本机能连）' : '（局域网可连）');
}

/* ---- Settings ---- */

function renderAppearanceCard() {
  const card = makePageCard('外观');
  const block = document.createElement('div');
  block.className = 'appearance-block';

  const group = (label, control) => {
    const wrap = document.createElement('div');
    wrap.className = 'appearance-group';
    const caption = document.createElement('span');
    caption.className = 'appearance-label';
    caption.textContent = label;
    wrap.appendChild(caption);
    wrap.appendChild(control);
    return wrap;
  };

  const seg = document.createElement('div');
  seg.className = 'seg';
  for (const theme of THEMES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = theme.name;
    button.classList.toggle('is-on', appearance.theme === theme.id);
    button.addEventListener('click', () => {
      setAppearance({ theme: theme.id });
      card.replaceWith(renderAppearanceCard());
    });
    seg.appendChild(button);
  }

  const paletteRow = document.createElement('div');
  paletteRow.className = 'palette-row';
  for (const palette of PALETTES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'palette-btn';
    button.classList.toggle('is-on', appearance.palette === palette.id);
    const dot = document.createElement('span');
    dot.className = 'palette-dot';
    dot.style.background = palette.dot;
    button.appendChild(dot);
    button.appendChild(document.createTextNode(palette.name));
    button.addEventListener('click', () => {
      setAppearance({ palette: palette.id });
      card.replaceWith(renderAppearanceCard());
    });
    paletteRow.appendChild(button);
  }

  const bubbleRow = document.createElement('div');
  bubbleRow.className = 'palette-row';
  for (const tone of BUBBLE_TONES) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'palette-btn';
    button.classList.toggle('is-on', appearance.bubble === tone.id);
    const dot = document.createElement('span');
    dot.className = 'palette-dot';
    dot.style.background = tone.dot;
    button.appendChild(dot);
    button.appendChild(document.createTextNode(tone.name));
    button.addEventListener('click', () => {
      setAppearance({ bubble: tone.id });
      card.replaceWith(renderAppearanceCard());
    });
    bubbleRow.appendChild(button);
  }

  block.appendChild(group('主题', seg));
  block.appendChild(group('配色', paletteRow));
  block.appendChild(group('用户气泡', bubbleRow));

  const flatSeg = document.createElement('div');
  flatSeg.className = 'seg';
  for (const option of [{ id: false, name: '折叠' }, { id: true, name: '展开' }]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = option.name;
    button.classList.toggle('is-on', prefs.workFlat === option.id);
    button.addEventListener('click', () => {
      prefs.workFlat = option.id;
      savePrefs();
      renderThread();
      card.replaceWith(renderAppearanceCard());
    });
    flatSeg.appendChild(button);
  }
  block.appendChild(group('过程区', flatSeg));

  const enterSeg = document.createElement('div');
  enterSeg.className = 'seg';
  for (const option of [{ id: 'send', name: '发送' }, { id: 'newline', name: '换行' }]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = option.name;
    button.classList.toggle('is-on', appearance.enterKey === option.id);
    button.addEventListener('click', () => {
      setAppearance({ enterKey: option.id });
      syncEnterKeyHint();
      card.replaceWith(renderAppearanceCard());
    });
    enterSeg.appendChild(button);
  }
  block.appendChild(group('回车键', enterSeg));

  if (prefs.workFlat) {
    const row = document.createElement('div');
    row.className = 'kv-row kv-row-toggle';
    const left = document.createElement('div');
    left.className = 'kv-toggle-text';
    const label = document.createElement('span');
    label.className = 'kv-toggle-label';
    label.textContent = '思考用斜体';
    const note = document.createElement('span');
    note.className = 'kv-toggle-note';
    note.textContent = '默认正体，斜体更适合长段阅读时自行打开';
    left.appendChild(label);
    left.appendChild(note);

    const toggle = document.createElement('button');
    toggle.className = 'switch' + (prefs.thinkItalic ? ' is-on' : '');
    toggle.type = 'button';
    toggle.setAttribute('role', 'switch');
    toggle.setAttribute('aria-checked', prefs.thinkItalic ? 'true' : 'false');
    toggle.setAttribute('aria-label', '思考用斜体');
    const knob = document.createElement('span');
    knob.className = 'switch-knob';
    toggle.appendChild(knob);
    toggle.addEventListener('click', () => {
      prefs.thinkItalic = !prefs.thinkItalic;
      savePrefs();
      toggle.classList.toggle('is-on', prefs.thinkItalic);
      toggle.setAttribute('aria-checked', prefs.thinkItalic ? 'true' : 'false');
      renderThread();
    });

    row.appendChild(left);
    row.appendChild(toggle);
    block.appendChild(row);
  }

  card.appendChild(block);
  return card;
}

/**
 * Font size: one level per region. Body text can grow when reading is tiring while the work
 * panel shrinks to fit more; the two do not affect each other. Stored in this device
 * localStorage only, never in Core settings.
 */
function renderFontCard() {
  const card = makePageCard('字体大小');

  const block = document.createElement('div');
  block.className = 'appearance-block';

  for (const region of FONT_REGIONS) {
    const row = document.createElement('div');
    row.className = 'seg';

    for (const step of FONT_STEPS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = step.name;
      button.classList.toggle('is-on', appearance.fonts[region.id] === step.id);
      button.addEventListener('click', () => {
        setAppearance({ fonts: { [region.id]: step.id } });
        // A font size change affects wrapping, line height and input height; redrawing this card is the simplest way to recompute.
        card.replaceWith(renderFontCard());
        if (typeof autoGrow === 'function') autoGrow();
      });
      row.appendChild(button);
    }

    const wrap = document.createElement('div');
    wrap.className = 'appearance-group';
    wrap.title = region.hint || '';

    const caption = document.createElement('span');
    caption.className = 'appearance-label';
    caption.textContent = region.name;

    wrap.append(caption, row);
    block.appendChild(wrap);
  }

  card.appendChild(block);
  return card;
}

/**
 * Shell bridge that only the desktop client has: the global Tauri injects. In a browser it
 * does not exist, so the "Core this device connects to" block is hidden for web access.
 */
function clientInvoke() {
  const bridge = window.__TAURI__;
  if (!bridge || !bridge.core || typeof bridge.core.invoke !== 'function') return null;
  return bridge.core.invoke;
}

/**
 * Connection settings for this device. A client installed on another machine uses only
 * this copy; settings on the Core machine are irrelevant to it.
 */
function renderClientCenterCard() {
  const invoke = clientInvoke();
  if (!invoke) return null;

  const card = makePageCard('这台设备连的 Seven Station Core');

  const urlRow = document.createElement('div');
  urlRow.className = 'row-edit';
  const urlLabel = document.createElement('span');
  urlLabel.className = 'row-label';
  urlLabel.textContent = 'Seven Station Core 地址';
  const urlInput = document.createElement('input');
  urlInput.type = 'text';
  urlInput.placeholder = 'http://192.168.1.10:8787/';
  urlInput.spellcheck = false;
  urlRow.append(urlLabel, urlInput);
  card.appendChild(urlRow);

  const tokenRow = document.createElement('div');
  tokenRow.className = 'row-edit';
  const tokenLabel = document.createElement('span');
  tokenLabel.className = 'row-label';
  tokenLabel.textContent = '访问令牌';
  const tokenInput = document.createElement('input');
  tokenInput.type = 'text';
  tokenInput.placeholder = '访问令牌';
  tokenInput.spellcheck = false;
  tokenRow.append(tokenLabel, tokenInput);
  card.appendChild(tokenRow);

  const status = document.createElement('p');
  status.className = 'page-note';
  status.textContent = '读取中…';
  card.appendChild(status);

  const actions = document.createElement('div');
  actions.className = 'css-actions';
  const save = document.createElement('button');
  save.className = 'ghost-btn small';
  save.textContent = '保存并重连';
  save.addEventListener('click', async () => {
    const url = urlInput.value.trim();
    const token = tokenInput.value.trim();
    if (!url) {
      status.textContent = 'Seven Station Core 地址不能为空';
      return;
    }

    save.disabled = true;
    status.textContent = '保存中…';
    try {
      await invoke('client_config_save', { url, token });
      status.textContent = '已保存，正在连新的地址…';
    } catch (error) {
      save.disabled = false;
      status.textContent = '保存失败：' + (error && error.message ? error.message : error);
    }
  });
  actions.appendChild(save);
  card.appendChild(actions);

  invoke('client_config_get')
    .then((config) => {
      urlInput.value = config.url || '';
      tokenInput.value = config.token || '';

      status.textContent = config.token
        ? ''
        : '还没有令牌，连不上 Seven Station Core';
    })
    .catch((error) => {
      status.textContent = '读不到当前设置：' + (error && error.message ? error.message : error);
    });

  return card;
}


/**
 * Access token. For web access (phone browser, another computer) this is the only way in;
 * the desktop client can use it too, but it also has its own address setting.
 */
/** Where the token lives is a storage detail, not a decision: it belongs behind an info icon. */
function makeTokenTip() {
  const tip = document.createElement('span');
  tip.className = 'info-tip';
  tip.title = '存在这台设备的浏览器里，不会传到别处';
  tip.setAttribute('role', 'img');
  tip.setAttribute('aria-label', '令牌存放在这台设备的浏览器里');
  tip.innerHTML =
    '<svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">'
    + '<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" stroke-width="1.3" />'
    + '<path d="M8 7.2v3.4M8 5.3v.4" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />'
    + '</svg>';
  return tip;
}

function renderTokenCard() {
  const card = makePageCard('访问令牌');

  const current = document.createElement('p');
  current.className = 'page-note';
  current.textContent = transport.token
    ? '当前：' + transport.token.slice(0, 8) + '…'
    : '还没有令牌，填了才能连上。令牌在 Seven Station Core 那台机器的 %ProgramData%\SevenStation.Core\token.txt，'
      + '或者在 Control 里点「添加设备」生成一个给这台设备专用的。';
  if (transport.token) current.appendChild(makeTokenTip());
  card.appendChild(current);

  const row = document.createElement('div');
  row.className = 'row-edit';
  const label = document.createElement('span');
  label.className = 'row-label';
  label.textContent = '令牌';
  const input = document.createElement('input');
  input.type = 'text';
  input.placeholder = '粘贴访问令牌';
  input.spellcheck = false;
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.dataset.enter = '1';
  });
  row.append(label, input);
  card.appendChild(row);

  const actions = document.createElement('div');
  actions.className = 'css-actions';

  const save = document.createElement('button');
  save.className = 'ghost-btn small';
  save.textContent = '保存并重连';
  save.addEventListener('click', () => {
    const value = input.value.trim();
    if (!value) {
      toast('先把令牌粘贴进来', 'warning');
      return;
    }

    saveToken(value);
    transport.attempts = 0;
    if (transport.socket) {
      try { transport.socket.close(); } catch { /* 已经断了 */ }
      transport.socket = null;
    }
    connect();
    renderPage('settings');
    toast('令牌已保存，正在重连');
  });

  const clear = document.createElement('button');
  clear.className = 'ghost-btn small';
  clear.textContent = '清除';
  clear.addEventListener('click', () => {
    saveToken('');
    try { localStorage.removeItem(TOKEN_KEY); } catch { /* 无所谓 */ }
    if (transport.socket) {
      try { transport.socket.close(); } catch { /* 已经断了 */ }
      transport.socket = null;
    }
    renderPage('settings');
    setConnectionState('还没有访问令牌：去「设置」里填一个', false);
  });

  actions.append(save, clear);
  card.appendChild(actions);
  return card;
}

/* ---- Updates: new Pi and extension versions ----
 * Core checks every 6 hours and pushes the result; this only draws it.
 * Nothing is shown when everything is current: a permanent "all up to date" strip only
 * takes space.
 * ------------------------------------------------------------------ */

function updateSummary() {
  const data = app.updates;
  if (!data) return null;
  const pi = data.pi && data.pi.hasUpdate ? data.pi : null;
  const packages = (data.packages || []).filter((item) => item.hasUpdate);
  if (!pi && !packages.length) return null;
  return { pi, packages, checkedAt: data.checkedAt || '' };
}

function versionNode(from, to) {
  const strong = document.createElement('strong');
  strong.textContent = `${from} → ${to}`;
  return strong;
}

function renderUpdateStrip() {
  const summary = updateSummary();
  const show = Boolean(summary) && !app.updDismissed;
  el.updStrip.hidden = !show;
  el.updText.textContent = '';
  if (!show) return;

  if (summary.pi) {
    el.updText.append('Pi 有新版本 ');
    el.updText.append(versionNode(summary.pi.installed || '未知', summary.pi.latest || '未知'));
    if (summary.packages.length) {
      el.updText.append(`，另有 ${summary.packages.length} 个扩展待更新`);
    }

    return;
  }

  el.updText.append(`${summary.packages.length} 个扩展有新版本`);
}

function renderNavUpdate() {
  const packages = (app.updates && app.updates.packages) || [];
  el.extensionsUpdate.hidden = !packages.some((item) => item.hasUpdate);
}

el.updLater.addEventListener('click', () => {
  app.updDismissed = true;
  renderUpdateStrip();
});

el.updGo.addEventListener('click', () => requestUpgrade());

function requestUpgrade() {
  const running = (app.sessions || []).filter((item) => item.working);
  if (running.length > 0) {
    confirmUpgradeRunning(running);
    return;
  }

  startUpgrade(false);
}

function startUpgrade(stopRunning) {
  setUpgradeBusy(true);
  send(stopRunning ? { type: 'upgrade_pi', stopRunning: true } : { type: 'upgrade_pi' });
}

/*
 * Upgrading while a turn is running: say the turn will be interrupted, then ask whether to
 * upgrade now. Not the browser confirm (ugly and blocking inside the shell): the same modal
 * used elsewhere.
 */
function confirmUpgradeRunning(running) {
  closeModal();
  const card = document.createElement('div');
  card.className = 'modal';

  const title = document.createElement('h3');
  title.textContent = '有对话正在跑';
  card.appendChild(title);

  const names = running.slice(0, 2).map((item) => '「' + (item.title || '未命名对话') + '」').join('、');
  const head = running.length > 2 ? `${names}等 ${running.length} 个对话` : names;
  const note = document.createElement('div');
  note.className = 'modal-message';
  note.textContent =
    head +
    '正在工作。升级会先让它们停下（这一轮的回答会中断，已经输出的部分留着），换完版本之后发一句话就接着聊。';
  card.appendChild(note);

  const actions = document.createElement('div');
  actions.className = 'modal-actions';

  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  cancel.textContent = '等它跑完';
  cancel.addEventListener('click', closeModal);

  const go = document.createElement('button');
  go.className = 'primary-btn';
  go.textContent = '停下并升级';
  go.addEventListener('click', () => {
    closeModal();
    startUpgrade(true);
  });

  actions.append(cancel, go);
  card.appendChild(actions);
  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
}

/** Lock all three entry points during an upgrade: only one can run, and repeated clicks do nothing. */
function setUpgradeBusy(busy) {
  el.updGo.disabled = busy;
  el.updGo.textContent = busy ? '正在升级…' : '升级';
  document.querySelectorAll('.upd-upgrade').forEach((button) => {
    button.disabled = busy;
    button.textContent = busy ? '正在升级…' : '升级';
  });
}

/**
 * Only two states reach the card: start (spinner) and end (text swaps in place). Download
 * progress is not streamed to the UI: one card flipping over is enough, nobody wants to read
 * npm logs.
 */
let upgradeCard = null;

function handleUpdateJob(message) {
  if (message.state === 'running') {
    const text = message.target === 'extensions'
      ? '正在更新扩展…'
      : `正在升级 Pi${message.from && message.to ? ` ${message.from} → ${message.to}` : ''}…`;
    if (upgradeCard) {
      setToastText(upgradeCard.node, text);
    } else {
      upgradeCard = statusToast(text);
    }

    setUpgradeBusy(true);
    return;
  }

  const failed = message.state === 'failed';
  const text = message.text || (failed ? '升级没成功' : '升级完成');
  if (upgradeCard) {
    upgradeCard.update(text, failed ? 'error' : '');
    upgradeCard = null;
  } else {
    toast(text, failed ? 'error' : '');
  }

  setUpgradeBusy(false);
}

function renderRuntimeCard() {
  const card = makePageCard('运行时');
  card.id = 'runtimeCard';

  const data = app.updates;
  const pi = data && data.pi;
  const packages = (data && data.packages) || [];
  const stale = packages.filter((item) => item.hasUpdate);

  const list = document.createElement('div');
  list.className = 'kv';

  const addRow = (key, nodes, flag) => {
    const row = document.createElement('div');
    row.className = 'kv-row';

    const label = document.createElement('span');
    label.className = 'kv-key';
    label.textContent = key;

    const value = document.createElement('span');
    value.className = 'kv-value';
    nodes.forEach((node) => value.append(node));

    if (flag) {
      const badge = document.createElement('span');
      badge.className = 'upd-badge';
      badge.textContent = '有新版';
      value.append(badge);
    }

    row.append(label, value);
    list.append(row);
  };

  if (!data) {
    addRow('Pi', ['还没查过']);
  } else if (!pi || !pi.installed) {
    addRow('Pi', ['版本未知']);
  } else if (pi.hasUpdate) {
    addRow('Pi', [versionNode(pi.installed, pi.latest || '未知')], true);
  } else {
    addRow('Pi', [pi.installed]);
  }

  if (data && packages.length) {
    const text = stale.length
      ? `${packages.length} 个，${stale.length} 个可更新`
      : `${packages.length} 个`;
    addRow('扩展', [text], stale.length > 0);
  }

  const models = data && data.models;
  if (models) {
    const count = app.modelsAt && modelEntries().length ? modelEntries().length : models.count;
    addRow('模型目录', [count > 0 ? `${count} 个` : '还没取过']);
  } else {
    addRow('模型目录', ['交给 Pi 取，取过一次就缓存 24 小时']);
  }

  const checked = data && data.checkedAt
    ? new Date(data.checkedAt).toLocaleString('zh-CN', { hour12: false })
    : '';
  addRow('上次检查', [checked || (data && data.checking ? '正在查…' : '还没查过')]);
  card.append(list);

  if (stale.length) {
    const detail = document.createElement('div');
    detail.className = 'upd-detail';
    stale.forEach((item) => {
      const line = document.createElement('div');
      line.className = 'upd-detail-row';
      const name = document.createElement('span');
      name.className = 'upd-detail-name';
      name.textContent = item.name;
      name.title = item.source || item.name;
      const version = document.createElement('span');
      version.className = 'upd-detail-version';
      version.append(versionNode(item.installed || '未知', item.latest || '未知'));
      line.append(name, version);
      detail.append(line);
    });
    card.append(detail);
  }

  const actions = document.createElement('div');
  actions.className = 'page-actions';

  if (pi && pi.hasUpdate) {
    const upgrade = document.createElement('button');
    upgrade.type = 'button';
    upgrade.className = 'ghost-btn small upd-upgrade';
    upgrade.textContent = '升级';
    upgrade.addEventListener('click', () => requestUpgrade());
    actions.append(upgrade);
  }

  const check = document.createElement('button');
  check.type = 'button';
  check.className = 'ghost-btn small';
  check.textContent = data && data.checking ? '正在查…' : '检查更新';
  check.disabled = Boolean(data && data.checking);
  check.addEventListener('click', () => {
    send({ type: 'check_updates', force: true });
    check.disabled = true;
    check.textContent = '正在查…';
  });
  actions.append(check);

  if (models) {
    const refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.className = 'ghost-btn small';
    refresh.textContent = '重取模型';
    const key = app.currentKey;
    if (!key) {
      refresh.disabled = true;
      refresh.title = '先打开一条对话，模型清单要问 Pi 才有';
    } else {
      refresh.addEventListener('click', () => {
        app.modelsAt = Date.now();
        send({ type: 'list_models', key, force: true });
        refresh.disabled = true;
        refresh.textContent = '正在取…';
      });
    }

    actions.append(refresh);
  }

  card.append(actions);

  return card;
}

/**
 * One card failing to render must not take the page with it: log the error and keep going.
 * (2026-11-23: one wrong function reference in a card made the whole "runtime" section and
 * everything below it disappear with no visible message.)
 */
function appendCard(build) {
  try {
    const node = build();
    if (node) el.pageInner.appendChild(node);
  } catch (error) {
    console.error('设置页有一张卡片没画出来：', error);
  }
}

function renderSettingsPage() {
  el.pageInner.appendChild(makePageHead('设置'));
  appendCard(renderAppearanceCard);
  appendCard(renderFontCard);
  appendCard(renderRuntimeCard);

  const connection = makePageCard('连接');
  const local = location.hostname === '127.0.0.1' || location.hostname === 'localhost';
  addKeyValues(connection, [
    ['Seven Station Core', location.origin],
    ['版本', app.centerVersion || '未知'],
    ['状态', transport.connected ? '已连接' : '未连接'],
    ['数据文件', app.storePath || '未知'],
    ['访问', local ? '本机' : '局域网'],
  ]);
  el.pageInner.appendChild(connection);
  appendCard(renderTokenCard);

  // Local settings only exist when installed as the desktop client (a plain browser page has no bridge).
  appendCard(renderClientCenterCard);
  appendCard(renderNotifyCard);

  const agent = app.agent;
  const card = makePageCard(agent ? agent.name : 'Agent');
  const rows = agent && Array.isArray(agent.info) ? agent.info : [];
  addKeyValues(card, rows.length
    ? rows.map((row) => [row.label, row.value || '未知'])
    : [['状态', '还没连上 Seven Station Core']]);
  el.pageInner.appendChild(card);

  const recent = makePageCard('最近工作区');
  if (!app.recentWorkspaces || !app.recentWorkspaces.length) {
    const empty = document.createElement('p');
    empty.className = 'page-note';
    empty.textContent = '还没有用过工作区';
    recent.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'chips';
    app.recentWorkspaces.forEach((dir) => {
      const chip = document.createElement('button');
      chip.className = 'chip-btn';
      chip.textContent = dir;
      chip.title = dir;
      chip.addEventListener('click', () => {
        app.cwdDraft = dir;
        askCwd();
      });
      list.appendChild(chip);
    });
    recent.appendChild(list);
  }
  el.pageInner.appendChild(recent);

  const keys = makePageCard('快捷键与操作');
  const enterSend = appearance.enterKey !== 'newline';
  const shortcutRows = [
    ['Enter', enterSend ? '发送' : '换行'],
    ...(enterSend ? [['Shift+Enter', '换行']] : []),
    ['Ctrl+K', '新建对话'],
    ['Ctrl+B', '收起侧栏'],
    ['Ctrl+F', '搜索对话'],
    ['Esc', '关掉弹层'],
  ];
  const shortcutList = document.createElement('div');
  shortcutList.className = 'kv';
  shortcutRows.forEach(([combo, what]) => {
    const row = document.createElement('div');
    row.className = 'kv-row';
    const key = document.createElement('span');
    key.className = 'kv-key';
    key.textContent = combo;
    const text = document.createElement('span');
    text.className = 'kv-value';
    text.textContent = what;
    row.appendChild(key);
    row.appendChild(text);
    shortcutList.appendChild(row);
  });
  keys.appendChild(shortcutList);
  keys.appendChild(makeInterruptToggle());
  el.pageInner.appendChild(keys);

  const style = makePageCard('自定义样式', '保存后所有设备一起生效。');
  const editor = document.createElement('textarea');
  editor.className = 'css-editor';
  editor.spellcheck = false;
  editor.value = app.customCss || DEFAULT_CSS;
  style.appendChild(editor);

  const styleBar = document.createElement('div');
  styleBar.className = 'css-actions';

  const saveStyle = document.createElement('button');
  saveStyle.className = 'primary-btn small';
  saveStyle.textContent = '保存';
  saveStyle.addEventListener('click', () => {
    send({ type: 'set_css', css: editor.value });
    applyCustomCss(editor.value);
    toast('样式已保存');
  });

  const resetStyle = document.createElement('button');
  resetStyle.className = 'ghost-btn small';
  resetStyle.textContent = '恢复默认';
  resetStyle.addEventListener('click', () => {
    editor.value = DEFAULT_CSS;
    send({ type: 'set_css', css: DEFAULT_CSS });
    applyCustomCss(DEFAULT_CSS);
    toast('已恢复默认样式');
  });

  const clearStyle = document.createElement('button');
  clearStyle.className = 'ghost-btn small';
  clearStyle.textContent = '清空';
  clearStyle.addEventListener('click', () => {
    editor.value = '';
    send({ type: 'set_css', css: '' });
    applyCustomCss('');
    toast('已清空，回到默认样式');
  });

  styleBar.appendChild(saveStyle);
  styleBar.appendChild(resetStyle);
  styleBar.appendChild(clearStyle);
  style.appendChild(styleBar);
  el.pageInner.appendChild(style);

  const logs = makePageCard();
  const logsHead = document.createElement('div');
  logsHead.className = 'card-head';
  const logsTitle = document.createElement('h3');
  logsTitle.textContent = '日志';
  const readLog = document.createElement('button');
  readLog.className = 'ghost-btn small';
  readLog.textContent = '读最近日志';
  readLog.addEventListener('click', () => send({ type: 'read_log', lines: 120 }));
  logsHead.append(logsTitle, readLog);
  logs.appendChild(logsHead);

  const logBox = document.createElement('pre');
  logBox.className = 'log-tail';
  logBox.id = 'logTailBox';
  logBox.textContent = app.logTail ? app.logTail.text || '（空）' : '还没读过';
  logs.appendChild(logBox);
  el.pageInner.appendChild(logs);
}

/* ---- Skills ---- */

function renderSkillsPage() {
  const data = app.skills;
  const refresh = makeRefreshButton('刷新', () => {
    app.skills = null;
    requestSkills();
  });

  el.pageInner.appendChild(makePageHead(
    '技能',
    data ? '' : '正在读技能清单…',
    refresh,
  ));

  if (!data) return;

  const groups = new Map();
  data.items.forEach((item) => {
    const scope = item.scope || '用户';
    if (!groups.has(scope)) groups.set(scope, []);
    groups.get(scope).push(item);
  });

  if (!data.items.length) {
    const card = makePageCard();
    const empty = document.createElement('p');
    empty.className = 'page-note';
    empty.textContent = '还没有技能。把带 SKILL.md 的目录放进 ~/.pi/agent/skills 或工作区的 .pi/skills。';
    card.appendChild(empty);
    el.pageInner.appendChild(card);
    return;
  }

  ['用户', '项目'].forEach((scope) => {
    const items = groups.get(scope);
    if (!items || !items.length) return;

    const card = makePageCard(scope === '用户' ? '用户技能' : '项目技能（' + baseName(app.activeCwd || '') + '）');
    const list = document.createElement('div');
    list.className = 'item-list';

    items.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'item-row';

      const top = document.createElement('div');
      top.className = 'item-top';
      const name = document.createElement('span');
      name.className = 'item-name';
      name.textContent = item.name;
      top.appendChild(name);
      if (item.commandOnly) top.appendChild(makeBadge('只能手动调用', 'soft'));
      row.appendChild(top);

      if (item.description) {
        const desc = document.createElement('p');
        desc.className = 'item-desc clamp';
        desc.textContent = item.description;
        desc.title = item.description;
        row.appendChild(desc);
      }

      const path = document.createElement('span');
      path.className = 'item-path';
      path.textContent = item.path;
      path.title = item.path;
      row.appendChild(path);

      list.appendChild(row);
    });

    card.appendChild(list);
    el.pageInner.appendChild(card);
  });
}

function requestSkills() {
  send({ type: 'list_skills', cwd: app.activeCwd || app.lastCwd || '' });
}

/* ---- Extensions ---- */

/**
 * The compaction card follows the current conversation: the card is global DOM, so it stays
 * visible when switching away, which looks like the other conversation is compacting too.
 * Hide it on switch and show it again on return (if compaction has not finished).
 */
function syncCompactionToasts() {
  for (const [key, handle] of Object.entries(app.compactionToasts)) {
    handle.node.hidden = key !== app.currentKey;
  }
}

/**
 * Index the update snapshot by source. Core checks every 6 hours (or on an explicit
 * "check for updates"); the extensions page never triggers its own check. Both read the
 * same result, so they show the same facts.
 */
function updateBySource() {
  const map = new Map();
  for (const item of (app.updates && app.updates.packages) || []) {
    if (item.source) map.set(item.source, item);
  }
  return map;
}

function renderExtensionsPage() {
  const data = app.extensions;
  const refresh = makeRefreshButton('刷新', () => {
    app.extensions = null;
    requestExtensions();
  });

  const updateData = app.updates;
  const note = data
    ? (updateData && updateData.checkedAt
      ? ''
      : '还没检查过更新。设置页 → 运行时 → 检查更新，或等 Core 自动检查（每 6 小时一次）。')
    : '正在读扩展清单…';
  el.pageInner.appendChild(makePageHead('扩展', note, refresh));

  if (!data) return;

  const packages = makePageCard('扩展包');
  if (!data.packages.length) {
    const empty = document.createElement('p');
    empty.className = 'page-note';
    empty.textContent = '还没有装扩展包。用 pi install 装一个再刷新。';
    packages.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'item-list';

    const updatesBySource = updateBySource();
    data.packages.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'item-row';

      const top = document.createElement('div');
      top.className = 'item-top';
      const name = document.createElement('span');
      name.className = 'item-name';
      name.textContent = item.name;
      top.appendChild(name);
      top.appendChild(makeBadge(item.kind, 'soft'));
      if (item.version) top.appendChild(makeBadge(item.version, 'plain'));
      if (!item.installed) top.appendChild(makeBadge('没装上', 'warn'));
      const update = updatesBySource.get(item.source);
      if (update && update.hasUpdate) {
        top.appendChild(makeBadge('有新版' + (update.latest ? ' ' + update.latest : ''), 'update'));
      } else if (update && update.pinned) {
        top.appendChild(makeBadge('钉住，不检查更新', 'plain'));
      }
      row.appendChild(top);

      const where = document.createElement('span');
      where.className = 'item-path';
      where.textContent = item.installed && item.path ? item.path : item.source;
      where.title = item.path || item.source;
      row.appendChild(where);

      list.appendChild(row);
    });

    packages.appendChild(list);
  }

  if (data.problems.length) {
    data.problems.forEach((problem) => {
      const line = document.createElement('p');
      line.className = 'page-note warn';
      line.textContent = problem;
      packages.appendChild(line);
    });
  }

  el.pageInner.appendChild(packages);

  const commands = makePageCard('扩展命令');
  if (!data.commands.length) {
    const empty = document.createElement('p');
    empty.className = 'page-note';
    empty.textContent = '这个工作区还没有扩展命令。打开一个对话后再回来。';
    commands.appendChild(empty);
  } else {
    const list = document.createElement('div');
    list.className = 'item-list';

    data.commands.forEach((item) => {
      const row = document.createElement('div');
      row.className = 'item-row';

      const top = document.createElement('div');
      top.className = 'item-top';
      const name = document.createElement('span');
      name.className = 'item-name';
      name.textContent = '/' + item.name;
      top.appendChild(name);
      if (item.scope && item.scope !== '扩展') top.appendChild(makeBadge(item.scope, 'soft'));
      row.appendChild(top);

      if (item.description) {
        const desc = document.createElement('p');
        desc.className = 'item-desc';
        desc.textContent = item.description;
        row.appendChild(desc);
      }

      list.appendChild(row);
    });

    commands.appendChild(list);
  }

  el.pageInner.appendChild(commands);
}

function requestExtensions() {
  // Extension commands are reported by Pi and Core only caches them. If a conversation is open, ask it to report once.
  const session = current();
  if (session && !session.commands) {
    send({ type: 'list_commands', key: session.key });
  }
  send({ type: 'list_extensions', cwd: app.activeCwd || app.lastCwd || '' });
}

el.restoreSessionBtn.addEventListener('click', openRestoreDialog);

el.newSessionBtn.addEventListener('click', () => {
  switchView('chat');
  newSession();
});
el.emptyNewBtn.addEventListener('click', () => {
  askCwd((dir) => {
    if (!dir) return;
    app.lastCwd = dir;
    app.activeCwd = dir;
    renderHeader();
  });
});
el.sessionTitle.addEventListener('dblclick', () => {
  const session = current();
  if (session) renameConversation(session);
});

function renameConversation(session) {
  closeModal();
  const card = document.createElement('div');
  card.className = 'modal';

  const title = document.createElement('h3');
  title.textContent = '给这个对话改个名字';
  card.appendChild(title);

  const input = document.createElement('input');
  input.type = 'text';
  input.value = (session.state && session.state.sessionName) || '';
  card.appendChild(input);

  const actions = document.createElement('div');
  actions.className = 'modal-actions';

  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', closeModal);

  const save = document.createElement('button');
  save.className = 'primary-btn';
  save.textContent = '保存';
  const commit = () => {
    const next = input.value.trim();
    if (!next) {
      toast('名字不能是空的', 'warning');
      return;
    }
    closeModal();
    send({ type: 'rename_conversation', id: session.key, title: next });
  };
  save.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });

  actions.appendChild(cancel);
  actions.appendChild(save);
  card.appendChild(actions);

  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
}

let searchTimer = 0;
el.sessionFilter.addEventListener('input', () => {
  app.filter = el.sessionFilter.value;
  renderSessionList();

  window.clearTimeout(searchTimer);
  const query = app.filter.trim();
  if (!query) {
    app.searchResults = null;
    return;
  }

  searchTimer = window.setTimeout(() => send({ type: 'search', query }), 240);
});

el.modelPill.addEventListener('click', () => {
  if (modelState.open) {
    closeModelPanel();
  } else {
    openModelPanel();
  }
});

el.modelPill.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowUp' || event.key === 'ArrowDown' || event.key === 'Enter') {
    event.preventDefault();
    openModelPanel();
  }
});

el.modelPanel.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeModelPanel();
    el.modelPill.focus();
    return;
  }
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    moveModelFocus(1);
    return;
  }
  if (event.key === 'ArrowUp') {
    event.preventDefault();
    moveModelFocus(-1);
    return;
  }
  if (event.key === 'Enter') {
    const entry = (modelState.rows || [])[modelState.focus];
    if (entry) {
      event.preventDefault();
      pickModel(entry);
    }
  }
});

document.addEventListener('mousedown', (event) => {
  if (!modelState.open) return;
  if (el.modelPanel.contains(event.target) || el.modelPill.contains(event.target)) return;
  closeModelPanel();
});

el.thinkingSelect.addEventListener('change', () => {
  const session = current();
  if (!session) {
    app.newChat.thinkingLevel = el.thinkingSelect.value;
    return;
  }
  send({ type: 'set_thinking', key: session.key, level: el.thinkingSelect.value });
});

el.compactBtn.addEventListener('click', () => {
  const session = current();
  if (!session) return;
  send({ type: 'compact', key: session.key });
  if (!app.compactionToasts[session.key]) {
    const handle = statusToast('正在压缩上下文');
    app.compactionToasts[session.key] = handle;
    window.setTimeout(() => {
      if (app.compactionToasts[session.key] !== handle) return;
      delete app.compactionToasts[session.key];
      handle.update('压缩好像没结束，可以再点一次', 'warning');
    }, 120000);
  }
});

/* ---- Input and sending ---- */

function autoGrow() {
  el.input.style.height = 'auto';
  el.input.style.height = Math.min(el.input.scrollHeight, 220) + 'px';
}

el.input.addEventListener('input', () => {
  autoGrow();
  updateSendReady();
  queueCompletion();
  rememberDraft();
});

/**
 * Drafts are per conversation. There used to be one input box: type something in A without
 * sending, switch to B and press Enter, and it went to B. Now switching swaps the draft, so
 * nothing leaks across.
 */
function rememberDraft() {
  const key = app.currentKey;
  if (!key) return;
  if (queueEditId) return;

  const text = el.input.value;
  if (text.trim()) app.drafts.set(key, text);
  else app.drafts.delete(key);

  if (app.attachments.length) app.attachmentDrafts.set(key, app.attachments.slice());
  else app.attachmentDrafts.delete(key);
}

function restoreDraft(key) {
  const text = (key && app.drafts.get(key)) || '';
  if (el.input.value !== text) {
    el.input.value = text;
    autoGrow();
    updateSendReady();
  }

  app.attachments = ((key && app.attachmentDrafts.get(key)) || []).slice();
  renderAttachments();
}

el.input.addEventListener('keydown', (event) => {
  // An IME uses Enter to pick a candidate; that must not send or accept a completion.
  if (event.isComposing) return;
  if (completionOpen()) {
    if (event.key === 'ArrowDown') { event.preventDefault(); moveCompletion(1); return; }
    if (event.key === 'ArrowUp') { event.preventDefault(); moveCompletion(-1); return; }
    if (event.key === 'Tab' || (event.key === 'Enter' && !event.shiftKey)) {
      event.preventDefault();
      acceptCompletion();
      return;
    }
    if (event.key === 'Escape') { event.preventDefault(); closeCompletion(); return; }
  }

  if (event.key === 'Escape' && queueEditId) {
    event.preventDefault();
    finishQueueEdit();
    return;
  }

  if (event.key === 'Enter' && !event.shiftKey) {
    // Phones have no Shift key; in "换行" Enter inserts a newline and the send button sends.
    // Queue editing always saves on Enter, as its hint says.
    if (appearance.enterKey === 'newline' && !queueEditId) return;
    event.preventDefault();
    submitPrompt();
  }
});

el.input.addEventListener('blur', () => setTimeout(closeCompletion, 120));

// The soft keyboard follows this hint: "send" draws its action key as Send, "enter" keeps
// the newline/return key for the newline mode. Queue editing saves on Enter, so it asks for send.
function syncEnterKeyHint() {
  el.input.setAttribute('enterkeyhint', appearance.enterKey === 'newline' && !queueEditId ? 'enter' : 'send');
}

document.addEventListener('keydown', (event) => {
  if (!event.ctrlKey || event.altKey || event.metaKey) return;
  const key = event.key.toLowerCase();

  if (key === 'k') {
    event.preventDefault();
    newSession();
    return;
  }

  if (key === 'enter' && prefs.interrupt) {
    const session = current();
    if (session && session.streaming) {
      event.preventDefault();
      requestStop(session);
    }
    return;
  }

  if (key === 'b') {
    event.preventDefault();
    el.collapseBtn.click();
    return;
  }

  if (key === 'j') {
    event.preventDefault();
    if (current()) showTerminal(el.terminalPanel.hidden);
    return;
  }

  if (key === 'e') {
    event.preventDefault();
    if (current()) {
      if (el.filePanel.hidden) openFiles(current().filesPath || '');
      else closeFiles();
    }
    return;
  }

  if (key === 'f' && current()) {
    event.preventDefault();
    el.filterToggle.click();
    el.sessionFilter.focus();
    el.sessionFilter.select();
  }
});

/* ---- Composer completion: @ finds files, / finds commands ---- */

const completion = { kind: '', items: [], index: 0, start: 0, end: 0, query: '' };
let completionTimer = 0;

function completionOpen() {
  return !el.completions.hidden && completion.items.length > 0;
}

function applyCustomCss(css) {
  let node = document.getElementById('customCss');
  if (!node) {
    node = document.createElement('style');
    node.id = 'customCss';
    document.head.appendChild(node);
  }

  node.textContent = css || DEFAULT_CSS;
  app.customCss = css || '';
}

function closeCompletion() {
  completion.items = [];
  completion.kind = '';
  el.completions.hidden = true;
  el.completions.innerHTML = '';
}

function queueCompletion() {
  const value = el.input.value;
  const caret = el.input.selectionStart ?? value.length;
  const before = value.slice(0, caret);

  if (value.startsWith('/') && !value.slice(0, caret).includes(' ')) {
    requestCommands(before.slice(1));
    return;
  }

  const match = /(^|\s)@([^\s@]*)$/.exec(before);
  const session = current();
  if (!match || !session) {
    closeCompletion();
    return;
  }

  const query = match[2];
  completion.kind = 'file';
  completion.start = caret - query.length - 1;
  completion.end = caret;
  completion.query = query;

  window.clearTimeout(completionTimer);
  completionTimer = window.setTimeout(() => {
    send({ type: 'complete_files', key: session.key, query });
  }, 120);
}

function requestCommands(prefix) {
  const session = current();
  if (!session) {
    closeCompletion();
    return;
  }

  completion.kind = 'command';
  completion.start = 0;
  completion.end = (el.input.selectionStart ?? prefix.length + 1);
  completion.query = prefix;

  const items = (session.commands || []).filter((command) =>
    String(command.name || '').toLowerCase().startsWith(prefix.toLowerCase()));
  renderCompletions(items);

  if (!session.commands) {
    send({ type: 'list_commands', key: session.key });
  }
}

function renderCompletions(items) {
  completion.items = items.slice(0, 60);
  completion.index = 0;

  if (!completion.items.length) {
    el.completions.innerHTML =
      '<div class="empty-hint">' +
      (completion.kind === 'command' ? '这里没有匹配的命令' : '没有匹配的文件') +
      '</div>';
    el.completions.hidden = false;
    return;
  }

  el.completions.innerHTML = '';
  completion.items.forEach((item, index) => {
    const row = document.createElement('button');
    row.className = 'completion-item' + (index === 0 ? ' is-active' : '');

    if (completion.kind === 'file') {
      row.innerHTML =
        '<span class="path">' + escapeHtml(item.path) + '</span>' +
        '<span class="kind">' + (item.dir ? '目录' : '文件') + '</span>';
    } else {
      row.innerHTML =
        '<span class="path">/' + escapeHtml(item.name || '') + '</span>' +
        '<span class="desc">' + escapeHtml(item.description || '') + '</span>' +
        '<span class="kind">' + escapeHtml(item.source || '') + '</span>';
    }

    row.addEventListener('mousedown', (event) => {
      event.preventDefault();
      completion.index = index;
      acceptCompletion();
    });
    el.completions.appendChild(row);
  });

  el.completions.hidden = false;
}

function moveCompletion(step) {
  const count = completion.items.length;
  if (!count) return;
  completion.index = (completion.index + step + count) % count;
  [...el.completions.querySelectorAll('.completion-item')].forEach((node, index) => {
    node.classList.toggle('is-active', index === completion.index);
    if (index === completion.index) node.scrollIntoView({ block: 'nearest' });
  });
}

function acceptCompletion() {
  const item = completion.items[completion.index];
  if (!item) {
    closeCompletion();
    return;
  }

  const value = el.input.value;
  const before = value.slice(0, completion.start);
  const after = value.slice(completion.end);
  const insert = completion.kind === 'file' ? '@' + item.path : '/' + item.name + ' ';

  el.input.value = before + insert + after;
  const caret = (before + insert).length;
  el.input.setSelectionRange(caret, caret);
  el.input.focus();
  closeCompletion();
  autoGrow();

  if (item.dir) {
    queueCompletion();
  }
}

/** Stopping only takes effect once Core acknowledges it; show "stopping" in between so the click does not look ignored. */
function requestStop(session) {
  if (!session) return;
  if (stopPending && stopPending.key === session.key) return;
  // The turn is actually over: say so instead of leaving the user guessing at a button that does nothing.
  if (!session.streaming) {
    toast('这一轮已经结束了');
    return;
  }

  send({ type: 'abort', key: session.key });

  const pending = { key: session.key, handle: statusToast('正在停止') };
  stopPending = pending;

  // If Core never answers, do not let the ring spin forever.
  window.setTimeout(() => {
    if (stopPending !== pending) return;
    stopPending = null;
    pending.handle.update('还没停下来，可以再点一次', 'warning');
  }, 15000);
}

let stopPending = null;

el.sendBtn.addEventListener('click', () => {
  const session = current();
  if (session && session.streaming) {
    requestStop(session);
    return;
  }
  submitPrompt();
});

function exportMarkdown() {
  const session = current();
  if (!session) return;

  const title = (session.state && session.state.sessionName) || '对话';
  const lines = [
    '# ' + title,
    '',
    '- 工作区：`' + (session.cwd || '') + '`',
    '- 导出时间：' + new Date().toLocaleString('zh-CN'),
    '',
  ];

  for (const item of session.items) {
    if (item.kind === 'user') {
      lines.push('## 我', '', item.text || '（图片）', '');
      continue;
    }

    if (item.kind !== 'assistant') continue;

    const text = item.blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('\n\n')
      .trim();
    if (text) {
      lines.push('## 助手', '', text, '');
    }

    for (const block of item.blocks.filter((entry) => entry.type === 'toolCall')) {
      lines.push('> `' + block.name + '` ' + toolSummary(block), '');
    }
  }

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = title.replace(/[\\/:*?"<>|]/g, '_').slice(0, 60) + '.md';
  link.click();
  URL.revokeObjectURL(link.href);
  toast('已导出为 Markdown');
}

el.exportBtn.addEventListener('click', exportMarkdown);

/* ------------------------------------------------------------------ *
 * Terminal: one persistent shell per conversation; output is broadcast by Core
 * ------------------------------------------------------------------ */

const terminal = { history: [], cursor: -1 };

function terminalText(session) {
  if (!session) return '';
  if (session.terminalText === undefined) session.terminalText = '';
  return session.terminalText;
}

function appendTerminal(text) {
  const session = current();
  if (!session) return;

  const body = el.terminalBody;
  const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 24;

  session.terminalText = (terminalText(session) + text).slice(-200000);
  body.textContent = session.terminalText;
  body.scrollTop = atBottom ? body.scrollHeight : body.scrollTop;
}

function showTerminal(visible) {
  el.terminalPanel.hidden = !visible;
  if (!visible) return;

  const session = current();
  if (session) {
    el.terminalBody.textContent = terminalText(session);
    el.terminalBody.scrollTop = el.terminalBody.scrollHeight;
    send({ type: 'terminal_start', key: session.key });
  }

  el.terminalInput.focus();
}

function runTerminalLine() {
  const session = current();
  const line = el.terminalInput.value;
  if (!session || !line.trim()) return;

  terminal.history.push(line);
  terminal.cursor = terminal.history.length;
  el.terminalInput.value = '';

  // PowerShell does not echo commands when reading stdin, so the UI adds the line itself.
  appendTerminal('> ' + line + '\n');
  send({ type: 'terminal_input', key: session.key, text: line });
}

el.terminalBtn.addEventListener('click', () => showTerminal(el.terminalPanel.hidden));

/* ------------------------------------------------------------------ *
 * Workspace files: read-only browsing and preview
 * ------------------------------------------------------------------ */

function openFiles(path) {
  const session = current();
  if (!session) return;

  el.filePanel.hidden = false;
  document.querySelector('.main').classList.add('files-open');
  paintFilesPath(path);
  el.filesBody.innerHTML = '<div class="files-note">读取中…</div>';
  session.filesPath = path;
  send({ type: 'list_dir', key: session.key, path });
}

/*
 * The path line in the panel header: split on "/", click a segment to jump to that level
 * (like the Explorer address bar). The up button only goes one level; at the top it has
 * nowhere to go, so it greys out and waits.
 */
let filesViewPath = '';

function paintFilesPath(path) {
  filesViewPath = String(path || '').replace(/\\/g, '/').replace(/^\/+/, '');
  el.filesPath.textContent = '';
  el.filesPath.title = '/' + filesViewPath;

  const root = document.createElement('button');
  root.type = 'button';
  root.className = 'files-crumb' + (filesViewPath ? '' : ' current');
  root.textContent = '/';
  root.title = '工作区根目录';
  root.addEventListener('click', () => openFiles(''));
  el.filesPath.append(root);

  const parts = filesViewPath.split('/').filter(Boolean);
  let walked = '';
  parts.forEach((part, index) => {
    walked = walked ? walked + '/' + part : part;

    // The root segment is "/" itself, so no separator before the first segment (otherwise it reads "/ / src").
    if (index > 0) {
      const sep = document.createElement('span');
      sep.className = 'files-crumb sep';
      sep.textContent = '/';
      el.filesPath.append(sep);
    }

    const crumb = document.createElement('button');
    crumb.type = 'button';
    crumb.className = 'files-crumb' + (index === parts.length - 1 ? ' current' : '');
    crumb.textContent = part;
    crumb.title = '/' + walked;
    const target = walked;
    crumb.addEventListener('click', () => openFiles(target));
    el.filesPath.append(crumb);
  });

  syncFilesUp();
}

function syncFilesUp() {
  const atRoot = filesViewPath.split('/').filter(Boolean).length === 0;
  el.filesUp.disabled = atRoot;
  el.filesUp.title = atRoot ? '已经在最上层' : '上一级';
  el.filesUp.setAttribute('aria-label', el.filesUp.title);
}

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return Math.round(bytes / 1024) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function renderListing(message) {
  el.filesBody.innerHTML = '';

  if (!message.exists) {
    el.filesBody.innerHTML = '<div class="files-note">这个目录不在了</div>';
    return;
  }

  if (!message.items.length) {
    el.filesBody.innerHTML = '<div class="files-note">空目录</div>';
    return;
  }

  for (const item of message.items) {
    const row = document.createElement('button');
    row.className = 'files-row';
    row.innerHTML =
      '<span class="mark">' + (item.dir ? '▸' : '·') + '</span>' +
      '<span class="name">' + escapeHtml(item.name) + '</span>' +
      '<span class="meta">' + (item.dir ? '' : escapeHtml(formatSize(item.size))) + '</span>';

    row.addEventListener('click', () => {
      if (item.dir) {
        openFiles(item.path);
        return;
      }

      const session = current();
      if (!session) return;
      paintFilesPath(item.path);
      el.filesBody.innerHTML = '<div class="files-note">读取中…</div>';
      send({ type: 'read_file', key: session.key, path: item.path });
    });

    el.filesBody.appendChild(row);
  }
}

function renderFileContent(message) {
  el.filesBody.innerHTML = '';

  if (message.text === null || message.text === undefined) {
    const note = document.createElement('div');
    note.className = 'files-note';
    note.textContent = message.reason || '打不开这个文件';
    el.filesBody.appendChild(note);
    return;
  }

  const pre = document.createElement('pre');
  pre.className = 'files-preview';
  pre.textContent = message.text;
  el.filesBody.appendChild(pre);
  el.filesBody.scrollTop = 0;
}

el.filesBtn.addEventListener('click', () => {
  if (!el.filePanel.hidden) {
    closeFiles();
    return;
  }

  const session = current();
  openFiles(session?.filesPath || '');
});

el.filesClose.addEventListener('click', () => closeFiles());

function closeFiles() {
  el.filePanel.hidden = true;
  document.querySelector('.main').classList.remove('files-open');
}

el.filesUp.addEventListener('click', () => {
  const session = current();
  if (!session) return;
  const parts = filesViewPath.split('/').filter(Boolean);
  if (!parts.length) return;
  parts.pop();
  openFiles(parts.join('/'));
});
el.terminalClose.addEventListener('click', () => showTerminal(false));
el.terminalClear.addEventListener('click', () => {
  const session = current();
  if (session) session.terminalText = '';
  el.terminalBody.textContent = '';
});

el.terminalStop.addEventListener('click', () => {
  const session = current();
  if (session) send({ type: 'terminal_stop', key: session.key });
});

el.terminalInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    runTerminalLine();
    return;
  }

  if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    if (!terminal.history.length) return;
    event.preventDefault();
    terminal.cursor = Math.max(0, Math.min(terminal.history.length, terminal.cursor + (event.key === 'ArrowUp' ? -1 : 1)));
    el.terminalInput.value = terminal.cursor === terminal.history.length ? '' : terminal.history[terminal.cursor];
    return;
  }

  if (event.key === 'Escape') {
    event.preventDefault();
    showTerminal(false);
  }
});

/**
 * Draw the message in the thread first, then send. Waiting for Pi to take it (measured
 * 3-4s) makes it look stuck; the delivery detail is not something to expose. When Core
 * receives the real user message it swaps this echo for the real one.
 */
function echoPrompt(session, text, images, payloadImages) {
  if (!session) return;
  app.echoSeq = (app.echoSeq || 0) + 1;
  const item = {
    id: 'echo' + app.echoSeq,
    kind: 'user',
    text,
    images: images || [],
    payloadImages: payloadImages || [],
    ts: Date.now(),
    echo: true,
    state: 'sending',
  };

  dropNoticeSlots(session, session.key, ['error']);
  session.items.push(item);
  session.streaming = true;
  session.sentAt = Date.now();

  if (session === current()) {
    patchItem(item);
    scrollToBottom(true);
    renderComposerState();
  }
}

/** The small ring left of the bubble: spinning = not acknowledged yet, fading = acknowledged, red = not sent. */
function sendStateNode(item) {
  if (item.state === 'failed') {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'send-state is-failed';
    button.title = '没有发出去';
    button.setAttribute('aria-label', '没有发出去，点一下处理');
    button.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true">'
      + '<circle cx="8" cy="8" r="7" fill="currentColor"/>'
      + '<path d="M8 4.3v4.8" stroke="#fff" stroke-width="1.7" stroke-linecap="round"/>'
      + '<circle cx="8" cy="11.4" r="1" fill="#fff"/></svg>';
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      askResend(item);
    });
    return button;
  }

  const dot = document.createElement('span');
  dot.className = 'send-state ' + (item.state === 'sent' ? 'is-sent' : 'is-sending');
  return dot;
}

/** Clicking the red ring after a failed send: resend, delete, or leave it for later. */
function askResend(item) {
  closeModal();

  const card = document.createElement('div');
  card.className = 'modal';

  const title = document.createElement('h3');
  title.textContent = '这条没发出去';
  card.appendChild(title);

  const preview = document.createElement('p');
  preview.className = 'modal-hint';
  preview.textContent = item.text.length > 90 ? item.text.slice(0, 90) + '…' : item.text;
  card.appendChild(preview);

  const actions = document.createElement('div');
  actions.className = 'modal-actions';

  const cancel = document.createElement('button');
  cancel.className = 'ghost-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', closeModal);

  const remove = document.createElement('button');
  remove.className = 'ghost-btn danger';
  remove.textContent = '删除这条';
  remove.addEventListener('click', () => {
    closeModal();
    const session = current();
    if (!session) return;
    session.items = session.items.filter((entry) => entry !== item);
    renderThread(true);
  });

  const again = document.createElement('button');
  again.className = 'primary-btn';
  again.textContent = '重新发送';
  again.addEventListener('click', () => {
    closeModal();
    retryEcho(item);
  });

  actions.append(cancel, remove, again);
  card.appendChild(actions);

  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
  again.focus();
}

/** Resend a failed one: spin the ring back up, then send the original content again. */
function retryEcho(item) {
  const session = current();
  if (!session) return;

  item.state = 'sending';
  session.streaming = true;
  patchItem(item);
  renderComposerState();

  const message = { type: 'prompt', key: session.key, message: item.text };
  if (item.payloadImages && item.payloadImages.length) {
    message.images = item.payloadImages;
  }
  send(message);
}

/** Report failure: turn the unacknowledged bubble red and keep it, so the user decides whether to resend or delete. */
function markEchoesFailed(key) {
  const session = key ? app.byKey.get(key) : current();
  if (!session) return;

  let touched = false;
  for (const item of session.items) {
    if (!item.echo || item.state !== 'sending') continue;
    item.state = 'failed';
    touched = true;
    if (session === current()) patchItem(item);
  }

  if (!touched) return;
  if (!session.liveId) {
    session.streaming = false;
    renderComposerState();
  }
}

function fileMetaText(attachment) {
  const parts = [];
  if (Number(attachment.size) > 0) parts.push('大小 ' + formatBytes(attachment.size));
  if (attachment.mimeType) parts.push('类型 ' + attachment.mimeType);
  return parts.join('，');
}

/**
 * Splits attachments into what the prompt can carry.
 *
 * Images become image blocks. Files cannot: Pi's prompt takes text and images only, so a file is
 * named in the text and Pi reads it with its own tools. A path is all Pi needs; without one the
 * file is still named with its size and type so the model knows it exists.
 */
function composePromptMessage(text, attachments) {
  const list = attachments || [];
  const images = list
    .filter((attachment) => attachment.kind !== 'file')
    .map((attachment) => ({
      type: 'image',
      data: attachment.data,
      mimeType: attachment.mimeType,
    }));

  const files = list.filter((attachment) => attachment.kind === 'file');
  if (!files.length) {
    return { text, images };
  }

  const references = files.map((attachment) => {
    if (attachment.path) {
      return '- ' + attachment.path;
    }
    const detail = fileMetaText(attachment);
    return '- ' + attachment.name + '（无路径' + (detail ? '，' + detail : '') + '）';
  });

  return {
    text: (text ? text + '\n\n' : '') + '需要读取这些文件：\n' + references.join('\n'),
    images,
  };
}

function submitPrompt() {
  const text = el.input.value.trim();

  // Editing a queued entry: Enter saves it back, it does not send a new message.
  if (queueEditId) {
    const id = queueEditId;
    if (!text) {
      finishQueueEdit();
      return;
    }
    send({ type: 'queue_edit', key: app.currentKey, id, message: text });
    finishQueueEdit();
    return;
  }

  if (!text) return;

  const session = current();
  if (!session) {
    const cwd = app.lastCwd || app.activeCwd;
    if (!cwd) {
      askCwd();
      return;
    }

    app.pendingPrompt = text;
    el.input.value = '';
    autoGrow();
    startSession(cwd);
    return;
  }

  const message = {
    type: 'prompt',
    key: session.key,
    message: text,
  };

  const composed = composePromptMessage(message.message, app.attachments);
  message.message = composed.text;
  if (composed.images.length) {
    message.images = composed.images;
  }

  // Queued text never joins the thread; it is visible only in the pending panel. When idle the message is drawn immediately.
  if (!session.streaming) {
    const previewImages = app.attachments
      .filter((attachment) => attachment.kind !== 'file')
      .map((attachment) => attachment.dataUrl)
      .filter(Boolean);
    echoPrompt(session, composed.text, previewImages, message.images || []);
  }

  send(message);
  // A just-sent conversation jumps to the top of the sidebar, so scroll the list back up too: otherwise an old conversation sitting lower hides your own message.
  app.pendingListTop = true;
  el.sessionList.scrollTop = 0;
  el.input.value = '';
  // Once sent it is no longer a draft: switching back must not resurrect it.
  app.drafts.delete(session.key);
  app.attachmentDrafts.delete(session.key);
  app.attachments = [];
  renderAttachments();
  autoGrow();
}

el.attachBtn.addEventListener('click', () => el.fileInput.click());

// The number on the ring is only in the tooltip; phones have no hover, so a tap must also read out the exact value.
if (el.ctxRing) {
  el.ctxRing.addEventListener('click', () => {
    const session = current();
    const usage = session && session.stats && session.stats.contextUsage;
    if (!usage || usage.percent == null) return;
    const numbers = contextNumbers(usage);
    toast('上下文已用 ' + numbers.percent + '%：' + numbers.used + 'k / ' + numbers.total + 'k tokens');
  });
}

el.fileInput.addEventListener('change', async () => {
  const files = [...el.fileInput.files];
  el.fileInput.value = '';
  await addFiles(files, []);
});

/* In the desktop shell the picker returns paths and the native drag and drop suppresses the browser
 * events entirely, so neither can go through File objects. Both are routed to addPaths instead. */
if (window.__TAURI__) {
  el.attachBtn.onclick = async (event) => {
    event.preventDefault();
    try {
      const paths = await window.__TAURI__.core.invoke('pick_files');
      addPaths(paths || []);
    } catch {
      el.fileInput.click();
    }
  };

  window.__TAURI__.window.getCurrentWindow().onDragDropEvent((event) => {
    const payload = event && event.payload;
    if (!payload) return;
    if (payload.type === 'over') {
      document.body.classList.add('dragging');
    } else if (payload.type === 'drop') {
      document.body.classList.remove('dragging');
      addPaths(payload.paths);
    } else {
      document.body.classList.remove('dragging');
    }
  });
}

/* Context menu on path links.
 * The browser menu (open in new window / save link as / copy link) is meaningless for file
 * paths, and href is # anyway, so it is replaced with our own entries.
 * -------------------------------------------------------------------- */

let pathMenu = null;

function closePathMenu() {
  if (!pathMenu) return;
  pathMenu.remove();
  pathMenu = null;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('已复制');
  } catch (error) {
    toast('复制失败：' + (error && error.message ? error.message : '浏览器不让用剪贴板'), 'error');
  }
}

function pathMenuItems(path, invoke) {
  const items = [];

  items.push({ label: '打开', run: () => revealPath(path) });

  if (invoke) {
    items.push({
      label: '打开所在目录',
      run: () => invoke('reveal_in_explorer', { path }).catch((error) => toast(String(error), 'error')),
    });
  }

  items.push({ separator: true });
  items.push({ label: '复制路径', run: () => copyText(path) });

  if (invoke) {
    items.push({
      label: '复制文件',
      run: () => invoke('copy_file', { path })
        .then(() => toast('已复制文件，可以直接粘贴'))
        .catch((error) => toast(String(error), 'error')),
    });
  }

  return items;
}

function showPathMenu(x, y, path) {
  closePathMenu();

  const invoke = clientInvoke();
  const node = document.createElement('div');
  node.className = 'ctx-menu';
  node.setAttribute('role', 'menu');

  pathMenuItems(path, invoke).forEach((item) => {
    if (item.separator) {
      const line = document.createElement('div');
      line.className = 'ctx-sep';
      node.appendChild(line);
      return;
    }

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ctx-item';
    button.textContent = item.label;
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      closePathMenu();
      item.run();
    });
    node.appendChild(button);
  });

  document.body.appendChild(node);

  const box = node.getBoundingClientRect();
  const left = Math.min(x, window.innerWidth - box.width - 8);
  const top = Math.min(y, window.innerHeight - box.height - 8);
  node.style.left = Math.max(8, left) + 'px';
  node.style.top = Math.max(8, top) + 'px';

  pathMenu = node;
}

function previewInlineFile(attachment) {
  closePathMenu();
  closeModal();

  const card = document.createElement('div');
  card.className = 'modal';
  const title = document.createElement('h3');
  title.textContent = attachment.name || '未命名文件';
  card.appendChild(title);
  if (typeof attachment.text === 'string') {
    const preview = document.createElement('pre');
    preview.className = 'modal-text-preview';
    preview.textContent = attachment.text;
    card.appendChild(preview);
  } else {
    const detail = attachment.detail || fileMetaText(attachment);
    const note = document.createElement('div');
    note.className = 'modal-message';
    note.textContent = (detail ? detail + '\n' : '') + '没有本机路径，模型只会收到文件名与文件信息。';
    card.appendChild(note);
  }
  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'ghost-btn';
  close.textContent = '关闭';
  close.addEventListener('click', closeModal);
  actions.appendChild(close);
  card.appendChild(actions);

  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
}

function openImageZoom(src) {
  if (!src) return;
  closePathMenu();
  closeSessionMenu();
  const existing = document.querySelector('.image-zoom');
  if (existing) existing.remove();

  const overlay = document.createElement('div');
  overlay.className = 'image-zoom';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');

  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'image-zoom-close';
  close.title = '关闭';
  close.setAttribute('aria-label', '关闭');
  close.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
  close.addEventListener('click', (event) => {
    event.stopPropagation();
    overlay.remove();
  });

  const image = document.createElement('img');
  image.src = src;
  image.alt = '';
  image.addEventListener('click', (event) => event.stopPropagation());

  overlay.append(close, image);
  overlay.addEventListener('click', () => overlay.remove());
  document.body.appendChild(overlay);
}

function closeImageZoom() {
  const overlay = document.querySelector('.image-zoom');
  if (!overlay) return false;
  overlay.remove();
  return true;
}

/**
 * Context menu on a sidebar conversation: "refresh" makes that conversation Pi re-read
 * agents / skills / prompts / extensions (no Core restart after editing AGENTS.md or a
 * skill); "rename conversation" moved here from the top-right corner.
 */
let sessionMenu = null;

function closeSessionMenu() {
  if (!sessionMenu) return;
  sessionMenu.remove();
  sessionMenu = null;
}

function showSessionMenu(x, y, conversation) {
  closeSessionMenu();
  const node = document.createElement('div');
  node.className = 'ctx-menu';
  node.setAttribute('role', 'menu');

  const addItem = (label, run) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'ctx-item';
    button.setAttribute('role', 'menuitem');
    button.textContent = label;
    button.addEventListener('click', (event) => {
      event.stopPropagation();
      closeSessionMenu();
      run();
    });
    node.appendChild(button);
  };

  const entry = app.byKey.get(conversation.id);
  // Reloads every idle conversation, not only this one: one Pi subprocess per conversation means
  // a conversation that was not reloaded keeps answering from the AGENTS.md it read at startup.
  addItem('刷新', () => {
    send({ type: 'reload_session', key: conversation.id });
    toast('正在让空闲对话重新加载 agents、skills 与扩展…', 'info');
  });
  addItem('重命名对话', () => {
    const session = entry || current();
    if (session && session.key === conversation.id) {
      renameConversation(session);
      return;
    }
    // Right-clicked a conversation that is not the current one: rename in the database only, leave the visible title alone.
    askRenameById(conversation);
  });

  document.body.appendChild(node);
  const box = node.getBoundingClientRect();
  node.style.left = Math.max(8, Math.min(x, window.innerWidth - box.width - 8)) + 'px';
  node.style.top = Math.max(8, Math.min(y, window.innerHeight - box.height - 8)) + 'px';
  sessionMenu = node;
}

function askRenameById(conversation) {
  closeModal();
  const card = document.createElement('div');
  card.className = 'modal';
  const title = document.createElement('h3');
  title.textContent = '给这个对话改个名字';
  card.appendChild(title);
  const input = document.createElement('input');
  input.type = 'text';
  input.value = conversation.title || '';
  card.appendChild(input);
  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'ghost-btn';
  cancel.textContent = '取消';
  cancel.addEventListener('click', closeModal);
  const save = document.createElement('button');
  save.type = 'button';
  save.className = 'primary-btn';
  save.textContent = '保存';
  const commit = () => {
    const next = input.value.trim();
    if (!next) {
      toast('名字不能是空的', 'warning');
      return;
    }
    closeModal();
    send({ type: 'rename_conversation', id: conversation.id, title: next });
  };
  save.addEventListener('click', commit);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') commit();
  });
  actions.append(cancel, save);
  card.appendChild(actions);
  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
  setTimeout(() => {
    input.focus();
    input.select();
  }, 0);
}

document.addEventListener('contextmenu', (event) => {
  const link = event.target.closest('.link-path');
  if (!link || !link.dataset.path) return;

  event.preventDefault();
  showPathMenu(event.clientX, event.clientY, link.dataset.path);
});

document.addEventListener('click', () => {
  closePathMenu();
  closeSessionMenu();
});
document.addEventListener('scroll', () => {
  closePathMenu();
  closeSessionMenu();
}, true);
window.addEventListener('resize', () => {
  closePathMenu();
  closeSessionMenu();
});
window.addEventListener('blur', () => {
  closePathMenu();
  closeSessionMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  if (closeImageZoom()) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }
  const had = pathMenu || sessionMenu;
  closePathMenu();
  closeSessionMenu();
  if (had) event.stopPropagation();
}, true);

document.addEventListener('click', (event) => {
  const pathLink = event.target.closest('.link-path');
  if (pathLink) {
    event.preventDefault();
    revealPath(pathLink.dataset.path);
    return;
  }

  // URLs in the body: the shell opens its own browser; in a browser, default behaviour.
  const outLink = event.target.closest('.md a[href], .msg a[href]');
  const href = outLink && outLink.getAttribute('href');
  if (href && /^https?:/i.test(href)) {
    event.preventDefault();
    openUrl(href);
    return;
  }

  const zoomTarget = event.target.closest('img[data-zoom], .msg .md img');
  if (zoomTarget) {
    event.preventDefault();
    openImageZoom(zoomTarget.src);
  }
});

document.addEventListener('click', async (event) => {
  const button = event.target.closest('.code-copy');
  if (!button) return;
  event.preventDefault();
  const code = decodeURIComponent(button.dataset.code || '');

  try {
    await navigator.clipboard.writeText(code);
  } catch {
    const area = document.createElement('textarea');
    area.value = code;
    document.body.appendChild(area);
    area.select();
    document.execCommand('copy');
    area.remove();
  }

  button.textContent = '已复制';
  window.setTimeout(() => { button.textContent = '复制'; }, 1200);
});

el.content.addEventListener('scroll', () => {
  const distance = el.content.scrollHeight - el.content.scrollTop - el.content.clientHeight;
  el.jumpBottom.hidden = distance < 200;
});

el.jumpBottom.addEventListener('click', () => {
  el.content.scrollTo({ top: el.content.scrollHeight, behavior: 'smooth' });
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  // Another device may have changed things; reconcile when switching back.
  send({ type: 'list_conversations' });
  const session = current();
  if (session) send({ type: 'refresh_state', key: session.key });
});

document.addEventListener('paste', (event) => {
  const files = [...(event.clipboardData?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  addFiles(files, clipboardPaths(event.clipboardData));
});

/**
 * Browsers expose no path for pasted files. Copying a file inside the shell can carry one, so read
 * whatever the clipboard offers instead of assuming there is never a path.
 */
function clipboardPaths(data) {
  const paths = [];
  for (let index = 0; index < (data?.files || []).length; index += 1) {
    paths.push('');
  }
  return paths;
}

let dragDepth = 0;
document.addEventListener('dragenter', (event) => {
  if (![...(event.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth += 1;
  document.body.classList.add('dragging');
});

document.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) document.body.classList.remove('dragging');
});

document.addEventListener('dragover', (event) => {
  if ([...(event.dataTransfer?.types || [])].includes('Files')) event.preventDefault();
});

document.addEventListener('drop', async (event) => {
  const files = [...(event.dataTransfer?.files || [])];
  if (!files.length) return;
  event.preventDefault();
  dragDepth = 0;
  document.body.classList.remove('dragging');
  await addFiles(files, []);
});

/**
 * Screenshots are often 4K and make a conversation heavy. Anything over 1600px is scaled
 * down proportionally; transparent images stay PNG, everything else becomes JPEG.
 */
async function prepareImage(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

  const mimeType = file.type || 'image/png';
  if (mimeType === 'image/gif') {
    return { dataUrl, mimeType };
  }

  const image = await new Promise((resolve) => {
    const probe = new Image();
    probe.onload = () => resolve(probe);
    probe.onerror = () => resolve(null);
    probe.src = dataUrl;
  });

  if (!image) {
    return { dataUrl, mimeType };
  }

  const longest = Math.max(image.width, image.height);
  if (longest <= 1600 && file.size < 1.5 * 1024 * 1024) {
    return { dataUrl, mimeType };
  }

  const scale = Math.min(1, 1600 / longest);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);

  const output = mimeType === 'image/png' ? 'image/png' : 'image/jpeg';
  return { dataUrl: canvas.toDataURL(output, 0.9), mimeType: output };
}

/**
 * One entry point for paste, drop and the picker, so all three behave the same.
 *
 * Images become image blocks and travel with the prompt as before. Everything else is a file:
 * Pi's prompt takes text and images only, so a file is passed as its path and Pi reads it with
 * its own tools. Only the desktop shell can see a path (the browser hides it); without one the
 * prompt still names the file with its size and type, leaving how to handle it to the model.
 *
 * Paths may be supplied separately: the shell's native drop reports paths, the picker returns
 * them in order, while drag and drop inside a browser has none.
 */
async function addFiles(files, paths) {
  const list = [...files];
  if (!list.length) return;

  for (let index = 0; index < list.length; index += 1) {
    const file = list[index];
    const path = paths && paths[index] ? paths[index] : '';

    if ((file.type || '').startsWith('image/')) {
      const prepared = await prepareImage(file);
      const comma = prepared.dataUrl.indexOf(',');
      app.attachments.push({
        kind: 'image',
        name: file.name || '粘贴的图片',
        mimeType: prepared.mimeType,
        data: prepared.dataUrl.slice(comma + 1),
        dataUrl: prepared.dataUrl,
      });
      continue;
    }

    app.attachments.push({
      kind: 'file',
      name: file.name || (path ? path.split(/[\\/]/).pop() : '未命名文件'),
      path,
      size: file.size || 0,
      mimeType: file.type || '',
    });
  }

  renderAttachments();
  el.input.focus();
}

/**
 * The desktop shell reports real paths, both from its picker and from its native drag and drop
 * (which also suppresses the browser events, so the page never sees those drops). A path is the
 * best thing to hand Pi, so those entries skip the content entirely.
 */
function addPaths(paths) {
  const list = (paths || []).filter((path) => typeof path === 'string' && path.trim());
  if (!list.length) return;

  const known = new Set(app.attachments.map((attachment) => attachment.path).filter(Boolean));
  for (const path of list) {
    if (known.has(path)) continue;
    known.add(path);
    app.attachments.push({
      kind: 'file',
      name: path.split(/[\\/]/).pop() || path,
      path,
      size: 0,
      mimeType: '',
    });
  }

  renderAttachments();
  el.input.focus();
}

/* ------------------------------------------------------------------ *
 * Host message dispatch
 * ------------------------------------------------------------------ */

let pendingCwd = '';

function dispatch(message) {
  // Any message carrying a conversation id counts as a sign of life: that is how the UI tells "working" from "stuck".
  if (typeof message.key === 'string' && message.key) touchSession(message.key);

  switch (message.type) {
    case 'hello':
      if (message.center) {
        app.centerName = message.center;
        if (transport.connected) setConnectionState('已连接', true);
      }
      if (message.data) {
        app.storePath = message.data;
      }
      if (message.version) {
        app.centerVersion = message.version;
      }
      if (Array.isArray(message.agents)) {
        app.agents = message.agents;
        app.agent = message.agents[0] || null;
      }
      // The sidebar count must exist from the start, not only after opening the page.
      if (!app.skills) requestSkills();
      if (!app.extensions) requestExtensions();
      if (message.listen) {
        app.listen = message.listen;
      }
      if (message.css !== undefined) {
        applyCustomCss(message.css || '');
      }
      if (!app.currentKey) renderHeader();
      if (Array.isArray(message.workspaces)) {
        app.recentWorkspaces = message.workspaces;
      }
      if (app.agent && app.agent.ready === false) {
        toast(`Seven Station Core 那台机器上没找到 ${app.agent.name}，先把 ${app.agent.name} 装好再开始对话。`, 'warning');
      }
      break;

    case 'path_check': {
      // Hint only, never block: Core validates the directory when creating the conversation anyway.
      const hint = el.modal.querySelector('.modal-hint');
      if (hint) {
        hint.textContent = message.exists ? '' : message.reason || '';
      }
      break;
    }

    case 'browse_dir':
      renderDirListing(message);
      break;

    case 'skills':
      app.skills = message;
      el.skillsCount.textContent = String((message.items || []).length);
      if (app.view === 'skills') renderPage('skills');
      break;

    case 'update_job':
      handleUpdateJob(message);
      break;

    case 'updates':
      app.updates = message;
      renderUpdateStrip();
      renderNavUpdate();
      // The extensions page also draws update state (inline badge): redraw when the snapshot arrives, so nobody has to refresh by hand.
      if (app.view === 'settings' || app.view === 'extensions') renderPage(app.view);
      break;

    case 'extensions':
      app.extensions = message;
      el.extensionsCount.textContent = String((message.packages || []).length);
      if (app.view === 'extensions') renderPage('extensions');
      break;

    case 'css':
      applyCustomCss(message.css || '');
      break;

    case 'log_tail': {
      app.logTail = message;
      if (app.view !== 'settings') {
        switchView('settings');
      }
      const box = document.getElementById('logTailBox');
      if (box) {
        box.textContent = message.text || '（空）';
      }
      break;
    }

    case 'search_results':
      if (message.query !== app.filter.trim()) break;
      app.searchResults = { query: message.query, items: message.items || [] };
      renderSessionList();
      break;

    case 'conversation_list': {
      const previous = app.sessions;
      app.sessions = message.items || [];
      if (Array.isArray(message.workspaces)) {
        app.recentWorkspaces = message.workspaces;
      }
      // Another device may have deleted the conversation this one is showing. Only act when it was
      // in the list before: a conversation that was just created is not in the previous one either.
      const openKey = app.currentKey;
      if (
        openKey &&
        previous.some((item) => item.id === openKey) &&
        !app.sessions.some((item) => item.id === openKey)
      ) {
        app.currentKey = null;
        app.byKey.delete(openKey);
        rememberConversation(null);
        app.attachments = [];
        renderAttachments();
        showWorkspace(false);
        renderSessionList();
        toast('这个对话已在另一台设备上删除', 'warning');
        break;
      }
      syncStreamingFromList(app.sessions);
      renderSessionList();
      restoreLastConversation();
      // Rebuilding the list does not scroll back to the top by itself; right after sending, restore it once, otherwise an old conversation further down hides your own message.
      if (app.pendingListTop) {
        app.pendingListTop = false;
        el.sessionList.scrollTop = 0;
      }
      break;
    }

    case 'conversation_saved':
      send({ type: 'list_conversations' });
      break;

    case 'resume_resolved':
      if (app.restore) {
        app.restore.commandBusy = false;
        app.restore.commandResult = { item: message.item, cwd: message.cwd };
        if (!message.item) {
          app.restore.commandError = '没找到这段会话';
        }
        renderRestoreDialog();
      }
      break;

    case 'restore_candidates':
      if (app.restore) {
        app.restore.items = message.items || [];
        app.restore.loading = false;
        renderRestoreDialog();
      }
      break;

    case 'restore_progress':
      if (app.restore) {
        app.restore.progress = {
          stage: message.stage || 'read',
          done: Number(message.done) || 0,
          total: Number(message.total) || 0,
          messages: Number(message.messages) || 0,
        };
        updateRestoreProgress(app.restore);
      }
      break;

    case 'session_restored': {
      const state = app.restore;
      if (state) endRestore(state);
      closeModal();
      app.restore = null;
      if (state) {
        const conversation = app.sessions.find((item) => item.id === message.id);
        if (conversation) {
          openSession(conversation);
        } else {
          send({ type: 'list_conversations' });
        }
      }

      if (message.already) {
        toast('这段已在对话库里，已打开');
      } else {
        toast('已恢复 ' + message.messageCount + ' 条消息');
      }
      break;
    }

    case 'conversation_settings': {
      const session = app.byKey.get(message.key);
      if (session) {
        if (typeof message.title === 'string' && message.title) {
          session.state.sessionName = message.title;
        }
        if (message.model) session.state.model = message.model;
        if (message.thinkingLevel) session.state.thinkingLevel = message.thinkingLevel;
      }
      const entry = app.sessions.find((item) => item.id === message.key);
      if (entry && message.title) entry.title = message.title;
      if (message.key === app.currentKey) renderHeader();
      renderSessionList();
      break;
    }


    case 'session_state':
      onSessionState(message);
      break;

    case 'older_messages':
      onOlderMessages(message);
      break;

    case 'dir_listing': {
      if (current()?.key !== message.key) break;
      if (el.filePanel.hidden) break;
      renderListing(message);
      break;
    }

    case 'file_content': {
      if (current()?.key !== message.key) break;
      if (el.filePanel.hidden) break;
      renderFileContent(message);
      break;
    }

    case 'terminal_state': {
      const session = app.byKey.get(message.key);
      if (!session) break;
      session.terminalShell = message.shell || '';
      session.terminalRunning = Boolean(message.running);
      if (current() === session && !el.terminalPanel.hidden) {
        el.terminalShell.textContent = [session.terminalShell, message.cwd].filter(Boolean).join(' · ');
      }
      break;
    }

    case 'terminal_output': {
      if (current()?.key !== message.key) break;
      appendTerminal(message.text || '');
      break;
    }

    case 'terminal_exit': {
      if (current()?.key !== message.key) break;
      appendTerminal('[进程已结束，退出码 ' + message.code + ']\n');
    }

    case 'file_completions': {
      const session = app.byKey.get(message.key);
      if (!session || completion.kind !== 'file') break;
      // Only the last request counts; a slow response that arrives late is dropped.
      if (message.query !== completion.query) break;
      renderCompletions(message.items || []);
      break;
    }

    case 'commands': {
      const session = app.byKey.get(message.key);
      if (!session) break;
      session.commands = message.items || [];
      if (completion.kind === 'command') requestCommands(completion.query);
      if (app.view === 'extensions') requestExtensions();
      break;
    }

    case 'models':
      onModels(message);
      break;

    case 'recent_models':
      // Another conversation or another device picked a model: this list is global, take the new one.
      app.recentModels = Array.isArray(message.items) ? message.items : [];
      if (modelState.open) renderModelPanel();
      break;

    case 'git_status': {
      const session = app.byKey.get(message.key);
      if (session) {
        session.git = message.data || null;
        if (message.key === app.currentKey) {
          renderBranchPill();
          if (gitState.open) {
            gitState.snapshot = session.git;
            renderGitPanel();
            placeGitPanel();
          }
        }
      }
      break;
    }

    case 'stats': {
      const session = app.byKey.get(message.key);
      if (session) {
        session.stats = message.data || null;
        if (message.key === app.currentKey) renderContext();
      }
      break;
    }

    case 'event':
      onEvent(message.key, message.event);
      break;

    case 'queue_state': {
      const session = app.byKey.get(message.key);
      if (session) session.queue = Array.isArray(message.entries) ? message.entries : [];
      if (message.key === app.currentKey) renderQueue();
      break;
    }

    case 'prompt_accepted':
      break;

    case 'process_exit':
      onProcessExit(message);
      break;

    case 'notice':
      toast(message.text || '', message.kind || '');
      break;

    case 'error': {
      setOverlay(null);
      markEchoesFailed(message.key);
      const text = message.message || '这条操作没成功，可以再试一次';
      toast(text, 'error');
      // Command failures leave a card too; a toast that vanishes in seconds is useless when
      // someone later wants to know what the error actually said.
      const item = pushNotice(app.byKey.get(message.key), text, 'error');
      if (item && message.key === app.currentKey) patchItem(item);
      break;
    }

    default:
      break;
  }
}

function onSessionState(message) {
  setOverlay(null);
  const key = message.key;
  const previous = app.byKey.get(key);
  const cwd = message.cwd || (previous && previous.cwd) || pendingCwd || app.pendingCwd || '';
  const session = makeSession(key, message.state, message.messages, cwd);
  session.stats = message.stats || null;
  session.hasMore = Boolean(message.hasMore);
  session.loadingOlder = false;
  session.queue = (message.state && Array.isArray(message.state.queue)) ? message.state.queue : [];
  if (previous) {
    session.levels = previous.levels;
    // Open state follows the conversation: re-pulling state or reconnecting must not collapse expanded steps.
    session.ui = previous.ui;
  }

  // Text typed before a conversation exists (the "pick a workspace" step): do not let it be replaced when the conversation is created, adopt it as its draft.
  if (!app.currentKey && !queueEditId && el.input.value.trim()) {
    app.drafts.set(key, el.input.value);
  }
  rememberDraft();
  app.byKey.set(key, session);
  if (!app.currentKey) resetNewChat();
  app.currentKey = key;
  rememberConversation(key);
  restoreDraft(key);
  app.activeCwd = cwd;
  syncCompactionToasts();
  pendingCwd = '';
  app.pendingCwd = '';

  session.streaming = Boolean(message.state && message.state.isStreaming);
  showWorkspace(true);
  renderThread();
  renderHeader();
  renderComposerState();
  renderSessionList();

  if (!previous || !app.models) {
    send({ type: 'list_models', key });
  }
  // The first open of a conversation is not in the cache and takes this path; if the branch is not queried here, the pill only appears after switching away and back (cache hit).
  requestGitStatus();
  send({ type: 'list_conversations' });

  if (app.pendingPrompt) {
    const text = app.pendingPrompt;
    app.pendingPrompt = '';
    el.input.value = text;
    submitPrompt();
  }
}

/**
 * Messages carry no id, so overlap is detected by role, timestamp and the first part of the content.
 */
function messageFingerprint(message) {
  if (!message) return '';
  const content = JSON.stringify(message.content || '');
  return (message.role || '') + '|' + (message.timestamp || 0) + '|' + content.slice(0, 160);
}

function onOlderMessages(message) {
  const session = app.byKey.get(message.key);
  if (!session) return;
  session.loadingOlder = false;
  session.hasMore = Boolean(message.hasMore);
  const older = Array.isArray(message.messages) ? message.messages : [];
  if (!older.length) {
    if (current() === session) renderThread(true);
    return;
  }

  // Even with the right offset a page can overlap if messages arrived between requests. Trim the
  // repeated tail before prepending so a shifted window never doubles up in the thread.
  let incoming = older;
  const probe = Math.min(incoming.length, session.raw.length, 6);
  for (let n = probe; n > 0; n -= 1) {
    let same = true;
    for (let i = 0; i < n; i += 1) {
      if (messageFingerprint(incoming[incoming.length - n + i]) !== messageFingerprint(session.raw[i])) {
        same = false;
        break;
      }
    }
    if (same) {
      incoming = incoming.slice(0, incoming.length - n);
      break;
    }
  }
  if (!incoming.length) {
    if (current() === session) renderThread(true);
    return;
  }

  session.raw = incoming.concat(session.raw);
  const built = buildItems(session.raw);
  // The message being generated is not in raw yet (it waits for message_end); keep it separately on rebuild.
  if (session.liveId) {
    const live = session.items.find((item) => item.id === session.liveId);
    if (live) built.items.push(live);
  }
  // Unacknowledged echoes are not in raw; re-attach them at the end on rebuild, otherwise the bubble vanishes.
  const pending = session.items.filter((item) => item.echo && item.state !== 'sent');
  session.items = built.items;
  if (pending.length) session.items.push(...pending);
  session.toolIndex = built.toolIndex;
  session.seq = session.items.length;
  if (current() === session) renderThread(true);
}

function onModels(message) {
  const session = app.byKey.get(message.key);
  if (message.data) app.models = message.data;
  app.thinkingLevels = message.thinkingLevels || null;
  if (message.defaults) app.modelDefaults = message.defaults;
  if (session) session.levels = app.thinkingLevels;
  if (message.key === app.currentKey) clearTimeout(modelRefreshTimer);
  if (Array.isArray(message.recent)) app.recentModels = message.recent;
  if (!app.currentKey || current()) {
    renderHeader();
    // Redraw if the panel is open: the refresh button "refreshing..." resets through this redraw.
    if (modelState.open) renderModelPanel();
    if (app.modelsAt && current()) renderPage('settings');
  }
}


/*
 * The sidebar "working" comes from Core (working), the stop button in the thread from local
 * session.streaming. A Core restart (installing does that) takes the running turn with it
 * while the local flag stays on "running" - the two disagree. Core wins: if it says
 * running, it is; when it says not running, be careful, a just-sent message that is not
 * acknowledged yet must not be marked idle.
 */
function syncStreamingFromList(items) {
  for (const entry of items) {
    const session = app.byKey.get(entry.id);
    if (!session) continue;

    if (entry.working) {
      if (session.streaming) continue;
      session.streaming = true;
      if (entry.id === app.currentKey) renderComposerState();
      continue;
    }

    if (!session.streaming) continue;
    if (session.liveId) continue;
    if (session.items.some((item) => item.echo && item.state === 'sending')) continue;
    // A few hundred ms pass between sending and Core acknowledging; during that window it still says "not running".
    if (Date.now() - (session.sentAt || 0) < 8000) continue;

    session.streaming = false;
    const live = liveItem(session);
    if (live) live.streaming = false;
    if (entry.id === app.currentKey) renderComposerState();
  }
}

/** Just connected: none of the local "running" flags count any more; wait for Core. */
function dropStaleStreaming() {
  let touched = false;
  for (const session of app.byKey.values()) {
    if (!session.streaming) continue;
    session.streaming = false;
    const live = liveItem(session);
    if (live) {
      live.streaming = false;
      session.liveId = null;
    }
    touched = true;
  }
  if (touched) renderComposerState();
}

/**
 * Progress cards (compaction, stop, upgrade) wait for a later event to flip — compaction_end,
 * an abort result, or the upgrade job's final state. If the connection drops while that work
 * finishes, the event is never delivered and the card keeps spinning forever; the page stays
 * alive on the phone while the app is in the background, so coming back shows the stale card.
 * After a reconnect none of them can be trusted; the real state comes back via session_state
 * and the conversation list.
 */
function dropStaleToasts() {
  for (const handle of Object.values(app.compactionToasts)) handle.remove();
  app.compactionToasts = {};
  if (stopPending) {
    stopPending.handle.remove();
    stopPending = null;
  }
  if (upgradeCard) {
    upgradeCard.remove();
    upgradeCard = null;
    setUpgradeBusy(false);
  }
}

/**
 * Notify when a turn ends: if the window has focus the user is right there, do not
 * interrupt; only when they switched away or minimized. The decision is made in the shell
 * (window focus), this only supplies the content. In a browser there is no shell, so skip.
 * The title says what happened, the body says which conversation; the answer itself never
 * goes into a notification, so one glance tells you which one to look at.
 */
function notifyWorkDone(session, aborted) {
  if (aborted) return; // 自己按的停止，不用再提醒
  if (!prefs.notifyDone) return; // 设置里关掉了
  const shell = window.__TAURI__ && window.__TAURI__.core;
  if (!shell || typeof shell.invoke !== 'function') return;

  // A long name pushes the body past two lines; keep the name first, the rest can be lost without hurting comprehension.
  const raw = (session.state && session.state.sessionName) || '新对话';
  const name = raw.length > 24 ? raw.slice(0, 24) + '…' : raw;

  shell.invoke('notify_done', {
    title: '工作完成',
    body: '「' + name + '」的任务已完成。',
  }).catch(() => {});
}

function onProcessExit(message) {
  if (stopPending && stopPending.key === message.key) {
    stopPending.handle.update('已停止');
    stopPending = null;
  }

  const session = app.byKey.get(message.key);
  app.byKey.delete(message.key);
  const detail = message.stderr ? '\n' + message.stderr.split('\n').slice(-4).join('\n') : '';
  toast('Pi 运行时退出了（退出码 ' + message.code + '），发一句话就会自动重连。' + detail, 'error');
  if (app.currentKey === message.key) {
    app.currentKey = null;
    app.attachments = [];
    renderAttachments();
    showWorkspace(false);
    renderHeader();
  }
  if (session) renderSessionList();
}

/* ------------------------------------------------------------------ *
 * Event stream
 * ------------------------------------------------------------------ */

function liveItem(session) {
  if (!session.liveId) return null;
  return session.items.find((item) => item.id === session.liveId) || null;
}

function providerErrorText(event) {
  const raw = event && event.error;
  let detail = '';
  if (typeof raw === 'string') {
    detail = raw;
  } else if (raw && typeof raw === 'object') {
    detail = raw.message || raw.error || raw.type || '';
  }
  if (!detail && event && event.reason) detail = String(event.reason);
  return detail ? '模型出错了：' + detail : '模型这边出错了';
}

function onEvent(key, event) {
  const session = app.byKey.get(key);
  if (!session || !event) return;

  switch (event.type) {
    case 'message_start': {
      const message = event.message || {};
      if (message.role === 'assistant') {
        const item = {
          id: 'live-' + session.seq++,
          kind: 'assistant',
          blocks: [],
          streaming: true,
          ts: messageTimestamp(message),
          endTs: messageTimestamp(message) + (Number(message.durationMs) || 0),
        };
        session.items.push(item);
        session.liveId = item.id;
        session.streaming = true;
        if (key === app.currentKey) {
          patchItem(item);
          scrollToBottom(false);
          renderComposerState();
        }
      }
      break;
    }

    case 'message_update':
      onAssistantUpdate(session, key, event.assistantMessageEvent);
      break;

    case 'message_end': {
      const message = event.message || {};
      if (message.role === 'assistant') {
        const item = liveItem(session);
        if (item) {
          item.blocks = blocksFromMessage(message);
          item.streaming = false;
          session.raw.push(message);
          for (const block of item.blocks) {
            if (block.type === 'toolCall' && block.id) session.toolIndex.set(block.id, { item, block });
          }
          session.liveId = null;
          if (key === app.currentKey) schedule(item.id);
        }
      } else if (message.role === 'user') {
        session.raw.push(message);
        dropNoticeSlots(session, key, ['error']);

        // Swap the echo for the real message in place: same bubble, only fade the ring, no flash.
        const echoAt = session.items.findIndex((entry) => entry.echo && entry.state === 'sending');
        if (echoAt >= 0) {
          const echo = session.items[echoAt];
          echo.id = 'i' + session.seq++;
          echo.text = contentText(message.content);
          echo.images = contentImages(message.content);
          echo.ts = messageTimestamp(message);
          echo.payloadImages = [];
          echo.state = 'sent';
          if (key === app.currentKey) {
            patchItem(echo);
            scrollToBottom(false);
          }
          // Drop the flag once the fade finishes, so later full redraws no longer draw the ring.
          window.setTimeout(() => { echo.echo = false; }, 260);
          break;
        }

        const item = {
          id: 'i' + session.seq++,
          kind: 'user',
          text: contentText(message.content),
          images: contentImages(message.content),
          ts: messageTimestamp(message),
        };
        session.items.push(item);
        if (key === app.currentKey) {
          patchItem(item);
          scrollToBottom(false);
        }
      }
      break;
    }

    case 'tool_execution_start': {
      const entry = session.toolIndex.get(event.toolCallId);
      if (entry) {
        entry.block.args = event.args || entry.block.args;
        entry.block.argsText = JSON.stringify(entry.block.args || {}, null, 2);
        entry.block.running = true;
        entry.block.done = false;
        entry.block.name = event.toolName || entry.block.name;
        if (key === app.currentKey) schedule(entry.item.id);
      }
      break;
    }

    case 'tool_execution_update': {
      const entry = session.toolIndex.get(event.toolCallId);
      if (entry && event.partialResult) {
        entry.block.output = contentText(event.partialResult.content);
        if (key === app.currentKey) schedule(entry.item.id);
      }
      break;
    }

    case 'tool_execution_end': {
      const entry = session.toolIndex.get(event.toolCallId);
      if (entry) {
        entry.block.running = false;
        entry.block.done = true;
        entry.block.isError = Boolean(event.isError);
        entry.block.durationMs = typeof event.durationMs === 'number' ? Math.round(event.durationMs) : null;
        if (event.result) {
          entry.block.output = contentText(event.result.content) || entry.block.output;
        }
        if (event.args) {
          entry.block.args = event.args;
          entry.block.argsText = JSON.stringify(event.args, null, 2);
        }
        if (key === app.currentKey) schedule(entry.item.id);
      }
      break;
    }

    // The provider stream can end with an error - rate limits, overload, bad credentials. Pi reports it
    // as this event and previously nothing here handled it: the turn just stopped and the client kept
    // showing a spinner with no explanation of why no answer arrived.
    case 'error': {
      // Only report it. A rate limit or overload is usually retried right after this event, so
      // clearing the streaming flag here would stop the sidebar spinner while Pi keeps working.
      // `agent_settled` is the one that decides the turn is over.
      const text = providerErrorText(event);
      toast(text, 'error');
      const item = pushNotice(session, text, 'error');
      if (item && key === app.currentKey) patchItem(item);
      break;
    }

    // Rate limits and overloads are retried automatically; saying so keeps people from resending
    // the same prompt by hand while they wait.
    case 'auto_retry_start': {
      const attempt = Number(event.attempt) || 1;
      const max = Number(event.maxAttempts) || 0;
      const why = event.errorMessage ? '：' + event.errorMessage : '';
      const text = '模型没有响应，正在重试' + (max ? '（' + attempt + '/' + max + '）' : '') + why;
      toast(text, 'warning');
      dropNoticeSlots(session, key, ['error']);
      const item = upsertNotice(session, 'retry', text, 'warning');
      if (item && key === app.currentKey) patchItem(item);
      break;
    }

    case 'auto_retry_end': {
      const item = retryNotice(session);
      if (!item) break;
      if (event.success || event.finalError === 'Retry cancelled') {
        dropNoticeSlots(session, key, ['retry', 'error']);
        break;
      }
      const attempts = Number(event.attempt) || 0;
      const why = event.finalError ? '：' + event.finalError : '';
      item.slot = 'error';
      item.level = 'error';
      item.text = '模型没有响应' + (attempts ? '，重试 ' + attempts + ' 次后仍然失败' : '') + why;
      if (key === app.currentKey) patchItem(item);
      break;
    }

    case 'extension_error':
      toast('扩展出错：' + (event.error || event.event || '原因不明'), 'error');
      break;

    case 'agent_settled': {
      if (stopPending && stopPending.key === key) {
        stopPending.handle.update(event.aborted ? '已停止' : '本轮已结束');
        stopPending = null;
      }
      if (retryNotice(session)) dropRetryNotice(session, key);

      session.streaming = false;
      const item = liveItem(session);
      if (item) {
        item.streaming = false;
        session.liveId = null;
      }
      // Redraw the last assistant message once at settle: the thinking header and tool card states follow the streaming flag.
      const last = [...session.items].reverse().find((candidate) => candidate.kind === 'assistant');
      if (last && key === app.currentKey) schedule(last.id);
      if (key === app.currentKey) renderComposerState();
      notifyWorkDone(session, event.aborted === true);
      send({ type: 'refresh_stats', key });
      send({ type: 'list_conversations' });
      // A turn may have changed files: refresh the change count on the branch pill.
      if (key === app.currentKey) requestGitStatus();
      break;
    }

    case 'queue_update':
      // Queueing is owned by Core (queue_state); the Pi side should always be empty. Content there means something else pushed into it, so refresh the composer state as-is.
      if (key === app.currentKey) renderComposerState();
      break;

    case 'thinking_level_changed':
      session.state.thinkingLevel = event.level;
      if (key === app.currentKey) renderHeader();
      break;

    case 'session_info_changed':
      session.state.sessionName = event.name || undefined;
      if (key === app.currentKey) renderHeader();
      break;

    case 'compaction_start':
      // It may also be Pi auto-compaction, in which case no button was clicked.
      // Show it only in the conversation being compacted: popping it elsewhere makes people think their own context is being compacted.
      if (key === app.currentKey && !app.compactionToasts[key]) {
        const handle = statusToast('正在压缩上下文');
        handle.node.hidden = false;
        app.compactionToasts[key] = handle;
      }
      break;

    case 'compaction_end': {
      const running = app.compactionToasts[key];
      delete app.compactionToasts[key];
      // Watching it compact: flip the card to the result, do not pop another one.
      if (running && key === app.currentKey) running.update('上下文已压缩');
      else if (key === app.currentKey) toast('上下文已压缩');
      else if (running) running.remove(); // 后台结束：卡片是藏着的那张，直接收走。
      send({ type: 'refresh_stats', key });
      break;
    }

    case 'extension_ui_request':
      onExtensionRequest(session, event);
      break;

    default:
      break;
  }
}

function onAssistantUpdate(session, key, update) {
  if (!update) return;
  const item = liveItem(session);
  if (!item) return;
  const index = typeof update.contentIndex === 'number' ? update.contentIndex : 0;
  session.streaming = true;

  switch (update.type) {
    case 'text_start':
      item.blocks[index] = { type: 'text', text: '' };
      break;
    case 'text_delta':
      if (!item.blocks[index] || item.blocks[index].type !== 'text') item.blocks[index] = { type: 'text', text: '' };
      item.blocks[index].text += update.delta || '';
      break;
    case 'text_end':
      item.blocks[index] = { type: 'text', text: update.content || '' };
      break;
    case 'thinking_start':
      item.blocks[index] = { type: 'thinking', text: '' };
      break;
    case 'thinking_delta':
      if (!item.blocks[index] || item.blocks[index].type !== 'thinking') item.blocks[index] = { type: 'thinking', text: '' };
      item.blocks[index].text += update.delta || '';
      break;
    case 'thinking_end':
      item.blocks[index] = { type: 'thinking', text: update.content || '' };
      break;
    case 'toolcall_start':
      item.blocks[index] = {
        type: 'toolCall',
        id: update.id,
        name: update.toolName,
        args: {},
        argsText: '',
        output: '',
        running: true,
        done: false,
        isError: false,
        durationMs: null,
      };
      session.toolIndex.set(update.id, { item, block: item.blocks[index] });
      break;
    case 'toolcall_delta':
      if (item.blocks[index] && item.blocks[index].type === 'toolCall') {
        item.blocks[index].argsText += update.delta || '';
      }
      break;
    case 'toolcall_end': {
      const block = item.blocks[index];
      if (block && block.type === 'toolCall') {
        const call = update.toolCall || {};
        block.args = call.arguments || {};
        block.argsText = JSON.stringify(block.args, null, 2);
        block.name = call.name || block.name;
        block.id = call.id || block.id;
        session.toolIndex.set(block.id, { item, block });
      }
      break;
    }
    default:
      break;
  }

  if (key === app.currentKey) {
    schedule(item.id);
    renderComposerState();
  }
}

/* ------------------------------------------------------------------ *
 * Extension interactions
 * ------------------------------------------------------------------ */

function onExtensionRequest(session, request) {
  const method = request.method;
  if (method === 'setStatus') {
    if (request.statusText == null) {
      app.extStatus.delete(request.statusKey);
    } else {
      app.extStatus.set(request.statusKey, stripAnsi(request.statusText));
    }
    renderExtStatus();
    return;
  }

  if (method === 'setWidget') {
    if (!request.widgetLines) {
      app.widgets.delete(request.widgetKey);
    } else {
      app.widgets.set(request.widgetKey, request.widgetLines);
    }
    renderExtStatus();
    return;
  }

  if (method === 'notify') {
    toast(stripAnsi(request.message), request.notifyType === 'error' ? 'error' : request.notifyType === 'warning' ? 'warning' : '');
    return;
  }

  if (method === 'setTitle') {
    document.title = request.title ? 'SevenStation · ' + stripAnsi(request.title) : 'SevenStation';
    return;
  }

  if (method === 'set_editor_text') {
    el.input.value = request.text || '';
    autoGrow();
    el.input.focus();
    return;
  }

  if (method === 'select' || method === 'confirm' || method === 'input' || method === 'editor') {
    app.openRequest = request;
    openDialog(session, request);
  }
}

function respond(session, id, payload) {
  send(Object.assign({ type: 'extension_response', key: session.key, id }, payload));
}

function openDialog(session, request) {
  closeModal();
  const card = document.createElement('div');
  card.className = 'modal';

  const title = document.createElement('h3');
  title.textContent = stripAnsi(request.title) || ({
    select: '请选择',
    confirm: '请确认',
    input: '请输入',
    editor: '编辑内容',
  }[request.method] || '需要你的输入');
  card.appendChild(title);

  if (request.message) {
    const body = document.createElement('div');
    body.className = 'modal-message';
    body.textContent = stripAnsi(request.message);
    card.appendChild(body);
  }

  const actions = document.createElement('div');
  actions.className = 'modal-actions';
  const finish = (payload) => {
    respond(session, request.id, payload);
    closeModal();
  };

  if (request.method === 'select') {
    const list = document.createElement('div');
    list.className = 'options';
    for (const option of request.options || []) {
      const button = document.createElement('button');
      button.className = 'option';
      button.textContent = option;
      button.addEventListener('click', () => finish({ value: option }));
      list.appendChild(button);
    }
    card.appendChild(list);
    const cancel = document.createElement('button');
    cancel.className = 'ghost-btn';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => finish({ cancelled: true }));
    actions.appendChild(cancel);
  } else if (request.method === 'confirm') {
    const no = document.createElement('button');
    no.className = 'ghost-btn';
    no.textContent = '否';
    no.addEventListener('click', () => finish({ confirmed: false }));
    const yes = document.createElement('button');
    yes.className = 'primary-btn';
    yes.textContent = '是';
    yes.addEventListener('click', () => finish({ confirmed: true }));
    const cancel = document.createElement('button');
    cancel.className = 'ghost-btn';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => finish({ cancelled: true }));
    actions.appendChild(cancel);
    actions.appendChild(no);
    actions.appendChild(yes);
    yes.focus();
  } else if (request.method === 'input') {
    const input = document.createElement('input');
    input.type = 'text';
    input.placeholder = request.placeholder || '';
    input.value = request.prefill || '';
    card.appendChild(input);
    const cancel = document.createElement('button');
    cancel.className = 'ghost-btn';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => finish({ cancelled: true }));
    const submit = document.createElement('button');
    submit.className = 'primary-btn';
    submit.textContent = '确定';
    submit.addEventListener('click', () => finish({ value: input.value }));
    input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') finish({ value: input.value });
    });
    actions.appendChild(cancel);
    actions.appendChild(submit);
    setTimeout(() => input.focus(), 0);
  } else {
    const area = document.createElement('textarea');
    area.value = request.prefill || '';
    card.appendChild(area);
    const cancel = document.createElement('button');
    cancel.className = 'ghost-btn';
    cancel.textContent = '取消';
    cancel.addEventListener('click', () => finish({ cancelled: true }));
    const submit = document.createElement('button');
    submit.className = 'primary-btn';
    submit.textContent = '保存';
    submit.addEventListener('click', () => finish({ value: area.value }));
    actions.appendChild(cancel);
    actions.appendChild(submit);
    setTimeout(() => area.focus(), 0);
  }

  card.appendChild(actions);
  el.modal.innerHTML = '';
  el.modal.appendChild(card);
  el.modal.hidden = false;
}

function closeModal() {
  app.openRequest = null;
  el.modal.hidden = true;
  el.modal.innerHTML = '';
}

el.modal.addEventListener('click', (event) => {
  if (event.target === el.modal) {
    // Clicking the backdrop counts as cancel, so a tool never stays hanging.
    const session = current();
    const request = app.openRequest;
    if (session && request) respond(session, request.id, { cancelled: true });
    closeModal();
  }
});

/* ------------------------------------------------------------------ *
 * Startup
 * ------------------------------------------------------------------ */

applyCustomCss('');
renderSessionList();
renderExtStatus();
renderComposerState();
syncEnterKeyHint();
showWorkspace(false);
renderHeader();
setConnectionState('正在连接…');
connect();
