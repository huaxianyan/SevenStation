use std::fs;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};

use serde::Serialize;

/// Service name, firewall rule name and Core executable name appear only here.
pub const SERVICE: &str = "SevenStationCore";
pub const FIREWALL_RULE: &str = "Seven Station Core";

/// Service name; SEVENSTATION_SERVICE overrides it. Isolation tests point it at a nonexistent service so they never stop the one in use.
pub fn service() -> &'static str {
    static NAME: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    NAME.get_or_init(|| override_or("SEVENSTATION_SERVICE", SERVICE))
}

/// Firewall rule name; SEVENSTATION_FIREWALL_RULE overrides it, so tests do not touch the rule in use.
pub fn firewall_rule() -> &'static str {
    static NAME: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    NAME.get_or_init(|| override_or("SEVENSTATION_FIREWALL_RULE", FIREWALL_RULE))
}

/// Test profile. Setting SEVENSTATION_PROFILE switches to it: no single-instance plugin, separate log and config, so testing never disturbs the copy in use.
pub fn profile() -> Option<String> {
    match std::env::var("SEVENSTATION_PROFILE") {
        Ok(value) if !value.trim().is_empty() => Some(value.trim().to_string()),
        _ => None,
    }
}

fn override_or(key: &str, fallback: &str) -> String {
    match std::env::var(key) {
        Ok(value) if !value.trim().is_empty() => value.trim().to_string(),
        _ => fallback.to_string(),
    }
}
/// Change this whenever the rule arguments change, so old rules count as stale and are rebuilt.
const FIREWALL_MARK: &str = "SevenStation-LAN-V2";

/// Rules from earlier names. After a rename nobody claims them, yet they still open the port, so every firewall change removes them.
const LEGACY_FIREWALL_RULES: [&str; 1] = ["Seven Station 中心"];
pub const CORE_EXE: &str = "SevenStation.Core.exe";

/// Work that needs elevation relaunches itself with this argument.
pub const ELEVATE_FLAG: &str = "--do";

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const ERROR_ACCESS_DENIED: i32 = 5;
const DEFAULT_LISTEN: &str = "http://127.0.0.1:8787";

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub service_installed: bool,
    pub running: bool,
    pub mode: String,
    pub listen: String,
    pub token: String,
    pub data_directory: String,
    pub version: String,
    pub autostart: bool,
    pub scope: String,
    pub local_address: Option<String>,
    pub logs: Vec<String>,
    pub since: String,
    /// Pi install directory recorded in the config (empty means not configured yet; Core probes on every start).
    pub pi_directory: String,
    pub pi_ready: bool,
}

// ------------------------------ Directories ------------------------------

/// Core home; SEVENSTATION_CORE_HOME moves it entirely (dev and tests use this for isolation).
pub fn home() -> PathBuf {
    match std::env::var("SEVENSTATION_CORE_HOME") {
        Ok(value) if !value.trim().is_empty() => PathBuf::from(value.trim()),
        _ => PathBuf::from(std::env::var("ProgramData").unwrap_or_else(|_| "C:\\ProgramData".into()))
            .join("SevenStation.Core"),
    }
}

pub fn data_directory() -> PathBuf {
    match std::env::var("SEVENSTATION_DATA_DIR") {
        Ok(value) if !value.trim().is_empty() => PathBuf::from(value.trim()),
        _ => home().join("data"),
    }
}

fn settings_file() -> PathBuf {
    home().join("settings.json")
}

fn token_file() -> PathBuf {
    home().join("token.txt")
}

/// Main token. Control uses it for the admin API (LAN devices use their own tokens).
pub fn token() -> String {
    std::fs::read_to_string(token_file())
        .map(|text| text.trim().to_string())
        .unwrap_or_default()
}

/// Port Core listens on, matching settings.json.
pub fn port() -> u16 {
    port_of(&read_listen())
}

fn log_file() -> PathBuf {
    home().join("logs").join("center.log")
}

// ------------------------------ State snapshot ------------------------------

