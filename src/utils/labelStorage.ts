import { TransactionRecord } from '../types/cashier';
import {
  BluetoothPrinterSettings,
  LabelDesign,
  LabelPrintHistoryItem,
  LabelProductInfo,
  LabelProductRecord,
  LabelTemplate,
} from '../types/label';
import { BUILT_IN_LABEL_TEMPLATES, EMPTY_PRODUCT_INFO } from './labelTemplates';

const LABEL_DB_NAME = 'SmartCashier360LabelsDB';
const LABEL_DB_VERSION = 1;
const STORE_DESIGNS = 'designs';
const STORE_TEMPLATES = 'templates';
const STORE_PRODUCTS = 'products';
const STORE_HISTORY = 'history';
const STORE_META = 'meta';

const LS_DESIGNS = 'sc360_label_designs_v1';
const LS_TEMPLATES = 'sc360_label_templates_v1';
const LS_PRODUCTS = 'sc360_label_products_v1';
const LS_HISTORY = 'sc360_label_history_v1';
const LS_PRINTER = 'sc360_label_printer_v1';
const LS_SHOP_LOGO = 'sc360_shop_logo_v1';

export const DEFAULT_PRINTER_SETTINGS: BluetoothPrinterSettings = {
  protocol: 'tspl',
  darkness: 8,
  speed: 3,
  paperWidthMm: 50,
  paperHeightMm: 30,
};

function openLabelDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(LABEL_DB_NAME, LABEL_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_DESIGNS)) db.createObjectStore(STORE_DESIGNS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_TEMPLATES)) db.createObjectStore(STORE_TEMPLATES, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_PRODUCTS)) db.createObjectStore(STORE_PRODUCTS, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_HISTORY)) db.createObjectStore(STORE_HISTORY, { keyPath: 'id' });
        if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'key' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function readLs<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLs<T>(key: string, val: T): void {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore quota errors
  }
}

