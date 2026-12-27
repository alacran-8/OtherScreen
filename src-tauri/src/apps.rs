//! Başlat menüsündeki uygulamalar: liste, simge ve açma. Kaynak Windows'un `shell:AppsFolder` klasörüdür.
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AppInfo {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct AppIcon {
    pub size: u32,
    /// base64 RGBA pikseller
    pub pixels: String,
}

/// Kimlik yalnız AppsFolder'ın doğrudan bir öğesi olabilir; yol gezinmesi ve denetim karakteri reddedilir.
fn is_safe_id(id: &str) -> bool {
    !id.is_empty()
        && id.len() <= 512
        && !id.contains("..")
        && !id.chars().any(|c| c.is_control() || matches!(c, '"' | '/' | '*' | '?' | '<' | '>' | '|'))
}

/// GDI önceden çarpılmış BGRA verir, tuval düz RGBA ister.
fn bgra_to_rgba(pixels: &mut [u8]) {
    for p in pixels.chunks_exact_mut(4) {
        p.swap(0, 2);
        let a = p[3] as u32;
        if a > 0 && a < 255 {
            for c in &mut p[..3] {
                *c = (*c as u32 * 255 / a).min(255) as u8;
            }
        }
    }
}

/// Sorguyu doğrular ve Google arama adresi için UTF-8 yüzde kodlaması yapar.
pub fn build_search_url(query: &str) -> Result<String, String> {
    let trimmed = query.trim();
    let char_len = trimmed.chars().count();
    if char_len == 0 || char_len > 200 {
        return Err("Arama metni 1 ile 200 karakter arasında olmalıdır".to_string());
    }
    let mut out = String::from("https://www.google.com/search?q=");
    for &b in trimmed.as_bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            use std::fmt::Write;
            let _ = write!(out, "%{b:02X}");
        }
    }
    Ok(out)
}

#[cfg(windows)]
mod win {
    use super::{bgra_to_rgba, is_safe_id, AppIcon, AppInfo};
    use base64::Engine;
    use windows::core::{w, Interface, HSTRING};
    use windows::Win32::Foundation::SIZE;
    use windows::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, ReleaseDC, BITMAPINFO, BITMAPINFOHEADER, DIB_RGB_COLORS,
    };
    use windows::Win32::System::Com::{
        CoInitializeEx, CoTaskMemFree, CoUninitialize, COINIT_APARTMENTTHREADED,
    };
    use windows::Win32::UI::Shell::{
        BHID_EnumItems, IEnumShellItems, IShellItem, IShellItemImageFactory,
        SHCreateItemFromParsingName, ShellExecuteW, SIGDN, SIGDN_NORMALDISPLAY,
        SIGDN_PARENTRELATIVEPARSING, SIIGBF_ICONONLY,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    const ICON_SIZE: i32 = 64;

    struct Com(bool);
    impl Com {
        fn new() -> Self {
            Self(unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok() })
        }
    }
    impl Drop for Com {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn name_of(item: &IShellItem, kind: SIGDN) -> Option<String> {
        unsafe {
            let raw = item.GetDisplayName(kind).ok()?;
            let text = raw.to_string().ok();
            CoTaskMemFree(Some(raw.0 as *const _));
            text
        }
    }

    fn find(id: &str) -> Result<(IShellItem, HSTRING), String> {
        if !is_safe_id(id) {
            return Err("Geçersiz uygulama kimliği".into());
        }
        let path = HSTRING::from(format!("shell:AppsFolder\\{id}"));
        let item: IShellItem = unsafe { SHCreateItemFromParsingName(&path, None) }
            .map_err(|_| "Uygulama bulunamadı".to_string())?;
        Ok((item, path))
    }

    pub fn list() -> Result<Vec<AppInfo>, String> {
        let _com = Com::new();
        let read = || -> windows::core::Result<Vec<AppInfo>> {
            let mut apps = Vec::new();
            unsafe {
                let folder: IShellItem =
                    SHCreateItemFromParsingName(w!("shell:AppsFolder"), None)?;
                let items: IEnumShellItems = folder.BindToHandler(None, &BHID_EnumItems)?;
                loop {
                    let mut next = [None];
                    items.Next(&mut next, None)?;
                    let [Some(item)] = next else { break };
                    if let (Some(id), Some(name)) = (
                        name_of(&item, SIGDN_PARENTRELATIVEPARSING),
                        name_of(&item, SIGDN_NORMALDISPLAY),
                    ) {
                        // Başlat menüsündeki web kısayolları uygulama değildir.
                        if is_safe_id(&id) && !id.contains("://") {
                            apps.push(AppInfo { id, name });
                        }
                    }
                }
            }
            Ok(apps)
        };
        let mut apps = read().map_err(|e| e.to_string())?;
        apps.sort_by_key(|a| a.name.to_lowercase());
        Ok(apps)
    }

    pub fn icon(id: &str) -> Result<AppIcon, String> {
        let _com = Com::new();
        let (item, _) = find(id)?;
        let factory: IShellItemImageFactory = item.cast().map_err(|e| e.to_string())?;
        let mut pixels = vec![0u8; (ICON_SIZE * ICON_SIZE * 4) as usize];
        let mut info = BITMAPINFO {
            bmiHeader: BITMAPINFOHEADER {
                biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                biWidth: ICON_SIZE,
                biHeight: -ICON_SIZE,
                biPlanes: 1,
                biBitCount: 32,
                ..Default::default()
            },
            ..Default::default()
        };
        let rows = unsafe {
            let size = SIZE { cx: ICON_SIZE, cy: ICON_SIZE };
            let bitmap = factory
                .GetImage(size, SIIGBF_ICONONLY)
                .map_err(|e| e.to_string())?;
            let dc = GetDC(None);
            let rows = GetDIBits(
                dc,
                bitmap,
                0,
                ICON_SIZE as u32,
                Some(pixels.as_mut_ptr().cast()),
                &mut info,
                DIB_RGB_COLORS,
            );
            ReleaseDC(None, dc);
            let _ = DeleteObject(bitmap);
            rows
        };
        if rows == 0 {
            return Err("Simge okunamadı".into());
        }
        bgra_to_rgba(&mut pixels);
        Ok(AppIcon {
            size: ICON_SIZE as u32,
            pixels: base64::engine::general_purpose::STANDARD.encode(&pixels),
        })
    }

    pub fn launch(id: &str) -> Result<(), String> {
        let _com = Com::new();
        let (_, path) = find(id)?;
        let result = unsafe { ShellExecuteW(None, w!("open"), &path, None, None, SW_SHOWNORMAL) };
        if result.0 as isize > 32 {
            Ok(())
        } else {
            Err("Uygulama açılamadı".into())
        }
    }

    pub fn open_search(query: &str) -> Result<(), String> {
        let url = super::build_search_url(query)?;
        let wide = HSTRING::from(url);
        let result = unsafe { ShellExecuteW(None, w!("open"), &wide, None, None, SW_SHOWNORMAL) };
        if result.0 as isize > 32 {
            Ok(())
        } else {
            Err("Arama tarayıcıda açılamadı".into())
        }
    }
}

