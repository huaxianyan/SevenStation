using System.Net.WebSockets;
using System.Runtime.Versioning;
using System.Security.Cryptography;
using System.Net.NetworkInformation;
using System.Text;
using System.Text.Json.Nodes;
using Microsoft.Extensions.Hosting.WindowsServices;
using SevenStation.Core;
using SevenStation.Core.Storage;
using SevenStation.Shared;

[assembly: SupportedOSPlatform("windows")]

// One exe, two roles: with --runner it is the execution proxy inside the user session,
// which only starts Pi and relays its stdio. A process started by the service lands in
// Session 0 with no user PATH, credentials or window station, so Pi can only be
// started by the proxy.
if (args.Contains("--runner"))
{
    Environment.Exit(SevenStation.Core.Runner.RunnerHost.Run());
}

// Debugging aid: dump the git snapshot of a directory as JSON and exit. Does not start
// the service or touch the config; use it to see exactly what the branch pill reads.
if (args.Contains("--git-status"))
{
    var index = Array.IndexOf(args, "--git-status");
    var target = index >= 0 && index + 1 < args.Length ? args[index + 1] : Directory.GetCurrentDirectory();
    var snapshot = await SevenStation.Core.Sessions.GitProbe.SnapshotAsync(target, force: true);
    Console.WriteLine(snapshot.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
    Environment.Exit(0);
}

var runningAsService = WindowsServiceHelpers.IsWindowsService();
Log.Initialize(ProductPaths.CoreLogs, "center.log");

// Interactive start requires admin: changing the listen address, touching the firewall
// or restarting the service all need it, and declining UAC means no start. The service
// role is SYSTEM already, and test homes (SEVENSTATION_CORE_HOME / _DATA_DIR) are let
// through so development does not hit UAC every time.
var sandbox = !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("SEVENSTATION_CORE_HOME"))
    || !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("SEVENSTATION_DATA_DIR"));
if (!runningAsService && !sandbox && !args.Contains("--elevated") && !Elevation.IsElevated)
{
    Log.Write("不是管理员，重新以管理员身份启动");
    if (!Elevation.Relaunch())
    {
        Log.Write("没拿到管理员权限，退出");
        Environment.Exit(1);
    }

    Environment.Exit(0);
}
Log.Write($"启动（{(runningAsService ? "Windows 服务" : "Seven Station Control")}），目录 {ProductPaths.CoreHome}，" +
    $"管理员权限 {Elevation.IsElevated}");

MigrateLegacyData();

// Agents missing from the config are probed at load: the installer does not ask where Pi is, the first start finds it.
var settings = CoreSettings.LoadOrInitialize(ProductPaths.CoreSettingsFile);
var listen = Environment.GetEnvironmentVariable("SEVENSTATION_LISTEN") ?? settings.Listen;
var token = TokenStore.Resolve();

// Handed to every Pi child so the delegate extension can talk back to this Core. Without it the
// extension cannot tell which Core or which token to use, and a conversation could not ask another
// conversation to do something.
// Bind address may be any interface (+ / * / 0.0.0.0); the child always reaches it on loopback.
var corePort = listen.Split(':').LastOrDefault() is { Length: > 0 } value ? value : "8787";
Environment.SetEnvironmentVariable("SEVENSTATION_CORE_URL", "http://127.0.0.1:" + corePort);
Environment.SetEnvironmentVariable("SEVENSTATION_CORE_TOKEN", token);

// Static pages always follow the exe: wwwroot is found no matter which directory it starts from.
var builder = WebApplication.CreateBuilder(new WebApplicationOptions
{
    Args = args,
    ContentRootPath = AppContext.BaseDirectory,
});
// Under SCM this switches to the service host; started directly from Control it does nothing.
builder.Host.UseWindowsService();
// The service host allows 30s for StopAsync and treats a timeout as a crash
// (OperationCanceledException), which SCM records as a failure. Raised to 2 minutes:
// ShutdownAsync below has its own 8s cap and normally needs far less, but if it ever
// hangs, waiting is better than a service that does not come back after a restart.
builder.Services.Configure<HostOptions>(options => options.ShutdownTimeout = TimeSpan.FromMinutes(2));
builder.WebHost.UseUrls(listen);
// Log to its own file: Control keeps only the startup lines and the ASP.NET default logging must not drown them.
builder.Logging.ClearProviders();
builder.Logging.AddProvider(new FileLoggerProvider());

var app = builder.Build();

var store = new ConversationStore(Path.Combine(ProductPaths.CoreDataDirectory, "sevenstation.db"));
Log.Write($"对话库：{store.DatabasePath}");
var devices = new DeviceStore(store.DatabasePath);
var hub = new CenterHub(store, listen);
hub.StartUpdateLoop();

