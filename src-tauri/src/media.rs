use serde::Serialize;
use std::sync::mpsc::{self, Sender};
use std::thread;
use tauri::AppHandle;

#[derive(Debug, Clone, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct MediaStatus {
    pub available: bool,
    pub title: String,
    pub artist: String,
    pub album: String,
    pub playing: bool,
    pub position_ms: u64,
    pub duration_ms: u64,
    /// Kapağın sırası; 0 kapak yok demektir.
    pub thumb_id: u32,
    /// Yalnız arayüzün elindeki kapak eskiyse gönderilir.
    pub thumbnail: Option<String>,
    pub can_seek: bool,
    pub can_prev: bool,
    pub can_next: bool,
    pub can_toggle: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MediaAction {
    Toggle,
    Next,
    Prev,
}

impl MediaAction {
    pub fn parse(input: &str) -> Result<Self, String> {
        match input {
            "toggle" => Ok(Self::Toggle),
            "next" => Ok(Self::Next),
            "prev" => Ok(Self::Prev),
            _ => Err("Geçersiz medya komutu".to_string()),
        }
    }
}

enum WorkerMsg {
    Status(u32, mpsc::Sender<MediaStatus>),
    Control(MediaAction, mpsc::Sender<Result<bool, String>>),
    Seek(u64, mpsc::Sender<Result<bool, String>>),
    /// Ses düzeyini izle ve arayüze yolla; None izlemeyi bitirir.
    Beat(Option<AppHandle>),
}

/// Hoparlör tepe değerini müzik ışığına çevirir: hızlı yükselir, yavaş söner, sessiz parça kendi doruğuna göre ölçülür.
#[derive(Debug)]
struct Beat {
    level: f32,
    loudest: f32,
    sent: f32,
}

impl Beat {
    const STEP: f32 = 0.04;

    fn new() -> Self {
        Self { level: 0.0, loudest: 0.1, sent: 0.0 }
    }

    /// Işık gözle görülür değiştiyse yeni değeri verir; değişmediyse panel hiç uyandırılmaz.
    fn next(&mut self, peak: f32) -> Option<f32> {
        self.loudest = peak.max(self.loudest * 0.9964).max(0.03);
        let target = ((peak / self.loudest - 0.35) / 0.65).max(0.0).powf(1.4);
        self.level += (target - self.level) * if target > self.level { 0.66 } else { 0.19 };
        let shown = (self.level / Self::STEP).round() * Self::STEP;
        (shown != self.sent).then(|| {
            self.sent = shown;
            shown
        })
    }
}

pub struct MediaService {
    tx: Sender<WorkerMsg>,
}

impl MediaService {
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel::<WorkerMsg>();
        let _ = thread::Builder::new()
            .name("otherscreen-smtc".to_string())
            .spawn(move || {
                #[cfg(windows)]
                win_impl::run_worker(rx);

                #[cfg(not(windows))]
                {
                    for msg in rx {
                        match msg {
                            WorkerMsg::Status(_, reply) => {
                                let _ = reply.send(MediaStatus::default());
                            }
                            WorkerMsg::Control(_, reply) | WorkerMsg::Seek(_, reply) => {
                                let _ = reply.send(Ok(false));
                            }
                            WorkerMsg::Beat(_) => {}
                        }
                    }
                }
            });
        Self { tx }
    }

    pub fn status(&self, known: u32) -> MediaStatus {
        let (reply_tx, reply_rx) = mpsc::channel();
        if self.tx.send(WorkerMsg::Status(known, reply_tx)).is_err() {
            return MediaStatus::default();
        }
        reply_rx
            .recv_timeout(std::time::Duration::from_secs(3))
            .unwrap_or_default()
    }

    /// Hoparlöre giden sesin düzeyi değiştikçe "otherscreen://beat" olayı yollar (0-1). Ses kaydedilmez, yalnız düzey okunur.
    pub fn watch_beat(&self, app: Option<AppHandle>) {
        let _ = self.tx.send(WorkerMsg::Beat(app));
    }

    pub fn control(&self, action: MediaAction) -> Result<bool, String> {
        self.ask(|reply| WorkerMsg::Control(action, reply))
    }

    pub fn seek(&self, position_ms: u64) -> Result<bool, String> {
        self.ask(|reply| WorkerMsg::Seek(position_ms, reply))
    }

    fn ask(&self, msg: impl FnOnce(Sender<Result<bool, String>>) -> WorkerMsg) -> Result<bool, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        self.tx
            .send(msg(reply_tx))
            .map_err(|_| "Medya servisi erişilemiyor".to_string())?;
        reply_rx
            .recv_timeout(std::time::Duration::from_secs(3))
            .map_err(|_| "Medya komutu zaman aşımına uğradı".to_string())?
    }
}

