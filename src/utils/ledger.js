import { matchExistingCustomer, safeId } from "./parser.js";
import { generateUniqueTxId, sanitizeText } from "./security.js";
import { normalizeIndianPhone } from "./reminders.js";

export function addCustomerToLedger(data, rawName, rawPhone = "") {
  const name = sanitizeText(rawName || "", 80);
  const phone = sanitizeText(rawPhone || "", 30) || "Not added";
  if (!name) {
    return { ok: false, error: "Customer name cannot be empty." };
  }

  const duplicate = data.customers.find(
    c => c.name.trim().toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, error: `Customer "${duplicate.name}" already exists.` };
  }

  const newCustomer = {
    id: safeId("c"),
    name,
    balance: 0,
    phone
  };

  return {
    ok: true,
    customer: newCustomer,
    data: {
      ...data,
      customers: [newCustomer, ...data.customers]
    }
  };
}

export function renameCustomerInLedger(data, customerId, rawNewName) {
  const newName = (rawNewName || "").trim();
  if (!newName) {
    return { ok: false, error: "Customer name cannot be empty." };
  }

  const target = data.customers.find(c => c.id === customerId);
  if (!target) {
    return { ok: false, error: "Customer not found." };
  }

  const duplicate = data.customers.find(
    c => c.id !== customerId && c.name.trim().toLowerCase() === newName.toLowerCase()
  );
  if (duplicate) {
    return { ok: false, error: `Another customer named "${duplicate.name}" already exists.` };
  }

  return {
    ok: true,
    data: {
      customers: data.customers.map(c =>
        c.id === customerId ? { ...c, name: newName } : c
      ),
      transactions: data.transactions.map(t =>
        t.customerId === customerId ? { ...t, customerName: newName } : t
      )
    }
  };
}

export function updateCustomerPhoneInLedger(data, customerId, rawPhone) {
  const target = data.customers.find(c => c.id === customerId);
  if (!target) {
    return { ok: false, error: "Customer not found." };
  }
  const check = normalizeIndianPhone(rawPhone);
  if (!check.ok) {
    return { ok: false, error: check.error };
  }
  const local10 = check.phone.slice(2);
  return {
    ok: true,
    phone: local10,
    data: {
      ...data,
      customers: data.customers.map(c =>
        c.id === customerId ? { ...c, phone: local10 } : c
      )
    }
  };
}

export function applyTransactionToLedger(data, { customerName, amount, type, note, date }) {
  const name = sanitizeText(customerName || "", 80);
  const numAmount = Number(amount);
  if (!name || !Number.isFinite(numAmount) || numAmount <= 0) {
    return { ok: false, error: "Please provide a valid customer name and positive amount." };
  }

  const kind = type === "payment" ? "payment" : "credit";
  const signed = kind === "payment" ? -numAmount : numAmount;

  const existing =
    matchExistingCustomer(name, data.customers) ||
    data.customers.find(c => c.name.trim().toLowerCase() === name.toLowerCase());

  const isNewCustomer = !existing;
  const targetCustomer = existing
    ? { ...existing, balance: Math.max(0, existing.balance + signed) }
    : { id: safeId("c"), name, balance: Math.max(0, signed), phone: "Not added" };

  const cleanNote = sanitizeText(note || "", 120);
  const transaction = {
    id: generateUniqueTxId(),
    customerId: targetCustomer.id,
    customerName: targetCustomer.name,
    amount: numAmount,
    type: kind,
    note: cleanNote || (kind === "payment" ? "Payment received" : "Udhar / Credit"),
    date: date || new Date().toISOString()
  };

  const customers = existing
    ? data.customers.map(c => (c.id === existing.id ? targetCustomer : c))
    : [targetCustomer, ...data.customers];

  return {
    ok: true,
    customer: targetCustomer,
    transaction,
    isNewCustomer,
    data: {
      customers,
      transactions: [transaction, ...data.transactions]
    }
  };
}

