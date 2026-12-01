const gujMap = {
  "અ":"a","આ":"aa","ઇ":"i","ઈ":"ee","ઉ":"u","ઊ":"oo","ઋ":"ru","એ":"e","ઐ":"ai","ઓ":"o","ઔ":"au",
  "ક":"k","ખ":"kh","ગ":"g","ઘ":"gh","ઙ":"ng","ચ":"ch","છ":"chh","જ":"j","ઝ":"z","ઞ":"ny",
  "ટ":"t","ઠ":"th","ડ":"d","ઢ":"dh","ણ":"n","ત":"t","થ":"th","દ":"d","ધ":"dh","ન":"n",
  "પ":"p","ફ":"f","બ":"b","ભ":"bh","મ":"m","ય":"y","ર":"r","લ":"l","વ":"v","શ":"sh","ષ":"sh","સ":"s","હ":"h",
  "ા":"a","િ":"i","ી":"ee","ુ":"u","ૂ":"oo","ૃ":"ru","ે":"e","ૈ":"ai","ો":"o","ૌ":"au","ં":"n","ઁ":"n"
};

const devMap = {
  "अ":"a","आ":"aa","इ":"i","ई":"ee","उ":"u","ऊ":"oo","ऋ":"ru","ए":"e","ऐ":"ai","ओ":"o","औ":"au",
  "क":"k","ख":"kh","ग":"g","घ":"gh","ङ":"ng","च":"ch","छ":"chh","ज":"j","झ":"z","ञ":"ny",
  "ट":"t","ठ":"th","ड":"d","ढ":"dh","ण":"n","त":"t","थ":"th","द":"d","ध":"dh","न":"n",
  "प":"p","फ":"f","ब":"b","भ":"bh","म":"m","य":"y","र":"r","ल":"l","व":"v","श":"sh","ष":"sh","स":"s","ह":"h",
  "ा":"a","ि":"i","ी":"ee","ु":"u","ू":"oo","ृ":"ru","े":"e","ै":"ai","ो":"o","ौ":"au","ं":"n","ँ":"n"
};

export function transliterateIndic(text) {
  if (!text) return "";
  let res = "";
  for (const ch of text) {
    if (gujMap[ch]) res += gujMap[ch];
    else if (devMap[ch]) res += devMap[ch];
    else if (ch === "્" || ch === "्") {}
    else res += ch;
  }
  return res.toLowerCase();
}

export function consonantSkeleton(str) {
  return (str || "").toLowerCase().replace(/[^a-z]/g, "").replace(/[aeiouy]/g, "");
}

export function convertIndicDigits(str) {
  if (!str) return "";
  return str
    .replace(/[૦-૯]/g, d => String(d.charCodeAt(0) - 0x0AE6))
    .replace(/[०-९]/g, d => String(d.charCodeAt(0) - 0x0966));
}

export function normalize(s) {
  const converted = convertIndicDigits(s || "");
  return converted.toLowerCase().replace(/[₹,]/g, " ").replace(/\s+/g, " ").trim();
}

const NUMBER_WORDS = {
  // Multi-word values first
  "one thousand": 1000, "two thousand": 2000, "five thousand": 5000,
  "five hundred": 500, "two hundred": 200, "three hundred": 300, "four hundred": 400, "one hundred": 100,
  "fivehundred": 500, "twohundred": 200,
  // Hindi number words
  "एक हज़ार": 1000, "एक हजार": 1000, "दो हज़ार": 2000, "दो हजार": 2000, "पाँच हज़ार": 5000, "पांच हजार": 5000,
  "पाँच सौ": 500, "पांच सौ": 500, "चार सौ": 400, "तीन सौ": 300, "दो सौ": 200, "एक सौ": 100,
  "हज़ार": 1000, "हजार": 1000, "सौ": 100, "पचास": 50, "बीस": 20, "दस": 10, "पांच": 5, "पाँच": 5,
  // Gujarati number words
  "એક હજાર": 1000, "બે હજાર": 2000, "પાંચ હજાર": 5000,
  "પાંચ સો": 500, "પાંચસો": 500, "ચાર સો": 400, "ચારસો": 400, "ત્રણ સો": 300, "ત્રણસો": 300,
  "બે સો": 200, "બસ્સો": 200, "એક સો": 100,
  "હજાર": 1000, "સો": 100, "પચાસ": 50, "વીસ": 20, "દસ": 10, "પાંચ": 5,
  // Transliterated / Hinglish / Gujlish
  "panch sau": 500, "paanch sau": 500, "panchso": 500, "paanchso": 500,
  "teen sau": 300, "do sau": 200, "basso": 200, "ek sau": 100, "sau": 100, "so": 100,
  "ek hajar": 1000, "ek hazar": 1000, "hajar": 1000, "hazar": 1000, "hajaar": 1000,
  // Single English words
  "thousand": 1000, "hundred": 100, "fifty": 50, "twenty": 20, "ten": 10, "five": 5
};

