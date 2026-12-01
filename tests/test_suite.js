import assert from "node:assert";
import {
  analyzeBusinessData,
  answerBusinessQueryLocally,
  buildSafeAIContext,
  sanitizeAIResponse
} from "../src/utils/aiAssistant.js";
import { askBusinessAssistant } from "../src/utils/aiService.js";
import {
  normalizeIndianPhone,
  maskPhoneNumber,
  buildWhatsAppUrl,
  generateReminderMessage,
  getPendingReminderCandidates,
  createReminderRecord,
  saveReminderHistory,
  loadReminderHistory,
  isReminderInCooldown
} from "../src/utils/reminders.js";
import {
  hashPin,
  verifyPin,
  isValidPin,
  createBackupSnapshot,
  validateBackupPayload,
  saveAutoBackup,
  loadBackups,
  isDuplicateSubmission,
  sanitizeText,
  SCHEMA_VERSION
} from "../src/utils/security.js";
import { 
  parseIntent, 
  matchExistingCustomer, 
  parseAmount, 
  convertIndicDigits, 
  safeId,
  normalize 
} from "../src/utils/parser.js";
import {
  addCustomerToLedger,
  renameCustomerInLedger,
  updateCustomerPhoneInLedger,
  applyTransactionToLedger,
  deleteTransactionFromLedger,
  editTransactionInLedger,
  undoLastTransactionInLedger,
  computeDashboardStats,
  computeBusinessAnalytics,
  computePeriodReport,
  computeCustomerInsights,
  generateBusinessRecommendations,
  generateReportCSV
} from "../src/utils/ledger.js";
import {
  selectBestVoice,
  formatAssistantReply,
  saveVoiceSettings,
  loadVoiceSettings,
  VOICE_STORAGE_KEY
} from "../src/utils/voice.js";

// Mock localStorage for test 11
const mockStorage = new Map();
global.localStorage = {
  getItem: key => mockStorage.get(key) || null,
  setItem: (key, val) => mockStorage.set(key, String(val)),
  removeItem: key => mockStorage.delete(key),
  clear: () => mockStorage.clear()
};

const STORAGE_KEY = "dukaan-dost-v1";

const seedData = {
  customers: [
    { id: "c1", name: "Ramesh", balance: 1250, phone: "••••• 4821" },
    { id: "c2", name: "Mohan", balance: 700, phone: "••••• 1904" },
    { id: "c3", name: "Priya", balance: 0, phone: "••••• 7732" }
  ],
  transactions: [
    { id: "t1", customerId: "c1", customerName: "Ramesh", amount: 850, type: "credit", note: "Grocery items", date: new Date(Date.now() - 86400000).toISOString() },
    { id: "t2", customerId: "c1", customerName: "Ramesh", amount: 400, type: "credit", note: "Rice and oil", date: new Date(Date.now() - 43200000).toISOString() },
    { id: "t3", customerId: "c2", customerName: "Mohan", amount: 700, type: "credit", note: "Household items", date: new Date(Date.now() - 7200000).toISOString() }
  ]
};

// Also test when another customer like "Aryan" exists in ledger
const ledgerWithAryan = [
  { id: "c0", name: "Aryan", balance: 400, phone: "••••• 1111" },
  ...seedData.customers
];

