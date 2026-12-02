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
    tauri_build::try_build(attributes).expect("tauri 构建脚本失败");
}
