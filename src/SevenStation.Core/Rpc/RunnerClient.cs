using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Text.Json.Nodes;
using SevenStation.Shared;

namespace SevenStation.Core.Rpc;

/// <summary>
/// The pipe to the execution proxy in the user session. One pipe carries every Pi session, framed by id. When the proxy is absent (not logged in, closed) <see cref="TryConnect"/> returns null and the caller explains it in plain words; it never falls back to starting Pi as SYSTEM.
/// </summary>
internal sealed class RunnerClient
{
    internal static string PipeName =>
        Environment.GetEnvironmentVariable("SEVENSTATION_RUNNER_PIPE") is { Length: > 0 } custom
            ? custom.Trim()
            : "sevenstation-runner";

    private static readonly object Gate = new();
    private static RunnerClient? _shared;

    /// <summary>Must match the task RunnerTask creates and Control may also create.</summary>
    private const string TaskName = RunnerTask.Name;

    private static DateTime _lastKick = DateTime.MinValue;

    /// <summary>
    /// Starts the logon task when the proxy is missing.
    ///
    /// The proxy runs inside the user session and does not survive an install (the installer
    /// replaces both binaries), while the scheduled task only fires at logon. Only Control used to
    /// trigger it, so upgrading and then not reopening Control left Pi with "执行代理没连上" and no
    /// hint about why. Triggering needs no elevation, and a missing task (Control never ran) just
    /// fails quietly - the caller still reports the real problem.
    ///
    /// Throttled: status probes happen often, and each miss would otherwise spawn schtasks.
    /// </summary>
    public static void KickTask()
    {
        var now = DateTime.UtcNow;
        if (now - _lastKick < TimeSpan.FromSeconds(15))
        {
            return;
        }

        _lastKick = now;

        // The task may not exist at all: only Control used to create it, so an install that never
        // opened Control left Core with no way to start the proxy. Register it in the background —
        // creating it shells out to schtasks, which must not hold up a request or the start-up path.
        _ = Task.Run(RunnerTask.Ensure);

        try
        {
            Process.Start(new ProcessStartInfo("schtasks.exe", $"/run /tn \"{TaskName}\"")
            {
                CreateNoWindow = true,
                UseShellExecute = false,
            });
            Log.Write("执行代理没连上，已触发登录任务。");
        }
        catch (Exception error)
        {
            Log.Write("拉不起执行代理：" + error.Message);
        }
    }

    /// <summary>Whether the execution proxy is connected right now. The settings page and Control show status from this.</summary>
    public static bool IsConnected
    {
        get
        {
            lock (Gate)
            {
                return _shared is { _dead: false };
            }
        }
    }

    /// <summary>
    /// True when connected, otherwise try once and answer. Core connects lazily (only when Pi is needed), but the status page must show whether the proxy is there, so this probes.
    /// </summary>
    public static bool Probe() => IsConnected || TryConnect() is not null;

    private readonly NamedPipeClientStream _pipe;
    private readonly StreamReader _reader;
    private readonly StreamWriter _writer;
    private readonly ConcurrentDictionary<string, RunnerTransport> _sessions = new();
    private readonly object _writeLock = new();
    private int _nextId;
    private volatile bool _dead;

    private RunnerClient(NamedPipeClientStream pipe)
    {
        _pipe = pipe;
        _reader = new StreamReader(pipe, new UTF8Encoding(false));
        _writer = new StreamWriter(pipe, new UTF8Encoding(false)) { AutoFlush = true };
        _ = Task.Run(ReadLoop);
    }

    public static RunnerClient? TryConnect()
    {
        lock (Gate)
        {
            if (_shared is { _dead: false })
            {
                return _shared;
            }

            try
            {
                // The handle must be asynchronous: a blocking read on a synchronous handle also blocks writes on the same handle (reading while writing deadlocks).
                var pipe = new NamedPipeClientStream(".", PipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
                pipe.Connect(1500);
                _shared = new RunnerClient(pipe);
                Log.Write("连上执行代理（用户会话）。");
                return _shared;
            }
            catch (Exception error)
            {
                Log.Write("连不上执行代理：" + error.Message);
                KickTask();
                return null;
            }
        }
    }

    public RunnerTransport Start(PiCommand command, string workingDirectory)
    {
        if (_dead)
        {
            throw new InvalidOperationException("执行代理的连接已经断了。");
        }

        var id = "s" + Interlocked.Increment(ref _nextId);
        var transport = new RunnerTransport(this, id);
        _sessions[id] = transport;

        var arguments = new JsonArray();
        foreach (var argument in command.Arguments)
        {
            arguments.Add(argument);
        }

        var environment = new JsonObject();
        foreach (var pair in command.Environment)
        {
            environment[pair.Key] = pair.Value;
        }

        try
        {
            Send(new JsonObject
            {
                ["op"] = "start",
                ["id"] = id,
                ["exe"] = command.Exe,
                ["args"] = arguments,
                ["cwd"] = workingDirectory,
                ["env"] = environment,
            });
        }
        catch
        {
            _sessions.TryRemove(id, out _);
            throw;
        }

        return transport;
    }

    internal void Send(JsonObject frame)
    {
        if (_dead)
        {
            throw new InvalidOperationException("执行代理的连接已经断了。");
        }

        lock (_writeLock)
        {
            try
            {
                _writer.WriteLine(frame.ToJsonString());
            }
            catch (Exception error)
            {
                _dead = true;
                throw new InvalidOperationException("写不进执行代理：" + error.Message, error);
            }
        }
    }

    internal void Forget(string id) => _sessions.TryRemove(id, out _);

    private void ReadLoop()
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

                var id = frame["id"]?.GetValue<string>();
                if (id is not null && _sessions.TryGetValue(id, out var transport))
                {
                    transport.Handle(frame);
                }
            }
        }
        catch (Exception error)
        {
            Log.Write("执行代理的管道断了：" + error.Message);
        }

        _dead = true;
        lock (Gate)
        {
            if (ReferenceEquals(_shared, this))
            {
                _shared = null;
            }
        }

        // Connection gone: every Pi session on it is void; the proxy already collected them.
        foreach (var transport in _sessions.Values)
        {
            transport.Lost();
        }

        _sessions.Clear();
        _pipe.Dispose();
    }
}

