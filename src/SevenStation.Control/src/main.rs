// No console window on Windows.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod core;
mod runner;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{Emitter, Manager};

/// Both tray items change their text with state, so the handles are kept.
struct TrayMenu {
    headline: MenuItem<tauri::Wry>,
    toggle: MenuItem<tauri::Wry>,
}

#[tauri::command]
async fn set_pi_dir(path: String) -> Result<(), String> {
    // Writes the config and then restarts the service.
    blocking(move || core::set_pi_dir(&path)).await
}

/// Restart the execution proxy: Pi only runs in the login session, so a stuck one needs somebody to collect and restart it.
#[tauri::command]
async fn runner_restart() -> Result<String, String> {
    // schtasks plus a settle delay.
    blocking(core::restart_runner).await
}


/// Talk to the local Core (every admin endpoint accepts only the main token).
/// Plain HTTP over loopback: enough, and no HTTP client dependency.
/// Returns the body as text; the QR code is SVG, so the page drops it straight into the DOM.
#[tauri::command]
async fn core_api(method: String, path: String, body: Option<String>) -> Result<String, String> {
    // 20 s read timeout: while Core is stopping the socket accepts but never answers, and the page
    // polls this every 2 s, so each poll froze the window.
    blocking(move || core_api_now(&method, &path, body.as_deref())).await
}

fn core_api_now(method: &str, path: &str, body: Option<&str>) -> Result<String, String> {
    use std::io::{Read, Write};
    use std::net::TcpStream;

    let token = core::token();
    if token.is_empty() {
        return Err("读不到 Seven Station Core 的访问令牌，先点「启动」把它拉起来。".into());
    }

    let mut stream = TcpStream::connect(("127.0.0.1", core::port()))
        .map_err(|error| format!("连不上 Seven Station Core：{error}"))?;
    stream
        .set_read_timeout(Some(std::time::Duration::from_secs(20)))
        .ok();

    let payload = body.unwrap_or_default();
    let request = build_request(&method, &path, &token, &payload);

    stream
        .write_all(request.as_bytes())
        .map_err(|error| format!("发给 Seven Station Core 失败：{error}"))?;

    let mut raw = Vec::new();
    stream
        .read_to_end(&mut raw)
        .map_err(|error| format!("等 Seven Station Core 回话失败：{error}"))?;

    let text = String::from_utf8_lossy(&raw).to_string();
    let (head, rest) = split_headers(&text)
        .ok_or_else(|| "Seven Station Core 回了一段看不懂的响应".to_string())?;

    let status: u16 = head
        .split_whitespace()
        .nth(1)
        .and_then(|value| value.parse().ok())
        .unwrap_or(0);

    let chunked = head.to_ascii_lowercase().contains("transfer-encoding: chunked");
    let payload = if chunked { dechunk(rest) } else { rest.to_string() };

    if status >= 400 {
        return Err(format!("Seven Station Core 回了 {status}：{payload}"));
    }

    Ok(payload)
}

/// Hand-written HTTP/1.1 request. Headers must be separated by CRLF: with bare LF Kestrel
/// treats them as absent and answers 400, which the page reports as an unreadable response.
fn build_request(method: &str, path: &str, token: &str, payload: &str) -> String {
    format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {token}\r\nContent-Type: application/json\r\nContent-Length: {len}\r\nConnection: close\r\n\r\n{payload}",
        len = payload.len()
    )
}

/// Header/body boundary: normally CRLFCRLF, some proxies and minimal servers send LFLF.
fn split_headers(text: &str) -> Option<(&str, &str)> {
    const CRLFCRLF: &str = "\r\n\r\n";
    const LFLF: &str = "\n\n";
    text.split_once(CRLFCRLF).or_else(|| text.split_once(LFLF))
}

