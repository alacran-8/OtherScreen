use chrono::{DateTime, Datelike, Duration, FixedOffset, Local, NaiveDate, TimeZone, Weekday};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashMap};
use std::fs::{self, File};
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

const HOUR_MS: i64 = 3_600_000;
const FIVE_HOURS_MS: i64 = 5 * HOUR_MS;
const WEEK_MS: i64 = 7 * 24 * HOUR_MS;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MessageRecord {
    pub id: String,
    pub at_ms: i64,
    pub model: String,
    pub tokens: u64,
    pub cache: u64,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DailyUsage {
    pub date: String,
    pub label: String,
    pub tokens: u64,
    pub is_today: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaudeUsage {
    pub five_hours: u64,
    pub today: u64,
    pub week: u64,
    pub cache_week: u64,
    pub models: BTreeMap<String, u64>,
    pub daily: Vec<DailyUsage>,
}

#[derive(Deserialize)]
struct RawLine {
    timestamp: Option<String>,
    message: Option<RawMessage>,
}

#[derive(Deserialize)]
struct RawMessage {
    id: Option<String>,
    model: Option<String>,
    usage: Option<RawUsage>,
}

#[derive(Deserialize)]
struct RawUsage {
    #[serde(default)]
    input_tokens: u64,
    #[serde(default)]
    output_tokens: u64,
    #[serde(default)]
    cache_creation_input_tokens: u64,
    #[serde(default)]
    cache_read_input_tokens: u64,
}

#[derive(Debug, Clone)]
struct CachedFile {
    modified: SystemTime,
    len: u64,
    records: Vec<MessageRecord>,
}

pub struct ClaudeTracker {
    root: PathBuf,
    cache: HashMap<PathBuf, CachedFile>,
    #[cfg(test)]
    parse_count: usize,
}

impl ClaudeTracker {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            cache: HashMap::new(),
            #[cfg(test)]
            parse_count: 0,
        }
    }

    pub fn default_projects_dir() -> PathBuf {
        let home = std::env::var_os("USERPROFILE")
            .or_else(|| std::env::var_os("HOME"))
            .map(PathBuf::from)
            .unwrap_or_default();
        home.join(".claude").join("projects")
    }

    pub fn collect_now(&mut self) -> ClaudeUsage {
        let now_local = Local::now();
        let now_fixed = now_local.fixed_offset();
        self.collect_at(now_fixed)
    }

    pub fn collect_at(&mut self, now: DateTime<FixedOffset>) -> ClaudeUsage {
        let now_ms = now.timestamp_millis();
        let cutoff_sys = SystemTime::UNIX_EPOCH
            + std::time::Duration::from_millis((now_ms - WEEK_MS).max(0) as u64);

        let mut files = Vec::new();
        if self.root.exists() {
            collect_jsonl_files(&self.root, &mut files);
        }
        files.sort();

        let mut active_paths = HashMap::with_capacity(files.len());

        for path in &files {
            let meta = match fs::metadata(path) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let modified = match meta.modified() {
                Ok(m) => m,
                Err(_) => continue,
            };
            if modified < cutoff_sys {
                continue;
            }
            let len = meta.len();
            active_paths.insert(path.clone(), (modified, len));
        }

        // Silinmiş veya 7 günden eski dosyaları önbellekten temizle.
        self.cache.retain(|p, _| active_paths.contains_key(p));

        let mut all_records = Vec::new();
        for path in &files {
            let Some(&(modified, len)) = active_paths.get(path) else {
                continue;
            };
            let needs_read = match self.cache.get(path) {
                Some(entry) => entry.modified != modified || entry.len != len,
                None => true,
            };

            if needs_read {
                if let Ok(records) = parse_file_lines(path) {
                    #[cfg(test)]
                    {
                        self.parse_count += 1;
                    }
                    self.cache.insert(
                        path.clone(),
                        CachedFile {
                            modified,
                            len,
                            records,
                        },
                    );
                } else {
                    // Dosya kilitli ya da o anda silinmiş olabilir.
                    continue;
                }
            }

            if let Some(entry) = self.cache.get(path) {
                all_records.extend(entry.records.iter().cloned());
            }
        }

        aggregate_records(all_records, now)
    }
}

fn collect_jsonl_files(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_dir() {
            collect_jsonl_files(&path, out);
        } else if ft.is_file()
            && path
                .extension()
                .and_then(|e| e.to_str())
                .map_or(false, |e| e.eq_ignore_ascii_case("jsonl"))
        {
            out.push(path);
        }
    }
}

fn parse_file_lines(path: &Path) -> std::io::Result<Vec<MessageRecord>> {
    let file = File::open(path)?;
    let reader = BufReader::new(file);
    let mut records = Vec::new();
    for line_res in reader.lines() {
        let Ok(line) = line_res else {
            continue;
        };
        if let Some(rec) = parse_line(&line) {
            records.push(rec);
        }
    }
    Ok(records)
}

