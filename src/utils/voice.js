export const VOICE_STORAGE_KEY = "dukaan-dost-voice-v1";

export const DEFAULT_VOICE_SETTINGS = {
  enabled: true,
  lang: "gu-IN",
  voiceURI: "",
  rate: 0.95
};

const FEMALE_NAME_HINTS = [
  "dhwani", "swara", "neerja", "kalpana", "heera", "lekha", "veena", "kanya",
  "aditi", "raveena", "priya", "shruti", "ananya", "aria", "jenny", "samantha",
  "karen", "moira", "tessa", "zira", "female", "woman", "girl"
];

const MALE_NAME_HINTS = [
  "niranjan", "madhur", "prabhat", "hemant", "rishi", "ravi", "david", "mark",
  "george", "daniel", "male", "man"
];

export function loadVoiceSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(VOICE_STORAGE_KEY));
    if (saved && typeof saved === "object") {
      return {
        enabled: saved.enabled !== undefined ? Boolean(saved.enabled) : true,
        lang: ["gu-IN", "hi-IN", "en-IN"].includes(saved.lang) ? saved.lang : "gu-IN",
        voiceURI: typeof saved.voiceURI === "string" ? saved.voiceURI : "",
        rate: Number(saved.rate) >= 0.7 && Number(saved.rate) <= 1.3 ? Number(saved.rate) : 0.95
      };
    }
  } catch {}
  return { ...DEFAULT_VOICE_SETTINGS };
}

export function saveVoiceSettings(settings) {
  try {
    localStorage.setItem(VOICE_STORAGE_KEY, JSON.stringify(settings));
  } catch {}
}

export function isLikelyFemaleVoice(voice) {
  if (!voice?.name) return false;
  const lower = voice.name.toLowerCase();
  if (MALE_NAME_HINTS.some(hint => new RegExp(`\\b${hint}\\b`, "i").test(lower))) {
    return false;
  }
  return FEMALE_NAME_HINTS.some(hint => lower.includes(hint));
}

export function getCompatibleVoices(voices = [], lang = "gu-IN") {
  if (!Array.isArray(voices) || !voices.length) return [];
  const target = lang.toLowerCase();
  const prefix = target.split("-")[0];

  const exact = voices.filter(v => (v.lang || "").toLowerCase() === target);
  if (exact.length) return exact;

  const byPrefix = voices.filter(v => (v.lang || "").toLowerCase().startsWith(prefix));
  if (byPrefix.length) return byPrefix;

  // For Indian English / Gujarati / Hindi, also allow en-IN or general en if no native voice is installed
  if (prefix !== "en") {
    const enIn = voices.filter(v => (v.lang || "").toLowerCase() === "en-in");
    if (enIn.length) return enIn;
  }
  return voices.filter(v => (v.lang || "").toLowerCase().startsWith("en"));
}

export function selectBestVoice(voices = [], lang = "gu-IN", preferredVoiceURI = "") {
  if (!Array.isArray(voices) || !voices.length) {
    return { voice: null, isFemale: false };
  }

  if (preferredVoiceURI) {
    const manual = voices.find(v => v.voiceURI === preferredVoiceURI || v.name === preferredVoiceURI);
    if (manual) {
      return { voice: manual, isFemale: isLikelyFemaleVoice(manual) };
    }
  }

  const target = lang.toLowerCase();
  const prefix = target.split("-")[0];

  const scored = voices.map(v => {
    const vLang = (v.lang || "").toLowerCase();
    const vName = (v.name || "").toLowerCase();
    let score = 0;

    if (vLang === target) score += 100;
    else if (vLang.startsWith(prefix)) score += 60;
    else if (vLang === "en-in") score += 20;
    else if (vLang.startsWith("en")) score += 10;

    const female = isLikelyFemaleVoice(v);
    if (female) score += 50;
    if (MALE_NAME_HINTS.some(hint => new RegExp(`\\b${hint}\\b`, "i").test(vName))) {
      score -= 30;
    }

    // Prefer natural / online voices when available
    if (vName.includes("natural") || vName.includes("online") || vName.includes("google")) {
      score += 15;
    }

    return { voice: v, score, isFemale: female };
  });

  scored.sort((a, b) => b.score - a.score);
  const best = scored[0];
  return best ? { voice: best.voice, isFemale: best.isFemale } : { voice: null, isFemale: false };
}