app.UseWebSockets();
app.UseDefaultFiles();
app.UseStaticFiles(new StaticFileOptions
{
    // The front-end ships together with Core, so clients must not run stale cache: revalidate with Core every time.
    OnPrepareResponse = context =>
        context.Context.Response.Headers.CacheControl = "no-cache, must-revalidate",
});

app.Map("/ws", async (HttpContext context) =>
{
    if (!context.WebSockets.IsWebSocketRequest)
    {
        context.Response.StatusCode = StatusCodes.Status400BadRequest;
        return;
    }

    if (!TokenStore.Matches(context, token) && devices.Match(TokenStore.Provided(context)) is null)
    {
        Log.Write("拒绝了一个令牌不匹配的连接");
        context.Response.StatusCode = StatusCodes.Status401Unauthorized;
        return;
    }

    using var socket = await context.WebSockets.AcceptWebSocketAsync();
    var connection = new CenterConnection(socket, hub);
    await connection.RunAsync(context.RequestAborted);
});

// Admin endpoints accept only the main token: a device token can read conversations but cannot mint another one.
bool Admin(HttpContext context) => TokenStore.Matches(context, token);

var port = new Uri(listen).Port;

// Reachability probe used when picking an address: home LAN first, tunnel second. A WebSocket
// handshake waits for the whole stack (token check, session restore) and takes seconds to fail
// when the host is simply unreachable; this answers in one round trip with a few bytes, so the
// client can decide "wrong address, try the next one" quickly. No auth on purpose — it exposes
// nothing but the version, which the page advertises anyway.
app.MapGet("/api/ping", () => Results.Json(new
{
    ok = true,
    version = typeof(CenterHub).Assembly.GetName().Version?.ToString() ?? "0",
}));

app.MapGet("/api/addresses", (HttpContext context) =>
    Admin(context)
        ? Results.Json(new { port, addresses = DeviceStore.Addresses(port) })
        : Results.StatusCode(StatusCodes.Status401Unauthorized));

app.MapGet("/api/devices", (HttpContext context) =>
    Admin(context)
        ? Results.Json(new { devices = devices.List() })
        : Results.StatusCode(StatusCodes.Status401Unauthorized));

app.MapPost("/api/devices", async (HttpContext context) =>
{
    if (!Admin(context)) return Results.StatusCode(StatusCodes.Status401Unauthorized);

    string? name = null;
    try
    {
        var body = await JsonNode.ParseAsync(context.Request.Body);
        name = body?["name"]?.GetValue<string>();
    }
    catch
    {
    }

    var device = devices.Add(name ?? string.Empty);
    Log.Write($"新增设备 {device["name"]}（{device["id"]}）");
    return Results.Json(new { device });
});

app.MapPost("/api/devices/{id}/revoke", (HttpContext context, string id) =>
{
    if (!Admin(context)) return Results.StatusCode(StatusCodes.Status401Unauthorized);

    devices.Revoke(id);
    Log.Write($"移除设备 {id}");
    return Results.Json(new { revoked = id });
});

// Execution proxy status: Pi only runs in the user session, so tell the UI whether it is connected.
app.MapGet("/api/runner", (HttpContext context) =>
    Admin(context)
        ? Results.Json(new
        {
            connected = SevenStation.Core.Rpc.RunnerClient.Probe(),
            pipe = SevenStation.Core.Rpc.RunnerClient.PipeName,
            log = System.IO.Path.Combine(SevenStation.Shared.ProductPaths.ClientHome, "logs", "runner.log"),
        })
        : Results.StatusCode(StatusCodes.Status401Unauthorized));

/// <summary>
/// Render text as a QR code (SVG). Control drops it straight into the page, so it needs
/// no QR library and never handles a binary response.
/// </summary>
app.MapGet("/api/qr", (HttpContext context, string? data) =>
{
    if (!Admin(context)) return Results.StatusCode(StatusCodes.Status401Unauthorized);
    if (string.IsNullOrWhiteSpace(data)) return Results.StatusCode(StatusCodes.Status400BadRequest);

    using var generator = new QRCoder.QRCodeGenerator();
    using var code = generator.CreateQrCode(data, QRCoder.QRCodeGenerator.ECCLevel.M);
    var svg = new QRCoder.SvgQRCode(code).GetGraphic(4);
    return Results.Content(svg, "image/svg+xml");
});

app.MapGet("/health", () => Results.Json(new
{
    status = "ok",
    database = store.DatabasePath,
}));

app.Lifetime.ApplicationStopping.Register(() =>
{
    // Shutdown needs a cap: if a Pi child or a connection never lets go, the service must
    // not sit in "stopping" until SCM kills it. The cap must stay below the host own stop
    // timeout: a cancelled StopAsync throws OperationCanceledException, the process exits as
    // a crash, and SCM may not restart it afterwards (2026-11-30: "does not come back after
    // a restart").
    var shutdown = hub.ShutdownAsync();
    if (!shutdown.Wait(TimeSpan.FromSeconds(8)))
    {
        Log.Write("收尾超过 8 秒，先退出去");
    }

    store.Dispose();
    Log.Write("Seven Station Core 停止");
});

