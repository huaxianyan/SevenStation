//! Execution proxy: lets Pi run inside the logged-in desktop session.
//!
//! A Pi started by the service account lands in Session 0 with the wrong environment,
//! credentials and window station; the proxy is the other role of the same exe
//! (`--runner`) and starts Pi on Core behalf from inside the session.
//!
//! A scheduled task is used, and not for convenience: the task runs with
//! `InteractiveToken` + `LeastPrivilege`, so the proxy gets an ordinary (non-elevated)
//! token - Pi must not inherit the admin identity of Control. The task XML carries a
//! Principal, which cannot be created without elevation ("access denied"), which is why
//! Control now requires an elevated start.

/// Scheduled task name. Core queries status by the same name, so the two must agree.
pub const TASK: &str = "SevenStation Core Runner";

/// Name of the Run key entry.
pub const VALUE: &str = "SevenStation Core Runner";

const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

/// Also write a Run key: at login it is much faster than the scheduled task (the scheduler
/// has to queue it; measured ten seconds apart). Starting both is fine - the second
/// cannot get the pipe and exits.
pub fn ensure_autostart(exe: &std::path::Path) -> Result<(), String> {
    let command = format!("\"{}\" --runner", exe.display());
    let (code, text) = run(
        "reg.exe",
        &["add", RUN_KEY, "/v", VALUE, "/t", "REG_SZ", "/d", &command, "/f"],
    );

    if code != 0 {
        return Err(format!("写不了开机启动项：{}", text.trim()));
    }

    Ok(())
}

/// Whether the logon task exists. Querying needs no admin.
pub fn registered() -> bool {
    run("schtasks.exe", &["/query", "/tn", TASK]).0 == 0
}

/// Create (or update) the task and have it run at once. Needs admin.
pub fn register(exe: &std::path::Path) -> Result<String, String> {
    let user = whoami()?;
    let xml = task_xml(&user, exe);
    let path = std::env::temp_dir().join("sevenstation-runner-task.xml");

    // Task Scheduler only accepts Unicode: UTF-16LE with BOM; UTF-8 is rejected as "XML format incorrect".
    std::fs::write(&path, utf16le(&xml))
        .map_err(|error| format!("写不了任务描述文件：{error}"))?;

    let create = run(
        "schtasks.exe",
        &["/create", "/tn", TASK, "/xml", &path.to_string_lossy(), "/f"],
    );
    let _ = std::fs::remove_file(&path);

    if create.0 != 0 {
        return Err(format!("建不了执行代理的登录任务：{}", create.1.trim()));
    }

    let started = run("schtasks.exe", &["/run", "/tn", TASK]);
    if started.0 != 0 {
        // This fails by design when no user is logged in; not fatal.
        return Ok(format!("任务已注册（{user}），现在没拉起来：{}", started.1.trim()));
    }

    Ok(format!("任务已注册并启动（{user}）"))
}

/// Run the task once. The task belongs to the current user, so triggering needs no admin; it fails when nobody is logged in.
pub fn run_now() -> Result<(), String> {
    let (code, text) = run("schtasks.exe", &["/run", "/tn", TASK]);
    if code != 0 {
        return Err(text.trim().to_string());
    }

    Ok(())
}

/// Stop the running proxy. The task itself stays and will start it at next login or /run.
pub fn end() {
    // Fails when it is not running; that is normal.
    run("schtasks.exe", &["/end", "/tn", TASK]);
}

fn whoami() -> Result<String, String> {
    let (code, text) = run("whoami.exe", &[]);
    if code != 0 || text.trim().is_empty() {
        return Err("认不出当前用户，建不了执行代理的登录任务。".into());
    }

    Ok(text.trim().to_string())
}

fn task_xml(user: &str, exe: &std::path::Path) -> String {
    format!(
        r#"<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>让 Pi 在登录的桌面会话里运行（Seven Station Core 通过它起 Pi）。</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>{user}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>true</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings>
      <StopOnIdleEnd>false</StopOnIdleEnd>
      <RestartOnIdle>false</RestartOnIdle>
    </IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>false</WakeToRun>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>3</Count>
    </RestartOnFailure>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>{exe}</Command>
      <Arguments>--runner</Arguments>
    </Exec>
  </Actions>
</Task>
"#,
        user = escape(user),
        exe = escape(&exe.to_string_lossy())
    )
}

fn escape(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
}

fn utf16le(text: &str) -> Vec<u8> {
    let mut bytes = vec![0xFF, 0xFE];
    for unit in text.encode_utf16() {
        bytes.extend_from_slice(&unit.to_le_bytes());
    }
    bytes
}

fn run(exe: &str, args: &[&str]) -> (i32, String) {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let mut command = std::process::Command::new(exe);
    command
        .args(args)
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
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

#[cfg(test)]
mod tests {
    use super::{task_xml, utf16le, TASK};
    use std::path::Path;

    #[test]
    fn xml_points_at_the_runner_role() {
        let xml = task_xml(
            "PC-alice",
            Path::new(r"C:\Program Files\SevenStation Core\SevenStation.Core.exe"),
        );
        assert!(xml.contains("<Arguments>--runner</Arguments>"));
        // The proxy must be least privilege: Pi must not inherit an admin identity.
        assert!(xml.contains("<RunLevel>LeastPrivilege</RunLevel>"));
        assert!(xml.contains("<LogonType>InteractiveToken</LogonType>"));
        // The proxy has to stay up; the scheduler must not collect it after three days.
        assert!(xml.contains("<ExecutionTimeLimit>PT0S</ExecutionTimeLimit>"));
        assert!(xml.contains("SevenStation.Core.exe"));
        assert_eq!(TASK, "SevenStation Core Runner");
    }

    #[test]
    fn escapes_xml_specials() {
        let xml = task_xml("PC-a&b", Path::new(r"C:\A & B\x.exe"));
        assert!(xml.contains("a&amp;b"));
        assert!(xml.contains("A &amp; B"));
        assert!(!xml.contains("A & B"));
    }

    #[test]
    fn writes_utf16_with_bom() {
        let bytes = utf16le("abc");
        assert_eq!(&bytes[..2], &[0xFF, 0xFE]);
        assert_eq!(bytes.len(), 2 + 3 * 2);
        assert_eq!(&bytes[2..4], &[b'a', 0]);
    }
}
