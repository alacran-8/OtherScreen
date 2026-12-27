use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use tauri::{
    AppHandle, LogicalSize, Manager, Monitor, PhysicalPosition, PhysicalSize, WebviewWindow,
};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub name: String,
    pub width: u32,
    pub height: u32,
    pub x: i32,
    pub y: i32,
    pub scale_factor: f64,
    pub is_primary: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowPrefs {
    pub monitor: String,
}

impl Default for WindowPrefs {
    fn default() -> Self {
        Self {
            monitor: "auto".to_string(),
        }
    }
}

fn prefs_path(app: &AppHandle) -> Option<PathBuf> {
    let dir = app.path().app_config_dir().ok()?;
    Some(dir.join("window.json"))
}

pub fn load_window_prefs(app: &AppHandle) -> WindowPrefs {
    let Some(path) = prefs_path(app) else {
        return WindowPrefs::default();
    };
    let Ok(raw) = fs::read_to_string(path) else {
        return WindowPrefs::default();
    };
    serde_json::from_str(&raw).unwrap_or_default()
}

pub fn save_window_prefs(app: &AppHandle, prefs: &WindowPrefs) -> Result<(), String> {
    let Some(path) = prefs_path(app) else {
        return Err("Yapılandırma klasörü bulunamadı".to_string());
    };
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let data = serde_json::to_string_pretty(prefs).map_err(|e| e.to_string())?;
    fs::write(path, data).map_err(|e| e.to_string())
}

pub fn monitor_id(mon: &Monitor) -> String {
    let pos = mon.position();
    let size = mon.size();
    format!("{}:{}x{}@{},{}", mon.name().map(|s| s.as_str()).unwrap_or("ekran"), size.width, size.height, pos.x, pos.y)
}

fn same_monitor(a: &Monitor, b: &Monitor) -> bool {
    a.position() == b.position() && a.size() == b.size()
}

pub fn list_monitors(window: &WebviewWindow) -> Result<Vec<MonitorInfo>, String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window.primary_monitor().ok().flatten();

    let mut out = Vec::with_capacity(monitors.len());
    for (idx, mon) in monitors.iter().enumerate() {
        let is_primary = primary.as_ref().map_or(idx == 0, |p| same_monitor(mon, p));
        let pos = mon.position();
        let size = mon.size();
        let clean_name = mon
            .name()
            .map(|n| n.trim_start_matches(r"\\.\").to_string())
            .filter(|n| !n.is_empty())
            .unwrap_or_else(|| format!("Monitör {}", idx + 1));

        out.push(MonitorInfo {
            id: monitor_id(mon),
            name: format!("Monitör {} ({clean_name})", idx + 1),
            width: size.width,
            height: size.height,
            x: pos.x,
            y: pos.y,
            scale_factor: mon.scale_factor(),
            is_primary,
        });
    }
    Ok(out)
}

pub fn apply_monitor_placement(
    window: &WebviewWindow,
    preference: &str,
) -> Result<bool, String> {
    let monitors = window.available_monitors().map_err(|e| e.to_string())?;
    let primary = window.primary_monitor().ok().flatten();

    if monitors.is_empty() {
        return Ok(false);
    }

    let chosen: Option<(&Monitor, bool)> = if preference == "auto" {
        // İkincil (birincil olmayan) monitör varsa onu seç.
        let secondary = monitors.iter().find(|m| {
            primary
                .as_ref()
                .map_or(false, |p| !same_monitor(m, p))
        });
        match secondary {
            Some(sec) => Some((sec, true)),
            None => primary.as_ref().or_else(|| monitors.first()).map(|p| (p, false)),
        }
    } else {
        let found = monitors.iter().find(|m| monitor_id(m) == preference);
        let mon = found.ok_or_else(|| "Seçilen monitör bulunamadı".to_string())?;
        let is_primary = primary.as_ref().map_or(false, |p| same_monitor(mon, p));
        Some((mon, !is_primary))
    };

    let Some((target, borderless_fullscreen)) = chosen else {
        return Ok(false);
    };

    if borderless_fullscreen {
        let _ = window.unmaximize();
        let _ = window.set_decorations(false);
        let _ = window.set_resizable(false);
        // Şerit ve dik ekranlar pencerenin en küçük boyundan dar olabilir.
        let _ = window.set_min_size(None::<LogicalSize<f64>>);
        let pos = target.position();
        let size = target.size();
        window
            .set_position(PhysicalPosition::new(pos.x, pos.y))
            .map_err(|e| e.to_string())?;
        window
            .set_size(PhysicalSize::new(size.width, size.height))
            .map_err(|e| e.to_string())?;
        Ok(true)
    } else {
        let _ = window.set_decorations(true);
        let _ = window.set_resizable(true);
        let _ = window.set_min_size(Some(LogicalSize::new(960.0, 600.0)));
        let scale = target.scale_factor().max(1.0);
        let avail_w = (target.size().width as f64 / scale).floor() as u32;
        let avail_h = (target.size().height as f64 / scale).floor() as u32;
        let win_w = avail_w.saturating_sub(80).clamp(960, 1440);
        let win_h = avail_h.saturating_sub(80).clamp(600, 860);
        let _ = window.set_size(LogicalSize::new(win_w as f64, win_h as f64));

        // Hedef monitörün ortasına yerleştir.
        let phys_w = (win_w as f64 * scale).round() as i32;
        let phys_h = (win_h as f64 * scale).round() as i32;
        let pos = target.position();
        let cx = pos.x + ((target.size().width as i32 - phys_w) / 2).max(0);
        let cy = pos.y + ((target.size().height as i32 - phys_h) / 2).max(0);
        let _ = window.set_position(PhysicalPosition::new(cx, cy));
        Ok(false)
    }
}
