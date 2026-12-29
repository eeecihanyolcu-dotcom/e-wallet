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

  function formatTRY(amount) {
    const num = Number(amount) || 0;
    return new Intl.NumberFormat("tr-TR", {
      style: "currency",
      currency: "TRY",
      maximumFractionDigits: 0
    }).format(Math.round(num));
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
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      activeMonth: currentMonthKey(),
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
        EUR: 41.5,
        GOLD_GR: 3450
      },
      driveSync: {
        appsScriptUrl: "",
        secretKey: ""
      }
    };
  }

  function createSampleData() {
    const m0 = currentMonthKey();
    const [y, m] = m0.split("-").map(Number);
    const pad = (n) => String(n).padStart(2, "0");
    return {
      schemaVersion: 1,
      updatedAt: new Date().toISOString(),
      activeMonth: m0,
      incomes: [
        { id: "inc_maas", name: "Aylık Maaş", amount: 75000, day: 1, recurring: true, received: true },
        { id: "inc_ek", name: "Yan Gelir / Prim", amount: 8000, day: 15, recurring: false, month: m0, received: false }
      ],
      fixedExpenses: [
        { id: "fix_kira", name: "Ev Kirası", category: "Konut", amount: 22000, day: 5, paid: true },
        { id: "fix_aidat", name: "Aidat & Faturalar", category: "Fatura", amount: 4800, day: 12, paid: false },
        { id: "fix_net", name: "İnternet & Telefon", category: "Abonelik", amount: 1450, day: 18, paid: false },
        { id: "fix_market", name: "Aylık Mutfak Bütçesi", category: "Market", amount: 12000, day: 10, paid: false }
      ],
      loans: [
        { id: "loan_1", name: "İhtiyaç Kredisi", monthlyPayment: 8500, totalInstallments: 12, remainingInstallments: 3, day: 20, paidThisMonth: false },
        { id: "loan_2", name: "Taşıt Kredisi", monthlyPayment: 11200, totalInstallments: 24, remainingInstallments: 9, day: 25, paidThisMonth: false }
      ],
      cards: [
        { id: "card_1", name: "Bonus / Garanti", color: "#059669", limit: 120000, cutoffDay: 15, dueDay: 25, billedBalance: 9400, billedPaid: false },
        { id: "card_2", name: "Maximum / İş Bankası", color: "#2563EB", limit: 90000, cutoffDay: 24, dueDay: 4, billedBalance: 4200, billedPaid: true }
      ],
      cardTransactions: [
        { id: "tx_1", cardId: "card_1", description: "Haftalık Market", amount: 3600, installments: 1, date: `${y}-${pad(m)}-08` },
        { id: "tx_2", cardId: "card_1", description: "Akaryakıt", amount: 2400, installments: 1, date: `${y}-${pad(m)}-19` },
        { id: "tx_3", cardId: "card_2", description: "Elektronik (4 Taksit)", amount: 16000, installments: 4, date: `${y}-${pad(m)}-10` },
        { id: "tx_4", cardId: "card_1", description: "Giyim (3 Taksit)", amount: 6900, installments: 3, date: `${y}-${pad(m)}-04` }
      ],
      assets: {
        TRY: 28000,
        USD: 650,
        EUR: 200,
        GOLD_GR: 12.5
      },
      rates: {
        USD: 38.5,
        EUR: 41.5,
        GOLD_GR: 3450
      },
      driveSync: {
        appsScriptUrl: "",
        secretKey: ""
      }
    };
  }

  function validateAndMigrateData(raw) {
    const base = createEmptyData();
    if (!raw || typeof raw !== "object") return base;
    return {
      schemaVersion: 1,
      updatedAt: raw.updatedAt || new Date().toISOString(),
      activeMonth: typeof raw.activeMonth === "string" && /^\d{4}-\d{2}$/.test(raw.activeMonth) ? raw.activeMonth : base.activeMonth,
      incomes: Array.isArray(raw.incomes) ? raw.incomes : [],
      fixedExpenses: Array.isArray(raw.fixedExpenses) ? raw.fixedExpenses : [],
      loans: Array.isArray(raw.loans) ? raw.loans : [],
      cards: Array.isArray(raw.cards) ? raw.cards : [],
      cardTransactions: Array.isArray(raw.cardTransactions) ? raw.cardTransactions : [],
      assets: Object.assign({}, base.assets, raw.assets || {}),
      rates: Object.assign({}, base.rates, raw.rates || {}),
      driveSync: Object.assign({}, base.driveSync, raw.driveSync || {})
    };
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

    const months = [];
    for (let m = 0; m < count; m++) {
      const mKey = addMonths(startMonth, m);

      // 1) Gelirler
      let incomeTotal = 0;
      let incomeReceived = 0;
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
          b.unbilled += sc.perMonth;
          b.total += sc.perMonth;
          if (sc.tx.isSimulated) b.simulatedPart += sc.perMonth;
          if (sc.inst > 1 && m === sc.endOffset && !sc.tx.isSimulated) {
            endingItems.push({
              type: "installment",
              name: `${sc.tx.description} (${sc.card.name})`,
              freedAmount: sc.perMonth
            });
          }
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
      cardSummaries[c.id] = {
        cardId: c.id,
        unpaidBilled,
        currentMonthUnbilled,
        nextMonthUnbilled,
        totalFutureDebt: futureTotal,
        usedLimit,
        limitRatio: c.limit > 0 ? Math.min(1, usedLimit / c.limit) : 0,
        daysToCutoff: daysUntilCutoff(c.cutoffDay)
      };
    });

    return {
      startMonth,
      months,
      cardSummaries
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
    const nextMonth = addMonths(data.activeMonth || currentMonthKey(), 1);
    next.activeMonth = nextMonth;
    next.updatedAt = new Date().toISOString();

    // Tek seferlik eski gelirleri temizle, duzenli gelirleri yeni ayda bekliyor yap
    next.incomes = (next.incomes || [])
      .filter((inc) => inc.recurring !== false || (inc.month && monthDiff(nextMonth, inc.month) >= 0))
      .map((inc) => Object.assign({}, inc, { received: false }));

    next.fixedExpenses = (next.fixedExpenses || []).map((fx) => Object.assign({}, fx, { paid: false }));

    next.loans = (next.loans || []).map((ln) => {
      const rem = Math.max(0, Math.round(Number(ln.remainingInstallments) || 0) - 1);
      return Object.assign({}, ln, { remainingInstallments: rem, paidThisMonth: false });
    }).filter((ln) => ln.remainingInstallments > 0);

    // Bu ay kesilmemis olan harcamalar yeni ayda kesilmis ekstreye donusur
    next.cards = (next.cards || []).map((c) => {
      const cs = fc.cardSummaries[c.id];
      const newBilled = cs ? Math.round(cs.currentMonthUnbilled) : 0;
      return Object.assign({}, c, { billedBalance: newBilled, billedPaid: newBilled <= 0 });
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
    firstStatementMonth,
    daysUntilCutoff,
    createEmptyData,
    createSampleData,
    validateAndMigrateData,
    computeForecast,
    computeNetWorth,
    advanceToNextMonth
  };
})(typeof window !== "undefined" ? window : globalThis);
