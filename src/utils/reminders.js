import { sanitizeText } from "./security.js";

export const REMINDER_HISTORY_KEY = "dukaan-dost-reminders-v1";
export const DEFAULT_COOLDOWN_HOURS = 24;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Normalize an Indian phone number to 91XXXXXXXXXX format.
 * Returns { ok, phone, error }.
 */
export function normalizeIndianPhone(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (!digits) {
    return { ok: false, phone: "", error: "Add a mobile number to continue to WhatsApp." };
  }
  let local = digits;
  if (digits.length === 12 && digits.startsWith("91")) {
    local = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith("0")) {
    local = digits.slice(1);
  }
  if (!/^[6-9]\d{9}$/.test(local)) {
    return { ok: false, phone: "", error: "Please enter a valid 10-digit Indian mobile number." };
  }
  return { ok: true, phone: `91${local}`, error: "" };
}

/**
 * Return a masked display string for a customer's phone number, or "No phone".
 */
export function maskPhoneNumber(rawPhone) {
  const digits = String(rawPhone || "").replace(/\D/g, "");
  if (digits.length < 4) return "No phone";
  return `••••• ${digits.slice(-4)}`;
}

/**
 * Build an official WhatsApp click-to-chat URL.
 */
export function buildWhatsAppUrl(rawPhone, message) {
  const check = normalizeIndianPhone(rawPhone);
  if (!check.ok) {
    return { ok: false, url: "", error: check.error };
  }
  const cleanMsg = sanitizeText(String(message || ""), 1000);
  if (!cleanMsg) {
    return { ok: false, url: "", error: "Reminder message cannot be empty." };
  }
  const url = `https://wa.me/${check.phone}?text=${encodeURIComponent(message.trim())}`;
  return { ok: true, url, phone: check.phone };
}

function formatINR(amount) {
  return `₹${Math.round(Number(amount || 0)).toLocaleString("en-IN")}`;
}

/**
 * Generate a personalized, polite payment reminder message in Gujarati, Hindi, or English.
 */
export function generateReminderMessage({
  customerName,
  amount,
  lang = "en-IN",
  tone = "polite"
}) {
  const name = sanitizeText(String(customerName || "Customer"), 80) || "Customer";
  const formattedAmount = formatINR(amount);

  if (lang === "gu-IN") {
    if (tone === "formal") {
      return `નમસ્તે ${name},\nઆપની જાણ માટે કે આપના ખાતામાં ${formattedAmount} બાકી છે.\nકૃપા કરીને અનુકૂળ સમયે ચુકવણી કરવા વિનંતી છે.\nઆભાર!\n- Dukaan Dost`;
    }
    if (tone === "friendly") {
      return `નમસ્તે ${name}ભાઈ,\nતમારા ખાતામાં ${formattedAmount} બાકી છે. જ્યારે અનુકૂળ હોય ત્યારે ચુકવણી કરી આપશો.\nતમારા સહકાર બદલ આભાર!\n- Dukaan Dost`;
    }
    return `નમસ્તે ${name}ભાઈ,\nતમારા ખાતામાં ${formattedAmount} બાકી છે.\nકૃપા કરીને અનુકૂળ સમયે ચુકવણી કરી આપશો.\nતમારા સહકાર બદલ આભાર!\n- Dukaan Dost`;
  }

  if (lang === "hi-IN") {
    if (tone === "formal") {
      return `नमस्ते ${name} जी,\nआपको सूचित किया जाता है कि आपके खाते में ${formattedAmount} का भुगतान शेष है।\nकृपया सुविधानुसार भुगतान करें।\nधन्यवाद!\n- Dukaan Dost`;
    }
    if (tone === "friendly") {
      return `नमस्ते ${name} जी,\nआपके खाते में ${formattedAmount} बाकी हैं। जब सुविधा हो तब भुगतान कर दें।\nआपके सहयोग के लिए धन्यवाद!\n- Dukaan Dost`;
    }
    return `नमस्ते ${name} जी,\nआपके खाते में ${formattedAmount} का भुगतान बाकी है।\nकृपया सुविधानुसार भुगतान कर दें।\nआपके सहयोग के लिए धन्यवाद!\n- Dukaan Dost`;
  }

  if (tone === "formal") {
    return `Dear ${name},\nThis is a reminder that ${formattedAmount} is currently pending in your account.\nKindly arrange the payment at your earliest convenience.\nThank you!\n- Dukaan Dost`;
  }
  if (tone === "friendly") {
    return `Hi ${name} ji,\nJust a friendly reminder that ${formattedAmount} is pending in your account.\nPlease pay whenever convenient. Thank you for your support!\n- Dukaan Dost`;
  }
  return `Hello ${name} ji,\nThis is a gentle reminder that ${formattedAmount} is pending in your account.\nWhenever convenient, please make the payment.\nThank you for your support!\n- Dukaan Dost`;
}

/**
 * Compute pending customers with days since last payment from actual ledger records.
 */
export function getPendingReminderCandidates(data, now = new Date()) {
  const customers = Array.isArray(data?.customers) ? data.customers : [];
  const transactions = Array.isArray(data?.transactions) ? data.transactions : [];
  const nowMs = now.getTime();

  return customers
    .filter(c => Number(c.balance || 0) > 0)
    .map(c => {
      const custTx = transactions
        .filter(t => t.customerId === c.id)
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
      const lastPayment = custTx.find(t => t.type === "payment") || null;
      const oldestCredit = custTx.filter(t => t.type === "credit").pop() || null;
      const refDate = lastPayment?.date || oldestCredit?.date || null;
      const daysSinceLastPayment = refDate
        ? Math.max(0, Math.floor((nowMs - new Date(refDate).getTime()) / DAY_MS))
        : null;

      return {
        ...c,
        lastPaymentDate: lastPayment?.date || null,
        daysSinceLastPayment
      };
    })
    .sort((a, b) => Number(b.balance || 0) - Number(a.balance || 0));
}

export function loadReminderHistory(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(REMINDER_HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveReminderHistory(history, storage = globalThis.localStorage) {
  try {
    const list = Array.isArray(history) ? history.slice(0, 100) : [];
    storage?.setItem(REMINDER_HISTORY_KEY, JSON.stringify(list));
    return list;
  } catch {
    return [];
  }
}

export function createReminderRecord({
  customerId,
  customerName,
  amount,
  message,
  lang,
  channel = "whatsapp",
  status = "Draft"
}) {
  const id = globalThis.crypto?.randomUUID
    ? `rem_${globalThis.crypto.randomUUID()}`
    : `rem_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    customerId,
    customerName: sanitizeText(String(customerName || ""), 80),
    amount: Number(amount || 0),
    message: String(message || "").trim(),
    lang: lang || "en-IN",
    createdAt: new Date().toISOString(),
    channel,
    status
  };
}

/**
 * Check if a reminder was recently opened/copied for the same customer within cooldownHours.
 */
export function isReminderInCooldown(history, customerId, cooldownHours = DEFAULT_COOLDOWN_HOURS, now = new Date()) {
  if (!Array.isArray(history) || !customerId || cooldownHours <= 0) return false;
  const cutoff = now.getTime() - cooldownHours * 60 * 60 * 1000;
  return history.some(
    r =>
      r.customerId === customerId &&
      (r.status === "WhatsApp opened" || r.status === "Message copied" || r.status === "Sent") &&
      new Date(r.createdAt).getTime() >= cutoff
  );
}
