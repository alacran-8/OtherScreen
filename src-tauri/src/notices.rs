//! Windows bildirim merkezi (UserNotificationListener) yoklama ve yönetim modülü.
//! Bildirim içeriği hiçbir zaman diske veya günlüğe yazılmaz.
use serde::Serialize;

const MAX_NOTICES: usize = 40;
const MAX_TITLE_CHARS: usize = 120;
const MAX_BODY_CHARS: usize = 400;
const WINDOWS_EPOCH_DIFF_100NS: i64 = 116_444_736_000_000_000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticeItem {
    pub id: u32,
    pub app: String,
    pub app_id: String,
    pub title: String,
    pub body: String,
    pub time: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NoticeList {
    pub access: String,
    pub items: Vec<NoticeItem>,
}

/// Metni UTF-8 karakter sınırını bozmadan en çok `max_chars` karaktere kırpar.
pub fn truncate_chars(text: &str, max_chars: usize) -> String {
    let trimmed = text.trim();
    match trimmed.char_indices().nth(max_chars) {
        Some((idx, _)) => trimmed[..idx].to_string(),
        None => trimmed.to_string(),
    }
}

/// ToastGeneric metin dizisini (title, body) olarak ayırır ve karakter sınırlarına kırpar.
pub fn split_notice_texts(texts: &[String]) -> (String, String) {
    let Some((first, rest)) = texts.split_first() else {
        return (String::new(), String::new());
    };
    let title = truncate_chars(first, MAX_TITLE_CHARS);
    let body_joined = rest
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n");
    let body = truncate_chars(&body_joined, MAX_BODY_CHARS);
    (title, body)
}

/// Windows 100ns UniversalTime değerini Unix milisaniyesine çevirir.
pub fn universal_time_to_unix_ms(universal_time: i64) -> i64 {
    if universal_time <= WINDOWS_EPOCH_DIFF_100NS {
        0
    } else {
        (universal_time - WINDOWS_EPOCH_DIFF_100NS) / 10_000
    }
}

/// Okunmuş bildirimi yeniden ayrıştırmaz: Windows'a uygulama adını ve metni sormak pahalıdır.
/// Listeden düşenler bellekten de silinir.
fn reuse_known<T>(
    known: &mut Vec<NoticeItem>,
    current: impl IntoIterator<Item = (u32, i64, T)>,
    parse: impl Fn(u32, i64, T) -> NoticeItem,
) {
    let mut old = std::mem::take(known);
    for (id, time, raw) in current {
        let item = match old.iter().position(|n| n.id == id && n.time == time) {
            Some(at) => old.swap_remove(at),
            None => parse(id, time, raw),
        };
        known.push(item);
    }
}

#[cfg(windows)]
mod win {
    use super::{
        reuse_known, split_notice_texts, universal_time_to_unix_ms, NoticeItem, NoticeList, MAX_NOTICES,
    };
    use std::sync::Mutex;
    use windows::UI::Notifications::{
        KnownNotificationBindings, NotificationKinds, UserNotification,
    };
    use windows::UI::Notifications::Management::{
        UserNotificationListener, UserNotificationListenerAccessStatus,
    };
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};

    static KNOWN: Mutex<Vec<NoticeItem>> = Mutex::new(Vec::new());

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

    fn access_to_str(status: UserNotificationListenerAccessStatus) -> &'static str {
        if status == UserNotificationListenerAccessStatus::Allowed {
            "allowed"
        } else if status == UserNotificationListenerAccessStatus::Denied {
            "denied"
        } else {
            "unspecified"
        }
    }

    fn key_of(notif: &UserNotification) -> Option<(u32, i64)> {
        let time = notif.CreationTime().map(|dt| universal_time_to_unix_ms(dt.UniversalTime));
        Some((notif.Id().ok()?, time.unwrap_or(0)))
    }

    fn parse_notification(id: u32, time: i64, notif: UserNotification) -> NoticeItem {
        let (app, app_id) = match notif.AppInfo() {
            Ok(info) => {
                let aid = info
                    .AppUserModelId()
                    .ok()
                    .map(|s| s.to_string())
                    .unwrap_or_default();
                let name = info
                    .DisplayInfo()
                    .ok()
                    .and_then(|d| d.DisplayName().ok())
                    .map(|s| s.to_string())
                    .unwrap_or_default();
                (name, aid)
            }
            Err(_) => (String::new(), String::new()),
        };

        let mut texts = Vec::new();
        if let Ok(inner) = notif.Notification() {
            if let Ok(visual) = inner.Visual() {
                if let Ok(generic_key) = KnownNotificationBindings::ToastGeneric() {
                    if let Ok(binding) = visual.GetBinding(&generic_key) {
                        if let Ok(elements) = binding.GetTextElements() {
                            if let Ok(count) = elements.Size() {
                                for i in 0..count {
                                    if let Ok(el) = elements.GetAt(i) {
                                        if let Ok(t) = el.Text() {
                                            texts.push(t.to_string());
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let (title, body) = split_notice_texts(&texts);
        NoticeItem {
            id,
            app,
            app_id,
            title,
            body,
            time,
        }
    }

    pub fn get_notifications_blocking() -> Result<NoticeList, String> {
        let _com = ComMta::new();
        let listener = UserNotificationListener::Current()
            .map_err(|e| format!("Bildirim dinleyicisi açılamadı: {e}"))?;
        let status = listener
            .GetAccessStatus()
            .map_err(|e| format!("Bildirim izni okunamadı: {e}"))?;
        let access = access_to_str(status).to_string();

        let mut known = KNOWN.lock().unwrap_or_else(|e| e.into_inner());
        if status != UserNotificationListenerAccessStatus::Allowed {
            known.clear();
            return Ok(NoticeList {
                access,
                items: Vec::new(),
            });
        }

        let list = listener
            .GetNotificationsAsync(NotificationKinds::Toast)
            .map_err(|e| format!("Bildirimler istenemedi: {e}"))?
            .get()
            .map_err(|e| format!("Bildirimler okunamadı: {e}"))?;

        let count = list.Size().unwrap_or(0);
        // Bozuk tek bildirim listeyi düşürmesin.
        let current = (0..count).filter_map(|i| {
            let notif = list.GetAt(i).ok()?;
            let (id, time) = key_of(&notif)?;
            Some((id, time, notif))
        });
        reuse_known(&mut known, current, parse_notification);
        let mut items = known.clone();

        items.sort_by(|a, b| b.time.cmp(&a.time).then_with(|| b.id.cmp(&a.id)));
        items.truncate(MAX_NOTICES);

        Ok(NoticeList { access, items })
    }

    pub fn request_access_blocking() -> Result<String, String> {
        let _com = ComMta::new();
        let listener = UserNotificationListener::Current()
            .map_err(|e| format!("Bildirim dinleyicisi açılamadı: {e}"))?;
        let status = listener
            .RequestAccessAsync()
            .map_err(|e| format!("Bildirim izni istenemedi: {e}"))?
            .get()
            .map_err(|e| format!("Bildirim izni yanıtı alınamadı: {e}"))?;
        Ok(access_to_str(status).to_string())
    }

    pub fn dismiss_blocking(id: u32) -> Result<(), String> {
        let _com = ComMta::new();
        let listener = UserNotificationListener::Current()
            .map_err(|e| format!("Bildirim dinleyicisi açılamadı: {e}"))?;
        listener
            .RemoveNotification(id)
            .map_err(|e| format!("Bildirim kapatılamadı: {e}"))
    }
}

#[cfg(not(windows))]
mod win {
    use super::NoticeList;

    const ONLY: &str = "Yalnız Windows desteklenir";

    pub fn get_notifications_blocking() -> Result<NoticeList, String> {
        Err(ONLY.to_string())
    }
    pub fn request_access_blocking() -> Result<String, String> {
        Err(ONLY.to_string())
    }
    pub fn dismiss_blocking(_id: u32) -> Result<(), String> {
        Err(ONLY.to_string())
    }
}

pub use win::{dismiss_blocking, get_notifications_blocking, request_access_blocking};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn truncates_on_utf8_char_boundaries() {
        let s = "Şığüöçİ".repeat(20);
        let cut = truncate_chars(&s, 10);
        assert_eq!(cut.chars().count(), 10);
        assert_eq!(cut, "ŞığüöçİŞığ");
    }

    #[test]
    fn splits_title_and_body_with_limits() {
        let long_title = "A".repeat(150);
        let long_line = "B".repeat(250);
        let texts = vec![long_title, long_line.clone(), long_line];
        let (title, body) = split_notice_texts(&texts);
        assert_eq!(title.chars().count(), MAX_TITLE_CHARS);
        assert_eq!(body.chars().count(), MAX_BODY_CHARS);
        assert!(body.contains('\n'));
    }

    #[test]
    fn parses_only_unknown_notices_and_forgets_gone_ones() {
        let parsed = std::cell::Cell::new(0);
        let parse = |id, time, title: &str| {
            parsed.set(parsed.get() + 1);
            NoticeItem { id, app: String::new(), app_id: String::new(), title: title.into(), body: String::new(), time }
        };
        let mut known = Vec::new();
        reuse_known(&mut known, [(1, 10, "a"), (2, 20, "b")], parse);
        reuse_known(&mut known, [(2, 20, "b"), (3, 30, "c")], parse);
        assert_eq!(parsed.get(), 3);
        assert_eq!(known.iter().map(|n| n.title.as_str()).collect::<Vec<_>>(), ["b", "c"]);
        // Aynı numara yeni zamanla gelirse içerik değişmiştir.
        reuse_known(&mut known, [(3, 31, "d")], parse);
        assert_eq!((parsed.get(), known[0].title.as_str()), (4, "d"));
    }

    #[test]
    fn converts_windows_universal_time_to_unix_ms() {
        assert_eq!(universal_time_to_unix_ms(0), 0);
        assert_eq!(
            universal_time_to_unix_ms(WINDOWS_EPOCH_DIFF_100NS + 1_700_000_000_000 * 10_000),
            1_700_000_000_000
        );
    }
}