pub fn open_discord_app() -> Result<(), String> {
    #[cfg(windows)]
    {
        win_impl::shell_open_discord()
    }
    #[cfg(not(windows))]
    {
        Err("Yalnız Windows desteklenir".to_string())
    }
}

#[cfg(windows)]
mod win_impl {
    use super::{Beat, MediaAction, MediaStatus, WorkerMsg};
    use base64::Engine;
    use std::sync::mpsc::{Receiver, RecvTimeoutError};
    use std::time::Duration;
    use tauri::{AppHandle, Emitter};
    use windows::core::{w, HSTRING};
    use windows::Media::Control::{
        GlobalSystemMediaTransportControlsSession,
        GlobalSystemMediaTransportControlsSessionManager,
        GlobalSystemMediaTransportControlsSessionPlaybackStatus,
    };
    use windows::Storage::Streams::{DataReader, IRandomAccessStreamReference};
    use windows::Win32::Media::Audio::Endpoints::IAudioMeterInformation;
    use windows::Win32::Media::Audio::{
        eMultimedia, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CoUninitialize, CLSCTX_ALL, COINIT_MULTITHREADED,
    };
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

    const MAX_THUMBNAIL_BYTES: u32 = 512 * 1024;
    const BEAT_EVERY: Duration = Duration::from_millis(40);
    const WINDOWS_EPOCH_DIFF_100NS: i64 = 116_444_736_000_000_000;

    struct ThumbnailCache {
        key: String,
        data_uri: Option<String>,
        id: u32,
    }