/// Reassemble a chunked response (small responses usually carry Content-Length; this is a fallback).
fn dechunk(text: &str) -> String {
    let mut out = String::new();
    let mut rest = text;
    const CRLF: &str = "\r\n";

    loop {
        let Some(split) = rest.find(CRLF).or_else(|| rest.find(char::from(10))) else {
            break;
        };
        let size_text = rest[..split].trim();
        let Ok(size) = usize::from_str_radix(size_text, 16) else {
            break;
        };
        if size == 0 {
            break;
        }

        let start = split + 2;
        let end = (start + size).min(rest.len());
        out.push_str(&rest[start..end]);
        rest = &rest[(end + 2).min(rest.len())..];
    }

    out
}

/// Runs a blocking job on the blocking pool. Every command that talks to SCM, spawns a process or
/// does socket I/O has to go through here: a synchronous command executes on the WebView2 thread
/// and freezes the window for as long as it runs.
async fn blocking<T, F>(job: F) -> Result<T, String>
where
    F: FnOnce() -> Result<T, String> + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(job)
        .await
        .map_err(|error| format!("操作没跑完：{error}"))?
}

#[tauri::command]
async fn read_state() -> core::Snapshot {
    // Runs several sc.exe/tasklist probes; keep it off the UI thread.
    tauri::async_runtime::spawn_blocking(core::snapshot)
        .await
        .unwrap_or_else(|_| core::snapshot())
}

/// Lifecycle actions run off the UI thread: a synchronous Tauri command executes on the WebView2
/// thread, so a restart that waits tens of seconds freezes the window ("not responding") and even
/// the state pushes cannot reach the page. spawn_blocking keeps the window alive and lets the page
/// show "正在重启…" while this works.
#[tauri::command]
async fn control(app: tauri::AppHandle, action: String) -> Result<(), String> {
    match action.as_str() {
        "start" | "stop" | "restart" => {}
        _ => return Err("不认识的操作。".into()),
    }

    core::begin_operation(&action)?;
    // Push at once so the page switches to the transition before anything slow happens.
    publish(&app);

    let job = action.clone();
    let result = tauri::async_runtime::spawn_blocking(move || match job.as_str() {
        "start" => core::start(),
        "stop" => core::stop(),
        _ => core::restart(),
    })
    .await;

    core::end_operation();
    publish(&app);

    result.map_err(|error| format!("操作没跑完：{error}"))?
}

#[tauri::command]
async fn set_autostart(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    blocking(move || core::set_autostart(on)).await?;
    publish(&app);
    Ok(())
}

#[tauri::command]
async fn set_lan(app: tauri::AppHandle, on: bool) -> Result<(), String> {
    // Opens firewall rules and restarts the service: several netsh calls plus a full stop/start.
    blocking(move || core::set_lan(on)).await?;
    publish(&app);
    Ok(())
}

#[tauri::command]
async fn regenerate_token(app: tauri::AppHandle) -> Result<(), String> {
    blocking(core::regenerate_token).await?;
    publish(&app);
    let _ = app.emit("toast", "新令牌已生效，其他设备要用它重新连一次。".to_string());
    Ok(())
}

#[tauri::command]
fn copy_text(text: String) -> Result<(), String> {
    core::copy_text(&text)
}

#[tauri::command]
fn open_target(target: String) -> Result<(), String> {
    core::open_target(&target)
}

/// Push once to the page whenever state changes, and swap the tray text at the same time.
// For troubleshooting: whether the close path is reached at all. Written to %LOCALAPPDATA%\SevenStation.Control\control.log.
fn log_line(text: &str) {
    use std::io::Write;
    let base = std::env::var_os("LOCALAPPDATA")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dir = match core::profile() {
        Some(profile) => base.join(format!("SevenStation.Control-{profile}")),
        None => base.join("SevenStation.Control"),
    };
    let _ = std::fs::create_dir_all(&dir);
    let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("control.log"))
    else {
        return;
    };
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let _ = writeln!(file, "{stamp} {text}");
}

