//! Başka bir pencereyi SetParent kullanmadan panel alanına yerleştirme ve izleme.
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, WebviewWindow};

/// Webview istemci alanına göre CSS pikseli cinsinden hedef dikdörtgen.
#[derive(Debug, Clone, Copy, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// Fiziksel ekran pikseli cinsinden dikdörtgen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PhysRect {
    pub x: i32,
    pub y: i32,
    pub w: i32,
    pub h: i32,
}

/// Ekran sınırları (sol, üst, sağ, alt).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Bounds {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub id: String,
    pub title: String,
    pub app: String,
}

/// CSS dikdörtgenini webview iç konumu ve ölçek çarpanıyla fiziksel ekran pikseline çevirir.
pub fn css_to_physical(
    rect: Rect,
    origin_x: i32,
    origin_y: i32,
    scale: f64,
) -> Result<PhysRect, String> {
    if !rect.x.is_finite()
        || !rect.y.is_finite()
        || !rect.w.is_finite()
        || !rect.h.is_finite()
        || !scale.is_finite()
        || scale <= 0.0
    {
        return Err("Geçersiz pencere koordinatları".to_string());
    }
    if rect.w < 100.0 || rect.h < 100.0 {
        return Err("Hedef alan en az 100x100 olmalıdır".to_string());
    }
    let x = origin_x.saturating_add((rect.x * scale).round() as i32);
    let y = origin_y.saturating_add((rect.y * scale).round() as i32);
    let w = (rect.w * scale).round() as i32;
    let h = (rect.h * scale).round() as i32;
    Ok(PhysRect { x, y, w, h })
}

/// Görünmez DWM gölge kenarlarını telafi eder; görünen kenar tam hedefe oturur.
pub fn compensate_frame_margins(target: PhysRect, win_rect: Bounds, ext_rect: Bounds) -> PhysRect {
    let left_pad = (ext_rect.left - win_rect.left).max(0);
    let top_pad = (ext_rect.top - win_rect.top).max(0);
    let right_pad = (win_rect.right - ext_rect.right).max(0);
    let bottom_pad = (win_rect.bottom - ext_rect.bottom).max(0);
    PhysRect {
        x: target.x - left_pad,
        y: target.y - top_pad,
        w: target.w + left_pad + right_pad,
        h: target.h + top_pad + bottom_pad,
    }
}

/// Pencerenin beklenen konum/boyuttan izin verilen piksel eşiğinden fazla sapıp sapmadığını bildirir.
pub fn has_moved_or_resized(expected: PhysRect, actual: PhysRect, tolerance: i32) -> bool {
    (actual.x - expected.x).abs() > tolerance
        || (actual.y - expected.y).abs() > tolerance
        || (actual.w - expected.w).abs() > tolerance
        || (actual.h - expected.h).abs() > tolerance
}

/// Webview penceresinden CSS dikdörtgenini fiziksel koordinata dönüştürür.
pub fn rect_to_physical(win: &WebviewWindow, rect: Rect) -> Result<PhysRect, String> {
    let scale = win
        .scale_factor()
        .map_err(|e| format!("Ölçek çarpanı okunamadı: {e}"))?;
    let origin = win
        .inner_position()
        .map_err(|e| format!("Pencere konumu okunamadı: {e}"))?;
    css_to_physical(rect, origin.x, origin.y, scale)
}

