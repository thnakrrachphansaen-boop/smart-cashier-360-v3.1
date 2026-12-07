import {
  DarknessLevel,
  PrinterCapabilityInfo,
  ThermalPaperPresetId,
  ThermalPrinterProfile,
} from '../types/printer';

const PRINT_DB_NAME = 'SmartCashier360PrintDB';
const PRINT_DB_VERSION = 1;
const STORE_PROFILES = 'profiles';
const STORE_META = 'meta';

const LS_PROFILES_KEY = 'sc360_printer_profiles_v1';
const LS_ACTIVE_PROFILE_ID = 'sc360_active_printer_profile_v1';
const LEGACY_PRINTER_LS = 'sc360_label_printer_v1';

export const DARKNESS_PRESETS: Record<
  DarknessLevel,
  { label: string; tsplDensity: number; escposHeat: number; thresholdLum: number }
> = {
  light: { label: 'จาง (Light)', tsplDensity: 4, escposHeat: 60, thresholdLum: 110 },
  normal: { label: 'ปกติ (Normal)', tsplDensity: 8, escposHeat: 110, thresholdLum: 145 },
  dark: { label: 'เข้ม (Dark)', tsplDensity: 12, escposHeat: 165, thresholdLum: 175 },
  extra_dark: { label: 'เข้มมาก (Extra Dark)', tsplDensity: 15, escposHeat: 220, thresholdLum: 205 },
};

export const THERMAL_PAPER_PRESETS: Array<{
  id: ThermalPaperPresetId;
  label: string;
  widthMm: number;
  heightMm: number;
  mode: 'continuous' | 'label';
}> = [
  { id: '58mm', label: '58 มม. (ใบเสร็จ/ม้วนต่อเนื่อง)', widthMm: 58, heightMm: 100, mode: 'continuous' },
  { id: '80mm', label: '80 มม. (ใบเสร็จ/ม้วนต่อเนื่อง)', widthMm: 80, heightMm: 120, mode: 'continuous' },
  { id: '110mm', label: '110 มม. (เมื่อเครื่องพิมพ์รองรับ)', widthMm: 110, heightMm: 150, mode: 'continuous' },
  { id: 'label_30x20', label: 'ฉลาก 30 × 20 มม.', widthMm: 30, heightMm: 20, mode: 'label' },
  { id: 'label_40x30', label: 'ฉลาก 40 × 30 มม.', widthMm: 40, heightMm: 30, mode: 'label' },
  { id: 'label_50x30', label: 'ฉลาก 50 × 30 มม.', widthMm: 50, heightMm: 30, mode: 'label' },
  { id: 'label_58x40', label: 'ฉลาก 58 × 40 มม.', widthMm: 58, heightMm: 40, mode: 'label' },
  { id: 'label_60x40', label: 'ฉลาก 60 × 40 มม.', widthMm: 60, heightMm: 40, mode: 'label' },
  { id: 'label_50x50', label: 'ฉลาก 50 × 50 มม.', widthMm: 50, heightMm: 50, mode: 'label' },
  { id: 'label_80x50', label: 'ฉลาก 80 × 50 มม.', widthMm: 80, heightMm: 50, mode: 'label' },
  { id: 'label_100x75', label: 'ฉลาก 100 × 75 มม.', widthMm: 100, heightMm: 75, mode: 'label' },
  { id: 'label_100x150', label: 'ฉลาก 100 × 150 มม.', widthMm: 100, heightMm: 150, mode: 'label' },
];

export const PRINTER_CAPABILITY_MATRIX: PrinterCapabilityInfo[] = [
  {
    connectionType: 'ble',
    title: 'Bluetooth Low Energy (BLE GATT)',
    supportedInWebApk: true,
    summary: 'รองรับการเชื่อมต่อและส่งคำสั่งพิมพ์ผ่าน Web Bluetooth ในเบราว์เซอร์ที่รองรับ',
    protocols: ['TSPL', 'ESC/POS', 'CPCL'],
    requirementNote: 'ใช้ได้เมื่ออุปกรณ์/WebView เปิดสิทธิ์ Bluetooth และเครื่องพิมพ์รองรับ BLE GATT Write Characteristic',
  },
  {
    connectionType: 'classic_spp',
    title: 'Bluetooth Classic (SPP)',
    supportedInWebApk: false,
    summary: 'ต้องใช้ Native Android Bluetooth Socket (SPP) ใน Capacitor Plugin',
    protocols: ['ESC/POS', 'TSPL', 'CPCL'],
    requirementNote: 'Web Bluetooth ไม่รองรับ Classic SPP โดยตรง หากเครื่องพิมพ์ใช้ SPP ต้องต่อผ่าน Plugin/APK Native หรือส่งออก PDF/PNG',
  },
  {
    connectionType: 'usb',
    title: 'USB Thermal Printer',
    supportedInWebApk: false,
    summary: 'ขึ้นอยู่กับสิทธิ์ USB OTG และ WebUSB / Android USB Host Driver',
    protocols: ['ESC/POS', 'TSPL'],
    requirementNote: 'แนะนำให้ส่งออก PDF/PNG เพื่อพิมพ์ผ่านไดรเวอร์ระบบหรือบริการพิมพ์ของ Android',
  },
  {
    connectionType: 'manufacturer_sdk',
    title: 'SDK เฉพาะของผู้ผลิต (เช่น NIIMBOT)',
    supportedInWebApk: false,
    summary: 'โปรโตคอลปิดเฉพาะผู้ผลิตต้องใช้ Android AAR/SDK จากผู้ผลิตโดยตรง',
    protocols: ['Proprietary SDK'],
    requirementNote: 'ไม่สามารถควบคุมโดยตรงจาก WebView ได้โดยไม่มี SDK แต่สามารถส่งออก PNG/JPG/PDF ขนาดจริง (มม.) ไปพิมพ์ผ่านแอปผู้ผลิตได้ทันที',
  },
];

