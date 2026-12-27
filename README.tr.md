# OtherScreen

İkinci monitörünüz için tasarlanmış, düşük kaynak tüketimli, açık kaynaklı Windows widget paneli (Tauri v2 + Rust + yalın HTML/CSS/JS).

[English](README.md)

![OtherScreen: odak suyu, müzik ışığı ve sürüklenen cam kartlar](docs/demo.webp)

![OtherScreen, Gece teması](docs/screenshot.png)

## İndir

[OtherScreen'i Windows için indir](https://github.com/alacran-8/OtherScreen/releases/latest/download/otherscreen-windows-x64.exe) (yaklaşık 4 MB, 64 bit)

Tek dosyadır, kurulum gerekmez: çalıştır, sonra Ayarlar'dan ekranı, temayı, şehri ve birimleri seç. WebView2 yüklü Windows 10 ya da 11 gerekir.

Dosya henüz imzalı değil, bu yüzden Windows SmartScreen bilinmeyen yayıncı uyarısı gösterebilir. Devam etmek istersen **Ek bilgi**, ardından **Yine de çalıştır** seçeneğine bas. Önce dosyayı [sürüm sayfasındaki](https://github.com/alacran-8/OtherScreen/releases/latest) `SHA256SUMS.txt` ile karşılaştırabilirsin:

```powershell
Get-FileHash .\otherscreen-windows-x64.exe
```

## Özellikler

- **Discord'u Panele Al**: Mesajlar kartındaki tek düğme gerçek Discord penceresini panelin içindeki boşluğa sığdırır, kapalıysa açar. Panel taşınınca o da taşınır, geri düğmesi onu eski yerine bırakır. Yazışma ve aramalar Discord'un kendisinde sürer; aynı yolla başka bir pencere de alınabilir.
- **Mesajlar Kartı**: Discord ve öteki uygulamaların Windows bildirimleri tek listede; yalnız Discord gösterilebilir, tek tek kapatılabilir. Bir mesajın burada görünmesi için uygulamanın Windows bildirimi göndermesi gerekir.
- **Hızlı Arama (Ctrl+K)**: Uygulama aç, açık bir pencereyi panele al, hesap yap (`12,5*4`), görev ekle (`yarın 10:00 dişçi`, `görev süt al`), odak başlat (`odak 40`, `mola 5`), panel komutlarını çalıştır (sesi kapat, sonraki parça, `tema`) ya da Google'da ara.
- **Oyun Kipi**: Tam ekran bir uygulama açılınca panel işlemci ve ekran kartı sırasında geriye geçer, müzik ışığını kapatır, verileri yarı sıklıkta okur ve en çok 60 kare çizer. Uygulama panelin önünü kapatıyorsa tümüyle durur. Kapanınca süreyi, ortalama işlemci ve ekran kartı kullanımını, gelen mesaj sayısını yazar. Ayarlar'dan kapatılır.
- **Gece Kipi**: Seçilen saatlerde (başta 23:00-07:00) panele 5 dakika dokunulmazsa yalnız saat ve çalan parça siyah zeminde kısık ışıkta kalır, öbür kartlar durur. Tıklama, tuş ya da saati gelen görev paneli açar. Alttaki ay düğmesi hemen karartır; Ayarlar'dan kapatılır.
- **Ctrl+Alt+F7**: Paneli oyundan çıkmadan gizler ya da gösterir.
- **Ses ve Mikrofon**: Ses düzeyi, hoparlör ve mikrofon susturma tek tıkla.
- **Uygulama Sesleri**: Medya kartındaki kaydırıcı düğmesi oyunun, Discord'un ve müziğin sesini ayrı ayrı ayarlatır. Ses çıkaranlar üstte durur; liste yalnız açıkken okunur.
- **Saatli Görev**: `18:30 toplantı` yazınca görev saatinde öne çıkar ve ses çalar. Başına gün de yazılır: `yarın 10:00 dişçi`, `5 Ocak kira`, `cuma 15:00 sınav`. `10 dk sonra çay` süre tutar, `her gün 09:00 ilaç` ve `her pazartesi 10:00 ders` tekrar eder: işaretleyince sıradaki güne geçer. Aylık olanı `her ayın 5'i kira` diye yazılır. Göreve tıklayınca düzenlenir, silinen görev 6 saniye içinde geri alınır. Saatsiz görev gününde vurgulanır, ses çalmaz.
- **Suyla Dolan Odak Sayacı**: 15, 25 ya da 50 dakika seç; süre ilerledikçe saat kartı suyla dolar. Yanlış dokunuş odağı silmez, bitirmek için çarpı basılı tutulur. Kartı taşırsan su çalkalanır, süre bitince kısa bir ses çalar ve mola düğmesi çıkar; molada su yavaşça boşalır. Takvim, odaklandığın günleri süresine göre boyar ve ayın toplamını yazar.
- **Müziğe Tepki Veren Cam**: Çalan sesin düzeyine göre camın kenarları albüm kapağının renginde parlar. Ses kaydedilmez, yalnız düzeyi okunur; Ayarlar'dan kapatılır.
- **Uygulama Destesi**: Alttaki desteye 10 uygulamaya kadar kısayol ekle, tek tıkla aç.
- **Kendi Fotoğrafın**: Duvar kâğıdı olarak kendi fotoğrafını seç; cam onu kırar ve bulanıklaştırır, yazılar okunaklı kalır.
- **Türkçe ve İngilizce**: Dil Windows'tan gelir, Ayarlar'dan değişir.
- **Saat, Tarih ve Hava Durumu**: Büyük rakamlı saat (rakam değişim geçişli), hafta bilgisi, Open-Meteo verisiyle anlık hava (santigrat ya da fahrenayt), yağmur ya da kar başlayacaksa saati, havaya tıklayınca açılan 6 saatlik ve 6 günlük tahmin. Tarihe tıklayınca aylık takvim açılır; güne tıklayınca o güne görev yazılır, görevli günler noktalıdır.
- **Camda Hava**: Dışarıda yağmur varken camlarda damlalar, karda ya da sıfırın altında kenarlarda buz görünür. Kart taşınınca damlalar da taşınır. Hareketsiz durur, boşta yük getirmez; ayarlardan kapatılır.
- **Sistem İzleme**: `sysinfo` ile düşük yükte işlemci, bellek, disk ölçümleri, Windows sayaçlarından ekran kartı kullanımı (marka ayırmaz), çizgi grafik ve canlı indirme/yükleme hızı. "Ayrıntı" düğmesi ağ hızını, diski ve en çok yoran uygulamaları gösterir; liste yalnız açıkken okunur. Disk %90 dolunca kendiliğinden görünür.
- **Claude Hakkı ve Oturumlar**: 5 saatlik ve haftalık haktan ne kadar kaldığı, ne zaman yenileneceği, bu hızla erken bitip bitmeyeceği, o an çalışan Claude Code oturumlarının ne yaptığı ve hangisinin bitirdiği. Bir dakikadan uzun iş bitince ya da senden yanıt beklenince alt çubukta haber verir.
- **Claude Code Kullanımı**: `~/.claude/projects/**/*.jsonl` günlüklerini satır satır okur, mesaj kimliğine göre tekilleştirir ve değişmeyen dosyaları `mtime` ile önbellekler. Son 5 saati ve 7 günlük çubuk grafiği gösterir; bugün, önbellek ve modele göre dağılım "Ayrıntı" düğmesindedir.
- **Medya Denetimi**: Windows `GlobalSystemMediaTransportControlsSessionManager` (SMTC) ile çalan parça, sanatçı, albüm kapağı (renkleri karta yayılır), ilerleme çubuğu (oynatıcı izin veriyorsa tıklayıp sarılır) ve oynat/durdur/önceki/sonraki düğmeleri. Sözler düğmesiyle şarkının sözleri parçayla birlikte akar (LRCLIB, başta kapalı).
- **Görevler ve Hızlı Not**: `localStorage` üzerinde kendiliğinden kaydedilen yapılacaklar listesi ve not defteri. Ayarlar'dan görev, not ve ayarların yedeği tek dosyaya alınır, geri yüklenir.
- **Discord Sunucu Özeti**: Sunucu kimliği girilirse Mesajlar kartında çevrimiçi üyelerin sayısı ve adları görünür.
- **Cam Görünüm ve 6 Tema**: Buzlu cam, kenar kırılması ve ışık tek bir WebGL geçişinde çizilir; yeni tema seçildiği düğmeden dalga gibi yayılır. Temalar: Gece, Gündüz, Okyanus, Gün Batımı, Orman ve Grafit. Duvar kâğıdının ışığı şehrindeki gün doğumu ve batımını izler: sabah soldan doğar, akşam sağda ısınır, gece kısılır.
- **Sürüklenebilir Kartlar**: Bir kartı basılı tutup sürükleyince cam esner, komşu camlara damla gibi yapışır ve bırakıldığında yer değiştirir. Klavyede: kartı seç, Alt + sol veya sağ ok. Düzen kaydedilir, Ayarlar'dan sıfırlanır. Şerit ekranda (1920x480 gibi) kartlar tek sıraya, dik ekranda iki sütuna dizilir.
- **Akıllı Pencere ve Tepsi**: İkincil monitörde kenarlıksız tam ekran, tek monitörde normal pencere; sistem tepsisinden göster/gizle, tek örnek çalışma, Windows ile otomatik başlatma.
- **Düşük Kaynak Tüketimi**: Yaklaşık 300-370 MB RAM (WebView2 dahil), boşta %1 altında işlemci; cam yalnız bir şey hareket ederken, en çok 90 kare/sn ve yalnız değişen yerde çizilir; üzerinde gezinen fare camı yeniden çizdirmez. Panelin o anki tüketimi Ayarlar'da yazar. Framework veya bundler yok, arka plan HTTP sunucusu yok, `backdrop-filter` veya sürekli çalışan `requestAnimationFrame` döngüsü yok; pencere gizlendiğinde tüm yoklama ve animasyonlar durur.

## Kaynaktan Derleme

Gereksinimler:
- Windows 10 veya 11 (WebView2 çalışma zamanı)
- [Rust](https://rustup.rs/) (1.77+) ve MSVC build tools

`tauri-cli` veya Node.js gerekmez:

```powershell
cd src-tauri
cargo test
cargo build --release
```

Derlenen tek ikili dosya `src-tauri/target/release/otherscreen.exe` konumunda oluşur. Arayüz testleri için Node.js 22+ ile `node --test tests/modules.test.mjs` çalıştırılır.

## Gizlilik

OtherScreen telemetri, analiz veya üçüncü parti izleme içermez. Veri akışı yalnızca aşağıdaki kalemlerle sınırlıdır:

| Veri | Hedef | Açıklama |
| --- | --- | --- |
| Sistem (CPU, RAM, disk, ağ) | Yalnız yerel | Makineden dışarı çıkmaz. |
| Medya bilgisi ve albüm kapağı | Yalnız yerel | Windows SMTC API'sinden okunur; sözler düğmesi açılmadıkça dışarı gönderilmez. |
| Claude Code token kayıtları ve çalışan oturumlar | Yalnız yerel | `~/.claude/projects` ve `~/.claude/sessions` altından okunur, hiçbir sunucuya gönderilmez. |
| Claude kalan hakkı | Claude Code'un kendisi | Bilgisayardaki `claude -p /usage` komutu çalıştırılır; model kullanmaz, giriş anahtarı okunmaz. |
| Görevler, notlar, tema/ayarlar | Yalnız yerel | `localStorage` ve uygulama yapılandırma klasöründe tutulur. |
| Ses düzeyi | Yalnız yerel | Hoparlörün anlık tepe değeri ve ses kullanan uygulamaların adı okunur; ses kaydedilmez. |
| Duvar kâğıdı fotoğrafı, uygulama kısayolları | Yalnız yerel | Fotoğraf IndexedDB'de, kısayollar `localStorage` içinde tutulur. |
| Bildirimler | Yalnız yerel | Windows izniyle okunur, yalnız bellekte tutulur; diske yazılmaz, gönderilmez. Discord hesabına ya da jetonuna dokunulmaz. |
| Açık pencerelerin başlıkları | Yalnız yerel | Hızlı aramada pencere seçmek için okunur. |
| Google araması | Varsayılan tarayıcı | Yalnız aramada "Google'da ara" seçilince açılır. |
| Hava durumu şehir adı | `geocoding-api.open-meteo.com`, `api.open-meteo.com` | Yalnızca seçilen şehir için hava bilgisi çekmek amacıyla gönderilir. |
| Çalan parçanın adı, sanatçısı ve süresi | `lrclib.net` | Yalnız Medya kartındaki sözler düğmesi açıkken, eş zamanlı söz bulmak için gönderilir. Düğme başta kapalıdır. |
| Discord sunucu kimliği | `discord.com` | Yalnızca kullanıcı sunucu kimliği tanımladığında genel `widget.json` okunur. |

İçerik Güvenlik Politikası (CSP), ağ isteklerini yalnızca yukarıdaki Open-Meteo, LRCLIB ve Discord adresleriyle sınırlar.

## Katkı

Fikir, hata bildirimi ve PR gönderebilirsin. Önce [CONTRIBUTING.md](CONTRIBUTING.md) dosyasına bak (İngilizce).

## Lisans

[MIT](LICENSE)
