fn main() {
    // Self-defined commands must be listed in the manifest before the capability table lets the page call them.
    let attributes = tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["pick_files", "pick_folder", "reveal_path", "reveal_in_explorer", "copy_file", "open_url", "notify_done", "center_local", "client_config_get", "client_config_save"]),
    );
    tauri_build::try_build(attributes).expect("tauri 构建脚本失败");
}
