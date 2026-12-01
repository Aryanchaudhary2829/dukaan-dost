import {
  analyzeBusinessData,
  answerBusinessQueryLocally,
  buildSafeAIContext,
  sanitizeAIResponse
} from "./aiAssistant.js";

export const AI_PREFS_STORAGE_KEY = "dukaan-dost-ai-prefs-v1";

export function loadAIPrefs(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(AI_PREFS_STORAGE_KEY);
    if (!raw) return { localOnlyMode: true, aiConsentGranted: false };
    const parsed = JSON.parse(raw);
    return {
      localOnlyMode: parsed.localOnlyMode !== false,
      aiConsentGranted: Boolean(parsed.aiConsentGranted)
    };
  } catch {
    return { localOnlyMode: true, aiConsentGranted: false };
  }
}

export function saveAIPrefs(prefs, storage = globalThis.localStorage) {
  try {
    const safe = {
      localOnlyMode: prefs?.localOnlyMode !== false,
      aiConsentGranted: Boolean(prefs?.aiConsentGranted)
    };
    storage?.setItem(AI_PREFS_STORAGE_KEY, JSON.stringify(safe));
    return safe;
  } catch {
    return { localOnlyMode: true, aiConsentGranted: false };
  }
}

/**
 * Ask the business assistant.
 * Always computes deterministic local facts first; optionally enriches with external AI
 * via `/api/ai-assistant` only when localOnlyMode is false and user consent is granted.
 */
export async function askBusinessAssistant({
  question,
  data,
  lang = "en-IN",
  localOnlyMode = true,
  aiConsentGranted = false,
  fetchImpl = globalThis.fetch
}) {
  const localResult = answerBusinessQueryLocally(question, data, lang);

  if (localOnlyMode || !aiConsentGranted || typeof fetchImpl !== "function") {
    return {
      ...localResult,
      aiUsed: false,
      fallbackReason: localOnlyMode
        ? "Local-only mode is active."
        : !aiConsentGranted
          ? "External AI consent not granted."
          : "Network fetch unavailable."
    };
  }

  try {
    const analysis = analyzeBusinessData(data);
    const context = buildSafeAIContext(analysis);
    const res = await fetchImpl("/api/ai-assistant", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question: String(question || "").slice(0, 300),
        lang: localResult.lang,
        context,
        localAnswer: localResult.answer
      })
    });

    if (!res.ok) {
      return {
        ...localResult,
        aiUsed: false,
        fallbackReason: "Advanced AI is currently unavailable; showing local ledger analysis."
      };
    }

    const json = await res.json();
    const cleaned = sanitizeAIResponse(json?.answer || "");
    if (!cleaned) {
      return {
        ...localResult,
        aiUsed: false,
        fallbackReason: "Advanced AI returned an empty response; showing local ledger analysis."
      };
    }

    return {
      ...localResult,
      answer: cleaned,
      source: "ai",
      aiUsed: true
    };
  } catch {
    return {
      ...localResult,
      aiUsed: false,
      fallbackReason: "Advanced AI is unavailable; showing local ledger analysis."
    };
  }
}
