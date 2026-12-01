import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX, Wallet, Users, Clock3, Check, X, RotateCcw, Plus, Search, Sparkles, ShieldCheck, ArrowUpRight, CircleHelp, Store, Trash2, Pencil, ArrowDownLeft, ChevronRight, SlidersHorizontal, Download, BarChart3, Lock, Upload, FileText, AlertTriangle, MessageSquare, Send, Bell, Copy, ExternalLink } from "lucide-react";
import { parseIntent, matchExistingCustomer } from "./utils/parser.js";
import { askBusinessAssistant, loadAIPrefs, saveAIPrefs } from "./utils/aiService.js";
import {
  buildWhatsAppUrl,
  normalizeIndianPhone,
  maskPhoneNumber,
  generateReminderMessage,
  getPendingReminderCandidates,
  loadReminderHistory,
  saveReminderHistory,
  createReminderRecord,
  isReminderInCooldown,
  DEFAULT_COOLDOWN_HOURS
} from "./utils/reminders.js";
import {
  loadSecurityConfig,
  saveSecurityConfig,
  hashPin,
  verifyPin,
  isValidPin,
  loadBackups,
  saveAutoBackup,
  createBackupSnapshot,
  validateBackupPayload,
  isDuplicateSubmission,
  SCHEMA_VERSION
} from "./utils/security.js";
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
} from "./utils/ledger.js";
import {
  loadVoiceSettings,
  saveVoiceSettings,
  getCompatibleVoices,
  selectBestVoice,
  isLikelyFemaleVoice,
  formatAssistantReply
} from "./utils/voice.js";