#[cfg(windows)]
mod win {
    use super::{
        compensate_frame_margins, has_moved_or_resized, Bounds, PhysRect, WindowInfo,
    };
    use std::ffi::OsStr;
    use std::mem::size_of;
    use std::path::Path;
    use std::sync::atomic::{AtomicIsize, Ordering};
    use std::sync::{Condvar, Mutex, OnceLock};
    use std::thread;
    use std::time::{Duration, Instant};
    use tauri::{AppHandle, Emitter, WebviewWindow};
    use windows::core::{HRESULT, PWSTR};
    use windows::Win32::Foundation::{
        CloseHandle, BOOL, ERROR_ACCESS_DENIED, E_ACCESSDENIED, HWND, LPARAM, LRESULT, RECT,
        WPARAM,
    };
    use windows::Win32::Graphics::Dwm::{
        DwmGetWindowAttribute, DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS,
    };
    use windows::Win32::System::Threading::{
        GetCurrentProcessId, OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_FORMAT,
        PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows::Win32::UI::Shell::{DefSubclassProc, RemoveWindowSubclass, SetWindowSubclass};
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetWindow, GetWindowLongW, GetWindowPlacement, GetWindowRect,
        GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, IsHungAppWindow, IsIconic, IsWindow,
        IsWindowVisible, IsZoomed, SetWindowPlacement, SetWindowPos, ShowWindow, GWL_EXSTYLE,
        HWND_NOTOPMOST, HWND_TOPMOST, WS_EX_TOPMOST,
        GW_OWNER, HWND_TOP, SWP_ASYNCWINDOWPOS, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOSENDCHANGING, SWP_NOSIZE, SWP_NOZORDER, SW_HIDE, SW_RESTORE, SW_SHOWMINNOACTIVE, SW_SHOWNOACTIVATE, WINDOWPLACEMENT,
        WINDOWPOS, WM_ACTIVATE, WM_APP, WM_MOUSEACTIVATE, WM_NCDESTROY, WM_WINDOWPOSCHANGED, GetForegroundWindow, PostMessageW, GW_HWNDNEXT, WM_WINDOWPOSCHANGING, WS_EX_TOOLWINDOW,
    };

    const SUBCLASS_ID: usize = 0x5941_4E50;
    const WATCH_INTERVAL_MS: u64 = 400;
    const DRIFT_TOLERANCE_PX: i32 = 3;
    /// Yeni yerleşen uygulama kendi boyutuna dönmeye çalışabilir (açılış, farklı ekran ölçeği);
    /// bu süre içinde kayma kullanıcıdan sayılmaz, düzeltilir.
    const SETTLE: Duration = Duration::from_secs(3);
    const DISCORD_WAIT_SECS: u64 = 25;
    const DISCORD_POLL_MS: u64 = 300;

    /// Alt sınıf işlevinde kilit almadan okunabilen yerleşik pencere HWND değeri (0 = yok).
    static DOCKED_HWND: AtomicIsize = AtomicIsize::new(0);
    static PANEL_HWND: AtomicIsize = AtomicIsize::new(0);
    const WM_RAISE_DOCKED: u32 = WM_APP + 0x59;

    struct DockedEntry {
        hwnd: HWND,
        placement: WINDOWPLACEMENT,
        expected_rect: PhysRect,
        target: PhysRect,
        settle_until: Instant,
    }

    // HWND ham işaretçi içerdiği için Send uygulanır; erişim Mutex ile korunur.
    unsafe impl Send for DockedEntry {}

    struct StageInner {
        docked: Option<DockedEntry>,
        watcher_running: bool,
    }

    struct StageState {
        inner: Mutex<StageInner>,
        wake: Condvar,
    }

