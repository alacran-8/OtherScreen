//! Ekran kartı kullanımı: Windows'un kendi sayaçlarından okunur, kartı uykudan uyandırmaz ve marka ayırmaz.
use std::collections::HashMap;

/// Sayaç adı süreç ve motor başınadır; aynı motorun payları toplanır, en yoğun motor kartın kullanımıdır.
fn busiest<'a>(items: impl Iterator<Item = (&'a str, f64)>) -> f32 {
    let mut engines: HashMap<&str, f64> = HashMap::new();
    for (name, value) in items {
        if let Some(at) = name.find("luid_") {
            *engines.entry(&name[at..]).or_default() += value;
        }
    }
    engines.into_values().fold(0.0, f64::max).clamp(0.0, 100.0) as f32
}

#[cfg(windows)]
mod win {
    use super::busiest;
    use windows::core::w;
    use windows::Win32::System::Performance::{
        PdhAddEnglishCounterW, PdhCloseQuery, PdhCollectQueryData, PdhGetFormattedCounterArrayW, PdhOpenQueryW,
        PDH_FMT_COUNTERVALUE_ITEM_W, PDH_FMT_DOUBLE,
    };

    pub struct GpuMeter {
        query: isize,
        counter: isize,
    }

    impl GpuMeter {
        pub fn new() -> Option<Self> {
            let mut meter = Self { query: 0, counter: 0 };
            unsafe {
                if PdhOpenQueryW(None, 0, &mut meter.query) != 0 {
                    return None;
                }
                // Hata olursa meter düşerken sorgu kapanır.
                let path = w!("\\GPU Engine(*)\\Utilization Percentage");
                if PdhAddEnglishCounterW(meter.query, path, 0, &mut meter.counter) != 0 || PdhCollectQueryData(meter.query) != 0 {
                    return None;
                }
            }
            Some(meter)
        }

        /// Son okumadan bu yana geçen sürenin yüzdesi.
        pub fn read(&mut self) -> Option<f32> {
            unsafe {
                if PdhCollectQueryData(self.query) != 0 {
                    return None;
                }
                let (mut bytes, mut count) = (0, 0);
                PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, None);
                // u64: yapının hizası 8 bayt; adlar da aynı alanın sonuna yazılır.
                let mut buffer = vec![0u64; (bytes as usize).div_ceil(8)];
                let items = buffer.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
                if PdhGetFormattedCounterArrayW(self.counter, PDH_FMT_DOUBLE, &mut bytes, &mut count, Some(items)) != 0 {
                    return None;
                }
                let list: Vec<(String, f64)> = std::slice::from_raw_parts(items, count as usize)
                    .iter()
                    .filter(|i| i.FmtValue.CStatus == 0 && i.FmtValue.Anonymous.doubleValue > 0.0)
                    .filter_map(|i| Some((i.szName.to_string().ok()?, i.FmtValue.Anonymous.doubleValue)))
                    .collect();
                Some(busiest(list.iter().map(|(name, value)| (name.as_str(), *value))))
            }
        }
    }

    impl Drop for GpuMeter {
        fn drop(&mut self) {
            unsafe {
                PdhCloseQuery(self.query);
            }
        }
    }
}

#[cfg(not(windows))]
mod win {
    pub struct GpuMeter;
    impl GpuMeter {
        pub fn new() -> Option<Self> {
            None
        }
        pub fn read(&mut self) -> Option<f32> {
            None
        }
    }
}

pub use win::GpuMeter;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sums_processes_per_engine_and_takes_the_busiest() {
        let items = [
            ("pid_10_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 30.0),
            ("pid_20_luid_0x0_0x1_phys_0_eng_0_engtype_3D", 25.0),
            ("pid_20_luid_0x0_0x1_phys_0_eng_5_engtype_VideoDecode", 40.0),
            ("pid_20_luid_0x0_0x2_phys_0_eng_0_engtype_3D", 12.0),
            ("bozuk", 99.0),
        ];
        assert_eq!(busiest(items.into_iter()), 55.0);
        assert_eq!(busiest([].into_iter()), 0.0);
        assert_eq!(busiest([("pid_1_luid_a", 140.0)].into_iter()), 100.0);
    }
}
