using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Text.Json.Nodes;
using SevenStation.Core.Agents;
using SevenStation.Shared;

namespace SevenStation.Core.Rpc;

/// <summary>
/// One <c>pi --mode rpc</c> subprocess. The protocol is strict JSONL: one record per line,
/// split on LF only. stdout carries protocol records only; stderr is diagnostics, never
/// parsed.
/// </summary>
public sealed class PiSession : IAsyncDisposable
{
    private readonly IPiTransport _transport;
    private readonly StreamWriter _input;
    private readonly ConcurrentDictionary<string, TaskCompletionSource<JsonObject>> _pending = new();
    private readonly StringBuilder _stderr = new();
    private readonly object _writeLock = new();
    private int _nextId;
    private volatile bool _disposed;

    /// <summary>Every stdout record received (session events and extension requests, not just responses).</summary>
    public event Action<JsonObject>? RecordReceived;

    /// <summary>The subprocess exited. Arguments: exit code and the tail of stderr.</summary>
    public event Action<int, string>? Exited;

    public string WorkingDirectory { get; }
    public string? SessionPath { get; }
    public bool IsRunning => !_disposed && !_transport.HasExited;

    /// <summary>Closed by us (restart, shutdown), not a Pi crash. The Exited callback decides from this whether to broadcast.</summary>
    public bool ClosedByUs { get; private set; }

    private PiSession(IPiTransport transport, string workingDirectory, string? sessionPath)
    {
        _transport = transport;
        _input = new StreamWriter(transport.Input, new UTF8Encoding(false)) { AutoFlush = false };
        WorkingDirectory = workingDirectory;
        SessionPath = sessionPath;
    }

    public static PiSession Start(string workingDirectory, string? sessionPath, string? conversationId = null)
    {
        PiLocator.EnsureInstalled();
        if (!Directory.Exists(workingDirectory))
        {
            throw new DirectoryNotFoundException($"工作目录不存在：{workingDirectory}");
        }

        // PiHost decides who starts this process: Core itself (user session) or the execution proxy (Core running as a service in Session 0).
        var transport = PiHost.Open(workingDirectory, sessionPath, conversationId);
        var session = new PiSession(transport, workingDirectory, sessionPath);
        session.ReadStdout();
        session.ReadStderr();
        return session;
    }

    private void ReadStdout()
    {
        _ = Task.Run(async () =>
        {
            try
            {
                var reader = _transport.Output;
                while (await reader.ReadLineAsync().ConfigureAwait(false) is { } line)
                {
                    if (line.Length == 0)
                    {
                        continue;
                    }

                    JsonObject? record;
                    try
                    {
                        record = JsonNode.Parse(line) as JsonObject;
                    }
                    catch
                    {
                        continue;
                    }

                    if (record is null)
                    {
                        continue;
                    }

                    if (record["type"]?.GetValue<string>() == "response")
                    {
                        var id = record["id"]?.GetValue<string>();
                        if (id is not null && _pending.TryRemove(id, out var tcs))
                        {
                            tcs.TrySetResult(record);
                            continue;
                        }

                        // A response without an id (parse failure, for instance) still goes up for display.
                        RecordReceived?.Invoke(record);
                        continue;
                    }

                    RecordReceived?.Invoke(record);
                }
            }
            catch (Exception ex)
            {
                _stderr.Append("[stdout 读取失败] ").Append(ex.Message).Append('\n');
            }

            int code = -1;
            try
            {
                if (_transport.WaitForExit(TimeSpan.FromSeconds(5)))
                {
                    code = _transport.ExitCode;
                }
            }
            catch
            {
                // The process may already be disposed.
            }

            foreach (var kv in _pending)
            {
                kv.Value.TrySetException(new InvalidOperationException("Pi 子进程已退出。"));
            }

            _pending.Clear();
            Exited?.Invoke(code, StderrTail());
        });
    }

    private void ReadStderr()
    {
        _ = Task.Run(async () =>
        {
            try
            {
                var reader = _transport.Error;
                while (await reader.ReadLineAsync().ConfigureAwait(false) is { } line)
                {
                    AppendStderr(line);
                }
            }
            catch
            {
                // Normal when the process exits.
            }
        });
    }

    private void AppendStderr(string line)
    {
        lock (_stderr)
        {
            _stderr.Append(line).Append('\n');
            if (_stderr.Length > 32_000)
            {
                _stderr.Remove(0, _stderr.Length - 16_000);
            }
        }
    }

    public string StderrTail()
    {
        lock (_stderr)
        {
            var lines = _stderr.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries);
            return string.Join('\n', lines.TakeLast(20));
        }
    }

    /// <summary>Send a command and wait for its response. Events are unaffected and keep flowing through <see cref="RecordReceived"/>.</summary>
    public async Task<JsonObject> SendAsync(JsonObject command, TimeSpan? timeout = null)
    {
        if (_disposed)
        {
            throw new InvalidOperationException("会话已关闭。");
        }

        var id = "req-" + Interlocked.Increment(ref _nextId).ToString();
        command["id"] = id;
        var tcs = new TaskCompletionSource<JsonObject>(TaskCreationOptions.RunContinuationsAsynchronously);
        _pending[id] = tcs;

        try
        {
            lock (_writeLock)
            {
                _input.WriteLine(command.ToJsonString());
                _input.Flush();
            }
        }
        catch (Exception ex)
        {
            _pending.TryRemove(id, out _);
            throw new InvalidOperationException($"写入 Pi 子进程失败：{ex.Message}", ex);
        }

        var limit = timeout ?? TimeSpan.FromSeconds(30);
        var finished = await Task.WhenAny(tcs.Task, Task.Delay(limit)).ConfigureAwait(false);
        if (finished != tcs.Task)
        {
            _pending.TryRemove(id, out _);
            throw new TimeoutException($"Pi 在 {limit.TotalSeconds:0} 秒内没有响应 {command["type"]}。");
        }

        return await tcs.Task.ConfigureAwait(false);
    }

    /// <summary>Write a record that expects no response (extension UI replies and similar).</summary>
    public void SendNoReply(JsonObject record)
    {
        if (_disposed)
        {
            return;
        }

        lock (_writeLock)
        {
            _input.WriteLine(record.ToJsonString());
            _input.Flush();
        }
    }

    public async ValueTask DisposeAsync()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        ClosedByUs = true;
        try
        {
            // Closing stdin asks for an orderly exit; Pi finishes what it is doing, so allow time before killing.
            _input.Close();
        }
        catch
        {
            // Already exited.
        }

        await Task.Run(() =>
        {
            if (!_transport.WaitForExit(TimeSpan.FromSeconds(8)))
            {
                _transport.Kill();
            }
        }).ConfigureAwait(false);

        await _transport.DisposeAsync().ConfigureAwait(false);
    }
}
