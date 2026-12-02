using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.IO;
using System.IO.Pipes;
using System.Linq;
using System.Text;
using System.Text.Json.Nodes;
using SevenStation.Core.Rpc;
using SevenStation.Shared;

namespace SevenStation.Core.Runner;

/// <summary>
/// Execution proxy: Core starts it with <c>--runner</c> so it stays inside the logged-in user session. It does exactly one thing - start the process Core asks for and relay the three pipes; everything about how Pi is used belongs to Core.
/// </summary>
internal static class RunnerHost
{
    private const int PipeBuffer = 64 * 1024;

    [DllImport("kernel32.dll")]
    private static extern bool FreeConsole();

    public static int Run()
    {
        // The proxy is a console program inside the login session: without detaching, the
        // scheduled task pops a cmd window, and closing it sends CTRL_CLOSE and kills the process
        // (task result 0xC000013A). All three pipes are anonymous pipes, no console involved.
        FreeConsole();

        try
        {
            Log.Initialize(Path.Combine(ProductPaths.ClientHome, "logs"), "runner.log");
        }
        catch
        {
            // Keep working even when the log cannot be written.
        }

        Log.Write($"执行代理启动，PID {Environment.ProcessId}，" +
            $"用户 {Environment.UserDomainName}\\{Environment.UserName}，会话 {Process.GetCurrentProcess().SessionId}");

        while (true)
        {
            NamedPipeServerStream? server;
            try
            {
                server = new NamedPipeServerStream(
                    RunnerClient.PipeName, PipeDirection.InOut, 1, PipeTransmissionMode.Byte,
                    PipeOptions.Asynchronous, PipeBuffer, PipeBuffer);
            }
            catch (Exception error)
            {
                // One is already running (there should only ever be one per user).
                Log.Write("建不出管道，可能已经有一个代理在跑：" + error.Message);
                return 0;
            }

            using (server)
            {
                server.WaitForConnection();
                Log.Write("核心连上来了。");
                new RunnerConnection(server).Serve();
                Log.Write("核心断开了，收掉这条连接上的 Pi。");
            }
        }
    }
}

/// <summary>One pipe connection = one Core. When that Core is gone, collect all of its Pi children instead of leaving orphans.</summary>
internal sealed class RunnerConnection
{
    private readonly NamedPipeServerStream _pipe;
    private readonly StreamReader _reader;
    private readonly StreamWriter _writer;
    private readonly object _writeLock = new();
    private readonly Dictionary<string, Process> _children = new(StringComparer.Ordinal);

    public RunnerConnection(NamedPipeServerStream pipe)
    {
        _pipe = pipe;
        _reader = new StreamReader(pipe, new UTF8Encoding(false));
        _writer = new StreamWriter(pipe, new UTF8Encoding(false)) { AutoFlush = true };
    }

    public void Serve()
    {
        try
        {
            while (_reader.ReadLine() is { } line)
            {
                if (line.Length == 0)
                {
                    continue;
                }

                JsonObject? frame;
                try
                {
                    frame = JsonNode.Parse(line) as JsonObject;
                }
                catch
                {
                    continue;
                }

                if (frame is null)
                {
                    continue;
                }

                try
                {
                    Handle(frame);
                }
                catch (Exception error)
                {
                    Log.Write("代理处理请求失败：" + error.Message, error);
                    Send(new JsonObject
                    {
                        ["op"] = "failed",
                        ["id"] = frame["id"]?.GetValue<string>() ?? string.Empty,
                        ["message"] = error.Message,
                    });
                }
            }
        }
        catch (Exception error)
        {
            Log.Write("读管道失败：" + error.Message);
        }
        finally
        {
            KillAll();
        }
    }

    private void Handle(JsonObject frame)
    {
        var id = frame["id"]?.GetValue<string>() ?? string.Empty;
        switch (frame["op"]?.GetValue<string>())
        {
            case "start":
                Start(frame, id);
                break;

            case "line":
                if (_children.TryGetValue(id, out var target))
                {
                    try
                    {
                        target.StandardInput.WriteLine(frame["text"]?.GetValue<string>() ?? string.Empty);
                        target.StandardInput.Flush();
                    }
                    catch (IOException)
                    {
                    }
                }

                break;

            case "eof":
                if (_children.TryGetValue(id, out var closing))
                {
                    try
                    {
                        closing.StandardInput.Close();
                    }
                    catch
                    {
                    }
                }

                break;

            case "kill":
                if (_children.TryGetValue(id, out var victim))
                {
                    try
                    {
                        victim.Kill(entireProcessTree: true);
                    }
                    catch
                    {
                    }
                }

                break;
        }
    }

    /// <summary>
    /// Start a process inside this session: that is the whole point - environment, credentials and window station all belong to the logged-in user.
    /// </summary>
    private void Start(JsonObject frame, string id)
    {
        var exe = frame["exe"]?.GetValue<string>()
            ?? throw new InvalidOperationException("没有给可执行文件。");

        var psi = new ProcessStartInfo(exe)
        {
            WorkingDirectory = frame["cwd"]?.GetValue<string>() ?? Environment.CurrentDirectory,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            UseShellExecute = false,
            CreateNoWindow = true,
            StandardInputEncoding = new UTF8Encoding(false),
            StandardOutputEncoding = new UTF8Encoding(false),
            StandardErrorEncoding = new UTF8Encoding(false),
        };

        if (frame["args"] is JsonArray arguments)
        {
            foreach (var argument in arguments)
            {
                psi.ArgumentList.Add(argument?.GetValue<string>() ?? string.Empty);
            }
        }

        if (frame["env"] is JsonObject environment)
        {
            foreach (var pair in environment)
            {
                psi.Environment[pair.Key] = pair.Value?.GetValue<string>() ?? string.Empty;
            }
        }

        Log.Write($"起进程 {exe}，工作目录 {psi.WorkingDirectory}，参数 {psi.ArgumentList.Count} 个");
        var process = Process.Start(psi)
            ?? throw new InvalidOperationException("起不来：" + exe);
        Log.Write($"进程起来了，PID {process.Id}");

        _children[id] = process;
        Send(new JsonObject { ["op"] = "started", ["id"] = id, ["pid"] = process.Id });

        _ = Task.Run(() => Pump(process.StandardOutput, id, "out"));
        _ = Task.Run(() => Pump(process.StandardError, id, "err"));
        _ = Task.Run(() =>
        {
            var code = -1;
            try
            {
                process.WaitForExit();
                code = process.ExitCode;
            }
            catch
            {
                // No exit code available; skip it.
            }

            _children.Remove(id);
            Send(new JsonObject { ["op"] = "exit", ["id"] = id, ["code"] = code });
            process.Dispose();
        });
    }

    private void Pump(StreamReader reader, string id, string op)
    {
        try
        {
            while (reader.ReadLine() is { } line)
            {
                Send(new JsonObject { ["op"] = op, ["id"] = id, ["text"] = line });
            }
        }
        catch
        {
            // Normal when the process exits.
        }
    }

    private void Send(JsonObject frame)
    {
        lock (_writeLock)
        {
            try
            {
                _writer.WriteLine(frame.ToJsonString());
            }
            catch
            {
                // Core disconnected; the layer above collects the child processes.
            }
        }
    }

    private void KillAll()
    {
        foreach (var process in _children.Values.ToArray())
        {
            try
            {
                process.Kill(entireProcessTree: true);
            }
            catch
            {
            }
        }

        _children.Clear();
    }
}
