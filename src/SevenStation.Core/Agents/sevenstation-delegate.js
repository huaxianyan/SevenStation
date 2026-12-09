/**
 * Seven Station Pi extension: let this conversation ask another conversation to do work.
 *
 * The case it exists for: a general discussion drifts onto one specific project, and carrying the
 * context over by hand is worse than having the conversation that already knows the project do the
 * job. Delegating keeps that conversation's history, its project cwd and its skills, shows it
 * working in the sidebar, and lets the user step in mid-turn.
 *
 * Deliberately narrow:
 * - The target must be named by the user and must already exist. Nothing is created implicitly, and
 *   an ambiguous or missing name comes back as a list of candidates instead of a guess.
 * - The call blocks until the other conversation settles, so its answer lands in this turn.
 *
 * Transport and the pure decisions live in sevenstation-delegate-core.js; this file is only the
 * tool definition, because typebox is only importable inside Pi.
 */
import { Type } from "typebox";
import { delegate, DEFAULT_TIMEOUT_MS, MAX_DEPTH } from "./sevenstation-delegate-core.js";

export { pickConversation, lastAnswer } from "./sevenstation-delegate-core.js";

export default function sevenStationDelegate(pi) {
  pi.registerTool({
    name: "sevenstation_delegate",
    label: "派给另一个对话",
    description:
      "把一个任务交给另一个已经存在的 Seven Station 对话去做，等它做完并把它的结论拿回来。" +
      "用在讨论落到某个具体项目、而那个项目已经有对话的时候：那边带着完整历史和项目配置，" +
      "界面上也能看到它在工作，用户随时可以插话。" +
      "conversation 必须是用户明确说过的对话名，找不到就报错，不会新建对话。",
    parameters: Type.Object({
      conversation: Type.String({ description: "目标对话的名字，用户怎么说就怎么写" }),
      message: Type.String({
        description: "要对方做什么。写清楚背景、期望的结果和不要做什么，它看不到当前对话。",
      }),
    }),
    async execute(_toolCallId, params, _signal, onUpdate) {
      const coreUrl = process.env.SEVENSTATION_CORE_URL;
      const token = process.env.SEVENSTATION_CORE_TOKEN;
      if (!coreUrl || !token) {
        return {
          content: [
            {
              type: "text",
              text: "这个进程不是 Seven Station Core 起的，拿不到 Core 地址与令牌，没法转给别的对话。",
            },
          ],
        };
      }

      const depth = Number(process.env.SEVENSTATION_DELEGATE_DEPTH || 0);
      if (depth >= MAX_DEPTH) {
        return {
          content: [
            {
              type: "text",
              text: `已经连着转了 ${depth} 层，不再往下转。这件事请直接在「${params.conversation}」里说。`,
            },
          ],
        };
      }

      try {
        const result = await delegate({
          coreUrl,
          token,
          conversation: params.conversation,
          message: params.message,
          timeoutMs: DEFAULT_TIMEOUT_MS,
          onUpdate,
        });
        return {
          content: [
            { type: "text", text: `「${result.title}」做完了，它说：\n\n${result.answer}` },
          ],
        };
      } catch (error) {
        return {
          content: [{ type: "text", text: String(error && error.message ? error.message : error) }],
        };
      }
    },
  });
}
