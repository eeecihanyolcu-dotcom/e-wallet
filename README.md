# 💳 e-Cüzdan & Nakit Akışı Öngörü (`ia_gen`)

Kurulum gerektirmeyen, taşınabilir ve **Google Drive** uyumlu kişisel bütçe, kredi kartı ekstre tahmini ve 6 aylık nakit akışı uygulaması.

## Hızlı Başlangıç
- Klasördeki **`index.html`** dosyasına çift tıklayıp Chrome veya Edge ile açmanız yeterli (sunucu veya kurulum gerekmez).
- İlk açılışta özellikleri görebilmeniz için örnek veriler gelir; kendi bütçenize geçmek için **☁️ Google Drive & Yedek → 🧹 Kendi Verilerimle Sıfırdan Başla** butonuna basabilirsiniz.

## Özellikler
- **Maaş, Sabit Ödemeler, Krediler & Tik Listesi:** Ödeme yaptıkça tek tıkla **Ödendi ✅** işaretleyin, kalan nakit anında güncellensin.
- **Kesilmemiş KK Ekstre Öngörüsü:** Harcama tarihini kartın **hesap kesim günüyle** otomatik karşılaştırır; kesim gününden önceyse **bu ayki**, sonraysa **gelecek ayki** tahmini ekstreye yansıtır.
- **🔮 "Ya Alırsam?" Simülatörü:** Kaydetmeden bir alışverişin (peşin veya 2–12 taksit, bugün veya kesim günü sonrası) önümüzdeki 6 aylık nakit akışına etkisini test edin.
- **📈 6 Aylık Nakit Akışı & Biten Taksit Takvimi:** Hangi ay hangi kredi/taksitin bittiğini ve bütçenizde açılacak rahatlamayı görün.
- **🪙 Çoklu Para Birimi & Net Servet:** TL, USD, EUR ve Gram Altın birikimleri + güncel kurlarla toplam Net Servet hesabı.

## Google Drive Veri Merkezi (3 Yol)
1. **Google Drive Masaüstü Canlı Dosya (En Kolay):** Üstteki **☁️ Drive Dosyası Bağla** butonuyla Google Drive klasörünüzde bir `butce_data.json` oluşturun/açın; her değişiklik anında Drive'a yazılır.
2. **Taşınabilir JSON:** **💾 JSON İndir / Yükle** ile her cihazda yedekleyin.
3. **Telefon + PC Canlı Bulut Senkronu:** `drive_sync_script.gs` dosyasını [script.google.com](https://script.google.com) üzerinde yayınlayıp URL'yi uygulamadaki **☁️ Google Drive & Yedek** sekmesine girin.
