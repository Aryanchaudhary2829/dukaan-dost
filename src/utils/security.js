export const SCHEMA_VERSION = 1;
export const SECURITY_STORAGE_KEY = "dukaan-dost-security-v1";
export const BACKUP_STORAGE_KEY = "dukaan-dost-backups-v1";
export const MAX_BACKUPS = 5;

export const DEFAULT_SECURITY_CONFIG = {
  pinEnabled: false,
  pinHash: "",
  pinSalt: "",
  autoLockMinutes: 5
};

/**
 * Sanitize user-entered text by removing control characters and collapsing extra whitespace.
 */
export function sanitizeText(value, maxLength = 120) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001F\u007F]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

/**
 * Validate a 4 to 6 digit numeric PIN.
 */
export function isValidPin(pin) {
  return typeof pin === "string" && /^\d{4,6}$/.test(pin);
}

function bytesToHex(bytes) {
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Hash a PIN using Web Crypto API PBKDF2-SHA256 with a random 16-byte salt.
 */
export async function hashPin(pin, existingSaltHex = null) {
  if (!isValidPin(pin)) {
    throw new Error("PIN must be 4 to 6 digits.");
  }
  const cryptoApi = globalThis.crypto;
  if (!cryptoApi?.subtle) {
    throw new Error("Web Crypto API is unavailable in this environment.");
  }
  const saltBytes = existingSaltHex
    ? hexToBytes(existingSaltHex)
    : cryptoApi.getRandomValues(new Uint8Array(16));

  const encoder = new TextEncoder();
  const keyMaterial = await cryptoApi.subtle.importKey(
    "raw",
    encoder.encode(pin),
    { name: "PBKDF2" },
    false,
    ["deriveBits"]
  );
  const derivedBits = await cryptoApi.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt: saltBytes,
      iterations: 100000,
      hash: "SHA-256"
    },
    keyMaterial,
    256
  );

  return {
    salt: bytesToHex(saltBytes),
    hash: bytesToHex(new Uint8Array(derivedBits))
  };
}

/**
 * Verify a candidate PIN against stored salt and hash.
 */
export async function verifyPin(pin, securityConfig) {
  if (!securityConfig?.pinEnabled) return true;
  if (!isValidPin(pin) || !securityConfig.pinHash || !securityConfig.pinSalt) return false;
  try {
    const { hash } = await hashPin(pin, securityConfig.pinSalt);
    return constantTimeEqual(hash, securityConfig.pinHash);
  } catch {
    return false;
  }
}

export function loadSecurityConfig(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(SECURITY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SECURITY_CONFIG };
    const parsed = JSON.parse(raw);
    return {
      pinEnabled: Boolean(parsed.pinEnabled && parsed.pinHash && parsed.pinSalt),
      pinHash: typeof parsed.pinHash === "string" ? parsed.pinHash : "",
      pinSalt: typeof parsed.pinSalt === "string" ? parsed.pinSalt : "",
      autoLockMinutes: [1, 5, 15, 30, 0].includes(Number(parsed.autoLockMinutes))
        ? Number(parsed.autoLockMinutes)
        : 5
    };
  } catch {
    return { ...DEFAULT_SECURITY_CONFIG };
  }
}

export function saveSecurityConfig(config, storage = globalThis.localStorage) {
  try {
    const safe = {
      pinEnabled: Boolean(config?.pinEnabled && config?.pinHash && config?.pinSalt),
      pinHash: typeof config?.pinHash === "string" ? config.pinHash : "",
      pinSalt: typeof config?.pinSalt === "string" ? config.pinSalt : "",
      autoLockMinutes: Number.isFinite(Number(config?.autoLockMinutes)) ? Number(config.autoLockMinutes) : 5
    };
    storage?.setItem(SECURITY_STORAGE_KEY, JSON.stringify(safe));
    return safe;
  } catch {
    return { ...DEFAULT_SECURITY_CONFIG };
  }
}

/**
 * Validate ledger data structure.
 */
