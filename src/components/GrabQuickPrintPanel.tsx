import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bluetooth,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Eye,
  Hash,
  ListPlus,
  Printer,
  RotateCcw,
  RotateCw,
  ShoppingBag,
  Sticker,
  Trash2,
  UtensilsCrossed,
  Zap,
} from 'lucide-react';
import {
  GrabBatchQueueItem,
  GrabLabelFormatConfig,
  GrabOrderRecord,
  GrabOrderType,
  GrabPaymentMethod,
  GrabPrefixMode,
  GrabThermalPaperPreset,
} from '../types/grabOrder';
import { ThermalPrinterProfile } from '../types/printer';
import {
  getActivePrinterState,
  printCanvasWithProfile,
} from '../utils/bluetoothPrinter';
import { getDisplayOrderCode, renderGrabOrderCanvas } from '../utils/grabOrderExport';
import { parseGrabOrderText } from '../utils/grabOrderOcr';
import {
  GRAB_PAYMENT_METHODS,
  GRAB_THERMAL_PAPER_PRESETS,
  loadGrabCustomPapers,
  loadGrabLabelFormatConfig,
  resolveGrabPaperDimensions,
  saveGrabLabelFormatConfig,
  saveGrabOrder,
} from '../utils/grabOrderStorage';
import { triggerHaptic } from '../utils/haptics';
import { composeCanvasForThermalProfile } from '../utils/thermalRenderer';
import { PrintPreviewModal } from './PrintPreviewModal';

interface GrabQuickPrintPanelProps {
  shopName: string;
  orders: GrabOrderRecord[];
  onOrdersChange: (next: GrabOrderRecord[]) => void;
  activeProfile: ThermalPrinterProfile;
  batchQueue: GrabBatchQueueItem[];
  onBatchQueueChange: React.Dispatch<React.SetStateAction<GrabBatchQueueItem[]>>;
  onOpenFullBuilderWithOrder?: (order: GrabOrderRecord) => void;
  onSwitchToLabelDesigner?: () => void;
  backSignal?: number;
  onOverlayChange?: (open: boolean) => void;
}

