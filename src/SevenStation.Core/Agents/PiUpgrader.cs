using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using SevenStation.Core.Rpc;
using SevenStation.Shared;

namespace SevenStation.Core.Agents;

/// <summary>
/// Upgrade Pi itself (<c>pi update --self</c>) or installed extensions
/// (<c>pi update --extensions</c>).
///
/// Must go through the execution proxy: Core normally runs in Session 0 (service role),
/// while <c>pi update</c> reads and writes <c>~/.pi/agent</c> and calls npm/git - all user
/// environment things (D12). PATH also needs Pi bundled node first: in the npm layout node
/// 22 sits next to Pi, and the system node 20 dies inside `enableCompileCache` when running
/// <c>pi update</c> (measured).
///
/// This only tracks "finished, exit code". Whether the version changes is up to the Pi
/// updater; on failure it keeps the old version (staging cleaned, current-version
/// untouched), so no rollback is needed here.
/// </summary>
public sealed class PiUpgrader
{
    /// <summary>pi update takes 30-odd seconds in practice; allow five minutes and kill it if it hangs.</summary>
    private static readonly TimeSpan Timeout = TimeSpan.FromMinutes(5);

    private readonly SemaphoreSlim _gate = new(1, 1);

    public bool Busy => _gate.CurrentCount == 0;

    /// <summary>Run <c>pi update ...</c> once. On failure Message is a sentence fit to show the user.</summary>
    public async Task<(bool Ok, string Message)> RunAsync(IReadOnlyList<string> targets)
    {
        if (!await _gate.WaitAsync(0).ConfigureAwait(false))
        {
            return (false, "已经在升级了");
        }

        try
        {
            var launcher = PiLocator.LauncherPath;
            if (string.IsNullOrEmpty(launcher) || !File.Exists(launcher))
            {
                return (false, "找不到 Pi 的启动脚本，先确认 Pi 还装在原来那个目录");
            }

            var node = PiLocator.ResolveNode();
            var environment = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            var nodeDirectory = Path.GetDirectoryName(node);
            if (!string.IsNullOrWhiteSpace(nodeDirectory))
            {
                var path = Environment.GetEnvironmentVariable("PATH") ?? string.Empty;
                environment["PATH"] = path.Length == 0 ? nodeDirectory : nodeDirectory + ";" + path;
            }

            var runner = RunnerClient.TryConnect();
            if (runner is null)
            {
                return (false, "这台电脑的执行代理没连上，先确认停在登录后的桌面");
            }

            var tail = new StringBuilder();
            await using var transport = runner.Start(
                new PiCommand(node, new[] { launcher }.Concat(targets).ToArray(), environment),
                PiLocator.AgentDirectory);

            var stdout = PumpAsync(transport.Output, tail);
            var stderr = PumpAsync(transport.Error, tail);

            var finished = await Task.Run(() => transport.WaitForExit(Timeout)).ConfigureAwait(false);
            if (!finished)
            {
                transport.Kill();
                return (false, "升级卡住了，已经把它停掉");
            }

            await Task.WhenAll(stdout, stderr).ConfigureAwait(false);
            if (transport.ExitCode == 0)
            {
                return (true, string.Empty);
            }

            var reason = LastLine(tail.ToString());
            return (false, reason.Length > 0 ? reason : $"升级程序报了错（退出码 {transport.ExitCode}）");
        }
        catch (Exception error)
        {
            Log.Write("升级 Pi 失败：" + error.Message, error);
            return (false, error.Message);
        }
        finally
        {
            _gate.Release();
        }
    }

    /// <summary>Drain the child output (an unread pipe blocks), keeping the last few lines as the failure reason.</summary>
    private static async Task PumpAsync(TextReader reader, StringBuilder tail)
    {
        try
        {
            while (await reader.ReadLineAsync().ConfigureAwait(false) is { } line)
            {
                var text = line.Trim();
                if (text.Length == 0)
                {
                    continue;
                }

                // Keep only the last few lines: npm progress output means nothing to the user.
                tail.Append(text).Append('\n');
                if (tail.Length > 4000)
                {
                    tail.Remove(0, tail.Length - 2000);
                }
            }
        }
        catch (Exception)
        {
            // Reading from a killed process throws; count what was already read.
        }
    }

    private static string LastLine(string text) =>
        text.Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .LastOrDefault()?.Trim() ?? string.Empty;
}
