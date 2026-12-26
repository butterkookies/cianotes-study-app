pub mod oauth_guard;

#[tauri::command]
fn validate_oauth_callback(callback_url: String) -> bool {
    oauth_guard::is_allowed_oauth_callback(&callback_url)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![validate_oauth_callback])
        .run(tauri::generate_context!())
        .expect("error while running CiaNotes desktop application");
}
