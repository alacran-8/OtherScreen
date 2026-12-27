//! Sistem ses düzeyi ve hoparlör/mikrofon sessize alma denetimi (IAudioEndpointVolume).
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VolumeState {
    /// Ses çıkış aygıtı yoksa null.
    pub level: Option<f32>,
    pub muted: bool,
    pub mic_muted: Option<bool>,
}

/// Bir uygulamanın ses karıştırıcısındaki durumu; aynı adlı süreçler tek satırdır.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AppVolume {
    pub name: String,
    pub level: f32,
    pub muted: bool,
    /// Şu an ses çıkarıyor.
    pub active: bool,
}

/// Aynı adlı oturumları birleştirir: en yüksek düzey, hepsi sessizse sessiz. Ses çıkaranlar üstte.
fn merge_apps(sessions: impl IntoIterator<Item = AppVolume>) -> Vec<AppVolume> {
    let mut apps: Vec<AppVolume> = Vec::new();
    for s in sessions {
        match apps.iter_mut().find(|a| a.name.eq_ignore_ascii_case(&s.name)) {
            Some(app) => {
                app.level = app.level.max(s.level);
                app.muted &= s.muted;
                app.active |= s.active;
            }
            None => apps.push(s),
        }
    }
    apps.sort_by_key(|a| (!a.active, a.name.to_lowercase()));
    apps
}

/// Ses düzeyi girdisini doğrular ve 0.0..=1.0 aralığına sıkıştırır.
pub fn normalize_volume_level(level: f32) -> Result<f32, String> {
    if !level.is_finite() {
        return Err("Geçersiz ses düzeyi".to_string());
    }
    Ok(level.clamp(0.0, 1.0))
}

#[cfg(windows)]
mod win {
    use super::{merge_apps, normalize_volume_level, AppVolume, VolumeState};
    use crate::stage::read_process_app_name;
    use windows::core::Interface;
    use windows::Win32::Foundation::S_OK;
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eCapture, eCommunications, eMultimedia, eRender, AudioSessionStateActive,
        AudioSessionStateExpired, EDataFlow, ERole, IAudioSessionControl2, IAudioSessionManager2,
        IMMDevice, IMMDeviceEnumerator, ISimpleAudioVolume, MMDeviceEnumerator,
        DEVICE_STATE_ACTIVE,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    struct ComMta(bool);
    impl ComMta {
        fn new() -> Self {
            Self(unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).is_ok() })
        }
    }
    impl Drop for ComMta {
        fn drop(&mut self) {
            if self.0 {
                unsafe { CoUninitialize() };
            }
        }
    }

    fn open_endpoint_volume(
        flow: EDataFlow,
        role: ERole,
    ) -> windows::core::Result<IAudioEndpointVolume> {
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            devices
                .GetDefaultAudioEndpoint(flow, role)?
                .Activate(CLSCTX_ALL, None)
        }
    }

    pub fn get_volume_blocking() -> Result<VolumeState, String> {
        let _com = ComMta::new();
        let speaker = open_endpoint_volume(eRender, eMultimedia).ok();
        let level = speaker
            .as_ref()
            .and_then(|s| unsafe { s.GetMasterVolumeLevelScalar() }.ok())
            .map(|l| l.clamp(0.0, 1.0));
        let muted = speaker
            .and_then(|s| unsafe { s.GetMute() }.ok())
            .is_some_and(|m| m.as_bool());

        // Mikrofon yoksa null (None) döner.
        let mic_muted = open_endpoint_volume(eCapture, eCommunications)
            .ok()
            .and_then(|mic| unsafe { mic.GetMute() }.ok())
            .map(|b| b.as_bool());

        Ok(VolumeState {
            level,
            muted,
            mic_muted,
        })
    }

    pub fn set_volume_blocking(level: f32) -> Result<(), String> {
        let clamped = normalize_volume_level(level)?;
        let _com = ComMta::new();
        let speaker = open_endpoint_volume(eRender, eMultimedia)
            .map_err(|e| format!("Ses çıkış aygıtı açılamadı: {e}"))?;
        unsafe {
            speaker
                .SetMasterVolumeLevelScalar(clamped, std::ptr::null())
                .map_err(|e| format!("Ses düzeyi ayarlanamadı: {e}"))?;
            if clamped > 0.0 {
                let _ = speaker.SetMute(false, std::ptr::null());
            }
        }
        Ok(())
    }

    /// Bir aygıtın oturumlarını `out` içine ekler: (uygulama adı, ses çıkarıyor mu, denetim).
    unsafe fn read_sessions(
        device: &IMMDevice,
        out: &mut Vec<(String, bool, ISimpleAudioVolume)>,
    ) -> windows::core::Result<()> {
        let manager: IAudioSessionManager2 = device.Activate(CLSCTX_ALL, None)?;
        let list = manager.GetSessionEnumerator()?;
        for i in 0..list.GetCount()? {
            let Ok(control) = list
                .GetSession(i)
                .and_then(|c| c.cast::<IAudioSessionControl2>())
            else {
                continue;
            };
            let state = control.GetState()?;
            if state == AudioSessionStateExpired || control.IsSystemSoundsSession() == S_OK {
                continue;
            }
            let pid = control.GetProcessId().unwrap_or(0);
            if pid == 0 || pid == std::process::id() {
                continue;
            }
            let name = read_process_app_name(pid);
            if !name.is_empty() {
                out.push((name, state == AudioSessionStateActive, control.cast()?));
            }
        }
        Ok(())
    }

    /// Bütün çıkış aygıtlarındaki oturumlar; Discord gibi uygulamalar ayrı aygıt kullanabilir.
    fn app_sessions() -> Result<Vec<(String, bool, ISimpleAudioVolume)>, String> {
        let mut out = Vec::new();
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                    .map_err(|e| format!("Ses aygıtları okunamadı: {e}"))?;
            let list = devices
                .EnumAudioEndpoints(eRender, DEVICE_STATE_ACTIVE)
                .map_err(|e| format!("Ses aygıtları okunamadı: {e}"))?;
            for i in 0..list.GetCount().unwrap_or(0) {
                if let Ok(device) = list.Item(i) {
                    // Bir aygıt okunamazsa öbürleri yine listelenir.
                    let _ = read_sessions(&device, &mut out);
                }
            }
        }
        Ok(out)
    }

    pub fn get_app_volumes_blocking() -> Result<Vec<AppVolume>, String> {
        let _com = ComMta::new();
        let sessions = app_sessions()?;
        Ok(merge_apps(sessions.iter().filter_map(
            |(name, active, volume)| unsafe {
                Some(AppVolume {
                    name: name.clone(),
                    level: volume.GetMasterVolume().ok()?.clamp(0.0, 1.0),
                    muted: volume.GetMute().ok()?.as_bool(),
                    active: *active,
                })
            },
        )))
    }

    pub fn set_app_volume_blocking(name: &str, level: f32, muted: bool) -> Result<(), String> {
        let level = normalize_volume_level(level)?;
        let _com = ComMta::new();
        let sessions = app_sessions()?;
        let mut found = false;
        for (_, _, volume) in sessions
            .iter()
            .filter(|(app, ..)| app.eq_ignore_ascii_case(name))
        {
            found = true;
            unsafe {
                volume
                    .SetMasterVolume(level, std::ptr::null())
                    .and_then(|_| volume.SetMute(muted, std::ptr::null()))
                    .map_err(|e| format!("Uygulama sesi ayarlanamadı: {e}"))?;
            }
        }
        if found {
            Ok(())
        } else {
            Err("Uygulama artık ses çıkarmıyor".to_string())
        }
    }

    pub fn set_muted_blocking(target: &str, muted: bool) -> Result<(), String> {
        let (flow, role) = match target {
            "speaker" => (eRender, eMultimedia),
            "mic" => (eCapture, eCommunications),
            _ => return Err("Geçersiz ses hedefi".to_string()),
        };
        let _com = ComMta::new();
        let endpoint = open_endpoint_volume(flow, role)
            .map_err(|e| format!("Ses aygıtı bulunamadı: {e}"))?;
        unsafe {
            endpoint
                .SetMute(muted, std::ptr::null())
                .map_err(|e| format!("Sessize alma durumu değiştirilemedi: {e}"))?;
        }
        Ok(())
    }
}