pub fn parse_line(line: &str) -> Option<MessageRecord> {
    if !line.contains("\"usage\"") {
        return None;
    }
    let raw: RawLine = serde_json::from_str(line).ok()?;
    let ts = raw.timestamp.as_deref()?;
    let at_ms = DateTime::parse_from_rfc3339(ts).ok()?.timestamp_millis();
    let msg = raw.message?;
    let id = msg.id?;
    if id.is_empty() {
        return None;
    }
    let usage = msg.usage?;
    let tokens = usage
        .input_tokens
        .saturating_add(usage.output_tokens)
        .saturating_add(usage.cache_creation_input_tokens);
    let cache = usage.cache_read_input_tokens;
    let model = msg.model.unwrap_or_else(|| "bilinmeyen".to_string());

    Some(MessageRecord {
        id,
        at_ms,
        model,
        tokens,
        cache,
    })
}

#[cfg(test)]
pub fn aggregate_lines<'a>(
    lines: impl IntoIterator<Item = &'a str>,
    now: DateTime<FixedOffset>,
) -> ClaudeUsage {
    let records = lines.into_iter().filter_map(parse_line);
    aggregate_records(records, now)
}

pub fn aggregate_records(
    records: impl IntoIterator<Item = MessageRecord>,
    now: DateTime<FixedOffset>,
) -> ClaudeUsage {
    let now_ms = now.timestamp_millis();
    let offset = *now.offset();

    // Aynı mesaj birden çok satırda geçebilir; sonuncusu geçerli.
    let mut seen: HashMap<String, MessageRecord> = HashMap::new();
    for rec in records {
        if now_ms - rec.at_ms <= WEEK_MS {
            seen.insert(rec.id.clone(), rec);
        }
    }

    let today_date = now.date_naive();
    let today_midnight_ms = today_date
        .and_hms_opt(0, 0, 0)
        .and_then(|naive| offset.from_local_datetime(&naive).single())
        .map(|dt| dt.timestamp_millis())
        .unwrap_or(now_ms - 24 * HOUR_MS);

    let mut daily_dates: Vec<NaiveDate> = Vec::with_capacity(7);
    for days_ago in (0..7).rev() {
        daily_dates.push(today_date - Duration::days(days_ago));
    }
    let mut daily_totals: HashMap<NaiveDate, u64> =
        daily_dates.iter().map(|&d| (d, 0u64)).collect();

    let mut five_hours = 0u64;
    let mut today = 0u64;
    let mut week = 0u64;
    let mut cache_week = 0u64;
    let mut models: BTreeMap<String, u64> = BTreeMap::new();

    for rec in seen.into_values() {
        week = week.saturating_add(rec.tokens);
        cache_week = cache_week.saturating_add(rec.cache);

        if rec.at_ms >= today_midnight_ms {
            today = today.saturating_add(rec.tokens);
        }
        if now_ms - rec.at_ms <= FIVE_HOURS_MS {
            five_hours = five_hours.saturating_add(rec.tokens);
        }
        if rec.tokens > 0 {
            *models.entry(rec.model).or_insert(0) += rec.tokens;
        }

        if let Some(dt_utc) = DateTime::from_timestamp_millis(rec.at_ms) {
            let local_date = dt_utc.with_timezone(&offset).date_naive();
            if let Some(slot) = daily_totals.get_mut(&local_date) {
                *slot = slot.saturating_add(rec.tokens);
            }
        }
    }

    let daily = daily_dates
        .into_iter()
        .map(|d| DailyUsage {
            date: d.format("%Y-%m-%d").to_string(),
            label: turkish_weekday_short(d.weekday()).to_string(),
            tokens: *daily_totals.get(&d).unwrap_or(&0),
            is_today: d == today_date,
        })
        .collect();

    ClaudeUsage {
        five_hours,
        today,
        week,
        cache_week,
        models,
        daily,
    }
}