    fn open_meter() -> windows::core::Result<IAudioMeterInformation> {
        unsafe {
            let devices: IMMDeviceEnumerator =
                CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)?;
            devices
                .GetDefaultAudioEndpoint(eRender, eMultimedia)?
                .Activate(CLSCTX_ALL, None)
        }
    }

    pub fn run_worker(rx: Receiver<WorkerMsg>) {
        // MTA başlatma: WinRT async .get() çağrıları STA olmadan kilitlenmeden çalışır.
        let com_ok = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED).is_ok() };
        let mut manager: Option<GlobalSystemMediaTransportControlsSessionManager> = None;
        let mut thumb_cache = ThumbnailCache {
            key: String::new(),
            data_uri: None,
            id: 0,
        };

        let mut meter: Option<IAudioMeterInformation> = None;
        let mut watcher: Option<(AppHandle, Beat)> = None;

        loop {
            let msg = match &watcher {
                Some(_) => rx.recv_timeout(BEAT_EVERY),
                None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
            };
            let msg = match msg {
                Ok(WorkerMsg::Beat(app)) => {
                    watcher = app.map(|app| (app, Beat::new()));
                    continue;
                }
                Ok(msg) => msg,
                Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {
                    if meter.is_none() {
                        meter = open_meter().ok();
                    }
                    let peak = meter.as_ref().and_then(|m| unsafe { m.GetPeakValue() }.ok());
                    if peak.is_none() {
                        meter = None;
                    }
                    if let Some((app, beat)) = &mut watcher {
                        if let Some(level) = beat.next(peak.unwrap_or(0.0)) {
                            let _ = app.emit("otherscreen://beat", level);
                        }
                    }
                    continue;
                }
            };
            // Varsayılan hoparlör değişmiş olabilir; ölçer her durum yoklamasında yeniden açılır.
            meter = None;
            if manager.is_none() {
                manager = GlobalSystemMediaTransportControlsSessionManager::RequestAsync()
                    .ok()
                    .and_then(|op| op.get().ok());
            }

            match msg {
                WorkerMsg::Status(known, reply) => {
                    let status = match manager.as_ref() {
                        Some(mgr) => read_status(mgr, &mut thumb_cache, known),
                        None => MediaStatus::default(),
                    };
                    let _ = reply.send(status);
                }
                WorkerMsg::Control(action, reply) => {
                    let result = match manager.as_ref() {
                        Some(mgr) => execute_control(mgr, action),
                        None => Ok(false),
                    };
                    let _ = reply.send(result);
                }
                WorkerMsg::Seek(position_ms, reply) => {
                    let result = match manager.as_ref() {
                        Some(mgr) => seek(mgr, position_ms),
                        None => Ok(false),
                    };
                    let _ = reply.send(result);
                }
                WorkerMsg::Beat(_) => {}
            }
        }

        if com_ok {
            unsafe { CoUninitialize() };
        }
    }

    fn read_status(
        mgr: &GlobalSystemMediaTransportControlsSessionManager,
        thumb_cache: &mut ThumbnailCache,
        known: u32,
    ) -> MediaStatus {
        let Ok(session) = mgr.GetCurrentSession() else {
            return MediaStatus::default();
        };
        read_session(&session, thumb_cache, known).unwrap_or_default()
    }

    fn read_session(
        session: &GlobalSystemMediaTransportControlsSession,
        thumb_cache: &mut ThumbnailCache,
        known: u32,
    ) -> windows::core::Result<MediaStatus> {
        let props = session.TryGetMediaPropertiesAsync()?.get()?;
        let title = props.Title().unwrap_or_default().to_string();
        let artist = props.Artist().unwrap_or_default().to_string();
        let album = props.AlbumTitle().unwrap_or_default().to_string();

        let playback = session.GetPlaybackInfo().ok();
        let playing = playback
            .as_ref()
            .and_then(|p| p.PlaybackStatus().ok())
            .map_or(false, |s| {
                s == GlobalSystemMediaTransportControlsSessionPlaybackStatus::Playing
            });

        let controls = playback.as_ref().and_then(|p| p.Controls().ok());
        let can_prev = controls
            .as_ref()
            .and_then(|c| c.IsPreviousEnabled().ok())
            .unwrap_or(true);
        let can_next = controls
            .as_ref()
            .and_then(|c| c.IsNextEnabled().ok())
            .unwrap_or(true);
        let can_seek = controls
            .as_ref()
            .and_then(|c| c.IsPlaybackPositionEnabled().ok())
            .unwrap_or(false);
        let can_toggle = controls
            .as_ref()
            .and_then(|c| c.IsPlayPauseToggleEnabled().ok())
            .unwrap_or(true);

        let (position_ms, duration_ms) = read_timeline(session, playing);

        // Kapak parça bilgisinden sonra gelebilir; bulunana kadar her yoklamada yeniden dene.
        let cache_key = format!("{title}\0{artist}\0{album}");
        if thumb_cache.key != cache_key || thumb_cache.data_uri.is_none() {
            thumb_cache.key = cache_key;
            thumb_cache.data_uri = props
                .Thumbnail()
                .ok()
                .and_then(|thumb| read_thumbnail_data_uri(&thumb));
            if thumb_cache.data_uri.is_some() {
                thumb_cache.id += 1;
            }
        }
        let thumb_id = if thumb_cache.data_uri.is_some() { thumb_cache.id } else { 0 };

        Ok(MediaStatus {
            available: !title.is_empty() || !artist.is_empty(),
            title,
            artist,
            album,
            playing,
            position_ms,
            duration_ms,
            thumb_id,
            thumbnail: if thumb_id == known { None } else { thumb_cache.data_uri.clone() },
            can_seek,
            can_prev,
            can_next,
            can_toggle,
        })
    }

    fn read_timeline(
        session: &GlobalSystemMediaTransportControlsSession,
        playing: bool,
    ) -> (u64, u64) {
        let Ok(tl) = session.GetTimelineProperties() else {
            return (0, 0);
        };
        let start_100ns = tl.StartTime().map(|t| t.Duration).unwrap_or(0);
        let end_100ns = tl.EndTime().map(|t| t.Duration).unwrap_or(0);
        let mut pos_100ns = tl.Position().map(|t| t.Duration).unwrap_or(0);

        let duration_100ns = (end_100ns - start_100ns).max(0);
        if duration_100ns <= 0 {
            return (0, 0);
        }

        if playing {
            if let Ok(updated) = tl.LastUpdatedTime() {
                if updated.UniversalTime > WINDOWS_EPOCH_DIFF_100NS {
                    let now_unix_100ns = std::time::SystemTime::now()
                        .duration_since(std::time::UNIX_EPOCH)
                        .map(|d| (d.as_nanos() / 100) as i64)
                        .unwrap_or(0);
                    let updated_unix_100ns = updated.UniversalTime - WINDOWS_EPOCH_DIFF_100NS;
                    let delta = now_unix_100ns - updated_unix_100ns;
                    if delta > 0 && delta < duration_100ns + 600_000_000 {
                        pos_100ns = pos_100ns.saturating_add(delta);
                    }
                }
            }
        }

        let rel_pos = (pos_100ns - start_100ns).clamp(0, duration_100ns);
        ((rel_pos / 10_000) as u64, (duration_100ns / 10_000) as u64)
    }

    fn read_thumbnail_data_uri(thumb: &IRandomAccessStreamReference) -> Option<String> {
        let stream = thumb.OpenReadAsync().ok()?.get().ok()?;
        let size = stream.Size().ok()?;
        if size == 0 || size > MAX_THUMBNAIL_BYTES as u64 {
            return None;
        }
        let len = size as u32;

        let mime = stream
            .ContentType()
            .ok()
            .map(|s: HSTRING| s.to_string())
            .filter(|m| m.starts_with("image/"))
            .unwrap_or_else(|| "image/jpeg".to_string());

        let reader = DataReader::CreateDataReader(&stream).ok()?;
        let loaded = reader.LoadAsync(len).ok()?.get().ok()?;
        if loaded == 0 {
            return None;
        }
        let mut buf = vec![0u8; loaded as usize];
        reader.ReadBytes(&mut buf).ok()?;

        // İçerik tipini ilk baytlardan doğrula (image/png, image/jpeg, image/webp).
        let safe_mime = detect_image_mime(&buf).unwrap_or(mime.as_str());
        if !matches!(safe_mime, "image/png" | "image/jpeg" | "image/webp" | "image/bmp") {
            return None;
        }

        let b64 = base64::engine::general_purpose::STANDARD.encode(&buf);
        Some(format!("data:{safe_mime};base64,{b64}"))
    }

    fn detect_image_mime(bytes: &[u8]) -> Option<&'static str> {
        if bytes.starts_with(&[0x89, b'P', b'N', b'G']) {
            Some("image/png")
        } else if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
            Some("image/jpeg")
        } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
            Some("image/webp")
        } else if bytes.starts_with(b"BM") {
            Some("image/bmp")
        } else {
            None
        }
    }

    fn execute_control(
        mgr: &GlobalSystemMediaTransportControlsSessionManager,
        action: MediaAction,
    ) -> Result<bool, String> {
        let Ok(session) = mgr.GetCurrentSession() else {
            return Ok(false);
        };
        let op = match action {
            MediaAction::Toggle => session.TryTogglePlayPauseAsync(),
            MediaAction::Next => session.TrySkipNextAsync(),
            MediaAction::Prev => session.TrySkipPreviousAsync(),
        }
        .map_err(|e| e.to_string())?;

        op.get().map_err(|e| e.to_string())
    }

    fn seek(mgr: &GlobalSystemMediaTransportControlsSessionManager, position_ms: u64) -> Result<bool, String> {
        let Ok(session) = mgr.GetCurrentSession() else {
            return Ok(false);
        };
        let jump = || -> windows::core::Result<bool> {
            let line = session.GetTimelineProperties()?;
            let (start, end) = (line.StartTime()?.Duration, line.EndTime()?.Duration);
            let target = start.saturating_add((position_ms as i64).saturating_mul(10_000)).min(end);
            session.TryChangePlaybackPositionAsync(target)?.get()
        };
        jump().map_err(|e| e.to_string())
    }

    pub fn shell_open_discord() -> Result<(), String> {
        let result = unsafe {
            ShellExecuteW(
                None,
                w!("open"),
                w!("discord://"),
                None,
                None,
                SW_SHOWNORMAL,
            )
        };
        if result.0 as isize > 32 {
            Ok(())
        } else {
            Err("Discord uygulaması açılamadı".to_string())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn beat_reports_only_visible_changes() {
        let mut beat = Beat::new();
        assert_eq!(beat.next(0.0), None);
        let hit = beat.next(0.8).unwrap();
        assert!(hit > 0.5 && hit <= 1.0);
        let fading: Vec<f32> = (0..60).filter_map(|_| beat.next(0.0)).collect();
        assert!(fading.windows(2).all(|w| w[1] < w[0]));
        assert_eq!(fading.last(), Some(&0.0));
        assert_eq!(beat.next(0.0), None);
    }

    #[test]
    fn media_action_validates_strictly() {
        assert_eq!(MediaAction::parse("toggle"), Ok(MediaAction::Toggle));
        assert_eq!(MediaAction::parse("next"), Ok(MediaAction::Next));
        assert_eq!(MediaAction::parse("prev"), Ok(MediaAction::Prev));
        assert!(MediaAction::parse("play").is_err());
        assert!(MediaAction::parse("").is_err());
        assert!(MediaAction::parse("../toggle").is_err());
    }
}