function nowThaiTime(): string {
  return new Date().toLocaleString('th-TH', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function sanitizeSuffix(raw: string, mode: GrabPrefixMode): string {
  let clean = raw.replace(/^#/, '');
  if (mode === 'GF') clean = clean.replace(/^GF[-\s]?/i, '');
  if (mode === 'GM') clean = clean.replace(/^GM[-\s]?/i, '');
  return clean;
}

function nextSuffixForType(orders: GrabOrderRecord[], type: GrabOrderType): string {
  let maxNum = 0;
  let width = 3;
  for (const ord of orders) {
    if (ord.orderType !== type) continue;
    const m = ord.orderNumber.match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
        width = Math.max(3, m[1].length);
      }
    }
  }
  return String(maxNum + 1).padStart(width, '0');
}

export const GrabQuickPrintPanel: React.FC<GrabQuickPrintPanelProps> = ({
  shopName,
  orders,
  onOrdersChange,
  activeProfile,
  batchQueue,
  onBatchQueueChange,
  onOpenFullBuilderWithOrder,
  onSwitchToLabelDesigner,
  backSignal = 0,
  onOverlayChange,
}) => {
  const [orderType, setOrderType] = useState<GrabOrderType>('GF');
  const [prefixMode, setPrefixMode] = useState<GrabPrefixMode>('GF');
  const [customPrefix, setCustomPrefix] = useState<string>('ORD-');
  const [suffix, setSuffix] = useState<string>(() => nextSuffixForType(orders, 'GF'));
  const [paymentMethod, setPaymentMethod] = useState<GrabPaymentMethod>('ไม่ระบุ');
  const [arrivalTime, setArrivalTime] = useState<string>(() => nowThaiTime());
  const [note, setNote] = useState<string>('');
  const [copies, setCopies] = useState<number>(1);
  const [showNumpad, setShowNumpad] = useState<boolean>(true);
  const [formatConfig, setFormatConfig] = useState<GrabLabelFormatConfig>(() =>
    loadGrabLabelFormatConfig()
  );
  const [customPapers] = useState<GrabThermalPaperPreset[]>(() => loadGrabCustomPapers());
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [previewDims, setPreviewDims] = useState<{ w: number; h: number }>({ w: 96, h: 58 });
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(
    null
  );

  const prevBackRef = React.useRef<number>(backSignal);
  const userEditedSuffixRef = React.useRef<boolean>(false);

  useEffect(() => {
    if (!userEditedSuffixRef.current && orders.length > 0) {
      setSuffix(nextSuffixForType(orders, orderType));
    }
  }, [orders, orderType]);

  useEffect(() => {
    onOverlayChange?.(previewOpen);
  }, [previewOpen, onOverlayChange]);

  useEffect(() => {
    if (backSignal === prevBackRef.current) return;
    prevBackRef.current = backSignal;
    if (previewOpen) setPreviewOpen(false);
  }, [backSignal, previewOpen]);

  useEffect(() => {
    saveGrabLabelFormatConfig(formatConfig);
  }, [formatConfig]);

  const notify = (type: 'ok' | 'err' | 'info', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const allPresets = useMemo(
    () => [...GRAB_THERMAL_PAPER_PRESETS, ...customPapers],
    [customPapers]
  );

  const activePreset = useMemo(
    () => allPresets.find((p) => p.id === formatConfig.paperPresetId) || allPresets[0],
    [allPresets, formatConfig.paperPresetId]
  );

  const resolvedDims = useMemo(
    () => resolveGrabPaperDimensions(activePreset, formatConfig.orientation),
    [activePreset, formatConfig.orientation]
  );

  const activePrefix =
    prefixMode === 'GF' ? 'GF-' : prefixMode === 'GM' ? 'GM-' : customPrefix.trim() || 'ORD-';

  const quickDraftOrder = useMemo<GrabOrderRecord>(() => {
    const cleanSuf = suffix.trim() || '001';
    const fullNumber = `${activePrefix}${cleanSuf}`;
    const nowIso = new Date().toISOString();
    return {
      id: `quick-${Date.now()}`,
      orderType,
      prefixMode,
      customPrefix: prefixMode === 'CUSTOM' ? activePrefix : undefined,
      orderNumber: fullNumber,
      shopName: shopName || 'ร้านค้าของฉัน',
      paymentMethod,
      driverArrivalTime: arrivalTime.trim() || nowThaiTime(),
      printStatus: 'pending',
      items: [],
      totalQuantity: 0,
      notes: note.trim() || undefined,
      orderDateTime: arrivalTime.trim() || nowThaiTime(),
      source: 'manual',
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }, [orderType, prefixMode, activePrefix, suffix, shopName, paymentMethod, arrivalTime, note]);

  const effectiveProfileOverride = useMemo<Partial<ThermalPrinterProfile>>(() => {
    const presetMap: Record<string, ThermalPrinterProfile['paperPreset']> = {
      '58mm_roll': '58mm',
      '80mm_roll': '80mm',
      '50x30': 'label_50x30',
      '58x40': 'label_58x40',
      '60x40': 'label_60x40',
      '80x50': 'label_80x50',
      '100x75': 'label_100x75',
      '100x150': 'label_100x150',
    };
    const marginMm =
      formatConfig.margin === 'narrow' ? 0.5 : formatConfig.margin === 'wide' ? 2.5 : 1;
    const fontScale =
      formatConfig.fontSize === 'small' ? 0.9 : formatConfig.fontSize === 'large' ? 1.16 : 1.0;
    return {
      paperPreset: presetMap[activePreset.id] || 'custom',
      paperMode:
        activePreset.mode === 'continuous' && formatConfig.orientation === 'portrait'
          ? 'continuous'
          : 'label',
      paperWidthMm: resolvedDims.widthMm,
      paperHeightMm: resolvedDims.heightMm,
      orientation: formatConfig.orientation,
      marginTopMm: marginMm,
      marginBottomMm: marginMm,
      marginLeftMm: marginMm,
      marginRightMm: marginMm,
      fontScale,
      autoFitMode: 'fit_printable',
      maintainAspectRatio: true,
    };
  }, [activePreset.id, activePreset.mode, formatConfig.margin, formatConfig.fontSize, formatConfig.orientation, resolvedDims]);

  const bagTagFormatConfig = useMemo<GrabLabelFormatConfig>(
    () => ({ ...formatConfig, documentStyle: 'bag_tag' }),
    [formatConfig]
  );

  // Live crisp 16 px/mm preview
  useEffect(() => {
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...activeProfile,
        ...effectiveProfileOverride,
      };
      const raw = renderGrabOrderCanvas(
        quickDraftOrder,
        mergedProfile,
        bagTagFormatConfig,
        customPapers
      );
      const composed = composeCanvasForThermalProfile(raw, mergedProfile, 16);
      setPreviewDims({ w: composed.dims.pageWidthMm, h: composed.dims.pageHeightMm });
      setPreviewUrl(composed.canvas.toDataURL('image/png'));
    } catch {
      // Ignore fallback
    }
  }, [quickDraftOrder, activeProfile, effectiveProfileOverride, bagTagFormatConfig, customPapers]);

  const connectedPrinter = getActivePrinterState();

  const handleSelectOrderType = (next: GrabOrderType) => {
    setOrderType(next);
    if (prefixMode !== 'CUSTOM') setPrefixMode(next);
    if (!suffix.trim() || orders.every((o) => o.orderNumber !== `${next}-${suffix.trim()}`)) {
      setSuffix(nextSuffixForType(orders, next));
    }
    triggerHaptic('tap');
  };

  const handleNumpadTap = (key: string) => {
    triggerHaptic('tap');
    if (key === 'CLEAR') {
      setSuffix('');
      return;
    }
    if (key === 'BACK') {
      setSuffix((prev) => prev.slice(0, -1));
      return;
    }
    setSuffix((prev) => (prev.length >= 10 ? prev : `${prev}${key}`));
  };

  const handleStepSuffix = (delta: number) => {
    const m = suffix.match(/^(.*?)(\d+)$/);
    if (m) {
      const width = m[2].length;
      const nextNum = Math.max(1, parseInt(m[2], 10) + delta);
      setSuffix(`${m[1]}${String(nextNum).padStart(width, '0')}`);
    } else {
      setSuffix(nextSuffixForType(orders, orderType));
    }
    triggerHaptic('tap');
  };

  const handleQuickPasteGrab = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.trim()) {
          const parsed = parseGrabOrderText(txt, shopName);
          setOrderType(parsed.orderType);
          setPrefixMode(parsed.orderType);
          setSuffix(sanitizeSuffix(parsed.orderSuffix || parsed.orderNumber, parsed.orderType));
          if (parsed.paymentMethod) setPaymentMethod(parsed.paymentMethod);
          if (parsed.driverArrivalTime) setArrivalTime(parsed.driverArrivalTime);
          if (parsed.notes) setNote(parsed.notes);
          triggerHaptic('success');
          notify('ok', `วางข้อมูลออเดอร์ #${parsed.orderNumber} แล้ว`);
          return;
        }
      }
      notify('info', 'ไม่พบข้อความในคลิปบอร์ด — กรอกรหัสออเดอร์ด้วยปุ่มตัวเลขได้เลย');
    } catch {
      notify('info', 'เบราว์เซอร์จำกัดคลิปบอร์ด — ใช้ปุ่มตัวเลขด้านล่างได้เลย');
    }
  };

  const buildOrderToSave = (status: 'pending' | 'printed'): GrabOrderRecord | null => {
    if (!suffix.trim()) {
      triggerHaptic('error');
      notify('err', 'กรุณากรอกหมายเลขออเดอร์ก่อนพิมพ์');
      return null;
    }
    const cleanSuf = suffix.trim();
    const fullNumber = `${activePrefix}${cleanSuf}`;
    const existing = orders.find(
      (o) => o.orderType === orderType && o.orderNumber.toLowerCase() === fullNumber.toLowerCase()
    );
    const now = new Date().toISOString();
    return {
      id: existing ? existing.id : `grab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      orderType,
      prefixMode,
      customPrefix: prefixMode === 'CUSTOM' ? activePrefix : undefined,
      orderNumber: fullNumber,
      shopName: shopName || 'ร้านค้าของฉัน',
      paymentMethod,
      driverArrivalTime: arrivalTime.trim() || nowThaiTime(),
      printStatus: status,
      items: existing ? existing.items : [],
      totalQuantity: existing ? existing.totalQuantity : 0,
      subtotal: existing?.subtotal,
      discount: existing?.discount,
      netTotal: existing?.netTotal,
      notes: note.trim() || undefined,
      orderDateTime: arrivalTime.trim() || nowThaiTime(),
      source: 'manual',
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };
  };

  const handleQuickPrintNow = async (advanceNextAfter: boolean) => {
    const rec = buildOrderToSave('pending');
    if (!rec) return;

    const mergedProfile: ThermalPrinterProfile = {
      ...activeProfile,
      ...effectiveProfileOverride,
    };
    const bt = getActivePrinterState();

    if (!bt) {
      // Save record and open PrintPreviewModal (which allows Bluetooth connect, Android print, PDF, PNG)
      const next = await saveGrabOrder(rec);
      onOrdersChange(next);
      if (advanceNextAfter) {
        setSuffix(nextSuffixForType(next, orderType));
        setNote('');
      }
      setPreviewOpen(true);
      notify('info', 'ยังไม่ได้เชื่อมต่อเครื่องพิมพ์ Bluetooth — เปิดหน้าต่างพรีวิวเพื่อพิมพ์หรือส่งออก');
      return;
    }

    setIsPrinting(true);
    try {
      const raw = renderGrabOrderCanvas(rec, mergedProfile, bagTagFormatConfig, customPapers);
      const composed = composeCanvasForThermalProfile(raw, mergedProfile, 12);
      await printCanvasWithProfile(composed.canvas, mergedProfile, copies);
      const savedList = await saveGrabOrder({ ...rec, printStatus: 'printed' });
      onOrdersChange(savedList);
      triggerHaptic('success');
      if (advanceNextAfter) {
        const nextSuf = nextSuffixForType(savedList, orderType);
        setSuffix(nextSuf);
        setNote('');
        setArrivalTime(nowThaiTime());
        notify('ok', `พิมพ์ ${getDisplayOrderCode(rec)} (${copies} ใบ) สำเร็จ — พร้อมเลขถัดไป ${nextSuf}`);
      } else {
        notify('ok', `ส่งพิมพ์ ${getDisplayOrderCode(rec)} (${copies} ชุด) สำเร็จแล้ว`);
      }
    } catch (err) {
      triggerHaptic('error');
      notify('err', err instanceof Error ? err.message : 'ส่งพิมพ์ไม่สำเร็จ');
    } finally {
      setIsPrinting(false);
    }
  };

  const handleAddToQueue = async () => {
    const rec = buildOrderToSave('pending');
    if (!rec) return;
    const saved = await saveGrabOrder(rec);
    onOrdersChange(saved);

    onBatchQueueChange((prev) => {
      const idx = prev.findIndex(
        (q) =>
          q.orderSnapshot.orderType === rec.orderType &&
          q.orderSnapshot.orderNumber.toLowerCase() === rec.orderNumber.toLowerCase() &&
          q.status !== 'printed'
      );
      if (idx >= 0) {
        return prev.map((q, i) => (i === idx ? { ...q, copies: q.copies + copies } : q));
      }
      return [
        ...prev,
        {
          id: `gbq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          orderId: rec.id,
          orderSnapshot: rec,
          copies,
          status: 'pending',
          addedAt: new Date().toISOString(),
        },
      ];
    });
    const nextSuf = nextSuffixForType(saved, orderType);
    setSuffix(nextSuf);
    setNote('');
    triggerHaptic('success');
    notify('ok', `เพิ่ม ${getDisplayOrderCode(rec)} เข้าคิวพิมพ์ แล้วเตรียมเลข ${nextSuf}`);
  };

  const buildPreviewCanvas = useCallback(
    async (profile: ThermalPrinterProfile) =>
      renderGrabOrderCanvas(quickDraftOrder, profile, bagTagFormatConfig, customPapers),
    [quickDraftOrder, bagTagFormatConfig, customPapers]
  );

  const recentSameTypeOrders = useMemo(
    () => orders.filter((o) => o.orderType === orderType).slice(0, 6),
    [orders, orderType]
  );

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : feedback.type === 'err'
              ? 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
              : 'bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          <span>{feedback.text}</span>
          <CheckCircle2 className="h-4 w-4 shrink-0" />
        </div>
      )}

          {/* Type Switcher */}
          <div className="grab-quickprint-type-switcher grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleSelectOrderType('GF')}
              className={`min-h-[52px] rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 text-left transition-all ${
                orderType === 'GF'
                  ? 'bg-[#065F46] text-white border-[#065F46] shadow-sm'
                  : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <UtensilsCrossed className="h-5 w-5 shrink-0" />
              <div>
                <div className="text-sm font-black">#GF · GrabFood</div>
                <div className={`text-[10px] ${orderType === 'GF' ? 'text-emerald-100' : 'text-slate-500'}`}>
                  พิมพ์ใบปะหน้าด่วน
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => handleSelectOrderType('GM')}
              className={`min-h-[52px] rounded-2xl border px-3.5 py-2.5 flex items-center gap-2.5 text-left transition-all ${
                orderType === 'GM'
                  ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm'
                  : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
              }`}
            >
              <ShoppingBag className="h-5 w-5 shrink-0" />
              <div>
                <div className="text-sm font-black">#GM · GrabMart</div>
                <div className={`text-[10px] ${orderType === 'GM' ? 'text-blue-100' : 'text-slate-500'}`}>
                  พิมพ์ใบปะหน้าด่วน
                </div>
              </div>
            </button>
          </div>

      {onSwitchToLabelDesigner && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={onSwitchToLabelDesigner}
            className="min-h-[46px] w-full sm:w-auto sm:min-w-[260px] inline-flex items-center justify-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-500/10 px-5 py-2.5 text-sm font-extrabold text-emerald-800 dark:text-emerald-300 shadow-sm"
          >
            <Sticker className="h-4 w-4" />
            ใบปะหน้าพร้อมพิมพ์
          </button>
        </div>
      )}

      <div className="grab-quickprint-layout grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* LEFT: Ultra-Fast Order Entry & Keypad */}
        <div className="grab-quickprint-entry-column lg:col-span-7 space-y-3">
          {/* Main Quick Card */}
          <div className="grab-quickprint-order-entry rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3.5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Zap className="h-4 w-4 text-amber-500" />
                <span className="text-sm font-extrabold text-slate-900 dark:text-white">
                  กรอกรหัสออเดอร์ด่วน
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handleQuickPasteGrab()}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                >
                  <ClipboardPaste className="h-3.5 w-3.5 text-emerald-600" /> วาง Grab
                </button>
                <button
                  type="button"
                  onClick={() => setShowNumpad((v) => !v)}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold"
                >
                  {showNumpad ? 'ซ่อนแป้น' : 'แป้นตัวเลข'}
                </button>
              </div>
            </div>

            {/* Prefix Mode + Big Code Input */}
            <div className="grid grid-cols-3 gap-1.5">
              {(['GF', 'GM', 'CUSTOM'] as const).map((pm) => (
                <button
                  key={pm}
                  type="button"
                  onClick={() => {
                    setPrefixMode(pm);
                    if (pm === 'GF' || pm === 'GM') setOrderType(pm);
                  }}
                  className={`min-h-[34px] rounded-xl border text-xs font-extrabold ${
                    prefixMode === pm
                      ? 'bg-[#065F46] text-white border-[#065F46]'
                      : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {pm === 'GF' ? 'GF-' : pm === 'GM' ? 'GM-' : 'กำหนดเอง'}
                </button>
              ))}
            </div>

            <div className="flex items-stretch gap-2">
              {prefixMode === 'CUSTOM' ? (
                <input
                  type="text"
                  value={customPrefix}
                  onChange={(e) => setCustomPrefix(e.target.value)}
                  className="w-24 rounded-xl bg-slate-900 text-white px-3 text-center font-mono text-base font-black"
                />
              ) : (
                <div className="px-3.5 rounded-xl bg-slate-900 text-white flex items-center justify-center font-mono text-lg font-black shrink-0">
                  #{activePrefix}
                </div>
              )}

              <input
                type="text"
                value={suffix}
                onChange={(e) => {
                  userEditedSuffixRef.current = true;
                  setSuffix(sanitizeSuffix(e.target.value, prefixMode));
                }}
                placeholder="เช่น 104 หรือ 002"
                className="flex-1 min-w-0 rounded-xl bg-slate-50 dark:bg-[#0B1120] border-2 border-emerald-600/70 px-3 py-2.5 font-mono text-2xl font-black text-slate-900 dark:text-white tracking-wider"
              />

              <button
                type="button"
                onClick={() => handleStepSuffix(1)}
                title="เพิ่มเลข +1"
                className="px-3 rounded-xl bg-emerald-500/15 text-[#065F46] dark:text-emerald-300 font-mono font-black text-sm shrink-0"
              >
                +1
              </button>
              <button
                type="button"
                onClick={() => {
                  setSuffix(nextSuffixForType(orders, orderType));
                  triggerHaptic('tap');
                }}
                title="รันเลขถัดไปอัตโนมัติ"
                className="px-3 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs font-bold inline-flex items-center gap-1 shrink-0"
              >
                <Hash className="h-3.5 w-3.5 text-emerald-600" /> ถัดไป
              </button>
            </div>

            {/* Fast Numeric Keypad for rapid one-thumb entry */}
            {showNumpad && (
              <div className="grid grid-cols-4 gap-1.5 pt-1">
                {['1', '2', '3', 'BACK', '4', '5', '6', 'CLEAR', '7', '8', '9', '0'].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => handleNumpadTap(k)}
                    className={`min-h-[42px] rounded-xl font-mono text-base font-black transition-transform active:scale-95 ${
                      k === 'CLEAR'
                        ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 text-xs font-sans font-extrabold'
                        : k === 'BACK'
                        ? 'bg-amber-500/12 text-amber-700 dark:text-amber-300 text-xs font-sans font-extrabold'
                        : 'bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white hover:border-emerald-500'
                    }`}
                  >
                    {k === 'BACK' ? '⌫ ลบ' : k === 'CLEAR' ? 'ล้าง' : k}
                  </button>
                ))}
              </div>
            )}

            {/* ปุ่มพิมพ์หลักอยู่ติดช่องเลขออเดอร์ เพื่อให้กดพิมพ์ได้ทันที */}
            <button
              type="button"
              disabled={isPrinting}
              onClick={() => void handleQuickPrintNow(true)}
              className={`w-full min-h-[54px] rounded-2xl ${
                orderType === 'GF' ? 'bg-[#065F46] hover:bg-emerald-700' : 'bg-[#1D4ED8] hover:bg-blue-700'
              } disabled:opacity-60 text-white text-base font-black inline-flex items-center justify-center gap-2 shadow-md`}
            >
              <Printer className="h-5 w-5" />
              <span>{isPrinting ? 'กำลังส่งพิมพ์...' : `พิมพ์ใบปะหน้าด่วน #${orderType}`}</span>
            </button>

            {/* Quick Recent Order Chips */}
            {recentSameTypeOrders.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="text-[10px] font-bold text-slate-500 shrink-0">ล่าสุด:</span>
                {recentSameTypeOrders.map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    onClick={() => {
                      setSuffix(sanitizeSuffix(o.orderNumber, o.orderType));
                      setPaymentMethod(o.paymentMethod || 'ไม่ระบุ');
                      setNote(o.notes || '');
                    }}
                    className="shrink-0 rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-700 dark:text-slate-200"
                  >
                    {getDisplayOrderCode(o)}
                  </button>
                ))}
              </div>
            )}

            {/* Payment Method 1-tap grid */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                วิธีชำระเงิน
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {GRAB_PAYMENT_METHODS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`min-h-[36px] rounded-xl border text-xs font-bold transition-colors ${
                      paymentMethod === m
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-600'
                        : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            {/* Time + Copies + Short Note */}
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
              <div className="sm:col-span-5">
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  คนขับมาถึงเวลา
                </label>
                <div className="flex gap-1">
                  <input
                    type="text"
                    value={arrivalTime}
                    onChange={(e) => setArrivalTime(e.target.value)}
                    className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 font-mono text-xs font-bold"
                  />
                  <button
                    type="button"
                    onClick={() => setArrivalTime(nowThaiTime())}
                    className="px-2 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-[10px] font-bold inline-flex items-center gap-0.5 shrink-0"
                  >
                    <Clock className="h-3 w-3 text-emerald-600" /> ตอนนี้
                  </button>
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="block text-[10px] font-bold text-slate-500 mb-1">จำนวนใบ</label>
                <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1">
                  <button
                    type="button"
                    onClick={() => setCopies((c) => Math.max(1, c - 1))}
                    className="px-2 py-0.5 font-black text-sm"
                  >
                    -
                  </button>
                  <span className="font-mono text-xs font-black">{copies} ใบ</span>
                  <button
                    type="button"
                    onClick={() => setCopies((c) => Math.min(20, c + 1))}
                    className="px-2 py-0.5 font-black text-sm"
                  >
                    +
                  </button>
                </div>
              </div>

              <div className="sm:col-span-4">
                <label className="block text-[10px] font-bold text-slate-500 mb-1">หมายเหตุสั้น</label>
                <input
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="เช่น แยกน้ำแข็ง / ไม่ใส่ช้อน"
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                />
              </div>
            </div>

            {onOpenFullBuilderWithOrder && (
              <div className="flex justify-between items-center pt-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => {
                    setSuffix('');
                    setNote('');
                    setPaymentMethod('ไม่ระบุ');
                  }}
                  className="text-slate-500 hover:text-rose-500 inline-flex items-center gap-1 font-bold"
                >
                  <Trash2 className="h-3.5 w-3.5" /> ล้างข้อมูล
                </button>
                <button
                  type="button"
                  onClick={() => onOpenFullBuilderWithOrder(quickDraftOrder)}
                  className="text-[#065F46] dark:text-emerald-400 font-extrabold hover:underline"
                >
                  เพิ่มรายการอาหาร/ราคาในหน้าสร้างออเดอร์เต็ม →
                </button>
              </div>
            )}
          </div>
        </div>

        {/* RIGHT: Live Paper-Scaled Preview + 1-Tap Quick Print Buttons */}
        <div className="grab-quickprint-preview-column lg:col-span-5 space-y-3">
          <div className="grab-quickprint-preview-card rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                ใบปะหน้าพร้อมพิมพ์ ({previewDims.w}×{previewDims.h} มม.)
              </span>
              <button
                type="button"
                onClick={() =>
                  setFormatConfig((p) => ({
                    ...p,
                    orientation: p.orientation === 'portrait' ? 'landscape' : 'portrait',
                  }))
                }
                className="rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-bold inline-flex items-center gap-1"
              >
                <RotateCw className="h-3 w-3 text-blue-500" />
                <span>{formatConfig.orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'}</span>
              </button>
            </div>

            {/* Quick Thermal Paper Size Strip */}
            <div className="grid grid-cols-4 gap-1.5">
              {GRAB_THERMAL_PAPER_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setFormatConfig((prev) => ({ ...prev, paperPresetId: p.id }))}
                  className={`min-h-[32px] rounded-xl border text-[11px] font-bold transition-colors ${
                    formatConfig.paperPresetId === p.id
                      ? 'bg-[#065F46] text-white border-[#065F46]'
                      : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Live High-DPI Canvas Preview */}
            <div className="rounded-2xl bg-slate-200/75 dark:bg-[#070B14] border border-slate-300 dark:border-slate-800 p-3 flex flex-col items-center justify-center min-h-[190px]">
              {previewUrl && (
                <div
                  className="bg-white shadow-md border border-slate-300 overflow-hidden"
                  style={{
                    width: `${Math.min(310, Math.max(155, Math.round(previewDims.w * 3.1)))}px`,
                  }}
                >
                  <img
                    src={previewUrl}
                    alt="ตัวอย่างป้ายพิมพ์ด่วนความคมชัดสูง"
                    className="w-full h-auto block"
                  />
                </div>
              )}
            </div>

            {/* 1-Tap Quick Print Action Buttons */}
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={isPrinting}
                  onClick={() => void handleQuickPrintNow(false)}
                  className="min-h-[42px] rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <Bluetooth className="h-3.5 w-3.5" /> พิมพ์ซ้ำเดิม
                </button>
                <button
                  type="button"
                  onClick={() => void handleAddToQueue()}
                  className="min-h-[42px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <ListPlus className="h-3.5 w-3.5" /> + เข้าคิว ({batchQueue.length})
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  className="min-h-[42px] rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs font-extrabold inline-flex items-center justify-center gap-1"
                >
                  <Eye className="h-3.5 w-3.5" /> PDF / PNG
                </button>
              </div>
            </div>
          </div>

          {/* Printer Quick Status Tip */}
          <div className="rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <Bluetooth
                className={`h-4 w-4 ${connectedPrinter ? 'text-emerald-500' : 'text-slate-400'}`}
              />
              <span className="font-bold text-slate-700 dark:text-slate-200">
                {connectedPrinter
                  ? `เชื่อมต่อแล้ว: ${connectedPrinter.deviceName}`
                  : 'ยังไม่ได้เชื่อมต่อเครื่องพิมพ์ BLE (กดพิมพ์เพื่อเชื่อมต่อ)'}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSuffix(nextSuffixForType(orders, orderType))}
              title="ซิงค์เลขถัดไป"
              aria-label="ซิงค์เลขถัดไป"
              className="p-1.5 rounded-lg text-slate-500 hover:text-emerald-600 transition-colors"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      <PrintPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`พิมพ์ด่วน ${getDisplayOrderCode(quickDraftOrder)}`}
        fileBaseName={`quick-${quickDraftOrder.orderType}-${quickDraftOrder.orderNumber.replace(/^#/, '')}`}
        defaultCopies={copies}
        buildSourceCanvas={buildPreviewCanvas}
        initialProfileOverride={effectiveProfileOverride}
        onPrintedSuccess={async () => {
          const rec = buildOrderToSave('printed');
          if (rec) {
            const next = await saveGrabOrder(rec);
            onOrdersChange(next);
          }
        }}
      />
    </div>
  );
};
