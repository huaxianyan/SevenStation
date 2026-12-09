using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using SevenStation.Core.Agents;
using SevenStation.Shared;

namespace SevenStation.Core.Rpc;

/// <summary>
/// Decide who starts Pi: Core itself (Core is already in the user session) or the execution
/// proxy inside the user session (Core runs as a service in Session 0). The proxy is the
/// other role of this exe (<c>--runner</c>); it only starts processes and relays stdio,
/// everything about Pi stays in Core.
/// </summary>
internal static class PiHost
{
    /// <summary>
    /// Session 0 has no desktop: processes started by the service account land there with no
    /// user PATH or credentials, and their windows are invisible. Decided by session id, not
    /// account name (in some environments the service account is not SYSTEM). Such cases always
    /// go to the proxy in the user session; when it cannot be reached, fail loudly instead of
    /// falling back - falling back quietly reintroduces the problem.
    /// </summary>
    private static bool NoDesktopSession =>
        Process.GetCurrentProcess().SessionId == 0 ||
        string.Equals(Environment.UserName, "SYSTEM", StringComparison.OrdinalIgnoreCase);

    public static IPiTransport Open(string workingDirectory, string? sessionPath, string? conversationId = null)
    {
        var command = Compose(sessionPath, conversationId);
        var viaRunner = Environment.GetEnvironmentVariable("SEVENSTATION_PI_TRANSPORT")?.Trim().ToLowerInvariant() switch
        {
            "process" => false,
            "runner" => true,
            _ => NoDesktopSession,
        };

        if (!viaRunner)
        {
            return ProcessTransport.Start(command, workingDirectory);
        }

        var runner = RunnerClient.TryConnect();
        if (runner is null)
        {
            // The proxy is usually just late (fresh install, or it was closed): trigger the task and
            // wait a moment instead of sending the user off to open Control.
            RunnerClient.KickTask();
            for (var attempt = 0; attempt < 6 && runner is null; attempt++)
            {
                Thread.Sleep(500);
                runner = RunnerClient.TryConnect();
            }
        }

        if (runner is null)
        {
            throw new InvalidOperationException(
                "Pi 需要在已登录的桌面会话里运行，那边的执行代理没连上。" +
                "确认这台电脑停在登录后的桌面（锁屏没关系），再发一次；代理的日志在 " +
                Path.Combine(ProductPaths.ClientHome, "logs", "runner.log"));
        }

        return runner.Start(command, workingDirectory);
    }

    /// <summary>node + launcher script + UI guide + resumed session. All resolution rules live in <see cref="PiLocator"/>.</summary>
    private static PiCommand Compose(string? sessionPath, string? conversationId)
    {
        var arguments = new List<string> { PiLocator.LauncherPath, "--mode", "rpc" };

        // Per-turn UI discipline (Chinese, absolute paths, Windows pitfalls) and body path rewriting.
        // -e points straight at the install directory, nothing is written into ~/.pi/agent/extensions.
        // Two extensions, both loaded straight from the install directory: the discipline one, and the
        // one that lets a conversation hand work to another conversation.
        foreach (var (file, label) in new[]
                 {
                     ("sevenstation-guard.js", "界面纪律"),
                     ("sevenstation-delegate.js", "对话委派"),
                 })
        {
            var extension = Path.Combine(AppContext.BaseDirectory, "Agents", file);
            try
            {
                if (File.Exists(extension) && PiLocator.SupportsExtensionFlag)
                {
                    arguments.Add("-e");
                    arguments.Add(extension);
                }
            }
            catch (Exception error)
            {
                Log.Write($"加载{label}扩展失败：" + error.Message, error);
            }
        }

        // The UI makes paths and URLs in replies clickable; how to write them so they are
        // recognised is defined in this guide. Pi --append-system-prompt takes text only, so the
        // file is read here and its content passed in.
        var guidance = Path.Combine(AppContext.BaseDirectory, "Agents", "pi-guidance.md");
        try
        {
            if (File.Exists(guidance) && PiLocator.SupportsAppendSystemPrompt)
            {
                arguments.Add("--append-system-prompt");
                arguments.Add(File.ReadAllText(guidance).Trim());
            }
        }
        catch (Exception error)
        {
            Log.Write("读不到给 Pi 的界面说明：" + error.Message, error);
        }

        if (!string.IsNullOrEmpty(sessionPath))
        {
            arguments.Add("--session");
            arguments.Add(sessionPath);
        }

        // No longer overriding USERPROFILE/HOME: Pi now only starts from a process inside the real
        // user session (directly or through the proxy), so the environment is already the user own.
        // The old override patched Session 0 and now points the config at the wrong place.
        var environment = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);

        // The delegate extension needs to say which conversation it speaks for, so Core can refuse a
        // delegated conversation that tries to delegate again. Stable per conversation, so it can be
        // set once when the process starts.
        if (!string.IsNullOrEmpty(conversationId))
        {
            environment["SEVENSTATION_CONVERSATION_ID"] = conversationId;
        }

        // Only this dictionary reaches the child: the proxy forwards these entries and nothing else,
        // so a variable set on Core own process is invisible to Pi. That is why these two have to be
        // copied explicitly instead of being set once in Program.cs.
        foreach (var name in new[] { "SEVENSTATION_CORE_URL", "SEVENSTATION_CORE_TOKEN" })
        {
            if (Environment.GetEnvironmentVariable(name) is { Length: > 0 } inherited)
            {
                environment[name] = inherited;
            }
        }

        return new PiCommand(PiLocator.ResolveNode(), arguments, environment);
    }
}
