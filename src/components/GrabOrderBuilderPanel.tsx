import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Clock,
  Copy,
  Edit3,
  Eye,
  FileImage,
  FilePlus2,
  FileText,
  Hash,
  Layers,
  ListPlus,
  Minus,
  Plus,
  Printer,
  Receipt,
  RotateCcw,
  Save,
  Search,
  ShoppingBag,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {
  GrabBatchQueueItem,
  GrabDocumentStyle,
  GrabLabelFontSize,
  GrabLabelFormatConfig,
  GrabLabelMargin,
  GrabLabelOrientation,
  GrabOrderItem,
  GrabOrderRecord,
  GrabOrderType,
  GrabPaymentMethod,
  GrabPrefixMode,
  GrabPreviewMode,
  GrabThermalPaperPreset,
} from '../types/grabOrder';
import { ThermalPrinterProfile } from '../types/printer';
import {
  getActivePrinterState,
  printCanvasWithProfile,
} from '../utils/bluetoothPrinter';
import { formatTHB } from '../utils/calculatorEngine';
import {
  getDisplayOrderCode,
  renderGrabOrderCanvas,
} from '../utils/grabOrderExport';
import { parseGrabOrderText, runGrabOrderImageOcr } from '../utils/grabOrderOcr';
import {
  calculateGrabOrderTotals,
  deleteGrabCustomPaper,
  deleteGrabOrder,
  findDuplicateGrabOrder,
  GRAB_PAYMENT_METHODS,
  GRAB_THERMAL_PAPER_PRESETS,
  loadGrabCustomPapers,
  loadGrabLabelFormatConfig,
  resolveGrabPaperDimensions,
  saveGrabCustomPaper,
  saveGrabLabelFormatConfig,
  saveGrabOrder,
} from '../utils/grabOrderStorage';
import { triggerHaptic } from '../utils/haptics';
import {
  composeCanvasForThermalProfile,
  exportComposedCanvasAsPNG,
  exportJsPdfDocument,
} from '../utils/thermalRenderer';
import { PrintPreviewModal } from './PrintPreviewModal';

interface GrabOrderBuilderPanelProps {
  mode: 'builder' | 'history';
  shopName: string;
  orders: GrabOrderRecord[];
  onOrdersChange: (next: GrabOrderRecord[]) => void;
  activeProfile: ThermalPrinterProfile;
  batchQueue: GrabBatchQueueItem[];
  onBatchQueueChange: React.Dispatch<React.SetStateAction<GrabBatchQueueItem[]>>;
  draftOrderToLoad?: GrabOrderRecord | null;
  onDraftLoaded?: () => void;
  onEditOrderInBuilder?: (order: GrabOrderRecord) => void;
  onCreateReceiptFromOrder: (order: GrabOrderRecord) => void;
  backSignal?: number;
  onOverlayChange?: (open: boolean) => void;
}

type BuilderMobileTab = 'create' | 'label_print' | 'queue';