fn publish(app: &tauri::AppHandle) {
    let snapshot = core::snapshot();
    let _ = app.emit("state", &snapshot);

    if let Some(menu) = app.try_state::<TrayMenu>() {
        let _ = menu.headline.set_text(if snapshot.running {
            format!("正在运行 · {}", snapshot.listen)
        } else {
            "已停止".to_string()
        });
        let label = match snapshot.operation.as_deref() {
            Some("restart") => "正在重启…",
            Some("start") => "正在启动…",
            Some("stop") => "正在停止…",
            _ if snapshot.running => "停止 Seven Station Core",
            _ => "启动 Seven Station Core",
        };
        let _ = menu.toggle.set_text(label);
    }

    if let Some(tray) = app.tray_by_id("main") {
        let text = match snapshot.operation.as_deref() {
            Some("restart") => "Seven Station Core · 正在重启",
            Some("start") => "Seven Station Core · 正在启动",
            Some("stop") => "Seven Station Core · 正在停止",
            _ if snapshot.running => "Seven Station Core · 正在运行",
            _ => "Seven Station Core · 已停止",
        };
        let _ = tray.set_tooltip(Some(text));
    }
}

fn show_window(app: &tauri::AppHandle) {
    match app.get_webview_window("main") {
        None => log_line("叫窗口回来：找不到 main 窗口"),
        Some(window) => {
            let _ = window.unminimize();
            let shown = window.show();
            let _ = window.set_focus();
            log_line(&format!("叫窗口回来：显示结果 {shown:?}"));
        }
    }
}

fn build_tray(app: &tauri::App) -> tauri::Result<()> {
    let headline = MenuItem::with_id(app, "headline", "正在读取状态…", false, None::<&str>)?;
    let open = MenuItem::with_id(app, "open", "打开 Seven Station Control", true, None::<&str>)?;
    let toggle = MenuItem::with_id(app, "toggle", "启动 Seven Station Core", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&headline, &open, &toggle, &quit])?;

    app.manage(TrayMenu {
        headline: headline.clone(),
        toggle: toggle.clone(),
    });

    let mut builder = TrayIconBuilder::with_id("main")
        .tooltip("Seven Station Control")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "open" => show_window(app),
            "toggle" => {
                // The tray handler runs on the window thread: starting or stopping here would freeze
                // the window the same way the old synchronous command did.
                let handle = app.clone();
                std::thread::spawn(move || {
                    let running = core::snapshot().running;
                    let action = if running { "stop" } else { "start" };
                    if core::begin_operation(action).is_ok() {
                        publish(&handle);
                        let result = if running { core::stop() } else { core::start() };
                        core::end_operation();
                        publish(&handle);
                        if let Err(message) = result {
                            show_window(&handle);
                            let _ = handle.emit("toast", message);
                        }
                    }
                });
            }
            "quit" => app.exit(0),
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        });

    // The tray uses the light-background icon; the client tray uses the dark one, so the two are distinguishable side by side.
    let tray_png = tauri::image::Image::from_bytes(include_bytes!("../icons/tray.png"))?;
    builder = builder.icon(tray_png);

    builder.build(app)?;
    Ok(())
}