Log.Write($"Seven Station Core 启动 {listen}，对话库 {store.DatabasePath}");
if (!runningAsService)
{
    Console.WriteLine($"SevenStation.Core 已启动：{listen}");
    Console.WriteLine($"打开地址：{listen.TrimEnd('/')}/");
    Console.WriteLine($"访问令牌：见 {TokenStore.FilePath}（桌面客户端会自动读取；手机用 ?token= 拼在地址后）");
}

// An upgrade removes the logon task (the MSI deletes it while uninstalling the old version), and
// nothing else recreates it unless someone opens Control. This runs from the background task below:
// `schtasks` can take a long time to answer when spawned from a service, and doing it synchronously
// here made the service miss the SCM's 30 second start deadline.

// The proxy lives in the user session and is gone after an upgrade; start it without waiting for
// someone to open Control. Delay first so the session has settled, and skip it when already there.
_ = Task.Run(async () =>
{
    await Task.Delay(TimeSpan.FromSeconds(8));

    SevenStation.Core.Rpc.RunnerTask.Ensure();

    if (!SevenStation.Core.Rpc.RunnerClient.IsConnected)
    {
        SevenStation.Core.Rpc.RunnerClient.KickTask();
    }
});

app.Run();

/// <summary>
/// Before 0.3.0 Core and the client shared <c>%LOCALAPPDATA%\SevenStation</c>. After the
/// D7 split Core moved to <c>%ProgramData%\SevenStation.Core</c>; the old database and
/// token are copied over once so nobody loses history.
/// </summary>
static void MigrateLegacyData()
{
    var legacy = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "SevenStation");

    var target = Path.Combine(ProductPaths.CoreDataDirectory, "sevenstation.db");
    var source = Path.Combine(legacy, "data", "sevenstation.db");
    if (!File.Exists(target) && File.Exists(source))
    {
        Directory.CreateDirectory(ProductPaths.CoreDataDirectory);
        foreach (var suffix in new[] { string.Empty, "-wal", "-shm" })
        {
            var from = source + suffix;
            if (File.Exists(from))
            {
                File.Copy(from, target + suffix);
            }
        }

        Log.Write($"把老的对话库搬到 {target}");
    }

    if (!File.Exists(ProductPaths.CoreTokenFile))
    {
        var oldToken = Path.Combine(legacy, "token.txt");
        if (File.Exists(oldToken))
        {
            Directory.CreateDirectory(ProductPaths.CoreHome);
            File.Copy(oldToken, ProductPaths.CoreTokenFile);
            Log.Write($"把老的访问令牌搬到 {ProductPaths.CoreTokenFile}");
        }
    }
}

internal static class TokenStore
{
    public static string FilePath => ProductPaths.CoreTokenFile;

    public static string Resolve()
    {
        var fromEnvironment = Environment.GetEnvironmentVariable("SEVENSTATION_TOKEN");
        if (!string.IsNullOrWhiteSpace(fromEnvironment))
        {
            return fromEnvironment.Trim();
        }

        if (File.Exists(FilePath))
        {
            var existing = File.ReadAllText(FilePath).Trim();
            if (existing.Length >= 16)
            {
                return existing;
            }
        }

        var generated = Convert.ToHexString(RandomNumberGenerator.GetBytes(24)).ToLowerInvariant();
        Directory.CreateDirectory(Path.GetDirectoryName(FilePath)!);
        File.WriteAllText(FilePath, generated);
        Log.Write($"生成了新的访问令牌，写在 {FilePath}");
        return generated;
    }

    /// <summary>Token from the request: <c>?token=</c> or <c>Authorization: Bearer</c>.</summary>
    public static string Provided(HttpContext context)
    {
        var provided = context.Request.Query["token"].ToString();
        if (string.IsNullOrEmpty(provided))
        {
            var header = context.Request.Headers.Authorization.ToString();
            const string prefix = "Bearer ";
            if (header.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
            {
                provided = header[prefix.Length..].Trim();
            }
        }

        return provided;
    }

    /// <summary>Compare against the main token: length first, then fixed time, so timing does not leak bytes.</summary>
    public static bool Matches(HttpContext context, string expected)
    {
        var provided = Provided(context);
        if (string.IsNullOrEmpty(provided))
        {
            return false;
        }

        var a = Encoding.UTF8.GetBytes(provided);
        var b = Encoding.UTF8.GetBytes(expected);
        return a.Length == b.Length && CryptographicOperations.FixedTimeEquals(a, b);
    }
}