pub fn snapshot() -> Snapshot {
    let installed = service_exists();
    let running = if installed { service_running() } else { portable_running() };
    let listen = read_listen();

    let pi_directory = read_pi_directory();
    let pi_ready = !pi_directory.is_empty() && pi_entry(&pi_directory).is_some();

    Snapshot {
        service_installed: installed,
        running,
        mode: match (installed, running) {
            (true, true) => "service",
            (true, false) => "stopped",
            (false, true) => "portable",
            (false, false) => "stopped",
        }
        .to_string(),
        listen: listen.clone(),
        token: read_token(),
        data_directory: data_directory().display().to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        autostart: installed && autostart_on(),
        scope: if is_lan(&listen) { "lan" } else { "local" }.to_string(),
        local_address: local_address(),
        logs: tail_log(6),
        since: since_text(),
        pi_directory,
        pi_ready,
    }
}

// ------------------------------ Pi install directory ------------------------------

/// Pi entry point inside that directory. Both layouts are recognised: the official installer uses bin/pi-launcher.js, npm uses node_modules/@earendil-works/pi-coding-agent/dist/bundle/cli.js.
fn pi_entry(directory: &str) -> Option<PathBuf> {
    let launcher = Path::new(directory).join("bin").join("pi-launcher.js");
    if launcher.exists() {
        return Some(launcher);
    }

    let package = Path::new(directory)
        .join("node_modules")
        .join("@earendil-works")
        .join("pi-coding-agent");
    for relative in ["dist/bundle/cli.js", "dist/cli.js"] {
        let candidate = package.join(relative);
        if candidate.exists() {
            return Some(candidate);
        }
    }

    None
}

/// Pi directory recorded in the config. Empty means never configured; Core probes on start.
pub fn read_pi_directory() -> String {
    fs::read_to_string(settings_file())
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| {
            value
                .get("Agents")
                .and_then(|agents| agents.get("pi"))
                .and_then(|pi| pi.get("Directory"))
                .and_then(|directory| directory.as_str())
                .map(|text| text.to_string())
        })
        .unwrap_or_default()
}

/// Change the Pi directory. Empty clears it, so Core probes again on next start.
pub fn set_pi_dir(path: &str) -> Result<(), String> {
    let trimmed = path.trim().trim_matches('"');

    if !trimmed.is_empty() && pi_entry(trimmed).is_none() {
        return Err(
            "这个目录里没找到 Pi：既没有 bin\\pi-launcher.js，也没有 npm 包里的 dist\\bundle\\cli.js。选 Pi 的安装目录，一般是 用户名\\.pi\\agent 或 用户名\\AppData\\Local\\pi-node\\current。"
                .into(),
        );
    }

    // The config under ProgramData needs admin; without elevation hand it to the elevated process.
    if !is_elevated() {
        return elevate(&["pi", trimmed]);
    }

    write_pi_dir(trimmed)
}

fn write_pi_dir(path: &str) -> Result<(), String> {
    // The elevated entry point comes through here too; validation lives here so nothing can bypass it.
    if !path.is_empty() && pi_entry(path).is_none() {
        return Err("这个目录下没有 bin/pi-launcher.js，不是 Pi 的安装目录。".into());
    }

    let file = settings_file();
    fs::create_dir_all(home()).map_err(|error| format!("写不进配置：{error}"))?;

    // Unreadable means do not write: this used to start from an empty object on failure, and one write wiped the whole config including Listen.
    let existing = fs::read_to_string(&file).unwrap_or_else(|error| {
        if error.kind() == std::io::ErrorKind::NotFound {
            String::from("{}")
        } else {
            String::new()
        }
    });
    let mut settings = serde_json::from_str::<serde_json::Value>(&existing)
        .ok()
        .and_then(|value| value.as_object().cloned())
        .ok_or_else(|| format!("现有配置读不懂，先不动它：{}", file.display()))?;

    let agents = settings
        .entry("Agents")
        .or_insert_with(|| serde_json::json!({}));
    if let Some(map) = agents.as_object_mut() {
        let entry = map.entry("pi").or_insert_with(|| serde_json::json!({}));
        if let Some(pi) = entry.as_object_mut() {
            pi.insert("Directory".into(), serde_json::Value::String(path.into()));
            let home_dir = derive_home(path);
            if !home_dir.is_empty() {
                pi.insert("Home".into(), serde_json::Value::String(home_dir));
            }
        }
    }

    let text = serde_json::to_string_pretty(&settings).map_err(|error| error.to_string())?;
    fs::write(&file, text).map_err(|error| format!("写不进配置：{error}"))?;

    if service_exists() {
        restart()?;
    }
    Ok(())
}