export function deleteTransactionFromLedger(data, transactionId) {
  const target = data.transactions.find(t => t.id === transactionId);
  if (!target) {
    return { ok: false, error: "Transaction not found." };
  }

  const signedReversal = target.type === "payment" ? target.amount : -target.amount;
  return {
    ok: true,
    deleted: target,
    data: {
      customers: data.customers.map(c =>
        c.id === target.customerId
          ? { ...c, balance: Math.max(0, c.balance + signedReversal) }
          : c
      ),
      transactions: data.transactions.filter(t => t.id !== transactionId)
    }
  };
}

export function editTransactionInLedger(data, transactionId, { amount, type, note }) {
  const target = data.transactions.find(t => t.id === transactionId);
  if (!target) {
    return { ok: false, error: "Transaction not found." };
  }

  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount <= 0) {
    return { ok: false, error: "Amount must be a positive number." };
  }

  const newType = type === "payment" ? "payment" : "credit";
  const reverseOld = target.type === "payment" ? target.amount : -target.amount;
  const applyNew = newType === "payment" ? -numAmount : numAmount;
  const delta = reverseOld + applyNew;
  const cleanNote = (note !== undefined ? String(note) : target.note || "").trim();

  return {
    ok: true,
    data: {
      customers: data.customers.map(c =>
        c.id === target.customerId
          ? { ...c, balance: Math.max(0, c.balance + delta) }
          : c
      ),
      transactions: data.transactions.map(t =>
        t.id === transactionId
          ? {
              ...t,
              amount: numAmount,
              type: newType,
              note: cleanNote || (newType === "payment" ? "Payment received" : "Udhar / Credit")
            }
          : t
      )
    }
  };
}

export function undoLastTransactionInLedger(data, lastAction) {
  const target = lastAction?.transaction || data.transactions[0];
  if (!target) {
    return { ok: false, error: "There is no transaction to undo." };
  }

  const signedReversal = target.type === "payment" ? target.amount : -target.amount;
  const remainingTransactions = data.transactions.filter(t => t.id !== target.id);
  const hasOtherTransactions = remainingTransactions.some(
    t => t.customerId === target.customerId
  );

  const shouldRemoveNewCustomer = Boolean(
    lastAction?.isNewCustomer &&
      lastAction?.transaction?.id === target.id &&
      !hasOtherTransactions
  );

  const customers = shouldRemoveNewCustomer
    ? data.customers.filter(c => c.id !== target.customerId)
    : data.customers.map(c =>
        c.id === target.customerId
          ? { ...c, balance: Math.max(0, c.balance + signedReversal) }
          : c
      );

  return {
    ok: true,
    undone: target,
    data: {
      customers,
      transactions: remainingTransactions
    }
  };
}

export function computeDashboardStats(data) {
  const customers = data?.customers || [];
  const transactions = data?.transactions || [];
  const todayStr = new Date().toDateString();

  const totalOutstanding = customers.reduce((sum, c) => sum + Number(c.balance || 0), 0);
  const totalPaymentsReceived = transactions
    .filter(t => t.type === "payment")
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const todayCredits = transactions
    .filter(t => t.type === "credit" && new Date(t.date).toDateString() === todayStr)
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);
  const totalCustomers = customers.length;
  const customersWithBalance = customers.filter(c => Number(c.balance || 0) > 0).length;

  return {
    totalOutstanding,
    totalPaymentsReceived,
    todayCredits,
    totalCustomers,
    customersWithBalance
  };
}

function deduplicateTransactions(transactions = []) {
  const seen = new Set();
  const unique = [];
  for (const t of transactions) {
    if (!t || !t.id || seen.has(t.id)) continue;
    seen.add(t.id);
    unique.push(t);
  }
  return unique;
}

