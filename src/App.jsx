import React, { useEffect, useMemo, useRef, useState } from "react";
import { Mic, MicOff, Volume2, VolumeX, Wallet, Users, Clock3, Check, X, RotateCcw, Plus, Search, Sparkles, ShieldCheck, ArrowUpRight, CircleHelp, Store, Trash2, Pencil, ArrowDownLeft, ChevronRight, SlidersHorizontal, Download, BarChart3 } from "lucide-react";
import { parseIntent, matchExistingCustomer } from "./utils/parser.js";
import {
  addCustomerToLedger,
  renameCustomerInLedger,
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

  const recognitionRef = useRef(null);
  const isSubmittingRef = useRef(false);
  const dataRef = useRef(data);
  const handleCommandRef = useRef(null);
  const voiceSettingsRef = useRef(voiceSettings);
  const availableVoicesRef = useRef(availableVoices);
  const lastSpokenRef = useRef({ text: "", time: 0 });

  const listening = micState === "listening";

  useEffect(() => {
    dataRef.current = data;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }, [data]);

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
    if (!confirm(`Delete ${tx.type === "payment" ? "payment" : "credit"} of ${money(tx.amount)} for ${tx.customerName}?`)) return;
    const result = deleteTransactionFromLedger(dataRef.current, tx.id);
    if (!result.ok) {
      setNotice(result.error);
      return;
    }
    setData(result.data);
    if (lastAction?.transaction?.id === tx.id) setLastAction(null);
    setNotice(`Transaction deleted and ${tx.customerName}'s balance updated.`);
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

  return <div className="app-shell">
    <header className="topbar">
      <div className="brand"><div className="brand-mark"><Store size={21}/></div><div><b>Dukaan Dost</b><span>Your shop, your voice</span></div></div>
      <div className="top-actions"><span className="privacy"><ShieldCheck size={14}/> Saved on this device</span><select value={lang} onChange={e=>setVoiceSettings(s=>({...s, lang: e.target.value, voiceURI: ""}))} aria-label="Voice language"><option value="gu-IN">ગુજરાતી</option><option value="hi-IN">हिन्दी</option><option value="en-IN">English</option></select></div>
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
      <footer>
        <div className="footer-bar">
          <span>© 2026 Dukaan Dost. All Rights Reserved.</span>
          <div className="footer-actions">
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
  </div>;
}