export function formatAssistantReply(event, lang = "gu-IN", payload = {}) {
  const { name = "", amount = 0, balance = 0, credit = 0, payments = 0, count = 0 } = payload;

  const replies = {
    "gu-IN": {
      greeting: "હા, બોલો! હું તમારી મદદ માટે અહીં છું.",
      credit_confirmed: `બરાબર! ${name}નું ${amount} રૂપિયાનું ઉધાર નોંધાઈ ગયું છે.`,
      payment_confirmed: `બરાબર! ${name} તરફથી ${amount} રૂપિયા જમા નોંધાઈ ગયા છે.`,
      balance_inquiry: `${name} પાસે હાલમાં ${balance} રૂપિયા બાકી છે.`,
      review_prompt: `કૃપા કરીને ${name} માટે ${amount} રૂપિયાની વિગત તપાસીને કન્ફર્મ કરો.`,
      missing_details: "કૃપા કરીને ગ્રાહકનું નામ અને રકમ પૂર્ણ કરો.",
      unclear: "માફ કરશો, મને બરાબર સમજાયું નહીં. કૃપા કરીને ફરીથી બોલો.",
      undone: "છેલ્લો વ્યવહાર રદ કરવામાં આવ્યો છે.",
      test_voice: "નમસ્તે! હું દુકાન દોસ્ત છું. તમારા દુકાનના હિસાબમાં મદદ કરવા હું તૈયાર છું.",
      today_report: `આજનો હિસાબ: ${count} વ્યવહારમાં ${credit} રૂપિયા ઉધાર અને ${payments} રૂપિયા જમા થયા છે.`,
      weekly_payments: `આ અઠવાડિયે ગ્રાહકો પાસેથી કુલ ${payments} રૂપિયા જમા મળ્યા છે.`,
      highest_debtor: `સૌથી વધારે ઉધાર ${name} પાસે છે: ${balance} રૂપિયા.`,
      no_pending_balances: "હાલમાં કોઈ ગ્રાહક પાસે ઉધાર બાકી નથી."
    },
    "hi-IN": {
      greeting: "जी, बताइए! मैं आपकी मदद के लिए तैयार हूँ।",
      credit_confirmed: `बिल्कुल! ${name} के ${amount} रुपये उधार दर्ज कर दिए हैं।`,
      payment_confirmed: `बिल्कुल! ${name} से ${amount} रुपये जमा दर्ज कर लिए हैं।`,
      balance_inquiry: `${name} के अभी ${balance} रुपये बाकी हैं।`,
      review_prompt: `कृपया ${name} के लिए ${amount} रुपये की जानकारी जांचकर कन्फर्म करें।`,
      missing_details: "कृपया ग्राहक का नाम और रकम पूरा करें।",
      unclear: "माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। कृपया फिर से बोलिए।",
      undone: "पिछला लेनदेन रद्द कर दिया गया है।",
      test_voice: "नमस्ते! मैं दुकान दोस्त हूँ। आपके दुकान के हिसाब में मदद करने के लिए तैयार हूँ।",
      today_report: `आज का हिसाब: ${count} लेनदेन में ${credit} रुपये उधार और ${payments} रुपये जमा हुए हैं।`,
      weekly_payments: `इस हफ्ते ग्राहकों से कुल ${payments} रुपये जमा मिले हैं।`,
      highest_debtor: `सबसे ज्यादा उधार ${name} का है: ${balance} रुपये।`,
      no_pending_balances: "अभी किसी भी ग्राहक का उधार बाकी नहीं है।"
    },
    "en-IN": {
      greeting: "Sure! How can I help you?",
      credit_confirmed: `Done! ₹${amount} credit has been recorded for ${name}.`,
      payment_confirmed: `Done! ₹${amount} payment has been recorded from ${name}.`,
      balance_inquiry: `${name} currently has ₹${balance} outstanding.`,
      review_prompt: `Please review ₹${amount} for ${name} and tap Confirm to save.`,
      missing_details: "Please complete the customer name and amount before saving.",
      unclear: "Sorry, I didn't catch that clearly. Please repeat your command.",
      undone: "The last transaction has been undone.",
      test_voice: "Namaste! I am Dukaan Dost, ready to help manage your shop ledger.",
      today_report: `Today's report: ${count} transactions, ₹${credit} credit given, and ₹${payments} collected.`,
      weekly_payments: `You collected ₹${payments} in payments over the last 7 days.`,
      highest_debtor: `${name} has the highest outstanding balance: ₹${balance}.`,
      no_pending_balances: "No customers currently have pending balances."
    }
  };

  const langPack = replies[lang] || replies["en-IN"];
  return langPack[event] || replies["en-IN"][event] || "";
}