/// Derive the home directory from a standard location (<home>\.pi\agent and <home>\AppData\Local\pi-node\current); leave it empty for other paths and let Core fall back.
fn derive_home(path: &str) -> String {
    let directory = Path::new(path);
    let is_standard = directory
        .file_name()
        .map(|name| name.eq_ignore_ascii_case("agent"))
        .unwrap_or(false)
        && directory
            .parent()
            .and_then(|parent| parent.file_name())
            .map(|name| name.eq_ignore_ascii_case(".pi"))
            .unwrap_or(false);

    if !is_standard {
        // npm layout: <home>\AppData\Local\pi-node\current
        let normalized = path.replace('/', "\\");
        let parts: Vec<&str> = normalized.trim_end_matches('\\').split('\\').collect();
        let tail = parts.len();
        if tail >= 4
            && parts[tail - 1].eq_ignore_ascii_case("current")
            && parts[tail - 2].eq_ignore_ascii_case("pi-node")
            && parts[tail - 3].eq_ignore_ascii_case("Local")
            && parts[tail - 4].eq_ignore_ascii_case("AppData")
        {
            return if tail >= 5 { parts[..tail - 4].join("\\") } else { String::new() };
        }
        return String::new();
    }

    directory
        .parent()
        .and_then(|parent| parent.parent())
        .map(|home| home.display().to_string())
        .unwrap_or_default()
}

// ------------------------------ Service and process ------------------------------

fn run(program: &str, args: &[&str]) -> (i32, String) {
    let mut command = Command::new(program);
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW);

    match command.output() {
        Ok(output) => {
            let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
            text.push_str(&String::from_utf8_lossy(&output.stderr));
            (output.status.code().unwrap_or(-1), text)
        }
        Err(_) => (-1, String::new()),
    }
}

fn service_exists() -> bool {
    run("sc.exe", &["query", service()]).0 == 0
}

fn service_running() -> bool {
    let (code, text) = run("sc.exe", &["query", service()]);
    code == 0 && text.contains("RUNNING")
}

fn autostart_on() -> bool {
    let (code, text) = run("sc.exe", &["qc", service()]);
    code == 0 && text.contains("AUTO_START")
}

fn portable_running() -> bool {
    let (_, text) = run("tasklist.exe", &["/FI", &format!("IMAGENAME eq {CORE_EXE}"), "/NH"]);
    text.contains(CORE_EXE)
}

pub fn start() -> Result<(), String> {
    if service_exists() {
        let (code, _) = run("sc.exe", &["start", service()]);
        return match code {
            0 => wait_for(true),
            ERROR_ACCESS_DENIED => elevate(&["start"]),
            _ => Err("Seven Station Core 没启动起来，可以在「事件查看器」里看服务为什么退出。".into()),
        };
    }

    let exe = core_exe_path()?;
    if !exe.exists() {
        return Err(format!("没找到 {CORE_EXE}，它应该和 Seven Station Control 放在同一个目录里。"));
    }

    Command::new(&exe)
        .current_dir(exe.parent().unwrap_or_else(|| std::path::Path::new(".")))
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|error| format!("启动失败：{error}"))?;
    Ok(())
}

pub fn stop() -> Result<(), String> {
    if service_exists() {
        let (code, _) = run("sc.exe", &["stop", service()]);
        return match code {
            0 => wait_for(false),
            ERROR_ACCESS_DENIED => elevate(&["stop"]),
            _ => Err("Seven Station Core 没停下来，稍后再试一次。".into()),
        };
    }

    if !portable_running() {
        return Ok(());
    }

    run("taskkill.exe", &["/IM", CORE_EXE, "/T", "/F"]);
    if portable_running() {
        return Err("Seven Station Core 没停下来，稍后再试一次。".into());
    }
    Ok(())
}

