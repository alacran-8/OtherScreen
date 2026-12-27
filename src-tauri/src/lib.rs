mod apps;
mod audio;
mod claude;
mod claude_live;
mod gpu;
mod hotkey;
mod media;
mod notices;
mod power;
mod stage;
mod system;
mod window;

use claude::{ClaudeTracker, ClaudeUsage};
use media::{MediaAction, MediaService, MediaStatus};
use serde::Serialize;
use std::sync::Mutex;
use system::{SystemMonitor, SystemStats};
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use window::{
    apply_monitor_placement, list_monitors, load_window_prefs, save_window_prefs, MonitorInfo,
    WindowPrefs,
};

struct AppState {
    system: Mutex<SystemMonitor>,
    claude: Mutex<ClaudeTracker>,
    media: MediaService,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct MonitorListResponse {
    selected: String,
    monitors: Vec<MonitorInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct VisibilityPayload {
    visible: bool,
}

#[tauri::command]
async fn get_system_stats(state: State<'_, AppState>) -> Result<SystemStats, String> {
    let mut guard = state
        .system
        .lock()
        .map_err(|_| "Sistem izleyicisi kilitlenemedi".to_string())?;
    Ok(guard.snapshot())
}

#[tauri::command]
async fn get_media_status(known: u32, state: State<'_, AppState>) -> Result<MediaStatus, String> {
    Ok(state.media.status(known))
}

#[tauri::command]
async fn media_control(action: String, state: State<'_, AppState>) -> Result<bool, String> {
    let parsed = MediaAction::parse(action.trim())?;
    state.media.control(parsed)
}

#[tauri::command]
async fn get_claude_usage(app: AppHandle) -> Result<ClaudeUsage, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let mut guard = state
            .claude
            .lock()
            .map_err(|_| "Claude izleyicisi kilitlenemedi".to_string())?;
        Ok(guard.collect_now())
    })
    .await
    .map_err(|e| format!("Claude görevi başarısız: {e}"))?
}

fn claude_dir() -> std::path::PathBuf {
    let mut dir = ClaudeTracker::default_projects_dir();
    dir.pop();
    dir
}

#[tauri::command]
async fn get_claude_limits() -> Result<Vec<claude_live::Limit>, String> {
    tauri::async_runtime::spawn_blocking(|| claude_live::limits(&claude_dir()))
        .await
        .map_err(|e| format!("Claude hakkı görevi başarısız: {e}"))?
}

#[tauri::command]
async fn get_claude_sessions() -> Result<Vec<claude_live::Session>, String> {
    tauri::async_runtime::spawn_blocking(|| claude_live::live(&claude_dir()))
        .await
        .map_err(|e| format!("Claude oturumları görevi başarısız: {e}"))
}

#[tauri::command]
fn get_monitors(app: AppHandle) -> Result<MonitorListResponse, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Ana pencere bulunamadı".to_string())?;
    let prefs = load_window_prefs(&app);
    let monitors = list_monitors(&win)?;
    Ok(MonitorListResponse {
        selected: prefs.monitor,
        monitors,
    })
}

#[tauri::command]
fn set_monitor(monitor_id: String, app: AppHandle) -> Result<bool, String> {
    let trimmed = monitor_id.trim();
    if trimmed.is_empty() || trimmed.len() > 160 {
        return Err("Geçersiz monitör kimliği".to_string());
    }
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Ana pencere bulunamadı".to_string())?;

    if trimmed != "auto" {
        let available = list_monitors(&win)?;
        if !available.iter().any(|m| m.id == trimmed) {
            return Err("Belirtilen monitör mevcut değil".to_string());
        }
    }

    let borderless = apply_monitor_placement(&win, trimmed)?;
    save_window_prefs(
        &app,
        &WindowPrefs {
            monitor: trimmed.to_string(),
        },
    )?;
    Ok(borderless)
}

