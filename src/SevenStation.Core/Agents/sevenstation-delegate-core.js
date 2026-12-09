/**
 * The transport and the pure decisions behind conversation delegation, kept apart from the tool
 * registration so they can be tested without Pi's module mapping (typebox is only available inside Pi).
 */

const URL_VAR = "SEVENSTATION_CORE_URL";
const TOKEN_VAR = "SEVENSTATION_CORE_TOKEN";
const DEPTH_VAR = "SEVENSTATION_DELEGATE_DEPTH";
const MAX_DEPTH = 2;
/// A conversation that never settles would otherwise hang this turn forever.
const DEFAULT_TIMEOUT_MS = 30 * 60 * 1000;

/** One request/response socket with an inbox of events, so waiting reads like a for-await loop. */
class CoreSocket {
  constructor(socket) {
    this.socket = socket;
    this.queue = [];
    this.waiting = [];
    this.all = [];
    this.closed = null;
    socket.addEventListener("message", (event) => {
      let message;
      try {
        message = JSON.parse(String(event.data));
      } catch {
        return;
      }
      this.all.push(message);
      const index = this.waiting.findIndex((entry) => entry.matches(message));
      if (index >= 0) {
        const [entry] = this.waiting.splice(index, 1);
        clearTimeout(entry.timer);
        entry.resolve(message);
        return;
      }
      this.queue.push(message);
    });
    socket.addEventListener("close", () => {
      this.closed = new Error("Seven Station Core 关掉了连接。");
      for (const entry of this.waiting.splice(0)) {
        clearTimeout(entry.timer);
        entry.reject(this.closed);
      }
    });
  }

  send(payload) {
    this.socket.send(JSON.stringify(payload));
  }

  /** Resolves with the first message matching `matches`, consuming queued ones first. */
  waitFor(matches, timeoutMs, label) {
    const index = this.queue.findIndex(matches);
    if (index >= 0) return Promise.resolve(this.queue.splice(index, 1)[0]);
    if (this.closed) return Promise.reject(this.closed);

    return new Promise((resolve, reject) => {
      const entry = { matches, resolve, reject, timer: null };
      entry.timer = setTimeout(() => {
        const at = this.waiting.indexOf(entry);
        if (at >= 0) this.waiting.splice(at, 1);
        reject(new Error(`等了 ${Math.round(timeoutMs / 1000)} 秒没有 ${label}，那边可能还在忙。`));
      }, timeoutMs);
      this.waiting.push(entry);
    });
  }

  waitForType(type, timeoutMs) {
    return this.waitFor((message) => message.type === type, timeoutMs, type);
  }

  close() {
    try {
      this.socket.close();
    } catch {
      // already gone
    }
  }
}

async function connect(url, token) {
  const socket = new WebSocket(`${url.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(token)}`);
  const core = new CoreSocket(socket);

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("连不上 Seven Station Core。")), 10_000);
    socket.addEventListener("open", () => {
      clearTimeout(timer);
      resolve();
    });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("连不上 Seven Station Core，地址或令牌不对。"));
    });
  });

  return core;
}

/** Exact title first, then a unique substring; several partial matches is a question, not a guess. */
export function pickConversation(items, wanted) {
  const name = wanted.trim();
  const lower = name.toLowerCase();

  const exact = items.filter((item) => (item.title || "").trim().toLowerCase() === lower);
  if (exact.length === 1) return { picked: exact[0] };
  if (exact.length > 1) return { ambiguous: exact };

  const partial = items.filter((item) => (item.title || "").toLowerCase().includes(lower));
  if (partial.length === 1) return { picked: partial[0] };
  if (partial.length > 1) return { ambiguous: partial };

  return { missing: items };
}

function describe(items, limit = 20) {
  const names = items
    .map((item) => (item.title || "").trim() || "(没起名字)")
    .slice(0, limit);
  return names.length ? names.join("、") : "一个都没有";
}

/** Last assistant text in the window: that is what the delegated conversation concluded. */
export function lastAnswer(messages) {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i];
    if (!message || message.role !== "assistant") continue;
    const content = message.content;
    if (typeof content === "string" && content.trim()) return content.trim();
    if (!Array.isArray(content)) continue;
    const text = content
      .filter((block) => block && block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("\n")
      .trim();
    if (text) return text;
  }
  return "";
}

async function delegate({ coreUrl, token, conversation, message, timeoutMs, onUpdate, from }) {
  const core = await connect(coreUrl, token);
  try {
    core.send({ type: "list_conversations" });
    const listed = await core.waitForType("conversation_list", 15_000);
    const items = Array.isArray(listed.items) ? listed.items : [];

    const choice = pickConversation(items, conversation);
    if (choice.missing) {
      throw new Error(`没有叫「${conversation}」的对话，不会自己建。现在有：${describe(choice.missing)}`);
    }
    if (choice.ambiguous) {
      const names = choice.ambiguous.map((item) => `「${item.title}」`).join("、");
      throw new Error(`「${conversation}」对上了好多个对话：${names}，说清楚是哪一个。`);
    }

    const target = choice.picked;
    if (target.working) {
      throw new Error(`「${target.title}」正在工作，等它做完再说。`);
    }

    if (onUpdate) onUpdate(`已把活交给「${target.title}」，等它做完。`);

    // Ask once and wait for the settle of THIS turn. Everything else on the socket is noise.
    const settled = core.waitFor(
      (event) =>
        event.type === "event" &&
        event.key === target.id &&
        event.event &&
        event.event.type === "agent_settled",
      timeoutMs,
      "「" + target.title + "」做完",
    );

    // Tell the other side it is running on someone else's behalf: it should do the work itself and
    // not hand it on. Core also refuses a second hop, this is what the model actually reads.
    const body =
      "【跨对话委派】另一个对话把这件事交给了你。你自己做完，不要再用 sevenstation_delegate 转给别人。\n\n" +
      message;
    core.send({ type: "prompt", key: target.id, message: body, delegated: true, from });
    await settled;

    core.send({ type: "refresh_state", key: target.id });
    const state = await core.waitForType("session_state", 20_000);
    const answer = lastAnswer(Array.isArray(state.messages) ? state.messages : []);

    return {
      title: target.title,
      answer: answer || "（它没有留下正文，可能在过程区里做了事，去那个对话看。）",
    };
  } finally {
    core.close();
  }
}

export { CoreSocket, connect, delegate, describe, MAX_DEPTH, DEFAULT_TIMEOUT_MS };