pub fn restart() -> Result<(), String> {
    if service_exists() {
        // sc stop + sc start is two hops; merged into one so elevation needs a single UAC prompt.
        //
        // Each step is timed into control.log: a restart that reports failure while the service is
        // actually back is impossible to diagnose from the outside, and that is exactly what
        // happened on 2026-12-09 (stopped in 0.7s, started 21s later, UI still said failed).
        let began = std::time::Instant::now();
        let (code, _) = run("sc.exe", &["stop", service()]);
        crate::log_line(&format!(
            "重启：sc stop 返回 {code}，耗时 {} ms",
            began.elapsed().as_millis()
        ));
        match code {
            0 => {}
            ERROR_ACCESS_DENIED => return elevate(&["restart"]),
            _ => {}
        }
        // sc.exe stop already waits for the service to report STOPPED, so this normally returns at
        // once; it only spins when the shutdown is still finishing.
        let stopped = wait_for_tries(false, WAIT_STOP_TRIES);
        crate::log_line(&format!(
            "重启：等服务停下 -> {}，累计 {} ms",
            if stopped.is_ok() { "已停" } else { "超时" },
            began.elapsed().as_millis()
        ));

        let (code, _) = run("sc.exe", &["start", service()]);
        crate::log_line(&format!(
            "重启：sc start 返回 {code}，累计 {} ms",
            began.elapsed().as_millis()
        ));
        return match code {
            0 => wait_for(true),
            ERROR_ACCESS_DENIED => elevate(&["restart"]),
            // sc start can answer "the service is stopping" and still take effect once it has
            // finished, so trust the observed state over the exit code: reporting a failure that
            // has already fixed itself is worse than waiting a few seconds longer.
            _ => match wait_for(true) {
                Ok(()) => {
                    crate::log_line("重启：sc start 报错，但服务已经在运行");
                    Ok(())
                }
                Err(error) => Err(error),
            },
        };
    }

    stop()?;
    start()
}

/// sc start/stop is asynchronous; wait for the state to really change before answering the UI. Stopping may take tens of seconds (Pi children have to be collected), so allow plenty.
const WAIT_STOP_TRIES: u32 = 90;
const WAIT_START_TRIES: u32 = 60;

fn wait_for(running: bool) -> Result<(), String> {
    wait_for_tries(running, if running { WAIT_START_TRIES } else { WAIT_STOP_TRIES })
}

fn wait_for_tries(running: bool, tries: u32) -> Result<(), String> {
    for _ in 0..tries {
        if service_running() == running {
            return Ok(());
        }
        std::thread::sleep(std::time::Duration::from_millis(500));
    }

    Err(if running {
        "Seven Station Core 没启动起来，可以在「事件查看器」里看服务为什么退出。".to_string()
    } else {
        "Seven Station Core 没停下来，稍后再试一次。".to_string()
    })
}

pub fn core_exe_path() -> Result<PathBuf, String> {
    let current = std::env::current_exe().map_err(|error| format!("找不到自己的位置：{error}"))?;
    Ok(current
        .parent()
        .map(|dir| dir.join(CORE_EXE))
        .unwrap_or_else(|| PathBuf::from(CORE_EXE)))
}

// ------------------------------ Autostart ------------------------------

pub fn set_autostart(on: bool) -> Result<(), String> {
    if !service_exists() {
        return Err("还没装成服务，便携模式没有开机自启。".into());
    }

    let value = if on { "auto" } else { "demand" };
    let (code, _) = run("sc.exe", &["config", service(), "start=", value]);
    match code {
        0 => Ok(()),
        ERROR_ACCESS_DENIED => elevate(&[if on { "autostart-on" } else { "autostart-off" }]),
        _ => Err("开机自启没改成，稍后再试一次。".into()),
    }
}

// ------------------------------ Listen scope and firewall ------------------------------

pub fn set_lan(on: bool) -> Result<(), String> {
    // Changing the listen address, opening the firewall and restarting the service all need admin; without elevation the whole set goes to the elevated process.
    if !is_elevated() {
        return elevate(&["lan", if on { "on" } else { "off" }]);
    }
    set_lan_now(on)
}

fn set_lan_now(on: bool) -> Result<(), String> {
    let port = port_of(&read_listen());
    let listen = if on {
        format!("http://0.0.0.0:{port}")
    } else {
        format!("http://127.0.0.1:{port}")
    };

    // Open the rule before changing the address: the other order leaves a window where the port is open with no rule.
    if on && !has_firewall_rule(port) {
        if let Err(message) = add_firewall_rule(port) {
            return Err(format!("局域网还是没打开：{message}"));
        }
    }

    write_listen(&listen)?;
    restart()
}