export function computeBusinessAnalytics(data) {
  const customers = data?.customers || [];
  const transactions = deduplicateTransactions(data?.transactions || []);
  const todayStr = new Date().toDateString();

  let totalCreditGiven = 0;
  let totalPaymentsCollected = 0;
  let todayCreditAmount = 0;
  let todayCreditCount = 0;
  let todayPaymentAmount = 0;
  let todayPaymentCount = 0;
  const txCustomerIds = new Set();

  for (const t of transactions) {
    const amt = Number(t.amount || 0);
    if (amt <= 0) continue;
    if (t.customerId) txCustomerIds.add(t.customerId);
    const isToday = new Date(t.date).toDateString() === todayStr;

    if (t.type === "payment") {
      totalPaymentsCollected += amt;
      if (isToday) {
        todayPaymentAmount += amt;
        todayPaymentCount += 1;
      }
    } else {
      totalCreditGiven += amt;
      if (isToday) {
        todayCreditAmount += amt;
        todayCreditCount += 1;
      }
    }
  }

  const totalOutstanding = customers.reduce((sum, c) => sum + Number(c.balance || 0), 0);
  const customersWithPending = customers.filter(c => Number(c.balance || 0) > 0).length;
  const activeCustomers = customers.filter(
    c => Number(c.balance || 0) > 0 || txCustomerIds.has(c.id)
  ).length;

  return {
    totalOutstanding,
    totalPaymentsCollected,
    totalCreditGiven,
    totalTransactions: transactions.length,
    activeCustomers,
    customersWithPending,
    todayCreditAmount,
    todayCreditCount,
    todayPaymentAmount,
    todayPaymentCount
  };
}

