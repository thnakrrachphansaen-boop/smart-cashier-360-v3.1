import { AppSettings, BackupPayload, TransactionRecord } from '../types/cashier';
import { loadVoiceEnabled, saveVoiceEnabled } from './voiceAnnouncement';

const DB_NAME = 'SmartCashier360DB';
const DB_VERSION = 1;
const STORE_TX = 'transactions';
const STORE_META = 'meta';

const LS_TX_KEY = 'sc360_transactions_v1';
const LS_SETTINGS_KEY = 'sc360_settings_v1';

export const DEFAULT_SETTINGS: AppSettings = {
  shopName: 'ร้านค้าของฉัน',
  shopPhone: '',
  promptPayAccountName: '',
  promptPayType: 'mobile',
  promptPayNumber: '',
  defaultVatEnabled: false,
  theme: 'dark',
  hapticEnabled: true,
  voiceEnabled: true,
  calcSoundEnabled: true,
  uiScale: 1,
  layoutDensity: 'normal',
  showDiscountControl: true,
  showVatControl: true,
  marqueeEnabled: true,
  marqueeText: 'ยินดีต้อนรับ ขอบคุณที่ใช้บริการ',
  marqueeFontSize: 14,
  marqueeTextColor: '#FFFFFF',
  marqueeBackgroundColor: '#14532D',
  marqueeSpeed: 20,
  marqueeDirection: 'left',
  marqueeLoop: true,
  marqueeBlinkMode: 'none',
  marqueeBlink: false,
};