#[tauri::command]
fn get_autostart(app: AppHandle) -> Result<bool, String> {
    app.autolaunch().is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn set_autostart(enabled: bool, app: AppHandle) -> Result<bool, String> {
    let manager = app.autolaunch();
    if enabled {
        manager.enable().map_err(|e| e.to_string())?;
    } else {
        manager.disable().map_err(|e| e.to_string())?;
    }
    manager.is_enabled().map_err(|e| e.to_string())
}

#[tauri::command]
fn watch_beat(on: bool, app: AppHandle, state: State<'_, AppState>) {
    state.media.watch_beat(on.then_some(app));
}

#[tauri::command]
async fn media_seek(position_ms: u64, state: State<'_, AppState>) -> Result<bool, String> {
    state.media.seek(position_ms)
}

#[tauri::command]
fn set_game_mode(enabled: bool) {
    power::set_enabled(enabled);
}

#[tauri::command]
async fn get_self_usage() -> power::SelfUsage {
    power::self_usage()
}

#[tauri::command]
async fn get_top_apps(state: State<'_, AppState>) -> Result<Vec<power::AppUsage>, String> {
    // Kilit burada bırakılır; süreç okuması sistem ölçümünü bekletmesin.
    let total = state.system.lock().map_err(|_| "Sistem izleyicisi kilitlenemedi".to_string())?.total_memory();
    tauri::async_runtime::spawn_blocking(move || power::top_apps(total)).await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_apps() -> Result<Vec<apps::AppInfo>, String> {
    apps::list()
}

#[tauri::command]
async fn get_app_icon(id: String) -> Result<apps::AppIcon, String> {
    apps::icon(&id)
}

#[tauri::command]
fn launch_app(id: String) -> Result<(), String> {
    apps::launch(&id)
}

#[tauri::command]
fn open_search(query: String) -> Result<(), String> {
    apps::open_search(&query)
}

#[tauri::command]
async fn list_windows() -> Result<Vec<stage::WindowInfo>, String> {
    stage::list_windows()
}

#[tauri::command]
async fn dock_window(id: String, rect: stage::Rect, app: AppHandle) -> Result<stage::WindowInfo, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Ana pencere bulunamadı".to_string())?;
    let target = stage::rect_to_physical(&win, rect)?;
    stage::dock_window(&id, target, &app)
}

#[tauri::command]
async fn dock_discord(rect: stage::Rect, app: AppHandle) -> Result<stage::WindowInfo, String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Ana pencere bulunamadı".to_string())?;
    let target = stage::rect_to_physical(&win, rect)?;
    let handle = app.clone();
    tauri::async_runtime::spawn_blocking(move || stage::dock_discord_blocking(target, &handle))
        .await
        .map_err(|e| format!("Discord yerleştirme görevi başarısız: {e}"))?
}

#[tauri::command]
async fn move_docked(rect: stage::Rect, app: AppHandle) -> Result<(), String> {
    let win = app
        .get_webview_window("main")
        .ok_or_else(|| "Ana pencere bulunamadı".to_string())?;
    let target = stage::rect_to_physical(&win, rect)?;
    stage::move_docked(target)
}

#[tauri::command]
async fn release_docked() -> Result<(), String> {
    stage::release_docked(None, false)
}

#[tauri::command]
async fn get_notifications() -> Result<notices::NoticeList, String> {
    tauri::async_runtime::spawn_blocking(notices::get_notifications_blocking)
        .await
        .map_err(|e| format!("Bildirim görevi başarısız: {e}"))?
}

#[tauri::command]
async fn request_notification_access() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(notices::request_access_blocking)
        .await
        .map_err(|e| format!("Bildirim izin görevi başarısız: {e}"))?
}

#[tauri::command]
async fn dismiss_notification(id: u32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || notices::dismiss_blocking(id))
        .await
        .map_err(|e| format!("Bildirim kapatma görevi başarısız: {e}"))?
}

#[tauri::command]
async fn get_volume() -> Result<audio::VolumeState, String> {
    tauri::async_runtime::spawn_blocking(audio::get_volume_blocking)
        .await
        .map_err(|e| format!("Ses durumu görevi başarısız: {e}"))?
}

#[tauri::command]
async fn set_volume(level: f32) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || audio::set_volume_blocking(level))
        .await
        .map_err(|e| format!("Ses ayarlama görevi başarısız: {e}"))?
}

#[tauri::command]
async fn set_muted(target: String, muted: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || audio::set_muted_blocking(target.trim(), muted))
        .await
        .map_err(|e| format!("Sessize alma görevi başarısız: {e}"))?
}

#[tauri::command]
async fn get_app_volumes() -> Result<Vec<audio::AppVolume>, String> {
    tauri::async_runtime::spawn_blocking(audio::get_app_volumes_blocking)
        .await
        .map_err(|e| format!("Uygulama sesleri görevi başarısız: {e}"))?
}

#[tauri::command]
async fn set_app_volume(name: String, level: f32, muted: bool) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        audio::set_app_volume_blocking(&name, level, muted)
    })
    .await
    .map_err(|e| format!("Uygulama sesi görevi başarısız: {e}"))?
}

/// Tepsi menüsü arayüzün dilini kullanır.
#[tauri::command]
fn set_tray_labels(labels: [String; 3], items: State<'_, TrayItems>) -> Result<(), String> {
    for (item, label) in items.0.iter().zip(labels) {
        item.set_text(label).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn open_discord() -> Result<(), String> {
    media::open_discord_app()
}

#[tauri::command]
fn hide_window(app: AppHandle) -> Result<(), String> {
    hide_main_window(&app);
    Ok(())
}

fn hide_main_window(app: &AppHandle) {
    stage::release_on_hide(app);
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.hide();
        let _ = app.emit("otherscreen://visibility", VisibilityPayload { visible: false });
        power::set_low_memory(&win, true);
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        power::set_low_memory(&win, false);
        let _ = app.emit("otherscreen://visibility", VisibilityPayload { visible: true });
    }
}

fn toggle_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            hide_main_window(app);
        } else {
            show_main_window(app);
        }
    }
}

