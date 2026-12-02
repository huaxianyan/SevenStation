using System.Globalization;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Microsoft.Data.Sqlite;

namespace SevenStation.Core.Storage;

/// <summary>
/// Per-device tokens: one per phone, revoking one leaves the others working. The main token (token.txt) still covers the desktop client and Control; this only handles devices added later.
/// </summary>
[System.Runtime.Versioning.SupportedOSPlatform("windows")]
public sealed class DeviceStore
{
    private readonly string _databasePath;
    private readonly object _gate = new();

    public DeviceStore(string databasePath)
    {
        _databasePath = databasePath;
        lock (_gate)
        {
            using var connection = Connect();
            using var command = connection.CreateCommand();
            command.CommandText = """
                CREATE TABLE IF NOT EXISTS devices (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    token TEXT NOT NULL UNIQUE,
                    created_at INTEGER NOT NULL,
                    last_seen_at INTEGER,
                    revoked_at INTEGER
                );
                """;
            command.ExecuteNonQuery();
        }
    }

    public string DatabasePath => _databasePath;

    private SqliteConnection Connect()
    {
        var connection = new SqliteConnection(new SqliteConnectionStringBuilder
        {
            DataSource = _databasePath,
            Mode = SqliteOpenMode.ReadWriteCreate,
        }.ToString());
        connection.Open();
        using var pragma = connection.CreateCommand();
        pragma.CommandText = "PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;";
        pragma.ExecuteNonQuery();
        return connection;
    }

    /// <summary>Create a device and return its own token (visible only at this moment, later only the first few characters).</summary>
    public JsonObject Add(string name)
    {
        var trimmed = string.IsNullOrWhiteSpace(name) ? "新设备" : name.Trim();
        if (trimmed.Length > 40) trimmed = trimmed[..40];

        var id = "d-" + Guid.NewGuid().ToString("N")[..10];
        var token = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        var now = DateTimeOffset.Now.ToUnixTimeMilliseconds();

        lock (_gate)
        {
            using var connection = Connect();
            using var command = connection.CreateCommand();
            command.CommandText = """
                INSERT INTO devices (id, name, token, created_at)
                VALUES ($id, $name, $token, $now);
                """;
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$name", trimmed);
            command.Parameters.AddWithValue("$token", token);
            command.Parameters.AddWithValue("$now", now);
            command.ExecuteNonQuery();
        }

        return new JsonObject
        {
            ["id"] = id,
            ["name"] = trimmed,
            ["token"] = token,
            ["createdAt"] = now,
        };
    }

    public JsonArray List()
    {
        var items = new JsonArray();
        lock (_gate)
        {
            using var connection = Connect();
            using var command = connection.CreateCommand();
            command.CommandText = "SELECT id, name, token, created_at, last_seen_at, revoked_at FROM devices ORDER BY created_at DESC;";
            using var reader = command.ExecuteReader();
            while (reader.Read())
            {
                items.Add(new JsonObject
                {
                    ["id"] = reader.GetString(0),
                    ["name"] = reader.GetString(1),
                    ["tokenHint"] = Head(reader.GetString(2)),
                    ["createdAt"] = reader.GetInt64(3),
                    ["lastSeenAt"] = reader.IsDBNull(4) ? null : reader.GetInt64(4),
                    ["revokedAt"] = reader.IsDBNull(5) ? null : reader.GetInt64(5),
                });
            }
        }

        return items;
    }

    /// <summary>Revoke. Revoking an already revoked device returns success again, so the UI does not have to care.</summary>
    public bool Revoke(string id)
    {
        lock (_gate)
        {
            using var connection = Connect();
            using var command = connection.CreateCommand();
            command.CommandText = "UPDATE devices SET revoked_at = $now WHERE id = $id AND revoked_at IS NULL;";
            command.Parameters.AddWithValue("$id", id);
            command.Parameters.AddWithValue("$now", DateTimeOffset.Now.ToUnixTimeMilliseconds());
            command.ExecuteNonQuery();
        }

        return true;
    }

