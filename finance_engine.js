/**
 * E-Cüzdan & Nakit Akışı Öngörü Motoru (finance_engine.js)
 * Saf JS — sıfır dış bağımlılık, tarayıcıda (file:// veya https://) doğrudan çalışır.
 */
(function (global) {
  "use strict";

  const MONTH_NAMES_TR = [
    "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
    "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
  ];

  function uid(prefix) {
    return (prefix || "id") + "_" + Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-3);
  }

  function todayISO() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function currentMonthKey() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function addMonths(monthKey, delta) {
    const [y, m] = monthKey.split("-").map(Number);
    const d = new Date(y, m - 1 + delta, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
  }

  function monthDiff(fromKey, toKey) {
    const [fy, fm] = fromKey.split("-").map(Number);
    const [ty, tm] = toKey.split("-").map(Number);
    return (ty - fy) * 12 + (tm - fm);
  }

  function formatMonthLabel(monthKey) {
    const [y, m] = monthKey.split("-").map(Number);
    return `${MONTH_NAMES_TR[(m - 1) % 12]} ${y}`;
  }

  function formatMonthShort(monthKey) {
    const [y, m] = monthKey.split("-").map(Number);
    return `${MONTH_NAMES_TR[(m - 1) % 12].slice(0, 3)} ${String(y).slice(-2)}`;
  }

  function formatTRY(amount, showDecimals) {
    const num = Number(amount) || 0;
    const dec = showDecimals ? 2 : 0;
    return new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency: "TRY",
      minimumFractionDigits: dec,
      maximumFractionDigits: dec
    }).format(showDecimals ? num : Math.round(num));
  }

  /**
   * Euro bazli maas hesabi (ayin 25'i TCMB EUR kuru):
   * - mesaiMode === "hours": ekstraEUR = ((min(5, mesai)*1.25) + max(0, mesai-5)*1.5) * base / 225
   * - mesaiMode === "eur"  : ekstraEUR = mesai
   * beklenen = (base + ekstraEUR) * kur + yemek
   * fark = yatan - beklenen (yatan girilmisse)
   */
  function computeSalary(salary) {
    const s = salary || {};
    const base = Number(s.base) || 0;
    const kur = Number(s.kur) || 0;
    const mesai = Number(s.mesai) || 0;
    const mesaiMode = s.mesaiMode === "eur" ? "eur" : "hours";
    const yemek = Number(s.yemek) || 0;
    const yatan = Number(s.yatan) || 0;

    const ekstraEUR = mesaiMode === "hours"
      ? ((Math.min(5, mesai) * 1.25) + (Math.max(0, mesai - 5) * 1.5)) * (base / 225)
      : mesai;
    const baseTRY = base * kur;
    const mesaiTRY = ekstraEUR * kur;
    const beklenen = Math.round((baseTRY + mesaiTRY + yemek) * 100) / 100;
    const hasYatan = yatan > 0;
    const fark = hasYatan ? Math.round((yatan - beklenen) * 100) / 100 : 0;
    const activeAmount = hasYatan ? yatan : beklenen;
    const recurringForecast = Math.round((baseTRY + yemek) * 100) / 100;
    return {
      base,
      kur,
      mesai,
      mesaiMode,
      ekstraEUR: Math.round(ekstraEUR * 100) / 100,
      yemek,
      baseTRY,
      mesaiTRY,
      beklenen,
      yatan,
      hasYatan,
      fark,
      activeAmount,
      recurringForecast,
      received: Boolean(s.received)
    };
  }

  function formatNum(amount, decimals) {
    const num = Number(amount) || 0;
    return new Intl.NumberFormat("tr-TR", {
      minimumFractionDigits: decimals || 0,
      maximumFractionDigits: decimals || 0
    }).format(num);
  }

  /**
   * Kredi kartı hesap kesim gününe göre işlemin ilk taksitinin
   * hangi ayın ekstresine (YYYY-MM) düşeceğini hesaplar.
   * Kural: İşlem günü <= hesap kesim günü -> aynı ayın ekstresi (offset 0)
   *        İşlem günü >  hesap kesim günü -> sonraki ayın ekstresi (offset +1)
   */
  function firstStatementMonth(dateISO, cutoffDay) {
    const parts = String(dateISO || todayISO()).split("-").map(Number);
    const y = parts[0] || new Date().getFullYear();
    const m = parts[1] || (new Date().getMonth() + 1);
    const day = parts[2] || 1;
    const baseKey = `${y}-${String(m).padStart(2, "0")}`;
    const cutoff = Math.max(1, Math.min(28, Number(cutoffDay) || 15));
    return day <= cutoff ? baseKey : addMonths(baseKey, 1);
  }

  function daysUntilCutoff(cutoffDay, refDate) {
    const now = refDate || new Date();
    const cutoff = Math.max(1, Math.min(28, Number(cutoffDay) || 15));
    const thisMonthCutoff = new Date(now.getFullYear(), now.getMonth(), cutoff);
    const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (todayStart <= thisMonthCutoff) {
      return Math.round((thisMonthCutoff - todayStart) / 86400000);
    }
    const nextMonthCutoff = new Date(now.getFullYear(), now.getMonth() + 1, cutoff);
    return Math.round((nextMonthCutoff - todayStart) / 86400000);
  }

  function createEmptyData() {
    return {
      schemaVersion: 3,
      updatedAt: new Date().toISOString(),
      activeMonth: currentMonthKey(),
      salary: {
        base: 0,
        kur: 55.45,
        mesai: 0,
        mesaiMode: "hours",
        yemek: 0,
        yatan: 0,
        day: 1,
        received: false
      },
      incomes: [],
      fixedExpenses: [],
      loans: [],
      cards: [],
      cardTransactions: [],
      assets: {
        TRY: 0,
        USD: 0,
        EUR: 0,
        GOLD_GR: 0
      },
      rates: {
        USD: 38.5,
        EUR: 55.45,
        GOLD_GR: 3450
      },
      driveSync: {
        appsScriptUrl: "",
        secretKey: ""
      },
      monthlyLedger: {},
      monthHistory: [],
      cooperative: createEmptyCooperative()
    };
  }

  function createEmptyCooperative() {
    return {
      projectName: "Kooperatif Ödeme Takibi",
      unit: "",
      apsiyonStartDate: "2026-04-01",
      rateSchedule: [
        { from: "2026-04-01", dailyRate: 0.02 / 30, monthlyRatePct: 2.0, label: "Nis–Ağu 2026 (%2,00/ay)" },
        { from: "2026-09-01", dailyRate: 0.00086, monthlyRatePct: 2.58, label: "Eyl 2026+ (%2,58/ay)" }
      ],
      currentRates: {
        EUR: 55.5,
        USD: 47.5,
        GOLD_GR: 5200
      },
      entries: [],
      apsiyonPayments: []
    };
  }

  function createSampleData() {
    const m0 = currentMonthKey();
    const [y, m] = m0.split("-").map(Number);
    const pad = (n) => String(n).padStart(2, "0");
    return {
      schemaVersion: 3,
      updatedAt: new Date().toISOString(),
      activeMonth: m0,
      salary: {
        base: 2500,
        kur: 52.0,
        mesai: 10,
        mesaiMode: "hours",
        yemek: 6000,
        yatan: 0,
        day: 1,
        received: false
      },
      incomes: [],
      fixedExpenses: [
        { id: "fix_kira", name: "Kira (Örnek)", category: "Konut", amount: 25000, day: 15, paid: false },
        { id: "fix_fatura", name: "Faturalar (Örnek)", category: "Fatura", amount: 4500, day: 20, paid: false }
      ],
      loans: [
        { id: "loan_1", name: "Örnek Kredi", monthlyPayment: 12000, totalInstallments: 12, remainingInstallments: 6, day: 10, paidThisMonth: false }
      ],
      cards: [
        { id: "card_1", name: "Örnek Kredi Kartı", color: "#059669", limit: 100000, cutoffDay: 15, dueDay: 25, billedBalance: 0, billedPaid: true }
      ],
      cardTransactions: [
        { id: "tx_1", cardId: "card_1", description: "Örnek Market", amount: 4500, installments: 1, date: `${y}-${pad(m)}-10` }
      ],
      assets: {
        TRY: 0,
        USD: 0,
        EUR: 0,
        GOLD_GR: 0
      },
      rates: {
        USD: 38.5,
        EUR: 52.0,
        GOLD_GR: 3450
      },
      driveSync: {
        appsScriptUrl: "",
        secretKey: ""
      },
      useCardAvgForecast: true,
      monthlyLedger: {},
      monthHistory: [],
      cooperative: createEmptyCooperative()
    };
  }

  function validateAndMigrateData(raw) {
    const base = createEmptyData();
    if (!raw || typeof raw !== "object") return base;
    return {
      schemaVersion: 3,
      updatedAt: raw.updatedAt || new Date().toISOString(),
      activeMonth: typeof raw.activeMonth === "string" && /^\d{4}-\d{2}$/.test(raw.activeMonth) ? raw.activeMonth : base.activeMonth,
      salary: Object.assign({}, base.salary, raw.salary || {}),
      incomes: Array.isArray(raw.incomes) ? raw.incomes : [],
      fixedExpenses: Array.isArray(raw.fixedExpenses) ? raw.fixedExpenses : [],
      loans: Array.isArray(raw.loans) ? raw.loans : [],
      cards: Array.isArray(raw.cards) ? raw.cards : [],
      cardTransactions: Array.isArray(raw.cardTransactions) ? raw.cardTransactions : [],
      assets: Object.assign({}, base.assets, raw.assets || {}),
      rates: Object.assign({}, base.rates, raw.rates || {}),
      driveSync: Object.assign({}, base.driveSync, raw.driveSync || {}),
      useCardAvgForecast: raw.useCardAvgForecast !== false,
      monthlyLedger: raw.monthlyLedger && typeof raw.monthlyLedger === "object" ? raw.monthlyLedger : {},
      monthHistory: Array.isArray(raw.monthHistory) ? raw.monthHistory : [],
      cooperative: mergeCooperative(raw.cooperative)
    };
  }

  function mergeCooperative(rawCoop) {
    const base = createEmptyCooperative();
    if (!rawCoop || typeof rawCoop !== "object") return base;
    return {
      projectName: typeof rawCoop.projectName === "string" ? rawCoop.projectName : base.projectName,
      unit: typeof rawCoop.unit === "string" ? rawCoop.unit : base.unit,
      apsiyonStartDate: typeof rawCoop.apsiyonStartDate === "string" ? rawCoop.apsiyonStartDate : base.apsiyonStartDate,
      rateSchedule: Array.isArray(rawCoop.rateSchedule) && rawCoop.rateSchedule.length ? rawCoop.rateSchedule : base.rateSchedule,
      currentRates: Object.assign({}, base.currentRates, rawCoop.currentRates || {}),
      entries: Array.isArray(rawCoop.entries) ? rawCoop.entries : [],
      apsiyonPayments: Array.isArray(rawCoop.apsiyonPayments) ? rawCoop.apsiyonPayments : []
    };
  }

  /**
   * Her kredi karti icin monthlyLedger'daki son N (varsayilan 5) ayin ekstre ortalamasini hesaplar.
   */
  function computeCardRollingAverages(data, windowMonths) {
    const win = Math.max(1, Number(windowMonths) || 5);
    const ledger = data.monthlyLedger || {};
    const activeM = data.activeMonth || currentMonthKey();
    const pastKeys = Object.keys(ledger)
      .filter((k) => k < activeM)
      .sort()
      .slice(-win);

    const avgs = {};
    (data.cards || []).forEach((c) => {
      const targetName = String(c.name || "").trim().toLowerCase();
      let sum = 0;
      pastKeys.forEach((mk) => {
        const rec = ledger[mk];
        if (!rec || !Array.isArray(rec.items)) return;
        const hit = rec.items.find((it) => String(it.name || "").trim().toLowerCase() === targetName);
        if (hit) sum += Number(hit.amount) || 0;
      });
      const avg = pastKeys.length > 0 ? Math.round(sum / pastKeys.length) : 0;
      avgs[c.id] = {
        cardId: c.id,
        name: c.name,
        avg5: avg,
        monthsUsed: pastKeys.length
      };
    });
    return { windowMonths: pastKeys.length, byCard: avgs };
  }

  /**
   * 6 Aylık (veya istenen ay kadar) tam nakit akışı, kart ekstre öngörüsü ve biten taksit hesabı.
   * hypotheticalTx verilirse (Ya Alırsam? simülatörü) veriyi değiştirmeden üzerine eklenerek hesaplanır.
   */
  function computeForecast(data, monthsCount, hypotheticalTx) {
    const count = Math.max(1, Number(monthsCount) || 6);
    const startMonth = data.activeMonth || currentMonthKey();
    const cardMap = {};
    (data.cards || []).forEach((c) => { cardMap[c.id] = c; });

    const allTxs = (data.cardTransactions || []).slice();
    if (hypotheticalTx && Number(hypotheticalTx.amount) > 0 && cardMap[hypotheticalTx.cardId]) {
      allTxs.push(Object.assign({ id: "__sim__", isSimulated: true }, hypotheticalTx));
    }

    // Her islem icin taksit dagilimini onceden hesapla
    const txSchedule = allTxs.map((tx) => {
      const card = cardMap[tx.cardId];
      const cutoff = card ? card.cutoffDay : 15;
      const inst = Math.max(1, Math.min(36, Math.round(Number(tx.installments) || 1)));
      const perMonth = (Number(tx.amount) || 0) / inst;
      const firstM = firstStatementMonth(tx.date, cutoff);
      const startOffset = monthDiff(startMonth, firstM);
      return {
        tx,
        card,
        inst,
        perMonth,
        firstMonth: firstM,
        startOffset,
        endOffset: startOffset + inst - 1
      };
    });

    const sal = computeSalary(data.salary);
    const rolling = computeCardRollingAverages(data, 5);
    const useAvg = data.useCardAvgForecast !== false;
    const months = [];
    for (let m = 0; m < count; m++) {
      const mKey = addMonths(startMonth, m);

      // 1) Gelirler (Doviz bazli maas + ek gelirler)
      let incomeTotal = 0;
      let incomeReceived = 0;
      const salForMonth = m === 0 ? sal.activeAmount : sal.recurringForecast;
      if (salForMonth > 0) {
        incomeTotal += salForMonth;
        if (m === 0 && sal.received) incomeReceived += salForMonth;
      }
      (data.incomes || []).forEach((inc) => {
        const amt = Number(inc.amount) || 0;
        const applies = inc.recurring !== false || inc.month === mKey || (!inc.month && m === 0);
        if (applies) {
          incomeTotal += amt;
          if (m === 0 && inc.received) incomeReceived += amt;
        }
      });

      // 2) Sabit Aylik Giderler
      let fixedTotal = 0;
      let fixedPaid = 0;
      (data.fixedExpenses || []).forEach((fx) => {
        const amt = Number(fx.amount) || 0;
        fixedTotal += amt;
        if (m === 0 && fx.paid) fixedPaid += amt;
      });

      // 3) Krediler
      let loansTotal = 0;
      let loansPaid = 0;
      const endingItems = [];
      (data.loans || []).forEach((ln) => {
        const rem = Math.max(0, Math.round(Number(ln.remainingInstallments) || 0));
        const pay = Number(ln.monthlyPayment) || 0;
        if (rem > m && pay > 0) {
          loansTotal += pay;
          if (m === 0 && ln.paidThisMonth) loansPaid += pay;
          if (rem === m + 1) {
            endingItems.push({ type: "loan", name: ln.name, freedAmount: pay });
          }
        }
      });

      // 4) Kredi Kartlari (Kesilmis + Kesilmemis Tahmini Ekstre)
      const cardBreakdown = {};
      (data.cards || []).forEach((c) => {
        const billed = m === 0 ? (Number(c.billedBalance) || 0) : 0;
        const billedPaid = m === 0 && c.billedPaid ? billed : 0;
        cardBreakdown[c.id] = {
          cardId: c.id,
          name: c.name,
          billed,
          billedPaid,
          unbilled: 0,
          simulatedPart: 0,
          total: billed
        };
      });

      txSchedule.forEach((sc) => {
        if (!sc.card) return;
        if (m >= sc.startOffset && m <= sc.endOffset) {
          const b = cardBreakdown[sc.card.id];
          if (sc.tx.isSimulated) {
            b.simulatedPart += sc.perMonth;
          } else {
            b.unbilled += sc.perMonth;
            b.total += sc.perMonth;
          }
          if (sc.inst > 1 && m === sc.endOffset && !sc.tx.isSimulated) {
            endingItems.push({
              type: "installment",
              name: `${sc.tx.description} (${sc.card.name})`,
              freedAmount: sc.perMonth
            });
          }
        }
      });

      // Gelecek aylarda (m >= 1) son 5 ay KK ortalamasini taban tahmin olarak uygula
      Object.values(cardBreakdown).forEach((b) => {
        const avgInfo = rolling.byCard[b.cardId];
        const avg5 = avgInfo ? avgInfo.avg5 : 0;
        b.avg5Estimate = 0;
        if (m >= 1 && useAvg && avg5 > 0) {
          if (avg5 > b.unbilled) {
            b.avg5Estimate = avg5 - b.unbilled;
            b.unbilled = avg5;
            b.total = b.billed + b.unbilled;
          }
        }
        // Simule edilen harcama her zaman taban tahminin UZERINE eklenir
        if (b.simulatedPart > 0) {
          b.unbilled += b.simulatedPart;
          b.total += b.simulatedPart;
        }
      });

      let cardsBilledTotal = 0;
      let cardsBilledPaid = 0;
      let cardsUnbilledTotal = 0;
      Object.values(cardBreakdown).forEach((b) => {
        cardsBilledTotal += b.billed;
        cardsBilledPaid += b.billedPaid;
        cardsUnbilledTotal += b.unbilled;
      });

      // Toplam Cikislar (kesilmemis KK tahmini de dahil — gerçekçi ay sonu öngörüsü!)
      const totalCommittedPaid = fixedPaid + loansPaid + cardsBilledPaid;
      const totalUnpaidKnown = (fixedTotal - fixedPaid) + (loansTotal - loansPaid) + (cardsBilledTotal - cardsBilledPaid);
      const totalOutflow = fixedTotal + loansTotal + cardsBilledTotal + cardsUnbilledTotal;
      const netCashFlow = incomeTotal - totalOutflow;

      months.push({
        index: m,
        monthKey: mKey,
        label: formatMonthLabel(mKey),
        shortLabel: formatMonthShort(mKey),
        incomeTotal,
        incomeReceived,
        fixedTotal,
        fixedPaid,
        loansTotal,
        loansPaid,
        cardsBilledTotal,
        cardsBilledPaid,
        cardsUnbilledTotal,
        cardBreakdown,
        totalCommittedPaid,
        totalUnpaidKnown,
        totalOutflow,
        netCashFlow,
        endingItems
      });
    }

    // Her kart icin ozel ozet (bu ay kesilmemis, gelecek ay yansiyan, toplam gelecek taksit borcu)
    const cardSummaries = {};
    (data.cards || []).forEach((c) => {
      let futureTotal = 0;
      let nextMonthUnbilled = 0;
      let currentMonthUnbilled = 0;
      txSchedule.forEach((sc) => {
        if (!sc.card || sc.card.id !== c.id || sc.tx.isSimulated) return;
        for (let off = Math.max(0, sc.startOffset); off <= sc.endOffset; off++) {
          futureTotal += sc.perMonth;
          if (off === 0) currentMonthUnbilled += sc.perMonth;
          if (off === 1) nextMonthUnbilled += sc.perMonth;
        }
      });
      const unpaidBilled = c.billedPaid ? 0 : (Number(c.billedBalance) || 0);
      const usedLimit = unpaidBilled + futureTotal;
      const avgInfo = rolling.byCard[c.id];
      cardSummaries[c.id] = {
        cardId: c.id,
        unpaidBilled,
        currentMonthUnbilled,
        nextMonthUnbilled,
        avg5: avgInfo ? avgInfo.avg5 : 0,
        avg5Months: avgInfo ? avgInfo.monthsUsed : 0,
        totalFutureDebt: futureTotal,
        usedLimit,
        limitRatio: c.limit > 0 ? Math.min(1, usedLimit / c.limit) : 0,
        daysToCutoff: daysUntilCutoff(c.cutoffDay)
      };
    });

    return {
      startMonth,
      months,
      cardSummaries,
      rollingAverages: rolling
    };
  }

  function computeNetWorth(data) {
    const a = data.assets || {};
    const r = data.rates || { USD: 38.5, EUR: 41.5, GOLD_GR: 3450 };

    const tryCash = Number(a.TRY) || 0;
    const usdTry = (Number(a.USD) || 0) * (Number(r.USD) || 0);
    const eurTry = (Number(a.EUR) || 0) * (Number(r.EUR) || 0);
    const goldTry = (Number(a.GOLD_GR) || 0) * (Number(r.GOLD_GR) || 0);
    const totalAssetsTRY = tryCash + usdTry + eurTry + goldTry;

    let totalLoanDebt = 0;
    (data.loans || []).forEach((ln) => {
      const rem = Math.max(0, Math.round(Number(ln.remainingInstallments) || 0));
      const effectiveRem = ln.paidThisMonth ? Math.max(0, rem - 1) : rem;
      totalLoanDebt += effectiveRem * (Number(ln.monthlyPayment) || 0);
    });

    const fc = computeForecast(data, 1);
    let totalCardDebt = 0;
    Object.values(fc.cardSummaries).forEach((cs) => {
      totalCardDebt += cs.usedLimit;
    });

    const totalDebtTRY = totalLoanDebt + totalCardDebt;
    const netWorthTRY = totalAssetsTRY - totalDebtTRY;
    const netWorthUSD = (Number(r.USD) || 0) > 0 ? netWorthTRY / Number(r.USD) : 0;

    return {
      breakdownTRY: { TRY: tryCash, USD: usdTry, EUR: eurTry, GOLD_GR: goldTry },
      totalAssetsTRY,
      totalLoanDebt,
      totalCardDebt,
      totalDebtTRY,
      netWorthTRY,
      netWorthUSD
    };
  }

  /**
   * Yeni aya gecis: sabit gider/gelir tiklerini sifirlar, aktif kredilerin kalan taksitini 1 dusurur,
   * her kartin bu ayki kesilmemis harcamalarini yeni ayin kesilmis ekstresine tasir.
   */
  function advanceToNextMonth(data) {
    const next = JSON.parse(JSON.stringify(data));
    const fc = computeForecast(data, 2);
    const m0 = fc.months[0];
    const sal = computeSalary(data.salary);

    // Gecmis ay ozetini arsivle
    next.monthHistory = Array.isArray(next.monthHistory) ? next.monthHistory : [];
    next.monthHistory.unshift({
      monthKey: data.activeMonth || currentMonthKey(),
      label: m0.label,
      salaryBeklenen: sal.beklenen,
      salaryYatan: sal.yatan,
      salaryFark: sal.fark,
      incomeTotal: m0.incomeTotal,
      totalOutflow: m0.totalOutflow,
      netCashFlow: m0.netCashFlow,
      archivedAt: new Date().toISOString()
    });
    if (next.monthHistory.length > 24) next.monthHistory = next.monthHistory.slice(0, 24);

    const nextMonth = addMonths(data.activeMonth || currentMonthKey(), 1);
    next.activeMonth = nextMonth;
    next.updatedAt = new Date().toISOString();

    // Yeni ayda maas mesai ve yatan sifirlanir (base, kur ve yemek kalir)
    if (next.salary) {
      next.salary.mesai = 0;
      next.salary.yatan = 0;
      next.salary.received = false;
    }

    // Tek seferlik eski gelirleri temizle, duzenli gelirleri yeni ayda bekliyor yap
    next.incomes = (next.incomes || [])
      .filter((inc) => inc.recurring !== false || (inc.month && monthDiff(nextMonth, inc.month) >= 0))
      .map((inc) => Object.assign({}, inc, { received: false }));

    next.fixedExpenses = (next.fixedExpenses || []).map((fx) => Object.assign({}, fx, { paid: false }));

    next.loans = (next.loans || []).map((ln) => {
      const rem = Math.max(0, Math.round(Number(ln.remainingInstallments) || 0) - 1);
      return Object.assign({}, ln, { remainingInstallments: rem, paidThisMonth: false });
    }).filter((ln) => ln.remainingInstallments > 0);

    // Bu ay kesilmemis olan harcamalar yeni ayda kesilmis ekstreye donusur;
    // harcama girilmediyse ve 5 ay ortalamasi aciksa son 5 ay ortalamasi tahmini ekstre olarak gelir
    const useAvg = data.useCardAvgForecast !== false;
    next.cards = (next.cards || []).map((c) => {
      const cs = fc.cardSummaries[c.id];
      let newBilled = cs ? Math.round(cs.currentMonthUnbilled) : 0;
      if (newBilled <= 0 && useAvg && cs && cs.avg5 > 0) {
        newBilled = cs.avg5;
      }
      return Object.assign({}, c, { billedBalance: newBilled, billedConfirmed: false, billedPaid: newBilled <= 0 });
    });

    // Tum taksitleri onceki aylarda bitmis islemleri temizle
    const cardMap = {};
    next.cards.forEach((c) => { cardMap[c.id] = c; });
    next.cardTransactions = (next.cardTransactions || []).filter((tx) => {
      const card = cardMap[tx.cardId];
      if (!card) return false;
      const inst = Math.max(1, Math.round(Number(tx.installments) || 1));
      const firstM = firstStatementMonth(tx.date, card.cutoffDay);
      const endOffset = monthDiff(nextMonth, firstM) + inst - 1;
      return endOffset >= 0;
    });

    return next;
  }

  // -------------------------------------------------------------------------
  // Kooperatif & Apsiyon Gecikme Tazminati Motoru (Aylik Butceden %100 Izole)
  // -------------------------------------------------------------------------
  function parseISODateUTC(iso) {
    if (!iso || typeof iso !== "string") return null;
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }

  function diffDaysISO(startISO, endISO) {
    const a = parseISODateUTC(startISO);
    const b = parseISODateUTC(endISO);
    if (a == null || b == null) return 0;
    return Math.round((b - a) / 86400000);
  }

  function getDailyRateForDate(rateSchedule, dateISO, overrideMonthlyPct) {
    if (overrideMonthlyPct != null && Number(overrideMonthlyPct) > 0) {
      return (Number(overrideMonthlyPct) / 100) / 30;
    }
    const list = (Array.isArray(rateSchedule) ? rateSchedule : [])
      .slice()
      .sort((a, b) => String(a.from || "").localeCompare(String(b.from || "")));
    let chosen = list.length ? Number(list[0].dailyRate) || (0.02 / 30) : (0.02 / 30);
    for (let i = 0; i < list.length; i++) {
      if (!list[i].from || String(dateISO || "") >= String(list[i].from)) {
        chosen = Number(list[i].dailyRate) || chosen;
      }
    }
    return chosen;
  }

  /**
   * Apsiyon FIFO + Oransal Gecikme Tazminati Motoru:
   * - Odemeler en eski Apsiyon borcundan (FIFO) kapatilir.
   * - Gecikmeli borca yapilan kismi odeme oransal bolunur:
   *     gun = (odemeTarihi - tazminatBaslangicTarihi) + 1  (her iki gun dahil)
   *     kapananAnapara = odeme / (1 + gun * gunlukOran)
   *     kapananTazminat = odeme - kapananAnapara
   * - Kalan anapara tazminatBaslangicTarihi'nden asOfISO'ya kadar basit gunluk faiz isler.
   */
  function computeCooperative(coopRaw, asOfISO, simOptions) {
    const coop = mergeCooperative(coopRaw);
    const refDate = (asOfISO && /^\d{4}-\d{2}-\d{2}$/.test(asOfISO)) ? asOfISO : todayISO();
    const sim = simOptions || {};
    const overrideMonthlyPct = sim.overrideMonthlyPct ? Number(sim.overrideMonthlyPct) : null;
    const curRates = coop.currentRates || { EUR: 55.5, USD: 47.5, GOLD_GR: 5200 };

    const apsDebtStates = [];
    const apsStateByEntryId = {};
    (coop.entries || []).forEach((en, idx) => {
      if (en.apsiyonDebt && Number(en.scheduledTL) > 0) {
        const st = {
          entryId: en.id,
          idx,
          label: en.label || en.type || "",
          amount: Number(en.scheduledTL) || 0,
          remPrin: Number(en.scheduledTL) || 0,
          dueDate: en.dueDate || "",
          tazStart: en.tazminatStartDate || "",
          dailyRate: getDailyRateForDate(coop.rateSchedule, en.tazminatStartDate || en.dueDate, overrideMonthlyPct),
          tazPaid: 0,
          tazAccruedUnpaid: 0,
          tazTotal: 0,
          paidPrin: 0,
          recordedTazminatTL: Number(en.recordedTazminatTL) || 0
        };
        apsDebtStates.push(st);
        apsStateByEntryId[en.id] = st;
      }
    });

    const allApsPays = (coop.apsiyonPayments || []).map((p) => ({
      date: p.date,
      amountTL: Number(p.amountTL) || 0,
      note: p.note || "",
      isSim: false
    }));
    if (sim.extraPaymentTL && Number(sim.extraPaymentTL) > 0 && sim.extraPaymentDate) {
      allApsPays.push({
        date: sim.extraPaymentDate,
        amountTL: Number(sim.extraPaymentTL),
        note: "Simülasyon Ödemesi",
        isSim: true
      });
    }
    allApsPays.sort((a, b) => String(a.date || "").localeCompare(String(b.date || "")));

    let apsiyonPaidTotalTL = 0;
    allApsPays.forEach((pay) => {
      if (pay.date && pay.date > refDate) return;
      let left = Number(pay.amountTL) || 0;
      if (left <= 0) return;
      apsiyonPaidTotalTL += left;
      for (let i = 0; i < apsDebtStates.length && left > 0.005; i++) {
        const d = apsDebtStates[i];
        if (d.remPrin <= 0.005) continue;
        let factor = 0;
        if (d.tazStart && pay.date >= d.tazStart) {
          const days = diffDaysISO(d.tazStart, pay.date) + 1;
          if (days > 0) factor = days * d.dailyRate;
        }
        const maxNeeded = d.remPrin * (1 + factor);
        if (left >= maxNeeded - 0.005) {
          const prinPay = d.remPrin;
          const tazPay = prinPay * factor;
          d.paidPrin += prinPay;
          d.tazPaid += tazPay;
          d.remPrin = 0;
          left -= (prinPay + tazPay);
        } else {
          const prinPay = left / (1 + factor);
          const tazPay = left - prinPay;
          d.paidPrin += prinPay;
          d.tazPaid += tazPay;
          d.remPrin -= prinPay;
          left = 0;
        }
      }
    });

    let totalCalcTazminatTL = 0;
    let totalPaidTazminatTL = 0;
    let totalUnpaidTazminatTL = 0;
    let totalRecordedTazminatTL = 0;
    let apsiyonDebtTotalTL = 0;
    let apsiyonRemPrinTotalTL = 0;
    let dailyAccruingTL = 0;

    apsDebtStates.forEach((d) => {
      apsiyonDebtTotalTL += d.amount;
      totalRecordedTazminatTL += d.recordedTazminatTL;
      if (d.remPrin > 0.005) {
        apsiyonRemPrinTotalTL += d.remPrin;
        if (d.tazStart && refDate >= d.tazStart) {
          const days = diffDaysISO(d.tazStart, refDate) + 1;
          if (days > 0) {
            d.tazAccruedUnpaid = d.remPrin * days * d.dailyRate;
            dailyAccruingTL += d.remPrin * d.dailyRate;
          }
        }
      }
      d.tazPaid = Math.round(d.tazPaid * 100) / 100;
      d.tazAccruedUnpaid = Math.round(d.tazAccruedUnpaid * 100) / 100;
      d.tazTotal = Math.round((d.tazPaid + d.tazAccruedUnpaid) * 100) / 100;
      totalPaidTazminatTL += d.tazPaid;
      totalUnpaidTazminatTL += d.tazAccruedUnpaid;
      totalCalcTazminatTL += d.tazTotal;
    });
    totalPaidTazminatTL = Math.round(totalPaidTazminatTL * 100) / 100;
    totalUnpaidTazminatTL = Math.round(totalUnpaidTazminatTL * 100) / 100;
    totalCalcTazminatTL = Math.round(totalCalcTazminatTL * 100) / 100;
    totalRecordedTazminatTL = Math.round(totalRecordedTazminatTL * 100) / 100;

    let totalScheduledTL = 0;
    let totalPaidTL = 0;
    let totalRemainingTL = 0;
    let totalPaidEUR = 0;
    let totalPaidUSD = 0;
    let totalPaidGOLD = 0;

    const rows = (coop.entries || []).map((en) => {
      const sched = Number(en.scheduledTL) || 0;
      const pays = Array.isArray(en.payments) ? en.payments : [];
      let paidTL = 0;
      let paidEUR = 0;
      let paidUSD = 0;
      let paidGOLD = 0;

      pays.forEach((p) => {
        const amt = Number(p.amountTL) || 0;
        if (amt <= 0) return;
        const eurR = Number(p.eurRate) || Number(curRates.EUR) || 1;
        const usdR = Number(p.usdRate) || Number(curRates.USD) || 1;
        const goldR = Number(p.goldRate) || Number(curRates.GOLD_GR) || 1;
        paidTL += amt;
        paidEUR += amt / eurR;
        paidUSD += amt / usdR;
        paidGOLD += amt / goldR;
      });

      const remTL = Math.max(0, Math.round((sched - paidTL) * 100) / 100);
      const remEUR = curRates.EUR > 0 ? remTL / curRates.EUR : 0;
      const remUSD = curRates.USD > 0 ? remTL / curRates.USD : 0;
      const remGOLD = curRates.GOLD_GR > 0 ? remTL / curRates.GOLD_GR : 0;

      const aps = apsStateByEntryId[en.id] || null;
      const calcTaz = aps ? aps.tazTotal : 0;
      const recTaz = Number(en.recordedTazminatTL) || 0;
      const apsRemPrin = aps ? Math.round(aps.remPrin * 100) / 100 : remTL;
      const rowDailyInt = (aps && aps.remPrin > 0.005 && aps.tazStart && refDate >= aps.tazStart)
        ? (aps.remPrin * aps.dailyRate)
        : 0;

      let status = "upcoming";
      if (sched > 0 && remTL <= 1 && (!aps || aps.remPrin <= 1)) {
        status = "paid";
      } else if (en.tazminatStartDate && refDate >= en.tazminatStartDate && (remTL > 1 || (aps && aps.remPrin > 1))) {
        status = "overdue";
      } else if (paidTL > 0 && remTL > 1) {
        status = "partial";
      } else if (en.dueDate && en.dueDate <= refDate && remTL > 1) {
        status = "overdue";
      }

      totalScheduledTL += sched;
      totalPaidTL += paidTL;
      totalRemainingTL += remTL;
      totalPaidEUR += paidEUR;
      totalPaidUSD += paidUSD;
      totalPaidGOLD += paidGOLD;

      return {
        entry: en,
        scheduledTL: sched,
        paidTL,
        remainingTL: remTL,
        paidEUR,
        paidUSD,
        paidGOLD,
        remEUR,
        remUSD,
        remGOLD,
        avgEurRate: paidEUR > 0 ? paidTL / paidEUR : (pays[0] ? Number(pays[0].eurRate) || 0 : 0),
        avgUsdRate: paidUSD > 0 ? paidTL / paidUSD : (pays[0] ? Number(pays[0].usdRate) || 0 : 0),
        avgGoldRate: paidGOLD > 0 ? paidTL / paidGOLD : (pays[0] ? Number(pays[0].goldRate) || 0 : 0),
        calcTazminatTL: calcTaz,
        tazPaidTL: aps ? aps.tazPaid : 0,
        tazUnpaidTL: aps ? aps.tazAccruedUnpaid : 0,
        recordedTazminatTL: recTaz,
        apsiyonRemPrinTL: apsRemPrin,
        dailyInterestTL: rowDailyInt,
        monthlyRatePct: aps ? Math.round(aps.dailyRate * 30 * 10000) / 100 : 0,
        status
      };
    });

    const totalRemainingWithTazTL = Math.round((totalRemainingTL + totalCalcTazminatTL) * 100) / 100;
    const apsiyonBalanceTL = Math.round((apsiyonDebtTotalTL + totalCalcTazminatTL - apsiyonPaidTotalTL) * 100) / 100;

    return {
      asOfISO: refDate,
      rows,
      apsiyonAudit: apsDebtStates,
      totals: {
        totalScheduledTL: Math.round(totalScheduledTL * 100) / 100,
        totalPaidTL: Math.round(totalPaidTL * 100) / 100,
        totalRemainingTL: Math.round(totalRemainingTL * 100) / 100,
        totalCalcTazminatTL,
        totalPaidTazminatTL,
        totalUnpaidTazminatTL,
        totalRecordedTazminatTL,
        totalRemainingWithTazTL,
        totalPaidEUR,
        totalPaidUSD,
        totalPaidGOLD,
        totalRemainingEUR: curRates.EUR > 0 ? totalRemainingWithTazTL / curRates.EUR : 0,
        totalRemainingUSD: curRates.USD > 0 ? totalRemainingWithTazTL / curRates.USD : 0,
        totalRemainingGOLD: curRates.GOLD_GR > 0 ? totalRemainingWithTazTL / curRates.GOLD_GR : 0,
        apsiyonDebtTotalTL: Math.round(apsiyonDebtTotalTL * 100) / 100,
        apsiyonPaidTotalTL: Math.round(apsiyonPaidTotalTL * 100) / 100,
        apsiyonRemPrinTotalTL: Math.round(apsiyonRemPrinTotalTL * 100) / 100,
        apsiyonBalanceTL,
        dailyAccruingTL: Math.round(dailyAccruingTL * 100) / 100
      }
    };
  }

  global.FinanceEngine = {
    uid,
    todayISO,
    currentMonthKey,
    addMonths,
    monthDiff,
    formatMonthLabel,
    formatMonthShort,
    formatTRY,
    formatNum,
    computeSalary,
    firstStatementMonth,
    daysUntilCutoff,
    createEmptyData,
    createEmptyCooperative,
    createSampleData,
    validateAndMigrateData,
    computeCardRollingAverages,
    computeForecast,
    computeNetWorth,
    computeCooperative,
    advanceToNextMonth
  };
})(typeof window !== "undefined" ? window : globalThis);