fn add_firewall_rule(port: u16) -> Result<(), String> {
    let local_port = format!("localport={port}");
    let name = format!("name={}", firewall_rule());
    let mark = format!("description={FIREWALL_MARK}");

    // Rebuild when the arguments changed: an old rule may only allow the private profile, which amounts to nothing.
    let _ = run("netsh.exe", &["advfirewall", "firewall", "delete", "rule", &name]);
    for legacy in LEGACY_FIREWALL_RULES {
        let legacy = format!("name={legacy}");
        let _ = run("netsh.exe", &["advfirewall", "firewall", "delete", "rule", &legacy]);
    }

    let (code, _) = run(
        "netsh.exe",
        &[
            "advfirewall",
            "firewall",
            "add",
            "rule",
            &name,
            &mark,
            "dir=in",
            "action=allow",
            "protocol=TCP",
            &local_port,
            // Windows often classifies a home network as "public", so private,domain alone opens nothing; limit the source by remoteip instead of exposing the port to the whole internet.
            "profile=any",
            "remoteip=localsubnet",
        ],
    );

    match code {
        0 => Ok(()),
        // netsh returns 1 without elevation ("the requested operation requires elevation"), not 5; treat both as "needs elevation".
        ERROR_ACCESS_DENIED | 1 => elevate(&["firewall", &port.to_string()]),
        _ => Err(format!("防火墙规则没加上（netsh 返回 {code}）。")),
    }
}

fn has_firewall_rule(_port: u16) -> bool {
    let name = format!("name={}", firewall_rule());
    let (code, text) = run("netsh.exe", &["advfirewall", "firewall", "show", "rule", &name]);
    // Identify rules by marker, not by port: a changed argument must rebuild, otherwise the old rule counts as already open.
    code == 0 && text.contains(FIREWALL_MARK)
}

// ------------------------------ Token ------------------------------

pub fn regenerate_token() -> Result<(), String> {
    let token = format!(
        "{}{}",
        uuid::Uuid::new_v4().simple(),
        uuid::Uuid::new_v4().simple()
    );

    fs::create_dir_all(home()).map_err(|error| format!("写不进令牌文件：{error}"))?;
    fs::write(token_file(), token).map_err(|error| format!("写不进令牌文件：{error}"))?;

    // Core reads the token only at start, so it has to restart for a new one to take effect.
    restart()
}

fn read_token() -> String {
    fs::read_to_string(token_file())
        .map(|text| text.trim().to_string())
        .unwrap_or_default()
}

// ------------------------------ Config and logs ------------------------------

fn read_listen() -> String {
    fs::read_to_string(settings_file())
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| value["Listen"].as_str().map(|text| text.to_string()))
        .filter(|text| !text.is_empty())
        .unwrap_or_else(|| DEFAULT_LISTEN.to_string())
}

fn write_listen(listen: &str) -> Result<(), String> {
    let path = settings_file();
    fs::create_dir_all(home()).map_err(|error| format!("写不进配置：{error}"))?;

    // Only Listen is touched; other keys (Agents, for instance) stay as they are.
    let mut settings = fs::read_to_string(&path)
        .ok()
        .and_then(|text| serde_json::from_str::<serde_json::Value>(&text).ok())
        .and_then(|value| value.as_object().cloned())
        .unwrap_or_default();
    settings.insert("Listen".into(), serde_json::Value::String(listen.into()));

    let text = serde_json::to_string_pretty(&settings).map_err(|error| error.to_string())?;
    fs::write(&path, text).map_err(|error| format!("写不进配置：{error}"))
}

fn port_of(listen: &str) -> u16 {
    let authority = listen
        .split("://")
        .nth(1)
        .unwrap_or(listen)
        .split('/')
        .next()
        .unwrap_or(listen);
    authority
        .rsplit(':')
        .next()
        .and_then(|port| port.parse().ok())
        .unwrap_or(8787)
}

fn is_lan(listen: &str) -> bool {
    listen.contains("0.0.0.0") || listen.contains("[::]") || listen.contains('*')
}