export function validateLedgerData(data) {
  if (!data || typeof data !== "object") {
    return { ok: false, error: "Ledger data must be an object." };
  }
  if (!Array.isArray(data.customers) || !Array.isArray(data.transactions)) {
    return { ok: false, error: "Backup must contain customers and transactions lists." };
  }
  for (const c of data.customers) {
    if (!c || typeof c !== "object" || typeof c.id !== "string" || !sanitizeText(c.name)) {
      return { ok: false, error: "Invalid customer record found in backup." };
    }
    if (typeof c.balance !== "number" || !Number.isFinite(c.balance)) {
      return { ok: false, error: "Invalid customer balance found in backup." };
    }
  }
  for (const t of data.transactions) {
    if (
      !t ||
      typeof t !== "object" ||
      typeof t.id !== "string" ||
      typeof t.customerId !== "string" ||
      typeof t.customerName !== "string" ||
      typeof t.amount !== "number" ||
      !Number.isFinite(t.amount) ||
      t.amount <= 0 ||
      (t.type !== "credit" && t.type !== "payment")
    ) {
      return { ok: false, error: "Invalid transaction record found in backup." };
    }
  }
  return { ok: true };
}

/**
 * Create a versioned backup snapshot.
 */
export function createBackupSnapshot(data, voiceSettings = null, label = "Auto backup") {
  return {
    schemaVersion: SCHEMA_VERSION,
    app: "Dukaan Dost",
    createdAt: new Date().toISOString(),
    label: sanitizeText(label, 60) || "Backup",
    data: {
      customers: Array.isArray(data?.customers) ? data.customers : [],
      transactions: Array.isArray(data?.transactions) ? data.transactions : []
    },
    voiceSettings: voiceSettings && typeof voiceSettings === "object" ? voiceSettings : undefined
  };
}

/**
 * Validate a JSON backup string or object before restoring.
 */
export function validateBackupPayload(raw) {
  let parsed = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { ok: false, error: "Backup file is not valid JSON." };
    }
  }
  if (!parsed || typeof parsed !== "object") {
    return { ok: false, error: "Backup file is empty or corrupted." };
  }
  if (parsed.schemaVersion !== SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup schema version (${parsed.schemaVersion ?? "unknown"}).` };
  }
  const ledgerCheck = validateLedgerData(parsed.data);
  if (!ledgerCheck.ok) {
    return ledgerCheck;
  }
  return {
    ok: true,
    payload: {
      schemaVersion: parsed.schemaVersion,
      app: parsed.app || "Dukaan Dost",
      createdAt: parsed.createdAt || new Date().toISOString(),
      label: sanitizeText(parsed.label || "Imported backup", 60),
      data: {
        customers: parsed.data.customers.map(c => ({
          id: c.id,
          name: sanitizeText(c.name, 80),
          balance: Number(c.balance),
          phone: sanitizeText(c.phone || "", 30)
        })),
        transactions: parsed.data.transactions.map(t => ({
          id: t.id,
          customerId: t.customerId,
          customerName: sanitizeText(t.customerName, 80),
          amount: Number(t.amount),
          type: t.type,
          note: sanitizeText(t.note || "", 120),
          date: t.date || new Date().toISOString()
        }))
      },
      voiceSettings: parsed.voiceSettings && typeof parsed.voiceSettings === "object"
        ? parsed.voiceSettings
        : undefined
    }
  };
}

export function loadBackups(storage = globalThis.localStorage) {
  try {
    const raw = storage?.getItem(BACKUP_STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(item => validateBackupPayload(item).ok).slice(0, MAX_BACKUPS);
  } catch {
    return [];
  }
}

export function saveAutoBackup(data, voiceSettings = null, label = "Auto backup", storage = globalThis.localStorage) {
  const check = validateLedgerData(data);
  if (!check.ok) return loadBackups(storage);
  const snapshot = createBackupSnapshot(data, voiceSettings, label);
  const existing = loadBackups(storage);
  const next = [snapshot, ...existing].slice(0, MAX_BACKUPS);
  try {
    storage?.setItem(BACKUP_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors gracefully
  }
  return next;
}

export function generateUniqueTxId() {
  if (globalThis.crypto?.randomUUID) {
    return `t_${globalThis.crypto.randomUUID()}`;
  }
  return `t_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Prevent accidental duplicate submissions within a short cooldown window.
 */
export function isDuplicateSubmission(lastSubmission, candidate, windowMs = 2500) {
  if (!lastSubmission || !candidate) return false;
  const elapsed = Date.now() - Number(lastSubmission.time || 0);
  if (elapsed < 0 || elapsed > windowMs) return false;
  return (
    String(lastSubmission.customerName || "").trim().toLowerCase() ===
      String(candidate.customerName || "").trim().toLowerCase() &&
    Number(lastSubmission.amount) === Number(candidate.amount) &&
    lastSubmission.type === candidate.type
  );
}
