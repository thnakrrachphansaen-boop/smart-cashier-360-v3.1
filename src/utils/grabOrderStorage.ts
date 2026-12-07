import {
  GrabLabelFormatConfig,
  GrabOrderItem,
  GrabOrderRecord,
  GrabOrderType,
  GrabPaymentMethod,
  GrabThermalPaperPreset,
  OrderReceiptRecord,
} from '../types/grabOrder';

const GRAB_DB_NAME = 'SmartCashier360GrabOrdersDB';
const GRAB_DB_VERSION = 1;
const STORE_ORDERS = 'orders';
const STORE_RECEIPTS = 'order_receipts';

const LS_ORDERS_KEY = 'sc360_grab_orders_v1';
const LS_RECEIPTS_KEY = 'sc360_order_receipts_v1';
const LS_LABEL_FORMAT_KEY = 'sc360_grab_label_format_v1';
const LS_CUSTOM_PAPERS_KEY = 'sc360_grab_custom_papers_v1';

export const GRAB_PAYMENT_METHODS: GrabPaymentMethod[] = [
  'เงินสด',
  'GrabPay',
  'ชำระเงินผ่าน QR',
  'โอนจ่าย',
  'อื่นๆ',
  'ไม่ระบุ',
];

export const GRAB_THERMAL_PAPER_PRESETS: GrabThermalPaperPreset[] = [
  {
    id: '58mm_roll',
    label: '58 มม.',
    subLabel: 'ต่อเนื่อง · 384 dots',
    widthMm: 58,
    heightMm: 96,
    dots: 384,
    mode: 'continuous',
  },
  {
    id: '80mm_roll',
    label: '80 มม.',
    subLabel: 'ต่อเนื่อง · 576 dots',
    widthMm: 80,
    heightMm: 120,
    dots: 576,
    mode: 'continuous',
  },
  {
    id: '50x30',
    label: '50 × 30 มม.',
    subLabel: 'สติกเกอร์ · 368 dots',
    widthMm: 50,
    heightMm: 30,
    dots: 368,
    mode: 'label',
  },
  {
    id: '58x40',
    label: '58 × 40 มม.',
    subLabel: 'สติกเกอร์ · 384 dots',
    widthMm: 58,
    heightMm: 40,
    dots: 384,
    mode: 'label',
  },
  {
    id: '60x40',
    label: '60 × 40 มม.',
    subLabel: 'สติกเกอร์ · 448 dots',
    widthMm: 60,
    heightMm: 40,
    dots: 448,
    mode: 'label',
  },
  {
    id: '80x50',
    label: '80 × 50 มม.',
    subLabel: 'สติกเกอร์ · 576 dots',
    widthMm: 80,
    heightMm: 50,
    dots: 576,
    mode: 'label',
  },
  {
    id: '100x75',
    label: '100 × 75 มม.',
    subLabel: 'สติกเกอร์ · 768 dots',
    widthMm: 100,
    heightMm: 75,
    dots: 768,
    mode: 'label',
  },
  {
    id: '100x150',
    label: '100 × 150 มม.',
    subLabel: 'สติกเกอร์ · 768 dots',
    widthMm: 100,
    heightMm: 150,
    dots: 768,
    mode: 'label',
  },
];

export const DEFAULT_GRAB_LABEL_FORMAT: GrabLabelFormatConfig = {
  orientation: 'landscape',
  paperPresetId: '58mm_roll',
  fontSize: 'medium',
  margin: 'standard',
  documentStyle: 'bag_tag',
};

export function resolveGrabPaperDimensions(
  preset: GrabThermalPaperPreset,
  orientation: 'portrait' | 'landscape'
): { widthMm: number; heightMm: number } {
  const shortSide = Math.min(preset.widthMm, preset.heightMm);
  const longSide = Math.max(preset.widthMm, preset.heightMm);
  if (orientation === 'landscape') {
    return { widthMm: longSide, heightMm: shortSide };
  }
  return { widthMm: shortSide, heightMm: longSide };
}

export function calculateGrabOrderTotals(
  items: GrabOrderItem[],
  discount?: number
): {
  itemCount: number;
  totalQuantity: number;
  hasPricing: boolean;
  subtotal: number | undefined;
  netTotal: number | undefined;
} {
  const validItems = items.filter((it) => it.name.trim().length > 0);
  const totalQuantity = validItems.reduce(
    (sum, it) => sum + Math.max(1, Math.round(Number(it.quantity) || 1)),
    0
  );

  let pricedSum = 0;
  let hasPricing = false;
  for (const it of validItems) {
    const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
    if (it.totalPrice !== undefined && Number.isFinite(it.totalPrice)) {
      pricedSum += it.totalPrice;
      hasPricing = true;
    } else if (it.unitPrice !== undefined && Number.isFinite(it.unitPrice)) {
      pricedSum += it.unitPrice * qty;
      hasPricing = true;
    }
  }

  if (!hasPricing) {
    return {
      itemCount: validItems.length,
      totalQuantity,
      hasPricing: false,
      subtotal: undefined,
      netTotal: undefined,
    };
  }

  const roundedSubtotal = Number(pricedSum.toFixed(2));
  const safeDiscount =
    discount !== undefined && Number.isFinite(discount) ? Math.max(0, discount) : 0;
  const netTotal = Number(Math.max(0, roundedSubtotal - safeDiscount).toFixed(2));

  return {
    itemCount: validItems.length,
    totalQuantity,
    hasPricing: true,
    subtotal: roundedSubtotal,
    netTotal,
  };
}

function openGrabDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(GRAB_DB_NAME, GRAB_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_ORDERS)) {
          const s = db.createObjectStore(STORE_ORDERS, { keyPath: 'id' });
          s.createIndex('createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_RECEIPTS)) {
          const r = db.createObjectStore(STORE_RECEIPTS, { keyPath: 'id' });
          r.createIndex('orderId', 'orderId', { unique: false });
        }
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
    if (typeof localStorage === 'undefined') return fallback;
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeLs<T>(key: string, val: T): void {
  try {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadGrabLabelFormatConfig(): GrabLabelFormatConfig {
  const saved = readLs<Partial<GrabLabelFormatConfig>>(LS_LABEL_FORMAT_KEY, {});
  return {
    ...DEFAULT_GRAB_LABEL_FORMAT,
    ...saved,
  };
}

export function saveGrabLabelFormatConfig(cfg: GrabLabelFormatConfig): void {
  writeLs(LS_LABEL_FORMAT_KEY, cfg);
}

export function loadGrabCustomPapers(): GrabThermalPaperPreset[] {
  const list = readLs<GrabThermalPaperPreset[]>(LS_CUSTOM_PAPERS_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function saveGrabCustomPaper(
  paper: Omit<GrabThermalPaperPreset, 'id' | 'isCustom' | 'subLabel' | 'dots'>
): GrabThermalPaperPreset[] {
  const w = Math.max(20, Math.min(120, Math.round(paper.widthMm)));
  const h = Math.max(15, Math.min(200, Math.round(paper.heightMm)));
  const dots = Math.round(Math.min(w, h) * 8);
  const newItem: GrabThermalPaperPreset = {
    id: `custom-${w}x${h}-${Date.now()}`,
    label: paper.label.trim() || `${w} × ${h} มม.`,
    subLabel: `${paper.mode === 'continuous' ? 'ต่อเนื่อง' : 'สติกเกอร์'} · ${dots} dots`,
    widthMm: w,
    heightMm: h,
    dots,
    mode: paper.mode,
    isCustom: true,
  };
  const next = [...loadGrabCustomPapers(), newItem];
  writeLs(LS_CUSTOM_PAPERS_KEY, next);
  return next;
}

export function deleteGrabCustomPaper(id: string): GrabThermalPaperPreset[] {
  const next = loadGrabCustomPapers().filter((p) => p.id !== id);
  writeLs(LS_CUSTOM_PAPERS_KEY, next);
  return next;
}

export async function loadGrabOrders(): Promise<GrabOrderRecord[]> {
  const sortDesc = (arr: GrabOrderRecord[]) =>
    [...arr].sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());

  try {
    const db = await openGrabDb();
    if (db) {
      const items = await new Promise<GrabOrderRecord[] | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_ORDERS, 'readonly');
          const req = tx.objectStore(STORE_ORDERS).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (items && items.length > 0) {
        const sorted = sortDesc(items);
        writeLs(LS_ORDERS_KEY, sorted);
        return sorted;
      }
    }
  } catch {
    // Fallback
  }
  return sortDesc(readLs<GrabOrderRecord[]>(LS_ORDERS_KEY, []));
}

export function findDuplicateGrabOrder(
  orders: GrabOrderRecord[],
  orderType: GrabOrderType,
  orderNumber: string,
  excludeId?: string
): GrabOrderRecord | undefined {
  const norm = orderNumber.replace(/^#/, '').trim().toLowerCase();
  if (!norm) return undefined;
  return orders.find(
    (o) =>
      o.id !== excludeId &&
      o.orderType === orderType &&
      o.orderNumber.replace(/^#/, '').trim().toLowerCase() === norm
  );
}

export async function saveGrabOrder(order: GrabOrderRecord): Promise<GrabOrderRecord[]> {
  const current = await loadGrabOrders();
  const next = [order, ...current.filter((o) => o.id !== order.id)].sort(
    (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
  );
  writeLs(LS_ORDERS_KEY, next);

  const db = await openGrabDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_ORDERS, 'readwrite');
        tx.objectStore(STORE_ORDERS).put(order);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return next;
}

export async function deleteGrabOrder(id: string): Promise<GrabOrderRecord[]> {
  const current = await loadGrabOrders();
  const next = current.filter((o) => o.id !== id);
  writeLs(LS_ORDERS_KEY, next);

  const db = await openGrabDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_ORDERS, 'readwrite');
        tx.objectStore(STORE_ORDERS).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return next;
}

export async function loadOrderReceipts(): Promise<OrderReceiptRecord[]> {
  const sortDesc = (arr: OrderReceiptRecord[]) =>
    [...arr].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  try {
    const db = await openGrabDb();
    if (db) {
      const items = await new Promise<OrderReceiptRecord[] | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_RECEIPTS, 'readonly');
          const req = tx.objectStore(STORE_RECEIPTS).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (items && items.length > 0) {
        const sorted = sortDesc(items);
        writeLs(LS_RECEIPTS_KEY, sorted);
        return sorted;
      }
    }
  } catch {
    // Fallback
  }
  return sortDesc(readLs<OrderReceiptRecord[]>(LS_RECEIPTS_KEY, []));
}

export async function saveOrderReceipt(
  receipt: OrderReceiptRecord
): Promise<OrderReceiptRecord[]> {
  const current = await loadOrderReceipts();
  const next = [receipt, ...current.filter((r) => r.id !== receipt.id)].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  writeLs(LS_RECEIPTS_KEY, next);

  const db = await openGrabDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
        tx.objectStore(STORE_RECEIPTS).put(receipt);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return next;
}

export async function deleteOrderReceipt(id: string): Promise<OrderReceiptRecord[]> {
  const current = await loadOrderReceipts();
  const next = current.filter((r) => r.id !== id);
  writeLs(LS_RECEIPTS_KEY, next);

  const db = await openGrabDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_RECEIPTS, 'readwrite');
        tx.objectStore(STORE_RECEIPTS).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }
  return next;
}
