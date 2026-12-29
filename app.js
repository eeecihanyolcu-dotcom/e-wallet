/**
 * E-Cüzdan & Aylık Ödeme Takibi — Sadeleştirilmiş Arayüz Kontrolcüsü (app.js)
 * Odak: Aylık maaş, sabit ödemeler, krediler, 4 KK ekstresi (ödendi ✅ takibi) ve ay sonu kalan/eksik öngörüsü.
 */
(function () {
  "use strict";

  const FE = window.FinanceEngine;
  const STORAGE_KEY = "ia_gen_ewallet_v3";

  const COOP_COLS_KEY = "ia_gen_coop_cols_v1";
  const COOP_COL_DEFS = [
    { key: "idx", label: "#", num: false, cls: "col-idx", def: false },
    { key: "period", label: "Dönem / Vade", num: false, def: true },
    { key: "label", label: "Tür / Açıklama", num: false, def: false },
    { key: "sched", label: "Planlanan (₺)", num: true, def: true },
    { key: "payDate", label: "Ödeme Tarihi", num: false, def: true },
    { key: "paid", label: "Ödenen (₺)", num: true, def: true },
    { key: "eurRate", label: "EUR Kur", num: true, def: true },
    { key: "eur", label: "Tutar (€)", num: true, def: true },
    { key: "usd", label: "Tutar ($)", num: true, def: true },
    { key: "gold", label: "Altın (gr)", num: true, def: false },
    { key: "rem", label: "Kalan Anapara (₺)", num: true, def: false },
    { key: "remTotal", label: "Total Kalan (₺)", num: true, def: true },
    { key: "taz", label: "Tazminat (₺)", num: true, def: true },
    { key: "status", label: "Durum", num: false, def: true }
  ];

  function loadCoopCols() {
    const defMap = {};
    COOP_COL_DEFS.forEach((c) => { defMap[c.key] = c.def; });
    try {
      const saved = JSON.parse(localStorage.getItem(COOP_COLS_KEY) || "null");
      if (saved && typeof saved === "object") return Object.assign(defMap, saved);
    } catch (_) {}
    return defMap;
  }

  let coopVisibleCols = loadCoopCols();
  function saveCoopCols() {
    try { localStorage.setItem(COOP_COLS_KEY, JSON.stringify(coopVisibleCols)); } catch (_) {}
  }

  let state = loadLocalState();
  let viewingMonth = state.activeMonth;
  let selectedHistoryYear = "ALL";
  let coopFilter = "ALL";
  let coopChartMode = "eur";
  let coopAsOf = FE.todayISO();
  let fileHandle = null;
  let autoPushTimer = null;
  let isSyncingDrive = false;

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str == null ? "" : str).replace(/[&<>"']/g, (m) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[m]));
  }

  function showToast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.style.display = "block";
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => { t.style.display = "none"; }, 2800);
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return FE.validateAndMigrateData(JSON.parse(raw));
    } catch (_) {}
    return FE.createSampleData();
  }

  async function saveState(silent) {
    state.updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {}

    if (fileHandle) {
      try {
        const writable = await fileHandle.createWritable();
        await writable.write(JSON.stringify(state, null, 2));
        await writable.close();
        updateSyncBadge(`☁️ Drive Bağlı: ${fileHandle.name}`, "green");
      } catch (_) {
        updateSyncBadge("⚠️ Dosya yazma izni yenilenmeli", "amber");
        if (!silent) showToast("Bağlı dosyaya yazılamadı — tekrar bağlayabilirsin.");
      }
    } else if (state.driveSync && state.driveSync.appsScriptUrl && state.driveSync.secretKey) {
      updateSyncBadge("☁️ Drive senkron bekleniyor...", "amber");
      scheduleAutoDrivePush();
    } else {
      updateSyncBadge("● Tarayıcıda Kayıtlı", "");
    }
  }

  function scheduleAutoDrivePush() {
    clearTimeout(autoPushTimer);
    autoPushTimer = setTimeout(() => {
      autoDrivePushSilent();
    }, 2000);
  }

  async function autoDrivePushSilent() {
    const ds = state.driveSync || {};
    if (!ds.appsScriptUrl || !ds.secretKey || isSyncingDrive) return;
    isSyncingDrive = true;
    try {
      const res = await fetch(ds.appsScriptUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ secret: ds.secretKey, data: state })
      });
      const json = await res.json();
      if (json && json.ok) {
        const now = new Date();
        const hhmm = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
        updateSyncBadge(`☁️ Drive Otomatik Kayıt (${hhmm})`, "green");
      } else {
        updateSyncBadge("⚠️ Drive senkron hatası", "amber");
      }
    } catch (_) {
      updateSyncBadge("⚠️ Drive çevrimdışı (yerelde kayıtlı)", "amber");
    } finally {
      isSyncingDrive = false;
    }
  }

  async function autoDrivePullOnStartup() {
    const ds = state.driveSync || {};
    if (!ds.appsScriptUrl || !ds.secretKey || isSyncingDrive) return;
    isSyncingDrive = true;
    try {
      const res = await fetch(`${ds.appsScriptUrl}?secret=${encodeURIComponent(ds.secretKey)}`);
      const json = await res.json();
      if (json && json.ok && json.data) {
        const remoteTs = String(json.data.updatedAt || "");
        const localTs = String(state.updatedAt || "");
        if (remoteTs && (!localTs || remoteTs > localTs)) {
          const keepSync = Object.assign({}, ds);
          state = FE.validateAndMigrateData(json.data);
          state.driveSync = keepSync;
          viewingMonth = state.activeMonth;
          try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (_) {}
          renderAll();
          updateSyncBadge("☁️ Drive Güncel", "green");
          showToast("☁️ Google Drive'dan en güncel verin otomatik çekildi!");
        } else {
          updateSyncBadge("☁️ Drive Senkron Aktif", "green");
        }
      }
    } catch (_) {
      // Sessizce yerelden devam et
    } finally {
      isSyncingDrive = false;
    }
  }

  function updateSyncBadge(text, variant) {
    const el = $("hdr-sync");
    el.textContent = text;
    el.className = "pill" + (variant ? " " + variant : "");
    const fs = $("fs-status");
    if (fs && fileHandle) {
      fs.innerHTML = `✅ <strong>${escapeHtml(fileHandle.name)}</strong> dosyasına canlı bağlısın! Yaptığın her değişiklik otomatik bu dosyaya kaydedilir.`;
    }
  }

  // -------------------------------------------------------------------------
  // Sekme Gecisleri
  // -------------------------------------------------------------------------
  document.querySelectorAll(".nav-tab").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.tab;
      document.querySelectorAll(".nav-tab").forEach((b) => b.classList.toggle("active", b === btn));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.id !== `tab-${target}`));
    };
  });

  // -------------------------------------------------------------------------
  // Ay Secici
  // -------------------------------------------------------------------------
  function getAllMonthKeys() {
    const set = new Set(Object.keys(state.monthlyLedger || {}));
    set.add(state.activeMonth);
    return Array.from(set).sort();
  }

  function renderMonthSelector() {
    const keys = getAllMonthKeys();
    if (!keys.includes(viewingMonth)) viewingMonth = state.activeMonth;
    const sel = $("hdr-month-select");
    sel.innerHTML = keys.slice().reverse().map((k) => {
      const tag = k === state.activeMonth ? " (Güncel)" : "";
      return `<option value="${k}" ${k === viewingMonth ? "selected" : ""}>${FE.formatMonthLabel(k)}${tag}</option>`;
    }).join("");

    const banner = $("past-month-banner");
    if (viewingMonth !== state.activeMonth) {
      banner.classList.remove("hidden");
      banner.innerHTML = `
        <span>📁 <strong>Geçmiş Ay Görünümü:</strong> ${FE.formatMonthLabel(viewingMonth)} — maaş ve tüm kalemleri düzenleyebilirsin.</span>
        <button id="btn-back-active" class="btn btn-primary btn-sm" type="button">Güncel Aya Dön (${FE.formatMonthLabel(state.activeMonth)})</button>
      `;
      $("btn-back-active").onclick = () => { viewingMonth = state.activeMonth; renderAll(); };
    } else {
      banner.classList.add("hidden");
    }
  }

  // -------------------------------------------------------------------------
  // Ana Render
  // -------------------------------------------------------------------------
  function renderAll() {
    const fc = FE.computeForecast(state, 6);
    const nw = FE.computeNetWorth(state);
    const m0 = fc.months[0];

    renderMonthSelector();
    $("salary-panel").classList.remove("hidden");

    const isPast = viewingMonth !== state.activeMonth && state.monthlyLedger && state.monthlyLedger[viewingMonth];
    if (isPast) {
      const rec = state.monthlyLedger[viewingMonth];
      renderPastMonthKokpit(rec);
      renderSalaryModule(rec.salary || {});
    } else {
      renderKPIs(m0, fc);
      renderSalaryModule(state.salary || {});
      renderChecklist(m0, fc);
    }

    renderForecastChart(fc);
    renderHistoryTab();
    renderManageTab(fc, nw);
    renderCooperativeTab();
    renderDriveFields();
    renderHistory();
  }

  function effectiveCardAmountForMonth0(card, fc) {
    const billed = Number(card.billedBalance) || 0;
    if (billed > 0) return { amount: billed, isEstimate: false };
    if (card.billedConfirmed) return { amount: 0, isEstimate: false };
    const cs = fc.cardSummaries[card.id];
    const avg5 = (state.useCardAvgForecast !== false && cs) ? (cs.avg5 || 0) : 0;
    return { amount: avg5, isEstimate: avg5 > 0 };
  }

  function renderKPIs(m0, fc) {
    // 4 kartin gercek veya tahmini (5 ay ort.) ekstre toplamini dahil et
    let extraCardEstimate = 0;
    (state.cards || []).forEach((c) => {
      const eff = effectiveCardAmountForMonth0(c, fc);
      if (eff.isEstimate) extraCardEstimate += eff.amount;
    });
    const totalOut = m0.totalOutflow + extraCardEstimate;
    const unpaidAll = m0.totalUnpaidKnown + extraCardEstimate;
    const net = m0.incomeTotal - totalOut;
    const netClass = net >= 0 ? "text-green" : "text-red";
    const netLabel = net >= 0 ? "Ay sonu tahmini artı bakiye" : "⚠️ Dikkat: Ay sonu eksik riski!";

    $("kpi-grid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Aylık Toplam Gelir</div>
        <div class="kpi-val text-blue">${FE.formatTRY(m0.incomeTotal)}</div>
        <div class="kpi-sub">Hesaba yatan: ${FE.formatTRY(m0.incomeReceived)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Ödenen Toplam</div>
        <div class="kpi-val text-green">${FE.formatTRY(m0.totalCommittedPaid)}</div>
        <div class="kpi-sub">Toplam yükümlülük: ${FE.formatTRY(totalOut)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Kalan Ödenecek</div>
        <div class="kpi-val text-amber">${FE.formatTRY(unpaidAll)}</div>
        <div class="kpi-sub">${extraCardEstimate > 0 ? "Tahmini KK ortalamaları dahil" : "Tüm tutarlar kesinleşmiş"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Ay Sonu Kalan / Eksik</div>
        <div class="kpi-val ${netClass}">${net >= 0 ? "+" : ""}${FE.formatTRY(net)}</div>
        <div class="kpi-sub">${netLabel}</div>
      </div>
    `;
  }

  function renderPastMonthKokpit(rec) {
    const sal = rec.salary || {};
    const inc = Number(rec.incomeTotal) || 0;
    const out = Number(rec.totalOutflow) || 0;
    const net = inc - out;
    const items = rec.items || [];
    const paidCount = items.filter((i) => i.paid !== false).length;

    $("kpi-grid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">${escapeHtml(FE.formatMonthLabel(rec.monthKey))} Gelir</div>
        <div class="kpi-val text-blue">${FE.formatTRY(inc)}</div>
        <div class="kpi-sub">Base: €${FE.formatNum(sal.base || 0)} · Kur: ${FE.formatNum(sal.kur || 0, 2)} ₺</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Toplam Ödemeler</div>
        <div class="kpi-val">${FE.formatTRY(out)}</div>
        <div class="kpi-sub">${paidCount} / ${items.length} kalem ödendi ✅</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Beklenen / Fark</div>
        <div class="kpi-val text-amber">${sal.beklenen ? FE.formatTRY(sal.beklenen) : "—"}</div>
        <div class="kpi-sub">Fark: ${sal.fark != null ? FE.formatTRY(sal.fark, true) : "—"}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Aylık Net Sonuç</div>
        <div class="kpi-val ${net >= 0 ? "text-green" : "text-red"}">${net >= 0 ? "+" : ""}${FE.formatTRY(net)}</div>
        <div class="kpi-sub">Geçmiş ay — tüm değerleri düzenleyebilirsin</div>
      </div>
    `;

    $("checklist-badge").textContent = `${paidCount} / ${items.length} Ödendi ✅`;
    const box = $("payment-checklist");
    box.innerHTML = items.length ? items.map((it, idx) => `
      <div class="check-item ${it.paid !== false ? "done" : ""}">
        <div class="check-left">
          <button type="button" class="check-btn" data-past-idx="${idx}">${it.paid !== false ? "✓" : ""}</button>
          <div>
            <div class="check-title">${escapeHtml(it.name)}</div>
            <div class="check-meta">${escapeHtml(it.kind || "Ödeme")}${it.day ? " · Ayın " + it.day + "'i" : ""}</div>
          </div>
        </div>
        <div class="check-right">
          <span class="amount-tag">-${FE.formatTRY(it.amount)}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-edit-past="${idx}" title="Düzenle">✏️</button>
        </div>
      </div>
    `).join("") : `<div style="color:var(--muted); font-size:0.86rem;">Bu ayda kayıtlı kalem yok.</div>`;

    box.querySelectorAll("[data-past-idx]").forEach((btn) => {
      btn.onclick = async () => {
        const i = Number(btn.dataset.pastIdx);
        if (rec.items[i]) {
          rec.items[i].paid = rec.items[i].paid === false ? true : false;
          await saveState(true);
          renderAll();
        }
      };
    });

    box.querySelectorAll("[data-edit-past]").forEach((btn) => {
      btn.onclick = () => {
        const i = Number(btn.dataset.editPast);
        const it = rec.items[i];
        if (!it) return;
        openEditModal(`${FE.formatMonthLabel(rec.monthKey)} — Kalemi Düzenle`, [
          { key: "name", label: "Kalem Adı", type: "text", value: it.name },
          { key: "amount", label: "Tutar (₺)", type: "number", step: "0.01", value: it.amount },
          { key: "day", label: "Ödeme Günü (1-31)", type: "number", value: it.day || "" }
        ], async (vals) => {
          it.name = String(vals.name || it.name).trim();
          it.amount = Number(vals.amount) || 0;
          it.day = vals.day ? Number(vals.day) : null;
          rec.totalOutflow = Math.round(rec.items.reduce((s, x) => s + (Number(x.amount) || 0), 0) * 100) / 100;
          rec.netCashFlow = Math.round(((Number(rec.incomeTotal) || 0) - rec.totalOutflow) * 100) / 100;
          await saveState();
          renderAll();
          showToast("Geçmiş ay kalemi güncellendi!");
        });
      };
    });
  }

  function renderSalaryModule(salObj) {
    const s = salObj || state.salary || {};
    if (document.activeElement !== $("sal-base")) $("sal-base").value = s.base || 0;
    if (document.activeElement !== $("sal-kur")) $("sal-kur").value = s.kur || 0;
    if (document.activeElement !== $("sal-mesai")) $("sal-mesai").value = s.mesai || 0;
    if (document.activeElement !== $("sal-mesai-mode")) $("sal-mesai-mode").value = s.mesaiMode || "hours";
    if (document.activeElement !== $("sal-yemek")) $("sal-yemek").value = s.yemek || 0;
    if (document.activeElement !== $("sal-yatan")) $("sal-yatan").value = s.yatan || "";

    const calc = FE.computeSalary(s);
    const farkCls = calc.fark > 0 ? "text-green" : calc.fark < 0 ? "text-red" : "";
    $("salary-summary").innerHTML = `
      <div class="salary-pill-box">
        <span>Base × Kur (€${FE.formatNum(calc.base)} × ${FE.formatNum(calc.kur, 2)})</span>
        <strong class="salary-val">${FE.formatTRY(calc.baseTRY, true)}</strong>
      </div>
      <div class="salary-pill-box">
        <span>Mesai (€${FE.formatNum(calc.ekstraEUR, 2)}) + Yemek</span>
        <strong class="salary-val">${FE.formatTRY(calc.mesaiTRY + calc.yemek, true)}</strong>
      </div>
      <div class="salary-pill-box">
        <span>Beklenen Toplam</span>
        <strong class="salary-val text-blue">${FE.formatTRY(calc.beklenen, true)}</strong>
      </div>
      <div class="salary-pill-box">
        <span>Fiilen Yatan</span>
        <strong class="salary-val text-green">${calc.hasYatan ? FE.formatTRY(calc.yatan, true) : "Henüz girilmedi"}</strong>
      </div>
      <div class="salary-pill-box">
        <span>Fark (Yatan − Beklenen)</span>
        <strong class="salary-val ${farkCls}">${calc.hasYatan ? (calc.fark >= 0 ? "+" : "") + FE.formatTRY(calc.fark, true) : "—"}</strong>
      </div>
    `;
  }

  function renderChecklist(m0, fc) {
    const items = [];

    const sal = FE.computeSalary(state.salary);
    if (sal.activeAmount > 0) {
      items.push({
        kind: "salary",
        id: "__salary__",
        day: (state.salary && state.salary.day) || 1,
        title: sal.hasYatan ? "💶 Maaş (Yatan)" : "💶 Maaş (Beklenen)",
        meta: `Ayın ${(state.salary && state.salary.day) || 1}'i · Beklenen: ${FE.formatTRY(sal.beklenen, true)}`,
        amount: sal.activeAmount,
        done: sal.received,
        isIncome: true
      });
    }

    (state.incomes || []).forEach((inc) => {
      if (inc.recurring === false && inc.month && inc.month !== state.activeMonth) return;
      items.push({
        kind: "income",
        id: inc.id,
        day: inc.day || 1,
        title: `💰 ${inc.name}`,
        meta: `Ek Gelir · Ayın ${inc.day || 1}'i`,
        amount: inc.amount,
        done: Boolean(inc.received),
        isIncome: true
      });
    });

    (state.fixedExpenses || []).forEach((fx) => {
      items.push({
        kind: "fixed",
        id: fx.id,
        day: fx.day || 10,
        title: fx.name,
        meta: `Sabit Ödeme · Ayın ${fx.day || 10}'i`,
        amount: fx.amount,
        done: Boolean(fx.paid)
      });
    });

    (state.loans || []).forEach((ln) => {
      if ((Number(ln.remainingInstallments) || 0) <= 0) return;
      items.push({
        kind: "loan",
        id: ln.id,
        day: ln.day || 20,
        title: `🏦 ${ln.name}`,
        meta: `Kredi · Kalan ${ln.remainingInstallments} taksit · Ayın ${ln.day || 20}'i`,
        amount: ln.monthlyPayment,
        done: Boolean(ln.paidThisMonth)
      });
    });

    (state.cards || []).forEach((c) => {
      const eff = effectiveCardAmountForMonth0(c, fc);
      const billed = Number(c.billedBalance) || 0;
      items.push({
        kind: "card_billed",
        id: c.id,
        day: c.dueDay || 4,
        title: `💳 ${c.name}`,
        meta: billed > 0
          ? `Ekstre · Son ödeme: Ayın ${c.dueDay || 4}'i`
          : c.billedConfirmed
            ? `Ekstre Kesinleşti: 0 ₺ ✅ · Son ödeme: Ayın ${c.dueDay || 4}'i`
            : eff.isEstimate
              ? `Tahmini (Son 5 ay ort.) · Son ödeme: Ayın ${c.dueDay || 4}'i`
              : `Ekstre: 0 ₺ · Son ödeme: Ayın ${c.dueDay || 4}'i`,
        amount: eff.amount,
        done: billed > 0 ? Boolean(c.billedPaid) : (c.billedConfirmed || eff.amount <= 0)
      });
    });

    items.sort((a, b) => {
      if (Boolean(a.isIncome) !== Boolean(b.isIncome)) return a.isIncome ? -1 : 1;
      return (a.day || 1) - (b.day || 1);
    });

    const payOnly = items.filter((x) => !x.isIncome);
    const paidCount = payOnly.filter((x) => x.done).length;
    $("checklist-badge").textContent = `${paidCount} / ${payOnly.length} Ödendi`;

    const box = $("payment-checklist");
    box.innerHTML = items.map((it) => `
      <div class="check-item ${it.done ? "done" : ""}">
        <div class="check-left">
          <button type="button" class="check-btn" data-kind="${it.kind}" data-id="${escapeHtml(it.id)}">${it.done ? "✓" : ""}</button>
          <div>
            <div class="check-title">${escapeHtml(it.title)}</div>
            <div class="check-meta">${escapeHtml(it.meta)}</div>
          </div>
        </div>
        <div class="check-right">
          <span class="amount-tag ${it.isIncome ? "text-green" : ""}">${it.isIncome ? "+" : "-"}${FE.formatTRY(it.amount)}</span>
          ${it.kind !== "salary" ? `<button type="button" class="btn btn-ghost btn-sm" data-edit-kind="${it.kind}" data-edit-id="${escapeHtml(it.id)}" title="Tutarı Düzenle">✏️</button>` : ""}
        </div>
      </div>
    `).join("");

    box.querySelectorAll("[data-edit-kind]").forEach((btn) => {
      btn.onclick = () => editActiveItem(btn.dataset.editKind, btn.dataset.editId);
    });

    box.querySelectorAll(".check-btn").forEach((btn) => {
      btn.onclick = async () => {
        const { kind, id } = btn.dataset;
        if (kind === "salary") {
          state.salary.received = !state.salary.received;
        } else if (kind === "income") {
          const obj = state.incomes.find((x) => x.id === id);
          if (obj) obj.received = !obj.received;
        } else if (kind === "fixed") {
          const obj = state.fixedExpenses.find((x) => x.id === id);
          if (obj) obj.paid = !obj.paid;
        } else if (kind === "loan") {
          const obj = state.loans.find((x) => x.id === id);
          if (obj) obj.paidThisMonth = !obj.paidThisMonth;
        } else if (kind === "card_billed") {
          const obj = state.cards.find((x) => x.id === id);
          if (obj) {
            // Eger tahmini 5 ay ortalamasi gorunuyorsa ve tik atilirsa o tutari kesinlestirip odendi isaretle
            if ((Number(obj.billedBalance) || 0) <= 0) {
              const eff = effectiveCardAmountForMonth0(obj, fc);
              if (eff.amount > 0) {
                obj.billedBalance = eff.amount;
                obj.billedPaid = true;
              }
            } else {
              obj.billedPaid = !obj.billedPaid;
            }
          }
        }
        await saveState(true);
        renderAll();
      };
    });
  }

  function renderForecastChart(fc) {
    const chk = $("chk-avg5-forecast");
    if (chk) chk.checked = state.useCardAvgForecast !== false;
    const maxVal = Math.max(1, ...fc.months.map((m) => Math.max(m.incomeTotal, m.totalOutflow)));

    $("forecast-chart").innerHTML = fc.months.map((m) => {
      const inH = Math.max(4, Math.round((m.incomeTotal / maxVal) * 124));
      const outH = Math.max(4, Math.round((m.totalOutflow / maxVal) * 124));
      const netCls = m.netCashFlow >= 0 ? "text-green" : "text-red";
      return `
        <div class="chart-col" title="${m.label} — Gelir: ${FE.formatTRY(m.incomeTotal)} | Ödeme: ${FE.formatTRY(m.totalOutflow)} | Net: ${FE.formatTRY(m.netCashFlow)}">
          <div class="bar-pair">
            <div class="bar-in" style="height:${inH}px"></div>
            <div class="bar-out" style="height:${outH}px"></div>
          </div>
          <div class="bar-month">${escapeHtml(m.shortLabel)}</div>
          <div class="bar-net ${netCls}">${m.netCashFlow >= 0 ? "+" : ""}${FE.formatNum(Math.round(m.netCashFlow / 1000))}b</div>
        </div>
      `;
    }).join("");

    const endings = [];
    fc.months.forEach((m) => {
      m.endingItems.forEach((e) => {
        endings.push(`<span class="ending-badge">🎉 ${escapeHtml(m.shortLabel)}: ${escapeHtml(e.name)} bitiyor (+${FE.formatTRY(e.freedAmount)}/ay)</span>`);
      });
    });
    $("ending-timeline").innerHTML = endings.length
      ? endings.join("")
      : `<span style="font-size:0.82rem; color:var(--muted);">Önümüzdeki 6 ayda biten kredi görünmüyor.</span>`;
  }

  function renderHistoryTab() {
    const ledger = state.monthlyLedger || {};
    const keys = Object.keys(ledger).sort().reverse();
    const years = Array.from(new Set(keys.map((k) => k.slice(0, 4)))).sort().reverse();
    const bar = $("year-filter-bar");
    bar.innerHTML = [`<button type="button" class="btn btn-sm ${selectedHistoryYear === "ALL" ? "btn-primary" : "btn-ghost"}" data-yr="ALL">Tümü (${keys.length})</button>`]
      .concat(years.map((y) => `<button type="button" class="btn btn-sm ${selectedHistoryYear === y ? "btn-primary" : "btn-ghost"}" data-yr="${y}">${y}</button>`))
      .join("");
    bar.querySelectorAll("[data-yr]").forEach((b) => {
      b.onclick = () => { selectedHistoryYear = b.dataset.yr; renderHistoryTab(); };
    });

    const filtered = selectedHistoryYear === "ALL" ? keys : keys.filter((k) => k.startsWith(selectedHistoryYear));
    let sumInc = 0, sumOut = 0, kurSum = 0, kurCnt = 0;
    filtered.forEach((k) => {
      const r = ledger[k];
      sumInc += Number(r.incomeTotal) || 0;
      sumOut += Number(r.totalOutflow) || 0;
      if (r.salary && Number(r.salary.kur) > 0) { kurSum += Number(r.salary.kur); kurCnt++; }
    });
    const sumNet = sumInc - sumOut;
    $("yearly-kpi-grid").innerHTML = `
      <div class="kpi-card"><div class="kpi-label">Seçili Dönem Gelir</div><div class="kpi-val text-blue">${FE.formatTRY(sumInc)}</div><div class="kpi-sub">${filtered.length} ay kayıtlı</div></div>
      <div class="kpi-card"><div class="kpi-label">Seçili Dönem Ödeme</div><div class="kpi-val text-amber">${FE.formatTRY(sumOut)}</div><div class="kpi-sub">Sabit + Kredi + KK</div></div>
      <div class="kpi-card"><div class="kpi-label">Seçili Dönem Net</div><div class="kpi-val ${sumNet >= 0 ? "text-green" : "text-red"}">${sumNet >= 0 ? "+" : ""}${FE.formatTRY(sumNet)}</div><div class="kpi-sub">Gelir − Ödeme</div></div>
      <div class="kpi-card"><div class="kpi-label">Ortalama EUR Kuru</div><div class="kpi-val">${kurCnt ? FE.formatNum(kurSum / kurCnt, 2) + " ₺" : "—"}</div><div class="kpi-sub">Ayın 25'i TCMB ort.</div></div>
    `;

    const tbody = $("ledger-table-body");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7" style="color:var(--muted);">Henüz geçmiş ay kaydı yok.</td></tr>`;
      return;
    }
    tbody.innerHTML = filtered.map((k) => {
      const r = ledger[k];
      const inc = Number(r.incomeTotal) || 0;
      const out = Number(r.totalOutflow) || 0;
      const net = inc - out;
      const s = r.salary || {};
      const allPaid = (r.items || []).every((i) => i.paid !== false);
      return `
        <tr style="cursor:pointer;" data-jump-month="${k}">
          <td><strong>${escapeHtml(FE.formatMonthLabel(k))}</strong></td>
          <td class="num">${s.base ? "€" + FE.formatNum(s.base) : "—"}</td>
          <td class="num">${s.kur ? FE.formatNum(s.kur, 2) + " ₺" : "—"}</td>
          <td class="num text-blue">${FE.formatTRY(inc)}</td>
          <td class="num">${FE.formatTRY(out)}</td>
          <td class="num"><strong class="${net >= 0 ? "text-green" : "text-red"}">${net >= 0 ? "+" : ""}${FE.formatTRY(net)}</strong></td>
          <td><span class="pill ${allPaid ? "green" : "amber"}">${allPaid ? "Ödendi ✅" : "Devam"}</span></td>
        </tr>
      `;
    }).join("");

    tbody.querySelectorAll("[data-jump-month]").forEach((tr) => {
      tr.onclick = () => {
        viewingMonth = tr.dataset.jumpMonth;
        document.querySelector('.nav-tab[data-tab="kokpit"]').click();
        renderAll();
      };
    });
  }

  function renderManageTab(fc, nw) {
    // 4 Kredi Karti (sade — sadece ekstre + son odeme + 5 ay ortalamasi, limit karmaşası yok!)
    const cards = state.cards || [];
    const cgrid = $("cards-simple-grid");
    cgrid.innerHTML = cards.length ? cards.map((c) => {
      const cs = fc.cardSummaries[c.id] || { avg5: 0, avg5Months: 5 };
      return `
        <div class="cc-card" style="background: linear-gradient(135deg, ${escapeHtml(c.color || "#2563EB")}, #0f172a);">
          <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:8px;">
            <div>
              <div style="font-size:1.05rem; font-weight:800;">💳 ${escapeHtml(c.name)}</div>
              <div style="font-size:0.78rem; opacity:0.85; margin-top:2px;">Son Ödeme: Ayın ${c.dueDay || 4}'i</div>
            </div>
            <div style="display:flex; gap:6px;">
              <button class="btn btn-sm btn-ghost" data-edit-card="${escapeHtml(c.id)}" type="button">✏️ Düzenle</button>
              <button class="btn btn-sm btn-danger" data-del-card="${escapeHtml(c.id)}" type="button">Sil</button>
            </div>
          </div>
          <div class="cc-metrics">
            <div class="cc-metric">
              <span>Bu Ay Ekstre ${c.billedPaid && c.billedBalance > 0 ? "(Ödendi ✅)" : ""}</span>
              <strong>${FE.formatTRY(c.billedBalance)}</strong>
            </div>
            <div class="cc-metric">
              <span>Gelecek Ay (Son ${cs.avg5Months || 5} Ay Ort.)</span>
              <strong style="color:#7dd3fc;">${FE.formatTRY(cs.avg5 || 0)}</strong>
            </div>
          </div>
        </div>
      `;
    }).join("") : `<div style="color:var(--muted); font-size:0.86rem;">Henüz kart eklenmemiş.</div>`;

    cgrid.querySelectorAll("[data-edit-card]").forEach((b) => {
      b.onclick = () => editActiveItem("card_billed", b.dataset.editCard);
    });
    cgrid.querySelectorAll("[data-del-card]").forEach((b) => {
      b.onclick = async () => {
        state.cards = state.cards.filter((x) => x.id !== b.dataset.delCard);
        await saveState(); renderAll(); showToast("Kart silindi.");
      };
    });

    // Sabitler
    $("fixed-list").innerHTML = (state.fixedExpenses || []).map((fx) => `
      <div class="check-item">
        <div>
          <div class="check-title">${escapeHtml(fx.name)}</div>
          <div class="check-meta">Ayın ${fx.day || 15}'i</div>
        </div>
        <div class="check-right">
          <strong>${FE.formatTRY(fx.amount)}</strong>
          <button class="btn btn-sm btn-ghost" data-edit-fix="${escapeHtml(fx.id)}" type="button">✏️</button>
          <button class="btn btn-sm btn-danger" data-del-fix="${escapeHtml(fx.id)}" type="button">Sil</button>
        </div>
      </div>
    `).join("") || `<div style="color:var(--muted); font-size:0.84rem;">Sabit ödeme yok.</div>`;
    $("fixed-list").querySelectorAll("[data-edit-fix]").forEach((b) => { b.onclick = () => editActiveItem("fixed", b.dataset.editFix); });
    $("fixed-list").querySelectorAll("[data-del-fix]").forEach((b) => {
      b.onclick = async () => { state.fixedExpenses = state.fixedExpenses.filter((x) => x.id !== b.dataset.delFix); await saveState(); renderAll(); };
    });

    // Krediler
    $("loans-list").innerHTML = (state.loans || []).map((ln) => `
      <div class="check-item">
        <div>
          <div class="check-title">${escapeHtml(ln.name)}</div>
          <div class="check-meta">Ayın ${ln.day || 28}'i · Kalan ${ln.remainingInstallments} ay</div>
        </div>
        <div class="check-right">
          <strong class="text-amber">${FE.formatTRY(ln.monthlyPayment)}/ay</strong>
          <button class="btn btn-sm btn-ghost" data-edit-loan="${escapeHtml(ln.id)}" type="button">✏️</button>
          <button class="btn btn-sm btn-danger" data-del-loan="${escapeHtml(ln.id)}" type="button">Sil</button>
        </div>
      </div>
    `).join("") || `<div style="color:var(--muted); font-size:0.84rem;">Aktif kredi yok.</div>`;
    $("loans-list").querySelectorAll("[data-edit-loan]").forEach((b) => { b.onclick = () => editActiveItem("loan", b.dataset.editLoan); });
    $("loans-list").querySelectorAll("[data-del-loan]").forEach((b) => {
      b.onclick = async () => { state.loans = state.loans.filter((x) => x.id !== b.dataset.delLoan); await saveState(); renderAll(); };
    });

    // Ek gelirler
    $("incomes-list").innerHTML = (state.incomes || []).map((inc) => `
      <div class="check-item">
        <div>
          <div class="check-title">${escapeHtml(inc.name)}</div>
          <div class="check-meta">${inc.recurring !== false ? "Her ay düzenli" : "Tek seferlik"}</div>
        </div>
        <div class="check-right">
          <strong class="text-green">+${FE.formatTRY(inc.amount)}</strong>
          <button class="btn btn-sm btn-ghost" data-edit-inc="${escapeHtml(inc.id)}" type="button">✏️</button>
          <button class="btn btn-sm btn-danger" data-del-inc="${escapeHtml(inc.id)}" type="button">Sil</button>
        </div>
      </div>
    `).join("") || `<div style="color:var(--muted); font-size:0.84rem;">Ek gelir yok.</div>`;
    $("incomes-list").querySelectorAll("[data-edit-inc]").forEach((b) => { b.onclick = () => editActiveItem("income", b.dataset.editInc); });
    $("incomes-list").querySelectorAll("[data-del-inc]").forEach((b) => {
      b.onclick = async () => { state.incomes = state.incomes.filter((x) => x.id !== b.dataset.delInc); await saveState(); renderAll(); };
    });

    // Varliklar ve kurlar
    $("as-try").value = state.assets.TRY || 0;
    $("as-usd").value = state.assets.USD || 0;
    $("as-eur").value = state.assets.EUR || 0;
    $("as-gold").value = state.assets.GOLD_GR || 0;
    $("rt-usd").value = state.rates.USD || 38.5;
    $("rt-eur").value = state.rates.EUR || 55.45;
    $("rt-gold").value = state.rates.GOLD_GR || 3450;

    $("networth-summary").innerHTML = `
      <div><strong>Toplam Birikim:</strong> <span class="text-green">${FE.formatTRY(nw.totalAssetsTRY)}</span>
      (TL: ${FE.formatTRY(nw.breakdownTRY.TRY)} · USD: ${FE.formatTRY(nw.breakdownTRY.USD)} · EUR: ${FE.formatTRY(nw.breakdownTRY.EUR)} · Altın: ${FE.formatTRY(nw.breakdownTRY.GOLD_GR)})</div>
      <div style="margin-top:4px;"><strong>Kalan Kredi &amp; Ekstre Borcu:</strong> <span class="text-red">${FE.formatTRY(nw.totalDebtTRY)}</span></div>
      <div style="margin-top:4px; font-size:0.95rem;"><strong>Net Durum:</strong> <span class="${nw.netWorthTRY >= 0 ? "text-green" : "text-red"}">${FE.formatTRY(nw.netWorthTRY)}</span></div>
    `;
  }

  function renderDriveFields() {
    $("gs-url").value = (state.driveSync && state.driveSync.appsScriptUrl) || "";
    $("gs-secret").value = (state.driveSync && state.driveSync.secretKey) || "";
  }

  function renderHistory() {
    const box = $("history-list");
    if (!box) return;
    const hist = state.monthHistory || [];
    if (!hist.length) {
      box.innerHTML = `<div style="font-size:0.82rem; color:var(--muted);">Yeni aya geçtikçe kapanan ayların özeti burada da listelenir.</div>`;
      return;
    }
    box.innerHTML = hist.map((h) => `
      <div class="check-item">
        <div>
          <div class="check-title">🗓️ ${escapeHtml(h.label)}</div>
          <div class="check-meta">Gelir: ${FE.formatTRY(h.incomeTotal)} · Ödeme: ${FE.formatTRY(h.totalOutflow)}</div>
        </div>
        <div class="check-right">
          <strong class="amount-tag ${h.netCashFlow >= 0 ? "text-green" : "text-red"}">${h.netCashFlow >= 0 ? "+" : ""}${FE.formatTRY(h.netCashFlow)}</strong>
        </div>
      </div>
    `).join("");
  }

  // -------------------------------------------------------------------------
  // Evrensel Duzenleme Modali (Limit gibi gereksiz alanlar yok!)
  // -------------------------------------------------------------------------
  let modalOnSave = null;
  function openEditModal(title, fields, onSave, onOpen) {
    modalOnSave = onSave;
    $("modal-title").textContent = title;
    $("modal-fields").innerHTML = fields.map((f) => {
      if (f.type === "select") {
        const opts = (f.options || []).map((o) =>
          `<option value="${escapeHtml(o.value)}" ${String(o.value) === String(f.value) ? "selected" : ""}>${escapeHtml(o.label)}</option>`
        ).join("");
        return `<label class="field">${escapeHtml(f.label)}<select name="${escapeHtml(f.key)}">${opts}</select></label>`;
      }
      return `
        <label class="field">${escapeHtml(f.label)}
          <input name="${escapeHtml(f.key)}" type="${escapeHtml(f.type || "text")}" ${f.step ? `step="${escapeHtml(f.step)}"` : ""} value="${escapeHtml(f.value)}" />
        </label>
      `;
    }).join("");
    $("edit-modal").classList.remove("hidden");
    if (typeof onOpen === "function") onOpen($("modal-fields"));
    const firstCtrl = $("modal-fields").querySelector("select, input");
    if (firstCtrl) firstCtrl.focus();
  }

  function closeEditModal() {
    $("edit-modal").classList.add("hidden");
    modalOnSave = null;
  }

  $("modal-cancel").onclick = closeEditModal;
  $("edit-modal").onclick = (e) => { if (e.target === $("edit-modal")) closeEditModal(); };
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") closeEditModal(); });
  $("modal-form").onsubmit = async (e) => {
    e.preventDefault();
    if (!modalOnSave) return;
    const vals = {};
    $("modal-fields").querySelectorAll("input, select").forEach((inp) => { vals[inp.name] = inp.value; });
    const fn = modalOnSave;
    closeEditModal();
    await fn(vals);
  };

  function editActiveItem(kind, id) {
    if (kind === "fixed") {
      const obj = state.fixedExpenses.find((x) => x.id === id);
      if (!obj) return;
      openEditModal("Sabit Ödemeyi Düzenle", [
        { key: "name", label: "Ödeme Adı", type: "text", value: obj.name },
        { key: "amount", label: "Tutar (₺)", type: "number", step: "0.01", value: obj.amount },
        { key: "day", label: "Ödeme Günü (1-31)", type: "number", value: obj.day || 15 }
      ], async (v) => {
        obj.name = String(v.name || obj.name).trim();
        obj.amount = Number(v.amount) || 0;
        obj.day = Math.max(1, Math.min(31, Number(v.day) || 15));
        await saveState(); renderAll(); showToast("Sabit ödeme güncellendi!");
      });
    } else if (kind === "loan") {
      const obj = state.loans.find((x) => x.id === id);
      if (!obj) return;
      openEditModal("Krediyi Düzenle", [
        { key: "name", label: "Kredi Adı", type: "text", value: obj.name },
        { key: "monthlyPayment", label: "Aylık Taksit (₺)", type: "number", step: "0.01", value: obj.monthlyPayment },
        { key: "remainingInstallments", label: "Kalan Taksit (Ay)", type: "number", value: obj.remainingInstallments },
        { key: "day", label: "Ödeme Günü (1-31)", type: "number", value: obj.day || 28 }
      ], async (v) => {
        obj.name = String(v.name || obj.name).trim();
        obj.monthlyPayment = Number(v.monthlyPayment) || 0;
        obj.remainingInstallments = Math.max(0, Number(v.remainingInstallments) || 0);
        obj.day = Math.max(1, Math.min(31, Number(v.day) || 28));
        await saveState(); renderAll(); showToast("Kredi güncellendi!");
      });
    } else if (kind === "card_billed") {
      const obj = state.cards.find((x) => x.id === id);
      if (!obj) return;
      openEditModal("Kredi Kartı Ekstresini Düzenle", [
        { key: "name", label: "Kart Adı", type: "text", value: obj.name },
        { key: "billedBalance", label: "Bu Ayki Ekstre Tutarı (₺ — 0 yazarsan 0 ₺ kesinleşir, boş bırakırsan 5 ay ort. tahmini gelir)", type: "number", step: "0.01", value: (obj.billedBalance > 0 || obj.billedConfirmed) ? obj.billedBalance : "" },
        { key: "dueDay", label: "Son Ödeme Günü (1-28)", type: "number", value: obj.dueDay || 4 }
      ], async (v) => {
        obj.name = String(v.name || obj.name).trim();
        const rawBal = String(v.billedBalance == null ? "" : v.billedBalance).trim();
        if (rawBal === "") {
          obj.billedBalance = 0;
          obj.billedConfirmed = false;
          obj.billedPaid = true;
        } else {
          obj.billedBalance = Math.max(0, Number(rawBal) || 0);
          obj.billedConfirmed = true;
          obj.billedPaid = obj.billedBalance <= 0;
        }
        obj.dueDay = Math.max(1, Math.min(28, Number(v.dueDay) || 4));
        await saveState(); renderAll();
        showToast(obj.billedConfirmed && obj.billedBalance === 0 ? "Kart ekstresi 0 ₺ olarak kesinleştirildi ✅" : "Kart ekstresi güncellendi!");
      });
    } else if (kind === "income") {
      const obj = state.incomes.find((x) => x.id === id);
      if (!obj) return;
      openEditModal("Ek Geliri Düzenle", [
        { key: "name", label: "Gelir Adı", type: "text", value: obj.name },
        { key: "amount", label: "Tutar (₺)", type: "number", step: "0.01", value: obj.amount },
        { key: "day", label: "Gün (1-31)", type: "number", value: obj.day || 1 }
      ], async (v) => {
        obj.name = String(v.name || obj.name).trim();
        obj.amount = Number(v.amount) || 0;
        obj.day = Math.max(1, Math.min(31, Number(v.day) || 1));
        await saveState(); renderAll(); showToast("Gelir güncellendi!");
      });
    }
  }

  // -------------------------------------------------------------------------
  // Etkilesimler
  // -------------------------------------------------------------------------
  $("hdr-month-select").onchange = (e) => { viewingMonth = e.target.value; renderAll(); };
  $("btn-month-prev").onclick = () => {
    const keys = getAllMonthKeys();
    const idx = keys.indexOf(viewingMonth);
    if (idx > 0) { viewingMonth = keys[idx - 1]; renderAll(); }
  };
  $("btn-month-next").onclick = () => {
    const keys = getAllMonthKeys();
    const idx = keys.indexOf(viewingMonth);
    if (idx >= 0 && idx < keys.length - 1) { viewingMonth = keys[idx + 1]; renderAll(); }
  };

  $("btn-privacy").onclick = () => {
    const on = document.body.classList.toggle("privacy-mode");
    $("btn-privacy").textContent = on ? "👁️ Göster" : "👁️ Gizle";
  };

  $("chk-avg5-forecast").onchange = async (e) => {
    state.useCardAvgForecast = e.target.checked;
    await saveState(true);
    renderAll();
    showToast(state.useCardAvgForecast ? "Son 5 ay KK ortalaması aktif!" : "5 ay KK ortalaması kapatıldı.");
  };

  async function applySalaryInputs(showMsg) {
    const newSal = {
      base: Number($("sal-base").value) || 0,
      kur: Number($("sal-kur").value) || 0,
      mesai: Number($("sal-mesai").value) || 0,
      mesaiMode: $("sal-mesai-mode").value || "hours",
      yemek: Number($("sal-yemek").value) || 0,
      yatan: Number($("sal-yatan").value) || 0
    };
    const isPast = viewingMonth !== state.activeMonth && state.monthlyLedger && state.monthlyLedger[viewingMonth];
    if (isPast) {
      const rec = state.monthlyLedger[viewingMonth];
      const calc = FE.computeSalary(newSal);
      rec.salary = Object.assign({}, rec.salary || {}, newSal, { beklenen: calc.beklenen, fark: calc.fark });
      rec.incomeTotal = calc.activeAmount;
      rec.netCashFlow = Math.round((rec.incomeTotal - (Number(rec.totalOutflow) || 0)) * 100) / 100;
    } else {
      state.salary = Object.assign({}, state.salary || {}, newSal);
      if (state.monthlyLedger && state.monthlyLedger[state.activeMonth]) {
        const rec = state.monthlyLedger[state.activeMonth];
        const calc = FE.computeSalary(state.salary);
        rec.salary = Object.assign({}, rec.salary || {}, newSal, { beklenen: calc.beklenen, fark: calc.fark });
        rec.incomeTotal = calc.activeAmount;
      }
    }
    await saveState(true);
    renderAll();
    if (showMsg) showToast("Maaş hesabı güncellendi!");
  }

  ["sal-base", "sal-kur", "sal-mesai", "sal-mesai-mode", "sal-yemek", "sal-yatan"].forEach((id) => {
    $(id).addEventListener("input", () => applySalaryInputs(false));
    $(id).addEventListener("change", () => applySalaryInputs(false));
  });
  $("btn-save-salary").onclick = () => applySalaryInputs(true);

  $("btn-add-card").onclick = async () => {
    const name = $("c-name").value.trim();
    const dueDay = Math.max(1, Math.min(28, Number($("c-due").value) || 4));
    const billedBalance = Number($("c-billed").value) || 0;
    const color = $("c-color").value;
    if (!name) { showToast("Kart adı yaz."); return; }
    state.cards.push({ id: FE.uid("card"), name, limit: 0, cutoffDay: 24, dueDay, billedBalance, billedPaid: billedBalance <= 0, color });
    $("c-name").value = ""; $("c-billed").value = "0";
    await saveState(); renderAll(); showToast(`${name} eklendi!`);
  };

  $("btn-add-inc").onclick = async () => {
    const name = $("inc-name").value.trim();
    const amount = Number($("inc-amount").value) || 0;
    const recurring = $("inc-rec").value === "true";
    if (!name || amount <= 0) { showToast("Gelir adı ve tutar gir."); return; }
    state.incomes.push({ id: FE.uid("inc"), name, amount, day: 1, recurring, month: recurring ? undefined : state.activeMonth, received: false });
    $("inc-name").value = ""; $("inc-amount").value = "";
    await saveState(); renderAll(); showToast("Ek gelir eklendi!");
  };

  $("btn-add-fix").onclick = async () => {
    const name = $("fix-name").value.trim();
    const amount = Number($("fix-amount").value) || 0;
    const day = Number($("fix-day").value) || 15;
    if (!name || amount <= 0) { showToast("Ödeme adı ve tutar gir."); return; }
    state.fixedExpenses.push({ id: FE.uid("fix"), name, amount, day, paid: false });
    $("fix-name").value = ""; $("fix-amount").value = "";
    await saveState(); renderAll(); showToast("Sabit ödeme eklendi!");
  };

  $("btn-add-loan").onclick = async () => {
    const name = $("ln-name").value.trim();
    const monthlyPayment = Number($("ln-pay").value) || 0;
    const remainingInstallments = Math.max(1, Number($("ln-rem").value) || 1);
    const day = Number($("ln-day").value) || 28;
    if (!name || monthlyPayment <= 0) { showToast("Kredi adı ve aylık taksit gir."); return; }
    state.loans.push({ id: FE.uid("loan"), name, monthlyPayment, totalInstallments: remainingInstallments, remainingInstallments, day, paidThisMonth: false });
    $("ln-name").value = ""; $("ln-pay").value = "";
    await saveState(); renderAll(); showToast("Kredi eklendi!");
  };

  $("btn-save-assets").onclick = async () => {
    state.assets = {
      TRY: Number($("as-try").value) || 0,
      USD: Number($("as-usd").value) || 0,
      EUR: Number($("as-eur").value) || 0,
      GOLD_GR: Number($("as-gold").value) || 0
    };
    state.rates = {
      USD: Number($("rt-usd").value) || 38.5,
      EUR: Number($("rt-eur").value) || 55.45,
      GOLD_GR: Number($("rt-gold").value) || 3450
    };
    await saveState(); renderAll(); showToast("Varlık ve kurlar güncellendi!");
  };

  // -------------------------------------------------------------------------
  // Google Drive Dosya Baglama + JSON + Apps Script
  // -------------------------------------------------------------------------
  async function connectExistingDriveFile() {
    if (!window.showOpenFilePicker) {
      showToast("Bu tarayıcı doğrudan dosya bağlantısını desteklemiyor — JSON İndir/Yükle kullanabilirsin.");
      return;
    }
    try {
      const [handle] = await window.showOpenFilePicker({
        types: [{ description: "Bütçe JSON Dosyası", accept: { "application/json": [".json"] } }]
      });
      const file = await handle.getFile();
      const text = await file.text();
      state = FE.validateAndMigrateData(JSON.parse(text));
      viewingMonth = state.activeMonth;
      fileHandle = handle;
      await saveState(true);
      renderAll();
      showToast(`☁️ ${handle.name} yüklendi ve canlı bağlandı!`);
    } catch (_) {}
  }

  async function createNewDriveFile() {
    if (!window.showSaveFilePicker) { exportJSON(); return; }
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: "butce_data.json",
        types: [{ description: "Bütçe JSON Dosyası", accept: { "application/json": [".json"] } }]
      });
      fileHandle = handle;
      await saveState(false);
      showToast(`☁️ ${handle.name} oluşturuldu ve canlı bağlandı!`);
    } catch (_) {}
  }

  function exportJSON() {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `butce_data_${state.activeMonth}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast("JSON yedeği indirildi!");
  }

  $("btn-quick-drive").onclick = connectExistingDriveFile;
  $("btn-fs-open").onclick = connectExistingDriveFile;
  $("btn-fs-create").onclick = createNewDriveFile;
  $("btn-quick-export").onclick = exportJSON;
  $("btn-export-json").onclick = exportJSON;

  $("input-import-json").onchange = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      state = FE.validateAndMigrateData(parsed);
      viewingMonth = state.activeMonth;
      await saveState();
      renderAll();
      showToast("JSON dosyası yüklendi!");
    } catch (_) {
      showToast("Geçersiz JSON dosyası!");
    }
    e.target.value = "";
  };

  async function syncAppsScript(direction) {
    const url = $("gs-url").value.trim();
    const secret = $("gs-secret").value.trim();
    if (!url) { showToast("Önce Apps Script Web App URL'sini yapıştır."); return; }
    state.driveSync = { appsScriptUrl: url, secretKey: secret };
    await saveState(true);

    try {
      if (direction === "push") {
        const res = await fetch(url, {
          method: "POST",
          headers: { "Content-Type": "text/plain;charset=utf-8" },
          body: JSON.stringify({ secret, data: state })
        });
        const json = await res.json();
        showToast(json.ok ? "☁️ Verilerin Google Drive'a gönderildi!" : (json.error || "Gönderilemedi."));
      } else {
        const res = await fetch(`${url}?secret=${encodeURIComponent(secret)}`);
        const json = await res.json();
        if (json.ok && json.data) {
          state = FE.validateAndMigrateData(json.data);
          state.driveSync = { appsScriptUrl: url, secretKey: secret };
          viewingMonth = state.activeMonth;
          await saveState(true);
          renderAll();
          showToast("☁️ Güncel verilerin Google Drive'dan çekildi!");
        } else {
          showToast(json.error || "Drive'dan veri çekilemedi.");
        }
      }
    } catch (_) {
      showToast("Drive bağlantısı başarısız — URL ve yayın izinlerini kontrol et.");
    }
  }

  $("btn-gs-push").onclick = () => syncAppsScript("push");
  $("btn-gs-pull").onclick = () => syncAppsScript("pull");

  async function doAdvanceMonth() {
    const nextM = FE.formatMonthLabel(FE.addMonths(state.activeMonth, 1));
    if (!confirm(`${nextM} dönemine geçilsin mi?\n\n• Mevcut ay geçmişe kaydedilir\n• Sabit gider tikleri sıfırlanır\n• Kredi taksitleri 1 düşer\n• KK ekstreleri son 5 ay ortalamasıyla başlar`)) return;
    state = FE.advanceToNextMonth(state);
    viewingMonth = state.activeMonth;
    await saveState();
    renderAll();
    showToast(`🗓️ ${nextM} dönemine geçildi!`);
  }

  $("btn-next-month").onclick = doAdvanceMonth;
  $("btn-next-month-top").onclick = doAdvanceMonth;

  $("btn-reset-empty").onclick = async () => {
    if (!confirm("Tüm veriler temizlenip sıfırdan boş cüzdan açılsın mı?")) return;
    state = FE.createEmptyData();
    viewingMonth = state.activeMonth;
    await saveState();
    renderAll();
    showToast("Temiz cüzdan hazır!");
  };

  $("btn-load-sample").onclick = async () => {
    state = FE.createSampleData();
    viewingMonth = state.activeMonth;
    await saveState();
    renderAll();
    showToast("Örnek veriler yüklendi!");
  };

  // -------------------------------------------------------------------------
  // Kooperatif Ozel Sekmesi (Aylik Butceden %100 Izole)
  // -------------------------------------------------------------------------
  function formatDateTR(iso) {
    if (!iso || typeof iso !== "string") return "—";
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
  }

  function renderCooperativeTab() {
    if (!$("coop-table-body")) return;
    if (!state.cooperative) state.cooperative = FE.createEmptyCooperative();
    const coop = state.cooperative;

    if ($("coop-asof") && !$("coop-asof").value) $("coop-asof").value = coopAsOf;
    const asOf = ($("coop-asof") && $("coop-asof").value) || coopAsOf || FE.todayISO();
    coopAsOf = asOf;

    const simAmt = Number($("coop-sim-amt") && $("coop-sim-amt").value) || 0;
    const simDate = ($("coop-sim-date") && $("coop-sim-date").value) || asOf;
    const simRate = Number($("coop-sim-rate") && $("coop-sim-rate").value) || 0;

    const res = FE.computeCooperative(coop, asOf, {
      extraPaymentTL: simAmt > 0 ? simAmt : 0,
      extraPaymentDate: simDate,
      overrideMonthlyPct: simRate > 0 ? simRate : null
    });
    const t = res.totals;

    // Baslik
    const titleEl = $("coop-title");
    if (titleEl) {
      const unitTxt = coop.unit ? ` · ${coop.unit}` : "";
      titleEl.textContent = `🏗️ ${coop.projectName || "Kooperatif Ödeme Tablosu"}${unitTxt} (Bütçeden Bağımsız)`;
    }

    // Kurlar inputlari (sadece odakli degilse guncelle)
    const curR = coop.currentRates || { EUR: 55.5, USD: 47.5, GOLD_GR: 5200 };
    if (document.activeElement !== $("coop-rt-eur")) $("coop-rt-eur").value = curR.EUR;
    if (document.activeElement !== $("coop-rt-usd")) $("coop-rt-usd").value = curR.USD;
    if (document.activeElement !== $("coop-rt-gold")) $("coop-rt-gold").value = curR.GOLD_GR;

    // 1) KPI Kartlari
    const pctPaid = t.totalScheduledTL > 0 ? Math.round((t.totalPaidTL / t.totalScheduledTL) * 1000) / 10 : 0;
    $("coop-kpi-grid").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Toplam Ödenen / Planlanan</div>
        <div class="kpi-val text-green">${FE.formatTRY(t.totalPaidTL)}</div>
        <div class="kpi-sub">Toplam: ${FE.formatTRY(t.totalScheduledTL)} (%${FE.formatNum(pctPaid, 1)} tamamlandı)</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Ödenen Döviz &amp; Altın Karşılığı</div>
        <div class="kpi-val text-blue">€${FE.formatNum(t.totalPaidEUR, 0)}</div>
        <div class="kpi-sub">$${FE.formatNum(t.totalPaidUSD, 0)} · 🪙 ${FE.formatNum(t.totalPaidGOLD, 1)} gr Altın</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Kalan Anapara (Tüm Plan)</div>
        <div class="kpi-val text-amber">${FE.formatTRY(t.totalRemainingTL)}</div>
        <div class="kpi-sub">Güncel kurla: €${FE.formatNum(t.totalRemainingEUR, 0)} · 🪙 ${FE.formatNum(t.totalRemainingGOLD, 1)} gr</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Apsiyon Gecikme Tazminatı</div>
        <div class="kpi-val text-red">${FE.formatTRY(t.totalCalcTazminatTL, true)}</div>
        <div class="kpi-sub">Tahsil edilen: <strong class="text-green">${FE.formatTRY(t.totalPaidTazminatTL, true)}</strong> · Kalan faiz: <strong class="text-red">${FE.formatTRY(t.totalUnpaidTazminatTL, true)}</strong></div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Apsiyon Toplam Bakiye (${formatDateTR(asOf)})</div>
        <div class="kpi-val ${t.apsiyonBalanceTL > 0 ? "text-red" : "text-green"}">${FE.formatTRY(t.apsiyonBalanceTL, true)}</div>
        <div class="kpi-sub">${t.dailyAccruingTL > 0 ? `⚠️ Günlük +${FE.formatTRY(t.dailyAccruingTL, true)} işliyor` : "Aktif günlük faiz yok ✅"}</div>
      </div>
    `;

    // 2) Faiz Analiz & Dogrulama Seridi
    const auditRows = res.apsiyonAudit.filter((d) => d.tazTotal > 0 || d.recordedTazminatTL > 0);
    const diffPdf = Math.round((t.totalCalcTazminatTL - t.totalRecordedTazminatTL) * 100) / 100;
    const isPdfDate = asOf === "2026-12-24" && simAmt <= 0 && simRate <= 0;
    $("coop-interest-audit").innerHTML = `
      <div><strong>Hesap Tarihi:</strong> ${formatDateTR(asOf)} ${simAmt > 0 ? `· <span class="text-green">Simülasyon: +${FE.formatTRY(simAmt)} (${formatDateTR(simDate)})</span>` : ""}</div>
      <div style="margin-top:4px;">
        <strong>Toplam Tazminat:</strong> <span class="text-red coop-num">${FE.formatTRY(t.totalCalcTazminatTL, true)}</span>
        · <strong>Ödemelerden Kesilen (Ödenen):</strong> <span class="text-green coop-num">${FE.formatTRY(t.totalPaidTazminatTL, true)} ✅</span>
        · <strong>Kalan (Ödenmemiş) Faiz:</strong> <span class="text-red coop-num">${FE.formatTRY(t.totalUnpaidTazminatTL, true)}</span>
        ${isPdfDate ? ` · <span class="${Math.abs(diffPdf) < 0.05 ? "text-green" : "text-amber"}"><strong>${Math.abs(diffPdf) < 0.05 ? "✅ PDF ile 0,00 ₺ fark" : `PDF Fark: ${FE.formatTRY(diffPdf, true)}`}</strong></span>` : ""}
      </div>
      <div style="margin-top:5px; font-size:0.78rem; color:#fde68a;">
        ℹ️ <strong>Apsiyon Mantığı:</strong> Yaptığın banka ödemelerinden önce geçmiş faizler (<strong>${FE.formatTRY(t.totalPaidTazminatTL, true)}</strong>) tahsil edildiği için, o tutar kadar anapara en son borca devretmiştir (Apsiyon kalan anapara: <strong>${FE.formatTRY(t.apsiyonRemPrinTotalTL, true)}</strong> + ödenmemiş faiz: <strong>${FE.formatTRY(t.totalUnpaidTazminatTL, true)}</strong> = <strong>${FE.formatTRY(t.apsiyonBalanceTL, true)}</strong>).
      </div>
      ${auditRows.length ? `<div style="margin-top:6px; font-size:0.78rem; color:#cbd5e1;">` + auditRows.map((d) => {
        const badge = d.tazAccruedUnpaid <= 0.01
          ? `<span class="text-green">Ödendi/Kesildi ✅</span>`
          : `<span class="text-green">Kesilen: ${FE.formatTRY(d.tazPaid, true)}</span> · <span class="text-red">Kalan Faiz: ${FE.formatTRY(d.tazAccruedUnpaid, true)}</span> (Kalan anapara: ${FE.formatTRY(d.remPrin, true)})`;
        return `• <strong>${escapeHtml(d.label)}</strong>: ${FE.formatTRY(d.tazTotal, true)} — ${badge}`;
      }).join("<br/>") + `</div>` : ""}
    `;

    // 3) Doviz & Altin Ozet Seridi
    const grandTL = t.totalPaidTL + t.totalRemainingWithTazTL;
    const grandEUR = t.totalPaidEUR + t.totalRemainingEUR;
    const grandUSD = t.totalPaidUSD + t.totalRemainingUSD;
    const grandGOLD = t.totalPaidGOLD + t.totalRemainingGOLD;
    $("coop-fx-summary").innerHTML = `
      <div><strong>Ödenen Toplam Maliyet:</strong> <span class="coop-num">€${FE.formatNum(t.totalPaidEUR, 1)} · $${FE.formatNum(t.totalPaidUSD, 1)} · 🪙 ${FE.formatNum(t.totalPaidGOLD, 1)} gr Altın</span></div>
      <div style="margin-top:4px;"><strong>Kalan (Tazminat Dahil):</strong> <span class="coop-num">${FE.formatTRY(t.totalRemainingWithTazTL)} → €${FE.formatNum(t.totalRemainingEUR, 1)} · $${FE.formatNum(t.totalRemainingUSD, 1)} · 🪙 ${FE.formatNum(t.totalRemainingGOLD, 1)} gr</span></div>
      <div style="margin-top:4px;"><strong>Proje Genel Toplam:</strong> <span class="text-blue coop-num">${FE.formatTRY(grandTL)} · €${FE.formatNum(grandEUR, 0)} · $${FE.formatNum(grandUSD, 0)} · 🪙 ${FE.formatNum(grandGOLD, 1)} gr</span></div>
    `;

    // 4) Filtre Cubugu
    const filters = [
      { id: "ALL", label: `Tümü (${res.rows.length})` },
      { id: "APSIYON", label: "Apsiyon (2026–2027)" },
      { id: "PRE", label: "2022–2025 Geçmiş" },
      { id: "UNPAID", label: "Kalan / Ödenmemiş" },
      { id: "INTEREST", label: "Faiz İşleyenler" }
    ];
    $("coop-filter-bar").innerHTML = filters.map((f) => `
      <button type="button" class="btn btn-sm ${coopFilter === f.id ? "btn-primary" : "btn-ghost"}" data-coop-filter="${f.id}">${f.label}</button>
    `).join("");
    $("coop-filter-bar").querySelectorAll("[data-coop-filter]").forEach((btn) => {
      btn.onclick = () => { coopFilter = btn.dataset.coopFilter; renderCooperativeTab(); };
    });

    // 4.5) Sutun Secici Cubugu
    const colBar = $("coop-col-bar");
    if (colBar) {
      colBar.innerHTML = `<span style="font-size:0.74rem; color:var(--muted); font-weight:700; margin-right:4px;">👁️ Sütunlar:</span>` +
        COOP_COL_DEFS.map((c) => `
          <label class="col-chip ${coopVisibleCols[c.key] ? "on" : ""}">
            <input type="checkbox" data-coop-col="${c.key}" ${coopVisibleCols[c.key] ? "checked" : ""} />
            ${escapeHtml(c.label)}
          </label>
        `).join("");
      colBar.querySelectorAll("[data-coop-col]").forEach((inp) => {
        inp.onchange = () => {
          coopVisibleCols[inp.dataset.coopCol] = inp.checked;
          saveCoopCols();
          renderCooperativeTab();
        };
      });
    }

    const activeCols = COOP_COL_DEFS.filter((c) => coopVisibleCols[c.key]);
    const headEl = $("coop-table-head");
    if (headEl) {
      headEl.innerHTML = `<tr>` + activeCols.map((c) =>
        `<th class="${[c.num ? "num" : "", c.cls || ""].filter(Boolean).join(" ")}">${escapeHtml(c.label)}</th>`
      ).join("") + `<th class="col-act">İşlem</th></tr>`;
    }

    // 5) Excel Tablosu
    const filtered = res.rows.filter((r) => {
      if (coopFilter === "APSIYON") return Boolean(r.entry.apsiyonDebt);
      if (coopFilter === "PRE") return !r.entry.apsiyonDebt;
      if (coopFilter === "UNPAID") return r.remainingTL > 1 || r.apsiyonRemPrinTL > 1;
      if (coopFilter === "INTEREST") return r.calcTazminatTL > 0 || r.recordedTazminatTL > 0;
      return true;
    });

    let fSched = 0, fPaid = 0, fRem = 0, fRemTotal = 0, fTaz = 0, fTazPaid = 0, fTazUnpaid = 0;
    let fPaidEur = 0, fPaidUsd = 0, fPaidGold = 0;
    let fRemEur = 0, fRemUsd = 0, fRemGold = 0;
    let apsSepShown = false;

    const tbody = $("coop-table-body");
    tbody.innerHTML = filtered.length ? filtered.map((r, i) => {
      const en = r.entry;
      const rowRemWithTaz = en.apsiyonDebt
        ? Math.max(0, Math.round((r.apsiyonRemPrinTL + (r.tazUnpaidTL || 0)) * 100) / 100)
        : r.remainingTL;

      fSched += r.scheduledTL;
      fPaid += r.paidTL;
      fRem += r.remainingTL;
      fRemTotal += rowRemWithTaz;
      fTaz += r.calcTazminatTL;
      fTazPaid += r.tazPaidTL || 0;
      fTazUnpaid += r.tazUnpaidTL || 0;
      fPaidEur += r.paidEUR;
      fPaidUsd += r.paidUSD;
      fPaidGold += r.paidGOLD;
      fRemEur += r.remEUR;
      fRemUsd += r.remUSD;
      fRemGold += r.remGOLD;

      const showSep = !apsSepShown && en.apsiyonDebt && coopFilter === "ALL";
      if (showSep) apsSepShown = true;

      const rowCls = [
        r.status === "overdue" ? "row-overdue" : (r.status === "partial" ? "row-partial" : (r.status === "upcoming" ? "row-upcoming" : "")),
        showSep ? "row-apsiyon-sep" : ""
      ].filter(Boolean).join(" ");

      const payDates = (en.payments || []).map((p) => formatDateTR(p.date)).filter((x) => x !== "—").join(" + ") || "—";
      const badgeMap = {
        paid: `<span class="excel-badge paid">✅ Ödendi</span>`,
        overdue: `<span class="excel-badge overdue">⚠️ Gecikmeli</span>`,
        partial: `<span class="excel-badge partial">◐ Kısmi</span>`,
        upcoming: `<span class="excel-badge upcoming">🗓️ Gelecek</span>`
      };
      const tazTitle = r.dailyInterestTL > 0
        ? `Günlük +${FE.formatTRY(r.dailyInterestTL, true)} (%${FE.formatNum(r.monthlyRatePct, 2)}/ay)`
        : (r.recordedTazminatTL > 0 ? `PDF Ekstre: ${FE.formatTRY(r.recordedTazminatTL, true)}` : "");

      const isFutureOnly = r.paidTL <= 0 && r.remainingTL > 0;
      const isPartial = r.paidTL > 0 && r.remainingTL > 1;
      const rowTotalEur = r.paidEUR + r.remEUR;
      const rowTotalUsd = r.paidUSD + r.remUSD;
      const rowTotalGold = r.paidGOLD + r.remGOLD;

      const kurCell = isFutureOnly
        ? `<span class="est-fx" title="Güncel kur tahmini">~${FE.formatNum(curR.EUR, 2)}</span>`
        : (r.avgEurRate > 0 ? FE.formatNum(r.avgEurRate, 2) : "—");
      const fxTip = isFutureOnly
        ? `Güncel kur tahmini (EUR ${curR.EUR} / USD ${curR.USD} / Altın ${curR.GOLD_GR})`
        : (isPartial ? `Ödenen: €${FE.formatNum(r.paidEUR, 1)} + Kalan tahmini: ~€${FE.formatNum(r.remEUR, 1)}` : "");
      const eurCell = isFutureOnly
        ? `<span class="est-fx" title="${escapeHtml(fxTip)}">~${FE.formatNum(r.remEUR, 1)}</span>`
        : (isPartial ? `<span title="${escapeHtml(fxTip)}">${FE.formatNum(r.paidEUR, 1)} <span class="est-fx">+~${FE.formatNum(r.remEUR, 0)}</span></span>` : (rowTotalEur > 0 ? FE.formatNum(rowTotalEur, 1) : "—"));
      const usdCell = isFutureOnly
        ? `<span class="est-fx" title="${escapeHtml(fxTip)}">~${FE.formatNum(r.remUSD, 1)}</span>`
        : (isPartial ? `<span title="${escapeHtml(fxTip)}">${FE.formatNum(r.paidUSD, 1)} <span class="est-fx">+~${FE.formatNum(r.remUSD, 0)}</span></span>` : (rowTotalUsd > 0 ? FE.formatNum(rowTotalUsd, 1) : "—"));
      const goldCell = isFutureOnly
        ? `<span class="est-fx" title="${escapeHtml(fxTip)}">~${FE.formatNum(r.remGOLD, 2)}</span>`
        : (isPartial ? `<span title="${escapeHtml(fxTip)}">${FE.formatNum(r.paidGOLD, 1)} <span class="est-fx">+~${FE.formatNum(r.remGOLD, 1)}</span></span>` : (rowTotalGold > 0 ? FE.formatNum(rowTotalGold, 2) : "—"));

      const tazCell = r.calcTazminatTL <= 0
        ? "—"
        : (r.tazUnpaidTL <= 0.01
          ? `<span class="text-green" title="Apsiyon tarafından ödemenden kesilerek tahsil edildi">${FE.formatNum(r.tazPaidTL, 2)} ✓</span>`
          : `<span class="text-red" title="${escapeHtml(tazTitle)}">${FE.formatNum(r.tazUnpaidTL, 2)}</span>${r.tazPaidTL > 0 ? ` <span style="color:#86efac; font-size:0.7rem;" title="Ödemenden kesilen faiz">(+${FE.formatNum(r.tazPaidTL, 0)}✓)</span>` : ""}`);

      const cellMap = {
        idx: `<td class="col-idx">${i + 1}</td>`,
        period: `<td title="${escapeHtml(en.label || en.type || "")}"><strong>${escapeHtml(en.period || "")}</strong> <span style="color:var(--muted); font-size:0.72rem;">${en.dueDate ? formatDateTR(en.dueDate) : ""}</span></td>`,
        label: `<td title="${escapeHtml(en.notes || "")}">${en.apsiyonDebt ? "⚡ " : ""}${escapeHtml(en.label || en.type || "")}</td>`,
        sched: `<td class="num coop-num">${FE.formatNum(r.scheduledTL, 0)}</td>`,
        payDate: `<td style="color:var(--muted);">${escapeHtml(payDates)}</td>`,
        paid: `<td class="num coop-num ${r.paidTL > 0 ? "text-green" : ""}">${r.paidTL > 0 ? FE.formatNum(r.paidTL, 0) : "—"}</td>`,
        eurRate: `<td class="num">${kurCell}</td>`,
        eur: `<td class="num coop-num">${eurCell}</td>`,
        usd: `<td class="num coop-num">${usdCell}</td>`,
        gold: `<td class="num coop-num">${goldCell}</td>`,
        rem: `<td class="num coop-num ${r.remainingTL > 0 ? "text-amber" : ""}">${r.remainingTL > 0 ? FE.formatNum(r.remainingTL, 0) : "0"}</td>`,
        remTotal: `<td class="num coop-num ${rowRemWithTaz > 0 ? (r.tazUnpaidTL > 0 ? "text-red" : "text-amber") : ""}" title="Anapara + ödenmemiş faiz toplamı">${rowRemWithTaz > 0 ? FE.formatNum(rowRemWithTaz, 2) : "0"}</td>`,
        taz: `<td class="num coop-num">${tazCell}</td>`,
        status: `<td>${badgeMap[r.status] || ""}</td>`
      };

      return `<tr class="${rowCls}">` + activeCols.map((c) => cellMap[c.key]).join("") + `
        <td class="col-act">
          <button type="button" class="btn btn-ghost btn-sm" style="padding:3px 7px;" data-edit-coop="${escapeHtml(en.id)}" title="Satırı Düzenle">✏️</button>
        </td>
      </tr>`;
    }).join("") : `<tr><td colspan="${activeCols.length + 1}" style="text-align:center; color:var(--muted); padding:16px;">Bu filtrede kayıt yok.</td></tr>`;

    const fRemWithTaz = fRem + fTaz;
    const fRemWithTazEur = curR.EUR > 0 ? fRemWithTaz / curR.EUR : fRemEur;
    const fRemWithTazUsd = curR.USD > 0 ? fRemWithTaz / curR.USD : fRemUsd;
    const fRemWithTazGold = curR.GOLD_GR > 0 ? fRemWithTaz / curR.GOLD_GR : fRemGold;
    const fTotalTL = fPaid + fRemWithTaz;
    const fTotalEur = fPaidEur + fRemWithTazEur;
    const fTotalUsd = fPaidUsd + fRemWithTazUsd;
    const fTotalGold = fPaidGold + fRemWithTazGold;

    function buildFootRow(cls, titleTxt, badgeHtml, map) {
      let titlePlaced = false;
      const cells = activeCols.map((c) => {
        if (!titlePlaced && (c.key === "period" || c.key === "label" || c.key === "idx")) {
          titlePlaced = true;
          return `<td>${titleTxt}</td>`;
        }
        return map[c.key] || `<td class="${c.num ? "num" : ""}">—</td>`;
      }).join("");
      return `<tr class="${cls}">${cells}<td class="col-act">${badgeHtml}</td></tr>`;
    }

    $("coop-table-foot").innerHTML =
      buildFootRow("foot-paid", `✅ ÖDENEN (${filtered.length})`, `<span class="excel-badge paid">Ödenen</span>`, {
        sched: `<td class="num">—</td>`,
        payDate: `<td>—</td>`,
        paid: `<td class="num coop-num text-green">${FE.formatNum(fPaid, 0)} ₺</td>`,
        eurRate: `<td class="num">${fPaidEur > 0 ? FE.formatNum(fPaid / fPaidEur, 2) : "—"}</td>`,
        eur: `<td class="num coop-num text-green">€${FE.formatNum(fPaidEur, 1)}</td>`,
        usd: `<td class="num coop-num text-green">$${FE.formatNum(fPaidUsd, 1)}</td>`,
        gold: `<td class="num coop-num text-green">${FE.formatNum(fPaidGold, 2)} gr</td>`,
        rem: `<td class="num">—</td>`,
        remTotal: `<td class="num">—</td>`,
        taz: `<td class="num coop-num text-green" title="Ödemelerden kesilerek tahsil edilen faiz">${fTazPaid > 0 ? FE.formatNum(fTazPaid, 2) + " ✓" : "—"}</td>`,
        status: `<td>—</td>`
      }) +
      buildFootRow("foot-rem", `🗓️ ÖDENECEK (Faiz Dahil)`, `<span class="excel-badge upcoming">Kalan</span>`, {
        sched: `<td class="num coop-num text-amber">${FE.formatNum(fRemWithTaz, 0)} ₺</td>`,
        payDate: `<td style="color:var(--muted); font-size:0.72rem;">Güncel Kur</td>`,
        paid: `<td class="num">—</td>`,
        eurRate: `<td class="num est-fx">~${FE.formatNum(curR.EUR, 2)}</td>`,
        eur: `<td class="num coop-num est-fx">~€${FE.formatNum(fRemWithTazEur, 1)}</td>`,
        usd: `<td class="num coop-num est-fx">~$${FE.formatNum(fRemWithTazUsd, 1)}</td>`,
        gold: `<td class="num coop-num est-fx">~${FE.formatNum(fRemWithTazGold, 2)} gr</td>`,
        rem: `<td class="num coop-num text-amber">${FE.formatNum(fRem + fTazPaid, 0)} ₺</td>`,
        remTotal: `<td class="num coop-num text-red" title="Apsiyon kalan anapara + ödenmemiş faiz">${FE.formatNum(fRemTotal, 2)} ₺</td>`,
        taz: `<td class="num coop-num text-red" title="Henüz ödenmemiş bekleyen faiz">${FE.formatNum(fTazUnpaid, 2)} ₺</td>`,
        status: `<td>—</td>`
      }) +
      buildFootRow("foot-total", `📊 GENEL TOPLAM`, `<span class="pill blue" style="padding:2px 7px; font-size:0.71rem;">Toplam</span>`, {
        sched: `<td class="num coop-num text-blue">${FE.formatNum(fTotalTL, 0)} ₺</td>`,
        payDate: `<td style="color:var(--muted); font-size:0.72rem;">Plan: ${FE.formatNum(fSched, 0)} ₺</td>`,
        paid: `<td class="num coop-num text-green">${FE.formatNum(fPaid, 0)} ₺</td>`,
        eurRate: `<td class="num">${fTotalEur > 0 ? FE.formatNum(fTotalTL / fTotalEur, 2) : "—"}</td>`,
        eur: `<td class="num coop-num text-blue">€${FE.formatNum(fTotalEur, 1)}</td>`,
        usd: `<td class="num coop-num text-blue">$${FE.formatNum(fTotalUsd, 1)}</td>`,
        gold: `<td class="num coop-num text-blue">${FE.formatNum(fTotalGold, 2)} gr</td>`,
        rem: `<td class="num coop-num text-amber">${FE.formatNum(fRem, 0)} ₺</td>`,
        remTotal: `<td class="num coop-num text-red">${FE.formatNum(fRemTotal, 2)} ₺</td>`,
        taz: `<td class="num coop-num text-red" title="Toplam tahakkuk eden faiz">${FE.formatNum(fTaz, 2)} ₺</td>`,
        status: `<td>—</td>`
      });

    tbody.querySelectorAll("[data-edit-coop]").forEach((btn) => {
      btn.onclick = () => openCoopEntryModal(btn.dataset.editCoop);
    });

    // 5.5) Euro & Altin Odeme Grafigi
    renderCoopChart(res, curR);

    // 6) Apsiyon Banka Tahsilat Listesi
    const apsPays = (coop.apsiyonPayments || []).slice().sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")));
    const apsBox = $("coop-aps-payments");
    apsBox.innerHTML = apsPays.length ? apsPays.map((p) => `
      <div class="check-item done">
        <div class="check-left">
          <span class="pill blue">${formatDateTR(p.date)}</span>
          <div>
            <div class="check-title">${escapeHtml(p.note || "Apsiyon Tahsilatı")}</div>
            <div class="check-meta">${p.eurRate ? `EUR: ${FE.formatNum(p.eurRate, 2)} ₺` : ""}${p.usdRate ? ` · USD: ${FE.formatNum(p.usdRate, 2)} ₺` : ""}${p.goldRate ? ` · Altın: ${FE.formatNum(p.goldRate, 0)} ₺` : ""}</div>
          </div>
        </div>
        <div class="check-right">
          <strong class="amount-tag text-green">${FE.formatTRY(p.amountTL)}</strong>
          <button type="button" class="btn btn-danger btn-sm" data-del-apspay="${escapeHtml(p.id)}" title="Sil">✕</button>
        </div>
      </div>
    `).join("") : `<div style="color:var(--muted); font-size:0.84rem;">Henüz Apsiyon banka tahsilatı girilmedi.</div>`;

    apsBox.querySelectorAll("[data-del-apspay]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm("Bu Apsiyon banka tahsilatı silinsin mi?")) return;
        coop.apsiyonPayments = (coop.apsiyonPayments || []).filter((x) => x.id !== btn.dataset.delApspay);
        await saveState();
        renderCooperativeTab();
        showToast("Tahsilat silindi.");
      };
    });
  }

  function renderCoopChart(res, curR) {
    const box = $("coop-chart-box");
    const ctrl = $("coop-chart-controls");
    const leg = $("coop-chart-legend");
    if (!box || !ctrl || !leg) return;

    const modes = [
      { id: "eur", label: "💶 Euro (€) & EUR Kuru" },
      { id: "gold", label: "🪙 Gram Altın (gr) & Altın Fiyatı" },
      { id: "cum", label: "📈 Kümülatif (€ vs gr Altın)" }
    ];
    ctrl.innerHTML = modes.map((m) =>
      `<button type="button" class="btn btn-sm ${coopChartMode === m.id ? "btn-primary" : "btn-ghost"}" data-chart-mode="${m.id}">${m.label}</button>`
    ).join("");
    ctrl.querySelectorAll("[data-chart-mode]").forEach((b) => {
      b.onclick = () => { coopChartMode = b.dataset.chartMode; renderCoopChart(res, curR); };
    });

    // Yillara gore grupla (2022..2027)
    const byYear = {};
    (res.rows || []).forEach((r) => {
      const yr = String((r.entry && r.entry.period) || "").slice(0, 4);
      if (!/^\d{4}$/.test(yr)) return;
      if (!byYear[yr]) {
        byYear[yr] = { year: yr, paidEUR: 0, remEUR: 0, paidGOLD: 0, remGOLD: 0, paidTL: 0, remTL: 0, eurSum: 0, eurCnt: 0, goldSum: 0, goldCnt: 0 };
      }
      const y = byYear[yr];
      y.paidEUR += r.paidEUR || 0;
      y.remEUR += r.remEUR || 0;
      y.paidGOLD += r.paidGOLD || 0;
      y.remGOLD += r.remGOLD || 0;
      y.paidTL += r.paidTL || 0;
      y.remTL += r.remainingTL || 0;
      if (r.avgEurRate > 0) { y.eurSum += r.avgEurRate; y.eurCnt += 1; }
      if (r.avgGoldRate > 0) { y.goldSum += r.avgGoldRate; y.goldCnt += 1; }
    });

    const years = Object.keys(byYear).sort().map((k) => {
      const y = byYear[k];
      y.avgEur = y.eurCnt > 0 ? y.eurSum / y.eurCnt : curR.EUR;
      y.avgGold = y.goldCnt > 0 ? y.goldSum / y.goldCnt : curR.GOLD_GR;
      return y;
    });

    if (!years.length) {
      box.innerHTML = `<div style="color:var(--muted); font-size:0.84rem; padding:12px;">Grafik için henüz veri yok.</div>`;
      leg.innerHTML = "";
      return;
    }

    const W = 820, H = 260, padL = 58, padR = 58, padT = 28, padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    if (coopChartMode === "eur" || coopChartMode === "gold") {
      const isEur = coopChartMode === "eur";
      const maxBar = Math.max(1, ...years.map((y) => isEur ? (y.paidEUR + y.remEUR) : (y.paidGOLD + y.remGOLD)));
      const maxRate = Math.max(1, ...years.map((y) => isEur ? y.avgEur : y.avgGold));
      const stepX = plotW / years.length;
      const barW = Math.min(54, stepX * 0.48);

      // Yatay kilavuz cizgileri
      let gridSvg = "";
      for (let g = 0; g <= 4; g++) {
        const yy = padT + plotH - (plotH * g / 4);
        const val = maxBar * g / 4;
        const rVal = maxRate * g / 4;
        gridSvg += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="#1e293b" stroke-width="1" />`;
        gridSvg += `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#94a3b8" font-size="10">${isEur ? "€" + FE.formatNum(val, 0) : FE.formatNum(val, 0) + "g"}</text>`;
        gridSvg += `<text x="${W - padR + 8}" y="${yy + 4}" text-anchor="start" fill="#f59e0b" font-size="10">${isEur ? FE.formatNum(rVal, 1) + "₺" : FE.formatNum(rVal, 0) + "₺"}</text>`;
      }

      let barsSvg = "";
      const pts = [];
      years.forEach((y, i) => {
        const cx = padL + stepX * i + stepX / 2;
        const paidV = isEur ? y.paidEUR : y.paidGOLD;
        const remV = isEur ? y.remEUR : y.remGOLD;
        const totV = paidV + remV;
        const hPaid = (paidV / maxBar) * plotH;
        const hRem = (remV / maxBar) * plotH;
        const yPaid = padT + plotH - hPaid;
        const yRem = yPaid - hRem;

        const paidColor = isEur ? "#22c55e" : "#eab308";
        const remColor = isEur ? "#38bdf8" : "#fb923c";
        const unit = isEur ? "€" : " gr";
        const rateV = isEur ? y.avgEur : y.avgGold;

        if (hPaid > 0.5) {
          barsSvg += `<rect x="${cx - barW / 2}" y="${yPaid}" width="${barW}" height="${hPaid}" rx="4" fill="${paidColor}" opacity="0.88"><title>${y.year} Ödenen: ${FE.formatNum(paidV, 1)}${unit}</title></rect>`;
        }
        if (hRem > 0.5) {
          barsSvg += `<rect x="${cx - barW / 2}" y="${yRem}" width="${barW}" height="${hRem}" rx="4" fill="${remColor}" opacity="0.65" stroke="${remColor}" stroke-dasharray="3,2"><title>${y.year} Kalan Tahmini: ~${FE.formatNum(remV, 1)}${unit}</title></rect>`;
        }
        barsSvg += `<text x="${cx}" y="${Math.max(14, yRem - 5)}" text-anchor="middle" fill="#e2e8f0" font-size="10.5" font-weight="700">${isEur ? "€" + FE.formatNum(totV, 0) : FE.formatNum(totV, 0) + "g"}</text>`;
        barsSvg += `<text x="${cx}" y="${H - 22}" text-anchor="middle" fill="#f8fafc" font-size="11.5" font-weight="700">${y.year}</text>`;
        barsSvg += `<text x="${cx}" y="${H - 8}" text-anchor="middle" fill="#f59e0b" font-size="9.5">${isEur ? "Kur: " + FE.formatNum(rateV, 1) + "₺" : FE.formatNum(rateV, 0) + "₺/g"}</text>`;

        const ry = padT + plotH - (rateV / maxRate) * plotH;
        pts.push({ x: cx, y: ry, year: y.year, rate: rateV });
      });

      const poly = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
      const lineSvg = `<polyline fill="none" stroke="#f59e0b" stroke-width="2.5" points="${poly}" />` +
        pts.map((p) => `<circle cx="${p.x}" cy="${p.y}" r="4.5" fill="#f59e0b" stroke="#0c1424" stroke-width="1.5"><title>${p.year} Ort. ${isEur ? "EUR Kuru" : "Gr Altın"}: ${FE.formatNum(p.rate, isEur ? 2 : 0)} ₺</title></circle>`).join("");

      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kooperatif ödeme grafiği">${gridSvg}${barsSvg}${lineSvg}</svg>`;
      leg.innerHTML = isEur
        ? `<span><i class="legend-dot" style="background:#22c55e;"></i>Ödenen (€)</span>
           <span><i class="legend-dot" style="background:#38bdf8;"></i>Kalan / Gelecek (~€ Güncel Kur)</span>
           <span><i class="legend-dot" style="background:#f59e0b;"></i>Yıllık Ort. EUR/TRY Kuru (Sağ Eksen)</span>`
        : `<span><i class="legend-dot" style="background:#eab308;"></i>Ödenen (gr Altın)</span>
           <span><i class="legend-dot" style="background:#fb923c;"></i>Kalan / Gelecek (~gr Güncel Fiyat)</span>
           <span><i class="legend-dot" style="background:#f59e0b;"></i>Yıllık Ort. Gr Altın Fiyatı (Sağ Eksen)</span>`;
    } else {
      // Kumulatif Euro (€) ve Gram Altin (gr) birikim cizgisi
      let cEur = 0, cGold = 0;
      const cumPts = years.map((y) => {
        cEur += y.paidEUR + y.remEUR;
        cGold += y.paidGOLD + y.remGOLD;
        return { year: y.year, eur: cEur, gold: cGold };
      });
      const maxE = Math.max(1, ...cumPts.map((p) => p.eur));
      const maxG = Math.max(1, ...cumPts.map((p) => p.gold));
      const stepX = cumPts.length > 1 ? plotW / (cumPts.length - 1) : plotW;

      let gridSvg = "";
      for (let g = 0; g <= 4; g++) {
        const yy = padT + plotH - (plotH * g / 4);
        gridSvg += `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" stroke="#1e293b" stroke-width="1" />`;
        gridSvg += `<text x="${padL - 8}" y="${yy + 4}" text-anchor="end" fill="#38bdf8" font-size="10">€${FE.formatNum(maxE * g / 4, 0)}</text>`;
        gridSvg += `<text x="${W - padR + 8}" y="${yy + 4}" text-anchor="start" fill="#eab308" font-size="10">${FE.formatNum(maxG * g / 4, 0)}g</text>`;
      }

      const eCoords = cumPts.map((p, i) => ({ x: padL + stepX * i, y: padT + plotH - (p.eur / maxE) * plotH, p }));
      const gCoords = cumPts.map((p, i) => ({ x: padL + stepX * i, y: padT + plotH - (p.gold / maxG) * plotH, p }));

      const areaE = `${padL},${padT + plotH} ` + eCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ") + ` ${eCoords[eCoords.length - 1].x.toFixed(1)},${padT + plotH}`;
      const lineE = eCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
      const lineG = gCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");

      let labelsSvg = "";
      eCoords.forEach((c, i) => {
        const gc = gCoords[i];
        labelsSvg += `<circle cx="${c.x}" cy="${c.y}" r="4.5" fill="#38bdf8"><title>${c.p.year} Kümülatif: €${FE.formatNum(c.p.eur, 0)}</title></circle>`;
        labelsSvg += `<text x="${c.x}" y="${Math.max(14, c.y - 8)}" text-anchor="middle" fill="#7dd3fc" font-size="10" font-weight="700">€${FE.formatNum(c.p.eur, 0)}</text>`;
        labelsSvg += `<circle cx="${gc.x}" cy="${gc.y}" r="4.5" fill="#eab308"><title>${gc.p.year} Kümülatif Altın: ${FE.formatNum(gc.p.gold, 0)} gr</title></circle>`;
        labelsSvg += `<text x="${gc.x}" y="${H - 22}" text-anchor="middle" fill="#f8fafc" font-size="11.5" font-weight="700">${c.p.year}</text>`;
        labelsSvg += `<text x="${gc.x}" y="${H - 8}" text-anchor="middle" fill="#eab308" font-size="9.5">${FE.formatNum(gc.p.gold, 0)} gr</text>`;
      });

      box.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Kümülatif Euro ve Altın grafiği">
        ${gridSvg}
        <polygon points="${areaE}" fill="rgba(56,189,248,0.14)" />
        <polyline fill="none" stroke="#38bdf8" stroke-width="2.5" points="${lineE}" />
        <polyline fill="none" stroke="#eab308" stroke-width="2.5" stroke-dasharray="5,3" points="${lineG}" />
        ${labelsSvg}
      </svg>`;
      leg.innerHTML = `<span><i class="legend-dot" style="background:#38bdf8;"></i>Kümülatif Toplam (€ · Sol Eksen)</span>
        <span><i class="legend-dot" style="background:#eab308;"></i>Kümülatif Toplam (gr Altın · Sağ Eksen)</span>`;
    }
  }

  function openCoopEntryModal(entryId) {
    const coop = state.cooperative || (state.cooperative = FE.createEmptyCooperative());
    const en = (coop.entries || []).find((x) => x.id === entryId);
    if (!en) return;
    const p1 = (en.payments && en.payments[0]) || { date: en.dueDate || FE.todayISO(), amountTL: 0, eurRate: coop.currentRates.EUR, usdRate: coop.currentRates.USD, goldRate: coop.currentRates.GOLD_GR };
    const p2 = (en.payments && en.payments[1]) || { date: "", amountTL: 0, eurRate: coop.currentRates.EUR, usdRate: coop.currentRates.USD, goldRate: coop.currentRates.GOLD_GR };

    openEditModal(`Kooperatif Satırını Düzenle (${en.period || ""})`, [
      { key: "label", label: "Açıklama / Tür", type: "text", value: en.label || en.type || "" },
      { key: "dueDate", label: "Son Ödeme Tarihi (YYYY-AA-GG)", type: "date", value: en.dueDate || "" },
      { key: "scheduledTL", label: "Planlanan Borç (₺)", type: "number", step: "0.01", value: en.scheduledTL || 0 },
      { key: "p1Date", label: "1. Ödeme Tarihi", type: "date", value: p1.date || "" },
      { key: "p1Amt", label: "1. Ödenen Tutar (₺)", type: "number", step: "0.01", value: p1.amountTL || 0 },
      { key: "p1Eur", label: "1. Ödeme EUR Kuru (₺)", type: "number", step: "0.01", value: p1.eurRate || coop.currentRates.EUR },
      { key: "p1Usd", label: "1. Ödeme USD Kuru (₺)", type: "number", step: "0.01", value: p1.usdRate || coop.currentRates.USD },
      { key: "p1Gold", label: "1. Ödeme Gr Altın (₺)", type: "number", step: "1", value: p1.goldRate || coop.currentRates.GOLD_GR },
      { key: "p2Amt", label: "2. Parçalı Ödeme Tutarı (₺ — yoksa 0)", type: "number", step: "0.01", value: p2.amountTL || 0 },
      { key: "p2Date", label: "2. Parçalı Ödeme Tarihi", type: "date", value: p2.date || "" },
      { key: "p2Eur", label: "2. Ödeme EUR Kuru (₺)", type: "number", step: "0.01", value: p2.eurRate || coop.currentRates.EUR },
      { key: "tazStart", label: "Apsiyon Tazminat Başl. Tarihi (isteğe bağlı)", type: "date", value: en.tazminatStartDate || "" }
    ], async (v) => {
      en.label = String(v.label || en.label).trim();
      en.dueDate = v.dueDate || en.dueDate;
      en.scheduledTL = Number(v.scheduledTL) || 0;
      en.tazminatStartDate = v.tazStart || "";
      const newPays = [];
      if (Number(v.p1Amt) > 0) {
        newPays.push({
          date: v.p1Date || en.dueDate || FE.todayISO(),
          amountTL: Number(v.p1Amt),
          eurRate: Number(v.p1Eur) || coop.currentRates.EUR,
          usdRate: Number(v.p1Usd) || coop.currentRates.USD,
          goldRate: Number(v.p1Gold) || coop.currentRates.GOLD_GR
        });
      }
      if (Number(v.p2Amt) > 0) {
        newPays.push({
          date: v.p2Date || v.p1Date || FE.todayISO(),
          amountTL: Number(v.p2Amt),
          eurRate: Number(v.p2Eur) || coop.currentRates.EUR,
          usdRate: Number(v.p1Usd) || coop.currentRates.USD,
          goldRate: Number(v.p1Gold) || coop.currentRates.GOLD_GR
        });
      }
      en.payments = newPays;
      await saveState();
      renderCooperativeTab();
      showToast("Kooperatif satırı güncellendi!");
    });
  }

  ["coop-asof", "coop-sim-amt", "coop-sim-date", "coop-sim-rate"].forEach((id) => {
    const el = $(id);
    if (el) {
      el.addEventListener("input", renderCooperativeTab);
      el.addEventListener("change", renderCooperativeTab);
    }
  });

  if ($("btn-coop-asof-pdf")) {
    $("btn-coop-asof-pdf").onclick = () => {
      $("coop-asof").value = "2026-12-24";
      $("coop-sim-amt").value = "";
      $("coop-sim-rate").value = "";
      renderCooperativeTab();
    };
  }
  if ($("btn-coop-asof-today")) {
    $("btn-coop-asof-today").onclick = () => {
      $("coop-asof").value = FE.todayISO();
      renderCooperativeTab();
    };
  }
  if ($("btn-coop-save-rates")) {
    $("btn-coop-save-rates").onclick = async () => {
      if (!state.cooperative) state.cooperative = FE.createEmptyCooperative();
      state.cooperative.currentRates = {
        EUR: Number($("coop-rt-eur").value) || 55.5,
        USD: Number($("coop-rt-usd").value) || 47.5,
        GOLD_GR: Number($("coop-rt-gold").value) || 5200
      };
      await saveState();
      renderCooperativeTab();
      showToast("Kooperatif güncel kurları kaydedildi!");
    };
  }
  if ($("btn-coop-add-row")) {
    $("btn-coop-add-row").onclick = () => {
      const coop = state.cooperative || (state.cooperative = FE.createEmptyCooperative());
      openEditModal("Yeni Kooperatif Taksiti / Borç Ekle", [
        { key: "period", label: "Dönem (YYYY-AA)", type: "text", value: FE.currentMonthKey() },
        { key: "label", label: "Açıklama (Örn: Haziran 2027 Aidatı)", type: "text", value: "" },
        { key: "dueDate", label: "Son Ödeme Tarihi", type: "date", value: FE.todayISO() },
        { key: "tazStart", label: "Tazminat Başlangıç Tarihi", type: "date", value: "" },
        { key: "scheduledTL", label: "Borç Tutarı (₺)", type: "number", step: "0.01", value: 72000 }
      ], async (v) => {
        if (!v.label || Number(v.scheduledTL) <= 0) return;
        coop.entries.push({
          id: FE.uid("coop"),
          period: String(v.period || FE.currentMonthKey()).trim(),
          dueDate: v.dueDate || FE.todayISO(),
          tazminatStartDate: v.tazStart || "",
          type: "aylık taksit",
          label: String(v.label).trim(),
          scheduledTL: Number(v.scheduledTL),
          payments: [],
          apsiyonDebt: true,
          recordedTazminatTL: 0,
          notes: ""
        });
        await saveState();
        renderCooperativeTab();
        showToast("Yeni kooperatif borcu eklendi!");
      });
    };
  }
  if ($("btn-coop-add-pay")) {
    $("btn-coop-add-pay").onclick = () => {
      const coop = state.cooperative || (state.cooperative = FE.createEmptyCooperative());
      const curR = coop.currentRates || { EUR: 55.5, USD: 47.8, GOLD_GR: 5200 };
      const calc = FE.computeCooperative(coop, coopAsOf || FE.todayISO());

      // Once Apsiyon donemi odenmemis/kismi taksitler, sonra diger odenmemisler, sonra odenmisler
      const apsUnpaid = calc.rows.filter((r) => r.entry.apsiyonDebt && r.remainingTL > 1);
      const otherUnpaid = calc.rows.filter((r) => !r.entry.apsiyonDebt && r.remainingTL > 1);
      const unpaidRows = apsUnpaid.concat(otherUnpaid);
      const paidRows = calc.rows.filter((r) => r.remainingTL <= 1).reverse();
      const ordered = unpaidRows.concat(paidRows);

      const remById = {};
      const labelById = {};
      const options = ordered.map((r) => {
        const en = r.entry;
        remById[en.id] = r.remainingTL > 1 ? Math.round(r.remainingTL * 100) / 100 : r.scheduledTL;
        labelById[en.id] = `${en.period || ""} ${en.label || en.type || ""}`.trim();
        const tag = r.remainingTL > 1
          ? `Kalan: ${FE.formatNum(r.remainingTL, 0)} ₺`
          : `Ödendi (${FE.formatNum(r.scheduledTL, 0)} ₺)`;
        return {
          value: en.id,
          label: `${en.period || ""} · ${en.label || en.type || ""} (${tag})`
        };
      });
      options.push({ value: "__GENERAL__", label: "Sadece Genel Apsiyon Havuzu (Taksit Seçmeden)" });

      const defaultId = unpaidRows.length ? unpaidRows[0].entry.id : (options[0] ? options[0].value : "__GENERAL__");
      const defaultAmt = remById[defaultId] || 72000;
      const defaultNote = labelById[defaultId] ? `${labelById[defaultId]} ödemesi` : "Banka Ödemesi";

      openEditModal("💸 Yeni Kooperatif Ödemesi Ekle", [
        { key: "entryId", label: "Hangi Taksit / Borca Karşılık?", type: "select", value: defaultId, options },
        { key: "date", label: "Ödeme Tarihi", type: "date", value: FE.todayISO() },
        { key: "amountTL", label: "Ödenen Tutar (₺)", type: "number", step: "0.01", value: defaultAmt },
        { key: "eurRate", label: "Ödeme Günü EUR Kuru (₺)", type: "number", step: "0.01", value: curR.EUR },
        { key: "usdRate", label: "Ödeme Günü USD Kuru (₺)", type: "number", step: "0.01", value: curR.USD },
        { key: "goldRate", label: "Ödeme Günü Gr Altın (₺)", type: "number", step: "1", value: curR.GOLD_GR },
        { key: "note", label: "Açıklama / Dekont Notu", type: "text", value: defaultNote }
      ], async (v) => {
        const amt = Number(v.amountTL) || 0;
        if (amt <= 0) { showToast("Geçerli bir ödeme tutarı gir."); return; }
        const pDate = v.date || FE.todayISO();
        const eurR = Number(v.eurRate) || curR.EUR;
        const usdR = Number(v.usdRate) || curR.USD;
        const goldR = Number(v.goldRate) || curR.GOLD_GR;
        const note = String(v.note || "Banka Ödemesi").trim();

        const targetEntry = (coop.entries || []).find((x) => x.id === v.entryId);
        if (targetEntry) {
          targetEntry.payments = Array.isArray(targetEntry.payments) ? targetEntry.payments : [];
          targetEntry.payments.push({ date: pDate, amountTL: amt, eurRate: eurR, usdRate: usdR, goldRate: goldR });
        }

        // Apsiyon donemi borcuysa veya genel havuz secildiyse FIFO tahsilat listesine de ekle
        if (!targetEntry || targetEntry.apsiyonDebt) {
          coop.apsiyonPayments = Array.isArray(coop.apsiyonPayments) ? coop.apsiyonPayments : [];
          coop.apsiyonPayments.push({
            id: FE.uid("apspay"),
            date: pDate,
            amountTL: amt,
            eurRate: eurR,
            usdRate: usdR,
            goldRate: goldR,
            entryId: targetEntry ? targetEntry.id : "",
            note
          });
        }

        await saveState();
        renderCooperativeTab();
        showToast("✅ Ödeme tabloya ve Apsiyon hesabına işlendi!");
      }, (container) => {
        const sel = container.querySelector('select[name="entryId"]');
        const amtInp = container.querySelector('input[name="amountTL"]');
        const noteInp = container.querySelector('input[name="note"]');
        if (sel) {
          sel.onchange = () => {
            const id = sel.value;
            if (remById[id] && amtInp) amtInp.value = remById[id];
            if (labelById[id] && noteInp) noteInp.value = `${labelById[id]} ödemesi`;
          };
        }
      });
    };
  }

  renderAll();
  autoDrivePullOnStartup();
})();