function openDatabase(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_TX)) {
          const store = db.createObjectStore(STORE_TX, { keyPath: 'id' });
          store.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLocalTransactions(): TransactionRecord[] {
  try {
    const raw = localStorage.getItem(LS_TX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalTransactions(txs: TransactionRecord[]): void {
  try {
    localStorage.setItem(LS_TX_KEY, JSON.stringify(txs));
  } catch {
    // Ignore quota errors gracefully
  }
}

function normalizeSettings(raw?: Partial<AppSettings> | null): AppSettings {
  const legacyVoice = loadVoiceEnabled();
  const promptPayNum = typeof raw?.promptPayNumber === 'string' ? raw.promptPayNumber : '';
  let savedUiScale: number | undefined;
  let savedLayoutDensity: string | undefined;
  try {
    const storedScale = localStorage.getItem('sc360_ui_scale_v1');
    const storedDensity = localStorage.getItem('sc360_layout_density_v1');
    if (storedScale !== null) savedUiScale = Number(storedScale);
    if (storedDensity !== null) savedLayoutDensity = storedDensity;
  } catch {
    // localStorage may be unavailable in restricted WebViews
  }
  const scaleCandidate = raw?.uiScale ?? savedUiScale;
  const uiScale: AppSettings['uiScale'] =
    scaleCandidate === 0.9 || scaleCandidate === 1 || scaleCandidate === 1.1 || scaleCandidate === 1.2
      ? scaleCandidate
      : 1;
  const densityCandidate = raw?.layoutDensity ?? savedLayoutDensity;
  const layoutDensity: AppSettings['layoutDensity'] =
    densityCandidate === 'compact' || densityCandidate === 'normal' || densityCandidate === 'spacious'
      ? densityCandidate
      : 'normal';
  const inferredType =
    raw?.promptPayType === 'national_id' || raw?.promptPayType === 'mobile'
      ? raw.promptPayType
      : promptPayNum.replace(/\D/g, '').length === 13
      ? 'national_id'
      : 'mobile';

  return {
    shopName:
      typeof raw?.shopName === 'string' && raw.shopName.trim()
        ? raw.shopName
        : DEFAULT_SETTINGS.shopName,
    shopPhone: typeof raw?.shopPhone === 'string' ? raw.shopPhone : '',
    promptPayAccountName: typeof raw?.promptPayAccountName === 'string' ? raw.promptPayAccountName : '',
    promptPayType: inferredType,
    promptPayNumber: promptPayNum,
    defaultVatEnabled: Boolean(raw?.defaultVatEnabled),
    theme: raw?.theme === 'light' ? 'light' : 'dark',
    hapticEnabled: raw?.hapticEnabled !== false,
    voiceEnabled: typeof raw?.voiceEnabled === 'boolean' ? raw.voiceEnabled : legacyVoice,
    calcSoundEnabled: raw?.calcSoundEnabled !== false,
    uiScale,
    layoutDensity,
    showDiscountControl: raw?.showDiscountControl !== false,
    showVatControl: raw?.showVatControl !== false,
    marqueeEnabled: raw?.marqueeEnabled !== false,
    marqueeText: typeof raw?.marqueeText === 'string' ? raw.marqueeText : DEFAULT_SETTINGS.marqueeText,
    marqueeFontSize: Number.isFinite(raw?.marqueeFontSize) ? Math.min(96, Math.max(10, Number(raw?.marqueeFontSize))) : DEFAULT_SETTINGS.marqueeFontSize,
    marqueeTextColor: typeof raw?.marqueeTextColor === 'string' ? raw.marqueeTextColor : DEFAULT_SETTINGS.marqueeTextColor,
    marqueeBackgroundColor: typeof raw?.marqueeBackgroundColor === 'string' ? raw.marqueeBackgroundColor : DEFAULT_SETTINGS.marqueeBackgroundColor,
    marqueeSpeed: Number.isFinite(raw?.marqueeSpeed) ? Math.min(120, Math.max(5, Number(raw?.marqueeSpeed))) : DEFAULT_SETTINGS.marqueeSpeed,
    marqueeDirection: raw?.marqueeDirection === 'right' || raw?.marqueeDirection === 'up' || raw?.marqueeDirection === 'down' ? raw.marqueeDirection : 'left',
    marqueeLoop: raw?.marqueeLoop !== false,
    marqueeBlinkMode:
      raw?.marqueeBlinkMode === 'border' || raw?.marqueeBlinkMode === 'box' || raw?.marqueeBlinkMode === 'text' || raw?.marqueeBlinkMode === 'none'
        ? raw.marqueeBlinkMode
        : raw?.marqueeBlink === true
          ? 'text'
          : DEFAULT_SETTINGS.marqueeBlinkMode,
    marqueeBlink: raw?.marqueeBlink === true,
  };
}

export async function loadSettings(): Promise<AppSettings> {
  try {
    const db = await openDatabase();
    if (db) {
      const fromIdb = await new Promise<Partial<AppSettings> | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_META, 'readonly');
          const req = tx.objectStore(STORE_META).get('settings');
          req.onsuccess = () => resolve(req.result?.value ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (fromIdb) {
        return normalizeSettings(fromIdb);
      }
    }
  } catch {
    // Fall back to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (raw) {
      return normalizeSettings(JSON.parse(raw) as Partial<AppSettings>);
    }
  } catch {
    // Ignore
  }
  return normalizeSettings(null);
}

export async function saveSettings(settings: AppSettings): Promise<void> {
  const normalized = normalizeSettings(settings);
  saveVoiceEnabled(normalized.voiceEnabled);

  try {
    localStorage.setItem('sc360_ui_scale_v1', String(normalized.uiScale));
    localStorage.setItem('sc360_layout_density_v1', normalized.layoutDensity);
  } catch {
    // Settings are also persisted through the existing IndexedDB/localStorage store
  }

  try {
    localStorage.setItem(LS_SETTINGS_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore
  }

  const db = await openDatabase();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: 'settings', value: normalized });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function loadTransactions(): Promise<TransactionRecord[]> {
  const sortDesc = (arr: TransactionRecord[]) =>
    [...arr].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  try {
    const db = await openDatabase();
    if (db) {
      const fromIdb = await new Promise<TransactionRecord[] | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_TX, 'readonly');
          const req = tx.objectStore(STORE_TX).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });

      if (fromIdb && fromIdb.length > 0) {
        const sorted = sortDesc(fromIdb);
        writeLocalTransactions(sorted);
        return sorted;
      }
    }
  } catch {
    // Fallback
  }

  return sortDesc(readLocalTransactions());
}

export async function saveTransaction(record: TransactionRecord): Promise<TransactionRecord[]> {
  const existing = await loadTransactions();
  const updated = [record, ...existing.filter((item) => item.id !== record.id)].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeLocalTransactions(updated);

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        tx.objectStore(STORE_TX).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return updated;
}

export async function updateTransactionById(
  record: TransactionRecord
): Promise<TransactionRecord[]> {
  return saveTransaction(record);
}

export async function deleteTransactionById(id: string): Promise<TransactionRecord[]> {
  const existing = await loadTransactions();
  const updated = existing.filter((item) => item.id !== id);
  writeLocalTransactions(updated);

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        tx.objectStore(STORE_TX).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return updated;
}

export async function clearAllTransactions(): Promise<void> {
  writeLocalTransactions([]);
  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        tx.objectStore(STORE_TX).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
}

