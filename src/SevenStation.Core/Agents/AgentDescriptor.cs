namespace SevenStation.Core.Agents;

/// <summary>
/// What an Agent supports. The client decides what to show from this table alone and never branches on the Agent name, so adding an Agent does not touch the UI.
/// </summary>
public sealed record AgentCapabilities
{
    public bool Tools { get; init; }

    public bool ThinkingLevels { get; init; }

    public bool Models { get; init; }

    public bool ContextUsage { get; init; }

    public bool Compaction { get; init; }

    public bool Extensions { get; init; }

    public bool Skills { get; init; }

    public bool Commands { get; init; }

    public bool Attachments { get; init; }
}

/// <summary>
/// The Agent card reported to clients. <see cref="Info"/> is a human-readable list of rows (version, directory) that the Agent fills in itself and the UI lays out as-is.
/// </summary>
public sealed record AgentDescriptor(
    string Id,
    string Name,
    string Version,
    bool Ready,
    AgentCapabilities Capabilities,
    IReadOnlyList<AgentInfoRow> Info);

public sealed record AgentInfoRow(string Label, string Value);

/// <summary>
/// Registry of Agents inside the Host. Only Pi for now; adding another happens here, and neither Host dispatch nor the client needs to change.
/// </summary>
public static class AgentRegistry
{
    public const string PiId = "pi";

    public static string PrimaryId => PiId;

    public static IReadOnlyList<AgentDescriptor> Describe() => [PiAgent.Describe()];

    public static AgentDescriptor Primary =>
        Describe().FirstOrDefault(agent => agent.Id == PrimaryId) ?? Describe()[0];
}
