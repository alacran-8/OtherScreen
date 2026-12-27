//! Claude Code'un kalan kullanım hakkı ve o an çalışan oturumları.
//! Hak, `claude -p /usage` çıktısından okunur; giriş anahtarına dokunulmaz.
use chrono::{DateTime, Duration, Local, NaiveDateTime, NaiveTime, TimeZone};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::fs::{self, File};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};

const TAIL_BYTES: u64 = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Limit {
    /// "session" ya da haftalık sınırın adı ("all models", "Sonnet").
    pub name: String,
    pub used: u32,
    pub resets_at: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Activity {
    pub tool: String,
    pub detail: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct Session {
    pub id: String,
    pub name: String,
    pub status: String,
    pub since: i64,
    pub activity: Option<Activity>,
}

/// "Dec 24, 2pm", "Dec 24, 2:30pm" ya da "2pm" yazısını yerel zamana çevirir.
fn parse_reset(text: &str, now: DateTime<Local>) -> Option<i64> {
    let text = text.split(" (").next()?.trim();
    let (day, clock) = match text.rsplit_once(", ") {
        Some((day, clock)) => (Some(day), clock),
        None => (None, text),
    };
    let (digits, half) = clock.split_at_checked(clock.len().checked_sub(2)?)?;
    let minutes = if digits.contains(':') { "" } else { ":00" };
    let time = NaiveTime::parse_from_str(&format!("{digits}{minutes} {half}"), "%I:%M %p").ok()?;
    let today = now.date_naive();
    let at: NaiveDateTime = match day {
        Some(day) => {
            let of_year = |year: i32| {
                chrono::NaiveDate::parse_from_str(&format!("{day} {year}"), "%b %d %Y").ok()
            };
            let year = chrono::Datelike::year(&today);
            let date = of_year(year)?;
            // Yılbaşını aşan yenilenme geçmişte kalmış görünür.
            if today - date > Duration::days(30) { of_year(year + 1)? } else { date }.and_time(time)
        }
        None if time > now.time() => today.and_time(time),
        None => (today + Duration::days(1)).and_time(time),
    };
    Some(Local.from_local_datetime(&at).earliest()?.timestamp_millis())
}

pub fn parse_limits(text: &str, now: DateTime<Local>) -> Vec<Limit> {
    text.lines()
        .filter_map(|line| {
            let (label, rest) = line.trim().split_once(": ")?;
            let name = match label.strip_prefix("Current ")? {
                "session" => "session",
                week => week.strip_prefix("week (")?.strip_suffix(')')?,
            };
            let (used, tail) = rest.split_once("% used")?;
            Some(Limit {
                name: name.to_string(),
                used: used.trim().parse::<u32>().ok()?.min(100),
                resets_at: tail
                    .split_once("resets ")
                    .and_then(|(_, at)| parse_reset(at, now)),
            })
        })
        .collect()
}

/// Kaydın sonundaki en yeni araç çağrısı; ardından sonuç geldiyse Claude düşünüyordur.
pub fn last_activity(tail: &str) -> Option<Activity> {
    for line in tail.lines().rev() {
        let Ok(row) = serde_json::from_str::<Value>(line) else {
            continue;
        };
        match row["type"].as_str() {
            Some("user") => return None,
            Some("assistant") => {}
            _ => continue,
        }
        let call = row["message"]["content"]
            .as_array()
            .and_then(|parts| parts.iter().rev().find(|p| p["type"] == "tool_use"))?;
        let input = &call["input"];
        let detail = match input["file_path"].as_str() {
            Some(path) => path.rsplit(['/', '\\']).next().unwrap_or(path),
            None => input["description"].as_str().unwrap_or(""),
        };
        return Some(Activity {
            tool: call["name"].as_str().unwrap_or("").to_string(),
            detail: detail.chars().take(120).collect(),
        });
    }
    None
}

fn read_tail(path: &Path) -> std::io::Result<String> {
    let mut file = File::open(path)?;
    let len = file.metadata()?.len();
    file.seek(SeekFrom::Start(len.saturating_sub(TAIL_BYTES)))?;
    let mut bytes = Vec::new();
    file.read_to_end(&mut bytes)?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionFile {
    pid: u32,
    session_id: String,
    #[serde(default)]
    cwd: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    status: String,
    #[serde(default)]
    status_updated_at: i64,
}

/// Boşta olmayan ve süreci yaşayan oturumlar, en yeni başlayan üstte.
pub fn sessions(claude_dir: &Path, is_alive: impl Fn(u32) -> bool) -> Vec<Session> {
    let Ok(files) = fs::read_dir(claude_dir.join("sessions")) else {
        return Vec::new();
    };
    let own_dir: PathBuf = std::env::temp_dir().components().collect();
    let projects: Vec<PathBuf> = fs::read_dir(claude_dir.join("projects"))
        .map(|dirs| dirs.flatten().map(|d| d.path()).collect())
        .unwrap_or_default();
    let mut list: Vec<Session> = files
        .flatten()
        .filter(|f| f.path().extension().is_some_and(|e| e == "json"))
        .filter_map(|f| serde_json::from_slice::<SessionFile>(&fs::read(f.path()).ok()?).ok())
        .filter(|s| !matches!(s.status.as_str(), "" | "idle") && is_alive(s.pid))
        // Panelin kendi hak sorgusu geçici klasörde açılır, oturum sayılmaz.
        .filter(|s| Path::new(&s.cwd) != own_dir)
        .map(|s| {
            let log = format!("{}.jsonl", s.session_id);
            let activity = projects
                .iter()
                .map(|dir| dir.join(&log))
                .find(|path| path.is_file())
                .and_then(|path| last_activity(&read_tail(&path).ok()?));
            let folder = s.cwd.rsplit(['/', '\\']).next().unwrap_or("");
            Session {
                name: if s.name.is_empty() { folder.to_string() } else { s.name },
                id: s.session_id,
                status: s.status,
                since: s.status_updated_at,
                activity,
            }
        })
        .collect();
    list.sort_by_key(|s| -s.since);
    list
}

#[cfg(windows)]
mod win {
    use super::{parse_limits, Limit, Session};
    use crate::stage::read_process_app_name;
    use chrono::Local;
    use serde_json::Value;
    use std::io::Read;
    use std::os::windows::process::CommandExt;
    use std::path::Path;
    use std::process::{Command, Stdio};
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::time::{Duration, Instant};

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const TIMEOUT: Duration = Duration::from_secs(20);
    /// `/usage` komutunu tanımayan sürüm onu soru sanıp haktan yer; bir kez olursa bir daha sorulmaz.
    static UNSUPPORTED: AtomicBool = AtomicBool::new(false);

    pub fn limits(claude_dir: &Path) -> Result<Vec<Limit>, String> {
        if UNSUPPORTED.load(Ordering::Relaxed) {
            return Err("Claude Code sürümü kullanım bilgisini vermiyor".to_string());
        }
        let installed = claude_dir.with_file_name(".local").join("bin").join("claude.exe");
        let program = if installed.is_file() { installed } else { "claude.exe".into() };
        let mut child = Command::new(program)
            .args(["-p", "/usage", "--model", "haiku", "--safe-mode", "--no-session-persistence"])
            .args(["--strict-mcp-config", "--output-format", "json"])
            .current_dir(std::env::temp_dir())
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| format!("Claude Code açılamadı: {e}"))?;
        let mut stdout = child.stdout.take().ok_or("Claude Code çıktısı okunamadı")?;
        let reader = std::thread::spawn(move || {
            let mut text = String::new();
            stdout.read_to_string(&mut text).map(|_| text)
        });
        let started = Instant::now();
        while child.try_wait().map_err(|e| e.to_string())?.is_none() {
            if started.elapsed() > TIMEOUT {
                let _ = child.kill();
                let _ = child.wait();
                return Err("Claude Code yanıt vermedi".to_string());
            }
            std::thread::sleep(Duration::from_millis(100));
        }
        let text = reader
            .join()
            .ok()
            .and_then(Result::ok)
            .ok_or("Claude Code çıktısı okunamadı")?;
        let reply: Value = serde_json::from_str(text.trim()).map_err(|e| e.to_string())?;
        if reply["num_turns"].as_u64() != Some(0) {
            UNSUPPORTED.store(true, Ordering::Relaxed);
            return Err("Claude Code sürümü kullanım bilgisini vermiyor".to_string());
        }
        Ok(parse_limits(reply["result"].as_str().unwrap_or(""), Local::now()))
    }

    pub fn live(claude_dir: &Path) -> Vec<Session> {
        super::sessions(claude_dir, |pid| {
            let name = read_process_app_name(pid).to_lowercase();
            name.contains("claude") || name == "node"
        })
    }
}

#[cfg(not(windows))]
mod win {
    use super::{Limit, Session};
    pub fn limits(_dir: &std::path::Path) -> Result<Vec<Limit>, String> {
        Err("Yalnız Windows desteklenir".to_string())
    }
    pub fn live(_dir: &std::path::Path) -> Vec<Session> {
        Vec::new()
    }
}

pub use win::{limits, live};

#[cfg(test)]
mod tests {
    use super::*;

    fn at(y: i32, m: u32, d: u32, h: u32, min: u32) -> DateTime<Local> {
        Local.with_ymd_and_hms(y, m, d, h, min, 0).unwrap()
    }

    #[test]
    fn reads_limits_and_reset_times() {
        let now = at(2026, 12, 30, 12, 0);
        let text = "You are using your subscription\n\nCurrent session: 92% used · resets Dec 30, 2:30pm (Europe/Istanbul)\nCurrent week (all models): 77% used · resets Jan 2, 12am (Europe/Istanbul)\nCurrent week (Sonnet): 0% used\n\nLast 24h: 95% x";
        let limit = |name: &str, used, resets: Option<DateTime<Local>>| Limit {
            name: name.to_string(),
            used,
            resets_at: resets.map(|r| r.timestamp_millis()),
        };
        assert_eq!(
            parse_limits(text, now),
            [
                limit("session", 92, Some(at(2026, 12, 30, 14, 30))),
                limit("all models", 77, Some(at(2027, 1, 2, 0, 0))),
                limit("Sonnet", 0, None),
            ]
        );
        assert_eq!(parse_reset("9am", now), Some(at(2026, 12, 31, 9, 0).timestamp_millis()));
        assert_eq!(parse_reset("soon", now), None);
    }

    #[test]
    fn finds_the_running_tool_only_before_its_result() {
        let call = r#"{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Edit","input":{"file_path":"C:\\a\\b.rs"}}]}}"#;
        let edit = Activity { tool: "Edit".into(), detail: "b.rs".into() };
        assert_eq!(last_activity(&format!("yarım satır\n{call}\n{{\"type\":\"system\"}}")), Some(edit));
        assert_eq!(last_activity(&format!("{call}\n{{\"type\":\"user\"}}")), None);
    }

    #[test]
    fn lists_only_live_working_sessions() {
        let dir = std::env::temp_dir().join(format!("otherscreen-oturum-{}", std::process::id()));
        fs::create_dir_all(dir.join("sessions")).unwrap();
        for (pid, status) in [(1, "busy"), (2, "idle"), (3, "busy")] {
            let text = format!(r#"{{"pid":{pid},"sessionId":"s{pid}","cwd":"C:\\x\\proje","status":"{status}"}}"#);
            fs::write(dir.join("sessions").join(format!("{pid}.json")), text).unwrap();
        }
        let own = serde_json::json!({ "pid": 4, "sessionId": "s4", "cwd": std::env::temp_dir(), "status": "busy" });
        fs::write(dir.join("sessions").join("4.json"), own.to_string()).unwrap();
        let found = sessions(&dir, |pid| pid != 3);
        fs::remove_dir_all(&dir).unwrap();
        assert_eq!(found.len(), 1, "boşta, ölü ve panele ait oturumlar elenmeli");
        assert_eq!((found[0].id.as_str(), found[0].name.as_str()), ("s1", "proje"));
    }
}
