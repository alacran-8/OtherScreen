use crate::gpu::GpuMeter;
use serde::Serialize;
use std::time::{Duration, Instant};
use sysinfo::{CpuRefreshKind, Disks, MemoryRefreshKind, Networks, RefreshKind, System};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UsagePair {
    pub used: u64,
    pub total: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NetSpeed {
    pub down: u64,
    pub up: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    pub cpu: f32,
    /// Sayaç okunamıyorsa null.
    pub gpu: Option<f32>,
    pub ram: UsagePair,
    pub disk: UsagePair,
    pub net: NetSpeed,
}

pub struct SystemMonitor {
    sys: System,
    disks: Disks,
    networks: Networks,
    last_net_at: Instant,
    last_disk_at: Instant,
    last_net_list_at: Instant,
    cached_disk: UsagePair,
    initialized: bool,
    gpu: Option<GpuMeter>,
}

impl SystemMonitor {
    pub fn new() -> Self {
        let refresh = RefreshKind::nothing()
            .with_cpu(CpuRefreshKind::nothing().with_cpu_usage())
            .with_memory(MemoryRefreshKind::nothing().with_ram());
        let mut sys = System::new_with_specifics(refresh);
        sys.refresh_cpu_usage();
        sys.refresh_memory();

        let disks = Disks::new_with_refreshed_list();
        let cached_disk = compute_primary_disk(&disks);
        let networks = Networks::new_with_refreshed_list();
        let now = Instant::now();

        Self {
            sys,
            disks,
            networks,
            last_net_at: now,
            last_disk_at: now,
            last_net_list_at: now,
            cached_disk,
            initialized: false,
            gpu: None,
        }
    }

    pub fn total_memory(&self) -> u64 {
        self.sys.total_memory()
    }

    pub fn snapshot(&mut self) -> SystemStats {
        let now = Instant::now();

        self.sys.refresh_cpu_usage();
        self.sys.refresh_memory();

        // Disk alanı her 10 saniyede bir tazelenir; gereksiz I/O yapmaz.
        if now.duration_since(self.last_disk_at) >= Duration::from_secs(10) {
            self.disks.refresh(false);
            self.cached_disk = compute_primary_disk(&self.disks);
            self.last_disk_at = now;
        }

        // Ağ arayüz listesi 30 saniyede bir, trafik sayaçları her çağrıda tazelenir.
        let refresh_list = now.duration_since(self.last_net_list_at) >= Duration::from_secs(30);
        if refresh_list {
            self.last_net_list_at = now;
        }
        self.networks.refresh(refresh_list);

        let elapsed = now.duration_since(self.last_net_at).as_secs_f64();
        self.last_net_at = now;

        let first = !self.initialized;
        if first {
            self.gpu = GpuMeter::new();
        }
        let gpu = self.gpu.as_mut().and_then(GpuMeter::read);

        let (down, up) = if first || elapsed < 0.1 {
            self.initialized = true;
            (0, 0)
        } else {
            let mut rx: u64 = 0;
            let mut tx: u64 = 0;
            for (name, data) in self.networks.iter() {
                if is_loopback_name(name) {
                    continue;
                }
                rx = rx.saturating_add(data.received());
                tx = tx.saturating_add(data.transmitted());
            }
            (
                (rx as f64 / elapsed).round() as u64,
                (tx as f64 / elapsed).round() as u64,
            )
        };

        let cpu = self.sys.global_cpu_usage().clamp(0.0, 100.0);
        let ram_total = self.sys.total_memory();
        let ram_used = self.sys.used_memory().min(ram_total);

        SystemStats {
            cpu,
            gpu,
            ram: UsagePair {
                used: ram_used,
                total: ram_total,
            },
            disk: self.cached_disk.clone(),
            net: NetSpeed { down, up },
        }
    }
}

fn is_loopback_name(name: &str) -> bool {
    let lower = name.to_ascii_lowercase();
    lower == "lo" || lower.contains("loopback")
}

fn compute_primary_disk(disks: &Disks) -> UsagePair {
    let mut selected: Option<(u64, u64)> = None;

    for disk in disks.iter() {
        let total = disk.total_space();
        if total == 0 {
            continue;
        }
        let avail = disk.available_space().min(total);
        let used = total.saturating_sub(avail);
        let mount = disk.mount_point().to_string_lossy();

        // Windows'ta sistem sürücüsünü (C:\) öncelikle seç.
        if mount.eq_ignore_ascii_case("C:\\") || mount == "/" {
            return UsagePair { used, total };
        }

        if selected.map_or(true, |(_, best_total)| total > best_total) {
            selected = Some((used, total));
        }
    }

    match selected {
        Some((used, total)) => UsagePair { used, total },
        None => UsagePair { used: 0, total: 0 },
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn loopback_detection_works() {
        assert!(is_loopback_name("lo"));
        assert!(is_loopback_name("Loopback Pseudo-Interface 1"));
        assert!(!is_loopback_name("Ethernet"));
        assert!(!is_loopback_name("Wi-Fi"));
    }

    #[test]
    fn snapshot_returns_bounded_values() {
        let mut monitor = SystemMonitor::new();
        let stats = monitor.snapshot();
        assert!((0.0..=100.0).contains(&stats.cpu));
        assert!(stats.ram.used <= stats.ram.total);
        assert!(stats.disk.used <= stats.disk.total);
    }
}