/// <summary>One Pi session on the pipe.</summary>
internal sealed class RunnerTransport : IPiTransport
{
    private readonly RunnerClient _client;
    private readonly string _id;
    private readonly BlockingLineReader _output = new();
    private readonly BlockingLineReader _error = new();
    private readonly LineInput _input;
    private readonly TaskCompletionSource<int> _exit = new(TaskCreationOptions.RunContinuationsAsynchronously);
    private volatile bool _exited;

    public RunnerTransport(RunnerClient client, string id)
    {
        _client = client;
        _id = id;
        _input = new LineInput(this);
    }

    public Stream Input => _input;

    public TextReader Output => _output;

    public TextReader Error => _error;

    public bool HasExited => _exited;

    public int ExitCode => _exit.Task.IsCompleted ? _exit.Task.Result : -1;

    public bool WaitForExit(TimeSpan timeout) => _exit.Task.Wait(timeout);

    public void Kill()
    {
        try
        {
            _client.Send(new JsonObject { ["op"] = "kill", ["id"] = _id });
        }
        catch
        {
            // The pipe broke; the proxy already collected the child process.
        }
    }

    internal void Handle(JsonObject frame)
    {
        switch (frame["op"]?.GetValue<string>())
        {
            case "out":
                _output.Push(frame["text"]?.GetValue<string>() ?? string.Empty);
                break;
            case "err":
                _error.Push(frame["text"]?.GetValue<string>() ?? string.Empty);
                break;
            case "failed":
                _error.Push(frame["message"]?.GetValue<string>() ?? "执行代理没能起 Pi。");
                Finish(-1);
                break;
            case "exit":
                Finish(frame["code"]?.GetValue<int>() ?? -1);
                break;
        }
    }

    /// <summary>The proxy connection dropped: this session is void too, so the caller does not wait forever.</summary>
    internal void Lost()
    {
        _error.Push("执行代理断开了。");
        Finish(-1);
    }

    internal void SendLine(string line) =>
        _client.Send(new JsonObject { ["op"] = "line", ["id"] = _id, ["text"] = line });

    internal void SendEof()
    {
        try
        {
            _client.Send(new JsonObject { ["op"] = "eof", ["id"] = _id });
        }
        catch
        {
            // Already disconnected.
        }
    }

    private void Finish(int code)
    {
        _exited = true;
        _output.Complete();
        _error.Complete();
        _exit.TrySetResult(code);
        _client.Forget(_id);
    }

    public ValueTask DisposeAsync()
    {
        // Same as starting a process directly: close stdin to ask for an orderly exit, kill if it does not.
        _input.Close();
        if (!WaitForExit(TimeSpan.FromSeconds(8)))
        {
            Kill();
        }

        _client.Forget(_id);
        return ValueTask.CompletedTask;
    }
}

/// <summary>Lines pushed by the proxy, queued by line for PiSession to read.</summary>
internal sealed class BlockingLineReader : TextReader
{
    private readonly BlockingCollection<string> _lines = new();

    public void Push(string line)
    {
        try
        {
            _lines.Add(line);
        }
        catch (InvalidOperationException)
        {
            // Already finished; later lines are dropped.
        }
    }

    public void Complete()
    {
        try
        {
            _lines.CompleteAdding();
        }
        catch (ObjectDisposedException)
        {
            // Already finished.
        }
    }

    public override string? ReadLine()
    {
        try
        {
            return _lines.TryTake(out var line, Timeout.Infinite) ? line : null;
        }
        catch (InvalidOperationException)
        {
            // The queue is finished (ObjectDisposedException is a subclass), end of stream.
            return null;
        }
    }
}

/// <summary>
/// Direction into Pi: Core only writes whole lines, so split on LF and send one frame per line.
/// </summary>
internal sealed class LineInput : Stream
{
    private readonly RunnerTransport _owner;
    private readonly List<byte> _pending = new();

    public LineInput(RunnerTransport owner) => _owner = owner;

    public override bool CanRead => false;

    public override bool CanSeek => false;

    public override bool CanWrite => true;

    public override long Length => throw new NotSupportedException();

    public override long Position
    {
        get => throw new NotSupportedException();
        set => throw new NotSupportedException();
    }

    public override void Write(byte[] buffer, int offset, int count) =>
        Write(buffer.AsSpan(offset, count));

    public override void Write(ReadOnlySpan<byte> buffer)
    {
        foreach (var value in buffer)
        {
            if (value != (byte)'\n')
            {
                _pending.Add(value);
                continue;
            }

            // StreamWriter uses CRLF; strip the trailing \r, otherwise Pi receives JSON with an extra character.
            var line = Encoding.UTF8.GetString(_pending.ToArray()).TrimEnd('\r');
            _pending.Clear();
            _owner.SendLine(line);
        }
    }

    public override void Flush()
    {
        // Each line is sent as soon as it is written; there is no buffer.
    }

    public override int Read(byte[] buffer, int offset, int count) => throw new NotSupportedException();

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _owner.SendEof();
        }

        base.Dispose(disposing);
    }
}