export function filterTransactionsByRange(transactions = [], range = "today", customStart = "", customEnd = "") {
  const unique = deduplicateTransactions(transactions);
  const now = new Date();
  let start = new Date(now);
  let end = new Date(now);
  end.setHours(23, 59, 59, 999);

  if (range === "today") {
    start.setHours(0, 0, 0, 0);
  } else if (range === "7d") {
    start.setDate(now.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (range === "30d") {
    start.setDate(now.getDate() - 29);
    start.setHours(0, 0, 0, 0);
  } else if (range === "month") {
    start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  } else if (range === "custom") {
    start = customStart ? new Date(`${customStart}T00:00:00`) : new Date(0);
    end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : new Date(8640000000000000);
  } else {
    start = new Date(0);
  }

  return unique.filter(t => {
    const d = new Date(t.date);
    return !isNaN(d.getTime()) && d >= start && d <= end;
  });
}

export function computePeriodReport(data, range = "today", customStart = "", customEnd = "") {
  const filtered = filterTransactionsByRange(data?.transactions || [], range, customStart, customEnd);
  let totalCredit = 0;
  let totalPayments = 0;
  const activityMap = new Map();

  for (const t of filtered) {
    const amt = Number(t.amount || 0);
    if (t.type === "payment") totalPayments += amt;
    else totalCredit += amt;

    const key = t.customerId || t.customerName;
    const prev = activityMap.get(key) || { name: t.customerName || "Unknown", count: 0, totalAmount: 0 };
    prev.count += 1;
    prev.totalAmount += amt;
    activityMap.set(key, prev);
  }

  const mostActiveCustomers = Array.from(activityMap.values())
    .sort((a, b) => b.count - a.count || b.totalAmount - a.totalAmount)
    .slice(0, 3);

  return {
    totalCredit,
    totalPayments,
    netChange: totalCredit - totalPayments,
    transactionCount: filtered.length,
    mostActiveCustomers,
    transactions: filtered
  };
}

export function computeCustomerInsights(data) {
  const customers = data?.customers || [];
  const transactions = deduplicateTransactions(data?.transactions || []);
  const now = Date.now();
  const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

  const highestOutstanding = [...customers]
    .filter(c => Number(c.balance || 0) > 0)
    .sort((a, b) => Number(b.balance) - Number(a.balance))
    .slice(0, 3);

  const txByCustomer = new Map();
  for (const t of transactions) {
    if (!txByCustomer.has(t.customerId)) txByCustomer.set(t.customerId, []);
    txByCustomer.get(t.customerId).push(t);
  }

  // Aging rule: balance > 0 and latest transaction is older than 7 days
  const longPending = [];
  const regularPayers = [];
  const increasingBalances = [];

  for (const c of customers) {
    const txs = txByCustomer.get(c.id) || [];
    const balance = Number(c.balance || 0);

    if (balance > 0 && txs.length > 0) {
      const latestTime = Math.max(...txs.map(t => new Date(t.date).getTime() || 0));
      if (latestTime > 0 && now - latestTime > SEVEN_DAYS_MS) {
        longPending.push({ ...c, daysSinceLastActivity: Math.floor((now - latestTime) / (24 * 60 * 60 * 1000)) });
      }
    }

    const payments = txs.filter(t => t.type === "payment");
    if (payments.length > 0) {
      const paidTotal = payments.reduce((s, t) => s + Number(t.amount || 0), 0);
      regularPayers.push({ ...c, paymentCount: payments.length, paidTotal });
    }

    const recentNet = txs
      .filter(t => now - (new Date(t.date).getTime() || 0) <= SEVEN_DAYS_MS)
      .reduce((s, t) => s + (t.type === "payment" ? -Number(t.amount || 0) : Number(t.amount || 0)), 0);
    if (recentNet > 0) {
      increasingBalances.push({ ...c, weeklyIncrease: recentNet });
    }
  }

  regularPayers.sort((a, b) => b.paymentCount - a.paymentCount || b.paidTotal - a.paidTotal);
  increasingBalances.sort((a, b) => b.weeklyIncrease - a.weeklyIncrease);

  return {
    highestOutstanding,
    longPending: longPending.slice(0, 3),
    regularPayers: regularPayers.slice(0, 3),
    increasingBalances: increasingBalances.slice(0, 3)
  };
}

export function generateBusinessRecommendations(data, analytics, insights) {
  const recs = [];
  if (!data?.customers?.length && !data?.transactions?.length) {
    return ["Add your first customer or record a transaction to see live business insights."];
  }

  if (analytics.todayPaymentAmount > 0) {
    recs.push(`You collected ₹${analytics.todayPaymentAmount.toLocaleString("en-IN")} from customers today.`);
  }
  if (insights.highestOutstanding.length > 0) {
    const top = insights.highestOutstanding[0];
    recs.push(`${top.name} has the highest outstanding balance: ₹${Number(top.balance).toLocaleString("en-IN")}.`);
  }
  if (analytics.customersWithPending > 0) {
    recs.push(`You have ${analytics.customersWithPending} customer${analytics.customersWithPending === 1 ? "" : "s"} with pending balances.`);
  }
  const weekly = computePeriodReport(data, "7d");
  if (weekly.netChange > 0) {
    recs.push(`Your net outstanding credit increased by ₹${weekly.netChange.toLocaleString("en-IN")} in the last 7 days.`);
  } else if (weekly.netChange < 0) {
    recs.push(`Great collection! Net outstanding reduced by ₹${Math.abs(weekly.netChange).toLocaleString("en-IN")} in the last 7 days.`);
  }

  if (!recs.length) {
    recs.push("All customer balances are settled. Great job keeping your ledger clean!");
  }
  return recs;
}

export function generateReportCSV(data, range = "30d", customStart = "", customEnd = "") {
  const txs = filterTransactionsByRange(data?.transactions || [], range, customStart, customEnd);
  const balanceById = new Map((data?.customers || []).map(c => [c.id, Number(c.balance || 0)]));
  const escapeCell = val => `"${String(val ?? "").replace(/"/g, '""')}"`;

  const headers = [
    "Customer Name",
    "Transaction Date",
    "Transaction Type",
    "Amount (INR)",
    "Current Outstanding Balance"
  ];

  const rows = txs.map(t => [
    escapeCell(t.customerName || "Unknown"),
    escapeCell(new Date(t.date).toLocaleString("en-IN")),
    escapeCell(t.type === "payment" ? "Payment / Jama" : "Udhar / Credit"),
    escapeCell(Number(t.amount || 0)),
    escapeCell(balanceById.get(t.customerId) ?? 0)
  ].join(","));

  return [headers.map(escapeCell).join(","), ...rows].join("\n");
}
