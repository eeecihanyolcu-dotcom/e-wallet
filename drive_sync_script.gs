/**
 * e-Cüzdan & Nakit Öngörü — Kişisel Google Drive Senkron Köprüsü
 *
 * Kurulum (tek seferlik ~2 dakika):
 * 1. https://script.google.com adresinde "Yeni Proje" açın.
 * 2. Bu dosyanın tamamını yapıştırın ve SECRET_KEY değerini kendi şifrenizle değiştirin.
 * 3. Sağ üstten "Dağıt (Deploy)" -> "Yeni Dağıtım (New Deployment)" -> Tür: "Web Uygulaması (Web App)".
 *    - Yürütme kimliği: "Ben (Me)"
 *    - Erişim: "Herkes (Anyone)" (veriniz SECRET_KEY şifrenizle korunur!)
 * 4. Çıkan Web App URL'sini ve şifrenizi uygulamadaki "Google Drive & Yedek" sekmesine yapıştırın.
 *
 * Veriler doğrudan kendi Google Drive'ınızda "ia_gen_ewallet_data.json" dosyasında saklanır.
 */

const FILE_NAME = "ia_gen_ewallet_data.json";
const SECRET_KEY = "BURAYA_KENDI_SIFRENI_YAZ"; // Uygulamadaki PIN ile ayni olmali

function getOrCreateFile() {
  const files = DriveApp.getFilesByName(FILE_NAME);
  if (files.hasNext()) {
    return files.next();
  }
  return DriveApp.createFile(FILE_NAME, "{}", MimeType.PLAIN_TEXT);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const secret = (e && e.parameter && e.parameter.secret) || "";
  if (SECRET_KEY && secret !== SECRET_KEY) {
    return jsonOut({ ok: false, error: "Geçersiz erişim şifresi (PIN)." });
  }
  try {
    const file = getOrCreateFile();
    const text = file.getBlob().getDataAsString("UTF-8");
    const parsed = text && text.trim() !== "{}" ? JSON.parse(text) : null;
    return jsonOut({ ok: true, data: parsed, fileName: FILE_NAME });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    const payload = JSON.parse((e && e.postData && e.postData.contents) || "{}");
    if (SECRET_KEY && payload.secret !== SECRET_KEY) {
      return jsonOut({ ok: false, error: "Geçersiz erişim şifresi (PIN)." });
    }
    if (!payload.data || typeof payload.data !== "object") {
      return jsonOut({ ok: false, error: "Kaydedilecek veri bulunamadı." });
    }
    const file = getOrCreateFile();
    file.setContent(JSON.stringify(payload.data, null, 2));
    return jsonOut({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    return jsonOut({ ok: false, error: String(err) });
  }
}