export async function replaceAllTransactions(records: TransactionRecord[]): Promise<TransactionRecord[]> {
  const sorted = [...records].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeLocalTransactions(sorted);

  const db = await openDatabase();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_TX, 'readwrite');
        const store = tx.objectStore(STORE_TX);
        store.clear();
        for (const rec of sorted) {
          store.put(rec);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return sorted;
}

export function validateBackupPayload(raw: unknown): {
  valid: boolean;
  data?: BackupPayload;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'ไฟล์สำรองข้อมูลไม่ถูกต้อง (ไม่ใช่ JSON object)' };
  }

  const obj = raw as Record<string, unknown>;
  if (obj.app !== 'SMART_CASHIER_360' || !Array.isArray(obj.transactions)) {
    return { valid: false, error: 'ไฟล์นี้ไม่ใช่ข้อมูลสำรองของ SMART CASHIER 360' };
  }

  const validTxs: TransactionRecord[] = [];
  for (const item of obj.transactions) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    if (
      typeof rec.id === 'string' &&
      typeof rec.createdAt === 'string' &&
      typeof rec.netTotal === 'number' &&
      Number.isFinite(rec.netTotal) &&
      typeof rec.paymentMethod === 'string'
    ) {
      validTxs.push({
        id: rec.id,
        receiptNo: typeof rec.receiptNo === 'string' ? rec.receiptNo : rec.id.slice(0, 8).toUpperCase(),
        createdAt: rec.createdAt,
        items: Array.isArray(rec.items) ? rec.items : [],
        subtotalBeforeDiscount: Number(rec.subtotalBeforeDiscount) || 0,
        discountType: rec.discountType === 'percent' ? 'percent' : 'amount',
        discountValue: Number(rec.discountValue) || 0,
        discountAmount: Number(rec.discountAmount) || 0,
        vatEnabled: Boolean(rec.vatEnabled),
        vatAmount: Number(rec.vatAmount) || 0,
        netTotal: Number(rec.netTotal) || 0,
        paymentMethod:
          rec.paymentMethod === 'qr' || rec.paymentMethod === 'mixed' ? rec.paymentMethod : 'cash',
        cashReceived: Number(rec.cashReceived) || 0,
        qrAmount: Number(rec.qrAmount) || 0,
        totalReceived: Number(rec.totalReceived) || 0,
        changeAmount: Number(rec.changeAmount) || 0,
        changeBreakdown: Array.isArray(rec.changeBreakdown) ? rec.changeBreakdown : [],
        promptPayNumber: typeof rec.promptPayNumber === 'string' ? rec.promptPayNumber : undefined,
        promptPayType:
          rec.promptPayType === 'national_id' || rec.promptPayType === 'mobile'
            ? rec.promptPayType
            : undefined,
        shopName: typeof rec.shopName === 'string' ? rec.shopName : 'ร้านค้าของฉัน',
        shopPhone: typeof rec.shopPhone === 'string' ? rec.shopPhone : undefined,
      });
    }
  }

  const rawSettings = (obj.settings && typeof obj.settings === 'object' ? obj.settings : {}) as Record<
    string,
    unknown
  >;

  const settings = normalizeSettings({
    shopName: typeof rawSettings.shopName === 'string' ? rawSettings.shopName : DEFAULT_SETTINGS.shopName,
    shopPhone: typeof rawSettings.shopPhone === 'string' ? rawSettings.shopPhone : '',
    promptPayAccountName: typeof rawSettings.promptPayAccountName === 'string' ? rawSettings.promptPayAccountName : '',
    promptPayType:
      rawSettings.promptPayType === 'national_id' || rawSettings.promptPayType === 'mobile'
        ? rawSettings.promptPayType
        : undefined,
    promptPayNumber:
      typeof rawSettings.promptPayNumber === 'string' ? rawSettings.promptPayNumber : '',
    defaultVatEnabled: Boolean(rawSettings.defaultVatEnabled),
    theme: rawSettings.theme === 'light' ? 'light' : 'dark',
    hapticEnabled: rawSettings.hapticEnabled !== false,
    voiceEnabled: rawSettings.voiceEnabled !== false,
    calcSoundEnabled: rawSettings.calcSoundEnabled !== false,
  });

  return {
    valid: true,
    data: {
      app: 'SMART_CASHIER_360',
      version: 1,
      exportedAt: typeof obj.exportedAt === 'string' ? obj.exportedAt : new Date().toISOString(),
      settings,
      transactions: validTxs,
    },
  };
}
