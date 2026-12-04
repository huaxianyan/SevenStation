using System.IO;
using System.Globalization;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace SevenStation.Core.Storage;

public sealed record Conversation(
    string Id,
    string Title,
    string Cwd,
    string? PiSessionFile,
    long CreatedAt,
    long UpdatedAt,
    int MessageCount,
    string? Stats,
    string? Model,
    string? ThinkingLevel);

/// <summary>
/// Core own conversation store. Clients read only this and never touch the Pi session directory. Pi session files appear only as a binding field here: passed to Pi when resuming, never shown in the UI.
/// </summary>
public sealed class ConversationStore : IDisposable
{
    private readonly SqliteConnection _connection;
    private readonly object _gate = new();

    public ConversationStore(string databasePath)
    {
        var directory = Path.GetDirectoryName(databasePath);
        if (!string.IsNullOrEmpty(directory))
        {
            Directory.CreateDirectory(directory);
        }

        _connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = databasePath,
            Mode = SqliteOpenMode.ReadWriteCreate,
        }.ToString());
        _connection.Open();

        Execute("PRAGMA journal_mode=WAL;");
        Execute("PRAGMA foreign_keys=ON;");
        Execute("""
            CREATE TABLE IF NOT EXISTS conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL DEFAULT '',
                cwd TEXT NOT NULL,
                pi_session_file TEXT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                message_count INTEGER NOT NULL DEFAULT 0,
                stats TEXT NULL,
                model TEXT NULL,
                thinking_level TEXT NULL
            );
            """);
        Execute("""
            CREATE TABLE IF NOT EXISTS messages (
                conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
                seq INTEGER NOT NULL,
                payload TEXT NOT NULL,
                text TEXT NULL,
                PRIMARY KEY (conversation_id, seq)
            );
            """);

        EnsureMessageTextColumn();
        Execute(@"
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            ");
        Execute("CREATE INDEX IF NOT EXISTS ix_conversations_updated ON conversations(updated_at DESC);");
    }

    public string DatabasePath => _connection.DataSource;

    /// <summary>
    /// Create a conversation. When <paramref name="piSessionFile"/> is set the conversation binds to an existing Pi session file: restoring an old session takes this path, and later turns stay on that Pi session.
    /// </summary>
    public Conversation Create(
        string cwd,
        string? title = null,
        string? piSessionFile = null,
        long? startedAt = null)
    {
        var now = DateTimeOffset.Now.ToUnixTimeMilliseconds();
        var created = startedAt is > 0 ? startedAt.Value : now;
        var id = "c-" + Guid.NewGuid().ToString("N")[..12];
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = """
                INSERT INTO conversations (id, title, cwd, pi_session_file, created_at, updated_at)
                VALUES ($id, $title, $cwd, $file, $created, $now);
                """;
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$title", title ?? string.Empty);
            command.Parameters.AddWithValue("$cwd", cwd);
            command.Parameters.AddWithValue("$file", (object?)piSessionFile ?? DBNull.Value);
            command.Parameters.AddWithValue("$created", created);
            command.Parameters.AddWithValue("$now", now);
            command.ExecuteNonQuery();
        }

        return Get(id)!;
    }

    public IReadOnlyList<Conversation> List()
    {
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = """
                SELECT id, title, cwd, pi_session_file, created_at, updated_at, message_count, stats, model, thinking_level
                FROM conversations ORDER BY updated_at DESC;
                """;
            using var reader = command.ExecuteReader();
            var items = new List<Conversation>();
            while (reader.Read())
            {
                items.Add(Read(reader));
            }

            return items;
        }
    }

    /// <summary>
    /// Search title and body together. A body hit returns a short slice around the match for the UI to show as a summary.
    /// </summary>
    public IReadOnlyList<(Conversation Conversation, string? Snippet)> Search(string keyword, int limit = 40)
    {
        var needle = keyword.Trim();
        if (needle.Length == 0)
        {
            return Array.Empty<(Conversation, string?)>();
        }

        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = """
                SELECT c.id, c.title, c.cwd, c.pi_session_file, c.created_at, c.updated_at, c.message_count,
                       c.stats, c.model, c.thinking_level,
                       (SELECT m.text FROM messages m
                          WHERE m.conversation_id = c.id AND m.text LIKE $like
                          ORDER BY m.seq DESC LIMIT 1) AS hit
                FROM conversations c
                WHERE c.title LIKE $like
                   OR EXISTS (SELECT 1 FROM messages m WHERE m.conversation_id = c.id AND m.text LIKE $like)
                ORDER BY c.updated_at DESC
                LIMIT $limit;
                """;
            command.Parameters.AddWithValue("$like", "%" + needle + "%");
            command.Parameters.AddWithValue("$limit", limit);

            using var reader = command.ExecuteReader();
            var items = new List<(Conversation, string?)>();
            while (reader.Read())
            {
                var conversation = Read(reader);
                var hit = reader.IsDBNull(10) ? null : reader.GetString(10);
                items.Add((conversation, Snippet(hit, needle)));
            }

            return items;
        }
    }

    /// <summary>Messages are stored as raw JSON; decode to readable text before slicing.</summary>
    private static string PayloadText(string? payload)
    {
        if (string.IsNullOrEmpty(payload))
        {
            return string.Empty;
        }

        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(payload);
            var root = document.RootElement;
            if (!root.TryGetProperty("content", out var content))
            {
                return payload;
            }

            if (content.ValueKind == System.Text.Json.JsonValueKind.String)
            {
                return content.GetString() ?? string.Empty;
            }

            if (content.ValueKind != System.Text.Json.JsonValueKind.Array)
            {
                return payload;
            }

            var builder = new System.Text.StringBuilder();
            foreach (var part in content.EnumerateArray())
            {
                if (part.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    builder.Append(part.GetString());
                    continue;
                }

                if (part.TryGetProperty("text", out var text) &&
                    text.ValueKind == System.Text.Json.JsonValueKind.String)
                {
                    builder.Append(text.GetString());
                }
            }

            return builder.ToString();
        }
        catch
        {
            return payload;
        }
    }

    private static string? Snippet(string? content, string needle)
    {
        if (string.IsNullOrEmpty(content))
        {
            return null;
        }

        var index = content.IndexOf(needle, StringComparison.OrdinalIgnoreCase);
        if (index < 0)
        {
            return null;
        }

        var start = Math.Max(0, index - 30);
        var length = Math.Min(content.Length - start, needle.Length + 80);
        var text = content.Substring(start, length).ReplaceLineEndings(" ");
        return (start > 0 ? "…" : string.Empty) + text + (start + length < content.Length ? "…" : string.Empty);
    }

    public Conversation? Get(string id)
    {
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = """
                SELECT id, title, cwd, pi_session_file, created_at, updated_at, message_count, stats, model, thinking_level
                FROM conversations WHERE id = $id;
                """;
            command.Parameters.AddWithValue("$id", id);
            using var reader = command.ExecuteReader();
            return reader.Read() ? Read(reader) : null;
        }
    }

    /// <summary>
    /// Read a window of messages from the end: skip <paramref name="skipFromEnd"/> trailing messages, then take <paramref name="limit"/>. A conversation can reach tens of thousands of rows and hundreds of MB, so loading it whole would block both the main thread and the network; the UI always reads a window.
    /// </summary>
    public (JsonArray Messages, int Total) MessageWindow(string id, int limit, int skipFromEnd = 0)
    {
        var messages = new JsonArray();
        int total;
        lock (_gate)
        {
            using (var count = _connection.CreateCommand())
            {
                count.CommandText = "SELECT COUNT(*) FROM messages WHERE conversation_id = $id;";
                count.Parameters.AddWithValue("$id", id);
                total = Convert.ToInt32(count.ExecuteScalar(), CultureInfo.InvariantCulture);
            }

            var skip = Math.Max(0, total - Math.Max(0, skipFromEnd) - Math.Max(0, limit));
            // Only what is still unloaded. Near the top of the history the computed skip clamps to 0
            // while a full page still gets requested, which returned rows the client already had and
            // made the older pages overlap.
            var take = Math.Max(0, total - Math.Max(0, skipFromEnd) - skip);
            using var command = _connection.CreateCommand();
            command.CommandText =
                "SELECT payload FROM messages WHERE conversation_id = $id ORDER BY seq LIMIT $limit OFFSET $skip;";
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$limit", take);
            command.Parameters.AddWithValue("$skip", skip);
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                if (JsonNode.Parse(reader.GetString(0)) is { } node)
                {
                    messages.Add(node);
                }
            }
        }

        return (messages, total);
    }

    /// <summary>Replace the messages wholesale when a turn ends, updating stats, model and session binding along the way.</summary>
    public void SaveTurn(
        string id,
        JsonArray? messages,
        JsonObject? stats,
        JsonObject? state,
        string? title = null)
    {
        var now = DateTimeOffset.Now.ToUnixTimeMilliseconds();
        var storedCount = 0;
        lock (_gate)
        {
            using var transaction = _connection.BeginTransaction();

            if (messages is not null)
            {
                storedCount = MergeMessages(id, messages, transaction);
            }

            var setParts = new List<string> { "updated_at = $now" };
            if (messages is not null)
            {
                setParts.Add("message_count = $count");
            }

            if (stats is not null)
            {
                setParts.Add("stats = $stats");
            }

            if (state is not null)
            {
                setParts.Add("model = $model");
                setParts.Add("thinking_level = $thinking");
                var file = state["sessionFile"]?.GetValue<string>();
                if (!string.IsNullOrEmpty(file))
                {
                    setParts.Add("pi_session_file = $file");
                }
            }

            if (title is not null)
            {
                setParts.Add("title = $title");
            }

            using (var update = _connection.CreateCommand())
            {
                update.Transaction = transaction;
                update.CommandText = $"UPDATE conversations SET {string.Join(", ", setParts)} WHERE id = $id;";
                update.Parameters.AddWithValue("$id", id);
                update.Parameters.AddWithValue("$now", now);
                update.Parameters.AddWithValue("$count", storedCount);
                update.Parameters.AddWithValue("$stats", stats?.ToJsonString() ?? (object)DBNull.Value);
                update.Parameters.AddWithValue("$model", state?["model"]?.ToJsonString() ?? (object)DBNull.Value);
                update.Parameters.AddWithValue(
                    "$thinking",
                    state?["thinkingLevel"]?.GetValue<string>() ?? (object)DBNull.Value);
                update.Parameters.AddWithValue(
                    "$file",
                    state?["sessionFile"]?.GetValue<string>() ?? (object)DBNull.Value);
                update.Parameters.AddWithValue("$title", title ?? string.Empty);
                update.ExecuteNonQuery();
            }

            transaction.Commit();
        }
    }

    /// <summary>
    /// Merge the turn Pi returned into the store, deduplicated by role + timestamp; existing rows are left alone. This used to DELETE and re-insert, but Pi only returns the window after compacting, so one compaction wiped the earlier history (2026-11-20: a user lost a day of records this way).
    /// </summary>
    private int MergeMessages(string id, JsonArray messages, SqliteTransaction transaction)
    {
        var existing = new List<(long Seq, long Stamp, string Payload)>();
        var known = new HashSet<string>(StringComparer.Ordinal);
        using (var read = _connection.CreateCommand())
        {
            read.Transaction = transaction;
            read.CommandText = "SELECT seq, payload FROM messages WHERE conversation_id = $id ORDER BY seq;";
            read.Parameters.AddWithValue("$id", id);
            using var reader = read.ExecuteReader();
            while (reader.Read())
            {
                var payload = reader.GetString(1);
                known.Add(MessageKey(payload));
                existing.Add((reader.GetInt64(0), MessageStamp(payload), payload));
            }
        }

        var fresh = new List<(long Stamp, string Payload)>();
        foreach (var node in messages)
        {
            if (node is null) continue;
            var payload = node.ToJsonString();
            if (!known.Add(MessageKey(payload))) continue;
            fresh.Add((MessageStamp(payload), payload));
        }

        if (fresh.Count == 0)
        {
            return existing.Count;
        }

        var lastStamp = existing.Count == 0 ? long.MinValue : existing.Max(entry => entry.Stamp);
        if (fresh.Exists(entry => entry.Stamp < lastStamp))
        {
            // Returned messages older than the stored ones (crossing a compaction point): rewrite the whole span in time order, the order must not break.
            var all = existing
                .Select((entry, index) => (entry.Stamp, Order: (long)index, entry.Payload))
                .Concat(fresh.Select((entry, index) => (entry.Stamp, Order: (long)(existing.Count + index), entry.Payload)))
                .OrderBy(entry => entry.Stamp)
                .ThenBy(entry => entry.Order)
                .ToList();

            using (var clear = _connection.CreateCommand())
            {
                clear.Transaction = transaction;
                clear.CommandText = "DELETE FROM messages WHERE conversation_id = $id;";
                clear.Parameters.AddWithValue("$id", id);
                clear.ExecuteNonQuery();
            }

            for (var index = 0; index < all.Count; index++)
            {
                InsertMessage(id, index, all[index].Payload, transaction);
            }

            return all.Count;
        }

        var next = existing.Count == 0 ? 0 : existing.Max(entry => entry.Seq) + 1;
        foreach (var (stamp, payload) in fresh)
        {
            InsertMessage(id, next++, payload, transaction);
        }

        return existing.Count + fresh.Count;
    }

    private void InsertMessage(string id, long seq, string payload, SqliteTransaction transaction)
    {
        using var insert = _connection.CreateCommand();
        insert.Transaction = transaction;
        insert.CommandText = """
            INSERT INTO messages (conversation_id, seq, payload, text)
            VALUES ($id, $seq, $payload, $text);
            """;
        insert.Parameters.AddWithValue("$id", id);
        insert.Parameters.AddWithValue("$seq", seq);
        insert.Parameters.AddWithValue("$payload", payload);
        insert.Parameters.AddWithValue("$text", PayloadText(payload));
        insert.ExecuteNonQuery();
    }

    private static string MessageKey(string payload)
    {
        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(payload);
            var root = document.RootElement;
            var role = root.TryGetProperty("role", out var roleValue) ? roleValue.ToString() : string.Empty;
            var stamp = root.TryGetProperty("timestamp", out var stampValue) ? stampValue.ToString() : string.Empty;
            var call = root.TryGetProperty("toolCallId", out var callValue) ? callValue.ToString() : string.Empty;
            return role + "|" + stamp + "|" + call;
        }
        catch
        {
            return payload;
        }
    }

    private static long MessageStamp(string payload)
    {
        try
        {
            using var document = System.Text.Json.JsonDocument.Parse(payload);
            if (document.RootElement.TryGetProperty("timestamp", out var value) &&
                value.ValueKind == System.Text.Json.JsonValueKind.Number)
            {
                return value.GetInt64();
            }
        }
        catch
        {
            // Unparseable timestamps sort first.
        }

        return long.MinValue;
    }

    /// <summary>
    /// Append messages without touching existing content. Used while a turn is still running: the user message and each step result are written as they appear, so switching away and back shows the turn in progress. At the end of the turn <see cref="SaveTurn"/> merges the Pi messages in and drops duplicates.
    /// </summary>
    public int AppendMessages(string id, IEnumerable<JsonNode?> messages)
    {
        var added = 0;
        var now = DateTimeOffset.Now.ToUnixTimeMilliseconds();
        lock (_gate)
        {
            using var transaction = _connection.BeginTransaction();

            long seq;
            using (var next = _connection.CreateCommand())
            {
                next.Transaction = transaction;
                next.CommandText =
                    "SELECT COALESCE(MAX(seq), -1) + 1 FROM messages WHERE conversation_id = $id;";
                next.Parameters.AddWithValue("$id", id);
                seq = Convert.ToInt64(next.ExecuteScalar() ?? 0L);
            }

            foreach (var message in messages)
            {
                if (message is null)
                {
                    continue;
                }

                var json = message.ToJsonString();
                using var insert = _connection.CreateCommand();
                insert.Transaction = transaction;
                insert.CommandText = """
                    INSERT INTO messages (conversation_id, seq, payload, text)
                    VALUES ($id, $seq, $payload, $text);
                    """;
                insert.Parameters.AddWithValue("$id", id);
                insert.Parameters.AddWithValue("$seq", seq);
                insert.Parameters.AddWithValue("$payload", json);
                insert.Parameters.AddWithValue("$text", PayloadText(json));
                insert.ExecuteNonQuery();
                seq += 1;
                added += 1;
            }

            if (added > 0)
            {
                using var update = _connection.CreateCommand();
                update.Transaction = transaction;
                update.CommandText = """
                    UPDATE conversations
                    SET updated_at = $now,
                        message_count = (SELECT COUNT(*) FROM messages WHERE conversation_id = $id)
                    WHERE id = $id;
                    """;
                update.Parameters.AddWithValue("$id", id);
                update.Parameters.AddWithValue("$now", now);
                update.ExecuteNonQuery();
            }

            transaction.Commit();
        }

        return added;
    }

    public void Rename(string id, string title)
    {
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = "UPDATE conversations SET title = $title, updated_at = $now WHERE id = $id;";
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$title", title);
            command.Parameters.AddWithValue("$now", DateTimeOffset.Now.ToUnixTimeMilliseconds());
            command.ExecuteNonQuery();
        }
    }

    public void Delete(string id)
    {
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = "DELETE FROM conversations WHERE id = $id;";
            command.Parameters.AddWithValue("$id", id);
            command.ExecuteNonQuery();
        }
    }

    public string? GetSetting(string key)
    {
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = "SELECT value FROM settings WHERE key = $key;";
            command.Parameters.AddWithValue("$key", key);
            return command.ExecuteScalar() as string;
        }
    }

    public void SetSetting(string key, string value)
    {
        lock (_gate)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = @"INSERT INTO settings (key, value) VALUES ($key, $value)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value;";
            command.Parameters.AddWithValue("$key", key);
            command.Parameters.AddWithValue("$value", value);
            command.ExecuteNonQuery();
        }
    }

    private static Conversation Read(SqliteDataReader reader) => new(
        reader.GetString(0),
        reader.GetString(1),
        reader.GetString(2),
        reader.IsDBNull(3) ? null : reader.GetString(3),
        reader.GetInt64(4),
        reader.GetInt64(5),
        reader.GetInt32(6),
        reader.IsDBNull(7) ? null : reader.GetString(7),
        reader.IsDBNull(8) ? null : reader.GetString(8),
        reader.IsDBNull(9) ? null : reader.GetString(9));

    /// <summary>
    /// Chinese in the payload is escaped as \uXXXX, so a plain LIKE cannot find it; a decoded copy of the text is stored too, which also saves parsing JSON on every search. Older databases get the column added and backfilled at startup.
    /// </summary>
    private void EnsureMessageTextColumn()
    {
        var hasColumn = false;
        using (var command = _connection.CreateCommand())
        {
            command.CommandText = "PRAGMA table_info(messages);";
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                if (string.Equals(reader.GetString(1), "text", StringComparison.OrdinalIgnoreCase))
                {
                    hasColumn = true;
                }
            }
        }

        if (!hasColumn)
        {
            Execute("ALTER TABLE messages ADD COLUMN text TEXT NULL;");
        }

        var pending = new List<(string Id, long Seq, string Text)>();
        using (var command = _connection.CreateCommand())
        {
            command.CommandText = "SELECT conversation_id, seq, payload FROM messages WHERE text IS NULL;";
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                pending.Add((reader.GetString(0), reader.GetInt64(1), PayloadText(reader.GetString(2))));
            }
        }

        foreach (var (id, seq, text) in pending)
        {
            using var command = _connection.CreateCommand();
            command.CommandText = "UPDATE messages SET text = $text WHERE conversation_id = $id AND seq = $seq;";
            command.Parameters.AddWithValue("$text", text);
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$seq", seq);
            command.ExecuteNonQuery();
        }
    }

    private void Execute(string sql)
    {
        using var command = _connection.CreateCommand();
        command.CommandText = sql;
        command.ExecuteNonQuery();
    }

    public void Dispose()
    {
        lock (_gate)
        {
            _connection.Dispose();
        }
    }
}