#[cfg(windows)]
pub use win::{icon, launch, list, open_search};

#[cfg(not(windows))]
mod other {
    use super::{AppIcon, AppInfo};
    const ONLY: &str = "Yalnız Windows desteklenir";
    pub fn list() -> Result<Vec<AppInfo>, String> {
        Err(ONLY.into())
    }
    pub fn icon(_: &str) -> Result<AppIcon, String> {
        Err(ONLY.into())
    }
    pub fn launch(_: &str) -> Result<(), String> {
        Err(ONLY.into())
    }
    pub fn open_search(_: &str) -> Result<(), String> {
        Err(ONLY.into())
    }
}
#[cfg(not(windows))]
pub use other::{icon, launch, list, open_search};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_unsafe_ids() {
        assert!(is_safe_id("Microsoft.WindowsCalculator_8wekyb3d8bbwe!App"));
        assert!(is_safe_id("{6D809377-6AF0-444B-8957-A3773F02200E}\\App\\app.exe"));
        for bad in ["", "..\\x", "a/../b", "x\" y", "a\0b", "http://a"] {
            assert!(!is_safe_id(bad), "{bad}");
        }
    }

    #[test]
    fn converts_premultiplied_pixels() {
        let mut p = [10, 20, 30, 255, 0, 64, 128, 128, 0, 0, 0, 0];
        bgra_to_rgba(&mut p);
        assert_eq!(p, [30, 20, 10, 255, 255, 127, 0, 128, 0, 0, 0, 0]);
    }

    #[test]
    fn encodes_search_query_safely() {
        assert_eq!(
            build_search_url("  rust tauri  "),
            Ok("https://www.google.com/search?q=rust%20tauri".to_string())
        );
        assert_eq!(
            build_search_url("şeker&çay?a=1#x"),
            Ok("https://www.google.com/search?q=%C5%9Feker%26%C3%A7ay%3Fa%3D1%23x".to_string())
        );
        assert!(build_search_url("   ").is_err());
        assert!(build_search_url(&"a".repeat(201)).is_err());
        assert!(build_search_url(&"ö".repeat(200)).is_ok());
    }

    #[cfg(windows)]
    #[test]
    fn lists_apps_and_reads_an_icon() {
        let apps = list().unwrap();
        assert!(!apps.is_empty());
        assert!(apps.iter().take(10).any(|a| icon(&a.id).is_ok()));
        assert!(launch("yok-boyle-bir-uygulama").is_err());
    }
}