let passed = 0;
let failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}`);
    console.error(`   Error: ${err.message}`);
    failed++;
  }
}

console.log("==========================================");
console.log("RUNNING DUKAAN DOST TEST SUITE");
console.log("==========================================\n");

// 1. Ramesh ne 500 rupiya nu udhaar aapo.
runTest("1. 'Ramesh ne 500 rupiya nu udhaar aapo' identifies Ramesh, amount 500, credit intent", () => {
  const res = parseIntent("Ramesh ne 500 rupiya nu udhaar aapo", ledgerWithAryan);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, 500);
});

// 2. Ramesh ko 500 rupaye udhaar do.
runTest("2. 'Ramesh ko 500 rupaye udhaar do' identifies Ramesh, amount 500, credit intent", () => {
  const res = parseIntent("Ramesh ko 500 rupaye udhaar do", ledgerWithAryan);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, 500);
});

// 3. Give Ramesh 500 rupees credit.
runTest("3. 'Give Ramesh 500 rupees credit' identifies Ramesh, amount 500, credit intent", () => {
  const res = parseIntent("Give Ramesh 500 rupees credit", ledgerWithAryan);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, 500);
});

// 4. Ramesh paid 200 rupees.
runTest("4. 'Ramesh paid 200 rupees' identifies Ramesh, amount 200, payment intent", () => {
  const res = parseIntent("Ramesh paid 200 rupees", ledgerWithAryan);
  assert.strictEqual(res.kind, "payment");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, 200);
});

// 5. Gujarati numeral input: ૫૦૦.
runTest("5. Gujarati numeral input: ૫૦૦ in 'રમેશ ને ૫૦૦ રૂપિયા નું ઉધાર આપો'", () => {
  assert.strictEqual(convertIndicDigits("૫૦૦"), "500");
  assert.strictEqual(parseAmount("૫૦૦ રૂપિયા"), 500);
  const res = parseIntent("રમેશ ને ૫૦૦ રૂપિયા નું ઉધાર આપો", ledgerWithAryan);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, 500);
});

// 6. Hindi numeral input: ५००.
runTest("6. Hindi numeral input: ५०० in 'रमेश को ५०० रुपये उधार दो'", () => {
  assert.strictEqual(convertIndicDigits("५००"), "500");
  assert.strictEqual(parseAmount("५०० रुपये"), 500);
  const res = parseIntent("रमेश को ५०० रुपये उधार दो", ledgerWithAryan);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, 500);
});

// 7. New customer Mahesh with ₹300 credit.
runTest("7. New customer Mahesh with ₹300 credit ('Mahesh ne 300 rupiya nu udhaar aapo')", () => {
  const res = parseIntent("Mahesh ne 300 rupiya nu udhaar aapo", seedData.customers);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Mahesh");
  assert.strictEqual(res.amount, 300);
});

// 8. Unknown customer handling.
runTest("8. Unknown customer handling ('500 rupiya udhaar aapo' -> name is null, amount is 500)", () => {
  const res = parseIntent("500 rupiya udhaar aapo", seedData.customers);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, null);
  assert.strictEqual(res.amount, 500);
});

// 9. Missing amount handling.
runTest("9. Missing amount handling ('Ramesh nu udhaar aapo' -> name is Ramesh, amount is null)", () => {
  const res = parseIntent("Ramesh nu udhaar aapo", seedData.customers);
  assert.strictEqual(res.kind, "credit");
  assert.strictEqual(res.name, "Ramesh");
  assert.strictEqual(res.amount, null);
});

// 10. Duplicate confirmation prevention.
runTest("10. Duplicate confirmation prevention logic", () => {
  let isSubmitting = false;
  let executionCount = 0;

  function simulateConfirm() {
    if (isSubmitting) return false;
    isSubmitting = true;
    executionCount++;
    // Simulate async / debounce release
    setTimeout(() => { isSubmitting = false; }, 50);
    return true;
  }

  const firstCall = simulateConfirm();
  const secondCall = simulateConfirm(); // Rapid double click
  assert.strictEqual(firstCall, true, "First confirm must execute");
  assert.strictEqual(secondCall, false, "Second immediate confirm must be blocked");
  assert.strictEqual(executionCount, 1, "Only 1 execution must occur");
});

// 11. Browser refresh and localStorage persistence.
runTest("11. Browser refresh and localStorage persistence", () => {
  mockStorage.clear();
  
  // 1. Initial load from empty storage returns fallback seed
  function loadData() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
      if (saved?.customers && saved?.transactions) return saved;
    } catch {}
    return seedData;
  }
  
  const initialData = loadData();
  assert.strictEqual(initialData.customers.length, 3);
  
  // 2. Add a new customer & transaction and persist to localStorage
  const newCustomer = { id: safeId("c"), name: "Mahesh", balance: 300, phone: "Not added" };
  const newTransaction = { id: safeId("t"), customerId: newCustomer.id, customerName: newCustomer.name, amount: 300, type: "credit", note: "Voice-recorded credit", date: new Date().toISOString() };
  
  const updatedData = {
    customers: [newCustomer, ...initialData.customers],
    transactions: [newTransaction, ...initialData.transactions]
  };
  
  localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedData));
  
  // 3. Simulate browser refresh / page reload
  const reloadedData = loadData();
  assert.strictEqual(reloadedData.customers.length, 4);
  assert.strictEqual(reloadedData.customers[0].name, "Mahesh");
  assert.strictEqual(reloadedData.customers[0].balance, 300);
  assert.strictEqual(reloadedData.transactions.length, 4);
  assert.strictEqual(reloadedData.transactions[0].customerId, newCustomer.id);
  assert.strictEqual(reloadedData.transactions[0].amount, 300);
});

// 12. Undo transaction.
runTest("12. Undo transaction logic for existing customer and new customer", () => {
  // Scenario A: Existing customer (Ramesh balance 1250, add credit 500 -> 1750, then undo -> 1250)
  let state = {
    customers: [
      { id: "c1", name: "Ramesh", balance: 1750, phone: "••••• 4821" },
      { id: "c2", name: "Mohan", balance: 700, phone: "••••• 1904" }
    ],
    transactions: [
      { id: "t_new", customerId: "c1", customerName: "Ramesh", amount: 500, type: "credit", date: new Date().toISOString() },
      { id: "t1", customerId: "c1", customerName: "Ramesh", amount: 850, type: "credit", date: new Date().toISOString() }
    ]
  };
  
  let lastAction = { transaction: state.transactions[0], isNewCustomer: false };
  
  // Simulate undo
  const target = lastAction.transaction;
  const signedReversal = target.type === "payment" ? target.amount : -target.amount;
  const remainingTransactions = state.transactions.filter(t => t.id !== target.id);
  const customersAfterUndo = state.customers.map(c => 
    c.id === target.customerId ? { ...c, balance: Math.max(0, c.balance + signedReversal) } : c
  );
  
  assert.strictEqual(customersAfterUndo.find(c => c.id === "c1").balance, 1250);
  assert.strictEqual(remainingTransactions.length, 1);

  // Scenario B: Undo a new customer transaction (Mahesh was newly created, has no other transactions -> remove Mahesh)
  let stateWithNewCust = {
    customers: [
      { id: "c_mahesh", name: "Mahesh", balance: 300, phone: "Not added" },
      { id: "c1", name: "Ramesh", balance: 1250, phone: "••••• 4821" }
    ],
    transactions: [
      { id: "t_mahesh", customerId: "c_mahesh", customerName: "Mahesh", amount: 300, type: "credit", date: new Date().toISOString() }
    ]
  };
  let lastActionNewCust = { transaction: stateWithNewCust.transactions[0], isNewCustomer: true };
  
  const targetB = lastActionNewCust.transaction;
  const remainingTxB = stateWithNewCust.transactions.filter(t => t.id !== targetB.id);
  const hasOtherTxB = remainingTxB.some(t => t.customerId === targetB.customerId);
  let customersB;
  if (!hasOtherTxB && lastActionNewCust.isNewCustomer && lastActionNewCust.transaction.id === targetB.id) {
    customersB = stateWithNewCust.customers.filter(c => c.id !== targetB.customerId);
  }
  
  assert.strictEqual(customersB.length, 1);
  assert.strictEqual(customersB[0].name, "Ramesh", "New customer Mahesh must be cleanly removed on undo");
  assert.strictEqual(remainingTxB.length, 0);
});

// Phase 2 Tests (Scenarios 1-10)
runTest("13. Phase 2: Add Ramesh, ₹500 credit -> ₹500, ₹200 payment -> ₹300, persist, undo -> ₹500", () => {
  mockStorage.clear();
  let ledger = { customers: [], transactions: [] };

  // 1. Add customer Ramesh
  const addRes = addCustomerToLedger(ledger, "Ramesh", "9876543210");
  assert.strictEqual(addRes.ok, true);
  ledger = addRes.data;
  assert.strictEqual(ledger.customers.length, 1);
  assert.strictEqual(ledger.customers[0].balance, 0);

  // Prevent duplicate customer
  const dupRes = addCustomerToLedger(ledger, " ramesh ");
  assert.strictEqual(dupRes.ok, false);

  // 2 & 3. Record ₹500 credit for Ramesh -> balance ₹500
  const creditRes = applyTransactionToLedger(ledger, {
    customerName: "Ramesh",
    amount: 500,
    type: "credit",
    note: "Grocery items"
  });
  assert.strictEqual(creditRes.ok, true);
  ledger = creditRes.data;
  assert.strictEqual(ledger.customers[0].balance, 500);

  // 4 & 5. Record ₹200 payment from Ramesh -> balance ₹300
  const payRes = applyTransactionToLedger(ledger, {
    customerName: "Ramesh",
    amount: 200,
    type: "payment",
    note: "Cash jama"
  });
  assert.strictEqual(payRes.ok, true);
  ledger = payRes.data;
  assert.strictEqual(ledger.customers[0].balance, 300);

  // 6. Save to localStorage, reload, verify balance remains ₹300
  localStorage.setItem(STORAGE_KEY, JSON.stringify(ledger));
  const reloaded = JSON.parse(localStorage.getItem(STORAGE_KEY));
  assert.strictEqual(reloaded.customers[0].balance, 300);

  // 7. Ramesh's profile transactions contain both transactions
  const rameshTxs = reloaded.transactions.filter(t => t.customerId === addRes.customer.id);
  assert.strictEqual(rameshTxs.length, 2);

  // 8. Undo latest transaction (₹200 payment) -> balance returns to ₹500
  const undoRes = undoLastTransactionInLedger(reloaded, { transaction: payRes.transaction, isNewCustomer: false });
  assert.strictEqual(undoRes.ok, true);
  assert.strictEqual(undoRes.data.customers[0].balance, 500);
  assert.strictEqual(undoRes.data.transactions.length, 1);
});

runTest("14. Phase 2: Multiple independent customers & dashboard stats", () => {
  let ledger = { customers: [], transactions: [] };
  ledger = addCustomerToLedger(ledger, "Ramesh").data;
  ledger = applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: 500, type: "credit" }).data;
  ledger = applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: 200, type: "payment" }).data;
  ledger = addCustomerToLedger(ledger, "Mahesh").data;
  ledger = applyTransactionToLedger(ledger, { customerName: "Mahesh", amount: 400, type: "credit" }).data;
  ledger = addCustomerToLedger(ledger, "Priya").data; // ₹0 balance

  const stats = computeDashboardStats(ledger);
  assert.strictEqual(stats.totalCustomers, 3);
  assert.strictEqual(stats.customersWithBalance, 2);
  assert.strictEqual(stats.totalOutstanding, 700);
  assert.strictEqual(stats.totalPaymentsReceived, 200);
  assert.strictEqual(stats.todayCredits, 900);
});

runTest("15. Phase 2: Rename customer synchronizes transactions and prevents duplicates", () => {
  let ledger = { customers: [], transactions: [] };
  const c1 = addCustomerToLedger(ledger, "Ramesh");
  ledger = c1.data;
  ledger = addCustomerToLedger(ledger, "Mahesh").data;
  ledger = applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: 250, type: "credit" }).data;

  // Prevent renaming to existing customer
  const dupRename = renameCustomerInLedger(ledger, c1.customer.id, "Mahesh");
  assert.strictEqual(dupRename.ok, false);

  // Valid rename updates customer and transactions
  const okRename = renameCustomerInLedger(ledger, c1.customer.id, "Ramesh Bhai");
  assert.strictEqual(okRename.ok, true);
  assert.strictEqual(okRename.data.customers.find(c => c.id === c1.customer.id).name, "Ramesh Bhai");
  assert.strictEqual(okRename.data.transactions[0].customerName, "Ramesh Bhai");
});

runTest("16. Phase 2: Edit and delete transaction keep balance & dashboard synchronized", () => {
  let ledger = { customers: [], transactions: [] };
  const tx1 = applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: 500, type: "credit", note: "Oil" });
  ledger = tx1.data;
  const tx2 = applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: 200, type: "payment", note: "Cash" });
  ledger = tx2.data;
  assert.strictEqual(ledger.customers[0].balance, 300);

  // Edit tx1 from 500 -> 600
  const edited = editTransactionInLedger(ledger, tx1.transaction.id, { amount: 600, type: "credit", note: "Oil + Sugar" });
  assert.strictEqual(edited.ok, true);
  ledger = edited.data;
  assert.strictEqual(ledger.customers[0].balance, 400);

  // Delete tx2 (payment 200) -> balance becomes 600
  const deleted = deleteTransactionFromLedger(ledger, tx2.transaction.id);
  assert.strictEqual(deleted.ok, true);
  ledger = deleted.data;
  assert.strictEqual(ledger.customers[0].balance, 600);
  assert.strictEqual(computeDashboardStats(ledger).totalPaymentsReceived, 0);
});

runTest("17. Phase 2: Reject invalid or negative transaction amounts", () => {
  const ledger = { customers: [{ id: "c1", name: "Ramesh", balance: 100, phone: "" }], transactions: [] };
  assert.strictEqual(applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: -50, type: "credit" }).ok, false);
  assert.strictEqual(applyTransactionToLedger(ledger, { customerName: "Ramesh", amount: 0, type: "payment" }).ok, false);
  assert.strictEqual(applyTransactionToLedger(ledger, { customerName: "   ", amount: 100, type: "credit" }).ok, false);
});

// Phase 3 Tests: Smart Multilingual Female Voice Assistant
runTest("18. Phase 3: Gujarati natural credit, payment, and balance commands", () => {
  const c1 = parseIntent("રમેશને ૫૦૦ રૂપિયાનું ઉધાર આપ્યું.", seedData.customers);
  assert.strictEqual(c1.kind, "credit");
  assert.strictEqual(c1.name, "Ramesh");
  assert.strictEqual(c1.amount, 500);

  const p1 = parseIntent("Ramesh e 300 rupiya aapya.", seedData.customers);
  assert.strictEqual(p1.kind, "payment");
  assert.strictEqual(p1.name, "Ramesh");
  assert.strictEqual(p1.amount, 300);

  const p2 = parseIntent("રમેશે ૩૦૦ રૂપિયા આપ્યા.", seedData.customers);
  assert.strictEqual(p2.kind, "payment");
  assert.strictEqual(p2.name, "Ramesh");
  assert.strictEqual(p2.amount, 300);

  const b1 = parseIntent("Ramesh nu ketlu baki chhe?", seedData.customers);
  assert.strictEqual(b1.kind, "balance");
  assert.strictEqual(b1.name, "Ramesh");

  const b2 = parseIntent("રમેશનું કેટલું બાકી છે?", seedData.customers);
  assert.strictEqual(b2.kind, "balance");
  assert.strictEqual(b2.name, "Ramesh");
});

runTest("19. Phase 3: Hindi & English natural credit, payment, and balance commands", () => {
  const hc = parseIntent("रमेश को 500 रुपये उधार दिए.", seedData.customers);
  assert.strictEqual(hc.kind, "credit");
  assert.strictEqual(hc.name, "Ramesh");
  assert.strictEqual(hc.amount, 500);

  const hp = parseIntent("रमेश ने 300 रुपये वापस दिए.", seedData.customers);
  assert.strictEqual(hp.kind, "payment");
  assert.strictEqual(hp.name, "Ramesh");
  assert.strictEqual(hp.amount, 300);

  const hb = parseIntent("रमेश का कितना बाकी है?", seedData.customers);
  assert.strictEqual(hb.kind, "balance");
  assert.strictEqual(hb.name, "Ramesh");

  const eb = parseIntent("What is Ramesh's outstanding balance?", seedData.customers);
  assert.strictEqual(eb.kind, "balance");
  assert.strictEqual(eb.name, "Ramesh");
});

runTest("20. Phase 3: Female voice selection prefers female voices per language", () => {
  const mockVoices = [
    { name: "Microsoft Niranjan Online (Natural) - Gujarati (India)", lang: "gu-IN", voiceURI: "gu-m" },
    { name: "Microsoft Dhwani Online (Natural) - Gujarati (India)", lang: "gu-IN", voiceURI: "gu-f" },
    { name: "Microsoft Madhur Online (Natural) - Hindi (India)", lang: "hi-IN", voiceURI: "hi-m" },
    { name: "Microsoft Swara Online (Natural) - Hindi (India)", lang: "hi-IN", voiceURI: "hi-f" },
    { name: "Microsoft Prabhat Online (Natural) - English (India)", lang: "en-IN", voiceURI: "en-m" },
    { name: "Microsoft Neerja Online (Natural) - English (India)", lang: "en-IN", voiceURI: "en-f" }
  ];

  const gu = selectBestVoice(mockVoices, "gu-IN");
  assert.strictEqual(gu.voice.voiceURI, "gu-f");
  assert.strictEqual(gu.isFemale, true);

  const hi = selectBestVoice(mockVoices, "hi-IN");
  assert.strictEqual(hi.voice.voiceURI, "hi-f");
  assert.strictEqual(hi.isFemale, true);

  const en = selectBestVoice(mockVoices, "en-IN");
  assert.strictEqual(en.voice.voiceURI, "en-f");
  assert.strictEqual(en.isFemale, true);
});

runTest("21. Phase 3: Natural multilingual responses & voice settings persistence", () => {
  assert.ok(formatAssistantReply("credit_confirmed", "gu-IN", { name: "Ramesh", amount: 500 }).includes("500"));
  assert.ok(formatAssistantReply("credit_confirmed", "hi-IN", { name: "Ramesh", amount: 500 }).includes("500"));
  assert.ok(formatAssistantReply("balance_inquiry", "en-IN", { name: "Ramesh", balance: 300 }).includes("300"));

  mockStorage.clear();
  saveVoiceSettings({ enabled: false, lang: "hi-IN", voiceURI: "hi-f", rate: 1.05 });
  const loaded = loadVoiceSettings();
  assert.strictEqual(loaded.enabled, false);
  assert.strictEqual(loaded.lang, "hi-IN");
  assert.strictEqual(loaded.voiceURI, "hi-f");
  assert.strictEqual(loaded.rate, 1.05);
  assert.ok(localStorage.getItem(VOICE_STORAGE_KEY));
});

// Phase 4 Tests: Business Intelligence & Smart Business Insights
runTest("22. Phase 4: Daily, weekly, monthly report totals & duplicate transaction prevention", () => {
  const now = new Date();
  const tenDaysAgo = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000).toISOString();
  const todayIso = now.toISOString();

  const data = {
    customers: [
      { id: "c1", name: "Ramesh", balance: 1200, phone: "" },
      { id: "c2", name: "Mohan", balance: 300, phone: "" }
    ],
    transactions: [
      { id: "t1", customerId: "c1", customerName: "Ramesh", amount: 500, type: "credit", date: todayIso },
      { id: "t1", customerId: "c1", customerName: "Ramesh", amount: 500, type: "credit", date: todayIso }, // duplicate ID
      { id: "t2", customerId: "c1", customerName: "Ramesh", amount: 200, type: "payment", date: todayIso },
      { id: "t3", customerId: "c2", customerName: "Mohan", amount: 300, type: "credit", date: tenDaysAgo }
    ]
  };

  const analytics = computeBusinessAnalytics(data);
  assert.strictEqual(analytics.totalTransactions, 3);
  assert.strictEqual(analytics.todayCreditAmount, 500);
  assert.strictEqual(analytics.todayPaymentAmount, 200);
  assert.strictEqual(analytics.totalOutstanding, 1500);

  const todayRep = computePeriodReport(data, "today");
  assert.strictEqual(todayRep.totalCredit, 500);
  assert.strictEqual(todayRep.totalPayments, 200);
  assert.strictEqual(todayRep.netChange, 300);

  const monthRep = computePeriodReport(data, "30d");
  assert.strictEqual(monthRep.totalCredit, 800);
  assert.strictEqual(monthRep.transactionCount, 3);
});

runTest("23. Phase 4: Customer rankings, long-pending (>7d), regular payers & empty dataset", () => {
  const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000).toISOString();
  const data = {
    customers: [
      { id: "c1", name: "Ramesh", balance: 1200, phone: "" },
      { id: "c2", name: "Mohan", balance: 300, phone: "" }
    ],
    transactions: [
      { id: "t1", customerId: "c1", customerName: "Ramesh", amount: 200, type: "payment", date: new Date().toISOString() },
      { id: "t2", customerId: "c2", customerName: "Mohan", amount: 300, type: "credit", date: tenDaysAgo }
    ]
  };

  const insights = computeCustomerInsights(data);
  assert.strictEqual(insights.highestOutstanding[0].name, "Ramesh");
  assert.strictEqual(insights.longPending[0].name, "Mohan");
  assert.strictEqual(insights.regularPayers[0].name, "Ramesh");

  const emptyData = { customers: [], transactions: [] };
  const emptyRep = computePeriodReport(emptyData, "today");
  assert.strictEqual(emptyRep.transactionCount, 0);
  assert.strictEqual(emptyRep.totalCredit, 0);
  assert.ok(generateBusinessRecommendations(emptyData, computeBusinessAnalytics(emptyData), computeCustomerInsights(emptyData)).length > 0);
});

runTest("24. Phase 4: Voice-based report queries in Gujarati, Hindi, and English", () => {
  assert.deepStrictEqual(parseIntent("આજનો હિસાબ બતાવો.", seedData.customers), { kind: "report", reportType: "today_report" });
  assert.deepStrictEqual(parseIntent("આ અઠવાડિયે કેટલા રૂપિયા મળ્યા?", seedData.customers), { kind: "report", reportType: "weekly_payments" });
  assert.deepStrictEqual(parseIntent("સૌથી વધારે ઉધાર કોનું છે?", seedData.customers), { kind: "report", reportType: "highest_debtor" });

  assert.deepStrictEqual(parseIntent("आज का हिसाब बताओ।", seedData.customers), { kind: "report", reportType: "today_report" });
  assert.deepStrictEqual(parseIntent("इस हफ्ते कितने रुपये मिले?", seedData.customers), { kind: "report", reportType: "weekly_payments" });
  assert.deepStrictEqual(parseIntent("सबसे ज्यादा उधार किसका है?", seedData.customers), { kind: "report", reportType: "highest_debtor" });

  assert.deepStrictEqual(parseIntent("Show today's business report.", seedData.customers), { kind: "report", reportType: "today_report" });
  assert.deepStrictEqual(parseIntent("How much payment did I collect this week?", seedData.customers), { kind: "report", reportType: "weekly_payments" });
  assert.deepStrictEqual(parseIntent("Who owes me the most?", seedData.customers), { kind: "report", reportType: "highest_debtor" });
});

runTest("25. Phase 4: CSV export includes headers, customer, type, amount, and current balance", () => {
  const csv = generateReportCSV(seedData, "30d");
  const lines = csv.split("\n");
  assert.ok(lines[0].includes("Customer Name"));
  assert.ok(lines[0].includes("Current Outstanding Balance"));
  assert.strictEqual(lines.length, 4); // header + 3 seed transactions
  assert.ok(csv.includes("Ramesh"));
  assert.ok(csv.includes("Udhar / Credit"));
});

// Phase 5 Tests: Data Security & Reliability
await (async () => {
  try {
    assert.strictEqual(isValidPin("1234"), true);
    assert.strictEqual(isValidPin("12"), false);
    assert.strictEqual(isValidPin("abcd"), false);

    const { salt, hash } = await hashPin("4821");
    assert.ok(salt && hash);
    assert.notStrictEqual(hash, "4821");
    const config = { pinEnabled: true, pinHash: hash, pinSalt: salt };
    assert.strictEqual(await verifyPin("4821", config), true);
    assert.strictEqual(await verifyPin("9999", config), false);
    console.log("✅ [PASS] 26. Phase 5: PIN hashing (PBKDF2 + salt), verification & incorrect PIN rejection");
    passed++;
  } catch (err) {
    console.error("❌ [FAIL] 26. Phase 5: PIN hashing & verification", err.message);
    failed++;
  }
})();

runTest("27. Phase 5: Backup creation, validation & corrupted backup rejection", () => {
  const mem = new Map();
  const mockStorage = {
    getItem: k => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, v)
  };
  const backups = saveAutoBackup(seedData, { lang: "en-IN" }, "Manual backup", mockStorage);
  assert.strictEqual(backups.length, 1);
  assert.strictEqual(backups[0].schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(loadBackups(mockStorage).length, 1);

  const valid = validateBackupPayload(JSON.stringify(createBackupSnapshot(seedData)));
  assert.strictEqual(valid.ok, true);
  assert.strictEqual(valid.payload.data.customers.length, seedData.customers.length);

  assert.strictEqual(validateBackupPayload("{bad json").ok, false);
  assert.strictEqual(validateBackupPayload({ schemaVersion: 999, data: seedData }).ok, false);
  assert.strictEqual(validateBackupPayload({ schemaVersion: SCHEMA_VERSION, data: { customers: "bad" } }).ok, false);
});

runTest("28. Phase 5: Duplicate submission guard & unique transaction IDs", () => {
  const t1 = applyTransactionToLedger(seedData, { customerName: "Ramesh", amount: 100, type: "credit" });
  const t2 = applyTransactionToLedger(t1.data, { customerName: "Ramesh", amount: 100, type: "credit" });
  assert.notStrictEqual(t1.transaction.id, t2.transaction.id);

  const recent = { customerName: "Ramesh", amount: 100, type: "credit", time: Date.now() };
  assert.strictEqual(isDuplicateSubmission(recent, { customerName: "ramesh", amount: 100, type: "credit" }, 2500), true);
  assert.strictEqual(isDuplicateSubmission(recent, { customerName: "Ramesh", amount: 200, type: "credit" }, 2500), false);
  const old = { customerName: "Ramesh", amount: 100, type: "credit", time: Date.now() - 5000 };
  assert.strictEqual(isDuplicateSubmission(old, { customerName: "Ramesh", amount: 100, type: "credit" }, 2500), false);
});

runTest("29. Phase 5: Input sanitization strips control chars and extra spaces", () => {
  assert.strictEqual(sanitizeText("  Ramesh   Bhai\u0000\u0007  "), "Ramesh Bhai");
});

// Phase 6 Tests: Real AI Business Assistant
runTest("30. Phase 6: Business intelligence, 30-day overdue, weekly collections & empty ledger", () => {
  const emptyRes = answerBusinessQueryLocally("Who owes me the most?", { customers: [], transactions: [] });
  assert.strictEqual(emptyRes.ok, true);
  assert.ok(emptyRes.answer.toLowerCase().includes("empty"));

  const oldDate = new Date(Date.now() - 40 * 86400000).toISOString();
  const sample = {
    customers: [
      { id: "c1", name: "Ramesh", balance: 1200, phone: "9876543210" },
      { id: "c2", name: "Mohan", balance: 400, phone: "9123456789" }
    ],
    transactions: [
      { id: "t1", customerId: "c1", customerName: "Ramesh", amount: 1200, type: "credit", date: oldDate },
      { id: "t2", customerId: "c2", customerName: "Mohan", amount: 400, type: "credit", date: new Date().toISOString() },
      { id: "t3", customerId: "c2", customerName: "Mohan", amount: 200, type: "payment", date: new Date().toISOString() }
    ]
  };
  const analysis = analyzeBusinessData(sample);
  assert.strictEqual(analysis.totalOutstanding, 1600);
  assert.strictEqual(analysis.thisWeek.payments, 200);
  assert.strictEqual(analysis.overdue30Days.length, 1);
  assert.strictEqual(analysis.overdue30Days[0].name, "Ramesh");

  const safeCtx = buildSafeAIContext(analysis);
  assert.strictEqual(JSON.stringify(safeCtx).includes("9876543210"), false);
});

runTest("31. Phase 6: Gujarati, Hindi, English, mixed-language & ambiguous customer queries", () => {
  const gu = answerBusinessQueryLocally("આ અઠવાડિયે કેટલી ચુકવણી મળી?", seedData);
  assert.strictEqual(gu.lang, "gu-IN");
  assert.ok(gu.answer.length > 10);

  const hi = answerBusinessQueryLocally("मुझे सबसे ज्यादा उधार किसने देना है?", seedData);
  assert.strictEqual(hi.lang, "hi-IN");
  assert.ok(hi.answer.includes("Ramesh"));

  const en = answerBusinessQueryLocally("What is Ramesh's balance?", seedData);
  assert.strictEqual(en.lang, "en-IN");
  assert.ok(en.answer.includes("1,250"));

  const ambigData = {
    customers: [
      { id: "a1", name: "Rahul Patel", balance: 500 },
      { id: "a2", name: "Rahul Shah", balance: 300 }
    ],
    transactions: []
  };
  const ambig = answerBusinessQueryLocally("What is Rahul's balance?", ambigData);
  assert.strictEqual(ambig.intent, "ambiguous_customer");
});

await (async () => {
  try {
    // Local-only mode & missing API fallback
    const localRes = await askBusinessAssistant({
      question: "Who owes me the most?",
      data: seedData,
      localOnlyMode: true,
      aiConsentGranted: false
    });
    assert.strictEqual(localRes.aiUsed, false);
    assert.ok(localRes.answer.includes("Ramesh"));

    const unavailableRes = await askBusinessAssistant({
      question: "Who owes me the most?",
      data: seedData,
      localOnlyMode: false,
      aiConsentGranted: true,
      fetchImpl: async () => ({ ok: false, status: 503 })
    });
    assert.strictEqual(unavailableRes.aiUsed, false);
    assert.ok(unavailableRes.fallbackReason.toLowerCase().includes("unavailable"));

    assert.strictEqual(sanitizeAIResponse("<script>alert(1)</script>Hello\u0000"), "alert(1)Hello");
    console.log("✅ [PASS] 32. Phase 6: AI fallback, consent check & response sanitization");
    passed++;
  } catch (err) {
    console.error("❌ [FAIL] 32. Phase 6: AI fallback, consent check & response sanitization", err.message);
    failed++;
  }
})();

// Phase 7 Tests: WhatsApp & Payment Reminder System
runTest("33. Phase 7: Indian phone normalization, validation & WhatsApp URL encoding", () => {
  assert.deepStrictEqual(normalizeIndianPhone("9876543210"), { ok: true, phone: "919876543210", error: "" });
  assert.deepStrictEqual(normalizeIndianPhone("+91 98765-43210"), { ok: true, phone: "919876543210", error: "" });
  assert.deepStrictEqual(normalizeIndianPhone("09876543210"), { ok: true, phone: "919876543210", error: "" });
  assert.strictEqual(normalizeIndianPhone("").ok, false);
  assert.strictEqual(normalizeIndianPhone("12345").ok, false);

  const urlRes = buildWhatsAppUrl("9876543210", "Hello Ramesh ji, ₹500 pending");
  assert.strictEqual(urlRes.ok, true);
  assert.ok(urlRes.url.startsWith("https://wa.me/919876543210?text="));
  assert.ok(urlRes.url.includes(encodeURIComponent("Hello Ramesh ji, ₹500 pending")));
  assert.strictEqual(buildWhatsAppUrl("", "Hello").ok, false);
});

runTest("34. Phase 7: Multilingual reminder generation, pending candidates & cooldown", () => {
  const enMsg = generateReminderMessage({ customerName: "Rahul", amount: 2500, lang: "en-IN", tone: "polite" });
  const hiMsg = generateReminderMessage({ customerName: "राहुल", amount: 2500, lang: "hi-IN", tone: "polite" });
  const guMsg = generateReminderMessage({ customerName: "રાહુલ", amount: 2500, lang: "gu-IN", tone: "polite" });
  assert.ok(enMsg.includes("Rahul") && enMsg.includes("₹2,500"));
  assert.ok(hiMsg.includes("राहुल") && hiMsg.includes("₹2,500"));
  assert.ok(guMsg.includes("રાહુલ") && guMsg.includes("₹2,500"));

  const pending = getPendingReminderCandidates(seedData);
  assert.strictEqual(pending.length, 2); // Ramesh (1250) and Mohan (700), Priya is 0
  assert.strictEqual(pending[0].name, "Ramesh");

  const mem = new Map();
  const mockStorage = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  const rec = createReminderRecord({ customerId: "c1", customerName: "Ramesh", amount: 1250, message: enMsg, lang: "en-IN", status: "WhatsApp opened" });
  saveReminderHistory([rec], mockStorage);
  const loaded = loadReminderHistory(mockStorage);
  assert.strictEqual(loaded.length, 1);
  assert.strictEqual(loaded[0].status, "WhatsApp opened");
  assert.strictEqual(isReminderInCooldown(loaded, "c1", 24), true);
  assert.strictEqual(isReminderInCooldown(loaded, "c2", 24), false);
});

runTest("35. Phase 7: Voice reminder commands prepare draft without auto-sending", () => {
  const listIntent = parseIntent("Show customers who owe me money", seedData.customers);
  assert.strictEqual(listIntent.kind, "reminder_list");

  const prepIntent = parseIntent("Create a payment reminder for Ramesh", seedData.customers);
  assert.strictEqual(prepIntent.kind, "reminder_prepare");
  assert.strictEqual(prepIntent.name, "Ramesh");
});

runTest("36. Phase 7 UI: Customer mobile number update, masking & duplicate country code prevention", () => {
  assert.strictEqual(maskPhoneNumber("9876501904"), "••••• 1904");
  assert.strictEqual(maskPhoneNumber("Not added"), "No phone");
  assert.strictEqual(maskPhoneNumber(""), "No phone");

  const updated = updateCustomerPhoneInLedger(seedData, "c1", "+91 98765 01904");
  assert.strictEqual(updated.ok, true);
  assert.strictEqual(updated.phone, "9876501904");
  assert.strictEqual(updated.data.customers.find(c => c.id === "c1").balance, 1250);
  assert.strictEqual(updated.data.transactions.length, seedData.transactions.length);

  const waUrl = buildWhatsAppUrl(updated.phone, "Hello Ramesh ji");
  assert.strictEqual(waUrl.ok, true);
  assert.ok(waUrl.url.startsWith("https://wa.me/919876501904?text="));

  const badUpdate = updateCustomerPhoneInLedger(seedData, "c1", "12345");
  assert.strictEqual(badUpdate.ok, false);
});

console.log("\n==========================================");
console.log(`TEST SUMMARY: ${passed} PASSED, ${failed} FAILED`);
console.log("==========================================");

if (failed > 0) {
  process.exit(1);
}
