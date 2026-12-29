/**
 * E-Cüzdan & Aylık Ödeme Takibi — Sadeleştirilmiş Arayüz Kontrolcüsü (app.js)
 * Odak: Aylık maaş, sabit ödemeler, krediler, 4 KK ekstresi (ödendi ✅ takibi) ve ay sonu kalan/eksik öngörüsü.
 */
(function () {
  "use strict";

  const FE = window.FinanceEngine;
  const STORAGE_KEY = "ia_gen_ewallet_v3";

  let state = loadLocalState();
  let viewingMonth = state.activeMonth;
  let selectedHistoryYear = "ALL";
  let fileHandle = null;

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
    } else {
      updateSyncBadge("● Tarayıcıda Kayıtlı", "");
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
    renderDriveFields();
    renderHistory();
  }

  function effectiveCardAmountForMonth0(card, fc) {
    const billed = Number(card.billedBalance) || 0;
    if (billed > 0) return { amount: billed, isEstimate: false };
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
          : eff.isEstimate
            ? `Tahmini (Son 5 ay ort.) · Son ödeme: Ayın ${c.dueDay || 4}'i`
            : `Ekstre: 0 ₺ · Son ödeme: Ayın ${c.dueDay || 4}'i`,
        amount: eff.amount,
        done: billed > 0 ? Boolean(c.billedPaid) : eff.amount <= 0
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
  function openEditModal(title, fields, onSave) {
    modalOnSave = onSave;
    $("modal-title").textContent = title;
    $("modal-fields").innerHTML = fields.map((f) => `
      <label class="field">${escapeHtml(f.label)}
        <input name="${escapeHtml(f.key)}" type="${escapeHtml(f.type || "text")}" ${f.step ? `step="${escapeHtml(f.step)}"` : ""} value="${escapeHtml(f.value)}" />
      </label>
    `).join("");
    $("edit-modal").classList.remove("hidden");
    const firstInput = $("modal-fields").querySelector("input");
    if (firstInput) firstInput.focus();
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
    $("modal-fields").querySelectorAll("input").forEach((inp) => { vals[inp.name] = inp.value; });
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
        { key: "billedBalance", label: "Bu Ayki Ekstre Tutarı (₺ — 0 yaparsan 5 ay ort. tahmini gelir)", type: "number", step: "0.01", value: obj.billedBalance },
        { key: "dueDay", label: "Son Ödeme Günü (1-28)", type: "number", value: obj.dueDay || 4 }
      ], async (v) => {
        obj.name = String(v.name || obj.name).trim();
        obj.billedBalance = Number(v.billedBalance) || 0;
        obj.dueDay = Math.max(1, Math.min(28, Number(v.dueDay) || 4));
        if (obj.billedBalance > 0) obj.billedPaid = false;
        await saveState(); renderAll(); showToast("Kart ekstresi güncellendi!");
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

  renderAll();
})();