const nowIso = '2026-12-07T00:00:00.000Z';

export const DEFAULT_PRINTER_PROFILES: ThermalPrinterProfile[] = [
  {
    id: 'profile-58mm-escpos',
    name: 'เครื่องพิมพ์ใบเสร็จ 58 มม. (ESC/POS BLE)',
    connectionType: 'ble',
    protocol: 'escpos',
    paperPreset: '58mm',
    paperMode: 'continuous',
    paperWidthMm: 58,
    paperHeightMm: 100,
    maxSupportedWidthMm: 58,
    orientation: 'portrait',
    marginTopMm: 2,
    marginBottomMm: 4,
    marginLeftMm: 2,
    marginRightMm: 2,
    lineSpacing: 1.2,
    fontScale: 1.0,
    imageScale: 1.0,
    textAlign: 'left',
    autoFitMode: 'fit_width',
    maintainAspectRatio: true,
    darknessLevel: 'normal',
    darknessValue: 8,
    densityLevel: 3,
    speed: 3,
    updatedAt: nowIso,
  },
  {
    id: 'profile-80mm-escpos',
    name: 'เครื่องพิมพ์ใบเสร็จ 80 มม. (ESC/POS BLE)',
    connectionType: 'ble',
    protocol: 'escpos',
    paperPreset: '80mm',
    paperMode: 'continuous',
    paperWidthMm: 80,
    paperHeightMm: 120,
    maxSupportedWidthMm: 80,
    orientation: 'portrait',
    marginTopMm: 3,
    marginBottomMm: 5,
    marginLeftMm: 3,
    marginRightMm: 3,
    lineSpacing: 1.25,
    fontScale: 1.05,
    imageScale: 1.0,
    textAlign: 'left',
    autoFitMode: 'fit_width',
    maintainAspectRatio: true,
    darknessLevel: 'normal',
    darknessValue: 8,
    densityLevel: 3,
    speed: 3,
    updatedAt: nowIso,
  },
  {
    id: 'profile-label-50x30-tspl',
    name: 'เครื่องพิมพ์ฉลาก 50×30 มม. (TSPL BLE)',
    connectionType: 'ble',
    protocol: 'tspl',
    paperPreset: 'label_50x30',
    paperMode: 'label',
    paperWidthMm: 50,
    paperHeightMm: 30,
    maxSupportedWidthMm: 80,
    orientation: 'landscape',
    marginTopMm: 1,
    marginBottomMm: 1,
    marginLeftMm: 1,
    marginRightMm: 1,
    lineSpacing: 1.15,
    fontScale: 1.0,
    imageScale: 1.0,
    textAlign: 'center',
    autoFitMode: 'fit_printable',
    maintainAspectRatio: true,
    darknessLevel: 'dark',
    darknessValue: 11,
    densityLevel: 4,
    speed: 3,
    updatedAt: nowIso,
  },
  {
    id: 'profile-110mm-wide',
    name: 'เครื่องพิมพ์หน้ากว้าง 110 มม. (TSPL)',
    connectionType: 'ble',
    protocol: 'tspl',
    paperPreset: '110mm',
    paperMode: 'label',
    paperWidthMm: 110,
    paperHeightMm: 150,
    maxSupportedWidthMm: 110,
    orientation: 'portrait',
    marginTopMm: 2,
    marginBottomMm: 2,
    marginLeftMm: 2,
    marginRightMm: 2,
    lineSpacing: 1.2,
    fontScale: 1.1,
    imageScale: 1.0,
    textAlign: 'left',
    autoFitMode: 'fit_printable',
    maintainAspectRatio: true,
    darknessLevel: 'normal',
    darknessValue: 9,
    densityLevel: 3,
    speed: 3,
    updatedAt: nowIso,
  },
];

function openPrintDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(PRINT_DB_NAME, PRINT_DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_PROFILES)) {
          db.createObjectStore(STORE_PROFILES, { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

function normalizeProfile(raw: Partial<ThermalPrinterProfile>): ThermalPrinterProfile {
  const base = DEFAULT_PRINTER_PROFILES[0];
  return {
    ...base,
    ...raw,
    id: raw.id || `profile-${Date.now()}`,
    name: raw.name?.trim() || 'โปรไฟล์เครื่องพิมพ์',
    paperWidthMm: Math.max(20, Math.min(120, Number(raw.paperWidthMm) || base.paperWidthMm)),
    paperHeightMm: Math.max(15, Math.min(300, Number(raw.paperHeightMm) || base.paperHeightMm)),
    maxSupportedWidthMm: Math.max(58, Math.min(120, Number(raw.maxSupportedWidthMm) || 80)),
    marginTopMm: Math.max(0, Math.min(20, Number(raw.marginTopMm ?? base.marginTopMm))),
    marginBottomMm: Math.max(0, Math.min(20, Number(raw.marginBottomMm ?? base.marginBottomMm))),
    marginLeftMm: Math.max(0, Math.min(20, Number(raw.marginLeftMm ?? base.marginLeftMm))),
    marginRightMm: Math.max(0, Math.min(20, Number(raw.marginRightMm ?? base.marginRightMm))),
    lineSpacing: Math.max(0.9, Math.min(2.2, Number(raw.lineSpacing) || 1.2)),
    fontScale: Math.max(0.6, Math.min(1.8, Number(raw.fontScale) || 1.0)),
    imageScale: Math.max(0.5, Math.min(1.6, Number(raw.imageScale) || 1.0)),
    darknessValue: Math.max(1, Math.min(15, Number(raw.darknessValue) || 8)),
    densityLevel: Math.max(1, Math.min(5, Number(raw.densityLevel) || 3)),
    speed: Math.max(1, Math.min(5, Number(raw.speed) || 3)),
    updatedAt: raw.updatedAt || new Date().toISOString(),
  };
}

export async function loadPrinterProfiles(): Promise<ThermalPrinterProfile[]> {
  try {
    const db = await openPrintDb();
    if (db) {
      const fromIdb = await new Promise<ThermalPrinterProfile[] | null>((resolve) => {
        try {
          const tx = db.transaction(STORE_PROFILES, 'readonly');
          const req = tx.objectStore(STORE_PROFILES).getAll();
          req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
      if (fromIdb && fromIdb.length > 0) {
        const normalized = fromIdb.map(normalizeProfile);
        localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(normalized));
        return normalized;
      }
    }
  } catch {
    // Fallback to localStorage
  }

  try {
    const raw = localStorage.getItem(LS_PROFILES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ThermalPrinterProfile>[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map(normalizeProfile);
      }
    }
  } catch {
    // Ignore
  }

  // Safe migration from legacy v3.0 sc360_label_printer_v1 if present
  const defaults = [...DEFAULT_PRINTER_PROFILES];
  try {
    const legacyRaw = localStorage.getItem(LEGACY_PRINTER_LS);
    if (legacyRaw) {
      const legacy = JSON.parse(legacyRaw) as {
        protocol?: 'tspl' | 'escpos' | 'cpcl';
        darkness?: number;
        speed?: number;
        paperWidthMm?: number;
        paperHeightMm?: number;
        lastDeviceName?: string;
      };
      if (legacy && typeof legacy === 'object') {
        defaults[2] = normalizeProfile({
          ...defaults[2],
          protocol: legacy.protocol || 'tspl',
          darknessValue: legacy.darkness || 8,
          speed: legacy.speed || 3,
          paperWidthMm: legacy.paperWidthMm || 50,
          paperHeightMm: legacy.paperHeightMm || 30,
          lastDeviceName: legacy.lastDeviceName,
        });
      }
    }
  } catch {
    // Ignore
  }

  return defaults;
}

export async function savePrinterProfile(
  profile: ThermalPrinterProfile
): Promise<ThermalPrinterProfile[]> {
  const normalized = normalizeProfile({ ...profile, updatedAt: new Date().toISOString() });
  const existing = await loadPrinterProfiles();
  const next = [normalized, ...existing.filter((p) => p.id !== normalized.id)];

  try {
    localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }

  const db = await openPrintDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_PROFILES, 'readwrite');
        const store = tx.objectStore(STORE_PROFILES);
        for (const item of next) store.put(item);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return next;
}

export async function deletePrinterProfile(id: string): Promise<ThermalPrinterProfile[]> {
  const existing = await loadPrinterProfiles();
  const filtered = existing.filter((p) => p.id !== id);
  const next = filtered.length > 0 ? filtered : [...DEFAULT_PRINTER_PROFILES];

  try {
    localStorage.setItem(LS_PROFILES_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }

  const db = await openPrintDb();
  if (db) {
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_PROFILES, 'readwrite');
        tx.objectStore(STORE_PROFILES).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  return next;
}

export function loadActivePrinterProfileId(): string {
  try {
    return localStorage.getItem(LS_ACTIVE_PROFILE_ID) || DEFAULT_PRINTER_PROFILES[0].id;
  } catch {
    return DEFAULT_PRINTER_PROFILES[0].id;
  }
}

export function saveActivePrinterProfileId(id: string): void {
  try {
    localStorage.setItem(LS_ACTIVE_PROFILE_ID, id);
  } catch {
    // Ignore
  }
}
