using System.IO;

namespace SevenStation.Core.Rpc;

/// <summary>
/// Transport of the Pi subprocess: who starts it and where its three pipes come from.
/// When Core runs in Session 0 it must go through the execution proxy in the user session,
/// otherwise Pi gets the SYSTEM environment and window station.
/// </summary>
public interface IPiTransport : IAsyncDisposable
{
    /// <summary>Written to Pi stdin (line by line).</summary>
    Stream Input { get; }

    /// <summary>Pi stdout, one protocol record per line.</summary>
    TextReader Output { get; }

    /// <summary>Pi stderr, diagnostics only.</summary>
    TextReader Error { get; }

    bool HasExited { get; }

    int ExitCode { get; }

    /// <summary>Wait for exit; returns false on timeout.</summary>
    bool WaitForExit(TimeSpan timeout);

    void Kill();
}