    fn state() -> &'static StageState {
        static STATE: OnceLock<StageState> = OnceLock::new();
        STATE.get_or_init(|| StageState {
            inner: Mutex::new(StageInner {
                docked: None,
                watcher_running: false,
            }),
            wake: Condvar::new(),
        })
    }

    /// Ana pencereye Z-sırası koruyucu alt sınıfı ekler (ana iş parçacığında çağrılmalı).
    pub fn install_subclass(win: &WebviewWindow) {
        let Ok(raw_hwnd) = win.hwnd() else {
            return;
        };
        let hwnd = HWND(raw_hwnd.0);
        PANEL_HWND.store(hwnd.0 as isize, Ordering::Release);
        unsafe {
            let _ = SetWindowSubclass(hwnd, Some(panel_subclass_proc), SUBCLASS_ID, 0);
        }
    }

    /// Başka uygulamanın penceresini etkinleştirmeden öne alır. HWND_TOP, sahibi önde değilse
    /// yok sayılır; en üst katmana alıp geri indirmek bu sınıra takılmaz.
    unsafe fn bring_forward(hwnd: HWND) {
        if (GetWindowLongW(hwnd, GWL_EXSTYLE) as u32) & WS_EX_TOPMOST.0 != 0 {
            return;
        }
        let hung = IsHungAppWindow(hwnd).as_bool();
        let wait = if hung { SWP_ASYNCWINDOWPOS } else { SWP_NOSENDCHANGING };
        let flags = SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | wait;
        for after in [HWND_TOPMOST, HWND_NOTOPMOST] {
            let _ = SetWindowPos(hwnd, after, 0, 0, 0, 0, flags);
        }
    }

    /// Kullanıcı panelle çalışırken panel yerleşik pencereyi örtmüşse pencereyi öne alır.
    unsafe fn raise_if_covered(panel: HWND) {
        let docked = HWND(DOCKED_HWND.load(Ordering::Acquire) as *mut _);
        if docked.0.is_null() || GetForegroundWindow() != panel {
            return;
        }
        let mut below = GetWindow(panel, GW_HWNDNEXT);
        while let Ok(hwnd) = below {
            if hwnd == docked {
                bring_forward(docked);
                return;
            }
            below = GetWindow(hwnd, GW_HWNDNEXT);
        }
    }

    unsafe extern "system" fn panel_subclass_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        uid: usize,
        _ref_data: usize,
    ) -> LRESULT {
        match msg {
            WM_WINDOWPOSCHANGING => {
                let docked_raw = DOCKED_HWND.load(Ordering::Acquire);
                if docked_raw != 0 && lparam.0 != 0 {
                    let wp = &mut *(lparam.0 as *mut WINDOWPOS);
                    let z_order_changing = (wp.flags & SWP_NOZORDER).0 == 0;
                    if z_order_changing && wp.hwndInsertAfter == HWND_TOP {
                        let docked_hwnd = HWND(docked_raw as *mut _);
                        if IsWindow(docked_hwnd).as_bool() {
                            // Eşzamanlı olmalı: panel, öne gelmiş pencerenin hemen altına girer.
                            bring_forward(docked_hwnd);
                            wp.hwndInsertAfter = docked_hwnd;
                        }
                    }
                }
            }
            // Fareyle etkinleşmede Windows sırayı bu iletilerden sonra değiştirir; iş kuyruğa atılır.
            WM_ACTIVATE | WM_MOUSEACTIVATE | WM_WINDOWPOSCHANGED => {
                if DOCKED_HWND.load(Ordering::Acquire) != 0 {
                    let _ = PostMessageW(hwnd, WM_RAISE_DOCKED, WPARAM(0), LPARAM(0));
                }
            }
            WM_RAISE_DOCKED => {
                raise_if_covered(hwnd);
                return LRESULT(0);
            }
            WM_NCDESTROY => {
                let _ = RemoveWindowSubclass(hwnd, Some(panel_subclass_proc), uid);
            }
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    fn is_cloaked(hwnd: HWND) -> bool {
        let mut cloaked: u32 = 0;
        let ok = unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_CLOAKED,
                (&mut cloaked as *mut u32).cast(),
                size_of::<u32>() as u32,
            )
            .is_ok()
        };
        ok && cloaked != 0
    }

    pub fn read_window_title(hwnd: HWND) -> Option<String> {
        let len = unsafe { GetWindowTextLengthW(hwnd) };
        if len <= 0 {
            return None;
        }
        let mut buf = vec![0u16; (len as usize) + 1];
        let copied = unsafe { GetWindowTextW(hwnd, &mut buf) };
        if copied <= 0 {
            return None;
        }
        let title = String::from_utf16_lossy(&buf[..copied as usize])
            .trim()
            .to_string();
        if title.is_empty() {
            None
        } else {
            Some(title)
        }
    }

    pub fn read_process_app_name(pid: u32) -> String {
        unsafe {
            let Ok(handle) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
                return String::new();
            };
            let mut buf = [0u16; 1024];
            let mut size = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(
                handle,
                PROCESS_NAME_FORMAT(0),
                PWSTR(buf.as_mut_ptr()),
                &mut size,
            )
            .is_ok();
            let _ = CloseHandle(handle);
            if !ok || size == 0 {
                return String::new();
            }
            let full = String::from_utf16_lossy(&buf[..size as usize]);
            Path::new(&full)
                .file_stem()
                .and_then(OsStr::to_str)
                .unwrap_or("")
                .to_string()
        }
    }

    fn read_window_bounds(hwnd: HWND) -> Option<Bounds> {
        let mut r = RECT::default();
        unsafe { GetWindowRect(hwnd, &mut r).ok()? };
        Some(Bounds {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
        })
    }

    fn read_extended_bounds(hwnd: HWND) -> Option<Bounds> {
        let mut r = RECT::default();
        unsafe {
            DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                (&mut r as *mut RECT).cast(),
                size_of::<RECT>() as u32,
            )
            .ok()?;
        }
        Some(Bounds {
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
        })
    }

    fn bounds_to_phys(b: Bounds) -> PhysRect {
        PhysRect {
            x: b.left,
            y: b.top,
            w: b.right - b.left,
            h: b.bottom - b.top,
        }
    }

    fn is_access_denied(err: &windows::core::Error) -> bool {
        let code = err.code();
        code == E_ACCESSDENIED || code == HRESULT::from_win32(ERROR_ACCESS_DENIED.0)
    }

    fn map_win_err(err: windows::core::Error, fallback: &str) -> String {
        if is_access_denied(&err) {
            "Bu pencere yönetici olarak çalışıyor".to_string()
        } else {
            format!("{fallback}: {err}")
        }
    }

    struct EnumCtx {
        self_pid: u32,
        list: Vec<WindowInfo>,
    }

    unsafe extern "system" fn enum_windows_cb(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let ctx = &mut *(lparam.0 as *mut EnumCtx);

        if !IsWindowVisible(hwnd).as_bool() {
            return BOOL(1);
        }
        // Sahipsiz üst pencereler.
        if let Ok(owner) = GetWindow(hwnd, GW_OWNER) {
            if !owner.0.is_null() {
                return BOOL(1);
            }
        }
        let ex_style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
        if (ex_style & WS_EX_TOOLWINDOW.0) != 0 {
            return BOOL(1);
        }
        if is_cloaked(hwnd) {
            return BOOL(1);
        }
        let Some(title) = read_window_title(hwnd) else {
            return BOOL(1);
        };
        let mut pid: u32 = 0;
        let _ = GetWindowThreadProcessId(hwnd, Some(&mut pid));
        if pid == 0 || pid == ctx.self_pid {
            return BOOL(1);
        }
        let app = read_process_app_name(pid);
        ctx.list.push(WindowInfo {
            id: (hwnd.0 as isize).to_string(),
            title,
            app,
        });
        BOOL(1)
    }

    pub fn list_windows() -> Result<Vec<WindowInfo>, String> {
        let mut ctx = EnumCtx {
            self_pid: unsafe { GetCurrentProcessId() },
            list: Vec::new(),
        };
        unsafe {
            EnumWindows(
                Some(enum_windows_cb),
                LPARAM((&mut ctx as *mut EnumCtx) as isize),
            )
            .map_err(|e| format!("Pencereler listelenemedi: {e}"))?;
        }
        Ok(ctx.list)
    }

    fn apply_dock_position(hwnd: HWND, target: PhysRect) -> Result<PhysRect, String> {
        let adjusted = match (read_window_bounds(hwnd), read_extended_bounds(hwnd)) {
            (Some(win_r), Some(ext_r)) => compensate_frame_margins(target, win_r, ext_r),
            _ => target,
        };
        unsafe {
            SetWindowPos(
                hwnd,
                HWND_TOP,
                adjusted.x,
                adjusted.y,
                adjusted.w,
                adjusted.h,
                SWP_NOSENDCHANGING | SWP_NOACTIVATE | SWP_FRAMECHANGED,
            )
            .map_err(|e| map_win_err(e, "Pencere yerleştirilemedi"))?;
            bring_forward(hwnd);
        }
        // DWM/pencere kısıtlarıyla yerleşen gerçek dikdörtgeni bekleme referansı olarak al.
        let expected = read_window_bounds(hwnd)
            .map(bounds_to_phys)
            .unwrap_or(adjusted);
        Ok(expected)
    }

    fn ensure_watcher_started(app: AppHandle, guard: &mut StageInner) {
        if guard.watcher_running {
            return;
        }
        guard.watcher_running = true;
        let spawned = thread::Builder::new()
            .name("otherscreen-stage-watch".to_string())
            .spawn(move || watch_loop(app));
        if spawned.is_err() {
            guard.watcher_running = false;
        }
    }

    fn watch_loop(app: AppHandle) {
        let st = state();
        loop {
            let mut guard = match st.inner.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            if guard.docked.is_none() {
                guard.watcher_running = false;
                return;
            }
            let (new_guard, _) = match st
                .wake
                .wait_timeout(guard, Duration::from_millis(WATCH_INTERVAL_MS))
            {
                Ok(res) => res,
                Err(_) => return,
            };
            guard = new_guard;

            let Some(ref mut entry) = guard.docked else {
                guard.watcher_running = false;
                return;
            };

            let hwnd = entry.hwnd;
            let expected = entry.expected_rect;

            let gone_or_hidden = unsafe {
                !IsWindow(hwnd).as_bool()
                    || !IsWindowVisible(hwnd).as_bool()
                    || IsIconic(hwnd).as_bool()
            };

            let drifted = if gone_or_hidden {
                false
            } else {
                match read_window_bounds(hwnd) {
                    Some(bounds) => {
                        has_moved_or_resized(expected, bounds_to_phys(bounds), DRIFT_TOLERANCE_PX)
                    }
                    None => true,
                }
            };

            if !gone_or_hidden {
                unsafe { raise_if_covered(HWND(PANEL_HWND.load(Ordering::Acquire) as *mut _)) };
            }
            if !gone_or_hidden && Instant::now() < entry.settle_until {
                let off = read_extended_bounds(hwnd)
                    .is_some_and(|b| has_moved_or_resized(entry.target, bounds_to_phys(b), 1));
                if drifted || off {
                    if let Ok(rect) = apply_dock_position(hwnd, entry.target) {
                        entry.expected_rect = rect;
                    }
                }
                continue;
            }

            if gone_or_hidden || drifted {
                // Oynatılan pencere kullanıcının bıraktığı yerde kalır; küçültülen ya da
                // gizlenen pencere ise yeniden açılınca eski yerinde açılsın.
                if let Some(mut entry) = guard.docked.take() {
                    if gone_or_hidden {
                        let visible = unsafe { IsWindowVisible(hwnd).as_bool() };
                        let show = if visible { SW_SHOWMINNOACTIVE } else { SW_HIDE };
                        entry.placement.showCmd = show.0 as u32;
                        restore_entry(entry);
                    }
                }
                DOCKED_HWND.store(0, Ordering::Release);
                guard.watcher_running = false;
                drop(guard);
                let _ = app.emit("otherscreen://undocked", ());
                return;
            }
        }
    }

    fn restore_entry(entry: DockedEntry) {
        unsafe {
            if IsWindow(entry.hwnd).as_bool() {
                let _ = SetWindowPlacement(entry.hwnd, &entry.placement);
            }
        }
    }

    pub fn dock_window(id: &str, target: PhysRect, app: &AppHandle) -> Result<WindowInfo, String> {
        let windows = list_windows()?;
        let info = windows
            .into_iter()
            .find(|w| w.id == id)
            .ok_or_else(|| "Pencere bulunamadı veya yerleştirilemez".to_string())?;

        let raw = info
            .id
            .parse::<isize>()
            .map_err(|_| "Geçersiz pencere kimliği".to_string())?;
        let hwnd = HWND(raw as *mut _);

        let st = state();
        let mut guard = st
            .inner
            .lock()
            .map_err(|_| "Yerleştirme durumu kilitlenemedi".to_string())?;

        // Aynı pencere zaten yerleşikse yalnız yeni alana taşı; orijinal konumu koru.
        if let Some(ref mut existing) = guard.docked {
            if existing.hwnd == hwnd {
                let expected = apply_dock_position(hwnd, target)?;
                existing.expected_rect = expected;
                existing.target = target;
                existing.settle_until = Instant::now() + SETTLE;
                ensure_watcher_started(app.clone(), &mut guard);
                return Ok(info);
            }
        }

        // Başka pencere yerleşikse önce onu geri yükleyip bırak.
        if let Some(prev) = guard.docked.take() {
            DOCKED_HWND.store(0, Ordering::Release);
            restore_entry(prev);
        }

        let mut placement = WINDOWPLACEMENT {
            length: size_of::<WINDOWPLACEMENT>() as u32,
            ..Default::default()
        };
        unsafe {
            GetWindowPlacement(hwnd, &mut placement)
                .map_err(|e| map_win_err(e, "Pencere konumu okunamadı"))?;

            if IsIconic(hwnd).as_bool() || IsZoomed(hwnd).as_bool() {
                let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                if IsIconic(hwnd).as_bool() || IsZoomed(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }
            }
        }

        let expected = apply_dock_position(hwnd, target)?;
        guard.docked = Some(DockedEntry {
            hwnd,
            placement,
            expected_rect: expected,
            target,
            settle_until: Instant::now() + SETTLE,
        });
        DOCKED_HWND.store(hwnd.0 as isize, Ordering::Release);
        ensure_watcher_started(app.clone(), &mut guard);
        st.wake.notify_all();
        Ok(info)
    }

    pub fn move_docked(target: PhysRect) -> Result<(), String> {
        let st = state();
        let mut guard = st
            .inner
            .lock()
            .map_err(|_| "Yerleştirme durumu kilitlenemedi".to_string())?;
        let Some(ref mut entry) = guard.docked else {
            return Ok(());
        };
        let expected = apply_dock_position(entry.hwnd, target)?;
        entry.expected_rect = expected;
        entry.target = target;
        Ok(())
    }

    pub fn release_docked(app: Option<&AppHandle>, emit_event: bool) -> Result<(), String> {
        let st = state();
        let removed = {
            let mut guard = st
                .inner
                .lock()
                .map_err(|_| "Yerleştirme durumu kilitlenemedi".to_string())?;
            let prev = guard.docked.take();
            if prev.is_some() {
                DOCKED_HWND.store(0, Ordering::Release);
                st.wake.notify_all();
            }
            prev
        };
        if let Some(entry) = removed {
            restore_entry(entry);
            if emit_event {
                if let Some(handle) = app {
                    let _ = handle.emit("otherscreen://undocked", ());
                }
            }
        }
        Ok(())
    }

    fn find_discord_window() -> Result<Option<WindowInfo>, String> {
        let windows = list_windows()?;
        for w in windows {
            let app_low = w.app.to_ascii_lowercase();
            if !matches!(
                app_low.as_str(),
                "discord" | "discordptb" | "discordcanary"
            ) {
                continue;
            }
            if w.title.eq_ignore_ascii_case("Discord Updater") {
                continue;
            }
            let Ok(raw) = w.id.parse::<isize>() else {
                continue;
            };
            // Pencere sınıfına bakılmaz: Discord'un sürümleri farklı sınıflar kullanıyor.
            // Açılıştaki küçük yükleme penceresi eniyle ayrılır.
            let hwnd = HWND(raw as *mut _);
            let minimized = unsafe { IsIconic(hwnd).as_bool() };
            let wide = read_window_bounds(hwnd).is_some_and(|b| b.right - b.left >= 500);
            if minimized || wide {
                return Ok(Some(w));
            }
        }
        Ok(None)
    }

    pub fn dock_discord_blocking(target: PhysRect, app: &AppHandle) -> Result<WindowInfo, String> {
        if let Some(win) = find_discord_window()? {
            return dock_window(&win.id, target, app);
        }

        crate::media::open_discord_app()?;
        let deadline = Instant::now() + Duration::from_secs(DISCORD_WAIT_SECS);
        while Instant::now() < deadline {
            thread::sleep(Duration::from_millis(DISCORD_POLL_MS));
            if let Some(win) = find_discord_window()? {
                return dock_window(&win.id, target, app);
            }
        }
        Err("Discord penceresi bulunamadı (zaman aşımı)".to_string())
    }
}