fn main() {
    log_line(&format!(
        "Seven Station Control 启动，exe = {:?}，档案 = {:?}，服务 = {}",
        std::env::current_exe().ok(),
        core::profile(),
        core::service()
    ));
    // The elevated child does one job and exits: no window, no WebView.
    let args: Vec<String> = std::env::args().collect();
    if args.len() >= 3 && args[1] == core::ELEVATE_FLAG {
        std::process::exit(core::run_elevated(&args[2..]));
    }

    // Without admin, relaunch elevated; if the user declines UAC, stop here: switches,
    // firewall and service state all need admin, which saves a prompt on every single action.
    // The test profile (SEVENSTATION_PROFILE) is let through, otherwise development would be
    // impossible. Anything started with --elevated was just relaunched by itself, so it must
    // not ask again (prevents an infinite UAC loop).
    if core::profile().is_none() && !args.iter().any(|arg| arg == "--elevated") && !core::is_elevated() {
        log_line("不是管理员，重新以管理员身份启动");
        match core::relaunch_elevated() {
            Ok(()) => std::process::exit(0),
            Err(message) => {
                log_line(&format!("拿不到管理员权限，退出：{message}"));
                std::process::exit(1);
            }
        }
    }

    // The test profile (SEVENSTATION_PROFILE) skips the single-instance plugin: otherwise the
    // test build merges into the production copy in use, a window pops up out of nowhere for
    // the user, and the tests read real production state.
    let profile = core::profile();
    let mut builder = tauri::Builder::default();
    if profile.is_none() {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            log_line("又启动了一次，交给已有实例");
            show_window(app);
        }));
    }

    builder
        .invoke_handler(tauri::generate_handler![
            set_pi_dir,
            read_state,
            control,
            set_autostart,
            set_lan,
            regenerate_token,
            copy_text,
            open_target,
            runner_restart,
            core_api
        ])
        .setup(|app| {
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("Seven Station Control")
            .inner_size(720.0, 626.0)
            .min_inner_size(620.0, 560.0)
            .center()
            .build()?;

            let handle = window.clone();
            window.on_window_event(move |event| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    // Closing the window only hides it to the tray; Core keeps running, and quitting goes
                    // through the tray menu. Acts at once: no delay, no prompt.
                    log_line("收到关闭请求");
                    api.prevent_close();
                    match handle.hide() {
                        Ok(()) => log_line("已隐藏窗口"),
                        Err(error) => log_line(&format!("隐藏窗口失败: {error}")),
                    }
                }
            });

            build_tray(app)?;

            // Logon task: Pi has to run in the user session, and this task is the hook that starts
            // the execution proxy after login. Creating it needs no admin (it is one of our own),
            // and a failure only means no proxy, which the page states clearly.
            std::thread::spawn(|| match core::ensure_runner() {
                Ok(message) => log_line(&format!("执行代理：{message}")),
                Err(message) => log_line(&format!("执行代理没挂上：{message}")),
            });

            // Push state periodically; the service and listen address can be changed elsewhere.
            // Faster while a lifecycle action runs so the page can show the transition, and it has
            // to notice the moment the action ends.
            let poller = app.handle().clone();
            std::thread::spawn(move || loop {
                let busy = core::current_operation().is_some();
                std::thread::sleep(std::time::Duration::from_millis(if busy { 500 } else { 3000 }));
                publish(&poller);
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Seven Station Control 启动失败");
}

#[cfg(test)]
mod http_tests {
    use super::{build_request, dechunk, split_headers};

    #[test]
    fn builds_a_request_with_real_crlf() {
        let request = build_request("GET", "/api/devices", "t0ken", "");
        assert!(request.starts_with("GET /api/devices HTTP/1.1\r\n"), "请求行要带 CRLF");
        assert!(request.contains("\r\nHost: 127.0.0.1\r\n"), "要有 Host 头");
        assert!(request.ends_with("\r\n\r\n"), "头后面要留一个空行");
        // After removing every CRLF there must be no bare LF left - a bare LF was that original bug.
        assert!(!request.replace("\r\n", "").contains(char::from(10)), "不能出现裸 LF");
    }

    #[test]
    fn puts_the_body_after_the_blank_line() {
        let request = build_request("POST", "/api/devices", "t0ken", "{}");
        assert!(request.ends_with("\r\n\r\n{}"));
        assert!(request.contains("Content-Length: 2"));
    }

    #[test]
    fn splits_head_and_body() {
        let text = "HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\n{}";
        let (head, rest) = split_headers(text).expect("应当能切开");
        assert!(head.starts_with("HTTP/1.1 200"));
        assert_eq!(rest, "{}");
    }

    #[test]
    fn splits_when_only_lf() {
        let text = "HTTP/1.1 200 OK\n\nok";
        let (_, rest) = split_headers(text).expect("LF 也要能切");
        assert_eq!(rest, "ok");
    }

    #[test]
    fn dechunks_one_chunk() {
        let body = "e\r\n{\"devices\":[]}\r\n0\r\n\r\n";
        assert_eq!(dechunk(body), "{\"devices\":[]}");
    }

    #[test]
    fn dechunks_two_chunks() {
        let body = "3\r\nabc\r\n2\r\nde\r\n0\r\n\r\n";
        assert_eq!(dechunk(body), "abcde");
    }
}