const STORAGE_KEY = "dukaan-dost-v1";
const money = n => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(Number(n || 0));
const seed = {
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

function loadData() {
  try { const saved = JSON.parse(localStorage.getItem(STORAGE_KEY)); if (saved?.customers && saved?.transactions) return saved; } catch {}
  return seed;
}

export default function App() {
  const [data, setData] = useState(loadData);
  const [voiceSettings, setVoiceSettings] = useState(loadVoiceSettings);
  const [availableVoices, setAvailableVoices] = useState([]);
  const [showVoiceSettings, setShowVoiceSettings] = useState(false);
  const [micState, setMicState] = useState("ready"); // "ready" | "listening" | "processing" | "error"
  const [heard, setHeard] = useState("");
  const [manual, setManual] = useState("");
  const [pending, setPending] = useState(null);
  const [notice, setNotice] = useState("Ready when you are. Tap the microphone and speak naturally.");
  const [tab, setTab] = useState("overview");
  const [query, setQuery] = useState("");
  const [lastAction, setLastAction] = useState(null);

  const lang = voiceSettings.lang;

  // Phase 2: Customer management & profile state
  const [showAddCustomer, setShowAddCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState(null);
  const [editingCustomerName, setEditingCustomerName] = useState(false);
  const [editNameValue, setEditNameValue] = useState("");
  const [profileTxType, setProfileTxType] = useState("credit");
  const [profileTxAmount, setProfileTxAmount] = useState("");
  const [profileTxNote, setProfileTxNote] = useState("");
  const [editingTxId, setEditingTxId] = useState(null);
  const [editTxAmount, setEditTxAmount] = useState("");
  const [editTxType, setEditTxType] = useState("credit");
  const [editTxNote, setEditTxNote] = useState("");

  // Phase 4: Business Intelligence & Reports state
  const [reportRange, setReportRange] = useState("today");
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");

  // Phase 5: Security, PIN Lock, Backup & Privacy state
  const [securityConfig, setSecurityConfig] = useState(loadSecurityConfig);
  const [isLocked, setIsLocked] = useState(() => loadSecurityConfig().pinEnabled);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [showSecurityModal, setShowSecurityModal] = useState(false);
  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [backups, setBackups] = useState(loadBackups);
  const [pendingDeleteTx, setPendingDeleteTx] = useState(null);
  const [pendingRestore, setPendingRestore] = useState(null);
  const [restoreError, setRestoreError] = useState("");
  const [showResetConfirm, setShowResetConfirm] = useState(false);
  const [resetPinInput, setResetPinInput] = useState("");
  const [resetPinError, setResetPinError] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [currentPinInput, setCurrentPinInput] = useState("");
  const [pinStatusMsg, setPinStatusMsg] = useState("");

  // Phase 6: Real AI Business Assistant state (session-only chat history)
  const [aiPrefs, setAiPrefs] = useState(loadAIPrefs);
  const [aiMessages, setAiMessages] = useState([]);
  const [aiInput, setAiInput] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [aiListening, setAiListening] = useState(false);

  // Phase 7: WhatsApp & Payment Reminder state
  const [reminderHistory, setReminderHistory] = useState(loadReminderHistory);
  const [reminderSearch, setReminderSearch] = useState("");
  const [reminderDaysFilter, setReminderDaysFilter] = useState("all");
  const [reminderCustomerId, setReminderCustomerId] = useState(null);
  const [reminderLang, setReminderLang] = useState(() => loadVoiceSettings().lang || "en-IN");
  const [reminderTone, setReminderTone] = useState("polite");
  const [reminderDraft, setReminderDraft] = useState("");
  const [pendingWhatsAppApproval, setPendingWhatsAppApproval] = useState(null);
  const [reminderError, setReminderError] = useState("");
  const [reminderPhoneInput, setReminderPhoneInput] = useState("");
  const [reminderPhoneSavedMsg, setReminderPhoneSavedMsg] = useState("");

  const recognitionRef = useRef(null);
  const isSubmittingRef = useRef(false);
  const lastSubmittedRef = useRef(null);
  const hasMountedRef = useRef(false);
  const dataRef = useRef(data);
  const handleCommandRef = useRef(null);
  const voiceSettingsRef = useRef(voiceSettings);
  const availableVoicesRef = useRef(availableVoices);
  const lastSpokenRef = useRef({ text: "", time: 0 });

  const listening = micState === "listening";

  useEffect(() => {
    dataRef.current = data;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    if (hasMountedRef.current) {
      setBackups(saveAutoBackup(data, voiceSettingsRef.current, "Auto backup"));
    } else {
      hasMountedRef.current = true;
    }
  }, [data]);

  useEffect(() => {
    saveSecurityConfig(securityConfig);
  }, [securityConfig]);

  useEffect(() => {
    saveAIPrefs(aiPrefs);
  }, [aiPrefs]);

  useEffect(() => {
    saveReminderHistory(reminderHistory);
  }, [reminderHistory]);

  useEffect(() => {
    if (!securityConfig.pinEnabled || !securityConfig.autoLockMinutes || isLocked) return;
    const timeoutMs = securityConfig.autoLockMinutes * 60 * 1000;
    let timer = setTimeout(() => {
      setIsLocked(true);
      setPinInput("");
      setPinError("");
    }, timeoutMs);
    const resetTimer = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        setIsLocked(true);
        setPinInput("");
        setPinError("");
      }, timeoutMs);
    };
    const events = ["mousedown", "keydown", "touchstart"];
    events.forEach(ev => window.addEventListener(ev, resetTimer, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach(ev => window.removeEventListener(ev, resetTimer));
    };
  }, [securityConfig.pinEnabled, securityConfig.autoLockMinutes, isLocked]);

  useEffect(() => {
    voiceSettingsRef.current = voiceSettings;
    saveVoiceSettings(voiceSettings);
  }, [voiceSettings]);

  useEffect(() => {
    availableVoicesRef.current = availableVoices;
  }, [availableVoices]);

  useEffect(() => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refreshVoices = () => {
      try {
        const list = window.speechSynthesis.getVoices() || [];
        setAvailableVoices(list);
      } catch {}
    };
    refreshVoices();
    window.speechSynthesis.addEventListener?.("voiceschanged", refreshVoices);
    return () => {
      window.speechSynthesis.removeEventListener?.("voiceschanged", refreshVoices);
      try { window.speechSynthesis.cancel(); } catch {}
    };
  }, []);

  useEffect(() => () => {
    try { recognitionRef.current?.abort?.(); } catch {}
    recognitionRef.current = null;
  }, []);

  const stats = useMemo(() => computeDashboardStats(data), [data]);
  const analytics = useMemo(() => computeBusinessAnalytics(data), [data]);
  const periodReport = useMemo(
    () => computePeriodReport(data, reportRange, customStart, customEnd),
    [data, reportRange, customStart, customEnd]
  );
  const insights = useMemo(() => computeCustomerInsights(data), [data]);
  const recommendations = useMemo(
    () => generateBusinessRecommendations(data, analytics, insights),
    [data, analytics, insights]
  );
  const compatibleVoices = useMemo(
    () => getCompatibleVoices(availableVoices, lang),
    [availableVoices, lang]
  );
  const selectedVoiceInfo = useMemo(
    () => selectBestVoice(availableVoices, lang, voiceSettings.voiceURI),
    [availableVoices, lang, voiceSettings.voiceURI]
  );
  const filteredCustomers = useMemo(
    () => data.customers.filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase())),
    [data.customers, query]
  );
  const selectedCustomer = useMemo(
    () => data.customers.find(c => c.id === selectedCustomerId) || null,
    [data.customers, selectedCustomerId]
  );
  const selectedCustomerTransactions = useMemo(
    () => selectedCustomer ? data.transactions.filter(t => t.customerId === selectedCustomer.id) : [],
    [data.transactions, selectedCustomer]
  );

  function speak(text, overrideLang) {
    const cleanText = (text || "").trim();
    if (!cleanText) return;
    const settings = voiceSettingsRef.current;
    if (!settings.enabled) return;
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;

    const now = Date.now();
    if (lastSpokenRef.current.text === cleanText && now - lastSpokenRef.current.time < 500) {
      return;
    }
    lastSpokenRef.current = { text: cleanText, time: now };

    try {
      window.speechSynthesis.cancel();
      const targetLang = overrideLang || settings.lang || "gu-IN";
      const u = new SpeechSynthesisUtterance(cleanText);
      const { voice } = selectBestVoice(availableVoicesRef.current, targetLang, settings.voiceURI);
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang || targetLang;
      } else {
        u.lang = targetLang;
      }
      u.rate = settings.rate || 0.95;
      u.pitch = 1.02;
      u.volume = 1.0;
      window.speechSynthesis.speak(u);
    } catch {}
  }

  function startListening() {
    console.log("MIC BUTTON CLICKED");
    // Stop any ongoing assistant speech so recognition doesn't capture it
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try { window.speechSynthesis.cancel(); } catch {}
    }

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      console.log("RECOGNITION ERROR", "SpeechRecognition API not supported");
      setMicState("error");
      setNotice("Voice recognition is not available in this browser. Try Chrome or use the text box below.");
      return;
    }

    if (micState === "listening" && recognitionRef.current) {
      try { recognitionRef.current.stop(); } catch {}
      setMicState("ready");
      return;
    }

    if (recognitionRef.current) {
      try { recognitionRef.current.abort(); } catch {}
      recognitionRef.current = null;
    }

    const rec = new SR();
    rec.lang = lang;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    recognitionRef.current = rec;

    let finalTranscript = "";
    let latestInterim = "";
    let hasProcessed = false;
    let hadError = false;

    rec.onstart = () => {
      console.log("RECOGNITION STARTED");
      setMicState("listening");
      setNotice("Listening… speak your transaction.");
    };

    rec.onresult = e => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const phrase = e.results[i][0].transcript;
        if (e.results[i].isFinal) {
          finalTranscript += (finalTranscript ? " " : "") + phrase;
        } else {
          interim += phrase;
        }
      }
      latestInterim = interim;
      const currentText = (finalTranscript + (interim ? " " + interim : "")).trim();
      console.log("SPEECH RESULT RECEIVED", currentText);
      if (currentText) {
        setHeard(currentText);
        setManual(currentText);
      }
    };

    rec.onerror = e => {
      console.log("RECOGNITION ERROR", e.error);
      hadError = true;
      setMicState("error");
      setNotice(`Microphone issue: ${e.error}. You can type the command instead.`);
    };

    rec.onend = () => {
      console.log("RECOGNITION ENDED");
      if (recognitionRef.current === rec) {
        recognitionRef.current = null;
      }
      const completePhrase = (finalTranscript || latestInterim).trim();
      if (completePhrase && !hasProcessed) {
        hasProcessed = true;
        console.log("FINAL TRANSCRIPT", completePhrase);
        setMicState("processing");
        handleCommandRef.current?.(completePhrase);
        setMicState("ready");
      } else if (!hadError) {
        setMicState("ready");
      }
    };

    try {
      rec.start();
    } catch (err) {
      console.log("RECOGNITION ERROR", err?.message || "start failed");
      setMicState("error");
      setNotice("Could not start the microphone. Check browser permission.");
    }
  }

  function handleCommand(raw) {
    const cleanRaw = (raw || "").trim();
    if (!cleanRaw) return;
    setHeard(cleanRaw);
    const activeLang = voiceSettingsRef.current.lang;
    const currentCustomers = dataRef.current.customers;
    const intent = parseIntent(cleanRaw, currentCustomers);
    console.log("COMMAND PARSED", intent);

    if (intent.kind === "greeting") {
      const reply = formatAssistantReply("greeting", activeLang);
      setNotice(reply);
      speak(reply, activeLang);
      return;
    }
    if (intent.kind === "reminder_list") {
      const pendingList = getPendingReminderCandidates(currentData);
      const reply = pendingList.length
        ? `${pendingList.length} customer(s) have pending payments. Top: ${pendingList[0].name} (${money(pendingList[0].balance)}).`
        : "No customers have pending payments right now.";
      setNotice(reply);
      speak(reply, activeLang);
      return;
    }

    if (intent.kind === "reminder_prepare") {
      const target = intent.customer || (intent.name ? matchExistingCustomer(intent.name, currentData.customers) : null);
      if (!target || Number(target.balance || 0) <= 0) {
        const msg = target
          ? `${target.name} has no pending balance.`
          : "Please select a customer with a pending balance in Payment Reminders.";
        setNotice(msg);
        speak(msg, activeLang);
        return;
      }
      const draft = generateReminderMessage({
        customerName: target.name,
        amount: target.balance,
        lang: activeLang,
        tone: reminderTone
      });
      setReminderCustomerId(target.id);
      setReminderLang(activeLang);
      setReminderDraft(draft);
      setReminderError("");
      const msg = `Prepared a payment reminder for ${target.name} (${money(target.balance)}). Please review and approve before opening WhatsApp.`;
      setNotice(msg);
      speak(msg, activeLang);
      return;
    }

    if (intent.kind === "report") {
      const currentData = dataRef.current;
      if (intent.reportType === "today_report") {
        setReportRange("today");
        const rep = computePeriodReport(currentData, "today");
        const reply = formatAssistantReply("today_report", activeLang, {
          count: rep.transactionCount,
          credit: rep.totalCredit,
          payments: rep.totalPayments
        });
        setNotice(reply);
        speak(reply, activeLang);
        return;
      }
      if (intent.reportType === "weekly_payments") {
        setReportRange("7d");
        const rep = computePeriodReport(currentData, "7d");
        const reply = formatAssistantReply("weekly_payments", activeLang, {
          payments: rep.totalPayments
        });
        setNotice(reply);
        speak(reply, activeLang);
        return;
      }
      if (intent.reportType === "highest_debtor") {
        const top = computeCustomerInsights(currentData).highestOutstanding[0];
        const reply = top
          ? formatAssistantReply("highest_debtor", activeLang, { name: top.name, balance: top.balance })
          : formatAssistantReply("no_pending_balances", activeLang);
        setNotice(reply);
        speak(reply, activeLang);
        return;
      }
    }
    if (intent.kind === "undo") { undoLast(); return; }
    if (intent.kind === "balance") {
      const customer = intent.name ? matchExistingCustomer(intent.name, currentCustomers) : null;
      if (customer) {
        const reply = formatAssistantReply("balance_inquiry", activeLang, {
          name: customer.name,
          balance: customer.balance
        });
        setNotice(reply);
        speak(reply, activeLang);
      } else {
        const reply = formatAssistantReply("missing_details", activeLang);
        setNotice("I couldn't identify the customer. Try: How much does Ramesh owe me?");
        speak(reply, activeLang);
      }
      return;
    }
    if (intent.kind === "credit" || intent.kind === "payment") {
      const existing = intent.name ? matchExistingCustomer(intent.name, currentCustomers) : null;
      const customerName = existing ? existing.name : (intent.name || "");
      const amount = intent.amount;
      const isMissing = !customerName.trim() || !amount || Number(amount) <= 0;

      setPending({
        kind: intent.kind,
        raw: cleanRaw,
        customerName,
        name: customerName,
        amount: amount || "",
        note: "",
        isNew: !existing,
        missing: isMissing
      });

      if (isMissing) {
        const reply = formatAssistantReply("missing_details", activeLang);
        setNotice("I heard you, but need a customer name and amount. Please complete the details below.");
        speak(reply, activeLang);
      } else {
        const reply = formatAssistantReply("review_prompt", activeLang, {
          name: customerName,
          amount,
          kind: intent.kind
        });
        setNotice("Please review the transaction before saving.");
        speak(reply, activeLang);
      }
      return;
    }
    const unclearReply = formatAssistantReply("unclear", activeLang);
    setNotice("I couldn't understand that yet. Try: Ramesh ne 500 rupiya nu udhaar aapo, or ask for a customer's balance.");
    speak(unclearReply, activeLang);
  }

  handleCommandRef.current = handleCommand;

  function submitManual(e) {
    e.preventDefault();
    if (manual.trim()) handleCommand(manual.trim());
  }

  function confirmTransaction() {
    if (!pending || isSubmittingRef.current) return;
    const name = (pending.customerName || pending.name || "").trim();
    const amount = Number(pending.amount);
    if (!name || isNaN(amount) || amount <= 0) {
      setNotice("Please provide both a customer name and a positive amount.");
      return;
    }

    if (isDuplicateSubmission(lastSubmittedRef.current, { customerName: name, amount, type: pending.kind })) {
      setPending(null);
      setNotice("Duplicate submission prevented. Wait a moment before recording an identical transaction.");
      return;
    }

    isSubmittingRef.current = true;
    const result = applyTransactionToLedger(dataRef.current, {
      customerName: name,
      amount,
      type: pending.kind,
      note: pending.note
    });

    if (!result.ok) {
      setNotice(result.error);
      isSubmittingRef.current = false;
      return;
    }

    const activeLang = voiceSettingsRef.current.lang;
    lastSubmittedRef.current = {
      customerName: result.customer.name,
      amount,
      type: result.transaction.type,
      time: Date.now()
    };
    setData(result.data);
    setLastAction({ transaction: result.transaction, isNewCustomer: result.isNewCustomer });
    setNotice(`${result.transaction.type === "payment" ? "Payment recorded" : "Credit recorded"} for ${result.customer.name}: ${money(amount)}.`);
    const confirmReply = formatAssistantReply(
      result.transaction.type === "payment" ? "payment_confirmed" : "credit_confirmed",
      activeLang,
      { name: result.customer.name, amount }
    );
    speak(confirmReply, activeLang);

    setPending(null);
    setManual("");
    setProfileTxAmount("");
    setProfileTxNote("");
    setTimeout(() => {
      isSubmittingRef.current = false;
    }, 300);
  }

  function undoLast() {
    const result = undoLastTransactionInLedger(dataRef.current, lastAction);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }

    const activeLang = voiceSettingsRef.current.lang;
    lastSubmittedRef.current = {
      customerName: result.customer.name,
      amount,
      type: result.transaction.type,
      time: Date.now()
    };
    setData(result.data);
    setLastAction(null);
    setPending(null);
    setNotice("The most recent transaction was undone.");
    speak(formatAssistantReply("undone", activeLang), activeLang);
  }

  function handleAddCustomer(e) {
    e.preventDefault();
    const result = addCustomerToLedger(dataRef.current, newCustomerName, newCustomerPhone);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setData(result.data);
    setNewCustomerName("");
    setNewCustomerPhone("");
    setShowAddCustomer(false);
    setSelectedCustomerId(result.customer.id);
    setEditingCustomerName(false);
    setNotice(`Customer ${result.customer.name} added to your ledger.`);
  }

  function openCustomerProfile(customer) {
    setSelectedCustomerId(customer.id);
    setEditingCustomerName(false);
    setEditNameValue(customer.name);
    setEditingTxId(null);
    setProfileTxAmount("");
    setProfileTxNote("");
  }

  function handleSaveCustomerName(e) {
    e.preventDefault();
    if (!selectedCustomer) return;
    const result = renameCustomerInLedger(dataRef.current, selectedCustomer.id, editNameValue);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setData(result.data);
    setEditingCustomerName(false);
    setNotice(`Customer name updated to ${editNameValue.trim()}.`);
  }

  function handleProfileTransactionReview(e) {
    e.preventDefault();
    if (!selectedCustomer) return;
    const amount = Number(profileTxAmount);
    if (isNaN(amount) || amount <= 0) {
      setNotice("Please enter a valid positive amount in ₹.");
      return;
    }
    setPending({
      kind: profileTxType,
      raw: `${selectedCustomer.name} ${profileTxType} ${amount}`,
      customerName: selectedCustomer.name,
      name: selectedCustomer.name,
      amount,
      note: profileTxNote.trim(),
      isNew: false,
      missing: false
    });
    setNotice("Please review the transaction before saving.");
  }

  function handleDeleteTransaction(tx) {
    setPendingDeleteTx(tx);
  }

  function confirmDeleteTransaction() {
    if (!pendingDeleteTx) return;
    const tx = pendingDeleteTx;
    const result = deleteTransactionFromLedger(dataRef.current, tx.id);
    setPendingDeleteTx(null);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setData(result.data);
    if (lastAction?.transaction?.id === tx.id) setLastAction(null);
    setNotice(`Transaction deleted and ${tx.customerName}'s balance updated.`);
  }

  async function handleUnlockApp(e) {
    e.preventDefault();
    const ok = await verifyPin(pinInput, securityConfig);
    if (!ok) {
      setPinError("Incorrect PIN. Please try again.");
      setPinInput("");
      return;
    }
    setIsLocked(false);
    setPinInput("");
    setPinError("");
  }

  async function handleSavePin(e) {
    e.preventDefault();
    setPinStatusMsg("");
    if (securityConfig.pinEnabled) {
      const currentOk = await verifyPin(currentPinInput, securityConfig);
      if (!currentOk) {
        setPinStatusMsg("Current PIN is incorrect.");
        return;
      }
    }
    if (!isValidPin(newPin)) {
      setPinStatusMsg("PIN must be 4 to 6 digits.");
      return;
    }
    if (newPin !== confirmPin) {
      setPinStatusMsg("PINs do not match.");
      return;
    }
    try {
      const { salt, hash } = await hashPin(newPin);
      setSecurityConfig(prev => ({ ...prev, pinEnabled: true, pinHash: hash, pinSalt: salt }));
      setNewPin("");
      setConfirmPin("");
      setCurrentPinInput("");
      setPinStatusMsg("PIN lock enabled and saved securely.");
    } catch {
      setPinStatusMsg("Could not set PIN in this browser.");
    }
  }

  async function handleDisablePin() {
    setPinStatusMsg("");
    if (securityConfig.pinEnabled) {
      const currentOk = await verifyPin(currentPinInput, securityConfig);
      if (!currentOk) {
        setPinStatusMsg("Enter your current PIN to disable PIN lock.");
        return;
      }
    }
    setSecurityConfig(prev => ({ ...prev, pinEnabled: false, pinHash: "", pinSalt: "" }));
    setCurrentPinInput("");
    setNewPin("");
    setConfirmPin("");
    setPinStatusMsg("PIN lock disabled.");
  }

  function handleBackupNow() {
    const next = saveAutoBackup(dataRef.current, voiceSettingsRef.current, "Manual backup");
    setBackups(next);
    setNotice("Local backup snapshot created.");
  }

  function handleExportJSON() {
    const snapshot = createBackupSnapshot(dataRef.current, voiceSettingsRef.current, "Manual JSON export");
    const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: "application/json;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dukaan-dost-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice("Complete JSON backup exported.");
  }

  function handleBackupFileChange(e) {
    setRestoreError("");
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = validateBackupPayload(String(reader.result || ""));
      if (!result.ok) {
        setRestoreError(result.error);
        return;
      }
      setPendingRestore(result.payload);
    };
    reader.onerror = () => setRestoreError("Could not read the selected backup file.");
    reader.readAsText(file);
    e.target.value = "";
  }

  function confirmRestoreBackup() {
    if (!pendingRestore) return;
    setData(pendingRestore.data);
    if (pendingRestore.voiceSettings) {
      setVoiceSettings(pendingRestore.voiceSettings);
    }
    setSelectedCustomerId(null);
    setPending(null);
    setLastAction(null);
    setPendingRestore(null);
    setShowSecurityModal(false);
    setNotice("Backup restored successfully.");
  }

  async function handleConfirmResetAllData(e) {
    e.preventDefault();
    setResetPinError("");
    if (securityConfig.pinEnabled) {
      const ok = await verifyPin(resetPinInput, securityConfig);
      if (!ok) {
        setResetPinError("Incorrect PIN. Account reset cancelled.");
        return;
      }
    }
    const emptyData = { customers: [], transactions: [] };
    setData(emptyData);
    setSelectedCustomerId(null);
    setPending(null);
    setLastAction(null);
    setResetPinInput("");
    setShowResetConfirm(false);
    setShowSecurityModal(false);
    setNotice("All customer and transaction data has been reset.");
  }

  async function handleAskAI(questionText) {
    const q = String(questionText ?? aiInput).trim();
    if (!q || aiLoading || isLocked) return;
    setAiInput("");
    setAiMessages(prev => [...prev, { role: "user", text: q }]);
    setAiLoading(true);
    try {
      const result = await askBusinessAssistant({
        question: q,
        data: dataRef.current,
        lang: voiceSettingsRef.current.lang,
        localOnlyMode: aiPrefs.localOnlyMode,
        aiConsentGranted: aiPrefs.aiConsentGranted
      });
      setAiMessages(prev => [
        ...prev,
        {
          role: "assistant",
          text: result.answer,
          source: result.source,
          highlights: result.highlights || [],
          insights: result.insights || [],
          fallbackReason: result.aiUsed ? "" : result.fallbackReason
        }
      ]);
      speak(result.answer, result.lang || voiceSettingsRef.current.lang);
    } catch {
      setAiMessages(prev => [
        ...prev,
        { role: "assistant", text: "Sorry, I could not process that question right now. Please try again.", source: "local", highlights: [], insights: [] }
      ]);
    } finally {
      setAiLoading(false);
    }
  }

  function startAIVoiceInput() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      setNotice("Speech recognition is not supported in this browser.");
      return;
    }
    try {
      const rec = new SR();
      rec.lang = voiceSettingsRef.current.lang;
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      setAiListening(true);
      rec.onresult = ev => {
        const transcript = ev.results?.[0]?.[0]?.transcript || "";
        setAiListening(false);
        if (transcript.trim()) handleAskAI(transcript.trim());
      };
      rec.onerror = () => setAiListening(false);
      rec.onend = () => setAiListening(false);
      rec.start();
    } catch {
      setAiListening(false);
    }
  }

  const pendingReminderCandidates = useMemo(() => {
    return getPendingReminderCandidates(data).filter(c => {
      const matchesSearch = !reminderSearch.trim() || c.name.toLowerCase().includes(reminderSearch.trim().toLowerCase());
      const days = c.daysSinceLastPayment;
      const matchesDays =
        reminderDaysFilter === "all" ||
        (days !== null && days >= Number(reminderDaysFilter));
      return matchesSearch && matchesDays;
    });
  }, [data, reminderSearch, reminderDaysFilter]);

  const selectedReminderCustomer = useMemo(
    () => data.customers.find(c => c.id === reminderCustomerId) || null,
    [data.customers, reminderCustomerId]
  );

  function selectReminderCustomer(cust) {
    setReminderCustomerId(cust.id);
    setReminderError("");
    setReminderPhoneSavedMsg("");
    const rawPhone = cust.phone && cust.phone !== "Not added" && !cust.phone.includes("•") ? cust.phone : "";
    setReminderPhoneInput(rawPhone);
    setReminderDraft(
      generateReminderMessage({
        customerName: cust.name,
        amount: cust.balance,
        lang: reminderLang,
        tone: reminderTone
      })
    );
  }

  const reminderPhoneCheck = useMemo(
    () => normalizeIndianPhone(reminderPhoneInput),
    [reminderPhoneInput]
  );

  function handleSaveReminderPhone() {
    if (!selectedReminderCustomer) return;
    setReminderPhoneSavedMsg("");
    const result = updateCustomerPhoneInLedger(dataRef.current, selectedReminderCustomer.id, reminderPhoneInput);
    if (!result.ok) {
      setReminderError(result.error);
      return;
    }
    setData(result.data);
    setReminderPhoneInput(result.phone);
    setReminderError("");
    setReminderPhoneSavedMsg("Mobile number saved to customer profile.");
  }

  function updateReminderTemplate(nextLang, nextTone) {
    setReminderLang(nextLang);
    setReminderTone(nextTone);
    if (selectedReminderCustomer) {
      setReminderDraft(
        generateReminderMessage({
          customerName: selectedReminderCustomer.name,
          amount: selectedReminderCustomer.balance,
          lang: nextLang,
          tone: nextTone
        })
      );
    }
  }

  async function handleCopyReminder() {
    if (!selectedReminderCustomer || !reminderDraft.trim()) return;
    setReminderError("");
    try {
      await navigator.clipboard?.writeText(reminderDraft);
    } catch {
      // Clipboard fallback ignored if restricted
    }
    const rec = createReminderRecord({
      customerId: selectedReminderCustomer.id,
      customerName: selectedReminderCustomer.name,
      amount: selectedReminderCustomer.balance,
      message: reminderDraft,
      lang: reminderLang,
      channel: "clipboard",
      status: "Message copied"
    });
    setReminderHistory(prev => [rec, ...prev]);
    setNotice(`Reminder message copied for ${selectedReminderCustomer.name}.`);
  }

  function handleRequestWhatsAppApproval() {
    if (!selectedReminderCustomer) return;
    setReminderError("");
    const urlCheck = buildWhatsAppUrl(reminderPhoneInput, reminderDraft);
    if (!urlCheck.ok) {
      setReminderError(urlCheck.error);
      return;
    }
    setPendingWhatsAppApproval({
      customer: selectedReminderCustomer,
      message: reminderDraft,
      lang: reminderLang,
      url: urlCheck.url,
      phone: urlCheck.phone
    });
  }

  function confirmOpenWhatsApp() {
    if (!pendingWhatsAppApproval) return;
    const { customer, message, lang: remLang, url } = pendingWhatsAppApproval;
    window.open(url, "_blank", "noopener,noreferrer");
    const rec = createReminderRecord({
      customerId: customer.id,
      customerName: customer.name,
      amount: customer.balance,
      message,
      lang: remLang,
      channel: "whatsapp",
      status: "WhatsApp opened"
    });
    setReminderHistory(prev => [rec, ...prev]);
    setPendingWhatsAppApproval(null);
    setNotice(`WhatsApp opened for ${customer.name}. Please press Send in WhatsApp to complete.`);
  }

  function startEditTransaction(tx) {
    setEditingTxId(tx.id);
    setEditTxAmount(String(tx.amount));
    setEditTxType(tx.type);
    setEditTxNote(tx.note || "");
  }

  function handleSaveTransactionEdit(e) {
    e.preventDefault();
    if (!editingTxId) return;
    const result = editTransactionInLedger(dataRef.current, editingTxId, {
      amount: editTxAmount,
      type: editTxType,
      note: editTxNote
    });
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setData(result.data);
    setEditingTxId(null);
    setNotice("Transaction updated and balance recalculated.");
  }

  function handleExportCSV() {
    const csv = generateReportCSV(dataRef.current, reportRange, customStart, customEnd);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `dukaan-dost-report-${reportRange}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setNotice("Business report exported as CSV.");
  }

  function resetDemo() {
    if (confirm("Reset all data to the original demo records?")) {
      setData(seed);
      setPending(null);
      setLastAction(null);
      setSelectedCustomerId(null);
      setEditingTxId(null);
      setMicState("ready");
      setNotice("Demo data reset.");
    }
  }

  const isPendingValid = Boolean(
    pending &&
    (pending.customerName || pending.name || "").trim() &&
    Number(pending.amount) > 0
  );

  const pendingMatchedCustomer = useMemo(() => {
    if (!pending) return null;
    const name = (pending.customerName || pending.name || "").trim();
    if (!name) return null;
    return matchExistingCustomer(name, data.customers) ||
      data.customers.find(c => c.name.trim().toLowerCase() === name.toLowerCase()) ||
      null;
  }, [pending, data.customers]);

  const paymentExceedsBalance = Boolean(
    pending &&
    pending.kind === "payment" &&
    pendingMatchedCustomer &&
    Number(pending.amount) > pendingMatchedCustomer.balance
  );

  const micLabel = micState === "listening"
    ? "I'm listening…"
    : micState === "processing"
      ? "Processing command…"
      : micState === "error"
        ? "Microphone issue — tap to retry"
        : "Tap the microphone to speak";

  if (isLocked) {
    return (
      <div className="app-shell lock-shell">
        <div className="lock-card" role="dialog" aria-modal="true" aria-label="Unlock Dukaan Dost">
          <div className="brand-mark" style={{ margin: "0 auto 14px" }}><Lock size={22}/></div>
          <h2>Dukaan Dost Locked</h2>
          <p>Enter your 4–6 digit PIN to access customer records.</p>
          <form onSubmit={handleUnlockApp} className="lock-form">
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={e => { setPinInput(e.target.value.replace(/\D/g, "")); setPinError(""); }}
              placeholder="Enter PIN"
              aria-label="Enter PIN"
              autoFocus
            />
            {pinError && <p className="lock-error">{pinError}</p>}
            <button type="submit" className="primary-btn" style={{ width: "100%", justifyContent: "center" }}>
              Unlock
            </button>
          </form>
        </div>
      </div>
    );
  }

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Store size={21}/></div><div><b>Dukaan Dost</b><span>Your shop, your voice</span></div></div>
      <div className="top-actions">
        <span className="privacy"><ShieldCheck size={14}/> Saved on this device</span>
        <button type="button" className="top-sec-btn" onClick={() => { setPinStatusMsg(""); setRestoreError(""); setShowSecurityModal(true); }}>
          <ShieldCheck size={14}/> Security
        </button>
        {securityConfig.pinEnabled && (
          <button type="button" className="top-sec-btn" onClick={() => { setIsLocked(true); setPinInput(""); setPinError(""); }} aria-label="Lock app">
            <Lock size={14}/> Lock
          </button>
        )}
        <select value={lang} onChange={e=>setVoiceSettings(s=>({...s, lang: e.target.value, voiceURI: ""}))} aria-label="Voice language"><option value="gu-IN">ગુજરાતી</option><option value="hi-IN">हिन्दी</option><option value="en-IN">English</option></select>
      </div>
    </header>
    <main>
      <section className="welcome"><div><p className="eyebrow">VOICE-FIRST SHOP ASSISTANT</p><h1>Namaste, shopkeeper <span>✦</span></h1><p>Manage customer credit with a simple conversation.</p></div><div className="date-pill"><span className="live-dot"/> SHOP MODE · READY</div></section>
      <section className="stats">
        <article className="stat-card"><div className="stat-icon purple"><Wallet size={19}/></div><span>Total outstanding</span><strong>{money(stats.totalOutstanding)}</strong><small>{stats.customersWithBalance} with balance</small></article>
        <article className="stat-card"><div className="stat-icon teal"><ArrowDownLeft size={19}/></div><span>Payments received</span><strong>{money(stats.totalPaymentsReceived)}</strong><small>Jama (જમા / जमा)</small></article>
        <article className="stat-card"><div className="stat-icon green"><ArrowUpRight size={19}/></div><span>Today's credit</span><strong>{money(stats.todayCredits)}</strong><small>Udhar (ઉધાર / उधार)</small></article>
        <article className="stat-card"><div className="stat-icon amber"><Users size={19}/></div><span>Total customers</span><strong>{stats.totalCustomers}</strong><small>{stats.customersWithBalance} pending udhaar</small></article>
      </section>
      <section className="work-grid">
        <div className="panel voice-panel">
          <div className="panel-heading"><div><p className="eyebrow">YOUR DIGITAL HELPER</p><h2>Talk to Dukaan Dost</h2></div><span className="ai-tag"><Sparkles size={13}/> AI ASSISTANT</span></div>
          <div className={`mic-orbit ${micState === "listening" ? "is-listening" : micState === "processing" ? "is-processing" : micState === "error" ? "is-error" : ""}`}><div className="orbit-ring"/><button type="button" className="mic-button" onClick={startListening} aria-label={listening ? "Stop listening" : "Start voice command"}>{listening ? <MicOff size={31}/> : <Mic size={31}/>}</button></div>
          <p className="mic-label">{micLabel}</p>
          <p className="mic-sub">Speak in Gujarati, Hindi or English</p>
          <div className="heard-box"><span>WHAT I HEARD</span><p>{heard || "Your spoken command will appear here."}</p></div>
          <form className="manual-form" onSubmit={submitManual}><input value={manual} onChange={e=>setManual(e.target.value)} placeholder="Or type: Ramesh ne 500 rupiya udhaar…" aria-label="Type a voice command"/><button type="submit">Send</button></form>
          <div className="examples"><span>TRY SAYING</span><button type="button" onClick={()=>{setManual("Ramesh ne 500 rupiya nu udhaar aapo");handleCommand("Ramesh ne 500 rupiya nu udhaar aapo");}}>Add ₹500 credit</button><button type="button" onClick={()=>{setManual("How much does Ramesh owe me?");handleCommand("How much does Ramesh owe me?");}}>Check balance</button><button type="button" onClick={()=>handleCommand("undo my last transaction")}>Undo last</button></div>
          <div className="status-line"><span className="status-dot"/>{notice}</div>
          <div className="voice-settings-bar">
            <button
              type="button"
              className={`voice-toggle-btn ${voiceSettings.enabled ? "is-on" : ""}`}
              onClick={() => setVoiceSettings(s => ({ ...s, enabled: !s.enabled }))}
              aria-label="Toggle voice output"
            >
              {voiceSettings.enabled ? <Volume2 size={13}/> : <VolumeX size={13}/>}
              Voice {voiceSettings.enabled ? "ON" : "OFF"}
            </button>
            <div style={{display:"flex",gap:6}}>
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  const testMsg = formatAssistantReply("test_voice", lang);
                  setNotice(testMsg);
                  speak(testMsg, lang);
                }}
              >
                <Volume2 size={12}/> Test Voice
              </button>
              <button
                type="button"
                className="icon-btn"
                onClick={() => setShowVoiceSettings(v => !v)}
                aria-expanded={showVoiceSettings}
              >
                <SlidersHorizontal size={12}/> Settings
              </button>
            </div>
          </div>
          {showVoiceSettings && (
            <div className="voice-settings-box" aria-label="Voice settings">
              <div className="voice-setting-row">
                <label htmlFor="voice-lang-select">Language</label>
                <select
                  id="voice-lang-select"
                  value={lang}
                  onChange={e => setVoiceSettings(s => ({ ...s, lang: e.target.value, voiceURI: "" }))}
                >
                  <option value="gu-IN">ગુજરાતી (gu-IN)</option>
                  <option value="hi-IN">हिन्दी (hi-IN)</option>
                  <option value="en-IN">English (en-IN)</option>
                </select>
              </div>
              <div className="voice-setting-row">
                <label htmlFor="voice-choice-select">Voice</label>
                <select
                  id="voice-choice-select"
                  value={voiceSettings.voiceURI}
                  onChange={e => setVoiceSettings(s => ({ ...s, voiceURI: e.target.value }))}
                >
                  <option value="">
                    Auto ({selectedVoiceInfo.voice ? `${selectedVoiceInfo.voice.name}${selectedVoiceInfo.isFemale ? " · Female" : ""}` : "System default"})
                  </option>
                  {compatibleVoices.map(v => (
                    <option key={v.voiceURI || v.name} value={v.voiceURI || v.name}>
                      {v.name} ({v.lang}){isLikelyFemaleVoice(v) ? " · Female" : ""}
                    </option>
                  ))}
                </select>
              </div>
              <div className="voice-setting-row">
                <label htmlFor="voice-speed-range">Speed ({Number(voiceSettings.rate).toFixed(2)}x)</label>
                <input
                  id="voice-speed-range"
                  type="range"
                  min="0.75"
                  max="1.25"
                  step="0.05"
                  value={voiceSettings.rate}
                  onChange={e => setVoiceSettings(s => ({ ...s, rate: Number(e.target.value) }))}
                />
              </div>
            </div>
          )}
        </div>
        <div className="panel ledger-panel">
          <div className="panel-heading">
            <div><p className="eyebrow">CUSTOMER RECORDS</p><h2>Customers &amp; Udhaar</h2></div>
            <div className="ledger-head-actions">
              <span className="count-pill">{data.customers.length} customers</span>
              <button type="button" className="add-cust-btn" onClick={() => setShowAddCustomer(v => !v)}><Plus size={13}/> Add customer</button>
            </div>
          </div>
          {showAddCustomer && (
            <form className="inline-form" onSubmit={handleAddCustomer}>
              <input value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)} placeholder="Customer name (e.g. Mahesh)" aria-label="New customer name"/>
              <input value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)} placeholder="Phone (optional)" aria-label="New customer phone"/>
              <button type="submit" className="primary-btn">Save</button>
              <button type="button" className="secondary-btn" onClick={() => setShowAddCustomer(false)}>Cancel</button>
            </form>
          )}
          <div className="searchbox"><Search size={16}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Find a customer…"/></div>
          <div className="customer-list">
            {filteredCustomers.map(c => (
              <div
                className={`customer-row is-clickable ${selectedCustomerId === c.id ? "is-selected" : ""}`}
                key={c.id}
                role="button"
                tabIndex={0}
                onClick={() => openCustomerProfile(c)}
                onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openCustomerProfile(c); } }}
              >
                <div className="avatar">{c.name.slice(0,1).toUpperCase()}</div>
                <div className="customer-meta"><b>{c.name}</b><span>{c.phone} · Tap for profile</span></div>
                <div className="customer-balance"><b>{money(c.balance)}</b><span>Outstanding</span></div>
                <ChevronRight size={15} className="muted-icon"/>
              </div>
            ))}
            {!filteredCustomers.length && <p className="empty">No matching customers.</p>}
          </div>
          <div className="ledger-foot"><span><ShieldCheck size={14}/> Private local ledger</span><button type="button" onClick={()=>setTab("history")}>View history <ArrowUpRight size={14}/></button></div>
        </div>
      </section>

      {pending && (
        <section className="confirm-panel">
          <div className="confirm-icon"><CircleHelp size={22}/></div>
          <div className="confirm-content">
            <p className="eyebrow">REVIEW BEFORE SAVING</p>
            <h3>{pending.missing ? "A little more detail needed" : "Confirm this transaction"}</h3>
            {pending.missing ? (
              <div className="missing-fields">
                <input placeholder="Customer name" value={pending.customerName || ""} onChange={e=>{const val = e.target.value; setPending(p=>({...p, customerName: val, name: val}));}}/>
                <input type="number" min="1" placeholder="Amount in ₹" value={pending.amount || ""} onChange={e=>{const val = e.target.value; setPending(p=>({...p, amount: val}));}}/>
              </div>
            ) : (
              <p>
                <b>{pending.customerName}</b> · {pending.kind === "payment" ? "Payment / Jama (જમા)" : "Udhar / Credit (ઉધાર)"} · <strong>{money(pending.amount)}</strong>
                {pending.isNew ? " · New customer" : ""}
                {paymentExceedsBalance && <span className="warn-pill">Exceeds balance ({money(pendingMatchedCustomer.balance)}) — settles to ₹0</span>}
              </p>
            )}
            <div className="note-row">
              <input
                className="note-input"
                placeholder="Optional note (e.g. Rice and oil, Cash jama)"
                value={pending.note || ""}
                onChange={e => setPending(p => ({ ...p, note: e.target.value }))}
                aria-label="Transaction note"
              />
            </div>
          </div>
          <div className="confirm-actions">
            <button type="button" className="secondary-btn" onClick={()=>setPending(null)}><X size={15}/> Cancel</button>
            <button type="button" className="primary-btn" disabled={!isPendingValid} onClick={confirmTransaction}><Check size={15}/> Confirm &amp; save</button>
          </div>
        </section>
      )}

      {selectedCustomer && (
        <section className="panel profile-panel" aria-label="Customer profile">
          <div className="profile-header">
            <div className="profile-identity">
              <div className="avatar">{selectedCustomer.name.slice(0,1).toUpperCase()}</div>
              <div>
                <p className="eyebrow">CUSTOMER PROFILE</p>
                {editingCustomerName ? (
                  <form className="inline-form" style={{marginTop:0}} onSubmit={handleSaveCustomerName}>
                    <input value={editNameValue} onChange={e => setEditNameValue(e.target.value)} aria-label="Edit customer name"/>
                    <button type="submit" className="primary-btn">Save</button>
                    <button type="button" className="secondary-btn" onClick={() => setEditingCustomerName(false)}>Cancel</button>
                  </form>
                ) : (
                  <div style={{display:"flex",alignItems:"center",gap:8}}>
                    <h2 style={{margin:0}}>{selectedCustomer.name}</h2>
                    <button type="button" className="icon-btn" onClick={() => { setEditNameValue(selectedCustomer.name); setEditingCustomerName(true); }}><Pencil size={12}/> Edit name</button>
                  </div>
                )}
                <small style={{color:"#8b98a6",fontSize:11}}>{selectedCustomer.phone} · {selectedCustomerTransactions.length} transactions</small>
              </div>
            </div>
            <div style={{display:"flex",alignItems:"center",gap:16}}>
              <div className="profile-balance-box">
                <span>Outstanding balance</span>
                <strong>{money(selectedCustomer.balance)}</strong>
              </div>
              <button type="button" className="secondary-btn" onClick={() => setSelectedCustomerId(null)}><X size={14}/> Close</button>
            </div>
          </div>

          <form className="tx-entry-form" onSubmit={handleProfileTransactionReview}>
            <select value={profileTxType} onChange={e => setProfileTxType(e.target.value)} aria-label="Transaction type">
              <option value="credit">Udhar / Credit (ઉધાર / उधार)</option>
              <option value="payment">Payment / Jama (જમા / जमा)</option>
            </select>
            <input type="number" min="1" value={profileTxAmount} onChange={e => setProfileTxAmount(e.target.value)} placeholder="Amount in ₹" aria-label="Transaction amount"/>
            <input type="text" value={profileTxNote} onChange={e => setProfileTxNote(e.target.value)} placeholder="Optional note (items, cash, UPI…)" aria-label="Optional transaction note"/>
            <button type="submit" className="primary-btn"><Check size={14}/> Review &amp; Save</button>
          </form>

          <div className="transactions">
            {selectedCustomerTransactions.map(t => (
              <div className="transaction-row" key={t.id}>
                {editingTxId === t.id ? (
                  <form className="inline-form" style={{width:"100%",marginTop:0}} onSubmit={handleSaveTransactionEdit}>
                    <select value={editTxType} onChange={e => setEditTxType(e.target.value)} aria-label="Edit transaction type" style={{border:"1px solid #e5e9ed",borderRadius:9,padding:"8px 10px",font:"12px 'DM Sans'"}}>
                      <option value="credit">Udhar / Credit</option>
                      <option value="payment">Payment / Jama</option>
                    </select>
                    <input type="number" min="1" value={editTxAmount} onChange={e => setEditTxAmount(e.target.value)} aria-label="Edit transaction amount" style={{maxWidth:110}}/>
                    <input value={editTxNote} onChange={e => setEditTxNote(e.target.value)} placeholder="Note" aria-label="Edit transaction note"/>
                    <button type="submit" className="primary-btn">Save</button>
                    <button type="button" className="secondary-btn" onClick={() => setEditingTxId(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <div className={`transaction-icon ${t.type}`}><Clock3 size={16}/></div>
                    <div className="transaction-meta">
                      <b>{t.type === "payment" ? "Payment / Jama" : "Udhar / Credit"}</b>
                      <span>{t.note} · {new Date(t.date).toLocaleString("en-IN",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</span>
                    </div>
                    <strong className={t.type==="payment"?"paid":"credit"}>{t.type==="payment"?"−":"+"}{money(t.amount)}</strong>
                    <div className="tx-row-actions">
                      <button type="button" className="icon-btn" onClick={() => startEditTransaction(t)} aria-label="Edit transaction"><Pencil size={12}/></button>
                      <button type="button" className="icon-btn danger" onClick={() => handleDeleteTransaction(t)} aria-label="Delete transaction"><Trash2 size={12}/></button>
                    </div>
                  </>
                )}
              </div>
            ))}
            {!selectedCustomerTransactions.length && <p className="empty">No transactions recorded for {selectedCustomer.name} yet.</p>}
          </div>
        </section>
      )}

      <section className="bottom-grid">
        <div className="panel tips-panel"><div className="panel-heading"><div><p className="eyebrow">QUICK GUIDE</p><h2>Try a conversation</h2></div><Volume2 size={19} className="muted-icon"/></div><div className="tip-list"><div><span className="tip-number">01</span><p><b>Add credit</b><small>“Ramesh ne 500 rupiya nu udhaar aapo.”</small></p></div><div><span className="tip-number">02</span><p><b>Check balance</b><small>“How much does Ramesh owe me?”</small></p></div><div><span className="tip-number">03</span><p><b>Record a payment</b><small>“Ramesh paid 200 rupees.”</small></p></div></div></div>
        <div className="panel history-panel"><div className="panel-heading"><div><p className="eyebrow">RECENT ACTIVITY</p><h2>Transaction history</h2></div><button type="button" className="text-button" onClick={()=>setTab(tab==="history"?"overview":"history")}>{tab==="history"?"Show less":"View all"}</button></div><div className="transactions">{data.transactions.slice(0, tab==="history" ? 20 : 4).map(t=><div className="transaction-row" key={t.id}><div className={`transaction-icon ${t.type}`}><Clock3 size={16}/></div><div className="transaction-meta"><b>{t.customerName} · {t.type === "payment" ? "Jama" : "Udhar"}</b><span>{t.note} · {new Date(t.date).toLocaleString("en-IN",{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"})}</span></div><strong className={t.type==="payment"?"paid":"credit"}>{t.type==="payment"?"−":"+"}{money(t.amount)}</strong></div>)}{!data.transactions.length && <p className="empty">No transactions yet.</p>}</div></div>
      </section>
      <section className="panel insights-panel" aria-label="Business intelligence and reports">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">BUSINESS INTELLIGENCE</p>
            <h2>Insights &amp; Reports</h2>
          </div>
          <button type="button" className="add-cust-btn" onClick={handleExportCSV}>
            <Download size={13}/> Export CSV
          </button>
        </div>

        <div className="report-filters" role="group" aria-label="Report period">
          {[
            { id: "today", label: "Today" },
            { id: "7d", label: "Last 7 days" },
            { id: "30d", label: "Last 30 days" },
            { id: "month", label: "This month" },
            { id: "custom", label: "Custom" }
          ].map(opt => (
            <button
              key={opt.id}
              type="button"
              className={`filter-pill ${reportRange === opt.id ? "is-active" : ""}`}
              onClick={() => setReportRange(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {reportRange === "custom" && (
          <div className="custom-dates">
            <input type="date" value={customStart} onChange={e => setCustomStart(e.target.value)} aria-label="Start date"/>
            <span>to</span>
            <input type="date" value={customEnd} onChange={e => setCustomEnd(e.target.value)} aria-label="End date"/>
          </div>
        )}

        <div className="report-kpis">
          <div className="kpi-box"><span>Credit given</span><strong>{money(periodReport.totalCredit)}</strong></div>
          <div className="kpi-box"><span>Payments received</span><strong>{money(periodReport.totalPayments)}</strong></div>
          <div className="kpi-box"><span>Net change</span><strong>{periodReport.netChange >= 0 ? "+" : "−"}{money(Math.abs(periodReport.netChange))}</strong></div>
          <div className="kpi-box"><span>Transactions</span><strong>{periodReport.transactionCount}</strong></div>
        </div>

        {(periodReport.totalCredit + periodReport.totalPayments) > 0 ? (
          <div className="bar-track" aria-label="Credit vs Payment ratio">
            <div className="bar-credit" style={{ width: `${(periodReport.totalCredit / (periodReport.totalCredit + periodReport.totalPayments)) * 100}%` }}/>
            <div className="bar-payment" style={{ width: `${(periodReport.totalPayments / (periodReport.totalCredit + periodReport.totalPayments)) * 100}%` }}/>
          </div>
        ) : (
          <p className="empty" style={{padding:"12px 0 4px"}}>No transactions recorded for this period.</p>
        )}

        <div className="insights-grid">
          <div className="insight-card">
            <h4><BarChart3 size={13} style={{verticalAlign:"-2px",marginRight:5}}/>Smart Customer Insights</h4>
            <ul className="insight-list">
              <li>
                <span>Highest outstanding</span>
                <b>{insights.highestOutstanding[0] ? `${insights.highestOutstanding[0].name} (${money(insights.highestOutstanding[0].balance)})` : "None"}</b>
              </li>
              <li>
                <span>Long-pending (&gt;7 days)</span>
                <b>{insights.longPending.length ? insights.longPending.map(c => c.name).join(", ") : "None"}</b>
              </li>
              <li>
                <span>Regular payers</span>
                <b>{insights.regularPayers.length ? insights.regularPayers.map(c => c.name).join(", ") : "None yet"}</b>
              </li>
              <li>
                <span>Most active ({reportRange})</span>
                <b>{periodReport.mostActiveCustomers[0] ? `${periodReport.mostActiveCustomers[0].name} (${periodReport.mostActiveCustomers[0].count})` : "None"}</b>
              </li>
            </ul>
          </div>
          <div className="insight-card">
            <h4>Smart Business Recommendations</h4>
            <ul className="insight-list">
              {recommendations.map((rec, idx) => (
                <li key={idx}><span>• {rec}</span></li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      <section className="panel ai-panel" aria-label="AI Business Assistant">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">AI BUSINESS ASSISTANT</p>
            <h2><MessageSquare size={16} style={{ verticalAlign: "-2px", marginRight: 6 }}/>Ask About Your Business</h2>
          </div>
          <div className="ai-header-actions">
            <span className={`ai-mode-badge ${!aiPrefs.localOnlyMode && aiPrefs.aiConsentGranted ? "is-external" : ""}`}>
              {!aiPrefs.localOnlyMode && aiPrefs.aiConsentGranted ? "External AI Enabled" : "Local-Only Mode"}
            </span>
            {aiMessages.length > 0 && (
              <button type="button" className="icon-btn" onClick={() => setAiMessages([])}>Clear</button>
            )}
          </div>
        </div>

        <div className="ai-consent-bar">
          <label className="ai-consent-toggle">
            <input
              type="checkbox"
              checked={!aiPrefs.localOnlyMode && aiPrefs.aiConsentGranted}
              onChange={e => {
                if (e.target.checked) {
                  setAiPrefs({ localOnlyMode: false, aiConsentGranted: true });
                } else {
                  setAiPrefs({ localOnlyMode: true, aiConsentGranted: false });
                }
              }}
            />
            <span>Allow external AI summaries (sends only aggregated totals &amp; first names, never phone numbers)</span>
          </label>
        </div>

        <div className="ai-suggestions" role="group" aria-label="Suggested business questions">
          {[
            "Who owes me the most money?",
            "How much payment did I receive this week?",
            "Which customers haven't paid for 30 days?",
            "Give me a summary of today's business.",
            "આ અઠવાડિયે કેટલી ચુકવણી મળી?",
            "मुझे सबसे ज्यादा उधार किसने देना है?"
          ].map(q => (
            <button key={q} type="button" className="filter-pill" onClick={() => handleAskAI(q)} disabled={aiLoading}>
              {q}
            </button>
          ))}
        </div>

        <div className="ai-chat-box" aria-live="polite">
          {aiMessages.length === 0 ? (
            <p className="empty" style={{ padding: "14px 0" }}>
              Ask any question in English, Hindi, or Gujarati about your customers, collections, or overdue balances.
            </p>
          ) : (
            aiMessages.map((msg, idx) => (
              <div key={idx} className={`ai-msg ${msg.role === "user" ? "is-user" : "is-assistant"}`}>
                <div className="ai-msg-bubble">
                  <p>{msg.text}</p>
                  {msg.highlights && msg.highlights.length > 0 && (
                    <div className="ai-highlights">
                      {msg.highlights.map((h, i) => (
                        <span key={i} className="ai-highlight-chip">{h.label}: <b>{h.value}</b></span>
                      ))}
                    </div>
                  )}
                  {msg.insights && msg.insights.length > 0 && (
                    <div className="ai-insight-mini">
                      <b>Factual Insight:</b> {msg.insights[0].whatHappened} <em>({msg.insights[0].supportingData})</em> — <b>Next:</b> {msg.insights[0].suggestedAction}
                    </div>
                  )}
                  {msg.fallbackReason && msg.role === "assistant" && !aiPrefs.localOnlyMode && (
                    <small className="ai-fallback-note">{msg.fallbackReason}</small>
                  )}
                </div>
              </div>
            ))
          )}
          {aiLoading && <p className="ai-loading">Analyzing your ledger...</p>}
        </div>

        <form className="manual-form" onSubmit={e => { e.preventDefault(); handleAskAI(); }}>
          <input
            type="text"
            value={aiInput}
            onChange={e => setAiInput(e.target.value)}
            placeholder="Ask: Who owes me the most? / આજનો હિસાબ?"
            aria-label="Ask AI Business Assistant"
          />
          <button type="button" className="icon-btn" onClick={startAIVoiceInput} disabled={aiListening || aiLoading} aria-label="Speak business question">
            {aiListening ? <MicOff size={15}/> : <Mic size={15}/>}
          </button>
          <button type="submit" disabled={aiLoading || !aiInput.trim()}>
            <Send size={13} style={{ verticalAlign: "-2px", marginRight: 4 }}/>Ask
          </button>
        </form>
      </section>

      <section className="panel reminders-panel" aria-label="Payment Reminders">
        <div className="panel-heading">
          <div>
            <p className="eyebrow">PAYMENT REMINDERS</p>
            <h2><Bell size={16} style={{ verticalAlign: "-2px", marginRight: 6 }}/>WhatsApp &amp; Payment Reminders</h2>
          </div>
          <span className="count-pill">{pendingReminderCandidates.length} pending</span>
        </div>

        <div className="reminder-controls">
          <div className="searchbox" style={{ margin: 0, flex: 1 }}>
            <Search size={14}/>
            <input
              type="text"
              value={reminderSearch}
              onChange={e => setReminderSearch(e.target.value)}
              placeholder="Search pending customers..."
              aria-label="Search pending customers"
            />
          </div>
          <div className="report-filters" style={{ marginTop: 0 }}>
            {[
              { id: "all", label: "All" },
              { id: "7", label: "7+ days" },
              { id: "15", label: "15+ days" },
              { id: "30", label: "30+ days" }
            ].map(f => (
              <button
                key={f.id}
                type="button"
                className={`filter-pill ${reminderDaysFilter === f.id ? "is-active" : ""}`}
                onClick={() => setReminderDaysFilter(f.id)}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {pendingReminderCandidates.length === 0 ? (
          <p className="empty">No pending payments match the current filter.</p>
        ) : (
          <div className="reminder-grid">
            <div className="reminder-list">
              {pendingReminderCandidates.map(c => {
                const inCooldown = isReminderInCooldown(reminderHistory, c.id, DEFAULT_COOLDOWN_HOURS);
                return (
                  <div
                    key={c.id}
                    className={`customer-row is-clickable ${reminderCustomerId === c.id ? "is-selected" : ""}`}
                    onClick={() => selectReminderCustomer(c)}
                  >
                    <div className="avatar">{c.name[0]}</div>
                    <div className="customer-meta">
                      <b>{c.name}</b>
                      <span>
                        {c.daysSinceLastPayment !== null ? `${c.daysSinceLastPayment}d since last activity` : "Pending"}
                        {" · "}
                        {maskPhoneNumber(c.phone) === "No phone" ? (
                          <span className="phone-missing-tag">No phone</span>
                        ) : (
                          maskPhoneNumber(c.phone)
                        )}
                        {inCooldown ? " · Reminded recently" : ""}
                      </span>
                    </div>
                    <div className="customer-balance">
                      <b>{money(c.balance)}</b>
                      <span>Select</span>
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="reminder-editor-card">
              {selectedReminderCustomer ? (
                <>
                  <div className="reminder-editor-head">
                    <b>{selectedReminderCustomer.name} · {money(selectedReminderCustomer.balance)}</b>
                    {isReminderInCooldown(reminderHistory, selectedReminderCustomer.id, DEFAULT_COOLDOWN_HOURS) && (
                      <span className="warn-pill">Cooldown: reminded within {DEFAULT_COOLDOWN_HOURS}h</span>
                    )}
                  </div>
                  <div className="reminder-selectors">
                    <select value={reminderLang} onChange={e => updateReminderTemplate(e.target.value, reminderTone)} aria-label="Reminder language">
                      <option value="en-IN">English</option>
                      <option value="hi-IN">हिन्दी (Hindi)</option>
                      <option value="gu-IN">ગુજરાતી (Gujarati)</option>
                    </select>
                    <select value={reminderTone} onChange={e => updateReminderTemplate(reminderLang, e.target.value)} aria-label="Reminder tone">
                      <option value="polite">Polite</option>
                      <option value="friendly">Friendly</option>
                      <option value="formal">Formal</option>
                    </select>
                  </div>
                  <div className="phone-field-box">
                    <label htmlFor="reminder-mobile-input" className="phone-field-label">Customer Mobile Number</label>
                    <div className="phone-input-row">
                      <select className="country-code-select" value="+91" disabled aria-label="Country code">
                        <option value="+91">India (+91)</option>
                      </select>
                      <input
                        id="reminder-mobile-input"
                        type="tel"
                        inputMode="numeric"
                        value={reminderPhoneInput}
                        onChange={e => { setReminderPhoneInput(e.target.value); setReminderPhoneSavedMsg(""); setReminderError(""); }}
                        placeholder="Enter 10-digit mobile number"
                      />
                      <button type="button" className="icon-btn" onClick={handleSaveReminderPhone} aria-label="Save mobile number">
                        <Pencil size={12}/> Save
                      </button>
                    </div>
                    <small className={`phone-validation ${reminderPhoneCheck.ok ? "is-valid" : "is-invalid"}`}>
                      {reminderPhoneCheck.ok ? "Valid mobile number" : reminderPhoneCheck.error}
                    </small>
                    {reminderPhoneSavedMsg && <small className="sec-status">{reminderPhoneSavedMsg}</small>}
                  </div>
                  <textarea
                    className="reminder-textarea"
                    rows={5}
                    value={reminderDraft}
                    onChange={e => setReminderDraft(e.target.value)}
                    aria-label="Reminder message preview and editor"
                  />
                  {reminderError && <p className="lock-error">{reminderError}</p>}
                  <div className="sec-row-actions" style={{ marginTop: 8 }}>
                    <button type="button" className="secondary-btn" onClick={handleCopyReminder}>
                      <Copy size={13}/> Copy Message
                    </button>
                    <button type="button" className="primary-btn" onClick={handleRequestWhatsAppApproval} disabled={!reminderPhoneCheck.ok}>
                      <ExternalLink size={13}/> Review &amp; Open WhatsApp
                    </button>
                  </div>
                </>
              ) : (
                <p className="empty">Select a customer on the left to prepare a polite WhatsApp reminder.</p>
              )}
            </div>
          </div>
        )}

        {reminderHistory.length > 0 && (
          <div className="reminder-history-box">
            <h4>Recent Reminder History</h4>
            <div className="backup-list">
              {reminderHistory.slice(0, 8).map(r => (
                <div key={r.id} className="backup-item">
                  <div>
                    <b>{r.customerName} · {money(r.amount)} · {r.status}</b>
                    <span>{new Date(r.createdAt).toLocaleString("en-IN")} · {r.channel} ({r.lang})</span>
                  </div>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => {
                      setReminderCustomerId(r.customerId);
                      setReminderLang(r.lang || "en-IN");
                      setReminderDraft(r.message);
                    }}
                  >
                    Reuse Draft
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
      <footer>
        <div className="footer-bar">
          <span>© 2026 Dukaan Dost. All Rights Reserved.</span>
          <div className="footer-actions">
            <button type="button" onClick={() => setShowPrivacyModal(true)}><FileText size={13}/> Privacy Policy</button>
            <button type="button" onClick={() => { setPinStatusMsg(""); setRestoreError(""); setShowSecurityModal(true); }}><ShieldCheck size={13}/> Security</button>
            <button type="button" onClick={undoLast}><RotateCcw size={13}/> Undo last</button>
            <button type="button" onClick={resetDemo}><Trash2 size={13}/> Reset demo</button>
          </div>
        </div>
        <div className="footer-legal" aria-label="Ownership and privacy notice">
          <p>
            <strong>Ownership &amp; Confidentiality:</strong> Dukaan Dost and its original source code, software implementation, system architecture, UI designs, branding, documentation, and associated project materials are proprietary intellectual property of their respective owner. No person or organization may copy, reproduce, modify, redistribute, publish, sell, sublicense, or commercially exploit these materials without prior written authorization from the owner, except as permitted by applicable law.
          </p>
          <p>
            <strong>Privacy &amp; Data Handling:</strong> Customer records and transactions are stored locally in your browser's <code>localStorage</code> and are not transmitted to any Dukaan Dost server. Voice recognition uses your browser's Web Speech API, which may rely on browser or operating-system speech services subject to their privacy terms.
          </p>
          <p>
            For permission requests or inquiries, contact <a href="mailto:connectaryann.ai@gmail.com">connectaryann.ai@gmail.com</a>.
          </p>
        </div>
      </footer>
    </main>

    {pendingDeleteTx && (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm transaction deletion">
        <div className="modal-card">
          <div className="modal-head">
            <h3><AlertTriangle size={16} color="#c93b3b"/> Delete Transaction?</h3>
            <button type="button" className="icon-btn" onClick={() => setPendingDeleteTx(null)} aria-label="Close"><X size={14}/></button>
          </div>
          <p className="modal-desc">This will permanently remove the transaction and recalculate the customer's balance.</p>
          <div className="modal-summary">
            <div><span>Customer</span><b>{pendingDeleteTx.customerName}</b></div>
            <div><span>Type</span><b>{pendingDeleteTx.type === "payment" ? "Payment (Jama)" : "Credit (Udhar)"}</b></div>
            <div><span>Amount</span><b>{money(pendingDeleteTx.amount)}</b></div>
            <div><span>Date</span><b>{new Date(pendingDeleteTx.date).toLocaleString("en-IN")}</b></div>
          </div>
          <div className="modal-actions">
            <button type="button" className="secondary-btn" onClick={() => setPendingDeleteTx(null)}>Cancel</button>
            <button type="button" className="danger-btn" onClick={confirmDeleteTransaction}><Trash2 size={13}/> Confirm Delete</button>
          </div>
        </div>
      </div>
    )}

    {showSecurityModal && (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Security and Privacy Settings">
        <div className="modal-card modal-wide">
          <div className="modal-head">
            <h3><ShieldCheck size={16}/> Security &amp; Privacy</h3>
            <button type="button" className="icon-btn" onClick={() => setShowSecurityModal(false)} aria-label="Close"><X size={14}/></button>
          </div>

          <div className="sec-section">
            <h4>App Lock (4–6 Digit PIN)</h4>
            <p className="sec-note">PINs are hashed in your browser using Web Crypto API (PBKDF2 + random salt). No PIN is stored in plain text.</p>
            <form onSubmit={handleSavePin} className="sec-form">
              {securityConfig.pinEnabled && (
                <input type="password" inputMode="numeric" maxLength={6} value={currentPinInput} onChange={e => setCurrentPinInput(e.target.value.replace(/\D/g, ""))} placeholder="Current PIN" aria-label="Current PIN"/>
              )}
              <input type="password" inputMode="numeric" maxLength={6} value={newPin} onChange={e => setNewPin(e.target.value.replace(/\D/g, ""))} placeholder={securityConfig.pinEnabled ? "New PIN (4–6 digits)" : "Create PIN (4–6 digits)"} aria-label="New PIN"/>
              <input type="password" inputMode="numeric" maxLength={6} value={confirmPin} onChange={e => setConfirmPin(e.target.value.replace(/\D/g, ""))} placeholder="Confirm PIN" aria-label="Confirm PIN"/>
              <div className="sec-row-actions">
                <button type="submit" className="primary-btn">{securityConfig.pinEnabled ? "Update PIN" : "Enable PIN"}</button>
                {securityConfig.pinEnabled && (
                  <button type="button" className="secondary-btn" onClick={handleDisablePin}>Disable PIN</button>
                )}
              </div>
            </form>
            {pinStatusMsg && <p className="sec-status">{pinStatusMsg}</p>}
            {securityConfig.pinEnabled && (
              <div className="voice-setting-row" style={{ marginTop: 10 }}>
                <label htmlFor="auto-lock-select">Auto-lock inactivity</label>
                <select id="auto-lock-select" value={securityConfig.autoLockMinutes} onChange={e => setSecurityConfig(prev => ({ ...prev, autoLockMinutes: Number(e.target.value) }))}>
                  <option value={1}>1 minute</option>
                  <option value={5}>5 minutes</option>
                  <option value={15}>15 minutes</option>
                  <option value={30}>30 minutes</option>
                  <option value={0}>Off</option>
                </select>
              </div>
            )}
          </div>

          <div className="sec-section">
            <h4>Backup &amp; Restore</h4>
            <p className="sec-note">Local snapshots are saved automatically in browser <code>localStorage</code> (not encrypted). Export a JSON file for safe off-device backup.</p>
            <div className="sec-row-actions">
              <button type="button" className="add-cust-btn" onClick={handleBackupNow}><Check size={13}/> Backup Now</button>
              <button type="button" className="add-cust-btn" onClick={handleExportJSON}><Download size={13}/> Export JSON</button>
              <label className="add-cust-btn" style={{ cursor: "pointer" }}>
                <Upload size={13}/> Restore JSON
                <input type="file" accept="application/json,.json" onChange={handleBackupFileChange} style={{ display: "none" }}/>
              </label>
            </div>
            {restoreError && <p className="lock-error">{restoreError}</p>}
            {backups.length > 0 && (
              <div className="backup-list">
                {backups.map((b, idx) => (
                  <div key={idx} className="backup-item">
                    <div>
                      <b>{b.label || "Auto backup"}</b>
                      <span>{new Date(b.createdAt).toLocaleString("en-IN")} · {b.data.customers.length} customers, {b.data.transactions.length} txns (v{b.schemaVersion})</span>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setPendingRestore(b)}>Restore</button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="sec-section">
            <h4>Privacy &amp; Account Reset</h4>
            <div className="sec-row-actions">
              <button type="button" className="secondary-btn" onClick={() => { setShowSecurityModal(false); setShowPrivacyModal(true); }}><FileText size={13}/> View Privacy Policy</button>
              <button type="button" className="danger-btn" onClick={() => { setResetPinInput(""); setResetPinError(""); setShowResetConfirm(true); }}><Trash2 size={13}/> Reset All Data</button>
            </div>
          </div>
        </div>
      </div>
    )}

    {pendingRestore && (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm backup restore">
        <div className="modal-card">
          <div className="modal-head">
            <h3>Restore Backup?</h3>
            <button type="button" className="icon-btn" onClick={() => setPendingRestore(null)} aria-label="Close"><X size={14}/></button>
          </div>
          <p className="modal-desc">Restoring this backup will replace your current customers and transactions.</p>
          <div className="modal-summary">
            <div><span>Backup</span><b>{pendingRestore.label}</b></div>
            <div><span>Created</span><b>{new Date(pendingRestore.createdAt).toLocaleString("en-IN")}</b></div>
            <div><span>Records</span><b>{pendingRestore.data.customers.length} customers, {pendingRestore.data.transactions.length} transactions</b></div>
          </div>
          <div className="modal-actions">
            <button type="button" className="secondary-btn" onClick={() => setPendingRestore(null)}>Cancel</button>
            <button type="button" className="primary-btn" onClick={confirmRestoreBackup}>Confirm Restore</button>
          </div>
        </div>
      </div>
    )}

    {showResetConfirm && (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Confirm reset all data">
        <div className="modal-card">
          <div className="modal-head">
            <h3><AlertTriangle size={16} color="#c93b3b"/> Reset All Data?</h3>
            <button type="button" className="icon-btn" onClick={() => setShowResetConfirm(false)} aria-label="Close"><X size={14}/></button>
          </div>
          <p className="modal-desc">This will permanently delete all customers and transactions. This action cannot be undone unless you have a JSON backup.</p>
          <form onSubmit={handleConfirmResetAllData}>
            {securityConfig.pinEnabled && (
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={resetPinInput}
                onChange={e => { setResetPinInput(e.target.value.replace(/\D/g, "")); setResetPinError(""); }}
                placeholder="Enter PIN to confirm reset"
                aria-label="Enter PIN to confirm reset"
                className="modal-input"
              />
            )}
            {resetPinError && <p className="lock-error">{resetPinError}</p>}
            <div className="modal-actions">
              <button type="button" className="secondary-btn" onClick={() => setShowResetConfirm(false)}>Cancel</button>
              <button type="submit" className="danger-btn">Reset Everything</button>
            </div>
          </form>
        </div>
      </div>
    )}

    {pendingWhatsAppApproval && (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Approve WhatsApp Reminder">
        <div className="modal-card">
          <div className="modal-head">
            <h3><ExternalLink size={16}/> Approve WhatsApp Reminder</h3>
            <button type="button" className="icon-btn" onClick={() => setPendingWhatsAppApproval(null)} aria-label="Close"><X size={14}/></button>
          </div>
          <p className="modal-desc">
            Opening WhatsApp will prefill this message. You must manually press <strong>Send</strong> in WhatsApp. Dukaan Dost records this as &ldquo;WhatsApp opened&rdquo;, not delivered.
          </p>
          <div className="modal-summary">
            <div><span>Customer</span><b>{pendingWhatsAppApproval.customer.name}</b></div>
            <div><span>Phone</span><b>+{pendingWhatsAppApproval.phone}</b></div>
            <div><span>Pending Amount</span><b>{money(pendingWhatsAppApproval.customer.balance)}</b></div>
          </div>
          <pre className="approval-preview">{pendingWhatsAppApproval.message}</pre>
          <div className="modal-actions">
            <button type="button" className="secondary-btn" onClick={() => setPendingWhatsAppApproval(null)}>Cancel</button>
            <button type="button" className="primary-btn" onClick={confirmOpenWhatsApp}>Open WhatsApp</button>
          </div>
        </div>
      </div>
    )}

    {showPrivacyModal && (
      <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Privacy Policy">
        <div className="modal-card modal-wide">
          <div className="modal-head">
            <h3><FileText size={16}/> Privacy Policy</h3>
            <button type="button" className="icon-btn" onClick={() => setShowPrivacyModal(false)} aria-label="Close"><X size={14}/></button>
          </div>
          <div className="privacy-body">
            <p><strong>1. Data Stored:</strong> Dukaan Dost stores only the shop ledger data you enter: customer names, optional phone numbers, transaction amounts, types (Udhar/Jama), notes, timestamps, and voice/security preferences.</p>
            <p><strong>2. Where Data Is Stored:</strong> All ledger data and automatic local backups are stored in your browser's <code>localStorage</code> on your device. Browser <code>localStorage</code> is not encrypted and can be cleared or accessed by anyone with access to your browser profile or device.</p>
            <p><strong>3. External Services &amp; Voice Recognition:</strong> Dukaan Dost does not transmit your customer ledger to any Dukaan Dost server. Voice recognition uses your browser's Web Speech API, which may send audio to your browser or operating-system speech service provider under their own privacy terms. If you enable External AI mode, only minimal aggregated business totals and first names (never phone numbers or full records) are sent to the configured AI provider. When you approve opening WhatsApp, the prepared reminder message is shared with WhatsApp via click-to-chat.</p>
            <p><strong>4. Export, Backup &amp; Deletion:</strong> You can export your data as CSV or JSON, restore from a JSON backup, or permanently reset all data at any time from Security &amp; Privacy.</p>
            <p><strong>5. User Responsibility:</strong> You are responsible for keeping your device secure, remembering your PIN, and saving JSON backups off-device if needed.</p>
          </div>
          <div className="modal-actions">
            <button type="button" className="primary-btn" onClick={() => setShowPrivacyModal(false)}>Close</button>
          </div>
        </div>
      </div>
    )}
  </div>;
}
