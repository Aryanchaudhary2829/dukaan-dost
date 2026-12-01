import { sanitizeText } from "./security.js";

function normalizeNumerals(str) {
  return String(str || "")
    .replace(/[\u0AE6-\u0AEF]/g, d => String(d.charCodeAt(0) - 0x0ae6))
    .replace(/[\u0966-\u096F]/g, d => String(d.charCodeAt(0) - 0x0966));
}

const DAY_MS = 24 * 60 * 60 * 1000;

function startOfLocalDay(date) {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatINR(n) {
  return `₹${Math.round(Number(n || 0)).toLocaleString("en-IN")}`;
}

export function detectQueryLanguage(raw, fallbackLang = "en-IN") {
  const text = String(raw || "");
  if (/[\u0A80-\u0AFF]/.test(text)) return "gu-IN";
  if (/[\u0900-\u097F]/.test(text)) return "hi-IN";
  const lower = text.toLowerCase();
  if (/\b(ketla|ketlu|baki|aaje|aathavadiye|mahine|koni|paise|udhaar|jama|chhe|aapo)\b/.test(lower)) {
    return "gu-IN";
  }
  if (/\b(kitna|kitne|udhar|baki|aaj|hafte|mahine|kisne|paisa|paise|mile|dena|hai)\b/.test(lower)) {
    return "hi-IN";
  }
  if (/[a-zA-Z]/.test(text)) return "en-IN";
  return fallbackLang || "en-IN";
}

export function findMatchingCustomers(raw, customers = []) {
  const normalized = normalizeNumerals(String(raw || "")).toLowerCase();
  if (!normalized || !Array.isArray(customers)) return [];
  const exact = [];
  const partial = [];
  for (const c of customers) {
    if (!c?.name) continue;
    const nameLower = c.name.trim().toLowerCase();
    if (!nameLower) continue;
    const escaped = nameLower.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const firstName = nameLower.split(/\s+/)[0];
    const escapedFirst = firstName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${escaped}\\b`, "i").test(normalized)) {
      exact.push(c);
    } else if (
      (nameLower.length >= 3 && normalized.includes(nameLower)) ||
      (firstName.length >= 3 && new RegExp(`\\b${escapedFirst}\\b`, "i").test(normalized))
    ) {
      partial.push(c);
    }
  }
  return exact.length ? exact : partial;
}

/**
 * Deterministic business intelligence calculations from actual ledger records.
 */
export function analyzeBusinessData(data, now = new Date()) {
  const customers = Array.isArray(data?.customers) ? data.customers : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];

  const todayStart = startOfLocalDay(now).getTime();
  const weekStart = todayStart - 6 * DAY_MS;
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const lastMonthStart = new Date(now.getFullYear(), now.getMonth() - 1, 1).getTime();
  const lastMonthEnd = monthStart - 1;
  const twoWeeksAgo = todayStart - 13 * DAY_MS;
  const thirtyDaysAgo = now.getTime() - 30 * DAY_MS;

  let totalOutstanding = 0;
  for (const c of customers) {
    totalOutstanding += Math.max(0, Number(c.balance || 0));
  }

  let totalCreditGiven = 0;
  let totalPaymentsReceived = 0;
  let totalCreditTxCount = 0;
  let totalPaymentTxCount = 0;

  const today = { credit: 0, payments: 0, txCount: 0 };
  const thisWeek = { credit: 0, payments: 0, txCount: 0 };
  const thisMonth = { credit: 0, payments: 0, txCount: 0 };
  const lastMonth = { credit: 0, payments: 0, txCount: 0 };

  const customerTxMap = new Map();

  for (const tx of transactions) {
    const amount = Number(tx.amount || 0);
    if (!Number.isFinite(amount) || amount <= 0) continue;
    const ts = new Date(tx.date).getTime();
    if (!Number.isFinite(ts)) continue;
    const isPayment = tx.type === "payment";

    if (isPayment) {
      totalPaymentsReceived += amount;
      totalPaymentTxCount += 1;
    } else {
      totalCreditGiven += amount;
      totalCreditTxCount += 1;
    }

    if (ts >= todayStart) {
      today.txCount += 1;
      if (isPayment) today.payments += amount;
      else today.credit += amount;
    }
    if (ts >= weekStart) {
      thisWeek.txCount += 1;
      if (isPayment) thisWeek.payments += amount;
      else thisWeek.credit += amount;
    }
    if (ts >= monthStart) {
      thisMonth.txCount += 1;
      if (isPayment) thisMonth.payments += amount;
      else thisMonth.credit += amount;
    }
    if (ts >= lastMonthStart && ts <= lastMonthEnd) {
      lastMonth.txCount += 1;
      if (isPayment) lastMonth.payments += amount;
      else lastMonth.credit += amount;
    }

    if (!customerTxMap.has(tx.customerId)) {
      customerTxMap.set(tx.customerId, []);
    }
    customerTxMap.get(tx.customerId).push({ ...tx, _ts: ts });
  }

  const customersWithBalance = customers
    .filter(c => Number(c.balance || 0) > 0)
    .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0));

  const topDebtors = customersWithBalance.slice(0, 5);

  // Overdue rule: customer has balance > 0 AND (last payment was >= 30 days ago, OR never paid and oldest credit is >= 30 days ago)
  const overdue30Days = [];
  const increasingBalances = [];
  const regularPayers = [];

  for (const c of customers) {
    const txList = (customerTxMap.get(c.id) || []).sort((a, b) => b._ts - a._ts);
    const payments = txList.filter(t => t.type === "payment");
    const credits = txList.filter(t => t.type === "credit");
    const balance = Number(c.balance || 0);

    if (payments.length >= 2) {
      regularPayers.push(c);
    }

    if (balance > 0) {
      const lastPaymentTs = payments[0]?._ts ?? null;
      const oldestCreditTs = credits[credits.length - 1]?._ts ?? null;
      if (
        (lastPaymentTs !== null && lastPaymentTs <= thirtyDaysAgo) ||
        (lastPaymentTs === null && oldestCreditTs !== null && oldestCreditTs <= thirtyDaysAgo)
      ) {
        overdue30Days.push({
          ...c,
          lastPaymentDate: lastPaymentTs ? new Date(lastPaymentTs).toISOString() : null
        });
      }

      let recentCredit = 0;
      let recentPayment = 0;
      for (const t of txList) {
        if (t._ts >= twoWeeksAgo) {
          if (t.type === "payment") recentPayment += Number(t.amount || 0);
          else recentCredit += Number(t.amount || 0);
        }
      }
      if (recentCredit > recentPayment) {
        increasingBalances.push({ ...c, recentNetIncrease: recentCredit - recentPayment });
      }
    }
  }

  const paymentDiff = thisMonth.payments - lastMonth.payments;
  const creditDiff = thisMonth.credit - lastMonth.credit;
  const collectionTrend = paymentDiff > 0 ? "up" : paymentDiff < 0 ? "down" : "flat";

  const actionableInsights = [];
  if (topDebtors[0] && totalOutstanding > 0) {
    const share = Math.round((Number(topDebtors[0].balance) / totalOutstanding) * 100);
    actionableInsights.push({
      title: "Largest Outstanding Balance",
      whatHappened: `${topDebtors[0].name} holds ${share}% of your total outstanding udhaar.`,
      supportingData: `${formatINR(topDebtors[0].balance)} out of ${formatINR(totalOutstanding)} total`,
      whyItMatters: "High concentration in one account increases cash-flow risk.",
      suggestedAction: `Send a polite payment reminder to ${topDebtors[0].name} today.`
    });
  }
  if (overdue30Days.length > 0) {
    actionableInsights.push({
      title: "30+ Days Without Payment",
      whatHappened: `${overdue30Days.length} customer(s) with pending balances have not paid in 30+ days.`,
      supportingData: overdue30Days.slice(0, 3).map(c => `${c.name} (${formatINR(c.balance)})`).join(", "),
      whyItMatters: "Older dues are harder to recover if left unfollowed.",
      suggestedAction: "Call or message these customers first to agree on a partial payment."
    });
  }
  if (lastMonth.payments > 0 && paymentDiff < 0) {
    actionableInsights.push({
      title: "Collections Below Last Month",
      whatHappened: "This month's collections are lower than last month's.",
      supportingData: `This month ${formatINR(thisMonth.payments)} vs last month ${formatINR(lastMonth.payments)}`,
      whyItMatters: "Lower collections reduce available working capital for inventory.",
      suggestedAction: "Prioritize follow-ups with customers who have increasing balances."
    });
  }

  return {
    totalCustomers: customers.length,
    totalOutstanding,
    totalCreditGiven,
    totalPaymentsReceived,
    totalCreditTxCount,
    totalPaymentTxCount,
    today,
    thisWeek,
    thisMonth,
    lastMonth,
    monthOverMonth: { paymentDiff, creditDiff, collectionTrend },
    customersWithBalance,
    topDebtors,
    overdue30Days,
    increasingBalances,
    regularPayers,
    actionableInsights
  };
}

/**
 * Structured NLU intent detection.
 */
export function detectBusinessQueryIntent(raw, customers = [], fallbackLang = "en-IN") {
  const text = normalizeNumerals(sanitizeText(String(raw || ""), 300));
  const lower = text.toLowerCase();
  const lang = detectQueryLanguage(text, fallbackLang);
  const customerMatches = findMatchingCustomers(text, customers);

  if (customerMatches.length > 0) {
    let subIntent = "overview";
    if (/(last.*pay|when.*paid|છેલ્લે.*ચુકવ|ક્યારે.*આપ્યા|आखिरी.*भुगतान|कब.*दिए)/i.test(lower)) {
      subIntent = "last_payment";
    } else if (/(this month|આ મહિને|इस महीने)/i.test(lower)) {
      subIntent = "monthly_credit";
    } else if (/(history|recent|transactions|યાદી|ઇતિહાસ|हिस्ट्री|लेनदेन)/i.test(lower)) {
      subIntent = "recent_history";
    } else if (/(balance|owe|baki|બાકી|લેવાના|बाकी|उधार)/i.test(lower)) {
      subIntent = "balance";
    }
    return { intent: "customer_query", subIntent, customerMatches, lang, raw: text };
  }

  if (/(top\s*5|top\s*five|highest|most|owes.*most|સૌથી વધારે|ટોપ|सबसे ज्यादा|सबसे अधिक)/i.test(lower)) {
    return { intent: "top_debtors", lang, raw: text };
  }
  if (/(30\s*days|overdue|haven't paid|not paid|૩૦\s*દિવસ|30\s*દિવસ|30\s*दिन|३०\s*दिन|नहीं दिया)/i.test(lower)) {
    return { intent: "overdue_30d", lang, raw: text };
  }
  if (/(compare|last month|previous month|ગયા મહિના|પાછલા મહિના|पिछले महीने|तुलना)/i.test(lower)) {
    return { intent: "month_comparison", lang, raw: text };
  }
  if (/(increasing|growing|વધતી|વધી|बढ़|बढ़ती)/i.test(lower)) {
    return { intent: "increasing_balances", lang, raw: text };
  }
  if (/(focus|improve|recommend|suggest|advice|શું કરવું|સલાહ|क्या करूँ|सुझाव|फोकस)/i.test(lower)) {
    return { intent: "focus_recommendations", lang, raw: text };
  }
  if (/(today|આજ|આજે|आज)/i.test(lower)) {
    return { intent: "today_summary", lang, raw: text };
  }
  if (/(week|અઠવાડિય|હફ્ત|हफ्त|सप्ताह)/i.test(lower)) {
    return { intent: "week_collections", lang, raw: text };
  }
  if (/(month|મહિન|महीन)/i.test(lower)) {
    return { intent: "month_summary", lang, raw: text };
  }
  if (/(outstanding|pending|baki|બાકી|बाकी)/i.test(lower)) {
    return { intent: "outstanding_list", lang, raw: text };
  }

  return { intent: "general_summary", lang, raw: text };
}

function replyByLang(lang, { en, hi, gu }) {
  if (lang === "gu-IN") return gu || en;
  if (lang === "hi-IN") return hi || en;
  return en;
}

/**
 * Deterministic local business-query engine.
 */
export function answerBusinessQueryLocally(raw, data, fallbackLang = "en-IN") {
  const customers = Array.isArray(data?.customers) ? data.customers : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];
  const nlu = detectBusinessQueryIntent(raw, customers, fallbackLang);
  const analysis = analyzeBusinessData(data);

  if (customers.length === 0 && transactions.length === 0) {
    return {
      ok: true,
      source: "local",
      lang: nlu.lang,
      intent: nlu.intent,
      answer: replyByLang(nlu.lang, {
        en: "Your ledger is currently empty. Add a customer or record a transaction to see business insights.",
        hi: "आपका खाता अभी खाली है। बिज़नेस जानकारी देखने के लिए ग्राहक या लेनदेन जोड़ें।",
        gu: "તમારો ખાતાવહી હાલ ખાલી છે. બિઝનેસ માહિતી જોવા માટે ગ્રાહક અથવા વ્યવહાર ઉમેરો."
      }),
      highlights: [],
      insights: []
    };
  }

  if (nlu.intent === "customer_query") {
    if (nlu.customerMatches.length > 1) {
      const names = nlu.customerMatches.map(c => c.name).join(", ");
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: "ambiguous_customer",
        ambiguousCustomers: nlu.customerMatches,
        answer: replyByLang(nlu.lang, {
          en: `Multiple customers match your question (${names}). Please specify which customer you mean.`,
          hi: `आपके सवाल से एक से ज़्यादा ग्राहक मिलते हैं (${names})। कृपया सही ग्राहक का नाम चुनें।`,
          gu: `તમારા પ્રશ્ન સાથે એકથી વધુ ગ્રાહકો મળે છે (${names}). કૃપા કરીને ચોક્કસ ગ્રાહક પસંદ કરો.`
        }),
        highlights: [],
        insights: []
      };
    }

    const cust = nlu.customerMatches[0];
    const custTx = transactions
      .filter(t => t.customerId === cust.id)
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    const lastPay = custTx.find(t => t.type === "payment");
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    const monthCredit = custTx
      .filter(t => t.type === "credit" && new Date(t.date).getTime() >= monthStart)
      .reduce((s, t) => s + Number(t.amount || 0), 0);

    if (nlu.subIntent === "last_payment") {
      const ans = lastPay
        ? replyByLang(nlu.lang, {
            en: `${cust.name} last paid ${formatINR(lastPay.amount)} on ${new Date(lastPay.date).toLocaleDateString("en-IN")}. Current balance: ${formatINR(cust.balance)}.`,
            hi: `${cust.name} ने आखिरी बार ${new Date(lastPay.date).toLocaleDateString("en-IN")} को ${formatINR(lastPay.amount)} दिए थे। अभी बाकी: ${formatINR(cust.balance)}।`,
            gu: `${cust.name} એ છેલ્લે ${new Date(lastPay.date).toLocaleDateString("en-IN")} ના રોજ ${formatINR(lastPay.amount)} ચૂકવ્યા હતા. હાલનું બાકી: ${formatINR(cust.balance)}.`
          })
        : replyByLang(nlu.lang, {
            en: `${cust.name} has no recorded payments yet. Current outstanding balance: ${formatINR(cust.balance)}.`,
            hi: `${cust.name} का अभी तक कोई भुगतान दर्ज नहीं है। कुल बाकी: ${formatINR(cust.balance)}।`,
            gu: `${cust.name} ની હજુ સુધી કોઈ ચુકવણી નોંધાયેલી નથી. હાલનું બાકી: ${formatINR(cust.balance)}.`
          });
      return { ok: true, source: "local", lang: nlu.lang, intent: nlu.intent, answer: ans, highlights: [{ label: cust.name, value: formatINR(cust.balance) }], insights: [] };
    }

    if (nlu.subIntent === "monthly_credit") {
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: replyByLang(nlu.lang, {
          en: `${cust.name} took ${formatINR(monthCredit)} in credit this month. Total outstanding balance: ${formatINR(cust.balance)}.`,
          hi: `${cust.name} ने इस महीने ${formatINR(monthCredit)} का उधार लिया है। कुल बाकी: ${formatINR(cust.balance)}।`,
          gu: `${cust.name} એ આ મહિને ${formatINR(monthCredit)} નું ઉધાર લીધું છે. કુલ બાકી: ${formatINR(cust.balance)}.`
        }),
        highlights: [{ label: "This Month Credit", value: formatINR(monthCredit) }, { label: "Balance", value: formatINR(cust.balance) }],
        insights: []
      };
    }

    if (nlu.subIntent === "recent_history") {
      const recent = custTx.slice(0, 3).map(t => `${t.type === "payment" ? "Jama" : "Udhar"} ${formatINR(t.amount)} (${new Date(t.date).toLocaleDateString("en-IN")})`).join("; ");
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: recent
          ? `${cust.name} — Balance: ${formatINR(cust.balance)}. Recent: ${recent}.`
          : `${cust.name} has no transactions yet.`,
        highlights: [{ label: cust.name, value: formatINR(cust.balance) }],
        insights: []
      };
    }

    return {
      ok: true,
      source: "local",
      lang: nlu.lang,
      intent: nlu.intent,
      answer: replyByLang(nlu.lang, {
        en: `${cust.name}'s current outstanding balance is ${formatINR(cust.balance)} (${custTx.length} total transactions).`,
        hi: `${cust.name} का अभी का कुल बाकी ${formatINR(cust.balance)} है (${custTx.length} कुल लेनदेन)।`,
        gu: `${cust.name} નું હાલનું બાકી ${formatINR(cust.balance)} છે (${custTx.length} કુલ વ્યવહારો).`
      }),
      highlights: [{ label: cust.name, value: formatINR(cust.balance) }],
      insights: []
    };
  }

  switch (nlu.intent) {
    case "top_debtors": {
      const list = analysis.topDebtors.map((c, i) => `${i + 1}. ${c.name} (${formatINR(c.balance)})`).join(", ");
      const top = analysis.topDebtors[0];
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: top
          ? replyByLang(nlu.lang, {
              en: `${top.name} owes you the most (${formatINR(top.balance)}). Top customers: ${list}.`,
              hi: `सबसे ज़्यादा उधार ${top.name} पर बाकी है (${formatINR(top.balance)})। शीर्ष ग्राहक: ${list}।`,
              gu: `સૌથી વધારે બાકી ${top.name} પાસે છે (${formatINR(top.balance)}). ટોચના ગ્રાહકો: ${list}.`
            })
          : replyByLang(nlu.lang, {
              en: "No customer has an outstanding balance right now.",
              hi: "अभी किसी भी ग्राहक पर कोई उधार बाकी नहीं है।",
              gu: "હાલ કોઈ ગ્રાહક પર ઉધાર બાકી નથી."
            }),
        highlights: analysis.topDebtors.slice(0, 3).map(c => ({ label: c.name, value: formatINR(c.balance) })),
        insights: analysis.actionableInsights
      };
    }

    case "overdue_30d": {
      const list = analysis.overdue30Days.map(c => `${c.name} (${formatINR(c.balance)})`).join(", ");
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: analysis.overdue30Days.length
          ? replyByLang(nlu.lang, {
              en: `${analysis.overdue30Days.length} customer(s) haven't paid for 30+ days: ${list}.`,
              hi: `${analysis.overdue30Days.length} ग्राहकों ने 30+ दिनों से भुगतान नहीं किया है: ${list}।`,
              gu: `${analysis.overdue30Days.length} ગ્રાહકોએ 30+ દિવસથી ચુકવણી કરી નથી: ${list}.`
            })
          : replyByLang(nlu.lang, {
              en: "Great news — no customers are overdue by 30+ days.",
              hi: "अच्छी खबर — कोई भी ग्राहक 30+ दिनों से बकाया नहीं है।",
              gu: "સારા સમાચાર — કોઈ ગ્રાહક 30+ દિવસથી બાકી નથી."
            }),
        highlights: [{ label: "30+ Days Overdue", value: String(analysis.overdue30Days.length) }],
        insights: analysis.actionableInsights
      };
    }

    case "today_summary":
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: replyByLang(nlu.lang, {
          en: `Today's business: Credit given ${formatINR(analysis.today.credit)}, payments collected ${formatINR(analysis.today.payments)} (${analysis.today.txCount} transactions). Total outstanding: ${formatINR(analysis.totalOutstanding)}.`,
          hi: `आज का हिसाब: उधार दिया ${formatINR(analysis.today.credit)}, वसूली ${formatINR(analysis.today.payments)} (${analysis.today.txCount} लेनदेन)। कुल बाकी: ${formatINR(analysis.totalOutstanding)}।`,
          gu: `આજનો હિસાબ: આપેલ ઉધાર ${formatINR(analysis.today.credit)}, મળેલી ચુકવણી ${formatINR(analysis.today.payments)} (${analysis.today.txCount} વ્યવહારો). કુલ બાકી: ${formatINR(analysis.totalOutstanding)}.`
        }),
        highlights: [
          { label: "Today Credit", value: formatINR(analysis.today.credit) },
          { label: "Today Collected", value: formatINR(analysis.today.payments) }
        ],
        insights: analysis.actionableInsights
      };

    case "week_collections":
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: replyByLang(nlu.lang, {
          en: `In the last 7 days, you collected ${formatINR(analysis.thisWeek.payments)} and gave ${formatINR(analysis.thisWeek.credit)} in credit (${analysis.thisWeek.txCount} transactions).`,
          hi: `पिछले 7 दिनों में आपको ${formatINR(analysis.thisWeek.payments)} मिले और ${formatINR(analysis.thisWeek.credit)} का उधार दिया गया (${analysis.thisWeek.txCount} लेनदेन)।`,
          gu: `છેલ્લા 7 દિવસમાં તમને ${formatINR(analysis.thisWeek.payments)} મળ્યા અને ${formatINR(analysis.thisWeek.credit)} નું ઉધાર આપ્યું (${analysis.thisWeek.txCount} વ્યવહારો).`
        }),
        highlights: [
          { label: "7-Day Collected", value: formatINR(analysis.thisWeek.payments) },
          { label: "7-Day Credit", value: formatINR(analysis.thisWeek.credit) }
        ],
        insights: []
      };

    case "month_summary":
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: replyByLang(nlu.lang, {
          en: `This month: Credit given ${formatINR(analysis.thisMonth.credit)}, payments received ${formatINR(analysis.thisMonth.payments)} (${analysis.thisMonth.txCount} transactions).`,
          hi: `इस महीने: उधार दिया ${formatINR(analysis.thisMonth.credit)}, भुगतान मिला ${formatINR(analysis.thisMonth.payments)} (${analysis.thisMonth.txCount} लेनदेन)।`,
          gu: `આ મહિને: આપેલ ઉધાર ${formatINR(analysis.thisMonth.credit)}, મળેલી ચુકવણી ${formatINR(analysis.thisMonth.payments)} (${analysis.thisMonth.txCount} વ્યવહારો).`
        }),
        highlights: [
          { label: "Month Credit", value: formatINR(analysis.thisMonth.credit) },
          { label: "Month Collected", value: formatINR(analysis.thisMonth.payments) }
        ],
        insights: []
      };

    case "month_comparison":
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: replyByLang(nlu.lang, {
          en: `This month vs last month: Collections ${formatINR(analysis.thisMonth.payments)} vs ${formatINR(analysis.lastMonth.payments)}. Credit given ${formatINR(analysis.thisMonth.credit)} vs ${formatINR(analysis.lastMonth.credit)}.`,
          hi: `इस महीने बनाम पिछले महीने: वसूली ${formatINR(analysis.thisMonth.payments)} बनाम ${formatINR(analysis.lastMonth.payments)}। उधार ${formatINR(analysis.thisMonth.credit)} बनाम ${formatINR(analysis.lastMonth.credit)}।`,
          gu: `આ મહિનો વિરુદ્ધ ગયો મહિનો: વસૂલાત ${formatINR(analysis.thisMonth.payments)} વિરુદ્ધ ${formatINR(analysis.lastMonth.payments)}. ઉધાર ${formatINR(analysis.thisMonth.credit)} વિરુદ્ધ ${formatINR(analysis.lastMonth.credit)}.`
        }),
        highlights: [
          { label: "This Month", value: formatINR(analysis.thisMonth.payments) },
          { label: "Last Month", value: formatINR(analysis.lastMonth.payments) }
        ],
        insights: analysis.actionableInsights
      };

    case "increasing_balances": {
      const list = analysis.increasingBalances.map(c => `${c.name} (+${formatINR(c.recentNetIncrease)})`).join(", ");
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: analysis.increasingBalances.length
          ? replyByLang(nlu.lang, {
              en: `Customers with increasing balances (last 14 days): ${list}.`,
              hi: `पिछले 14 दिनों में इन ग्राहकों का उधार बढ़ा है: ${list}।`,
              gu: `છેલ્લા 14 દિવસમાં આ ગ્રાહકોનું બાકી વધ્યું છે: ${list}.`
            })
          : replyByLang(nlu.lang, {
              en: "No customers show a net balance increase over the last 14 days.",
              hi: "पिछले 14 दिनों में किसी ग्राहक का उधार नहीं बढ़ा है।",
              gu: "છેલ્લા 14 દિવસમાં કોઈ ગ્રાહકનું બાકી વધ્યું નથી."
            }),
        highlights: [],
        insights: analysis.actionableInsights
      };
    }

    case "outstanding_list": {
      const list = analysis.customersWithBalance.map(c => `${c.name} (${formatINR(c.balance)})`).join(", ");
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: analysis.customersWithBalance.length
          ? replyByLang(nlu.lang, {
              en: `${analysis.customersWithBalance.length} customer(s) have outstanding balances totaling ${formatINR(analysis.totalOutstanding)}: ${list}.`,
              hi: `${analysis.customersWithBalance.length} ग्राहकों पर कुल ${formatINR(analysis.totalOutstanding)} बाकी है: ${list}।`,
              gu: `${analysis.customersWithBalance.length} ગ્રાહકો પર કુલ ${formatINR(analysis.totalOutstanding)} બાકી છે: ${list}.`
            })
          : replyByLang(nlu.lang, {
              en: "All customer balances are settled.",
              hi: "सभी ग्राहकों का हिसाब चुकता है।",
              gu: "બધા ગ્રાહકોનો હિસાબ ચૂકતે છે."
            }),
        highlights: [{ label: "Total Outstanding", value: formatINR(analysis.totalOutstanding) }],
        insights: []
      };
    }

    case "focus_recommendations":
    default: {
      const topInsight = analysis.actionableInsights[0];
      return {
        ok: true,
        source: "local",
        lang: nlu.lang,
        intent: nlu.intent,
        answer: topInsight
          ? `${topInsight.whatHappened} ${topInsight.suggestedAction}`
          : replyByLang(nlu.lang, {
              en: `Total outstanding is ${formatINR(analysis.totalOutstanding)} across ${analysis.customersWithBalance.length} customer(s). Today's collections: ${formatINR(analysis.today.payments)}.`,
              hi: `कुल बाकी ${formatINR(analysis.totalOutstanding)} (${analysis.customersWithBalance.length} ग्राहक)। आज की वसूली: ${formatINR(analysis.today.payments)}।`,
              gu: `કુલ બાકી ${formatINR(analysis.totalOutstanding)} (${analysis.customersWithBalance.length} ગ્રાહકો). આજની વસૂલાત: ${formatINR(analysis.today.payments)}.`
            }),
        highlights: [
          { label: "Total Outstanding", value: formatINR(analysis.totalOutstanding) },
          { label: "Today Collected", value: formatINR(analysis.today.payments) }
        ],
        insights: analysis.actionableInsights
      };
    }
  }
}

/**
 * Build minimal, aggregated business context for optional external AI (no phone numbers or full DB).
 */
export function buildSafeAIContext(analysis) {
  return {
    totalCustomers: analysis.totalCustomers,
    totalOutstanding: analysis.totalOutstanding,
    today: analysis.today,
    thisWeek: analysis.thisWeek,
    thisMonth: analysis.thisMonth,
    lastMonth: analysis.lastMonth,
    overdue30DaysCount: analysis.overdue30Days.length,
    topDebtors: analysis.topDebtors.map(c => ({
      firstName: String(c.name || "").split(" ")[0],
      balance: Number(c.balance || 0)
    }))
  };
}

/**
 * Validate and sanitize any external AI response.
 */
export function sanitizeAIResponse(text) {
  if (typeof text !== "string") return "";
  return text
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1200);
}