#[cfg(not(windows))]
mod win {
    use super::{PhysRect, WindowInfo};
    use tauri::{AppHandle, WebviewWindow};

    const ONLY: &str = "Yalnız Windows desteklenir";

    pub fn install_subclass(_win: &WebviewWindow) {}
    pub fn list_windows() -> Result<Vec<WindowInfo>, String> {
        Err(ONLY.to_string())
    }
    pub fn dock_window(_id: &str, _target: PhysRect, _app: &AppHandle) -> Result<WindowInfo, String> {
        Err(ONLY.to_string())
    }
    pub fn move_docked(_target: PhysRect) -> Result<(), String> {
        Ok(())
    }
    pub fn release_docked(_app: Option<&AppHandle>, _emit_event: bool) -> Result<(), String> {
        Ok(())
    }
    pub fn dock_discord_blocking(_target: PhysRect, _app: &AppHandle) -> Result<WindowInfo, String> {
        Err(ONLY.to_string())
    }
}

#[cfg(windows)]
pub use win::{read_process_app_name, read_window_title};
pub use win::{
    dock_discord_blocking, dock_window, install_subclass, list_windows, move_docked, release_docked,
};

/// Panel gizlendiğinde yerleşik pencereyi geri yükler ve undocked olayını yayınlar.
pub fn release_on_hide(app: &AppHandle) {
    let _ = release_docked(Some(app), true);
}

