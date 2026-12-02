/**
 * Seven Station Pi extension: UI discipline (injected every turn) plus deterministic
 * rewriting of relative paths in assistant text.
 *
 * Loaded by Core with `-e <this file>` and never installed into the user own
 * ~/.pi/agent/extensions, so Pi sessions opened elsewhere are unaffected.
 *
 * Two parts:
 * 1. `before_agent_start`: append a short discipline block to the system prompt each turn.
 *    The full UI guide (pi-guidance.md) still goes through `--append-system-prompt`; only
 *    the rules most easily forgotten mid-turn live here.
 * 2. `message_end`: resolve relative paths in assistant text against the session cwd and
 *    rewrite them to absolute paths, but only when the resolved path really exists. The UI
 *    turns absolute paths into clickable links, so after rewriting a click always works.
 *
 * Public hooks only, never Pi internals (the `sol-mid-turn-guard` trick of patching
 * internal objects breaks on the next upgrade).
 */
import { existsSync } from "node:fs";
import path from "node:path";

export const DISCIPLINE_MARKER = "Seven Station 界面纪律";

export const DISCIPLINE = `
## Seven Station 界面纪律（每轮提醒，详细规则见前面那份界面说明）

- **中文**：思考、调用工具前的说明、过程中的小结、最终回答，全部中文；英文只留给代码、命令、路径、标识符、报错原文。
- **位置**：提到这台机器上真实存在的文件或目录，一律写带盘符的绝对路径（E:\\Dev\\...），网址带协议头。
  相对路径在界面上点不了，等于没给。
- **Windows**：路径别经过两层转义（写文件用编辑工具，别用 heredoc 喂 python）；停进程只按 PID，
  绝不 taskkill /IM；Start-Process 不能把 stdout 与 stderr 重定向到同一个文件；交给 PowerShell 5.1
  的 .ps1 要带 BOM；改文件保留原来的换行风格。
`;

/** Skip code fences entirely: paths there are examples, and rewriting would corrupt them. */
const FENCE = /```[\s\S]*?```|~~~[\s\S]*?~~~/g;

/**
 * Candidate path: at least one separator, each segment made of ordinary filename
 * characters. Must not follow a letter, digit or separator, so a long string is never cut
 * in the middle.
 */
const CANDIDATE = /(?<![\w.@\\/:-])(?:[A-Za-z]:[\\/])?(?:\.{1,2}[\\/])?[\w.@+-]+(?:[\\/][\w.@+-]+)*[\\/]?/g;

const ABSOLUTE = /^[A-Za-z]:[\\/]/;

/**
 * Rewrite relative paths in assistant text to absolute ones. Pure function, easy to test.
 *
 * @param {string} text assistant text
 * @param {string} cwd session working directory
 * @param {(target: string) => boolean} [exists] existence check, injectable for tests
 * @returns {string} rewritten text (unchanged when nothing matched)
 */
export function rewritePaths(text, cwd, exists = existsSync) {
  if (typeof text !== "string" || !text || !cwd) return text;

  let result = "";
  let last = 0;
  for (const fence of text.matchAll(FENCE)) {
    result += rewriteSegment(text.slice(last, fence.index), cwd, exists);
    result += fence[0];
    last = fence.index + fence[0].length;
  }
  result += rewriteSegment(text.slice(last), cwd, exists);
  return result;
}

function rewriteSegment(segment, cwd, exists) {
  if (!segment) return segment;
  return segment.replace(CANDIDATE, (token) => {
    if (token.includes("://")) return token;
    // Needs at least one separator: a bare word (docs, dist) is not a path.
    if (!/[\\/]/.test(token)) return token;

    if (ABSOLUTE.test(token)) {
      // Absolute path written with forward slashes: the UI only links backslash form, so convert it into something clickable.
      const normalized = token.replace(/\//g, "\\");
      return exists(normalized) ? normalized : token;
    }

    if (token.startsWith("\\\\") || token.startsWith("//")) return token;

    // Keep a trailing separator (dist/): it still reads as "some directory".
    const trailing = /[\\/]$/.test(token);
    const absolute = path.resolve(cwd, token);
    const shown = trailing && !absolute.endsWith("\\") ? absolute + "\\" : absolute;
    return exists(absolute) ? shown : token;
  });
}

/** Rewrite every text block of one message; returns null when nothing changed (the message itself is not touched). */
export function rewriteMessage(message, cwd, exists = existsSync) {
  const content = Array.isArray(message && message.content) ? message.content : [];
  let changed = false;

  const next = content.map((part) => {
    if (!part || part.type !== "text" || typeof part.text !== "string") return part;
    const text = rewritePaths(part.text, cwd, exists);
    if (text === part.text) return part;
    changed = true;
    return { ...part, text };
  });

  return changed ? { ...message, content: next } : null;
}

export default function sevenStationGuard(pi) {
  pi.on("before_agent_start", (event) => {
    const prompt = (event && event.systemPrompt) || "";
    // Never stack twice: several sources may inject in the same turn.
    if (prompt.includes(DISCIPLINE_MARKER)) return;
    return { systemPrompt: prompt + DISCIPLINE };
  });

  pi.on("message_end", (event, ctx) => {
    const message = event && event.message;
    if (!message || message.role !== "assistant") return;
    const cwd = (ctx && ctx.cwd) || process.cwd();
    const replaced = rewriteMessage(message, cwd);
    if (replaced) return { message: replaced };
  });

  // Core lets a conversation re-read agents / skills / prompts / extensions from the UI:
  // Pi RPC has no reload command, only the extension context has ctx.reload(), so a command
  // is registered here and Core triggers it with a "/reload" prompt. Public hooks only.
  pi.registerCommand("reload", {
    description: "重新加载 agents、skills、prompts 与扩展",
    handler: async (_args, ctx) => {
      await ctx.reload();
      return { action: "reload" };
    },
  });
}
