/**
 * e-Cüzdan & Nakit Öngörü — Kişisel Google Drive Senkron Köprüsü + Güvenlik Logu
 *
 * Kurulum (tek seferlik ~2 dakika):
 * 1. https://script.google.com adresinde "Yeni Proje" açın (veya mevcut projenizi güncelleyin).
 * 2. Bu dosyanın tamamını yapıştırın ve SECRET_KEY değerini kendi güçlü şifrenizle değiştirin.
 * 3. Sağ üstten "Dağıt (Deploy)" -> "Yeni Dağıtım" (veya "Dağıtımları yönet" -> Yeni sürüm) -> Web Uygulaması:
 *    - Yürütme kimliği: "Ben (Me)"
 *    - Erişim: "Herkes (Anyone)" (veriniz SECRET_KEY şifrenizle korunur!)
 * 4. Çıkan Web App URL'sini ve şifrenizi uygulamadaki "Google Drive & Yedek" sekmesine yapıştırın.
 *
 * Güvenlik Özellikleri:
 * - Sabit dosya adı (sadece ia_gen_ewallet_data.json dosyasına erişir).
 * - Yanlış PIN / yetkisiz erişim denemelerini "ia_gen_ewallet_security_log.json" dosyasına kaydeder.
 * - Hatalı PIN denemesinde kendi e-posta adresinize anında güvenlik uyarısı gönderir (15 dk spam korumalı).
 */

const FILE_NAME = "ia_gen_ewallet_data.json";
const SEC_LOG_FILE = "ia_gen_ewallet_security_log.json";
const SECRET_KEY = "BURAYA_KENDI_SIFRENI_YAZ"; // En az 10-12 karakter güçlü PIN kullanın!
const ALERT_COOLDOWN_MS = 15 * 60 * 1000; // 15 dakikada en fazla 1 uyarı e-postası

function getOrCreateFile(name, defaultContent) {
  const files = DriveApp.getFilesByName(name);
  if (files.hasNext()) return files.next();
  return DriveApp.createFile(name, defaultContent || "{}", MimeType.PLAIN_TEXT);
}

function jsonOut(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function logUnauthorizedAttempt(method, detail) {
  const nowISO = new Date().toISOString();
  try {
    const logFile = getOrCreateFile(SEC_LOG_FILE, "[]");
    let logs = [];
    try {
      logs = JSON.parse(logFile.getBlob().getDataAsString("UTF-8") || "[]");
      if (!Array.isArray(logs)) logs = [];
    } catch (_) {
      logs = [];
    }
    logs.unshift({
      timestamp: nowISO,
      method: method,
      event: "INVALID_PIN",
      detail: detail || "Hatalı veya boş PIN denemesi"
    });
    if (logs.length > 200) logs = logs.slice(0, 200);
    logFile.setContent(JSON.stringify(logs, null, 2));

    // E-posta uyarısı (15 dk cooldown ile spam korumalı)
    const props = PropertiesService.getScriptProperties();
    const lastAlert = Number(props.getProperty("LAST_SEC_ALERT_MS") || "0");
    const nowMs = Date.now();
    if (nowMs - lastAlert > ALERT_COOLDOWN_MS) {
      const email = Session.getEffectiveUser().getEmail();
      if (email) {
        MailApp.sendEmail({
          to: email,
          subject: "⚠️ [e-Cüzdan Güvenlik Uyarısı] Yetkisiz / Hatalı PIN Denemesi",
          body:
            "Merhaba,\n\n" +
            "e-Cüzdan Google Drive senkron adresinize geçersiz bir PIN ile erişim denemesi tespit edildi.\n\n" +
            "• Tarih (UTC): " + nowISO + "\n" +
            "• İstek Türü: " + method + "\n" +
            "• Detay: " + (detail || "Geçersiz PIN") + "\n" +
            "• Toplam Kayıtlı Olay: " + logs.length + "\n\n" +
            "Eğer bu denemeyi siz yapmadıysanız Google Apps Script üzerinden SECRET_KEY şifrenizi hemen değiştirmeniz önerilir.\n" +
            "Tüm güvenlik kayıtları Google Drive'ınızdaki '" + SEC_LOG_FILE + "' dosyasında tutulmaktadır."
        });
        props.setProperty("LAST_SEC_ALERT_MS", String(nowMs));
      }
    }
  } catch (_) {
    // Loglama hatası ana yanıtı bozmamalı
  }
}

function doGet(e) {
  const secret = (e && e.parameter && e.parameter.secret) || "";
  if (SECRET_KEY && secret !== SECRET_KEY) {
    logUnauthorizedAttempt("GET", secret ? "Yanlış PIN (" + secret.length + " karakter)" : "Boş PIN");
    return jsonOut({ ok: false, error: "Geçersiz erişim şifresi (PIN)." });
  }
  try {
    const action = (e && e.parameter && e.parameter.action) || "data";
    if (action === "security_log") {
      const logFile = getOrCreateFile(SEC_LOG_FILE, "[]");
      const logs = JSON.parse(logFile.getBlob().getDataAsString("UTF-8") || "[]");
      return jsonOut({ ok: true, logs: logs, count: logs.length });
    }
    const file = getOrCreateFile(FILE_NAME, "{}");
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
      logUnauthorizedAttempt("POST", payload.secret ? "Yanlış PIN (" + String(payload.secret).length + " karakter)" : "Boş PIN");
      return jsonOut({ ok: false, error: "Geçersiz erişim şifresi (PIN)." });
    }
    if (!payload.data || typeof payload.data !== "object") {
      return jsonOut({ ok: false, error: "Kaydedilecek veri bulunamadı." });
    }
    const file = getOrCreateFile(FILE_NAME, "{}");
    file.setContent(JSON.stringify(payload.data, null, 2));
    return jsonOut({ ok: true, savedAt: new Date().toISOString() });
  } catch (err) {
    logUnauthorizedAttempt("POST", "Geçersiz JSON gövdesi");
    return jsonOut({ ok: false, error: String(err) });
  }
}
