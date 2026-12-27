//! Ctrl+Alt+F7: paneli oyundan çıkmadan gösterir ya da gizler.
use tauri::{AppHandle, WebviewWindow};

#[cfg(windows)]
mod win {
    use super::{AppHandle, WebviewWindow};
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Input::KeyboardAndMouse::{RegisterHotKey, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, VK_F7};
    use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, ShowWindow, MSG, SW_SHOWNOACTIVATE, WM_HOTKEY};

    pub fn listen(app: AppHandle, action: fn(&AppHandle)) {
        std::thread::spawn(move || unsafe {
            // Kısayolu başka bir uygulama almışsa sessizce vazgeçilir.
            if RegisterHotKey(None, 1, MOD_CONTROL | MOD_ALT | MOD_NOREPEAT, u32::from(VK_F7.0)).is_err() {
                return;
            }
            let mut msg = MSG::default();
            while GetMessageW(&mut msg, None, 0, 0).as_bool() {
                if msg.message == WM_HOTKEY {
                    let handle = app.clone();
                    let _ = app.run_on_main_thread(move || action(&handle));
                }
            }
        });
    }

    pub fn show_without_focus(win: &WebviewWindow) {
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let _ = ShowWindow(HWND(hwnd.0), SW_SHOWNOACTIVATE);
            }
        }
        // Pencere zaten görünür olduğundan odak değişmez; Tauri'nin görünürlük kaydı güncellenir.
        let _ = win.show();
    }
}

#[cfg(not(windows))]
mod win {
    use super::{AppHandle, WebviewWindow};
    pub fn listen(_app: AppHandle, _action: fn(&AppHandle)) {}
    pub fn show_without_focus(win: &WebviewWindow) {
        let _ = win.show();
    }
}

pub use win::{listen, show_without_focus};