#[cfg(not(windows))]
mod win {
    use super::{AppVolume, VolumeState};

    const ONLY: &str = "Yalnız Windows desteklenir";

    pub fn get_volume_blocking() -> Result<VolumeState, String> {
        Err(ONLY.to_string())
    }
    pub fn set_volume_blocking(_level: f32) -> Result<(), String> {
        Err(ONLY.to_string())
    }
    pub fn set_muted_blocking(_target: &str, _muted: bool) -> Result<(), String> {
        Err(ONLY.to_string())
    }
    pub fn get_app_volumes_blocking() -> Result<Vec<AppVolume>, String> {
        Err(ONLY.to_string())
    }
    pub fn set_app_volume_blocking(_name: &str, _level: f32, _muted: bool) -> Result<(), String> {
        Err(ONLY.to_string())
    }
}

pub use win::{
    get_app_volumes_blocking, get_volume_blocking, set_app_volume_blocking, set_muted_blocking,
    set_volume_blocking,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn merges_sessions_of_one_app_and_lists_playing_first() {
        let s = |name: &str, level, muted, active| AppVolume {
            name: name.to_string(),
            level,
            muted,
            active,
        };
        let apps = merge_apps([
            s("chrome", 0.2, true, false),
            s("Spotify", 1.0, false, true),
            s("Chrome", 0.6, false, false),
        ]);
        assert_eq!(
            apps,
            [s("Spotify", 1.0, false, true), s("chrome", 0.6, false, false)]
        );
    }

    #[test]
    fn normalizes_and_validates_volume_level() {
        assert_eq!(normalize_volume_level(-0.2), Ok(0.0));
        assert_eq!(normalize_volume_level(0.5), Ok(0.5));
        assert_eq!(normalize_volume_level(1.8), Ok(1.0));
        assert!(normalize_volume_level(f32::NAN).is_err());
        assert!(normalize_volume_level(f32::INFINITY).is_err());
    }
}
