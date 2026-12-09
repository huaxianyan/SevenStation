fn main() {
    // Self-defined commands must be listed in the manifest before the capability table lets the page call them.
    let attributes = tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "read_state",
            "set_pi_dir",
            "control",
            "set_autostart",
            "set_lan",
            "regenerate_token",
            "copy_text",
            "open_target",
            "runner_restart",
            "core_api",
        ]),
    );
    // Control requires administrator rights, declared in the manifest rather than detected at
    // runtime: elevation then happens at process start, so the installer finish page can launch it
    // and the UAC prompt belongs to Windows instead of a relaunch that dies with the installer.
    let windows = tauri_build::WindowsAttributes::new().app_manifest(include_str!("app.manifest"));

    tauri_build::try_build(attributes.windows_attributes(windows)).expect("tauri 构建脚本失败");
}