function nowDateTimeThai(): string {
  const d = new Date();
  return d.toLocaleString('th-TH', {
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function createEmptyItem(idx = 1): GrabOrderItem {
  return {
    id: `item-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 5)}`,
    name: '',
    quantity: 1,
    options: '',
    note: '',
  };
}

function splitOrderNumber(
  fullNumber: string,
  fallbackType: GrabOrderType
): { prefixMode: GrabPrefixMode; customPrefix: string; suffix: string } {
  const clean = fullNumber.replace(/^#/, '').trim();
  const upper = clean.toUpperCase();
  if (upper.startsWith('GF-')) {
    return { prefixMode: 'GF', customPrefix: '', suffix: clean.slice(3) };
  }
  if (upper.startsWith('GM-')) {
    return { prefixMode: 'GM', customPrefix: '', suffix: clean.slice(3) };
  }
  const dashIdx = clean.indexOf('-');
  if (dashIdx > 0) {
    return {
      prefixMode: 'CUSTOM',
      customPrefix: clean.slice(0, dashIdx + 1),
      suffix: clean.slice(dashIdx + 1),
    };
  }
  return {
    prefixMode: fallbackType,
    customPrefix: '',
    suffix: clean,
  };
}

function sanitizeSuffixInput(raw: string, mode: GrabPrefixMode): string {
  let clean = raw.replace(/^#/, '');
  if (mode === 'GF') {
    clean = clean.replace(/^GF[-\s]?/i, '');
  } else if (mode === 'GM') {
    clean = clean.replace(/^GM[-\s]?/i, '');
  }
  return clean;
}

function suggestNextOrderSuffix(orders: GrabOrderRecord[], type: GrabOrderType): string {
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

export const GrabOrderBuilderPanel: React.FC<GrabOrderBuilderPanelProps> = ({
  mode,
  shopName,
  orders,
  onOrdersChange,
  activeProfile,
  batchQueue,
  onBatchQueueChange,
  draftOrderToLoad,
  onDraftLoaded,
  onEditOrderInBuilder,
  onCreateReceiptFromOrder,
  backSignal = 0,
  onOverlayChange,
}) => {
  // Mobile Sub-Tab inside Builder
  const [mobileTab, setMobileTab] = useState<BuilderMobileTab>('create');

  // Builder Form State
  const [editingId, setEditingId] = useState<string | null>(null);
  const [orderType, setOrderType] = useState<GrabOrderType>('GF');
  const [prefixMode, setPrefixMode] = useState<GrabPrefixMode>('GF');
  const [customPrefix, setCustomPrefix] = useState<string>('ORD-');
  const [orderSuffix, setOrderSuffix] = useState<string>('002');
  const [formShopName, setFormShopName] = useState<string>(shopName || 'ร้านค้าของฉัน');
  const [customerName, setCustomerName] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<GrabPaymentMethod>('ไม่ระบุ');
  const [driverArrivalTime, setDriverArrivalTime] = useState<string>(() => nowDateTimeThai());
  const [items, setItems] = useState<GrabOrderItem[]>([createEmptyItem(1)]);
  const [showItemsSection, setShowItemsSection] = useState<boolean>(true);
  const [discountInput, setDiscountInput] = useState<string>('');
  const [manualSubtotalInput, setManualSubtotalInput] = useState<string>('');
  const [manualNetTotalInput, setManualNetTotalInput] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  // Label Format Settings
  const [formatConfig, setFormatConfig] = useState<GrabLabelFormatConfig>(() =>
    loadGrabLabelFormatConfig()
  );
  const [customPapers, setCustomPapers] = useState<GrabThermalPaperPreset[]>(() =>
    loadGrabCustomPapers()
  );
  const [selectedLabelOrderId, setSelectedLabelOrderId] = useState<string>('__CURRENT__');
  const [previewMode, setPreviewMode] = useState<GrabPreviewMode>('real');
  const [livePreviewUrl, setLivePreviewUrl] = useState<string>('');
  const [livePreviewDims, setLivePreviewDims] = useState<{ widthMm: number; heightMm: number }>({
    widthMm: 96,
    heightMm: 58,
  });

  const [customPaperModalOpen, setCustomPaperModalOpen] = useState<boolean>(false);
  const [customPaperName, setCustomPaperName] = useState<string>('');
  const [customPaperWidth, setCustomPaperWidth] = useState<string>('70');
  const [customPaperHeight, setCustomPaperHeight] = useState<string>('50');
  const [customPaperMode, setCustomPaperMode] = useState<'label' | 'continuous'>('label');

  // OCR / Text Import Review State
  const [ocrStatus, setOcrStatus] = useState<{ running: boolean; pct: number; text: string }>({
    running: false,
    pct: 0,
    text: '',
  });
  const [ocrImageUrl, setOcrImageUrl] = useState<string>('');
  const [ocrRawText, setOcrRawText] = useState<string>('');
  const [ocrConfidenceNote, setOcrConfidenceNote] = useState<string>('');
  const [ocrNeedsReview, setOcrNeedsReview] = useState<boolean>(false);
  const [ocrConfirmed, setOcrConfirmed] = useState<boolean>(false);
  const [pasteBoxOpen, setPasteBoxOpen] = useState<boolean>(false);
  const [pastedText, setPastedText] = useState<string>('');

  // History Filters & Detail Modal
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | GrabOrderType>('ALL');
  const [detailOrder, setDetailOrder] = useState<GrabOrderRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  // Preview Modal & Batch Printing
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [previewOrder, setPreviewOrder] = useState<GrabOrderRecord | null>(null);
  const [previewDocStyleOverride, setPreviewDocStyleOverride] = useState<
    GrabDocumentStyle | undefined
  >(undefined);
  const [isBatchPrinting, setIsBatchPrinting] = useState<boolean>(false);
  const cancelBatchRef = useRef<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(
    null
  );

  const notify = useCallback((type: 'ok' | 'err' | 'info', text: string) => {
    setFeedback({ type, text });
  }, []);

  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 4500);
    return () => clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    saveGrabLabelFormatConfig(formatConfig);
  }, [formatConfig]);

  useEffect(() => {
    onOverlayChange?.(previewOpen || customPaperModalOpen || Boolean(detailOrder));
  }, [previewOpen, customPaperModalOpen, detailOrder, onOverlayChange]);

  const prevBackRef = useRef<number>(backSignal);
  useEffect(() => {
    if (backSignal === prevBackRef.current) return;
    prevBackRef.current = backSignal;
    if (previewOpen) {
      setPreviewOpen(false);
    } else if (customPaperModalOpen) {
      setCustomPaperModalOpen(false);
    } else if (detailOrder) {
      setDetailOrder(null);
    }
  }, [backSignal, previewOpen, customPaperModalOpen, detailOrder]);

  // Derived active prefix & full order number
  const activePrefixDisplay = useMemo(() => {
    if (prefixMode === 'GF') return 'GF-';
    if (prefixMode === 'GM') return 'GM-';
    return customPrefix.trim() || 'ORD-';
  }, [prefixMode, customPrefix]);

  const fullOrderNumber = useMemo(() => {
    const suf = orderSuffix.trim();
    if (!suf) return '';
    return `${activePrefixDisplay}${suf}`;
  }, [activePrefixDisplay, orderSuffix]);

  const parseOptionalMoney = (raw: string): number | undefined => {
    const trimmed = raw.trim();
    if (!trimmed) return undefined;
    const val = parseFloat(trimmed.replace(/,/g, ''));
    return Number.isFinite(val) ? val : undefined;
  };

  // Automatic Qty & Totals Calculation from Items
  const autoTotals = useMemo(
    () => calculateGrabOrderTotals(items, parseOptionalMoney(discountInput)),
    [items, discountInput]
  );

  const effectiveSubtotal = autoTotals.hasPricing
    ? autoTotals.subtotal
    : parseOptionalMoney(manualSubtotalInput);
  const effectiveDiscount = parseOptionalMoney(discountInput);
  const effectiveNetTotal = autoTotals.hasPricing
    ? autoTotals.netTotal
    : parseOptionalMoney(manualNetTotalInput);

  // Load draft when editing or duplicating from history
  useEffect(() => {
    if (!draftOrderToLoad) return;
    setEditingId(draftOrderToLoad.id || null);
    setOrderType(draftOrderToLoad.orderType);
    const split = splitOrderNumber(draftOrderToLoad.orderNumber, draftOrderToLoad.orderType);
    setPrefixMode(draftOrderToLoad.prefixMode || split.prefixMode);
    setCustomPrefix(draftOrderToLoad.customPrefix || split.customPrefix || 'ORD-');
    setOrderSuffix(split.suffix);
    setFormShopName(draftOrderToLoad.shopName || shopName || 'ร้านค้าของฉัน');
    setCustomerName(draftOrderToLoad.customerName || '');
    setPaymentMethod(draftOrderToLoad.paymentMethod || 'ไม่ระบุ');
    setDriverArrivalTime(
      draftOrderToLoad.driverArrivalTime || draftOrderToLoad.orderDateTime || nowDateTimeThai()
    );
    setItems(
      draftOrderToLoad.items.length > 0
        ? draftOrderToLoad.items.map((it) => ({ ...it }))
        : [createEmptyItem(1)]
    );
    setShowItemsSection(true);
    setDiscountInput(
      draftOrderToLoad.discount !== undefined ? String(draftOrderToLoad.discount) : ''
    );
    setManualSubtotalInput(
      draftOrderToLoad.subtotal !== undefined ? String(draftOrderToLoad.subtotal) : ''
    );
    setManualNetTotalInput(
      draftOrderToLoad.netTotal !== undefined ? String(draftOrderToLoad.netTotal) : ''
    );
    setNotes(draftOrderToLoad.notes || '');
    setOcrNeedsReview(false);
    setOcrConfirmed(false);
    setOcrImageUrl('');
    setOcrRawText(draftOrderToLoad.ocrRawText || '');
    setOcrConfidenceNote(draftOrderToLoad.ocrConfidenceNote || '');
    setSelectedLabelOrderId(draftOrderToLoad.id || '__CURRENT__');
    setMobileTab('create');
    onDraftLoaded?.();
  }, [draftOrderToLoad, shopName, onDraftLoaded]);

  const duplicateMatch = useMemo(
    () => findDuplicateGrabOrder(orders, orderType, fullOrderNumber, editingId || undefined),
    [orders, orderType, fullOrderNumber, editingId]
  );

  // Build snapshot
  const buildDraftSnapshot = useCallback((): GrabOrderRecord => {
    const validItems = items
      .filter((it) => it.name.trim().length > 0)
      .map((it) => {
        const qty = Math.max(1, Math.round(Number(it.quantity) || 1));
        const unitPrice =
          it.unitPrice !== undefined && Number.isFinite(it.unitPrice) ? it.unitPrice : undefined;
        const totalPrice =
          it.totalPrice !== undefined && Number.isFinite(it.totalPrice)
            ? it.totalPrice
            : unitPrice !== undefined
            ? Number((unitPrice * qty).toFixed(2))
            : undefined;
        return {
          ...it,
          name: it.name.trim(),
          quantity: qty,
          unitPrice,
          totalPrice,
          options: it.options?.trim() || undefined,
          note: it.note?.trim() || undefined,
        };
      });

    const existing = editingId ? orders.find((o) => o.id === editingId) : undefined;
    const now = new Date().toISOString();

    return {
      id: existing ? existing.id : `grab-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      orderType,
      prefixMode,
      customPrefix: prefixMode === 'CUSTOM' ? activePrefixDisplay : undefined,
      orderNumber: fullOrderNumber || `${activePrefixDisplay}---`,
      shopName: formShopName.trim() || shopName || 'ร้านค้าของฉัน',
      customerName: customerName.trim() || undefined,
      paymentMethod,
      driverArrivalTime: driverArrivalTime.trim() || nowDateTimeThai(),
      printStatus: existing?.printStatus || 'pending',
      items: validItems,
      totalQuantity: validItems.reduce((acc, it) => acc + it.quantity, 0),
      subtotal: effectiveSubtotal,
      discount: effectiveDiscount,
      netTotal: effectiveNetTotal,
      notes: notes.trim() || undefined,
      orderDateTime: driverArrivalTime.trim() || nowDateTimeThai(),
      source: ocrNeedsReview || ocrRawText ? 'ocr' : 'manual',
      ocrRawText: ocrRawText || undefined,
      ocrConfidenceNote: ocrConfidenceNote || undefined,
      createdAt: existing ? existing.createdAt : now,
      updatedAt: now,
    };
  }, [
    items,
    editingId,
    orders,
    orderType,
    prefixMode,
    activePrefixDisplay,
    fullOrderNumber,
    formShopName,
    shopName,
    customerName,
    paymentMethod,
    driverArrivalTime,
    effectiveSubtotal,
    effectiveDiscount,
    effectiveNetTotal,
    notes,
    ocrNeedsReview,
    ocrRawText,
    ocrConfidenceNote,
  ]);

  const validateAndBuildForSave = (): GrabOrderRecord | null => {
    if (!orderSuffix.trim()) {
      notify('err', 'กรุณากรอกเลขต่อท้ายออเดอร์ (เช่น 104 หรือ 002)');
      triggerHaptic('error');
      return null;
    }
    if (ocrNeedsReview && !ocrConfirmed) {
      notify('err', 'กรุณาตรวจสอบข้อมูลจาก OCR แล้วติ๊ก "ยืนยันข้อมูลออเดอร์ถูกต้อง" ก่อนบันทึก');
      triggerHaptic('error');
      return null;
    }
    return buildDraftSnapshot();
  };

  const handleSelectMainOrderType = (nextType: GrabOrderType) => {
    setOrderType(nextType);
    if (prefixMode !== 'CUSTOM') {
      setPrefixMode(nextType);
    }
    triggerHaptic('tap');
  };

  const resetForm = (nextType: GrabOrderType = orderType, prefillNext = false) => {
    setEditingId(null);
    setOrderType(nextType);
    setPrefixMode(nextType);
    setOrderSuffix(prefillNext ? suggestNextOrderSuffix(orders, nextType) : '');
    setFormShopName(shopName || 'ร้านค้าของฉัน');
    setCustomerName('');
    setPaymentMethod('ไม่ระบุ');
    setDriverArrivalTime(nowDateTimeThai());
    setItems([createEmptyItem(1)]);
    setDiscountInput('');
    setManualSubtotalInput('');
    setManualNetTotalInput('');
    setNotes('');
    setOcrNeedsReview(false);
    setOcrConfirmed(false);
    setOcrImageUrl('');
    setOcrRawText('');
    setOcrConfidenceNote('');
    setSelectedLabelOrderId('__CURRENT__');
    notify(
      'info',
      prefillNext
        ? `เริ่มออเดอร์ใหม่ #${nextType} พร้อมเลขถัดไป`
        : `ล้างข้อมูลฟอร์ม #${nextType} เรียบร้อยแล้ว`
    );
  };

  const handleSaveOrder = async (
    afterAction: 'stay' | 'label_tab' | 'new_order' = 'stay'
  ): Promise<GrabOrderRecord | null> => {
    const record = validateAndBuildForSave();
    if (!record) return null;
    const next = await saveGrabOrder(record);
    onOrdersChange(next);
    triggerHaptic('success');

    if (afterAction === 'new_order') {
      setEditingId(null);
      setOrderSuffix(suggestNextOrderSuffix(next, record.orderType));
      setCustomerName('');
      setDriverArrivalTime(nowDateTimeThai());
      setItems([createEmptyItem(1)]);
      setDiscountInput('');
      setManualSubtotalInput('');
      setManualNetTotalInput('');
      setNotes('');
      setOcrNeedsReview(false);
      setOcrConfirmed(false);
      setOcrImageUrl('');
      setOcrRawText('');
      setOcrConfidenceNote('');
      setSelectedLabelOrderId(record.id);
      notify(
        'ok',
        `บันทึกออเดอร์ #${record.orderType} (${getDisplayOrderCode(record)}) แล้ว — พร้อมกรอกออเดอร์ถัดไป`
      );
      return record;
    }

    setEditingId(record.id);
    setSelectedLabelOrderId(record.id);
    setPreviewMode('real');
    notify('ok', `บันทึกออเดอร์ #${record.orderType} (${getDisplayOrderCode(record)}) เรียบร้อยแล้ว`);
    if (afterAction === 'label_tab') {
      setMobileTab('label_print');
    }
    return record;
  };

  const applyParsedOrderToForm = (parsed: ReturnType<typeof parseGrabOrderText>, sourceLabel: string) => {
    setOrderType(parsed.orderType);
    setPrefixMode(parsed.orderType);
    if (parsed.orderSuffix) {
      setOrderSuffix(sanitizeSuffixInput(parsed.orderSuffix, parsed.orderType));
    } else if (parsed.orderNumber) {
      const split = splitOrderNumber(parsed.orderNumber, parsed.orderType);
      setOrderSuffix(sanitizeSuffixInput(split.suffix, parsed.orderType));
    }
    if (parsed.shopName) setFormShopName(parsed.shopName);
    if (parsed.customerName) setCustomerName(parsed.customerName);
    if (parsed.paymentMethod) setPaymentMethod(parsed.paymentMethod);
    if (parsed.driverArrivalTime) setDriverArrivalTime(parsed.driverArrivalTime);
    if (parsed.items.length > 0) {
      setItems(parsed.items);
      setShowItemsSection(true);
    }
    if (parsed.subtotal !== undefined) setManualSubtotalInput(String(parsed.subtotal));
    if (parsed.discount !== undefined) setDiscountInput(String(parsed.discount));
    if (parsed.netTotal !== undefined) setManualNetTotalInput(String(parsed.netTotal));
    if (parsed.notes) setNotes(parsed.notes);

    setOcrRawText(parsed.rawText);
    setOcrConfidenceNote(parsed.confidenceNote);
    setOcrNeedsReview(true);
    setOcrConfirmed(false);
    triggerHaptic('success');
    notify('info', `${sourceLabel} กรุณาตรวจสอบข้อมูลก่อนกดบันทึก`);
  };

  const handlePasteFromClipboardGrab = async () => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.readText === 'function') {
        const txt = await navigator.clipboard.readText();
        if (txt && txt.trim()) {
          setPastedText(txt);
          const parsed = parseGrabOrderText(txt, formShopName || shopName);
          applyParsedOrderToForm(parsed, 'วางข้อมูลจากคลิปบอร์ด Grab แล้ว');
          return;
        }
      }
      setPasteBoxOpen(true);
      notify('info', 'กรุณาวางข้อความออเดอร์ Grab ลงในช่องด้านล่าง');
    } catch {
      setPasteBoxOpen(true);
      notify('info', 'เบราว์เซอร์จำกัดการอ่านคลิปบอร์ดอัตโนมัติ กรุณากดวางในช่องข้อความ');
    }
  };

  const handleParsePastedText = () => {
    if (!pastedText.trim()) return;
    const parsed = parseGrabOrderText(pastedText, formShopName || shopName);
    applyParsedOrderToForm(parsed, 'แยกข้อมูลจากข้อความ Grab แล้ว');
    setPasteBoxOpen(false);
  };

  const handleUploadOcrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const previewReader = new FileReader();
    previewReader.onload = () => setOcrImageUrl(String(previewReader.result || ''));
    previewReader.readAsDataURL(file);

    setOcrStatus({ running: true, pct: 5, text: 'กำลังเริ่มระบบอ่านภาพ OCR...' });
    try {
      const parsed = await runGrabOrderImageOcr(
        file,
        formShopName || shopName,
        (pct, statusText) => {
          setOcrStatus({ running: true, pct, text: statusText });
        }
      );
      applyParsedOrderToForm(parsed, 'อ่านภาพ OCR เสร็จสิ้น');
    } catch (err) {
      triggerHaptic('error');
      setOcrNeedsReview(true);
      setOcrConfirmed(false);
      setOcrConfidenceNote(
        'ไม่สามารถโหลดชุดภาษา OCR ได้ (อาจอยู่ในโหมดออฟไลน์) กรุณากรอกหรือวางข้อความออเดอร์เพื่อแก้ไขด้วยตนเอง'
      );
      notify('err', err instanceof Error ? err.message : 'อ่านภาพ OCR ไม่สำเร็จ');
    } finally {
      setOcrStatus({ running: false, pct: 0, text: '' });
    }
  };

  // Item CRUD helpers with bidirectional price/total calculation
  const updateItemRow = (id: string, patch: Partial<GrabOrderItem>) => {
    setItems((prev) =>
      prev.map((x) => {
        if (x.id !== id) return x;
        const merged = { ...x, ...patch };
        const qty = Math.max(1, Math.round(Number(merged.quantity) || 1));
        merged.quantity = qty;
        if ('totalPrice' in patch && !('unitPrice' in patch)) {
          if (merged.totalPrice !== undefined && Number.isFinite(merged.totalPrice)) {
            merged.unitPrice = Number((merged.totalPrice / qty).toFixed(2));
          } else {
            merged.unitPrice = undefined;
          }
        } else if ('unitPrice' in patch || 'quantity' in patch) {
          if (merged.unitPrice !== undefined && Number.isFinite(merged.unitPrice)) {
            merged.totalPrice = Number((merged.unitPrice * qty).toFixed(2));
          }
        }
        return merged;
      })
    );
  };

  // Active thermal paper preset & resolved dimensions
  const allPaperPresets = useMemo(
    () => [...GRAB_THERMAL_PAPER_PRESETS, ...customPapers],
    [customPapers]
  );

  const activePaperPreset = useMemo(
    () =>
      allPaperPresets.find((p) => p.id === formatConfig.paperPresetId) ||
      GRAB_THERMAL_PAPER_PRESETS[0],
    [allPaperPresets, formatConfig.paperPresetId]
  );

  const resolvedPaperDims = useMemo(
    () => resolveGrabPaperDimensions(activePaperPreset, formatConfig.orientation),
    [activePaperPreset, formatConfig.orientation]
  );

  // Build PrinterProfile override synced with Format Settings
  const effectiveLabelProfileOverride = useMemo<Partial<ThermalPrinterProfile>>(() => {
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
      paperPreset: presetMap[activePaperPreset.id] || 'custom',
      paperMode:
        formatConfig.documentStyle === 'bag_tag' || formatConfig.orientation === 'landscape'
          ? 'label'
          : activePaperPreset.mode,
      paperWidthMm: resolvedPaperDims.widthMm,
      paperHeightMm: resolvedPaperDims.heightMm,
      orientation: formatConfig.orientation,
      marginTopMm: marginMm,
      marginBottomMm: marginMm,
      marginLeftMm: marginMm,
      marginRightMm: marginMm,
      fontScale,
      autoFitMode:
        formatConfig.documentStyle === 'bag_tag' ||
        activePaperPreset.mode === 'label' ||
        formatConfig.orientation === 'landscape'
          ? 'fit_printable'
          : 'fit_width',
      maintainAspectRatio: true,
    };
  }, [formatConfig, activePaperPreset.id, activePaperPreset.mode, resolvedPaperDims]);

  // Order object used for Label Preview Card
  const currentDraftSnapshot = useMemo(() => buildDraftSnapshot(), [buildDraftSnapshot]);

  const activePreviewOrder = useMemo<GrabOrderRecord>(() => {
    if (previewMode === 'sample') {
      return {
        id: 'sample-preview',
        orderType,
        prefixMode: orderType,
        orderNumber: orderType === 'GM' ? 'GM-002' : 'GF-002',
        shopName: formShopName || 'ร้านค้าของฉัน',
        paymentMethod: 'อื่นๆ',
        driverArrivalTime: '06/12/69 21:23',
        printStatus: 'pending',
        items: [],
        orderDateTime: '06/12/69 21:23',
        source: 'manual',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }
    if (previewMode === 'test') {
      return {
        id: 'test-preview',
        orderType,
        prefixMode: orderType,
        orderNumber: `${orderType}-TEST`,
        shopName: formShopName || 'ร้านค้าของฉัน',
        paymentMethod: 'GrabPay',
        driverArrivalTime: nowDateTimeThai(),
        printStatus: 'pending',
        items: [{ id: 't1', name: 'ทดสอบขนาดตัวอักษรและระยะขอบ', quantity: 1 }],
        notes: `ทดสอบกระดาษ ${resolvedPaperDims.widthMm}×${resolvedPaperDims.heightMm} มม. (${activePaperPreset.dots} dots)`,
        orderDateTime: nowDateTimeThai(),
        source: 'manual',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    }

    if (selectedLabelOrderId !== '__CURRENT__') {
      const found = orders.find((o) => o.id === selectedLabelOrderId);
      if (found) return found;
    }
    return currentDraftSnapshot;
  }, [
    previewMode,
    orderType,
    formShopName,
    resolvedPaperDims,
    activePaperPreset.dots,
    selectedLabelOrderId,
    orders,
    currentDraftSnapshot,
  ]);

  // Real-time WYSIWYG Canvas Preview — re-renders whenever paper size, orientation, font, margin, or order changes!
  useEffect(() => {
    if (mode !== 'builder') return;
    let cancelled = false;
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...activeProfile,
        ...effectiveLabelProfileOverride,
      };
      const rawCanvas = renderGrabOrderCanvas(
        activePreviewOrder,
        mergedProfile,
        formatConfig,
        customPapers
      );
      const composed = composeCanvasForThermalProfile(rawCanvas, mergedProfile, 16);
      if (!cancelled) {
        setLivePreviewDims({
          widthMm: composed.dims.pageWidthMm,
          heightMm: composed.dims.pageHeightMm,
        });
        setLivePreviewUrl(composed.canvas.toDataURL('image/png'));
      }
    } catch {
      // Fallback safely
    }
    return () => {
      cancelled = true;
    };
  }, [mode, activePreviewOrder, activeProfile, effectiveLabelProfileOverride, formatConfig, customPapers]);

  // Quick update payment method from preview panel
  const handleQuickPaymentChange = async (method: GrabPaymentMethod) => {
    if (selectedLabelOrderId === '__CURRENT__' || selectedLabelOrderId === editingId) {
      setPaymentMethod(method);
    }
    if (selectedLabelOrderId !== '__CURRENT__' && previewMode === 'real') {
      const target = orders.find((o) => o.id === selectedLabelOrderId);
      if (target) {
        const updated = { ...target, paymentMethod: method, updatedAt: new Date().toISOString() };
        const next = await saveGrabOrder(updated);
        onOrdersChange(next);
      }
    }
    triggerHaptic('tap');
  };

  const handleToggleOrderPrintStatus = async (order: GrabOrderRecord) => {
    const nextStatus = order.printStatus === 'printed' ? 'pending' : 'printed';
    const updated: GrabOrderRecord = {
      ...order,
      printStatus: nextStatus,
      updatedAt: new Date().toISOString(),
    };
    const next = await saveGrabOrder(updated);
    onOrdersChange(next);
    triggerHaptic('tap');
    notify(
      'info',
      `อัปเดตสถานะ #${order.orderNumber} เป็น "${nextStatus === 'printed' ? 'พิมพ์แล้ว' : 'รอพิมพ์'}"`
    );
  };

  const handleOpenPreview = (
    targetOrder: GrabOrderRecord,
    docStyle?: GrabDocumentStyle
  ) => {
    setPreviewOrder(targetOrder);
    setPreviewDocStyleOverride(docStyle);
    setPreviewOpen(true);
  };

  const handleOpenPreviewFromCurrentForm = () => {
    const record = validateAndBuildForSave();
    if (!record) return;
    handleOpenPreview(record, formatConfig.documentStyle);
  };

  const handleExportQuickBagTagPng = async (targetOrder: GrabOrderRecord) => {
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...activeProfile,
        ...effectiveLabelProfileOverride,
      };
      const canvas = renderGrabOrderCanvas(
        targetOrder,
        mergedProfile,
        formatConfig,
        customPapers
      );
      const composed = composeCanvasForThermalProfile(canvas, mergedProfile, 8);
      await exportComposedCanvasAsPNG(
        composed.canvas,
        `grab-${targetOrder.orderType}-${targetOrder.orderNumber.replace(/^#/, '')}`
      );
      triggerHaptic('success');
      notify('ok', 'ส่งออกภาพ PNG ใบปะหน้าเรียบร้อยแล้ว');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'ส่งออก PNG ไม่สำเร็จ');
    }
  };

  const handleExportQuickBagTagPdf = async (targetOrder: GrabOrderRecord) => {
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...activeProfile,
        ...effectiveLabelProfileOverride,
      };
      const canvas = renderGrabOrderCanvas(
        targetOrder,
        mergedProfile,
        formatConfig,
        customPapers
      );
      const composed = composeCanvasForThermalProfile(canvas, mergedProfile, 8);
      const pw = composed.dims.pageWidthMm;
      const ph = composed.dims.pageHeightMm;
      const orient = pw >= ph ? 'landscape' : 'portrait';
      const doc = new jsPDF({ orientation: orient, unit: 'mm', format: [pw, ph] });
      doc.addImage(composed.canvas.toDataURL('image/png'), 'PNG', 0, 0, pw, ph, undefined, 'FAST');
      await exportJsPdfDocument(
        doc,
        `grab-${targetOrder.orderType}-${targetOrder.orderNumber.replace(/^#/, '')}.pdf`
      );
      triggerHaptic('success');
      notify('ok', 'ส่งออก PDF ใบปะหน้าเรียบร้อยแล้ว');
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'ส่งออก PDF ไม่สำเร็จ');
    }
  };

  const handleAddRecordToBatchQueue = (record: GrabOrderRecord) => {
    const existingPending = batchQueue.find(
      (q) =>
        q.orderSnapshot.orderType === record.orderType &&
        q.orderSnapshot.orderNumber.toLowerCase() === record.orderNumber.toLowerCase() &&
        q.status !== 'printed'
    );

    if (existingPending) {
      onBatchQueueChange((prev) =>
        prev.map((q) => (q.id === existingPending.id ? { ...q, copies: q.copies + 1 } : q))
      );
      notify(
        'info',
        `ออเดอร์ #${record.orderNumber} อยู่ในคิวแล้ว — เพิ่มจำนวนเป็น ${existingPending.copies + 1} ชุด`
      );
      return;
    }

    const queueItem: GrabBatchQueueItem = {
      id: `gbq-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      orderId: record.id,
      orderSnapshot: record,
      copies: 1,
      status: 'pending',
    };
    onBatchQueueChange((prev) => [...prev, queueItem]);
    triggerHaptic('success');
    notify('ok', `เพิ่มออเดอร์ #${record.orderType} (${getDisplayOrderCode(record)}) เข้าคิวพิมพ์แล้ว`);
  };

  const handleAddCurrentToQueue = async () => {
    const record = await handleSaveOrder('stay');
    if (!record) return;
    handleAddRecordToBatchQueue(record);
  };

  const handleCreateReceiptFromCurrent = async () => {
    const record = await handleSaveOrder('stay');
    if (!record) return;
    if (record.items.length === 0) {
      notify('info', 'บันทึกป้ายออเดอร์แล้ว (หมายเหตุ: กรุณาเพิ่มรายการสินค้าอย่างน้อย 1 รายการเพื่อออกใบเสร็จ)');
      return;
    }
    onCreateReceiptFromOrder(record);
  };

  const handleAddCustomPaper = (e: React.FormEvent) => {
    e.preventDefault();
    const w = parseInt(customPaperWidth, 10);
    const h = parseInt(customPaperHeight, 10);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w < 20 || h < 15) {
      notify('err', 'กรุณาระบุความกว้าง ≥ 20 มม. และความสูง ≥ 15 มม.');
      return;
    }
    const nextList = saveGrabCustomPaper({
      label: customPaperName.trim() || `${w} × ${h} มม.`,
      widthMm: w,
      heightMm: h,
      mode: customPaperMode,
    });
    setCustomPapers(nextList);
    const created = nextList[nextList.length - 1];
    if (created) {
      setFormatConfig((prev) => ({ ...prev, paperPresetId: created.id }));
    }
    setCustomPaperModalOpen(false);
    setCustomPaperName('');
    triggerHaptic('success');
    notify('ok', `เพิ่มขนาดกระดาษ ${created?.label} เรียบร้อยแล้ว`);
  };

  const handlePrintBatchQueueBle = async () => {
    const pendingItems = batchQueue.filter((q) => q.status === 'pending' || q.status === 'error');
    if (pendingItems.length === 0) {
      notify('info', 'ไม่มีรายการสถานะรอพิมพ์ในคิว');
      return;
    }
    if (!getActivePrinterState()) {
      notify('err', 'กรุณาเชื่อมต่อเครื่องพิมพ์ Bluetooth BLE ในแท็บเครื่องพิมพ์ก่อนพิมพ์คิว');
      triggerHaptic('error');
      return;
    }

    const mergedProfile: ThermalPrinterProfile = {
      ...activeProfile,
      ...effectiveLabelProfileOverride,
    };

    cancelBatchRef.current = false;
    setIsBatchPrinting(true);
    for (const entry of pendingItems) {
      if (cancelBatchRef.current) break;
      onBatchQueueChange((prev) =>
        prev.map((q) => (q.id === entry.id ? { ...q, status: 'printing', errorMessage: undefined } : q))
      );
      try {
        const raw = renderGrabOrderCanvas(
          entry.orderSnapshot,
          mergedProfile,
          formatConfig,
          customPapers
        );
        const composed = composeCanvasForThermalProfile(raw, mergedProfile, 8);
        await printCanvasWithProfile(
          composed.canvas,
          mergedProfile,
          entry.copies,
          () => cancelBatchRef.current
        );
        onBatchQueueChange((prev) =>
          prev.map((q) => (q.id === entry.id ? { ...q, status: 'printed' } : q))
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'ส่งพิมพ์ไม่สำเร็จ';
        onBatchQueueChange((prev) =>
          prev.map((q) => (q.id === entry.id ? { ...q, status: 'error', errorMessage: msg } : q))
        );
        if (cancelBatchRef.current) break;
      }
    }
    setIsBatchPrinting(false);
    triggerHaptic(cancelBatchRef.current ? 'tap' : 'success');
    notify(
      cancelBatchRef.current ? 'info' : 'ok',
      cancelBatchRef.current ? 'ยกเลิกการพิมพ์คิวที่เหลือแล้ว' : 'ดำเนินการพิมพ์คิวออเดอร์เสร็จสิ้น'
    );
  };

  const handleExportBatchPdf = async () => {
    if (batchQueue.length === 0) return;
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...activeProfile,
        ...effectiveLabelProfileOverride,
      };
      const firstCanvas = composeCanvasForThermalProfile(
        renderGrabOrderCanvas(batchQueue[0].orderSnapshot, mergedProfile, formatConfig, customPapers),
        mergedProfile,
        16
      );
      const firstW = firstCanvas.dims.pageWidthMm;
      const firstH = firstCanvas.dims.pageHeightMm;
      const doc = new jsPDF({
        orientation: firstW >= firstH ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [firstW, firstH],
      });

      let firstPage = true;
      for (const entry of batchQueue) {
        const raw = renderGrabOrderCanvas(
          entry.orderSnapshot,
          mergedProfile,
          formatConfig,
          customPapers
        );
        const composed = composeCanvasForThermalProfile(raw, mergedProfile, 16);
        const pw = composed.dims.pageWidthMm;
        const ph = composed.dims.pageHeightMm;
        const imgData = composed.canvas.toDataURL('image/png');
        const orient = pw >= ph ? 'landscape' : 'portrait';
        for (let c = 0; c < entry.copies; c++) {
          if (!firstPage) doc.addPage([pw, ph], orient);
          firstPage = false;
          doc.addImage(imgData, 'PNG', 0, 0, pw, ph, undefined, 'FAST');
        }
      }
      await exportJsPdfDocument(doc, `grab-orders-batch-${Date.now()}.pdf`);
      triggerHaptic('success');
      notify('ok', `ส่งออก PDF คิวออเดอร์ (${batchQueue.length} รายการ) เรียบร้อยแล้ว`);
    } catch (err) {
      notify('err', err instanceof Error ? err.message : 'ส่งออก PDF คิวไม่สำเร็จ');
    }
  };

  const buildPreviewCanvas = useCallback(
    async (profile: ThermalPrinterProfile) => {
      if (!previewOrder) throw new Error('ไม่มีข้อมูลออเดอร์');
      const cfg: GrabLabelFormatConfig = previewDocStyleOverride
        ? { ...formatConfig, documentStyle: previewDocStyleOverride }
        : formatConfig;
      return renderGrabOrderCanvas(previewOrder, profile, cfg, customPapers);
    },
    [previewOrder, previewDocStyleOverride, formatConfig, customPapers]
  );

  // Separate counts for #GF and #GM in history
  const gfCount = useMemo(() => orders.filter((o) => o.orderType === 'GF').length, [orders]);
  const gmCount = useMemo(() => orders.filter((o) => o.orderType === 'GM').length, [orders]);

  const filteredOrders = useMemo(() => {
    return orders.filter((o) => {
      if (typeFilter !== 'ALL' && o.orderType !== typeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const itemText = o.items.map((i) => i.name.toLowerCase()).join(' ');
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          o.shopName.toLowerCase().includes(q) ||
          (o.customerName || '').toLowerCase().includes(q) ||
          (o.paymentMethod || '').toLowerCase().includes(q) ||
          (o.notes || '').toLowerCase().includes(q) ||
          itemText.includes(q)
        );
      }
      return true;
    });
  }, [orders, typeFilter, searchQuery]);

  const activeValidItems = useMemo(
    () => items.filter((it) => it.name.trim().length > 0),
    [items]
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
          <button type="button" onClick={() => setFeedback(null)} className="p-1">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {mode === 'builder' && (
        <div className="space-y-4">
          {/* Top Dedicated #GF vs #GM Mode Switcher + Mobile Sub-View Switcher */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5 shadow-sm">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => handleSelectMainOrderType('GF')}
                className={`min-h-[48px] rounded-xl border px-3 py-2 flex items-center gap-2.5 text-left transition-all ${
                  orderType === 'GF'
                    ? 'bg-[#065F46] text-white border-[#065F46] shadow-sm'
                    : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                    orderType === 'GF' ? 'bg-white/15' : 'bg-emerald-500/15 text-emerald-600'
                  }`}
                >
                  <UtensilsCrossed className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold truncate">#GF · GrabFood</div>
                  <div
                    className={`text-[10px] truncate ${
                      orderType === 'GF' ? 'text-emerald-100' : 'text-slate-500'
                    }`}
                  >
                    ออเดอร์อาหารและเครื่องดื่ม ({gfCount})
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleSelectMainOrderType('GM')}
                className={`min-h-[48px] rounded-xl border px-3 py-2 flex items-center gap-2.5 text-left transition-all ${
                  orderType === 'GM'
                    ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm'
                    : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <div
                  className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 ${
                    orderType === 'GM' ? 'bg-white/15' : 'bg-blue-500/15 text-blue-600'
                  }`}
                >
                  <ShoppingBag className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold truncate">#GM · GrabMart</div>
                  <div
                    className={`text-[10px] truncate ${
                      orderType === 'GM' ? 'text-blue-100' : 'text-slate-500'
                    }`}
                  >
                    ออเดอร์สินค้าอุปโภคบริโภค ({gmCount})
                  </div>
                </div>
              </button>
            </div>

            {/* Mobile Full-Screen Sub-Tabs (< lg) */}
            <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] p-1 lg:hidden">
              <button
                type="button"
                onClick={() => setMobileTab('create')}
                className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition-colors ${
                  mobileTab === 'create'
                    ? 'bg-white dark:bg-[#141C2F] text-[#065F46] dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                สร้างออเดอร์
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('label_print')}
                className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition-colors ${
                  mobileTab === 'label_print'
                    ? 'bg-white dark:bg-[#141C2F] text-[#065F46] dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                ใบปะหน้า & ตั้งค่า
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('queue')}
                className={`min-h-[38px] rounded-lg px-2 py-1.5 text-[11px] font-extrabold transition-colors ${
                  mobileTab === 'queue'
                    ? 'bg-white dark:bg-[#141C2F] text-[#065F46] dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                คิวพิมพ์ ({batchQueue.length})
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* LEFT COLUMN: สร้างป้ายหมายเลขออเดอร์ด่วน + รายการสินค้า */}
            <div
              className={`lg:col-span-6 space-y-4 ${
                mobileTab === 'create' ? 'block' : 'hidden lg:block'
              }`}
            >
              {/* Card 1: สร้างป้ายหมายเลขออเดอร์ด่วน */}
              <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                      {editingId
                        ? `แก้ไขออเดอร์ ${getDisplayOrderCode(currentDraftSnapshot)}`
                        : 'สร้างป้ายหมายเลขออเดอร์ด่วน'}
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      กรอกหมายเลขออเดอร์และหมายเหตุ (ถ้ามี) เพื่อพิมพ์ติดถุงจัดส่ง ป้องกันการส่งผิดออเดอร์
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {editingId && (
                      <button
                        type="button"
                        onClick={() => resetForm(orderType, true)}
                        title="สร้างออเดอร์ใหม่"
                        className="h-9 px-2.5 rounded-xl bg-emerald-500/15 text-[#065F46] dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                      >
                        <FilePlus2 className="h-3.5 w-3.5" /> ใหม่
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => resetForm(orderType, false)}
                      title="ล้างข้อมูล / ยกเลิก"
                      aria-label="ล้างข้อมูลฟอร์ม"
                      className="h-9 w-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] flex items-center justify-center text-slate-600 dark:text-slate-300"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Order Number Header + Quick Actions */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-slate-900 dark:text-white">
                      หมายเลขออเดอร์ <span className="text-rose-500">*</span>
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setOrderSuffix(suggestNextOrderSuffix(orders, orderType));
                          triggerHaptic('tap');
                        }}
                        className="inline-flex items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500"
                      >
                        <Hash className="h-3 w-3 text-[#065F46] dark:text-emerald-400" />
                        <span>เลขถัดไป</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handlePasteFromClipboardGrab()}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-500"
                      >
                        <ClipboardPaste className="h-3.5 w-3.5 text-[#065F46] dark:text-emerald-400" />
                        <span>วางจากคลิปบอร์ด Grab</span>
                      </button>
                    </div>
                  </div>

                  {/* 3 Prefix Cards: GF (GrabFood), GM (GrabMart), กำหนดเอง */}
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setOrderType('GF');
                        setPrefixMode('GF');
                      }}
                      className={`min-h-[50px] rounded-xl border px-2 py-2 text-center transition-colors ${
                        prefixMode === 'GF'
                          ? 'bg-[#065F46] text-white border-[#065F46] shadow-sm'
                          : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="text-xs font-extrabold leading-tight">GF</div>
                      <div className="text-[11px] font-bold leading-tight">(GrabFood)</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOrderType('GM');
                        setPrefixMode('GM');
                      }}
                      className={`min-h-[50px] rounded-xl border px-2 py-2 text-center transition-colors ${
                        prefixMode === 'GM'
                          ? 'bg-[#1D4ED8] text-white border-[#1D4ED8] shadow-sm'
                          : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="text-xs font-extrabold leading-tight">GM</div>
                      <div className="text-[11px] font-bold leading-tight">(GrabMart)</div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPrefixMode('CUSTOM')}
                      className={`min-h-[50px] rounded-xl border px-2 py-2 text-center transition-colors ${
                        prefixMode === 'CUSTOM'
                          ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-slate-200 dark:text-slate-900 shadow-sm'
                          : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <div className="text-xs font-extrabold">กำหนดเอง</div>
                    </button>
                  </div>

                  {/* Split Prefix Block + Suffix Input */}
                  <div className="flex items-stretch gap-2">
                    {prefixMode === 'CUSTOM' ? (
                      <input
                        type="text"
                        value={customPrefix}
                        onChange={(e) => setCustomPrefix(e.target.value)}
                        placeholder="ORD-"
                        aria-label="คำนำหน้ากำหนดเอง"
                        className="w-24 shrink-0 rounded-2xl bg-[#0F172A] text-white px-3 py-3 text-center text-base font-extrabold font-mono outline-none"
                      />
                    ) : (
                      <div className="min-w-[74px] shrink-0 rounded-2xl bg-[#0F172A] text-white px-4 py-3 flex items-center justify-center text-lg font-extrabold font-mono">
                        {activePrefixDisplay}
                      </div>
                    )}
                    <input
                      type="text"
                      value={orderSuffix}
                      onChange={(e) =>
                        setOrderSuffix(sanitizeSuffixInput(e.target.value, prefixMode))
                      }
                      placeholder="กรอกเลขต่อท้าย เช่น 104"
                      className="flex-1 min-w-0 rounded-2xl bg-white dark:bg-[#0B1120] border-2 border-[#065F46] dark:border-emerald-500 px-4 py-3 text-base font-bold text-slate-900 dark:text-white placeholder:text-slate-400 outline-none"
                    />
                  </div>

                  {duplicateMatch && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-2.5 text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 shrink-0" />
                      <span>
                        พบออเดอร์ #{duplicateMatch.orderType} ({getDisplayOrderCode(duplicateMatch)}) อยู่ในประวัติแล้ว — โปรดตรวจสอบเพื่อป้องกันบันทึกซ้ำ
                      </span>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-100 dark:border-slate-800" />

                {/* Payment Method 2x3 Grid */}
                <div className="space-y-2">
                  <label className="block text-xs font-extrabold text-slate-900 dark:text-white">
                    วิธีชำระเงิน
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    {GRAB_PAYMENT_METHODS.map((method) => {
                      const active = paymentMethod === method;
                      return (
                        <button
                          key={method}
                          type="button"
                          onClick={() => setPaymentMethod(method)}
                          className={`min-h-[44px] rounded-xl border px-3 py-2 text-xs font-bold transition-colors ${
                            active
                              ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-emerald-600 dark:border-emerald-500 shadow-sm'
                              : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {method}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Notes + Shop/Customer/Arrival */}
                <div className="space-y-2.5 pt-1">
                  <div>
                    <label className="block text-xs font-extrabold text-slate-900 dark:text-white mb-1">
                      หมายเหตุ / อื่นๆ (ถ้ามี)
                    </label>
                    <input
                      type="text"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="เช่น ไม่รับช้อนส้อม / แยกน้ำซุป / ฝากวางหน้าบ้าน"
                      className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-medium"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-bold text-slate-500">
                          คนขับมาถึงในเวลา
                        </label>
                        <button
                          type="button"
                          onClick={() => setDriverArrivalTime(nowDateTimeThai())}
                          className="text-[10px] font-bold text-[#065F46] dark:text-emerald-400 inline-flex items-center gap-0.5"
                        >
                          <Clock className="h-3 w-3" /> ตอนนี้
                        </button>
                      </div>
                      <input
                        type="text"
                        value={driverArrivalTime}
                        onChange={(e) => setDriverArrivalTime(e.target.value)}
                        className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        ชื่อลูกค้า / ผู้รับ
                      </label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="ไม่บังคับ"
                        className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        ชื่อร้านค้า
                      </label>
                      <input
                        type="text"
                        value={formShopName}
                        onChange={(e) => setFormShopName(e.target.value)}
                        className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
                      />
                    </div>
                  </div>
                </div>

                {/* OCR Image Scan & Paste Box */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={ocrStatus.running}
                      onClick={() => fileInputRef.current?.click()}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      {ocrStatus.running
                        ? `กำลังอ่าน OCR (${ocrStatus.pct}%)`
                        : 'สแกนภาพออเดอร์ (OCR)'}
                    </button>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadOcrImage}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => setPasteBoxOpen((v) => !v)}
                      className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5" /> วางข้อความเพื่อแยกฟิลด์
                    </button>
                  </div>

                  {ocrStatus.running && (
                    <div className="rounded-xl bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/30 p-3 space-y-1.5">
                      <div className="flex justify-between text-xs font-bold text-blue-700 dark:text-blue-300">
                        <span>{ocrStatus.text}</span>
                        <span>{ocrStatus.pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-blue-200 dark:bg-blue-950 overflow-hidden">
                        <div
                          className="h-full bg-blue-600 transition-all"
                          style={{ width: `${ocrStatus.pct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {pasteBoxOpen && (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        วางข้อความจาก GrabFood / GrabMart
                      </label>
                      <textarea
                        rows={4}
                        value={pastedText}
                        onChange={(e) => setPastedText(e.target.value)}
                        className="w-full rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 p-2.5 text-xs"
                        placeholder="#GF-104&#10;ลูกค้า: คุณสมชาย&#10;วิธีชำระเงิน: GrabPay&#10;2x กะเพราหมูกรอบ 140&#10;1x ชาไทยเย็น 45&#10;หมายเหตุ: ไม่ใส่พริก"
                      />
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setPasteBoxOpen(false)}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-500"
                        >
                          ปิด
                        </button>
                        <button
                          type="button"
                          onClick={handleParsePastedText}
                          className="px-3 py-1.5 rounded-lg bg-[#065F46] text-white text-xs font-bold"
                        >
                          แยกข้อมูลเข้าแบบฟอร์ม
                        </button>
                      </div>
                    </div>
                  )}

                  {ocrNeedsReview && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/40 p-3 space-y-2">
                      <div className="flex items-start gap-2 text-xs font-bold text-amber-800 dark:text-amber-200">
                        <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                        <span>{ocrConfidenceNote}</span>
                      </div>
                      {(ocrImageUrl || ocrRawText) && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {ocrImageUrl && (
                            <img
                              src={ocrImageUrl}
                              alt="ภาพออเดอร์ต้นทาง"
                              className="max-h-32 w-full object-contain rounded-lg bg-white border border-slate-200"
                            />
                          )}
                          {ocrRawText && (
                            <pre className="max-h-32 overflow-auto rounded-lg bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 p-2 text-[10px] font-mono whitespace-pre-wrap text-slate-700 dark:text-slate-300">
                              {ocrRawText}
                            </pre>
                          )}
                        </div>
                      )}
                      <label className="flex items-center gap-2 rounded-lg bg-white/80 dark:bg-[#0B1120] px-3 py-2 text-xs font-extrabold text-slate-900 dark:text-white cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ocrConfirmed}
                          onChange={(e) => setOcrConfirmed(e.target.checked)}
                          className="h-4 w-4 rounded accent-emerald-600"
                        />
                        <span>ยืนยันข้อมูลออเดอร์ถูกต้องแล้ว</span>
                      </label>
                    </div>
                  )}
                </div>
              </div>

              {/* Card 2: รายการสินค้าในออเดอร์ (Auto-Calculated Quantities & Totals) */}
              <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowItemsSection((v) => !v)}
                    className="text-left"
                  >
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>รายการสินค้าในออเดอร์</span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-[#0B1120] text-[11px] font-mono">
                        {activeValidItems.length} รายการ · {autoTotals.totalQuantity} ชิ้น
                      </span>
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      คำนวณจำนวนชิ้นและยอดรวมอัตโนมัติ (เว้นว่างได้หากพิมพ์เฉพาะป้ายเลขติดถุง)
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setShowItemsSection(true);
                      setItems((prev) => [...prev, createEmptyItem(prev.length + 1)]);
                    }}
                    className="min-h-[36px] shrink-0 inline-flex items-center gap-1 rounded-xl bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-[#065F46] dark:text-emerald-400"
                  >
                    <Plus className="h-3.5 w-3.5" /> เพิ่มรายการ
                  </button>
                </div>

                {showItemsSection && (
                  <div className="space-y-2.5">
                    {items.map((item, idx) => (
                      <div
                        key={item.id}
                        className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5 space-y-2"
                      >
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) => updateItemRow(item.id, { name: e.target.value })}
                            placeholder={
                              orderType === 'GM'
                                ? `ชื่อสินค้า GrabMart #${idx + 1}`
                                : `ชื่อเมนูอาหาร #${idx + 1}`
                            }
                            className="flex-1 min-w-0 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setItems((prev) =>
                                prev.length > 1
                                  ? prev.filter((x) => x.id !== item.id)
                                  : [createEmptyItem(1)]
                              )
                            }
                            className="p-2 rounded-lg text-rose-500 hover:bg-rose-500/10"
                            title="ลบรายการ"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="grid grid-cols-12 gap-2 items-center">
                          {/* Stepper Quantity */}
                          <div className="col-span-4 flex items-center rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 overflow-hidden">
                            <button
                              type="button"
                              onClick={() =>
                                updateItemRow(item.id, {
                                  quantity: Math.max(1, item.quantity - 1),
                                })
                              }
                              className="h-8 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300"
                              aria-label="ลดจำนวน"
                            >
                              <Minus className="h-3 w-3" />
                            </button>
                            <input
                              type="number"
                              min={1}
                              value={item.quantity}
                              onChange={(e) =>
                                updateItemRow(item.id, {
                                  quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                                })
                              }
                              aria-label={`จำนวนรายการ ${idx + 1}`}
                              className="w-full text-center text-xs font-mono font-extrabold bg-transparent outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                updateItemRow(item.id, { quantity: item.quantity + 1 })
                              }
                              className="h-8 w-7 flex items-center justify-center text-slate-600 dark:text-slate-300"
                              aria-label="เพิ่มจำนวน"
                            >
                              <Plus className="h-3 w-3" />
                            </button>
                          </div>

                          {/* Editable Unit Price */}
                          <div className="col-span-4">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              value={item.unitPrice ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const val = raw === '' ? undefined : parseFloat(raw);
                                updateItemRow(item.id, {
                                  unitPrice: Number.isFinite(val as number) ? val : undefined,
                                });
                              }}
                              placeholder="฿/หน่วย"
                              aria-label={`ราคาต่อหน่วย รายการ ${idx + 1}`}
                              className="w-full h-8 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2 text-right text-xs font-mono"
                            />
                          </div>

                          {/* Editable Row Total (syncs back to unitPrice) */}
                          <div className="col-span-4">
                            <input
                              type="number"
                              step="0.01"
                              min={0}
                              value={item.totalPrice ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                const val = raw === '' ? undefined : parseFloat(raw);
                                updateItemRow(item.id, {
                                  totalPrice: Number.isFinite(val as number) ? val : undefined,
                                });
                              }}
                              placeholder="รวม ฿"
                              aria-label={`ราคารวม รายการ ${idx + 1}`}
                              className="w-full h-8 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2 text-right text-xs font-mono font-extrabold text-[#065F46] dark:text-emerald-400"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={item.options || ''}
                            onChange={(e) => updateItemRow(item.id, { options: e.target.value })}
                            placeholder="รายละเอียด / ตัวเลือก (เช่น หวานน้อย, แพ็กคู่)"
                            className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px]"
                          />
                          <input
                            type="text"
                            value={item.note || ''}
                            onChange={(e) => updateItemRow(item.id, { note: e.target.value })}
                            placeholder="หมายเหตุรายการ"
                            className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px]"
                          />
                        </div>
                      </div>
                    ))}

                    {/* Auto Summary Strip */}
                    <div className="rounded-xl bg-slate-100/80 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                        <div>
                          <div className="text-[10px] font-bold text-slate-500">จำนวนรวม</div>
                          <div className="font-mono font-extrabold text-slate-900 dark:text-white">
                            {autoTotals.itemCount} รายการ · {autoTotals.totalQuantity} ชิ้น
                          </div>
                        </div>
                        <div>
                          <div className="text-[10px] font-bold text-slate-500">ยอดรวมก่อนลด</div>
                          <div className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {effectiveSubtotal !== undefined ? `฿${formatTHB(effectiveSubtotal)}` : '-'}
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-500">
                            ส่วนลด (฿)
                          </label>
                          <input
                            type="number"
                            step="0.01"
                            min={0}
                            value={discountInput}
                            onChange={(e) => setDiscountInput(e.target.value)}
                            placeholder="0"
                            className="w-full rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-mono"
                          />
                        </div>
                        <div className="sm:text-right">
                          <div className="text-[10px] font-bold text-slate-500">ยอดสุทธิอัตโนมัติ</div>
                          <div className="font-mono font-black text-sm text-[#065F46] dark:text-emerald-400">
                            {effectiveNetTotal !== undefined ? `฿${formatTHB(effectiveNetTotal)}` : '-'}
                          </div>
                        </div>
                      </div>

                      {!autoTotals.hasPricing && (
                        <div className="grid grid-cols-2 gap-2 pt-1 border-t border-slate-200/70 dark:border-slate-800">
                          <input
                            type="number"
                            step="0.01"
                            value={manualSubtotalInput}
                            onChange={(e) => setManualSubtotalInput(e.target.value)}
                            placeholder="ระบุยอดรวมเอง (ถ้ามี)"
                            className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-mono"
                          />
                          <input
                            type="number"
                            step="0.01"
                            value={manualNetTotalInput}
                            onChange={(e) => setManualNetTotalInput(e.target.value)}
                            placeholder="ระบุยอดสุทธิเอง (ถ้ามี)"
                            className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[11px] font-mono font-bold"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Primary Builder Action Bar */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleSaveOrder('label_tab')}
                    className="col-span-2 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#065F46] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm"
                  >
                    <Save className="h-4 w-4" />
                    <span>
                      {editingId ? 'บันทึกการแก้ไข & ดูใบปะหน้า' : 'บันทึกออเดอร์ & พิมพ์ใบปะหน้า'}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveOrder('new_order')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-[#065F46] dark:text-emerald-300 text-xs font-extrabold"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" /> บันทึก & ใหม่
                  </button>
                  <button
                    type="button"
                    onClick={() => resetForm(orderType, false)}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> ยกเลิก / ล้าง
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={handleOpenPreviewFromCurrentForm}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-900 dark:bg-slate-700 text-white text-xs font-bold"
                  >
                    <Printer className="h-3.5 w-3.5" /> พรีวิว / พิมพ์ทันที
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleAddCurrentToQueue()}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                  >
                    <ListPlus className="h-3.5 w-3.5" /> + เข้าคิวพิมพ์
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCreateReceiptFromCurrent()}
                    className="col-span-2 sm:col-span-1 min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold"
                  >
                    <Receipt className="h-4 w-4" /> ออกใบเสร็จ
                  </button>
                </div>
              </div>
            </div>

            {/* RIGHT COLUMN: ออกแบบใบปะหน้าและพิมพ์เอกสาร + ตั้งค่ารูปแบบใบปะหน้า */}
            <div className="lg:col-span-6 space-y-4">
              {/* Card: ออกแบบใบปะหน้าและพิมพ์เอกสาร */}
              <div
                className={`rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm ${
                  mobileTab === 'label_print' ? 'block' : 'hidden lg:block'
                }`}
              >
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                    ออกแบบใบปะหน้าและพิมพ์เอกสาร
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    รองรับกระดาษความร้อน 58 มม. และ 80 มม., Bluetooth ESC/POS, Android Print และ PDF
                  </p>
                </div>

                {/* Order Picker Dropdown (#GF-002 (รอพิมพ์)) */}
                <select
                  value={selectedLabelOrderId}
                  onChange={(e) => {
                    setSelectedLabelOrderId(e.target.value);
                    setPreviewMode('real');
                  }}
                  aria-label="เลือกออเดอร์สำหรับใบปะหน้า"
                  className="w-full rounded-xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-sm font-bold text-slate-900 dark:text-white"
                >
                  <option value="__CURRENT__">
                    {fullOrderNumber
                      ? `${getDisplayOrderCode(currentDraftSnapshot)} (แบบฟอร์มปัจจุบัน)`
                      : 'ใช้ข้อมูลจากแบบฟอร์มปัจจุบัน'}
                  </option>
                  {orders.map((ord) => (
                    <option key={ord.id} value={ord.id}>
                      {getDisplayOrderCode(ord)} ({ord.printStatus === 'printed' ? 'พิมพ์แล้ว' : 'รอพิมพ์'}) · #{ord.orderType}
                    </option>
                  ))}
                </select>

                {/* Preview Container Card */}
                <div className="rounded-2xl bg-white dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
                  {/* Top Row: ตัวอย่างใบปะหน้าจริง + [ออเดอร์จริง] [ตัวอย่าง] [ทดสอบ] */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight">
                      ตัวอย่างใบ
                      <br className="sm:hidden" />
                      ปะหน้าจริง
                    </span>

                    <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#141C2F] p-1 gap-0.5">
                      {(
                        [
                          { id: 'real', label: 'ออเดอร์จริง' },
                          { id: 'sample', label: 'ตัวอย่าง' },
                          { id: 'test', label: 'ทดสอบ' },
                        ] as const
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPreviewMode(m.id)}
                          className={`rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors ${
                            previewMode === m.id
                              ? 'bg-[#0F172A] text-white dark:bg-emerald-600'
                              : 'text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Document Style Toggle (ใบปะหน้าติดถุง vs ใบออเดอร์รายการ) */}
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-bold text-slate-500">รูปแบบเอกสาร:</span>
                    <div className="inline-flex rounded-lg bg-slate-100 dark:bg-[#141C2F] p-0.5 gap-1">
                      <button
                        type="button"
                        onClick={() =>
                          setFormatConfig((p) => ({ ...p, documentStyle: 'bag_tag' }))
                        }
                        className={`rounded-md px-2.5 py-1 font-bold ${
                          formatConfig.documentStyle === 'bag_tag'
                            ? 'bg-white dark:bg-[#0B1120] text-[#065F46] dark:text-emerald-400 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        ใบปะหน้าติดถุง
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setFormatConfig((p) => ({ ...p, documentStyle: 'ticket' }))
                        }
                        className={`rounded-md px-2.5 py-1 font-bold ${
                          formatConfig.documentStyle === 'ticket'
                            ? 'bg-white dark:bg-[#0B1120] text-[#065F46] dark:text-emerald-400 shadow-sm'
                            : 'text-slate-500'
                        }`}
                      >
                        ใบออเดอร์ + รายการ
                      </button>
                    </div>
                  </div>

                  {/* Live WYSIWYG Checkered Canvas Preview (scales proportionally to full paper size!) */}
                  <div className="rounded-2xl bg-slate-100 dark:bg-slate-900/70 p-3 flex flex-col items-center gap-2">
                    <div
                      className="w-full flex items-center justify-center p-2.5 rounded-xl overflow-hidden"
                      style={{
                        backgroundImage:
                          'linear-gradient(45deg, #e2e8f0 25%, transparent 25%), linear-gradient(-45deg, #e2e8f0 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #e2e8f0 75%), linear-gradient(-45deg, transparent 75%, #e2e8f0 75%)',
                        backgroundSize: '12px 12px',
                        backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0',
                        backgroundColor: '#f8fafc',
                      }}
                    >
                      {livePreviewUrl ? (
                        <div
                          className="bg-white shadow-md border border-slate-300 overflow-hidden transition-all"
                          style={{
                            width:
                              livePreviewDims.widthMm >= livePreviewDims.heightMm
                                ? '100%'
                                : `${Math.max(52, Math.round((livePreviewDims.widthMm / livePreviewDims.heightMm) * 95))}%`,
                            maxWidth: '350px',
                          }}
                        >
                          <img
                            src={livePreviewUrl}
                            alt={`ตัวอย่างใบปะหน้า ${livePreviewDims.widthMm}x${livePreviewDims.heightMm} มม.`}
                            className="w-full h-auto block"
                          />
                        </div>
                      ) : (
                        <div className="py-12 text-xs text-slate-400">กำลังสร้างตัวอย่าง...</div>
                      )}
                    </div>

                    <div className="text-[11px] font-bold text-slate-500 text-center">
                      {activePaperPreset.label} ·{' '}
                      {formatConfig.orientation === 'landscape' ? 'แนวนอน' : 'แนวตั้ง'} (
                      {livePreviewDims.widthMm}×{livePreviewDims.heightMm} มม.) ·{' '}
                      {activePaperPreset.dots} dots
                    </div>
                  </div>

                  {/* Quick Payment Method Strip right below preview */}
                  <div className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-slate-900 dark:text-white">
                        วิธีชำระเงิน
                      </span>
                      <span className="font-bold text-[#065F46] dark:text-emerald-400">
                        {activePreviewOrder.paymentMethod || 'ไม่ระบุ'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {GRAB_PAYMENT_METHODS.map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => void handleQuickPaymentChange(m)}
                          className={`min-h-[36px] rounded-xl border px-2 py-1 text-[11px] font-bold transition-colors ${
                            (activePreviewOrder.paymentMethod || 'ไม่ระบุ') === m
                              ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-emerald-600 dark:border-emerald-500'
                              : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Print / Export Action Row */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleOpenPreview(activePreviewOrder, formatConfig.documentStyle)}
                      className="col-span-2 min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#065F46] hover:bg-emerald-700 text-white text-xs font-extrabold shadow-sm"
                    >
                      <Printer className="h-4 w-4" /> พรีวิว & พิมพ์ใบปะหน้า
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportQuickBagTagPdf(activePreviewOrder)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold"
                    >
                      <FileText className="h-3.5 w-3.5" /> PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleExportQuickBagTagPng(activePreviewOrder)}
                      className="min-h-[42px] inline-flex items-center justify-center gap-1 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-600 dark:text-blue-400 text-xs font-bold"
                    >
                      <FileImage className="h-3.5 w-3.5" /> PNG
                    </button>
                  </div>

                  {previewMode === 'real' &&
                    selectedLabelOrderId !== '__CURRENT__' &&
                    orders.some((o) => o.id === selectedLabelOrderId) && (
                      <button
                        type="button"
                        onClick={() => void handleToggleOrderPrintStatus(activePreviewOrder)}
                        className="w-full min-h-[36px] rounded-xl bg-slate-100 dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
                      >
                        เปลี่ยนสถานะ: ปัจจุบัน "
                        {activePreviewOrder.printStatus === 'printed' ? 'พิมพ์แล้ว' : 'รอพิมพ์'}"
                      </button>
                    )}
                </div>
              </div>

              {/* Card: ตั้งค่ารูปแบบใบปะหน้า */}
              <div
                className={`rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-4 shadow-sm ${
                  mobileTab === 'label_print' ? 'block' : 'hidden lg:block'
                }`}
              >
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[#065F46] dark:text-emerald-400" />
                  <span>ตั้งค่ารูปแบบใบปะหน้า</span>
                </h3>

                {/* Orientation */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300">
                      แนวการจัดวางใบปะหน้า
                    </span>
                    <span className="font-extrabold font-mono text-[#065F46] dark:text-emerald-400">
                      {resolvedPaperDims.widthMm} × {resolvedPaperDims.heightMm} มม.
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        { id: 'portrait', label: 'แนวตั้ง' },
                        { id: 'landscape', label: 'แนวนอน' },
                      ] as Array<{ id: GrabLabelOrientation; label: string }>
                    ).map((opt) => {
                      const active = formatConfig.orientation === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() =>
                            setFormatConfig((prev) => ({ ...prev, orientation: opt.id }))
                          }
                          className={`min-h-[44px] rounded-xl border px-3 py-2 inline-flex items-center justify-center gap-2 text-xs font-extrabold transition-colors ${
                            active
                              ? 'bg-[#065F46] text-white border-[#065F46] shadow-sm'
                              : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          <Smartphone
                            className={`h-4 w-4 ${opt.id === 'landscape' ? 'rotate-90' : ''}`}
                          />
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Thermal Paper Size Grid */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      เลือกขนาดกระดาษความร้อน
                    </span>
                    <button
                      type="button"
                      onClick={() => setCustomPaperModalOpen(true)}
                      className="rounded-xl border border-[#065F46] dark:border-emerald-500 px-3 py-1.5 text-[11px] font-extrabold text-[#065F46] dark:text-emerald-400 inline-flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" /> เพิ่มขนาดกระดาษเอง
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {allPaperPresets.map((preset) => {
                      const active = formatConfig.paperPresetId === preset.id;
                      return (
                        <div key={preset.id} className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setFormatConfig((prev) => ({ ...prev, paperPresetId: preset.id }))
                            }
                            className={`w-full min-h-[60px] rounded-xl border px-3 py-2 text-left transition-colors ${
                              active
                                ? 'bg-[#065F46] text-white border-[#065F46] shadow-sm'
                                : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white'
                            }`}
                          >
                            <div className="text-xs font-extrabold">{preset.label}</div>
                            <div
                              className={`text-[11px] mt-0.5 ${
                                active ? 'text-emerald-100' : 'text-slate-500 dark:text-slate-400'
                              }`}
                            >
                              {preset.subLabel}
                            </div>
                          </button>
                          {preset.isCustom && (
                            <button
                              type="button"
                              onClick={() => {
                                const next = deleteGrabCustomPaper(preset.id);
                                setCustomPapers(next);
                                if (formatConfig.paperPresetId === preset.id) {
                                  setFormatConfig((p) => ({ ...p, paperPresetId: '58mm_roll' }));
                                }
                              }}
                              title="ลบขนาดกระดาษที่กำหนดเอง"
                              className={`absolute top-1.5 right-1.5 p-1 rounded ${
                                active ? 'text-white/80 hover:text-white' : 'text-rose-500'
                              }`}
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Font Size */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    ขนาดตัวอักษร
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'small', label: 'เล็ก' },
                        { id: 'medium', label: 'กลาง' },
                        { id: 'large', label: 'ใหญ่' },
                      ] as Array<{ id: GrabLabelFontSize; label: string }>
                    ).map((sz) => {
                      const active = formatConfig.fontSize === sz.id;
                      return (
                        <button
                          key={sz.id}
                          type="button"
                          onClick={() =>
                            setFormatConfig((prev) => ({ ...prev, fontSize: sz.id }))
                          }
                          className={`min-h-[42px] rounded-xl border text-xs font-extrabold transition-colors ${
                            active
                              ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-emerald-600 dark:border-emerald-500'
                              : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {sz.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Margins */}
                <div className="space-y-2">
                  <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                    ระยะขอบกระดาษ
                  </span>
                  <div className="grid grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'narrow', label: 'แคบ' },
                        { id: 'standard', label: 'มาตรฐาน' },
                        { id: 'wide', label: 'กว้าง' },
                      ] as Array<{ id: GrabLabelMargin; label: string }>
                    ).map((mg) => {
                      const active = formatConfig.margin === mg.id;
                      return (
                        <button
                          key={mg.id}
                          type="button"
                          onClick={() => setFormatConfig((prev) => ({ ...prev, margin: mg.id }))}
                          className={`min-h-[42px] rounded-xl border text-xs font-extrabold transition-colors ${
                            active
                              ? 'bg-[#0F172A] text-white border-[#0F172A] dark:bg-emerald-600 dark:border-emerald-500'
                              : 'bg-white dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {mg.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Batch Print Queue Card */}
              <div
                className={`rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-sm ${
                  mobileTab === 'queue' ? 'block' : 'hidden lg:block'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Layers className="h-4 w-4 text-emerald-500" />
                    คิวพิมพ์ออเดอร์หลายรายการ ({batchQueue.length})
                  </h3>
                  {batchQueue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onBatchQueueChange([])}
                      className="text-[11px] font-bold text-rose-500 hover:underline"
                    >
                      ล้างคิว
                    </button>
                  )}
                </div>

                {batchQueue.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
                    ยังไม่มีออเดอร์ในคิว กด "+ เข้าคิวพิมพ์" เพื่อรวมหลายออเดอร์และพิมพ์ต่อเนื่อง
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[290px] overflow-y-auto">
                    {batchQueue.map((q) => (
                      <div
                        key={q.id}
                        className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                                q.orderSnapshot.orderType === 'GF'
                                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                              }`}
                            >
                              #{q.orderSnapshot.orderType}
                            </span>
                            <span className="text-xs font-extrabold font-mono truncate">
                              {getDisplayOrderCode(q.orderSnapshot)}
                            </span>
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                q.status === 'printed'
                                  ? 'bg-emerald-500/15 text-emerald-600'
                                  : q.status === 'printing'
                                  ? 'bg-blue-500/15 text-blue-600'
                                  : q.status === 'error'
                                  ? 'bg-rose-500/15 text-rose-600'
                                  : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {q.status === 'printed'
                                ? 'พิมพ์แล้ว'
                                : q.status === 'printing'
                                ? 'กำลังพิมพ์'
                                : q.status === 'error'
                                ? 'ผิดพลาด'
                                : 'รอพิมพ์'}
                            </span>
                          </div>
                          {q.errorMessage && (
                            <div className="text-[10px] text-rose-500 mt-0.5">{q.errorMessage}</div>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={20}
                            value={q.copies}
                            onChange={(e) => {
                              const c = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                              onBatchQueueChange((prev) =>
                                prev.map((x) => (x.id === q.id ? { ...x, copies: c } : x))
                              );
                            }}
                            className="w-11 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-1 py-0.5 text-center text-xs font-mono font-bold"
                          />
                          {q.status === 'printed' && (
                            <button
                              type="button"
                              onClick={() =>
                                onBatchQueueChange((prev) =>
                                  prev.map((x) => (x.id === q.id ? { ...x, status: 'pending' } : x))
                                )
                              }
                              title="ตั้งเป็นรอพิมพ์เพื่อพิมพ์ซ้ำ"
                              className="p-1.5 rounded-lg text-blue-500 hover:bg-blue-500/10"
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              onBatchQueueChange((prev) => prev.filter((x) => x.id !== q.id))
                            }
                            className="p-1.5 text-rose-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {batchQueue.length > 0 && (
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => void handleExportBatchPdf()}
                      className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                    >
                      <FileText className="h-3.5 w-3.5" /> ส่งออก PDF คิว
                    </button>
                    {isBatchPrinting ? (
                      <button
                        type="button"
                        onClick={() => {
                          cancelBatchRef.current = true;
                        }}
                        className="min-h-[38px] rounded-xl bg-rose-600 text-white text-xs font-bold"
                      >
                        ยกเลิกพิมพ์คิว
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => void handlePrintBatchQueueBle()}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-[#065F46] hover:bg-emerald-700 text-white text-xs font-bold"
                      >
                        <Printer className="h-3.5 w-3.5" /> พิมพ์คิว BLE
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* HISTORY MODE */}
      {mode === 'history' && (
        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                ประวัติออเดอร์ GrabFood (#GF) & GrabMart (#GM) ({orders.length})
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                แยกประเภทออเดอร์ #GF และ #GM ชัดเจน — ดูรายละเอียด แก้ไข ทำสำเนา พิมพ์ซ้ำ หรือออกใบเสร็จได้ทันที
              </p>
            </div>

            <div className="grid grid-cols-3 sm:flex items-center gap-1.5">
              {(
                [
                  { id: 'ALL', label: `ทั้งหมด (${orders.length})` },
                  { id: 'GF', label: `#GF (${gfCount})` },
                  { id: 'GM', label: `#GM (${gmCount})` },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTypeFilter(t.id)}
                  className={`min-h-[36px] rounded-xl px-3 py-1.5 text-xs font-extrabold transition-colors ${
                    typeFilter === t.id
                      ? t.id === 'GM'
                        ? 'bg-[#1D4ED8] text-white'
                        : 'bg-[#065F46] text-white'
                      : 'bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาด้วยหมายเลขออเดอร์ วิธีชำระเงิน ชื่อลูกค้า ชื่อสินค้า หรือหมายเหตุ..."
              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 pl-9 pr-3 py-2.5 text-xs"
            />
          </div>

          {filteredOrders.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              ยังไม่มีประวัติออเดอร์ Grab ในหมวดหมู่นี้
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredOrders.map((ord) => (
                <div
                  key={ord.id}
                  className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                            ord.orderType === 'GF'
                              ? 'bg-emerald-500/15 text-[#065F46] dark:text-emerald-300'
                              : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                          }`}
                        >
                          #{ord.orderType}
                        </span>
                        <span className="text-sm font-black font-mono text-slate-900 dark:text-white">
                          {getDisplayOrderCode(ord)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                            ord.printStatus === 'printed'
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {ord.printStatus === 'printed' ? 'พิมพ์แล้ว' : 'รอพิมพ์'}
                        </span>
                        {ord.paymentMethod && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[10px] font-bold">
                            {ord.paymentMethod}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                        {ord.driverArrivalTime || ord.orderDateTime}
                        {ord.customerName ? ` · ลูกค้า: ${ord.customerName}` : ''}
                      </p>
                    </div>
                    <div className="text-right font-mono text-xs font-extrabold text-[#065F46] dark:text-emerald-400 shrink-0">
                      {ord.netTotal !== undefined ? `฿${formatTHB(ord.netTotal)}` : '-'}
                    </div>
                  </div>

                  <div className="text-[11px] text-slate-700 dark:text-slate-300 space-y-0.5 border-t border-slate-200 dark:border-slate-800 pt-2">
                    {ord.items.length === 0 ? (
                      <div className="text-slate-500 italic">
                        ป้ายติดถุงด่วน {ord.notes ? `· หมายเหตุ: ${ord.notes}` : ''}
                      </div>
                    ) : (
                      <>
                        {ord.items.slice(0, 3).map((it) => (
                          <div key={it.id} className="truncate">
                            • {it.quantity}× {it.name}
                          </div>
                        ))}
                        {ord.items.length > 3 && (
                          <div className="text-slate-400">+ อีก {ord.items.length - 3} รายการ</div>
                        )}
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => setDetailOrder(ord)}
                      className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <Eye className="h-3 w-3" /> รายละเอียด
                    </button>
                    {onEditOrderInBuilder && (
                      <button
                        type="button"
                        onClick={() => onEditOrderInBuilder(ord)}
                        className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Edit3 className="h-3 w-3" /> แก้ไข
                      </button>
                    )}
                    {onEditOrderInBuilder && (
                      <button
                        type="button"
                        onClick={() =>
                          onEditOrderInBuilder({
                            ...ord,
                            id: '',
                            printStatus: 'pending',
                            orderNumber: `${ord.orderNumber.replace(/^#/, '')}-COPY`,
                          })
                        }
                        className="rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Copy className="h-3 w-3" /> สำเนา
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleAddRecordToBatchQueue(ord)}
                      className="rounded-lg bg-blue-500/15 text-blue-600 dark:text-blue-400 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <ListPlus className="h-3 w-3" /> เข้าคิว
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenPreview(ord, 'bag_tag')}
                      className="rounded-lg bg-emerald-500/15 text-[#065F46] dark:text-emerald-300 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="h-3 w-3" /> พิมพ์ป้าย
                    </button>
                    {ord.items.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onCreateReceiptFromOrder(ord)}
                        className="rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 px-2.5 py-1.5 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Receipt className="h-3 w-3" /> ใบเสร็จ
                      </button>
                    )}

                    {confirmDeleteId === ord.id ? (
                      <div className="ml-auto flex items-center gap-1">
                        <button
                          type="button"
                          onClick={async () => {
                            const next = await deleteGrabOrder(ord.id);
                            onOrdersChange(next);
                            setConfirmDeleteId(null);
                            notify('info', `ลบออเดอร์ ${getDisplayOrderCode(ord)} แล้ว`);
                          }}
                          className="rounded-lg bg-rose-600 text-white px-2 py-1 text-[10px] font-bold"
                        >
                          ยืนยันลบ
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="rounded-lg bg-slate-200 dark:bg-slate-800 px-2 py-1 text-[10px] font-bold"
                        >
                          ยกเลิก
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(ord.id)}
                        className="ml-auto p-1.5 text-rose-500"
                        title="ลบออเดอร์"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Custom Thermal Paper Modal */}
      {customPaperModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/70 backdrop-blur-sm sm:p-4"
          onClick={() => setCustomPaperModalOpen(false)}
        >
          <form
            onSubmit={handleAddCustomPaper}
            className="w-full max-w-sm rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                เพิ่มขนาดกระดาษความร้อนเอง
              </h3>
              <button
                type="button"
                onClick={() => setCustomPaperModalOpen(false)}
                className="p-1.5"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                ชื่อขนาดกระดาษ
              </label>
              <input
                type="text"
                value={customPaperName}
                onChange={(e) => setCustomPaperName(e.target.value)}
                placeholder="เช่น 70 × 50 มม."
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  ความกว้าง (มม.)
                </label>
                <input
                  type="number"
                  min={20}
                  max={120}
                  value={customPaperWidth}
                  onChange={(e) => setCustomPaperWidth(e.target.value)}
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                  ความสูง (มม.)
                </label>
                <input
                  type="number"
                  min={15}
                  max={200}
                  value={customPaperHeight}
                  onChange={(e) => setCustomPaperHeight(e.target.value)}
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-mono font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                ประเภทกระดาษ
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCustomPaperMode('label')}
                  className={`min-h-[38px] rounded-xl border text-xs font-bold ${
                    customPaperMode === 'label'
                      ? 'bg-[#065F46] text-white border-[#065F46]'
                      : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700'
                  }`}
                >
                  สติกเกอร์ (ฉลาก)
                </button>
                <button
                  type="button"
                  onClick={() => setCustomPaperMode('continuous')}
                  className={`min-h-[38px] rounded-xl border text-xs font-bold ${
                    customPaperMode === 'continuous'
                      ? 'bg-[#065F46] text-white border-[#065F46]'
                      : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700'
                  }`}
                >
                  ม้วนต่อเนื่อง
                </button>
              </div>
            </div>

            <button
              type="submit"
              className="w-full min-h-[42px] rounded-xl bg-[#065F46] hover:bg-emerald-700 text-white text-xs font-extrabold"
            >
              บันทึกขนาดกระดาษ
            </button>
          </form>
        </div>
      )}

      {/* Order Detail Modal */}
      {detailOrder && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm sm:p-4"
          onClick={() => setDetailOrder(null)}
        >
          <div
            className="w-full max-w-lg max-h-[90dvh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span
                  className={`px-2 py-0.5 rounded text-xs font-extrabold ${
                    detailOrder.orderType === 'GF'
                      ? 'bg-emerald-500/15 text-[#065F46] dark:text-emerald-300'
                      : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                  }`}
                >
                  #{detailOrder.orderType}
                </span>
                <h3 className="text-base font-black font-mono text-slate-900 dark:text-white">
                  {getDisplayOrderCode(detailOrder)}
                </h3>
              </div>
              <button type="button" onClick={() => setDetailOrder(null)} className="p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] p-3">
                <div>
                  <span className="text-[10px] text-slate-500">วิธีชำระเงิน</span>
                  <div className="font-bold">{detailOrder.paymentMethod || 'ไม่ระบุ'}</div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">สถานะการพิมพ์</span>
                  <div className="font-bold">
                    {detailOrder.printStatus === 'printed' ? 'พิมพ์แล้ว' : 'รอพิมพ์'}
                  </div>
                </div>
                <div>
                  <span className="text-[10px] text-slate-500">คนขับมาถึงในเวลา</span>
                  <div className="font-mono font-bold">
                    {detailOrder.driverArrivalTime || detailOrder.orderDateTime}
                  </div>
                </div>
                {detailOrder.customerName && (
                  <div>
                    <span className="text-[10px] text-slate-500">ลูกค้า</span>
                    <div className="font-bold">{detailOrder.customerName}</div>
                  </div>
                )}
              </div>

              <div className="space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white">
                  รายการสินค้า ({detailOrder.items.length})
                </div>
                {detailOrder.items.length === 0 ? (
                  <div className="rounded-xl bg-slate-50 dark:bg-[#0B1120] p-3 text-slate-500">
                    ป้ายติดถุงด่วน (ไม่มีรายการสินค้าย่อย)
                  </div>
                ) : (
                  detailOrder.items.map((it) => (
                    <div
                      key={it.id}
                      className="rounded-xl bg-slate-50 dark:bg-[#0B1120] p-2.5 flex justify-between gap-2"
                    >
                      <div>
                        <div className="font-bold">
                          {it.quantity}× {it.name}
                        </div>
                        {it.options && <div className="text-[11px] text-slate-500">• {it.options}</div>}
                        {it.note && <div className="text-[11px] text-slate-500">หมายเหตุ: {it.note}</div>}
                      </div>
                      <div className="font-mono font-bold shrink-0">
                        {it.totalPrice !== undefined ? `฿${formatTHB(it.totalPrice)}` : '-'}
                      </div>
                    </div>
                  ))
                )}
              </div>

              {detailOrder.notes && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 p-2.5 text-amber-800 dark:text-amber-200 font-bold">
                  หมายเหตุออเดอร์: {detailOrder.notes}
                </div>
              )}

              {detailOrder.netTotal !== undefined && (
                <div className="rounded-xl bg-slate-100 dark:bg-[#0B1120] p-3 space-y-1 font-mono">
                  {detailOrder.subtotal !== undefined && (
                    <div className="flex justify-between">
                      <span>ยอดรวม</span>
                      <span>฿{formatTHB(detailOrder.subtotal)}</span>
                    </div>
                  )}
                  {detailOrder.discount !== undefined && detailOrder.discount > 0 && (
                    <div className="flex justify-between text-amber-600">
                      <span>ส่วนลด</span>
                      <span>-฿{formatTHB(detailOrder.discount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between font-black text-sm text-[#065F46] dark:text-emerald-400">
                    <span>ยอดสุทธิ</span>
                    <span>฿{formatTHB(detailOrder.netTotal)}</span>
                  </div>
                </div>
              )}
            </div>

            <div className="p-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2">
              {onEditOrderInBuilder && (
                <button
                  type="button"
                  onClick={() => {
                    const ord = detailOrder;
                    setDetailOrder(null);
                    onEditOrderInBuilder(ord);
                  }}
                  className="min-h-[40px] rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  แก้ไขในหน้าสร้างออเดอร์
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const ord = detailOrder;
                  setDetailOrder(null);
                  handleOpenPreview(ord, 'bag_tag');
                }}
                className="min-h-[40px] rounded-xl bg-[#065F46] text-white text-xs font-bold"
              >
                พิมพ์ใบปะหน้า
              </button>
            </div>
          </div>
        </div>
      )}

      <PrintPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={
          previewOrder
            ? `พิมพ์ออเดอร์ #${previewOrder.orderType} (${getDisplayOrderCode(previewOrder)})`
            : 'ตัวอย่างออเดอร์'
        }
        fileBaseName={`grab-order-${previewOrder?.orderType || 'GF'}-${
          previewOrder?.orderNumber.replace(/^#/, '') || 'doc'
        }`}
        buildSourceCanvas={buildPreviewCanvas}
        initialProfileOverride={effectiveLabelProfileOverride}
        onPrintedSuccess={async () => {
          if (previewOrder && orders.some((o) => o.id === previewOrder.id)) {
            const updated: GrabOrderRecord = {
              ...previewOrder,
              printStatus: 'printed',
              updatedAt: new Date().toISOString(),
            };
            const next = await saveGrabOrder(updated);
            onOrdersChange(next);
          }
        }}
      />
    </div>
  );
};