/// This machine address on the LAN: connecting a UDP socket only asks the routing table who we are; nothing is sent.
fn local_address() -> Option<String> {
    let socket = std::net::UdpSocket::bind("0.0.0.0:0").ok()?;
    socket.connect("8.8.8.8:80").ok()?;
    let ip = socket.local_addr().ok()?.ip();
    if ip.is_loopback() || ip.is_unspecified() {
        None
    } else {
        Some(ip.to_string())
    }
}

fn tail_log(lines: usize) -> Vec<String> {
    let mut file = match fs::File::open(log_file()) {
        Ok(file) => file,
        Err(_) => return Vec::new(),
    };

    let length = file.metadata().map(|meta| meta.len()).unwrap_or(0);
    let _ = file.seek(SeekFrom::Start(length.saturating_sub(64 * 1024)));

    let mut buffer = Vec::new();
    let _ = file.read_to_end(&mut buffer);

    let all: Vec<String> = String::from_utf8_lossy(&buffer)
        .lines()
        .filter(|line| !line.trim().is_empty())
        .map(|line| line.trim_end().to_string())
        .collect();

    all[all.len().saturating_sub(lines)..].to_vec()
}

/// Uptime is derived from the last "Core started" line in the log: the service runs as the system account and an unprivileged process cannot read its start time.
fn since_text() -> String {
    let started = tail_log(400)
        .into_iter()
        .rev()
        .find(|line| line.contains("Seven Station Core 启动"))
        .and_then(|line| parse_log_time(&line));

    let Some(started) = started else {
        return String::new();
    };

    // Both sides use the same time zone offset; if the local zone is unavailable both fall back to UTC, so the difference still holds.
    let now = time::OffsetDateTime::now_utc().to_offset(local_offset());
    let span = now - started;
    if span.whole_hours() >= 1 {
        format!("已运行 {} 小时 {} 分", span.whole_hours(), span.whole_minutes() % 60)
    } else if span.whole_minutes() >= 1 {
        format!("已运行 {} 分钟", span.whole_minutes())
    } else {
        "刚启动".to_string()
    }
}

fn local_offset() -> time::UtcOffset {
    time::UtcOffset::current_local_offset().unwrap_or(time::UtcOffset::UTC)
}

fn parse_log_time(line: &str) -> Option<time::OffsetDateTime> {
    // Log lines start with "2026-11-18 19:22:36.866"; the second-level part is enough.
    let head = line.get(..19)?;
    let format = time::macros::format_description!("[year]-[month]-[day] [hour]:[minute]:[second]");
    let parsed = time::PrimitiveDateTime::parse(head, &format).ok()?;
    Some(parsed.assume_offset(local_offset()))
}

// ------------------------------ Elevation ------------------------------

/// Relaunch itself elevated (UAC) when admin is needed; the child does its job and exits.
/// Whether the current process is elevated: only an admin can run net session.
pub fn is_elevated() -> bool {
    run("net.exe", &["session"]).0 == 0
}

/// Attach the execution proxy: create the task if missing (needs admin, which Control requires anyway), otherwise just run it. The task is created once and only /run-ed afterwards.
pub fn ensure_runner() -> Result<String, String> {
    let exe = core_exe_path()?;

    // Register both: the Run key covers the instant of login (faster than a scheduled task), the task covers on-demand start and retries. Starting both is fine; the second cannot get the pipe and exits.
    let autostart = crate::runner::ensure_autostart(&exe);

    if crate::runner::registered() {
        let started = crate::runner::run_now();
        return match (autostart, started) {
            (Err(message), _) => Err(message),
            (_, Err(message)) => Ok(format!("登录任务已在，但没拉起来：{message}")),
            _ => Ok("执行代理已在跑".into()),
        };
    }

    crate::runner::register(&exe)
}

/// The "restart proxy" action in the UI: stop it, then have the task start it (creating the task if missing).
pub fn restart_runner() -> Result<String, String> {
    if !crate::runner::registered() {
        return ensure_runner();
    }

    crate::runner::end();
    std::thread::sleep(std::time::Duration::from_millis(600));
    crate::runner::run_now()?;
    Ok("已重新启动执行代理。".into())
}