/// Uygulama çıkışında yerleşik pencereyi geri yükler.
pub fn release_on_exit() {
    let _ = release_docked(None, false);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn css_to_physical_scales_and_validates() {
        let r = css_to_physical(
            Rect {
                x: 10.0,
                y: 20.0,
                w: 300.0,
                h: 200.0,
            },
            1920,
            0,
            1.5,
        )
        .expect("geçerli dikdörtgen");
        assert_eq!(
            r,
            PhysRect {
                x: 1935,
                y: 30,
                w: 450,
                h: 300,
            }
        );

        // 100'den küçük boyut reddedilir.
        assert!(css_to_physical(
            Rect {
                x: 0.0,
                y: 0.0,
                w: 99.9,
                h: 200.0,
            },
            0,
            0,
            1.0
        )
        .is_err());

        // Sonlu olmayan değer reddedilir.
        assert!(css_to_physical(
            Rect {
                x: f64::NAN,
                y: 0.0,
                w: 200.0,
                h: 200.0,
            },
            0,
            0,
            1.0
        )
        .is_err());
        assert!(css_to_physical(
            Rect {
                x: 0.0,
                y: 0.0,
                w: f64::INFINITY,
                h: 200.0,
            },
            0,
            0,
            1.0
        )
        .is_err());
    }

    #[test]
    fn frame_margin_compensation_aligns_visible_edges() {
        let target = PhysRect {
            x: 100,
            y: 50,
            w: 400,
            h: 600,
        };
        let win_rect = Bounds {
            left: 93,
            top: 50,
            right: 507,
            bottom: 657,
        };
        let ext_rect = Bounds {
            left: 100,
            top: 50,
            right: 500,
            bottom: 650,
        };
        let compensated = compensate_frame_margins(target, win_rect, ext_rect);
        assert_eq!(
            compensated,
            PhysRect {
                x: 93,
                y: 50,
                w: 414,
                h: 607,
            }
        );
    }

    #[test]
    fn detects_drift_beyond_tolerance() {
        let expected = PhysRect {
            x: 100,
            y: 100,
            w: 500,
            h: 400,
        };
        assert!(!has_moved_or_resized(
            expected,
            PhysRect {
                x: 103,
                y: 97,
                w: 500,
                h: 402,
            },
            3
        ));
        assert!(has_moved_or_resized(
            expected,
            PhysRect {
                x: 104,
                y: 100,
                w: 500,
                h: 400,
            },
            3
        ));
        assert!(has_moved_or_resized(
            expected,
            PhysRect {
                x: 100,
                y: 100,
                w: 500,
                h: 405,
            },
            3
        ));
    }
}