fn turkish_weekday_short(day: Weekday) -> &'static str {
    match day {
        Weekday::Mon => "Pzt",
        Weekday::Tue => "Sal",
        Weekday::Wed => "Çar",
        Weekday::Thu => "Per",
        Weekday::Fri => "Cum",
        Weekday::Sat => "Cmt",
        Weekday::Sun => "Paz",
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::thread;

    fn make_row(
        now: DateTime<FixedOffset>,
        id: &str,
        hours_ago: i64,
        model: &str,
        input: u64,
        output: u64,
        cache_create: u64,
        cache_read: u64,
    ) -> String {
        let ts = (now - Duration::hours(hours_ago)).to_rfc3339();
        serde_json::json!({
            "timestamp": ts,
            "message": {
                "id": id,
                "model": model,
                "usage": {
                    "input_tokens": input,
                    "output_tokens": output,
                    "cache_creation_input_tokens": cache_create,
                    "cache_read_input_tokens": cache_read
                }
            }
        })
        .to_string()
    }

    #[test]
    fn matches_reference_usage_test_and_deduplicates() {
        let now = DateTime::parse_from_rfc3339("2026-12-11T12:00:00Z").unwrap();
        let rows = [
            make_row(now, "a", 1, "m", 1, 9, 0, 5),
            make_row(now, "a", 1, "m", 1, 9, 0, 5),
            make_row(now, "b", 48, "m", 1, 19, 0, 5),
            make_row(now, "c", 200, "m", 1, 99, 0, 5),
            "bozuk \"usage\"".to_string(),
        ];

        let r = aggregate_lines(rows.iter().map(String::as_str), now);
        assert_eq!(r.five_hours, 10);
        assert_eq!(r.today, 10);
        assert_eq!(r.week, 30);
        assert_eq!(r.cache_week, 10);
        assert_eq!(r.models.get("m"), Some(&30));
        assert_eq!(r.daily.len(), 7);
        assert_eq!(r.daily[6].date, "2026-12-11");
        assert_eq!(r.daily[6].tokens, 10);
        assert!(r.daily[6].is_today);
        assert_eq!(r.daily[4].date, "2026-12-09");
        assert_eq!(r.daily[4].tokens, 20);
    }

    #[test]
    fn duplicate_message_id_uses_last_occurrence() {
        let now = DateTime::parse_from_rfc3339("2026-12-11T12:00:00Z").unwrap();
        let rows = [
            make_row(now, "msg_1", 1, "claude-sonnet-4", 10, 5, 0, 100),
            make_row(now, "msg_1", 1, "claude-sonnet-4", 10, 50, 20, 300),
        ];

        let r = aggregate_lines(rows.iter().map(String::as_str), now);
        assert_eq!(r.five_hours, 80);
        assert_eq!(r.week, 80);
        assert_eq!(r.cache_week, 300);
        assert_eq!(r.models.get("claude-sonnet-4"), Some(&80));
    }

    #[test]
    fn tracks_models_and_daily_distribution() {
        let now = DateTime::parse_from_rfc3339("2026-12-11T15:00:00+03:00").unwrap();
        let rows = [
            make_row(now, "m1", 2, "claude-opus-4", 100, 200, 50, 10),
            make_row(now, "m2", 10, "claude-sonnet-4", 40, 60, 0, 20),
            make_row(now, "m3", 30, "claude-haiku-4", 10, 15, 0, 5),
        ];

        let r = aggregate_lines(rows.iter().map(String::as_str), now);
        assert_eq!(r.five_hours, 350);
        assert_eq!(r.today, 450);
        assert_eq!(r.week, 475);
        assert_eq!(r.models.get("claude-opus-4"), Some(&350));
        assert_eq!(r.models.get("claude-sonnet-4"), Some(&100));
        assert_eq!(r.models.get("claude-haiku-4"), Some(&25));
        assert_eq!(r.daily[6].tokens, 450);
        assert_eq!(r.daily[5].tokens, 25);
    }

    #[test]
    fn caches_unchanged_files_by_mtime_and_reloads_on_update() {
        let tmp = std::env::temp_dir().join(format!(
            "otherscreen-claude-test-{}",
            std::process::id()
        ));
        let sub = tmp.join("proj-a");
        let _ = fs::create_dir_all(&sub);
        let file_path = sub.join("session.jsonl");

        let now = Local::now().fixed_offset();
        let line1 = make_row(now, "x1", 1, "claude-sonnet-4", 10, 20, 0, 5);
        fs::write(&file_path, format!("{line1}\n")).unwrap();

        let mut tracker = ClaudeTracker::new(tmp.clone());
        let first = tracker.collect_at(now);
        assert_eq!(first.five_hours, 30);
        assert_eq!(tracker.parse_count, 1);

        // Değişmeyen dosya önbellekten gelmeli.
        let second = tracker.collect_at(now);
        assert_eq!(second.five_hours, 30);
        assert_eq!(tracker.parse_count, 1);

        // Dosyaya yeni satır eklenince tekrar okunmalı.
        thread::sleep(std::time::Duration::from_millis(25));
        let line2 = make_row(now, "x2", 1, "claude-sonnet-4", 5, 15, 0, 0);
        {
            let mut f = fs::OpenOptions::new().append(true).open(&file_path).unwrap();
            writeln!(f, "{line2}").unwrap();
        }
        let third = tracker.collect_at(now);
        assert_eq!(third.five_hours, 50);
        assert_eq!(tracker.parse_count, 2);

        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn skips_invalid_timestamps_and_zero_token_models() {
        let now = DateTime::parse_from_rfc3339("2026-12-11T12:00:00Z").unwrap();
        let bad_ts = serde_json::json!({
            "timestamp": "not-a-date",
            "message": { "id": "bad", "model": "claude-sonnet-4", "usage": { "input_tokens": 50 } }
        })
        .to_string();
        let zero_tok = make_row(now, "z1", 1, "claude-haiku-4", 0, 0, 0, 42);
        let r = aggregate_lines([bad_ts.as_str(), zero_tok.as_str()], now);
        assert_eq!(r.five_hours, 0);
        assert_eq!(r.week, 0);
        assert_eq!(r.cache_week, 42);
        assert!(r.models.is_empty());
    }
}