async function idbGetAll<T>(storeName: string, lsKey: string): Promise<T[]> {
  try {
    const db = await openLabelDb();
    if (db) {
      const items = await new Promise<T[] | null>((resolve) => {
        try {
          const tx = db.transaction(storeName, 'readonly');
          const req = tx.objectStore(storeName).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (items && items.length > 0) {
        writeLs(lsKey, items);
        return items;
      }
    }
  } catch {
    // Fallback
  }
  return readLs<T[]>(lsKey, []);
}

async function idbPut<T>(storeName: string, lsKey: string, item: T, allItems: T[]): Promise<void> {
  writeLs(lsKey, allItems);
  const db = await openLabelDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDelete<T>(storeName: string, lsKey: string, id: string, remaining: T[]): Promise<void> {
  writeLs(lsKey, remaining);
  const db = await openLabelDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- Designs ---
export async function loadLabelDesigns(): Promise<LabelDesign[]> {
  const list = await idbGetAll<LabelDesign>(STORE_DESIGNS, LS_DESIGNS);
  return [...list].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export async function saveLabelDesign(design: LabelDesign): Promise<LabelDesign[]> {
  const current = await loadLabelDesigns();
  const next = [design, ...current.filter((d) => d.id !== design.id)].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  await idbPut(STORE_DESIGNS, LS_DESIGNS, design, next);
  return next;
}

export async function deleteLabelDesign(id: string): Promise<LabelDesign[]> {
  const current = await loadLabelDesigns();
  const next = current.filter((d) => d.id !== id);
  await idbDelete(STORE_DESIGNS, LS_DESIGNS, id, next);
  return next;
}

// --- Custom Templates (merged with built-in templates) ---
function normalizeTemplate(tpl: LabelTemplate): LabelTemplate {
  const cat = (tpl.category as string) === 'expiry' ? 'exp_date' : tpl.category;
  return { ...tpl, category: cat };
}

export async function loadCustomLabelTemplates(): Promise<LabelTemplate[]> {
  const list = await idbGetAll<LabelTemplate>(STORE_TEMPLATES, LS_TEMPLATES);
  return [...list]
    .map(normalizeTemplate)
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export async function loadAllLabelTemplates(): Promise<LabelTemplate[]> {
  const custom = await loadCustomLabelTemplates();
  return [...custom, ...BUILT_IN_LABEL_TEMPLATES];
}

export async function saveCustomLabelTemplate(tpl: LabelTemplate): Promise<LabelTemplate[]> {
  const current = await loadCustomLabelTemplates();
  const clean: LabelTemplate = { ...tpl, isBuiltIn: false };
  const next = [clean, ...current.filter((t) => t.id !== clean.id)].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  await idbPut(STORE_TEMPLATES, LS_TEMPLATES, clean, next);
  return [...next, ...BUILT_IN_LABEL_TEMPLATES];
}

export async function deleteCustomLabelTemplate(id: string): Promise<LabelTemplate[]> {
  const current = await loadCustomLabelTemplates();
  const next = current.filter((t) => t.id !== id);
  await idbDelete(STORE_TEMPLATES, LS_TEMPLATES, id, next);
  return [...next, ...BUILT_IN_LABEL_TEMPLATES];
}

// --- Products Catalog + POS Integration (4.3) ---
export async function loadLabelProducts(): Promise<LabelProductRecord[]> {
  const list = await idbGetAll<LabelProductRecord>(STORE_PRODUCTS, LS_PRODUCTS);
  return [...list].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

export async function saveLabelProduct(product: LabelProductRecord): Promise<LabelProductRecord[]> {
  const current = await loadLabelProducts();
  const next = [product, ...current.filter((p) => p.id !== product.id)].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  await idbPut(STORE_PRODUCTS, LS_PRODUCTS, product, next);
  return next;
}

export async function deleteLabelProduct(id: string): Promise<LabelProductRecord[]> {
  const current = await loadLabelProducts();
  const next = current.filter((p) => p.id !== id);
  await idbDelete(STORE_PRODUCTS, LS_PRODUCTS, id, next);
  return next;
}

/**
 * Extract unique POS items from SMART CASHIER 360 sales history so users don't have to re-type existing items.
 */
export function extractProductsFromPOSTransactions(
  transactions: TransactionRecord[],
  shopName?: string
): LabelProductRecord[] {
  const seen = new Map<string, LabelProductRecord>();
  for (const tx of transactions) {
    for (const item of tx.items) {
      const cleanName = item.label.trim();
      if (!cleanName) continue;
      const key = cleanName.toLowerCase();
      if (seen.has(key)) continue;
      const unitPrice = item.unitPrice ?? (item.quantity && item.quantity > 0 ? item.amount / item.quantity : item.amount);
      const skuSlug = `POS-${seen.size + 1}`.padStart(7, '0');
      const productInfo: LabelProductInfo = {
        ...EMPTY_PRODUCT_INFO,
        productName: cleanName,
        price: unitPrice.toFixed(0),
        specialPrice: '',
        sku: skuSlug,
        barcode: `885000${String(100000 + seen.size + 1).slice(-6)}`,
        qrValue: `${cleanName} | ฿${unitPrice.toFixed(2)}`,
        note: `จากใบเสร็จ #${tx.receiptNo}`,
        manufacturer: shopName || tx.shopName || EMPTY_PRODUCT_INFO.manufacturer,
      };
      seen.set(key, {
        id: `pos-item-${key}`,
        productInfo,
        source: 'pos',
        updatedAt: tx.createdAt,
      });
    }
  }
  return Array.from(seen.values());
}

// --- Print History ---
export async function loadLabelPrintHistory(): Promise<LabelPrintHistoryItem[]> {
  const list = await idbGetAll<LabelPrintHistoryItem>(STORE_HISTORY, LS_HISTORY);
  return [...list].sort((a, b) => new Date(b.printedAt).getTime() - new Date(a.printedAt).getTime());
}

export async function saveLabelPrintHistory(item: LabelPrintHistoryItem): Promise<LabelPrintHistoryItem[]> {
  const current = await loadLabelPrintHistory();
  const next = [item, ...current].slice(0, 60);
  await idbPut(STORE_HISTORY, LS_HISTORY, item, next);
  return next;
}

// --- Bluetooth Printer Config ---
export async function loadPrinterSettings(): Promise<BluetoothPrinterSettings> {
  try {
    const db = await openLabelDb();
    if (db) {
      const val = await new Promise<BluetoothPrinterSettings | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_META, 'readonly');
          const req = tx.objectStore(STORE_META).get('printerSettings');
          req.onsuccess = () => resolve(req.result?.value ?? null);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (val) return { ...DEFAULT_PRINTER_SETTINGS, ...val };
    }
  } catch {
    // Fallback
  }
  return { ...DEFAULT_PRINTER_SETTINGS, ...readLs<Partial<BluetoothPrinterSettings>>(LS_PRINTER, {}) };
}

export async function savePrinterSettings(settings: BluetoothPrinterSettings): Promise<void> {
  writeLs(LS_PRINTER, settings);
  const db = await openLabelDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_META, 'readwrite');
      tx.objectStore(STORE_META).put({ key: 'printerSettings', value: settings });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

// --- Persistent Shop Logo for Label Designer (BUG 21) ---
export function loadShopLogoDataUrl(): string {
  try {
    return localStorage.getItem(LS_SHOP_LOGO) || '';
  } catch {
    return '';
  }
}

export function saveShopLogoDataUrl(dataUrl: string): void {
  try {
    if (!dataUrl) {
      localStorage.removeItem(LS_SHOP_LOGO);
    } else {
      localStorage.setItem(LS_SHOP_LOGO, dataUrl);
    }
  } catch {
    // Ignore quota errors
  }
}
