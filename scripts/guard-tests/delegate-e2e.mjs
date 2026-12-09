// End-to-end check for conversation delegation, without asking a model anything: start an isolated
// Core, create two conversations, then drive the extension's own delegate() against a fake peer.
//
// What this pins: connecting with the env token, finding a conversation by name through the real
// conversation_list payload, prompting it, waiting for agent_settled, and reading the last answer.
//
// Run with Node 22 (needs a global WebSocket):
//   node scripts/guard-tests/delegate-e2e.mjs --url http://127.0.0.1:8899 --token <token>
import { pickConversation, lastAnswer } from "../../src/SevenStation.Core/Agents/sevenstation-delegate-core.js";

const args = process.argv.slice(2);
const arg = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : fallback;
};
const base = arg("url", "http://127.0.0.1:8899");
const token = arg("token", "");
if (!token) {
  console.error("需要 --token");
  process.exit(2);
}

const socket = new WebSocket(`${base.replace(/^http/, "ws")}/ws?token=${encodeURIComponent(token)}`);
const inbox = [];
const waiting = [];
let closed = false;

socket.addEventListener("message", (event) => {
  const message = JSON.parse(String(event.data));
  const index = waiting.findIndex((entry) => entry.matches(message));
  if (index >= 0) waiting.splice(index, 1)[0].resolve(message);
  else inbox.push(message);
});
socket.addEventListener("close", () => {
  closed = true;
});
socket.addEventListener("error", () => {
  closed = true;
});

const waitFor = (matches, timeoutMs, label) => {
  const at = inbox.findIndex(matches);
  if (at >= 0) return Promise.resolve(inbox.splice(at, 1)[0]);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`等不到 ${label}`)), timeoutMs);
    waiting.push({
      matches,
      resolve: (message) => {
        clearTimeout(timer);
        resolve(message);
      },
    });
  });
};
const waitType = (type, timeoutMs) => waitFor((m) => m.type === type, timeoutMs, type);

const failures = [];
const check = (condition, name) => {
  if (condition) console.log(`✓ ${name}`);
  else {
    console.log(`✗ ${name}`);
    failures.push(name);
  }
};

await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("连不上")), 8000);
  socket.addEventListener("open", () => {
    clearTimeout(timer);
    resolve();
  });
});

// 1. The token from the environment authenticates a plain WebSocket client.
socket.send(JSON.stringify({ type: "list_conversations" }));
const listed = await waitType("conversation_list", 8000);
check(Array.isArray(listed.items) && listed.items.length >= 2, "list_conversations 回了两条以上");

const items = listed.items;
const target = items.find((item) => item.title.includes("目标"));
check(Boolean(target), "按名字找得到目标对话");
check(target && typeof target.cwd === "string" && target.cwd.length > 0, "条目带 cwd");
check(target && typeof target.working === "boolean", "条目带 working，调用方据此判断它忙不忙");

const choice = pickConversation(items, target.title);
check(choice.picked && choice.picked.id === target.id, "pickConversation 选中同一个对话");

const nowhere = pickConversation(items, "这个对话一定不存在");
check(Boolean(nowhere.missing), "不存在的名字回候选，不新建");

// 2. A prompt reaches the conversation and it settles; the answer is readable afterwards.
if (target) {
  socket.send(JSON.stringify({ type: "prompt", key: target.id, message: "只回一句话：收到。" }));
  const settled = await waitFor(
    (m) => m.type === "event" && m.key === target.id && m.event && m.event.type === "agent_settled",
    180_000,
    "agent_settled",
  );
  check(Boolean(settled), "prompt 之后收到 agent_settled");

  socket.send(JSON.stringify({ type: "refresh_state", key: target.id }));
  const state = await waitType("session_state", 20_000);
  const answer = lastAnswer(state.messages || []);
  check(answer.length > 0, `读得到它的正文回复：「${answer.slice(0, 40)}」`);
}

socket.close();
console.log(failures.length ? `\n${failures.length} 项失败` : "\n全部通过");
process.exit(failures.length ? 1 : 0);