export function parseAmount(text) {
  if (!text) return null;
  const s = normalize(text);
  
  // 1. Look for numeric digits (ASCII, after normalization of Indic digits)
  const m = s.match(/(?:(?:₹\s*)|(?:\b))(\d+(?:\.\d+)?)\s*(?:rupees?|rs\.?|rup(?:ee|iya|iye)?|રૂપિયા|રૂપીયા|રુપિયા|रुपये|रुपया|रुपए)?/i);
  if (m) {
    const val = Number(m[1]);
    if (!isNaN(val) && val > 0) return val;
  }
  
  // 2. Check for number words
  for (const [k, v] of Object.entries(NUMBER_WORDS)) {
    if (s.includes(k)) return v;
  }
  return null;
}

export const ACTION_WORDS = new Set([
  // Common action verbs and keywords
  "udhaar", "udhar", "aapo", "aapya", "aapyu", "credit", "paid", "jama", "give", "add", "payment", "received", "balance",
  "baki", "baaki", "ketlu", "chhe", "outstanding", "what", "is", "rupees", "rupee", "rupiya", "rs", "undo", "reverse", "cancel", "how",
  "much", "owe", "for", "to", "customer", "please", "my", "last", "transaction", "record",
  "today", "yesterday", "account", "money", "shop", "dukaan", "dost", "new", "me", "do",
  "aapiya", "de", "diya", "de do", "de diya", "ne", "nu", "ko", "ka", "ki", "e",
  // Gujarati action keywords
  "ઉધાર", "આપો", "આપ્યા", "આપ્યું", "જમા", "ચૂકવ", "ચૂકવી", "ચૂકવ્યા", "બાકી", "કેટલું", "છે", "રૂપિયા", "રૂપીયા",
  "રુપિયા", "રદ", "છેલ્લી", "ખાતું", "ગ્રાહક", "ને", "નું", "નુ", "ના", "કા",
  // Hindi action keywords
  "उधार", "दो", "दीजिए", "जमा", "भुगतान", "दिया", "दिए", "वापस", "दे", "बाकी", "कितना", "कितने", "है",
  "रुपये", "रुपया", "रुपए", "रद्द", "खाता", "ग्राहक", "को", "का", "की", "के"
]);

export const KNOWN_ALIASES = {
  "ramesh": ["ramesh", "રમેશ", "रमेश"],
  "mohan": ["mohan", "મોહન", "मोहन"],
  "priya": ["priya", "પ્રિયા", "प्रिया"],
  "mahesh": ["mahesh", "મહેશ", "महेश"],
  "suresh": ["suresh", "સુરેશ", "सुरेश"],
  "aryan": ["aryan", "આર્યન", "आर्यन"]
};

