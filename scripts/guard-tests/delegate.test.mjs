// The pure functions behind conversation delegation: which conversation gets picked, and what counts
// as its answer. Both decide whether a delegated turn is honest, so they are pinned here.
// Run with: node scripts/guard-tests/delegate.test.mjs
import assert from "node:assert/strict";
import { pickConversation, lastAnswer } from "../../src/SevenStation.Core/Agents/sevenstation-delegate-core.js";

let pass = 0;
const ok = (condition, name) => {
  if (condition) {
    pass += 1;
    console.log("✓ " + name);
    return;
  }
  console.error("✗ " + name);
  process.exitCode = 1;
};

const list = [
  { id: "c-1", title: "SevenStation", working: false },
  { id: "c-2", title: "SevenStation 发布", working: false },
  { id: "c-3", title: "显示器", working: true },
  { id: "c-4", title: "", working: false },
];

// Exact match wins over the longer title that also contains the name.
ok(pickConversation(list, "SevenStation").picked.id === "c-1", "精确同名优先于包含");
ok(pickConversation(list, "sevenstation").picked.id === "c-1", "大小写不影响同名匹配");
ok(pickConversation(list, "  SevenStation  ").picked.id === "c-1", "首尾空格被忽略");

// A partial name that hits several conversations must ask, not guess.
const partial = pickConversation(list, "Seven");
ok(Boolean(partial.ambiguous), "同名之外的多处命中要求澄清");
ok(partial.ambiguous.length === 2, "多处命中把候选都列出来");

// Nothing matches: report, never create. This is the rule the user asked for.
const missing = pickConversation(list, "不存在的项目");
ok(Boolean(missing.missing), "找不到时返回候选而不是猜一个");
ok(!missing.picked, "找不到时不给结果");

// "显示器" is working: the caller has to say so instead of queuing behind it.
ok(pickConversation(list, "显示器").picked.working === true, "正在工作的对话照样能选中，由调用方拒绝");

ok(pickConversation([], "任何").missing !== undefined, "空列表也是没找到");

// lastAnswer: the closing text of the other conversation, not its thinking or tool output.
ok(
  lastAnswer([
    { role: "user", content: "做点事" },
    { role: "assistant", content: [{ type: "thinking", thinking: "想想" }, { type: "text", text: " 好了 " }] },
    { role: "toolResult", content: [{ type: "text", text: "工具输出" }] },
  ]) === "好了",
  "取最后一条 assistant 的正文并去掉空白",
);
ok(
  lastAnswer([
    { role: "assistant", content: "纯文本回复" },
    { role: "user", content: "又说一句" },
    { role: "assistant", content: [{ type: "toolCall", id: "x" }] },
  ]) === "纯文本回复",
  "结尾若是只有工具调用的 assistant，回退到上一条有正文的",
);
ok(lastAnswer([]) === "", "没有消息时返回空串，由调用方给说明");
ok(
  lastAnswer([{ role: "assistant", content: [{ type: "thinking", thinking: "只有思考" }] }]) === "",
  "只有思考不算回答",
);

console.log(`\n${pass} 项通过`);
