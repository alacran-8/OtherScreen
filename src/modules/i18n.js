// Türkçe metin anahtardır; İngilizcesi sözlükten gelir. Dil değişince sayfa yeniden yüklenir.
import { loadJson } from './state.js';

export const LANG = loadJson('prefs', {}).lang || (navigator.language.startsWith('tr') ? 'tr' : 'en');
export const LOCALE = LANG === 'tr' ? 'tr-TR' : 'en-US';

const EN = {
  // Üst çubuk
  'Araç çubuğu': 'Toolbar', Duraklatıldı: 'Paused', 'Temayı değiştir': 'Change theme',
  Ayarlar: 'Settings', 'Ayarlar (Ctrl+,)': 'Settings (Ctrl+,)', 'Ayarları aç': 'Open settings', 'Sistem tepsisine gizle': 'Hide to tray',
  'Göster / Gizle': 'Show / Hide', Çıkış: 'Quit', Uygulamalar: 'Apps', 'Uygulama ekle': 'Add an app', '{name} aç': 'Open {name}',
  '{name} açılamadı': "Couldn't open {name}",
  // Temalar ve kartlar
  Gece: 'Night', Gündüz: 'Day', Okyanus: 'Ocean', 'Gün Batımı': 'Sunset', Orman: 'Forest', Grafit: 'Graphite',
  'Saat ve Hava': 'Clock and Weather', Sistem: 'System', 'Claude Kullanımı': 'Claude Usage', Medya: 'Media', 'Görevler ve Notlar': 'Tasks and Notes',
  // Saat, odak, hava
  'Saat, tarih ve hava durumu': 'Clock, date and weather', '{n}. hafta': 'Week {n}', 'Saatlik tahmin': 'Hourly forecast', 'Takvim': 'Calendar', 'Bu aya dön': 'Back to this month', 'Önceki ay': 'Previous month', 'Sonraki ay': 'Next month', 'Hava durumu': 'Weather',
  'Odak sayacı': 'Focus timer', Odak: 'Focus', '{n} odak': '{n} done', 'Bugün biten odak: {n}': 'Focus sessions finished today: {n}',
  '{n} dakika odaklan': 'Focus for {n} minutes', 'Odağı duraklat': 'Pause focus', 'Odağa devam et': 'Resume focus', 'Odağı bitir': 'Stop focus', Mola: 'Break', 'Odak: {span}': 'Focus: {span}', '{m} dk odak': '{m} min focus', '{h} sa odak': '{h} h focus', '{n} dk mola': '{n} min break', '{n} dakika mola': 'Take a {n}-minute break', 'Molayı duraklat': 'Pause break', 'Molaya devam et': 'Resume break', 'Molayı bitir': 'End break', 'Odak bitti': 'Focus session done', 'Mola bitti': 'Break is over',
  'Hava yükleniyor': 'Loading weather', 'Şehri değiştir': 'Change city', 'Şehir bulunamadı': 'City not found',
  'Ayarlardan şehir adını kontrol et': 'Check the city name in Settings', 'Hissedilen {feels}° · Rüzgar {wind} km/s': 'Feels like {feels}° · Wind {wind} km/h',
  'Hissedilen {feels}° · Rüzgar {wind} mil/sa': 'Feels like {feels}° · Wind {wind} mph', Birimler: 'Units', 'Santigrat, km/s': 'Celsius, km/h', 'Fahrenayt, mil/sa': 'Fahrenheit, mph',
  Değişken: 'Variable', 'Hava alınamadı': 'Weather unavailable', 'İnternet bağlantısı bekleniyor': 'Waiting for the internet',
  Açık: 'Clear', 'Az bulutlu': 'Mostly clear', 'Parçalı bulutlu': 'Partly cloudy', Kapalı: 'Overcast', Sisli: 'Fog', 'Kırağı sis': 'Rime fog',
  'Hafif çisenti': 'Light drizzle', Çisenti: 'Drizzle', 'Yoğun çisenti': 'Heavy drizzle', 'Dondurucu çisenti': 'Freezing drizzle',
  'Hafif yağmur': 'Light rain', Yağmurlu: 'Rain', 'Kuvvetli yağmur': 'Heavy rain', 'Dondurucu yağmur': 'Freezing rain', 'Hafif kar': 'Light snow',
  'Kar yağışlı': 'Snow', 'Yoğun kar': 'Heavy snow', 'Kar taneli': 'Snow grains', 'Hafif sağanak': 'Light showers', Sağanak: 'Showers',
  'Kuvvetli sağanak': 'Heavy showers', 'Kar sağanağı': 'Snow showers', 'Yoğun kar sağanağı': 'Heavy snow showers',
  'Gök gürültülü fırtına': 'Thunderstorm', 'Dolu fırtınası': 'Hailstorm', 'Şiddetli fırtına': 'Severe storm',
  'Günlük tahmin': 'Daily forecast', 'Tahmini göster': 'Show forecast', 'Tahmini gizle': 'Hide forecast', '{time} gibi yağmur': 'Rain around {time}', '{time} gibi kar': 'Snow around {time}',
  // Sistem
  'Bilgisayarı en çok yoran uygulamalar': 'Apps using the most', 'Ağ, disk ve en çok yoran uygulamalar': 'Network, disk and the apps using the most', 'Bugün, 7 gün, önbellek ve modeller': 'Today, 7 days, cache and models', 'Ayrıntı': 'Details', 'Ekranı karart': 'Dim the screen', 'Geceleri karart': 'Dim at night', 'Gece kipi başlangıcı': 'Night mode start', 'Gece kipi bitişi': 'Night mode end', 'Bu saatlerde panele 5 dakika dokunmazsan yalnız saat ve çalan müzik kısık ışıkta kalır. Tıklayınca ya da bir tuşa basınca açılır.': 'During these hours, after 5 minutes without a touch, only the clock and the current track stay on, dimmed. Click or press a key to wake the panel.', 'Windows hizmetleri': 'Windows services',
  'Sistem kullanımı': 'System usage', 'Ağ hızı': 'Network speed', 'İndirme hızı': 'Download speed', 'Yükleme hızı': 'Upload speed',
  İşlemci: 'CPU', Bellek: 'Memory', Yük: 'Load', '-- GB boş': '-- GB free', '{n} GB boş': '{n} GB free',
  'Son dakikaların işlemci ve ekran kartı grafiği': 'Processor and graphics load over the last minutes', Grafik: 'GPU',
  'Yüksek yük': 'High load', 'Orta yük': 'Medium load', Sakin: 'Calm',
  // Oyun kipi
  'Oyun kipi: panel geri çekildi': 'Game mode: the panel stepped back', '{m} dk': '{m} min', '{h} sa {m} dk': '{h} h {m} min',
  'işlemci {n}': 'CPU {n}', 'grafik {n}': 'GPU {n}', '{n} yeni mesaj': '{n} new messages', 'Oyun sırasında geri çekil': 'Step back while gaming',
  'Tam ekran bir uygulama açılınca panel işlemciyi ve ekran kartını oyuna bırakır. Ctrl + Alt + F7 paneli oyundan çıkmadan gizler ya da gösterir.': 'When an app goes full screen, the panel leaves the CPU and GPU to it. Ctrl + Alt + F7 hides or shows the panel without leaving the game.',
  'OtherScreen şu an {mb} MB bellek ve {cpu} işlemci kullanıyor.': 'OtherScreen is using {mb} MB of memory and {cpu} CPU right now.',
  // Claude
  'Claude Code token kullanımı': 'Claude Code token usage', 'Claude kullanımı': 'Claude usage', 'Son 7 günde önbellekten okunan token': 'Tokens read from cache in the last 7 days',
  'Önbellek: --': 'Cache: --', 'Önbellek: {n}': 'Cache: {n}', 'son 5 saat token': 'tokens, last 5 h', Bugün: 'Today', '7 gün': '7 days',
  'Son 7 günlük token dağılımı': 'Tokens over the last 7 days', 'Modele göre dağılım': 'Usage by model', 'Son 7 günde kayıt bulunamadı': 'Nothing recorded in the last 7 days',
  // Medya
  'Çalan medya': 'Now playing', Çalan: 'Now playing', Hazır: 'Ready', 'Bir şey çalmıyor': 'Nothing is playing', 'Oynatıcı bekleniyor': 'Waiting for a player',
  'Parça ilerlemesi': 'Track progress', 'Önceki parça': 'Previous track', Önceki: 'Previous', 'Oynat veya durdur': 'Play or pause', 'Oynat / Durdur': 'Play / Pause',
  'Sonraki parça': 'Next track', Sonraki: 'Next', 'İsimsiz parça': 'Untitled track', Çalıyor: 'Playing', Durdur: 'Pause', Oynat: 'Play', 'Albüm kapağı': 'Album cover',
  // Görevler
  'Görevler ve notlar': 'Tasks and notes', '0 aktif': '0 open', '{n} görev kaldı': '{n} left', 'Hepsi bitti': 'All done', 'Yeni görev': 'New task',
  'Yeni görev, örn. 18:30 toplantı': 'New task, e.g. 18:30 meeting', 'Görev ekle': 'Add task', 'yarın': 'tomorrow', 'Görev eklemek için Görevler kartını aç': 'Turn on the Tasks card to add a task', 'Görev listesi': 'Task list', 'Hızlı Not': 'Quick note', 'Otomatik kayıt': 'Saves itself',
  'Notlarını buraya yaz, kendiliğinden saklanır...': 'Write here, it is saved as you type...', '{text} tamamlandı': '{text} done', '{text} görevini sil': 'Delete {text}', '{text} silindi': '{text} deleted', 'Geri al': 'Undo', 'Düzenle': 'Edit', 'her ayın {n}. günü': 'every month on {n}',
  Sil: 'Delete', 'Görevin yok. Şöyle yazabilirsin:': 'No tasks yet. You can write:', '10 dk sonra': 'in 10 min', çay: 'tea', 'yarın 10:00': 'tomorrow 10:00', dişçi: 'dentist', 'her gün 09:00': 'every day 09:00', ilaç: 'vitamins', 'her gün': 'every day', 'her {day}': 'every {day}', 'Kaydediliyor...': 'Saving...', Kaydedildi: 'Saved',
  // Mesajlar ve sahne
  Mesajlar: 'Messages', 'Yalnız Discord mesajlarını göster': 'Show only Discord messages', 'İzin ver': 'Allow', 'Bildirimi kaldır': 'Dismiss', şimdi: 'now',
  'Yeni mesaj yok. Discord, WhatsApp ve diğer uygulamaların bildirimleri burada görünür.': 'No new messages. Notifications from Discord, WhatsApp and other apps show up here.',
  'Mesajların burada görünmesi için bildirim izni gerekir. İçerik bilgisayarından çıkmaz.': 'Showing messages here needs notification access. Nothing leaves this computer.',
  'Bildirim izni kapalı. Windows Ayarları, Gizlilik, Bildirimler bölümünden açabilirsin.': 'Notification access is off. Turn it on in Windows Settings, Privacy, Notifications.',
  'Mesajlar yalnızca masaüstü uygulamasında görünür.': 'Messages only show in the desktop app.',
  "Discord'u panele al": 'Dock Discord', 'Başka bir pencereyi panele al': 'Dock another window', 'Geri bırak': 'Release',
  '{name} yerleştiriliyor...': 'Docking {name}...', '{name} panele alınamadı': "Couldn't dock {name}", '{n} çevrimiçi': '{n} online',
  'Sunucu okunamadı. Kimliği ve sunucudaki "Widget" ayarını kontrol et.': "Couldn't read the server. Check the ID and the server's Widget setting.",
  'Bu pencere yönetici olarak çalışıyor': 'That window runs as administrator', 'Discord penceresi bulunamadı (zaman aşımı)': "Couldn't find the Discord window",
  // Arama ve ses
  'Hızlı arama': 'Quick search', 'Hızlı arama (Ctrl+K)': 'Quick search (Ctrl+K)', 'Uygulama, komut, görev, hesap ya da web': 'Apps, commands, tasks, math or the web', Başlat: 'Start', Panel: 'Panel', 'Tema: {name}': 'Theme: {name}', 'Görev eklendi: {name}': 'Task added: {name}', Sonuçlar: 'Results',
  Kopyala: 'Copy', '{text} kopyalandı': '{text} copied', 'Panele al': 'Dock', Aç: 'Open', "Google'da ara": 'Search Google', 'İşlem tamamlanamadı': "That didn't work",
  'Mikrofonu aç': 'Unmute microphone', 'Mikrofonu sustur': 'Mute microphone', 'Sesi aç': 'Unmute', 'Sesi kapat': 'Mute', 'Ses düzeyi': 'Volume',
  '{n} dk': '{n} min', '5 saatlik hak kaldı': '5-hour limit left', Haftalık: 'Weekly', 'Haftalık {model}': 'Weekly {model}', '{time} yenilenir ({span})': 'Resets {time} ({span})', '{time} yenilenir': 'Resets {time}', '{h} sa {m} dk': '{h} h {m} min', 'Çalışan Claude oturumları': 'Running Claude sessions',
  'Senden yanıt bekliyor': 'Waiting for you', Düşünüyor: 'Thinking', '{file} dosyasını yazıyor': 'Writing {file}', '{file} dosyasını okuyor': 'Reading {file}', Araştırıyor: 'Searching', 'Komut çalıştırıyor': 'Running a command', 'Araç kullanıyor': 'Using a tool', '{name} ve {n} oturum daha': '{name} and {n} more',
  'Bitirdi, {span} önce': 'Finished {span} ago', Bitirdi: 'Finished', 'Bu hızla {time} gibi biter': 'Runs out around {time}', 'Çizgi: eşit harcansaydı kalacak hak': 'Line: what would be left at an even pace',
  '{name} bitirdi': '{name} finished', '{name} senden yanıt bekliyor': '{name} is waiting for you', '5 saatlik Claude hakkı yenilendi': 'Your 5-hour Claude limit has reset',
  'Uygulama sesleri': 'App volumes', '{name} sesi': '{name} volume', '{name} sesini kapat': 'Mute {name}', '{name} sesini aç': 'Unmute {name}', 'Şu an ses çıkaran uygulama yok.': 'No app is using sound right now.', 'Uygulama sesleri okunamadı.': "Couldn't read app volumes.",
  'Tüm bileşenler kapalı. Ayarlardan görünür bileşenleri açabilirsin.': 'Every card is off. Turn cards back on in Settings.', 'Ayarları Aç': 'Open Settings',
  // Ayarlar
  'Ayarları kapat': 'Close settings', Tema: 'Theme', 'Tema seçimi': 'Theme', 'Duvar Kâğıdı': 'Wallpaper', 'Fotoğraf seç': 'Choose a photo', Kaldır: 'Remove',
  'Kendi fotoğrafın camın arkasında görünür. Bilgisayarından çıkmaz.': 'Your photo shows behind the glass. It never leaves this computer.',
  'Bu dosya açılamadı. JPG, PNG ya da WebP seç.': "Couldn't open that file. Choose a JPG, PNG or WebP.", 'Uygulama Kısayolları': 'App Shortcuts',
  'Uygulama ara': 'Search apps', 'Eklemek için uygulamanın adını yaz.': 'Type an app name to add it.', 'Eşleşen uygulama yok.': 'No matching app.',
  'En fazla {n} kısayol eklenebilir.': 'You can add up to {n} shortcuts.', '{name} kısayolunu kaldır': 'Remove {name}',
  'Uygulama listesi yalnızca masaüstü uygulamasında açılır.': 'The app list is only available in the desktop app.',
  'Hava Durumu Şehri': 'Weather City', 'Şehir adı': 'City name', 'Örn. İstanbul, Ankara, İzmir': 'e.g. London, Berlin, New York', Kaydet: 'Save',
  'Open-Meteo kullanılır, API anahtarı gerekmez.': 'Uses Open-Meteo, no API key needed.', 'Geçerli bir şehir adı girin.': 'Enter a city name.',
  '"{city}" kaydedildi ve hava durumu yenilendi.': '"{city}" saved, weather updated.', 'Discord Sunucusu (isteğe bağlı)': 'Discord Server (optional)', 'Discord sunucu kimliği': 'Discord server ID',
  '15-22 haneli sunucu kimliği': '15-22 digit server ID', Bağla: 'Connect',
  'Sunucu ayarlarından "Widget" açık olmalıdır. Boş bırakıp kaydetmek bağlantıyı kaldırır.': 'Turn on "Widget" in the server settings. Save an empty field to disconnect.',
  'Discord sunucu bağlantısı kaldırıldı.': 'Discord server disconnected.', 'Sunucu kimliği yalnız 15-22 haneli rakamlardan oluşmalıdır.': 'The server ID must be 15-22 digits.',
  'Sunucu kimliği kaydedildi.': 'Server ID saved.', 'Monitör ve Pencere': 'Monitor and Window', 'Hedef ekran': 'Target screen', 'Hedef monitör': 'Target monitor',
  'Otomatik (ikincil monitör)': 'Automatic (second monitor)', Birincil: 'Primary', İkincil: 'Secondary',
  'İkincil monitör varsa kenarlıksız tam ekran, tek monitörde normal pencere açılır.': 'Full screen on a second monitor, a normal window when there is only one.',
  'Monitör ve başlangıç ayarları yalnızca masaüstü uygulamasında etkindir.': 'Monitor and startup settings only work in the desktop app.',
  'Monitör listesi okunamadı.': "Couldn't read the monitor list.", 'Seçilen monitörde kenarlıksız tam ekran moduna geçildi.': 'Now full screen on the selected monitor.',
  'Normal pencere moduna geçildi.': 'Now in a normal window.', 'Monitör değiştirilemedi.': "Couldn't change the monitor.",
  'Sistem ve Hareket': 'System and Motion', 'Windows ile başlat': 'Start with Windows', 'Müziğe tepki ver': 'React to music', 'Şarkı sözleri': 'Lyrics', 'Şarkı sözlerini göster (lrclib.net)': 'Show lyrics (lrclib.net)', 'Bu parçanın sözü bulunamadı': 'No lyrics found for this track', 'Sözlere ulaşılamadı': 'Could not reach the lyrics', 'Sözler açık: parça ve sanatçı adı lrclib.net adresine sorulur': 'Lyrics on: track and artist names are looked up at lrclib.net', 'Sözler kapalı': 'Lyrics off', 'Yağmuru ve karı camda göster': 'Show rain and snow on the glass', 'Animasyonları kapat': 'Turn off animations',
  'Görünür Bileşenler': 'Visible Cards', Yerleşim: 'Layout', 'İlk düzene dön': 'Reset layout',
  'Ayar bölümleri': 'Settings sections', Görünüm: 'Look', Bağlantılar: 'Connections', 'Odağı bitirmek için basılı tut': 'Hold to stop focus',
  Yedek: 'Backup', 'Yedek al': 'Save backup', 'Yedek seç': 'Choose backup', 'Geri yükle': 'Restore',
  'Görevler, not, ayarlar, kısayollar ve odak geçmişi tek dosyaya yazılır. Fotoğraf girmez.': 'Tasks, note, settings, shortcuts and focus history go into one file. The photo is not included.',
  'Yedek indiriliyor: {name}': 'Downloading backup: {name}', 'Bu dosya bir OtherScreen yedeği değil.': 'This file is not an OtherScreen backup.',
  '{date} yedeği, {n} görev. Şimdiki görev, not ve ayarların yerine geçer.': 'Backup from {date}, tasks: {n}. It replaces your current tasks, note and settings.',
  Dil: 'Language',
  'Bir kartı basılı tutup sürükleyerek yerini değiştir. Klavyede: kartı seç, Alt + sol veya sağ ok.': 'Press and hold a card, then drag it. With the keyboard: select a card, then Alt + left or right arrow.',
};

export function t(text, values = {}) {
  const found = LANG === 'tr' ? text : EN[text];
  if (found === undefined) console.warn('Çeviri yok:', text);
  return (found ?? text).replace(/\{(\w+)\}/g, (_, key) => values[key]);
}

export const percent = (n, text = Math.round(n)) => (LANG === 'tr' ? `%${text}` : `${text}%`);

// index.html'deki sabit metinler ve erişilebilirlik etiketleri.
export function translatePage() {
  document.documentElement.lang = LANG;
  if (LANG === 'tr') return;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const key = node.data.trim();
    if (EN[key]) node.data = node.data.replace(key, EN[key]);
  }
  for (const name of ['title', 'aria-label', 'placeholder']) {
    for (const el of document.querySelectorAll(`[${name}]`)) {
      const value = EN[el.getAttribute(name)];
      if (value) el.setAttribute(name, value);
    }
  }
}