/// Relaunch itself elevated when not admin, then exit. If the user declines UAC, do nothing: none of this works without admin anyway.
pub fn relaunch_elevated() -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| format!("找不到自己的位置：{error}"))?;
    let script = format!(
        "Start-Process -FilePath '{}' -ArgumentList '--elevated' -Verb RunAs",
        exe.display()
    );

    let status = Command::new("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|error| format!("起不了管理员进程：{error}"))?;

    if status.success() {
        Ok(())
    } else {
        Err("没拿到管理员权限".into())
    }
}

fn elevate(args: &[&str]) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|error| format!("找不到自己的位置：{error}"))?;
    let script = format!(
        "Start-Process -FilePath '{}' -ArgumentList '{ELEVATE_FLAG} {}' -Verb RunAs -Wait",
        exe.display(),
        args.join(" ")
    );

    let status = Command::new("powershell.exe")
        .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", &script])
        .creation_flags(CREATE_NO_WINDOW)
        .status()
        .map_err(|error| format!("起不了管理员进程：{error}"))?;

    if status.success() {
        Ok(())
    } else {
        Err("没拿到管理员权限，这一步没做成。".into())
    }
}

/// Entry point of the elevated child: do one job and exit, no window.
pub fn run_elevated(args: &[String]) -> i32 {
    let first = match args.first() {
        Some(value) => value.as_str(),
        None => return 2,
    };

    match first {
        "start" => {
            run("sc.exe", &["start", service()]);
            wait_for(true).ok();
            0
        }
        "stop" => {
            run("sc.exe", &["stop", service()]);
            wait_for(false).ok();
            0
        }
        "restart" => {
            run("sc.exe", &["stop", service()]);
            wait_for(false).ok();
            run("sc.exe", &["start", service()]);
            wait_for(true).ok();
            0
        }
        "autostart-on" => run("sc.exe", &["config", service(), "start=", "auto"]).0,
        "autostart-off" => run("sc.exe", &["config", service(), "start=", "demand"]).0,
        "lan" => match args.get(1).map(|value| value.as_str()) {
            Some("on") => match set_lan_now(true) {
                Ok(()) => 0,
                Err(_) => 4,
            },
            Some("off") => match set_lan_now(false) {
                Ok(()) => 0,
                Err(_) => 4,
            },
            _ => 3,
        },
        "pi" => {
            let path = args.get(1).cloned().unwrap_or_default();
            match write_pi_dir(&path) {
                Ok(()) => 0,
                Err(_) => 4,
            }
        }
        "firewall" => match args.get(1).and_then(|port| port.parse::<u16>().ok()) {
            Some(port) => match add_firewall_rule(port) {
                Ok(()) => 0,
                Err(_) => 4,
            },
            None => 3,
        },
        _ => 3,
    }
}

// ------------------------------ Small actions for the UI ------------------------------

pub fn copy_text(text: &str) -> Result<(), String> {
    let mut child = Command::new("clip.exe")
        .stdin(Stdio::piped())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|error| format!("复制失败：{error}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        // clip accepts UTF-16 too, but UTF-8 is simpler; it is sensitive to line endings.
        stdin
            .write_all(text.as_bytes())
            .map_err(|error| format!("复制失败：{error}"))?;
    }

    child.wait().map_err(|error| format!("复制失败：{error}"))?;
    Ok(())
}

pub fn open_target(target: &str) -> Result<(), String> {
    match target {
        "url" => {
            let listen = read_listen();
            Command::new("cmd.exe")
                .args(["/c", "start", "", &listen])
                .creation_flags(CREATE_NO_WINDOW)
                .spawn()
                .map_err(|error| format!("打不开地址：{error}"))?;
            Ok(())
        }
        "data" => open_folder(&data_directory()),
        "logs" => open_folder(&log_file().parent().map(PathBuf::from).unwrap_or_else(home)),
        _ => Err("不认识的目标。".into()),
    }
}

fn open_folder(path: &std::path::Path) -> Result<(), String> {
    let _ = fs::create_dir_all(path);
    Command::new("explorer.exe")
        .arg(path)
        .spawn()
        .map_err(|error| format!("打不开目录：{error}"))?;
    Ok(())
}