export function matchExistingCustomer(raw, customers) {
  if (!customers || !customers.length || !raw) return null;
  const rawLower = raw.toLowerCase().trim();
  const rawTranslit = transliterateIndic(raw);
  const rawTranslitWords = rawTranslit.split(/[\s,.\-!?:;]+/).filter(Boolean);

  for (const c of customers) {
    const cName = (c.name || "").trim();
    if (!cName) continue;
    const cLower = cName.toLowerCase();
    const cTranslit = transliterateIndic(cLower);
    const cSkel = consonantSkeleton(cTranslit || cLower);

    // 1. Direct whole word match in raw
    const regex = new RegExp("(?:^|[^\\p{L}\\p{N}])" + cLower.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&") + "(?:$|[^\\p{L}\\p{N}])", "iu");
    if (regex.test(raw)) return c;

    // 2. Known alias match (e.g. Ramesh -> રમેશ / रमेश)
    const aliases = KNOWN_ALIASES[cLower] || [cLower];
    for (const a of aliases) {
      if (rawLower.includes(a.toLowerCase())) return c;
    }

    // 3. Phonetic / skeleton match for Indic words in raw
    if (cSkel.length >= 2) {
      for (const tw of rawTranslitWords) {
        if (consonantSkeleton(tw) === cSkel) return c;
      }
    }
  }
  return null;
}

export function parseIntent(raw, existingCustomers = []) {
  const s = normalize(raw);
  const amount = parseAmount(raw);
  const isGreeting = /^(?:hello|hi|hey|namaste|kem\s*chho|નમસ્તે|કેમ\s*છો|नमस्ते|प्रणाम)[\s!.?]*$/i.test(s);
  if (isGreeting) return { kind: "greeting" };

  if (/(who owes me the most|highest outstanding|highest udhaar|સૌથી વધારે ઉધાર|સૌથી વધુ ઉધાર|सबसे ज्यादा उधार|किसका उधार सबसे ज्यादा)/i.test(s)) {
    return { kind: "report", reportType: "highest_debtor" };
  }
  if (/(collect this week|weekly payment|this week.*payment|આ અઠવાડિયે.*મળ્યા|इस हफ्ते.*मिले)/i.test(s)) {
    return { kind: "report", reportType: "weekly_payments" };
  }
  if (/(today'?s? (?:business )?report|aajno hisab|aaj ka hisab|આજનો હિસાબ|આજનો રિપોર્ટ|आज का हिसाब|आज की रिपोर्ट)/i.test(s)) {
    return { kind: "report", reportType: "today_report" };
  }
  if (/(show customers who owe|customers.*owe me|જે ગ્રાહકોના પૈસા બાકી|जिन ग्राहकों का पैसा बाकी)/i.test(s)) {
    return { kind: "reminder_list" };
  }
  if (/(payment reminder|whatsapp reminder|પેમેન્ટ રિમાઇન્ડર|રિમાઇન્ડર બનાવો|पेमेंट रिमाइंडर|रिमाइंडर बनाओ)/i.test(s)) {
    const matched = matchExistingCustomer(raw, existingCustomers);
    return { kind: "reminder_prepare", name: matched ? matched.name : null, customer: matched || null };
  }

  const hasCreditKeyword = /(udhaar|udhar|ઉધાર|उधार|credit)/i.test(s);
  const isPayment =
    /(paid|payment|jama|જમા|ચૂકવ|ચૂકવી|ચૂકવ્યા|दे\s*दिया|वापस\s*दिए|वापस\s*दिया|जमा|भुगतान|received)/i.test(s) ||
    (!hasCreditKeyword && /(?:^|\s)(?:aapya|આપ્યા)(?=$|[\s,.!?])/i.test(s));
  const isBalance = /(how much|balance|outstanding|ketlu|baki|baaki|બાકી|કેટલું|कितना|बाकी|कितने|owe)/i.test(s);
  const isUndo = /(undo|reverse|cancel last|છેલ્લી.*રદ|રદ\s*કરો|रद्द)/i.test(s) || (!amount && /(?:વાપસ|वापस)/i.test(s));
  if (isUndo) return { kind: "undo" };

  // Strip English possessive 's for cleaner name extraction (e.g., "Ramesh's" -> "Ramesh")
  const cleanedRaw = (raw || "").replace(/['’]s\b/gi, "");

  // 1. Search existing customers in the transcript FIRST
  const existing = matchExistingCustomer(cleanedRaw, existingCustomers);
  let name = existing ? existing.name : null;

  // 2. Extract new customer name if no existing customer matched
  if (!name) {
    // Pattern A: Name BEFORE Indian postposition (ne, e, nu, ko, ka) — supports space or agglutinated Gujarati suffixes
    const postMatch = cleanedRaw.match(/(?:^|[\s,])([\p{L}]{2,}?)(?:\s+(?:ne|e|nu|ko|ka|કી|की|को|का)|(?:ને|નું|નુ|ની|ના|ે))(?=$|[\s,?.!])/iu);
    if (postMatch) {
      const candidate = postMatch[1].trim();
      if (!ACTION_WORDS.has(candidate.toLowerCase())) {
        name = candidate;
      }
    }
  }

  if (!name) {
    // Pattern B: Name AFTER English preposition (for, to, from, customer)
    const prepMatch = cleanedRaw.match(/(?:for|to|from|customer)\s+([\p{L}]{2,})(?=$|[\s,?.!])/iu);
    if (prepMatch) {
      const candidate = prepMatch[1].trim();
      if (!ACTION_WORDS.has(candidate.toLowerCase())) {
        name = candidate;
      }
    }
  }

  if (!name) {
    // Pattern C: Give/credit/pay <Name> <Amount>
    const verbMatch = cleanedRaw.match(/(?:give|credit|pay)\s+([\p{L}]{2,})\s+/iu);
    if (verbMatch) {
      const candidate = verbMatch[1].trim();
      if (!ACTION_WORDS.has(candidate.toLowerCase())) {
        name = candidate;
      }
    }
  }

  if (!name) {
    // Pattern D: Capitalized word at start of utterance that is not an action word
    const startMatch = cleanedRaw.match(/^([A-Z][a-z]{1,})\b/);
    if (startMatch) {
      const candidate = startMatch[1].trim();
      if (!ACTION_WORDS.has(candidate.toLowerCase())) {
        name = candidate;
      }
    }
  }

  // Format extracted name (capitalize Latin if applicable)
  if (name && /^[a-z]+$/i.test(name)) {
    name = name.charAt(0).toUpperCase() + name.slice(1).toLowerCase();
  }

  if (isBalance) return { kind: "balance", name };
  if (amount && name) return { kind: isPayment ? "payment" : "credit", name, amount };
  if (amount) return { kind: isPayment ? "payment" : "credit", name: null, amount };
  if (name) return { kind: isPayment ? "payment" : "credit", name, amount: null };
  return { kind: "unknown" };
}

export function safeId(prefix = "id") {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    try {
      return crypto.randomUUID();
    } catch {}
  }
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}
