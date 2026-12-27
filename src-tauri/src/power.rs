//! Oyun kipi: tam ekran bir uygulama öndeyken panel geri çekilir. Panelin kendi tüketimi de burada ölçülür.
use serde::Serialize;
use std::collections::HashMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GameState {
    pub active: bool,
    pub app: String,
    /// Tam ekran pencere panelin bulunduğu monitörde; panel hiç görünmüyor.
    pub covered: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SelfUsage {
    pub memory: u64,
    /// Bütün işlemcinin yüzdesi.
    pub cpu: f32,
}

/// Panelin kendi süreçleri: kendisi ve WebView2 çocukları. Panelden açılan uygulamalar (oyun dahil) sayılmaz.
fn family(me: u32, all: &[(u32, u32, String)]) -> Vec<u32> {
    let mut ids = vec![me];
    let mut i = 0;
    while i < ids.len() {
        for (pid, parent, name) in all {
            if *parent == ids[i] && name.eq_ignore_ascii_case("msedgewebview2.exe") && !ids.contains(pid) {
                ids.push(*pid);
            }
        }
        i += 1;
    }
    ids
}

/// Başlık çubuğu olmayan ve monitörü tam kaplayan pencere tam ekrandır (ekranı kaplamış normal pencere değildir).
fn fills_monitor(win: [i32; 4], monitor: [i32; 4], has_caption: bool) -> bool {
    !has_caption && win[0] <= monitor[0] && win[1] <= monitor[1] && win[2] >= monitor[2] && win[3] >= monitor[3]
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppUsage {
    pub name: String,
    /// Bütün işlemcinin yüzdesi.
    pub cpu: f64,
    pub memory: u64,
}

/// Aynı adlı süreçler tek uygulama sayılır. İşlemci ve bellek payı toplanır: boşta sıra sürekli değişmez, yük binince yoran öne geçer.
fn rank(items: impl Iterator<Item = AppUsage>, total_memory: u64, limit: usize) -> Vec<AppUsage> {
    let mut apps: HashMap<String, AppUsage> = HashMap::new();
    for item in items {
        let app = apps.entry(item.name.to_lowercase()).or_insert_with(|| AppUsage { cpu: 0.0, memory: 0, ..item.clone() });
        app.cpu += item.cpu;
        app.memory += item.memory;
    }
    let score = |a: &AppUsage| a.cpu + a.memory as f64 * 100.0 / total_memory.max(1) as f64;
    let mut list: Vec<AppUsage> = apps.into_values().collect();
    list.sort_by(|a, b| score(b).total_cmp(&score(a)));
    list.truncate(limit);
    list
}

#[cfg(windows)]
mod win {
    use super::{family, fills_monitor, rank, AppUsage, GameState, SelfUsage};
    use crate::stage;
    use std::collections::HashMap;
    use std::mem::size_of;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::Mutex;
    use std::time::{Duration, Instant};
    use tauri::{Emitter, Manager, WebviewWindow};
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
        COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL, COREWEBVIEW2_PROCESS_FAILED_KIND,
        COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED,
        COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED,
    };
    use webview2_com::ProcessFailedEventHandler;
    use windows::Wdk::Graphics::Direct3D::{
        D3DKMTSetProcessSchedulingPriorityClass, D3DKMT_SCHEDULINGPRIORITYCLASS_BELOW_NORMAL,
        D3DKMT_SCHEDULINGPRIORITYCLASS_NORMAL,
    };
    use windows::Win32::Foundation::{CloseHandle, FILETIME, HANDLE, HWND, RECT};
    use windows::Win32::Graphics::Gdi::{
        GetMonitorInfoW, MonitorFromWindow, MONITORINFO, MONITOR_DEFAULTTONEAREST,
    };
    use windows::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
    };
    use windows::Win32::System::ProcessStatus::{
        GetProcessMemoryInfo, PROCESS_MEMORY_COUNTERS, PROCESS_MEMORY_COUNTERS_EX2,
    };
    use windows::Win32::System::Threading::{
        GetPriorityClass, GetProcessTimes, OpenProcess, ProcessPowerThrottling, SetPriorityClass, SetProcessInformation,
        BELOW_NORMAL_PRIORITY_CLASS, NORMAL_PRIORITY_CLASS, PROCESS_CREATION_FLAGS, PROCESS_POWER_THROTTLING_CURRENT_VERSION,
        PROCESS_POWER_THROTTLING_EXECUTION_SPEED, PROCESS_POWER_THROTTLING_STATE,
        PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SET_INFORMATION,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        GetClassNameW, GetForegroundWindow, GetWindowLongW, GetWindowRect, GetWindowThreadProcessId,
        IsWindowVisible, GWL_STYLE, WS_CAPTION,
    };

    const CHECK_EVERY: Duration = Duration::from_millis(1500);
    const TITLE_MAX: usize = 40;
    static ENABLED: AtomicBool = AtomicBool::new(true);

    pub fn set_enabled(on: bool) {
        ENABLED.store(on, Ordering::Relaxed);
    }

    fn all_processes() -> Vec<(u32, u32, String)> {
        let mut all = Vec::new();
        unsafe {
            let Ok(snap) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else {
                return vec![(std::process::id(), 0, String::new())];
            };
            let mut entry = PROCESSENTRY32W { dwSize: size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
            let mut more = Process32FirstW(snap, &mut entry).is_ok();
            while more {
                let len = entry.szExeFile.iter().position(|&c| c == 0).unwrap_or(0);
                all.push((
                    entry.th32ProcessID,
                    entry.th32ParentProcessID,
                    String::from_utf16_lossy(&entry.szExeFile[..len]),
                ));
                more = Process32NextW(snap, &mut entry).is_ok();
            }
            let _ = CloseHandle(snap);
        }
        all
    }

    fn processes() -> Vec<u32> {
        family(std::process::id(), &all_processes())
    }

    /// Paneli arka plana çeker ya da eski hâline döndürür: işlemci ve ekran kartı sırasında oyun önce gelir.
    /// `before` süreçlerin asıl önceliğini tutar; WebView2 ekran kartı sürecini normalin üstünde çalıştırır.
    fn step_back(back: bool, before: &mut HashMap<u32, u32>) {
        for pid in processes() {
            unsafe {
                let Ok(process) = OpenProcess(PROCESS_SET_INFORMATION | PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                    continue;
                };
                let class = if back {
                    before.insert(pid, GetPriorityClass(process));
                    BELOW_NORMAL_PRIORITY_CLASS
                } else {
                    before.remove(&pid).filter(|c| *c != 0).map_or(NORMAL_PRIORITY_CLASS, PROCESS_CREATION_FLAGS)
                };
                let _ = SetPriorityClass(process, class);
                let speed = if back { PROCESS_POWER_THROTTLING_EXECUTION_SPEED } else { 0 };
                let throttle = PROCESS_POWER_THROTTLING_STATE {
                    Version: PROCESS_POWER_THROTTLING_CURRENT_VERSION,
                    ControlMask: speed,
                    StateMask: speed,
                };
                let _ = SetProcessInformation(
                    process,
                    ProcessPowerThrottling,
                    (&throttle as *const PROCESS_POWER_THROTTLING_STATE).cast(),
                    size_of::<PROCESS_POWER_THROTTLING_STATE>() as u32,
                );
                let _ = D3DKMTSetProcessSchedulingPriorityClass(
                    process,
                    if back { D3DKMT_SCHEDULINGPRIORITYCLASS_BELOW_NORMAL } else { D3DKMT_SCHEDULINGPRIORITYCLASS_NORMAL },
                );
                let _ = CloseHandle(process);
            }
        }
        if !back {
            before.clear();
        }
    }

    /// WebView2'ye önbelleklerini bırakmasını söyler. Sayfa çalışmaya devam eder.
    pub fn set_low_memory(win: &WebviewWindow, low: bool) {
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = win.with_webview(move |view| unsafe {
            use windows_core_webview::Interface;
            if let Ok(core) = view.controller().CoreWebView2().and_then(|c| c.cast::<ICoreWebView2_19>()) {
                let _ = core.SetMemoryUsageTargetLevel(level);
            }
        });
    }

    /// Sayfa süreci çökerse sayfa yenilenir, tarayıcı süreci çökerse uygulama yeniden başlar; panel boş kalmaz.
    /// --in-process-gpu 130 MB kazandırır ama WebView2 o kipte kareleri işlemciyle birleştirir: 240 yerine 80 kare/sn.
    pub fn restart_on_crash(win: &WebviewWindow) {
        let app = win.app_handle().clone();
        let born = Instant::now();
        let _ = win.with_webview(move |view| unsafe {
            let Ok(core) = view.controller().CoreWebView2() else {
                return;
            };
            let handler = ProcessFailedEventHandler::create(Box::new(move |sender, args| {
                let mut kind = COREWEBVIEW2_PROCESS_FAILED_KIND::default();
                if let Some(args) = args {
                    args.ProcessFailedKind(&mut kind)?;
                }
                if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_RENDER_PROCESS_EXITED {
                    if let Some(sender) = sender {
                        sender.Reload()?;
                    }
                } else if kind == COREWEBVIEW2_PROCESS_FAILED_KIND_BROWSER_PROCESS_EXITED
                    && born.elapsed() > Duration::from_secs(20)
                {
                    // Açılışta çöken WebView2 sonsuz yeniden başlatmaya yol açmasın.
                    stage::release_on_exit();
                    app.request_restart();
                }
                Ok(())
            }));
            let mut token = 0;
            let _ = core.add_ProcessFailed(&handler, &mut token);
        });
    }

    fn monitor_of(hwnd: HWND) -> Option<(isize, [i32; 4])> {
        unsafe {
            let monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
            let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
            GetMonitorInfoW(monitor, &mut info).as_bool().then(|| {
                let r = info.rcMonitor;
                (monitor.0 as isize, [r.left, r.top, r.right, r.bottom])
            })
        }
    }

    fn look(panel: HWND) -> GameState {
        let none = GameState::default();
        unsafe {
            let front = GetForegroundWindow();
            if front.0.is_null() || front == panel {
                return none;
            }
            let mut class = [0u16; 64];
            let len = GetClassNameW(front, &mut class) as usize;
            let class = String::from_utf16_lossy(&class[..len]);
            // Masaüstü, görev görünümü ve başlat menüsü de ekranı kaplar ama oyun değildir.
            if matches!(class.as_str(), "Progman" | "WorkerW" | "XamlExplorerHostIslandWindow" | "Windows.UI.Core.CoreWindow") {
                return none;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(front, Some(&mut pid));
            let mut r = RECT::default();
            if pid == std::process::id() || GetWindowRect(front, &mut r).is_err() {
                return none;
            }
            let Some((monitor, area)) = monitor_of(front) else {
                return none;
            };
            let caption = GetWindowLongW(front, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0;
            if !fills_monitor([r.left, r.top, r.right, r.bottom], area, caption) {
                return none;
            }
            let title = stage::read_window_title(front).filter(|t| t.chars().count() <= TITLE_MAX);
            GameState {
                active: true,
                app: title.unwrap_or_else(|| stage::read_process_app_name(pid)),
                covered: monitor_of(panel).is_some_and(|(own, _)| own == monitor),
            }
        }
    }

    /// Ön pencereyi izler; durum iki okumada da aynıysa değişikliği uygular ki Alt+Tab geçişi kipi açıp kapatmasın.
    pub fn watch(win: WebviewWindow) {
        let Ok(hwnd) = win.hwnd() else {
            return;
        };
        let panel = hwnd.0 as isize;
        std::thread::spawn(move || {
            let panel = HWND(panel as *mut _);
            let mut now = GameState::default();
            let mut before = GameState::default();
            let mut priorities = HashMap::new();
            loop {
                std::thread::sleep(CHECK_EVERY);
                let next = if ENABLED.load(Ordering::Relaxed) { look(panel) } else { GameState::default() };
                let steady = (next.active, next.covered) == (before.active, before.covered);
                if steady && (next.active, next.covered) != (now.active, now.covered) {
                    if next.active != now.active {
                        step_back(next.active, &mut priorities);
                    }
                    set_low_memory(&win, next.active || !unsafe { IsWindowVisible(panel) }.as_bool());
                    let _ = win.emit("otherscreen://game", next.clone());
                    now = next.clone();
                }
                before = next;
            }
        });
    }

    fn ticks(t: FILETIME) -> u64 {
        (u64::from(t.dwHighDateTime) << 32) | u64::from(t.dwLowDateTime)
    }

    unsafe fn cost_of(process: HANDLE) -> (u64, u64) {
        let mut mem = PROCESS_MEMORY_COUNTERS_EX2 { cb: size_of::<PROCESS_MEMORY_COUNTERS_EX2>() as u32, ..Default::default() };
        let _ = GetProcessMemoryInfo(process, (&mut mem as *mut PROCESS_MEMORY_COUNTERS_EX2).cast::<PROCESS_MEMORY_COUNTERS>(), mem.cb);
        let [mut born, mut died, mut kernel, mut user] = [FILETIME::default(); 4];
        let _ = GetProcessTimes(process, &mut born, &mut died, &mut kernel, &mut user);
        (mem.PrivateWorkingSetSize as u64, ticks(kernel) + ticks(user))
    }

    /// Süreç başına (ad, bellek, işlemci süresi). Windows'un açtırmadığı sistem süreçleri atlanır.
    fn sample() -> (Instant, HashMap<u32, (String, u64, u64)>) {
        let all = all_processes();
        let own = family(std::process::id(), &all);
        let costs = all.into_iter().filter_map(|(pid, _, exe)| unsafe {
            let process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid).ok()?;
            let (memory, time) = cost_of(process);
            let _ = CloseHandle(process);
            let name = if own.contains(&pid) { "OtherScreen" } else { exe.strip_suffix(".exe").unwrap_or(&exe) };
            Some((pid, (name.to_string(), memory, time)))
        });
        (Instant::now(), costs.collect())
    }

    /// İşlemci payı iki okuma arasından çıkar; önceki okuma yoksa ya da eskiyse kısa bir ara verilip yeniden okunur.
    pub fn top_apps(total_memory: u64) -> Vec<AppUsage> {
        static LAST: Mutex<Option<(Instant, HashMap<u32, (String, u64, u64)>)>> = Mutex::new(None);
        let Ok(mut last) = LAST.lock() else { return Vec::new() };
        let (at, before) = last.take().filter(|(at, _)| at.elapsed() < Duration::from_secs(10)).unwrap_or_else(|| {
            let first = sample();
            std::thread::sleep(Duration::from_millis(400));
            first
        });
        let (now, current) = sample();
        let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as f64;
        let passed = now.duration_since(at).as_secs_f64().max(0.001) * 1e7 * cores;
        let items = current.iter().map(|(pid, (name, memory, time))| AppUsage {
            name: name.clone(),
            cpu: before.get(pid).map_or(0.0, |old| time.saturating_sub(old.2) as f64 * 100.0 / passed),
            memory: *memory,
        });
        let list = rank(items, total_memory, 8);
        *last = Some((now, current));
        list
    }

    pub fn self_usage() -> SelfUsage {
        static LAST: Mutex<Option<(Instant, u64)>> = Mutex::new(None);
        let (mut memory, mut time) = (0, 0);
        for pid in processes() {
            unsafe {
                if let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) {
                    let (m, t) = cost_of(process);
                    memory += m;
                    time += t;
                    let _ = CloseHandle(process);
                }
            }
        }
        let now = Instant::now();
        let last = LAST.lock().map(|mut l| l.replace((now, time))).unwrap_or(None);
        let cores = std::thread::available_parallelism().map_or(1, |n| n.get()) as f64;
        let cpu = last.map_or(0.0, |(at, before)| {
            let passed = now.duration_since(at).as_secs_f64().max(0.001) * 1e7 * cores;
            time.saturating_sub(before) as f64 * 100.0 / passed
        });
        SelfUsage { memory, cpu: cpu as f32 }
    }
}

#[cfg(not(windows))]
mod win {
    use super::SelfUsage;
    use tauri::WebviewWindow;

    pub fn set_enabled(_on: bool) {}
    pub fn set_low_memory(_win: &WebviewWindow, _low: bool) {}
    pub fn restart_on_crash(_win: &WebviewWindow) {}
    pub fn watch(_win: WebviewWindow) {}
    pub fn self_usage() -> SelfUsage {
        SelfUsage { memory: 0, cpu: 0.0 }
    }
    pub fn top_apps(_total_memory: u64) -> Vec<super::AppUsage> {
        Vec::new()
    }
}

pub use win::{restart_on_crash, self_usage, set_enabled, set_low_memory, top_apps, watch};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn family_skips_apps_launched_from_the_panel() {
        let p = |pid, parent, name: &str| (pid, parent, name.to_string());
        let all = [
            p(10, 1, "otherscreen.exe"),
            p(11, 10, "msedgewebview2.exe"),
            p(12, 11, "msedgewebview2.exe"),
            p(13, 10, "oyun.exe"),
            p(14, 13, "msedgewebview2.exe"),
            p(15, 2, "msedgewebview2.exe"),
        ];
        assert_eq!(family(10, &all), vec![10, 11, 12]);
    }

    #[test]
    fn rank_joins_processes_and_puts_the_heaviest_first() {
        let a = |name: &str, cpu, memory| AppUsage { name: name.into(), cpu, memory };
        let items = || [a("Discord", 0.0, 10), a("oyun", 40.0, 5), a("discord", 1.0, 20), a("kucuk", 0.0, 1)].into_iter();
        assert_eq!(rank(items(), 100, 2), vec![a("oyun", 40.0, 5), a("Discord", 1.0, 30)]);
        assert_eq!(rank(items(), 0, 9).len(), 3);
    }

    #[cfg(windows)]
    #[test]
    fn lists_real_apps() {
        let list = top_apps(16 << 30);
        assert!(!list.is_empty() && list.iter().all(|a| !a.name.is_empty() && (0.0..=101.0).contains(&a.cpu)));
        assert!(list.iter().any(|a| a.memory > 0));
    }

    #[test]
    fn only_captionless_windows_covering_the_monitor_count() {
        let screen = [0, 0, 1920, 1080];
        assert!(fills_monitor([0, 0, 1920, 1080], screen, false));
        assert!(fills_monitor([-1, -1, 1921, 1081], screen, false));
        assert!(!fills_monitor([-8, -8, 1928, 1088], screen, true));
        assert!(!fills_monitor([0, 0, 1920, 1040], screen, false));
        assert!(!fills_monitor([0, 0, 1920, 1080], [1920, 0, 3840, 1080], false));
    }
}
