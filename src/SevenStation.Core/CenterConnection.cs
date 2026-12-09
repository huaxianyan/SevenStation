using System.Collections.Concurrent;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json.Nodes;
using SevenStation.Shared;

namespace SevenStation.Core;

/// <summary>One client connection. Command responses go back on this connection; session events are broadcast to all of them.</summary>
public sealed class CenterConnection
{
    private const int MaxMessageBytes = 8 * 1024 * 1024;

    private readonly WebSocket _socket;
    private readonly CenterHub _hub;
    private readonly SemaphoreSlim _sendLock = new(1, 1);
    private readonly ConcurrentDictionary<string, byte> _inflight = new();
    private int _closed;

    public string Id { get; } = "c-" + Guid.NewGuid().ToString("N")[..8];

    public CenterConnection(WebSocket socket, CenterHub hub)
    {
        _socket = socket;
        _hub = hub;
    }

    public async Task RunAsync(CancellationToken cancellationToken)
    {
        if (!_hub.Join(this))
        {
            // The service is stopping: do not log this as a normal client.
            return;
        }
        Log.Write($"客户端连上 {Id}");
        try
        {
            var buffer = new byte[64 * 1024];
            using var message = new MemoryStream();

            while (_socket.State == WebSocketState.Open && !cancellationToken.IsCancellationRequested)
            {
                var result = await _socket.ReceiveAsync(buffer, cancellationToken);
                if (result.MessageType == WebSocketMessageType.Close)
                {
                    break;
                }

                message.Write(buffer, 0, result.Count);
                if (message.Length > MaxMessageBytes)
                {
                    Log.Write($"客户端 {Id} 单条消息超过 {MaxMessageBytes} 字节，断开");
                    break;
                }

                if (!result.EndOfMessage)
                {
                    continue;
                }

                var json = Encoding.UTF8.GetString(message.GetBuffer(), 0, (int)message.Length);
                message.SetLength(0);

                JsonObject? command;
                try
                {
                    command = JsonNode.Parse(json) as JsonObject;
                }
                catch (Exception ex)
                {
                    Log.Write($"客户端 {Id} 发来无法解析的消息", ex);
                    continue;
                }

                if (command is not null)
                {
                    // Each command runs independently, so a slow one does not block later messages.
                    _ = Task.Run(() => _hub.HandleAsync(command, this), CancellationToken.None);
                }
            }
        }
        catch (OperationCanceledException)
        {
            // Service shutting down.
        }
        catch (WebSocketException ex)
        {
            Log.Write($"客户端 {Id} 连接中断：{ex.Message}");
        }
        finally
        {
            _hub.Leave(this);
            await CloseQuietlyAsync();
            Log.Write($"客户端断开 {Id}");
        }
    }

    /// <summary>Fire and forget.</summary>
    public void Send(JsonObject payload)
    {
        _ = SendAsync(payload);
    }

    public async Task SendAsync(JsonObject payload)
    {
        if (Volatile.Read(ref _closed) == 1 || _socket.State != WebSocketState.Open)
        {
            return;
        }

        var text = payload.ToJsonString(CenterHub.SerializerOptions);
        await _sendLock.WaitAsync();
        try
        {
            if (_socket.State != WebSocketState.Open)
            {
                return;
            }

            await _socket.SendAsync(Encoding.UTF8.GetBytes(text), WebSocketMessageType.Text, true, CancellationToken.None);
        }
        catch (WebSocketException)
        {
            // Peer already gone; the receive loop in RunAsync cleans up.
        }
        finally
        {
            _sendLock.Release();
        }
    }


    /// <summary>
    /// Disconnect at once, skipping the close handshake. Used during shutdown: Kestrel waits for every connection to finish, and a client that does not let go keeps the process alive, so the service looks stuck in "stopping" and the restart outside waits until timeout.
    /// </summary>
    public void Abort()
    {
        Interlocked.Exchange(ref _closed, 1);
        try
        {
            _socket.Abort();
        }
        catch
        {
            // Already disconnected.
        }
    }

    private async Task CloseQuietlyAsync()
    {
        if (Interlocked.Exchange(ref _closed, 1) == 1)
        {
            return;
        }

        try
        {
            if (_socket.State == WebSocketState.Open || _socket.State == WebSocketState.CloseReceived)
            {
                await _socket.CloseAsync(WebSocketCloseStatus.NormalClosure, "bye", CancellationToken.None);
            }
        }
        catch
        {
            // Already disconnected.
        }
        finally
        {
            _socket.Dispose();
        }
    }
}