    /// <summary>Whether this token belongs to a device that is not revoked; if so, refresh its last-seen time.</summary>
    public string? Match(string? token)
    {
        if (string.IsNullOrEmpty(token)) return null;

        lock (_gate)
        {
            using var connection = Connect();
            using var find = connection.CreateCommand();
            find.CommandText = "SELECT id FROM devices WHERE token = $token AND revoked_at IS NULL;";
            find.Parameters.AddWithValue("$token", token);
            var id = find.ExecuteScalar() as string;
            if (id is null) return null;

            using var touch = connection.CreateCommand();
            touch.CommandText = "UPDATE devices SET last_seen_at = $now WHERE id = $id;";
            touch.Parameters.AddWithValue("$id", id);
            touch.Parameters.AddWithValue("$now", DateTimeOffset.Now.ToUnixTimeMilliseconds());
            touch.ExecuteNonQuery();
            return id;
        }
    }

    /// <summary>The UI only sees the first 8 characters: enough to recognise the device, not enough to reconstruct the token.</summary>
    public static string Head(string token)
    {
        return token.Length <= 8 ? token : token[..8] + "…";
    }

    /// <summary>
    /// Private addresses of this machine, offered by Control when minting a device token. Virtual
    /// adapters (VMware, Hyper-V, VirtualBox) are dropped on the way out: a phone can never reach
    /// them, and they only turn a one-line answer into a drop-down of four.
    /// </summary>
    public static JsonArray Addresses(int port)
    {
        var found = new List<(string Address, string Name, string Url, bool Virtual, int Rank)>();
        var seen = new HashSet<string>(StringComparer.Ordinal);

        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.OperationalStatus != OperationalStatus.Up) continue;
            if (nic.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;

            var virtualAdapter = IsVirtualAdapter(nic);

            foreach (var info in nic.GetIPProperties().UnicastAddresses)
            {
                if (info.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                if (IPAddress.IsLoopback(info.Address)) continue;
                if (!IsPrivate(info.Address)) continue;

                var address = info.Address.ToString();
                if (!seen.Add(address)) continue;
                found.Add((address, nic.Name, $"http://{address}:{port}", virtualAdapter, Rank(nic)));
            }
        }

        // The first entry is what the dialog preselects, so a wired or wireless adapter has to
        // come before tunnel adapters (ZeroTier, Tailscale, ...) that only some devices can use.
        found.Sort((a, b) => a.Rank.CompareTo(b.Rank));

        // A real adapter always wins; virtual ones are only offered when there is nothing else,
        // which is the case on a machine whose only link is some tunnel adapter.
        var chosen = found.Exists(entry => !entry.Virtual)
            ? found.FindAll(entry => !entry.Virtual)
            : found;

        var items = new JsonArray();
        foreach (var entry in chosen)
        {
            items.Add(new JsonObject
            {
                ["address"] = entry.Address,
                ["name"] = entry.Name,
                ["url"] = entry.Url,
            });
        }

        return items;
    }

    /// <summary>
    /// 0 for the usual home link, higher for the ones a phone probably cannot use, so the dialog
    /// can preselect the first entry and be right most of the time.
    /// </summary>
    private static int Rank(NetworkInterface nic)
    {
        if (IsVirtualAdapter(nic)) return 3;

        var text = nic.Name + " " + nic.Description;
        if (TunnelAdapterMarkers.Any(marker => text.Contains(marker, StringComparison.OrdinalIgnoreCase)))
        {
            return 2;
        }

        return nic.NetworkInterfaceType is NetworkInterfaceType.Ethernet or NetworkInterfaceType.Wireless80211
            ? 0
            : 1;
    }

    /// <summary>Overlay adapters a phone only reaches through the same client, if at all.</summary>
    private static readonly string[] TunnelAdapterMarkers =
    {
        "zerotier", "tailscale", "easytier", "wireguard", "openvpn", "nordlynx", "wintun",
    };

    /// <summary>VMware, Hyper-V and VirtualBox adapters: no phone can route to these.</summary>
    private static bool IsVirtualAdapter(NetworkInterface nic)
    {
        var text = nic.Name + " " + nic.Description;
        return VirtualAdapterMarkers.Any(marker => text.Contains(marker, StringComparison.OrdinalIgnoreCase));
    }

    private static readonly string[] VirtualAdapterMarkers =
    {
        "vmware", "vmnet", "hyper-v", "vethernet", "virtualbox", "vbox", "tap-", "tap-windows",
    };

    private static bool IsPrivate(IPAddress address)
    {
        var bytes = address.GetAddressBytes();
        if (bytes.Length != 4) return false;

        // 10/8, 172.16/12, 192.168/16: home LANs and the usual virtual adapters all fall in here.
        if (bytes[0] == 10) return true;
        if (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) return true;
        if (bytes[0] == 192 && bytes[1] == 168) return true;
        return false;
    }
}