/// Kısayol: panel odağı almadan görünür ki tam ekran oyun küçülmesin.
fn toggle_quietly(app: &AppHandle) {
    let Some(win) = app.get_webview_window("main") else {
        return;
    };
    if win.is_visible().unwrap_or(false) && !win.is_minimized().unwrap_or(false) {
        hide_main_window(app);
        return;
    }
    hotkey::show_without_focus(&win);
    power::set_low_memory(&win, false);
    let _ = app.emit("otherscreen://visibility", VisibilityPayload { visible: true });
}

struct TrayItems([MenuItem<tauri::Wry>; 3]);

// WebView2 seyrek olarak ilk adresi yüklemeden about:blank'te kalıyor (13 açılışta 1 görüldü).
#[cfg(windows)]
fn recover_blank_page(win: tauri::WebviewWindow) {
    std::thread::spawn(move || {
        for _ in 0..3 {
            std::thread::sleep(std::time::Duration::from_secs(3));
            if win.url().is_ok_and(|url| url.scheme() == "about") {
                if let Ok(home) = "http://tauri.localhost/".parse() {
                    let _ = win.navigate(home);
                }
            }
        }
    });
}

fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let toggle_item = MenuItem::with_id(app, "toggle", "Göster / Gizle", true, None::<&str>)?;
    let settings_item = MenuItem::with_id(app, "settings", "Ayarlar", true, None::<&str>)?;
    let sep = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItem::with_id(app, "quit", "Çıkış", true, None::<&str>)?;

    let menu = Menu::with_items(app, &[&toggle_item, &settings_item, &sep, &quit_item])?;

    let mut builder = TrayIconBuilder::with_id("otherscreen-tray")
        .tooltip("OtherScreen")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "toggle" => toggle_main_window(app),
            "settings" => {
                show_main_window(app);
                let _ = app.emit("otherscreen://open-settings", ());
            }
            "quit" => {
                stage::release_on_exit();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder.build(app)?;
    app.manage(TrayItems([toggle_item, settings_item, quit_item]));
    Ok(())
}

pub fn run() {
    let app_state = AppState {
        system: Mutex::new(SystemMonitor::new()),
        claude: Mutex::new(ClaudeTracker::new(ClaudeTracker::default_projects_dir())),
        media: MediaService::new(),
    };

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            None,
        ))
        .manage(app_state)
        .setup(|app| {
            setup_tray(app.handle())?;

            if let Some(win) = app.get_webview_window("main") {
                stage::install_subclass(&win);
                let prefs = load_window_prefs(app.handle());
                // Seçili monitör yoksa otomatik ikincil monitör yerleşimine düş.
                if apply_monitor_placement(&win, &prefs.monitor).is_err() {
                    let _ = apply_monitor_placement(&win, "auto");
                }
                let _ = win.show();
                power::restart_on_crash(&win);
                power::watch(win.clone());
                hotkey::listen(app.handle().clone(), toggle_quietly);
                #[cfg(windows)]
                recover_blank_page(win);
            }

            Ok(())
        })
        .on_window_event(|win, event| {
            if win.label() != "main" {
                return;
            }
            // Simge durumuna inen panel, yerleşik pencereyi ortada bırakmasın.
            if matches!(event, WindowEvent::Resized(_)) && win.is_minimized().unwrap_or(false) {
                stage::release_on_hide(win.app_handle());
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                hide_main_window(win.app_handle());
            }
        })
        .invoke_handler(tauri::generate_handler![
            get_system_stats,
            get_media_status,
            media_control,
            get_claude_usage,
            get_claude_limits,
            get_claude_sessions,
            get_monitors,
            set_monitor,
            get_autostart,
            set_autostart,
            open_discord,
            watch_beat,
            media_seek,
            set_game_mode,
            get_self_usage,
            get_top_apps,
            list_apps,
            get_app_icon,
            launch_app,
            open_search,
            list_windows,
            dock_window,
            dock_discord,
            move_docked,
            release_docked,
            get_notifications,
            request_notification_access,
            dismiss_notification,
            get_volume,
            set_volume,
            get_app_volumes,
            set_app_volume,
            set_muted,
            set_tray_labels,
            hide_window
        ])
        .build(tauri::generate_context!())
        .expect("OtherScreen başlatılırken hata oluştu")
        .run(|_app, event| {
            if let RunEvent::Exit = event {
                stage::release_on_exit();
            }
        });
}
