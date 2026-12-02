using System.Collections.Generic;
using System.IO;

namespace SevenStation.Core.Rpc;

/// <summary>Everything needed to start one Pi. Core computes it, the execution proxy only follows it.</summary>
internal sealed record PiCommand(
    string Exe,
    IReadOnlyList<string> Arguments,
    IReadOnlyDictionary<string, string> Environment);
