import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { jsPDF } from 'jspdf';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Barcode,
  Calendar,
  Check,
  CheckCircle2,
  Copy,
  DollarSign,
  Download,
  Eye,
  FileImage,
  FileText,
  FolderOpen,
  Grid,
  History as HistoryIcon,
  Image as ImageIcon,
  Layers,
  Minus,
  Package,
  Plus,
  Printer,
  QrCode,
  Receipt,
  Redo2,
  RotateCw,
  Ruler,
  Save,
  Settings,
  ShoppingBag,
  Sparkles,
  Square,
  Sticker,
  Store,
  Tag,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';
import { AppSettings, TransactionRecord } from '../types/cashier';
import {
  BarcodeSymbology,
  LabelDesign,
  LabelElement,
  LabelPrintHistoryItem,
  LabelProductInfo,
  LabelProductRecord,
  LabelTemplate,
  LabelTemplateCategory,
  ProductFieldKey,
} from '../types/label';
import { ThermalPrinterProfile } from '../types/printer';
import { renderBarcodeDataUrl, renderQRDataUrl, validateBarcodeValue } from '../utils/barcodeUtils';
import {
  ConnectedBluetoothPrinter,
  getActivePrinterState,
  printCanvasWithProfile,
} from '../utils/bluetoothPrinter';
import { triggerHaptic } from '../utils/haptics';
import {
  exportLabelAsJPG,
  exportLabelAsPDF,
  exportLabelAsPNG,
  renderLabelToCanvas,
} from '../utils/labelExport';
import {
  deleteCustomLabelTemplate,
  deleteLabelDesign,
  deleteLabelProduct,
  extractProductsFromPOSTransactions,
  loadAllLabelTemplates,
  loadLabelDesigns,
  loadLabelPrintHistory,
  loadLabelProducts,
  loadShopLogoDataUrl,
  saveCustomLabelTemplate,
  saveLabelDesign,
  saveLabelPrintHistory,
  saveLabelProduct,
  saveShopLogoDataUrl,
} from '../utils/labelStorage';
import {
  BUILT_IN_LABEL_TEMPLATES,
  EMPTY_PRODUCT_INFO,
  LABEL_PAPER_PRESETS,
  resolveLabelElementDisplayText,
  TEMPLATE_CATEGORY_LABELS,
} from '../utils/labelTemplates';
import {
  DEFAULT_PRINTER_PROFILES,
  loadActivePrinterProfileId,
  loadPrinterProfiles,
  saveActivePrinterProfileId,
} from '../utils/printerStorage';
import {
  composeCanvasForThermalProfile,
  getEffectivePaperDimensions,
} from '../utils/thermalRenderer';
import { PrintPreviewModal } from './PrintPreviewModal';
import { ThermalPrinterSettingsPanel } from './ThermalPrinterSettingsPanel';

interface LabelDesignerViewProps {
  transactions: TransactionRecord[];
  settings: AppSettings;
  backSignal?: number;
  onHasOpenOverlayChange?: (hasOpenOverlay: boolean) => void;
  onSwitchToOrderSystem?: () => void;
}

type DesignerSubTab =
  | 'templates'
  | 'editor'
  | 'print_labels'
  | 'printer_settings';

interface BatchLabelItem {
  id: string;
  design: LabelDesign;
  copies: number;
}

const PRODUCT_FIELD_OPTIONS: Array<{ key: ProductFieldKey | ''; label: string }> = [
  { key: '', label: 'กำหนดข้อความเอง (ไม่อิงฟิลด์สินค้า)' },
  { key: 'productName', label: 'ชื่อสินค้า' },
  { key: 'price', label: 'ราคาขาย (฿)' },
  { key: 'specialPrice', label: 'ราคาพิเศษ' },
  { key: 'sku', label: 'รหัสสินค้า (SKU)' },
  { key: 'barcode', label: 'รหัสบาร์โค้ด' },
  { key: 'qrValue', label: 'ข้อมูล QR Code' },
  { key: 'mfgDate', label: 'วันผลิต' },
  { key: 'expDate', label: 'วันหมดอายุ' },
  { key: 'openDate', label: 'วันที่เปิดใช้' },
  { key: 'note', label: 'หมายเหตุ / คำอธิบาย' },
  { key: 'manufacturer', label: 'ชื่อร้าน / ผู้ผลิต' },
];

const FONT_FAMILIES = [
  { value: '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif', label: 'Noto Sans Thai (มาตรฐาน)' },
  { value: '"Plus Jakarta Sans", sans-serif', label: 'Plus Jakarta Sans' },
  { value: '"JetBrains Mono", monospace', label: 'JetBrains Mono (ตัวเลข/รหัส)' },
  { value: 'serif', label: 'Serif (คลาสสิก)' },
];

function cloneElements(elements: LabelElement[]): LabelElement[] {
  return elements.map((el) => ({ ...el }));
}

function createInitialDesign(shopName?: string): LabelDesign {
  const tpl = BUILT_IN_LABEL_TEMPLATES[0];
  const now = new Date().toISOString();
  return {
    id: `lbl-${Date.now()}`,
    name: tpl.name,
    widthMm: tpl.widthMm,
    heightMm: tpl.heightMm,
    elements: cloneElements(tpl.elements),
    productInfo: {
      ...EMPTY_PRODUCT_INFO,
      manufacturer: shopName || EMPTY_PRODUCT_INFO.manufacturer,
    },
    createdAt: now,
    updatedAt: now,
  };
}

function compressUploadedImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 420;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const w = Math.max(16, Math.round(img.width * scale));
        const h = Math.max(16, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('ไม่สามารถประมวลผลรูปภาพได้'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => reject(new Error('ไฟล์รูปภาพไม่ถูกต้อง'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('ไม่สามารถอ่านไฟล์รูปภาพได้'));
    reader.readAsDataURL(file);
  });
}

/**
 * Miniature proportional HTML/SVG preview card for any LabelTemplate (BUG 19)
 */
const TemplateThumbnailPreview: React.FC<{ tpl: LabelTemplate }> = ({ tpl }) => {
  const aspect = Math.max(0.6, Math.min(2.6, tpl.widthMm / Math.max(10, tpl.heightMm)));
  const previewW = aspect >= 1 ? 156 : Math.round(112 * aspect);
  const previewH = Math.round(previewW / aspect);
  const scale = previewW / tpl.widthMm;

  return (
    <div className="w-full h-28 rounded-xl bg-slate-200/70 dark:bg-[#070B14] border border-slate-200 dark:border-slate-800 flex items-center justify-center p-2 overflow-hidden">
      <div
        className="relative bg-white shadow-sm border border-slate-300 overflow-hidden shrink-0"
        style={{ width: `${previewW}px`, height: `${previewH}px` }}
      >
        {tpl.elements.map((el) => {
          const left = el.xMm * scale;
          const top = el.yMm * scale;
          const width = Math.max(2, el.widthMm * scale);
          const height = Math.max(el.type === 'line' ? 1 : 2, el.heightMm * scale);
          if (el.type === 'rect') {
            return (
              <div
                key={el.id}
                style={{
                  left,
                  top,
                  width,
                  height,
                  backgroundColor: el.backgroundColor || 'transparent',
                  border: `${Math.max(1, (el.borderWidthMm ?? 0.4) * scale)}px solid ${
                    el.borderColor || el.color || '#0F172A'
                  }`,
                }}
                className="absolute box-border"
              />
            );
          }
          if (el.type === 'line') {
            return (
              <div
                key={el.id}
                style={{
                  left,
                  top: top + height / 2,
                  width,
                  height: Math.max(1, (el.lineWidthMm ?? 0.4) * scale),
                  backgroundColor: el.color || '#0F172A',
                }}
                className="absolute"
              />
            );
          }
          if (el.type === 'barcode') {
            return (
              <div
                key={el.id}
                style={{
                  left,
                  top,
                  width,
                  height,
                  backgroundImage:
                    'repeating-linear-gradient(to right, #0F172A 0px, #0F172A 2px, transparent 2px, transparent 4px, #0F172A 4px, #0F172A 5px, transparent 5px, transparent 8px)',
                }}
                className="absolute opacity-85"
              />
            );
          }
          if (el.type === 'qrcode') {
            return (
              <div
                key={el.id}
                style={{ left, top, width, height }}
                className="absolute border-2 border-slate-900 bg-slate-100 grid grid-cols-3 gap-0.5 p-0.5"
              >
                <div className="bg-slate-900" />
                <div className="bg-transparent" />
                <div className="bg-slate-900" />
                <div className="bg-transparent" />
                <div className="bg-slate-900" />
                <div className="bg-transparent" />
                <div className="bg-slate-900" />
                <div className="bg-transparent" />
                <div className="bg-slate-900" />
              </div>
            );
          }
          const txt = resolveLabelElementDisplayText(el, tpl.productInfo);
          return (
            <div
              key={el.id}
              style={{
                left,
                top,
                width,
                height,
                fontSize: `${Math.max(5.5, ((el.fontSizePt || 10) * 25.4) / 72 * scale)}px`,
                fontWeight: el.fontWeight || 'normal',
                color: el.color || '#0F172A',
                textAlign: el.textAlign || 'left',
              }}
              className="absolute truncate leading-none flex items-center"
            >
              <span className="w-full truncate">{txt}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const LabelDesignerView: React.FC<LabelDesignerViewProps> = ({
  transactions,
  settings,
  backSignal = 0,
  onHasOpenOverlayChange,
  onSwitchToOrderSystem,
}) => {
  // Default landing tab is 'templates' so opening Label Designer shows immediate ready-to-use templates
  const [subTab, setSubTab] = useState<DesignerSubTab>('templates');
  const [design, setDesign] = useState<LabelDesign>(() => createInitialDesign(settings.shopName));
  const [selectedId, setSelectedId] = useState<string | null>(
    () => BUILT_IN_LABEL_TEMPLATES[0]?.elements[1]?.id || null
  );

  // Undo / Redo history
  const [undoStack, setUndoStack] = useState<LabelDesign[]>([]);
  const [redoStack, setRedoStack] = useState<LabelDesign[]>([]);

  // Canvas interaction & view
  const [zoom, setZoom] = useState<number>(1.2);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [customWidthInput, setCustomWidthInput] = useState<string>('50');
  const [customHeightInput, setCustomHeightInput] = useState<string>('30');
  const [copies, setCopies] = useState<number>(1);
  const [showProductPanel, setShowProductPanel] = useState<boolean>(false);

  // Persisted Label & Product Libraries
  const [savedDesigns, setSavedDesigns] = useState<LabelDesign[]>([]);
  const [templates, setTemplates] = useState<LabelTemplate[]>(BUILT_IN_LABEL_TEMPLATES);
  const [savedProducts, setSavedProducts] = useState<LabelProductRecord[]>([]);
  const [printHistory, setPrintHistory] = useState<LabelPrintHistoryItem[]>([]);
  const [batchQueue, setBatchQueue] = useState<BatchLabelItem[]>([]);
  const [shopLogoDataUrl, setShopLogoDataUrl] = useState<string>(() => loadShopLogoDataUrl());

  // Universal Thermal Printer Profiles (BUG 18)
  const [printerProfiles, setPrinterProfiles] = useState<ThermalPrinterProfile[]>(
    DEFAULT_PRINTER_PROFILES
  );
  const [activePrinterProfile, setActivePrinterProfile] = useState<ThermalPrinterProfile>(
    DEFAULT_PRINTER_PROFILES[0]
  );
  const [connectedPrinter, setConnectedPrinter] = useState<ConnectedBluetoothPrinter | null>(() =>
    getActivePrinterState()
  );
  const [isPrinting, setIsPrinting] = useState<boolean>(false);

  // Template Filter & Scope ('all' | 'mine')
  const [templateScope, setTemplateScope] = useState<'all' | 'mine'>('all');
  const [templateFilter, setTemplateFilter] = useState<'all' | LabelTemplateCategory>('all');

  // Live rendered barcode/QR preview map
  const [codePreviews, setCodePreviews] = useState<
    Record<string, { dataUrl?: string; error?: string }>
  >({});

  // Modals & notifications
  const [printPreviewOpen, setPrintPreviewOpen] = useState<boolean>(false);
  const [posPickerOpen, setPosPickerOpen] = useState<boolean>(false);
  const [saveTplModalOpen, setSaveTplModalOpen] = useState<boolean>(false);
  const [newTplName, setNewTplName] = useState<string>('');
  const [newTplCategory, setNewTplCategory] = useState<LabelTemplateCategory>('product');
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const canvasBoxRef = useRef<HTMLDivElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    elementId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
    pxPerMm: number;
    snapshotDesign: LabelDesign;
    moved: boolean;
  } | null>(null);

  const notify = useCallback((type: 'success' | 'error' | 'info', text: string) => {
    setStatusMessage({ type, text });
  }, []);

  useEffect(() => {
    if (!statusMessage) return;
    const t = setTimeout(() => setStatusMessage(null), 4000);
    return () => clearTimeout(t);
  }, [statusMessage]);

  // Initial load from isolated IndexedDB stores
  useEffect(() => {
    let active = true;
    (async () => {
      const [designs, allTpls, products, history, profiles] = await Promise.all([
        loadLabelDesigns(),
        loadAllLabelTemplates(),
        loadLabelProducts(),
        loadLabelPrintHistory(),
        loadPrinterProfiles(),
      ]);
      if (!active) return;
      setSavedDesigns(designs);
      setTemplates(allTpls);
      setSavedProducts(products);
      setPrintHistory(history);
      setPrinterProfiles(profiles);
      const activeId = loadActivePrinterProfileId();
      setActivePrinterProfile(profiles.find((p) => p.id === activeId) || profiles[0]);
      if (designs.length > 0) {
        setDesign(designs[0]);
        setCustomWidthInput(String(designs[0].widthMm));
        setCustomHeightInput(String(designs[0].heightMm));
        setSelectedId(designs[0].elements[0]?.id ?? null);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Report overlay modal state for Android Back Button handling
  useEffect(() => {
    onHasOpenOverlayChange?.(printPreviewOpen || posPickerOpen || saveTplModalOpen);
  }, [printPreviewOpen, posPickerOpen, saveTplModalOpen, onHasOpenOverlayChange]);

  const prevBackSignalRef = useRef<number>(backSignal);
  useEffect(() => {
    if (backSignal === prevBackSignalRef.current) return;
    prevBackSignalRef.current = backSignal;
    if (printPreviewOpen) {
      setPrintPreviewOpen(false);
    } else if (posPickerOpen) {
      setPosPickerOpen(false);
    } else if (saveTplModalOpen) {
      setSaveTplModalOpen(false);
    }
  }, [backSignal, printPreviewOpen, posPickerOpen, saveTplModalOpen]);

  const posProducts = useMemo(
    () => extractProductsFromPOSTransactions(transactions, settings.shopName),
    [transactions, settings.shopName]
  );

  useEffect(() => {
    setCustomWidthInput(String(design.widthMm));
    setCustomHeightInput(String(design.heightMm));
  }, [design.widthMm, design.heightMm]);

  // Live render barcode/QR elements
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const nextMap: Record<string, { dataUrl?: string; error?: string }> = {};
      for (const el of design.elements) {
        if (el.type === 'barcode') {
          const val =
            el.productFieldKey && design.productInfo[el.productFieldKey]
              ? design.productInfo[el.productFieldKey]
              : el.barcodeValue || design.productInfo.barcode || '8850123456788';
          const fmt = el.barcodeFormat || 'EAN13';
          const res = renderBarcodeDataUrl(fmt, val, el.color || '#000000');
          nextMap[el.id] = res.ok ? { dataUrl: res.dataUrl } : { error: res.error };
        } else if (el.type === 'qrcode') {
          const val =
            el.productFieldKey && design.productInfo[el.productFieldKey]
              ? design.productInfo[el.productFieldKey]
              : el.qrValue || design.productInfo.qrValue || design.productInfo.productName;
          const res = await renderQRDataUrl(val, el.color || '#000000', 240);
          nextMap[el.id] = res.ok ? { dataUrl: res.dataUrl } : { error: res.error };
        }
      }
      if (!cancelled) {
        setCodePreviews(nextMap);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [design.elements, design.productInfo]);

  const commitDesignChange = useCallback(
    (updater: (prev: LabelDesign) => LabelDesign, pushHistory = true) => {
      setDesign((prev) => {
        const next = updater(prev);
        if (pushHistory) {
          setUndoStack((u) => [...u.slice(-29), prev]);
          setRedoStack([]);
        }
        return {
          ...next,
          updatedAt: new Date().toISOString(),
        };
      });
    },
    []
  );

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevDesign = undoStack[undoStack.length - 1];
    setUndoStack((u) => u.slice(0, -1));
    setRedoStack((r) => [...r, design]);
    setDesign(prevDesign);
    triggerHaptic('tap');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const nextDesign = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    setUndoStack((u) => [...u, design]);
    setDesign(nextDesign);
    triggerHaptic('tap');
  };

  const selectedElement = useMemo(
    () => design.elements.find((el) => el.id === selectedId) || null,
    [design.elements, selectedId]
  );

  const pxPerMm = useMemo(() => {
    const base = design.widthMm >= 70 ? 3.5 : 4.5;
    return base * zoom;
  }, [design.widthMm, zoom]);

  const canvasWidthPx = Math.round(design.widthMm * pxPerMm);
  const canvasHeightPx = Math.round(design.heightMm * pxPerMm);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const drag = dragStateRef.current;
      if (!drag) return;
      const dxMm = (e.clientX - drag.startClientX) / drag.pxPerMm;
      const dyMm = (e.clientY - drag.startClientY) / drag.pxPerMm;
      if (Math.abs(dxMm) > 0.1 || Math.abs(dyMm) > 0.1) {
        drag.moved = true;
      }

      setDesign((prev) => ({
        ...prev,
        elements: prev.elements.map((el) => {
          if (el.id !== drag.elementId) return el;
          if (drag.mode === 'move') {
            const nx = Math.max(
              -5,
              Math.min(prev.widthMm - 2, Number((drag.origX + dxMm).toFixed(1)))
            );
            const ny = Math.max(
              -5,
              Math.min(prev.heightMm - 2, Number((drag.origY + dyMm).toFixed(1)))
            );
            return { ...el, xMm: nx, yMm: ny };
          }
          const nw = Math.max(3, Number((drag.origW + dxMm).toFixed(1)));
          const nh = Math.max(
            el.type === 'line' ? 0.4 : 3,
            Number((drag.origH + dyMm).toFixed(1))
          );
          return { ...el, widthMm: nw, heightMm: nh };
        }),
      }));
    };

    const onPointerUp = () => {
      const drag = dragStateRef.current;
      if (!drag) return;
      dragStateRef.current = null;
      if (drag.moved) {
        setUndoStack((u) => [...u.slice(-29), drag.snapshotDesign]);
        setRedoStack([]);
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, []);

  const startElementDrag = (
    e: React.PointerEvent,
    el: LabelElement,
    mode: 'move' | 'resize'
  ) => {
    e.stopPropagation();
    e.preventDefault();
    setSelectedId(el.id);
    dragStateRef.current = {
      mode,
      elementId: el.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.xMm,
      origY: el.yMm,
      origW: el.widthMm,
      origH: el.heightMm,
      pxPerMm,
      snapshotDesign: design,
      moved: false,
    };
  };

  const addElement = (
    kind:
      | 'text'
      | 'barcode'
      | 'qrcode'
      | 'line'
      | 'rect'
      | 'price'
      | 'product_name'
      | 'date'
      | 'logo'
  ) => {
    if (kind === 'logo') {
      if (!shopLogoDataUrl) {
        logoInputRef.current?.click();
        return;
      }
      const id = `logo-${Date.now()}`;
      const newEl: LabelElement = {
        id,
        type: 'image',
        roleTag: 'logo',
        xMm: 2.5,
        yMm: 2.5,
        widthMm: 12,
        heightMm: 12,
        rotation: 0,
        imageDataUrl: shopLogoDataUrl,
      };
      commitDesignChange((prev) => ({ ...prev, elements: [...prev.elements, newEl] }));
      setSelectedId(id);
      triggerHaptic('tap');
      notify('success', 'เพิ่มโลโก้ร้านลงบนป้ายแล้ว');
      return;
    }

    const id = `el-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
    let newEl: LabelElement;
    if (kind === 'price') {
      newEl = {
        id,
        type: 'text',
        roleTag: 'price',
        productFieldKey: 'price',
        xMm: 4,
        yMm: Math.max(4, Math.round(design.heightMm * 0.45)),
        widthMm: Math.min(28, design.widthMm - 8),
        heightMm: 8,
        rotation: 0,
        text: `฿${design.productInfo.price || '120'}`,
        fontSizePt: 15,
        fontWeight: 'bold',
        fontStyle: 'normal',
        textAlign: 'left',
        lineHeight: 1.15,
        color: '#0F172A',
      };
    } else if (kind === 'product_name') {
      newEl = {
        id,
        type: 'text',
        roleTag: 'product_name',
        productFieldKey: 'productName',
        xMm: 3,
        yMm: 3,
        widthMm: Math.min(40, design.widthMm - 6),
        heightMm: 6.5,
        rotation: 0,
        text: design.productInfo.productName || 'ชื่อสินค้า',
        fontSizePt: 11,
        fontWeight: 'bold',
        fontStyle: 'normal',
        textAlign: 'left',
        lineHeight: 1.15,
        color: '#0F172A',
      };
    } else if (kind === 'date') {
      newEl = {
        id,
        type: 'text',
        roleTag: 'date',
        productFieldKey: 'expDate',
        xMm: 3,
        yMm: Math.max(4, design.heightMm - 9),
        widthMm: Math.min(36, design.widthMm - 6),
        heightMm: 5,
        rotation: 0,
        text: `หมดอายุ: ${design.productInfo.expDate || '07/06/2570'}`,
        fontSizePt: 8.5,
        fontWeight: 'bold',
        fontStyle: 'normal',
        textAlign: 'left',
        lineHeight: 1.15,
        color: '#0F172A',
      };
    } else if (kind === 'text') {
      newEl = {
        id,
        type: 'text',
        xMm: 4,
        yMm: 4,
        widthMm: Math.min(32, design.widthMm - 8),
        heightMm: 6,
        rotation: 0,
        text: 'ข้อความใหม่',
        fontSizePt: 10,
        fontWeight: 'bold',
        fontStyle: 'normal',
        textAlign: 'left',
        lineHeight: 1.15,
        color: '#0F172A',
      };
    } else if (kind === 'barcode') {
      newEl = {
        id,
        type: 'barcode',
        xMm: 4,
        yMm: Math.max(4, design.heightMm - 14),
        widthMm: Math.min(36, design.widthMm - 8),
        heightMm: 11,
        rotation: 0,
        barcodeFormat: 'CODE128',
        barcodeValue: design.productInfo.sku || 'SC-001',
        productFieldKey: 'barcode',
        color: '#000000',
      };
    } else if (kind === 'qrcode') {
      newEl = {
        id,
        type: 'qrcode',
        xMm: 4,
        yMm: 4,
        widthMm: 16,
        heightMm: 16,
        rotation: 0,
        qrValue: design.productInfo.qrValue || design.productInfo.productName,
        productFieldKey: 'qrValue',
        color: '#000000',
      };
    } else if (kind === 'line') {
      newEl = {
        id,
        type: 'line',
        xMm: 3,
        yMm: Math.round(design.heightMm / 2),
        widthMm: Math.max(10, design.widthMm - 6),
        heightMm: 0.5,
        rotation: 0,
        lineWidthMm: 0.4,
        color: '#0F172A',
      };
    } else {
      newEl = {
        id,
        type: 'rect',
        xMm: 2,
        yMm: 2,
        widthMm: Math.max(10, design.widthMm - 4),
        heightMm: Math.max(8, design.heightMm - 4),
        rotation: 0,
        borderColor: '#0F172A',
        borderWidthMm: 0.4,
      };
    }

    commitDesignChange((prev) => ({
      ...prev,
      elements: [...prev.elements, newEl],
    }));
    setSelectedId(id);
    triggerHaptic('tap');
  };

  const handleImageUpload = async (
    e: React.ChangeEvent<HTMLInputElement>,
    asShopLogo = false
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressUploadedImage(file);
      if (asShopLogo) {
        saveShopLogoDataUrl(dataUrl);
        setShopLogoDataUrl(dataUrl);
      }
      const id = `${asShopLogo ? 'logo' : 'img'}-${Date.now()}`;
      const newEl: LabelElement = {
        id,
        type: 'image',
        roleTag: asShopLogo ? 'logo' : undefined,
        xMm: 3,
        yMm: 3,
        widthMm: asShopLogo ? 12 : 15,
        heightMm: asShopLogo ? 12 : 15,
        rotation: 0,
        imageDataUrl: dataUrl,
      };
      commitDesignChange((prev) => ({
        ...prev,
        elements: [...prev.elements, newEl],
      }));
      setSelectedId(id);
      notify('success', asShopLogo ? 'บันทึกและเพิ่มโลโก้ร้านลงบนป้ายแล้ว' : 'เพิ่มรูปภาพลงบนป้ายแล้ว');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ไม่สามารถเพิ่มรูปภาพได้');
    }
  };

  const updateSelectedElement = (patch: Partial<LabelElement>) => {
    if (!selectedId) return;
    commitDesignChange((prev) => ({
      ...prev,
      elements: prev.elements.map((el) => (el.id === selectedId ? { ...el, ...patch } : el)),
    }));
  };

  const moveSelectedLayer = (dir: 'forward' | 'backward') => {
    if (!selectedId) return;
    commitDesignChange((prev) => {
      const idx = prev.elements.findIndex((el) => el.id === selectedId);
      if (idx === -1) return prev;
      const targetIdx = dir === 'forward' ? idx + 1 : idx - 1;
      if (targetIdx < 0 || targetIdx >= prev.elements.length) return prev;
      const nextEls = [...prev.elements];
      const [moved] = nextEls.splice(idx, 1);
      nextEls.splice(targetIdx, 0, moved);
      return { ...prev, elements: nextEls };
    });
    triggerHaptic('tap');
  };

  const duplicateSelectedElement = () => {
    if (!selectedElement) return;
    const copy: LabelElement = {
      ...selectedElement,
      id: `el-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      xMm: Math.min(design.widthMm - 4, Number((selectedElement.xMm + 2).toFixed(1))),
      yMm: Math.min(design.heightMm - 4, Number((selectedElement.yMm + 2).toFixed(1))),
    };
    commitDesignChange((prev) => ({
      ...prev,
      elements: [...prev.elements, copy],
    }));
    setSelectedId(copy.id);
    triggerHaptic('tap');
  };

  const deleteSelectedElement = () => {
    if (!selectedId) return;
    commitDesignChange((prev) => ({
      ...prev,
      elements: prev.elements.filter((el) => el.id !== selectedId),
    }));
    setSelectedId(null);
    triggerHaptic('tap');
  };

  const handleApplyPaperSize = (wMm: number, hMm: number) => {
    const w = Math.max(15, Math.min(120, Math.round(wMm)));
    const h = Math.max(10, Math.min(120, Math.round(hMm)));
    commitDesignChange((prev) => ({
      ...prev,
      widthMm: w,
      heightMm: h,
    }));
  };

  const handleSaveCurrentDesign = async (asCopy = false) => {
    const now = new Date().toISOString();
    const target: LabelDesign = asCopy
      ? {
          ...design,
          id: `lbl-${Date.now()}`,
          name: `${design.name} (สำเนา)`,
          elements: cloneElements(design.elements),
          createdAt: now,
          updatedAt: now,
        }
      : { ...design, updatedAt: now };

    const next = await saveLabelDesign(target);
    setSavedDesigns(next);
    setDesign(target);
    triggerHaptic('success');
    notify('success', asCopy ? 'บันทึกสำเนาป้ายสินค้าแล้ว' : 'บันทึกแบบป้ายสินค้าลงเครื่องแล้ว');
  };

  const handleDeleteSavedDesign = async (id: string) => {
    const next = await deleteLabelDesign(id);
    setSavedDesigns(next);
    notify('info', 'ลบแบบป้ายที่บันทึกแล้ว');
  };

  const handleApplyTemplate = (tpl: LabelTemplate, openEditor = true) => {
    const now = new Date().toISOString();
    const nextDesign: LabelDesign = {
      id: `lbl-${Date.now()}`,
      name: tpl.name,
      widthMm: tpl.widthMm,
      heightMm: tpl.heightMm,
      elements: cloneElements(tpl.elements),
      productInfo: { ...design.productInfo },
      createdAt: now,
      updatedAt: now,
    };
    setUndoStack((u) => [...u.slice(-29), design]);
    setRedoStack([]);
    setDesign(nextDesign);
    setSelectedId(nextDesign.elements[1]?.id || nextDesign.elements[0]?.id || null);
    if (openEditor) setSubTab('editor');
    triggerHaptic('success');
    notify('success', `ใช้งานแม่แบบ "${tpl.name}" แล้ว`);
  };

  const handleDuplicateTemplate = async (tpl: LabelTemplate) => {
    const copyTpl: LabelTemplate = {
      ...tpl,
      id: `custom-tpl-${Date.now()}`,
      name: `${tpl.name} (สำเนา)`,
      isBuiltIn: false,
      elements: cloneElements(tpl.elements),
      productInfo: { ...tpl.productInfo },
      updatedAt: new Date().toISOString(),
    };
    const all = await saveCustomLabelTemplate(copyTpl);
    setTemplates(all);
    setTemplateScope('mine');
    triggerHaptic('success');
    notify('success', `ทำสำเนาแม่แบบ "${tpl.name}" แล้ว`);
  };

  const handleSaveAsTemplate = async () => {
    const trimmed = newTplName.trim() || design.name || 'แม่แบบของฉัน';
    const tpl: LabelTemplate = {
      id: `custom-tpl-${Date.now()}`,
      name: trimmed,
      category: newTplCategory,
      isBuiltIn: false,
      widthMm: design.widthMm,
      heightMm: design.heightMm,
      elements: cloneElements(design.elements),
      productInfo: { ...design.productInfo },
      updatedAt: new Date().toISOString(),
    };
    const all = await saveCustomLabelTemplate(tpl);
    setTemplates(all);
    setSaveTplModalOpen(false);
    setNewTplName('');
    triggerHaptic('success');
    notify('success', `บันทึกแม่แบบ "${trimmed}" แล้ว`);
  };

  const handleDeleteTemplate = async (id: string) => {
    const all = await deleteCustomLabelTemplate(id);
    setTemplates(all);
    notify('info', 'ลบแม่แบบที่กำหนดเองแล้ว');
  };

  const handleApplyProductToDesign = (info: LabelProductInfo, labelName?: string) => {
    commitDesignChange((prev) => ({
      ...prev,
      name: labelName ? `${labelName}` : info.productName || prev.name,
      productInfo: { ...info },
    }));
    triggerHaptic('success');
    notify('success', `นำข้อมูล "${info.productName}" ใส่ในป้ายสินค้าแล้ว`);
  };

  const handleSaveProductToCatalog = async () => {
    if (!design.productInfo.productName.trim()) {
      notify('error', 'กรุณากรอกชื่อสินค้าก่อนบันทึก');
      return;
    }
    const rec: LabelProductRecord = {
      id: `prod-${Date.now()}`,
      productInfo: { ...design.productInfo },
      source: 'manual',
      updatedAt: new Date().toISOString(),
    };
    const next = await saveLabelProduct(rec);
    setSavedProducts(next);
    triggerHaptic('success');
    notify('success', `บันทึก "${design.productInfo.productName}" ลงคลังสินค้าป้ายแล้ว`);
  };

  const handleDeleteCatalogProduct = async (id: string) => {
    const next = await deleteLabelProduct(id);
    setSavedProducts(next);
    notify('info', 'ลบข้อมูลสินค้าจากคลังป้ายแล้ว');
  };

  const recordPrintHistory = useCallback(
    async (
      targetDesign: LabelDesign,
      outputType: LabelPrintHistoryItem['outputType'],
      printCopies: number
    ) => {
      const item: LabelPrintHistoryItem = {
        id: `prn-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        designId: targetDesign.id,
        designName: targetDesign.name || targetDesign.productInfo.productName || 'ป้ายสินค้า',
        widthMm: targetDesign.widthMm,
        heightMm: targetDesign.heightMm,
        copies: printCopies,
        outputType,
        printedAt: new Date().toISOString(),
        snapshot: {
          ...targetDesign,
          elements: cloneElements(targetDesign.elements),
          productInfo: { ...targetDesign.productInfo },
        },
      };
      const next = await saveLabelPrintHistory(item);
      setPrintHistory(next);
    },
    []
  );

  const buildLabelCanvasForPreview = useCallback(
    async (profile: ThermalPrinterProfile) => {
      const dims = getEffectivePaperDimensions(profile);
      const targetW = dims.printableWidthMm;
      const targetH = dims.printableHeightMm;
      const sx = targetW / Math.max(10, design.widthMm);
      const sy = targetH / Math.max(10, design.heightMm);
      const fScale = Math.min(sx, sy) * (profile.fontScale || 1.0);
      const needsAdapt =
        Math.abs(targetW - design.widthMm) > 0.5 ||
        Math.abs(targetH - design.heightMm) > 0.5 ||
        Math.abs((profile.fontScale || 1.0) - 1.0) > 0.02;

      if (!needsAdapt) {
        return renderLabelToCanvas(design, 16);
      }

      const adaptedDesign: LabelDesign = {
        ...design,
        widthMm: targetW,
        heightMm: targetH,
        elements: design.elements.map((el) => ({
          ...el,
          xMm: Number((el.xMm * sx).toFixed(2)),
          yMm: Number((el.yMm * sy).toFixed(2)),
          widthMm: Number(Math.max(1, el.widthMm * sx).toFixed(2)),
          heightMm: Number(Math.max(1, el.heightMm * sy).toFixed(2)),
          fontSizePt: el.fontSizePt ? Number(Math.max(5, el.fontSizePt * fScale).toFixed(1)) : el.fontSizePt,
        })),
      };
      return renderLabelToCanvas(adaptedDesign, 16);
    },
    [design]
  );

  const handleExportQuick = async (format: 'png' | 'jpg' | 'pdf') => {
    try {
      if (format === 'png') await exportLabelAsPNG(design);
      if (format === 'jpg') await exportLabelAsJPG(design);
      if (format === 'pdf') await exportLabelAsPDF(design, copies);
      await recordPrintHistory(design, format, format === 'pdf' ? copies : 1);
      triggerHaptic('success');
      notify('success', `ส่งออกไฟล์ ${format.toUpperCase()} เรียบร้อยแล้ว`);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'ส่งออกไฟล์ไม่สำเร็จ');
    }
  };

  const handleAddToBatchQueue = () => {
    const safeCopies = Math.max(1, Math.min(100, Math.round(copies)));
    const item: BatchLabelItem = {
      id: `batch-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      design: {
        ...design,
        elements: cloneElements(design.elements),
        productInfo: { ...design.productInfo },
      },
      copies: safeCopies,
    };
    setBatchQueue((q) => [...q, item]);
    triggerHaptic('success');
    notify(
      'success',
      `เพิ่ม "${design.productInfo.productName || design.name}" (${safeCopies} ดวง) เข้าคิวพิมพ์ป้ายแล้ว`
    );
  };

  const handleExportBatchPDF = async () => {
    if (batchQueue.length === 0) return;
    try {
      const first = batchQueue[0].design;
      const doc = new jsPDF({
        orientation: first.widthMm >= first.heightMm ? 'landscape' : 'portrait',
        unit: 'mm',
        format: [first.widthMm, first.heightMm],
      });
      let firstPage = true;
      for (const entry of batchQueue) {
        const canvas = await renderLabelToCanvas(entry.design, 11.811);
        const imgData = canvas.toDataURL('image/png');
        const orient = entry.design.widthMm >= entry.design.heightMm ? 'landscape' : 'portrait';
        for (let c = 0; c < entry.copies; c++) {
          if (!firstPage) {
            doc.addPage([entry.design.widthMm, entry.design.heightMm], orient);
          }
          firstPage = false;
          doc.addImage(
            imgData,
            'PNG',
            0,
            0,
            entry.design.widthMm,
            entry.design.heightMm,
            undefined,
            'FAST'
          );
        }
        await recordPrintHistory(entry.design, 'pdf', entry.copies);
      }
      doc.save(`smart-cashier-360-batch-labels-${Date.now()}.pdf`);
      triggerHaptic('success');
      notify('success', 'ส่งออก PDF ชุดป้ายสินค้าหลายดวงเรียบร้อยแล้ว');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'สร้างไฟล์ PDF ชุดป้ายไม่สำเร็จ');
    }
  };

  const handlePrintBatchViaBluetooth = async () => {
    if (batchQueue.length === 0) return;
    setIsPrinting(true);
    try {
      for (const item of batchQueue) {
        const profileForLabel: ThermalPrinterProfile = {
          ...activePrinterProfile,
          paperMode: 'label',
          paperWidthMm: item.design.widthMm,
          paperHeightMm: item.design.heightMm,
        };
        const rawCanvas = await renderLabelToCanvas(item.design, 8);
        const composed = composeCanvasForThermalProfile(rawCanvas, profileForLabel, 8);
        await printCanvasWithProfile(composed.canvas, profileForLabel, item.copies);
        await recordPrintHistory(item.design, 'bluetooth', item.copies);
      }
      triggerHaptic('success');
      notify('success', `พิมพ์ชุดป้าย ${batchQueue.length} รายการผ่าน Bluetooth สำเร็จ`);
    } catch (err) {
      triggerHaptic('error');
      notify('error', err instanceof Error ? err.message : 'พิมพ์ชุดป้ายไม่สำเร็จ');
    } finally {
      setIsPrinting(false);
    }
  };

  const filteredTemplates = useMemo(() => {
    return templates.filter((t) => {
      if (templateScope === 'mine' && t.isBuiltIn) return false;
      if (templateFilter !== 'all' && t.category !== templateFilter) return false;
      return true;
    });
  }, [templates, templateScope, templateFilter]);

  const barcodeValidation = useMemo(() => {
    if (!selectedElement || selectedElement.type !== 'barcode') return null;
    const val =
      selectedElement.productFieldKey && design.productInfo[selectedElement.productFieldKey]
        ? design.productInfo[selectedElement.productFieldKey]
        : selectedElement.barcodeValue || design.productInfo.barcode || '';
    const check = validateBarcodeValue(selectedElement.barcodeFormat || 'EAN13', val);
    const tooNarrow = selectedElement.widthMm < 18 || selectedElement.heightMm < 7;
    return {
      valid: check.valid,
      error: check.error || '',
      scanHint: tooNarrow ? 'คำแนะนำ: ขยายกว้าง ≥ 18 มม. และสูง ≥ 7 มม. เพื่อสแกนง่าย' : '',
    };
  }, [selectedElement, design.productInfo]);

  const SUB_TABS: Array<{ id: DesignerSubTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'templates', label: '1. แม่แบบป้าย', icon: Layers },
    { id: 'editor', label: '2. ออกแบบป้าย', icon: Sparkles },
    { id: 'print_labels', label: '3. พิมพ์ป้าย & คิว', icon: Printer },
    { id: 'printer_settings', label: '4. เครื่องพิมพ์', icon: Settings },
  ];

  return (
    <div className="space-y-4">
      {/* Clean Dedicated SMART LABEL DESIGNER Header & 4-Section Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0">
              <Sticker className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight">
                SMART LABEL DESIGNER (ออกแบบป้ายสินค้า)
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ป้ายปัจจุบัน: {design.widthMm}×{design.heightMm} มม. • เครื่องพิมพ์:{' '}
                {activePrinterProfile.paperWidthMm} มม. ({activePrinterProfile.protocol.toUpperCase()})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setPrintPreviewOpen(true)}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm"
            >
              <Eye className="h-4 w-4" /> พรีวิว & พิมพ์ป้าย
            </button>
            <button
              type="button"
              onClick={() => void handleSaveCurrentDesign(false)}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm"
            >
              <Save className="h-4 w-4" /> บันทึกป้าย
            </button>
            {onSwitchToOrderSystem && (
              <button
                type="button"
                onClick={onSwitchToOrderSystem}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                <ShoppingBag className="h-4 w-4 text-emerald-600" /> ออเดอร์ Grab
              </button>
            )}
          </div>
        </div>

        {/* 4 Clean Sub-Tabs */}
        <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] p-1">
          {SUB_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = subTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSubTab(tab.id)}
                className={`min-h-[40px] inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-white dark:bg-[#141C2F] text-emerald-600 dark:text-emerald-400 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {statusMessage && (
        <div
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : statusMessage.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
              : 'bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          <span>{statusMessage.text}</span>
          <button type="button" onClick={() => setStatusMessage(null)} className="p-1">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* SUB-TAB 1: SMART LABEL DESIGNER EDITOR (BUG 21) */}
      {subTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 space-y-3">
            {/* Toolbar: 10 Element Types + Undo/Redo */}
            <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-500">
                  เพิ่มองค์ประกอบ (10 รูปแบบ):
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    title="ย้อนกลับ (Undo)"
                    className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    <Undo2 className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleRedo}
                    disabled={redoStack.length === 0}
                    title="ทำซ้ำ (Redo)"
                    className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-slate-200 disabled:opacity-40"
                  >
                    <Redo2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => addElement('text')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <Type className="h-3.5 w-3.5" /> ข้อความ
                </button>
                <button
                  type="button"
                  onClick={() => addElement('product_name')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <Package className="h-3.5 w-3.5" /> ชื่อสินค้า
                </button>
                <button
                  type="button"
                  onClick={() => addElement('price')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <DollarSign className="h-3.5 w-3.5" /> ราคา
                </button>
                <button
                  type="button"
                  onClick={() => addElement('date')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <Calendar className="h-3.5 w-3.5" /> วันที่
                </button>
                <button
                  type="button"
                  onClick={() => addElement('barcode')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <Barcode className="h-3.5 w-3.5" /> บาร์โค้ด
                </button>
                <button
                  type="button"
                  onClick={() => addElement('qrcode')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <QrCode className="h-3.5 w-3.5" /> QR
                </button>
                <button
                  type="button"
                  onClick={() => addElement('line')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <Minus className="h-3.5 w-3.5" /> เส้นคั่น
                </button>
                <button
                  type="button"
                  onClick={() => addElement('rect')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <Square className="h-3.5 w-3.5" /> กรอบ
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-500/15"
                >
                  <ImageIcon className="h-3.5 w-3.5" /> รูปภาพ
                </button>
                <button
                  type="button"
                  onClick={() => addElement('logo')}
                  className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300"
                >
                  <Store className="h-3.5 w-3.5" /> โลโก้ร้าน
                </button>
                {shopLogoDataUrl && (
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="min-h-[34px] inline-flex items-center gap-1 rounded-lg bg-slate-100 dark:bg-[#1E293B] px-2 py-1 text-[10px] font-bold text-slate-500"
                    title="เปลี่ยนไฟล์โลโก้ร้าน"
                  >
                    เปลี่ยนโลโก้
                  </button>
                )}
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload(e, false)}
                  className="hidden"
                />
                <input
                  ref={logoInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleImageUpload(e, true)}
                  className="hidden"
                />
              </div>

              {/* Paper Size & POS Picker Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Ruler className="h-3.5 w-3.5 text-slate-400" />
                  <select
                    aria-label="เลือกขนาดกระดาษป้าย"
                    value={`${design.widthMm}x${design.heightMm}`}
                    onChange={(e) => {
                      const found = LABEL_PAPER_PRESETS.find((p) => p.id === e.target.value);
                      if (found) handleApplyPaperSize(found.widthMm, found.heightMm);
                    }}
                    className="rounded-lg bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-bold text-slate-800 dark:text-slate-200"
                  >
                    {LABEL_PAPER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                    {!LABEL_PAPER_PRESETS.some(
                      (p) => p.id === `${design.widthMm}x${design.heightMm}`
                    ) && (
                      <option value={`${design.widthMm}x${design.heightMm}`}>
                        กำหนดเอง ({design.widthMm}×{design.heightMm} มม.)
                      </option>
                    )}
                  </select>
                  <button
                    type="button"
                    onClick={() => setPosPickerOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg bg-blue-500/10 border border-blue-500/30 px-2.5 py-1 text-xs font-bold text-blue-600 dark:text-blue-400"
                  >
                    <ShoppingBag className="h-3.5 w-3.5" /> ดึงสินค้า POS ({posProducts.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowProductPanel((v) => !v)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold ${
                      showProductPanel
                        ? 'bg-emerald-600 text-white'
                        : 'bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    ข้อมูลสินค้าบนป้าย
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowGrid((g) => !g)}
                    className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${
                      showGrid
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'bg-slate-100 dark:bg-[#1E293B] text-slate-500'
                    }`}
                  >
                    <Grid className="h-3.5 w-3.5" /> ตาราง
                  </button>
                  <input
                    type="range"
                    min={0.8}
                    max={1.8}
                    step={0.1}
                    value={zoom}
                    onChange={(e) => setZoom(parseFloat(e.target.value))}
                    aria-label="ซูมแคนวาส"
                    className="w-16 accent-emerald-500"
                  />
                  <span className="text-[11px] font-mono font-bold text-slate-500">
                    {Math.round(zoom * 100)}%
                  </span>
                </div>
              </div>
            </div>

            {/* Collapsible Product Fields Quick Editor */}
            {showProductPanel && (
              <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    แก้ไขข้อมูลสินค้าสำหรับป้ายนี้
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSaveProductToCatalog()}
                    className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                  >
                    + บันทึกเข้าคลังสินค้า
                  </button>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {(
                    [
                      ['productName', 'ชื่อสินค้า'],
                      ['price', 'ราคา (฿)'],
                      ['specialPrice', 'ราคาพิเศษ'],
                      ['sku', 'SKU'],
                      ['barcode', 'บาร์โค้ด'],
                      ['mfgDate', 'วันผลิต'],
                      ['expDate', 'วันหมดอายุ'],
                      ['openDate', 'วันเปิดใช้'],
                      ['manufacturer', 'ชื่อร้าน/ผู้ผลิต'],
                    ] as Array<[ProductFieldKey, string]>
                  ).map(([k, lbl]) => (
                    <div key={k}>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        {lbl}
                      </label>
                      <input
                        type="text"
                        value={design.productInfo[k]}
                        onChange={(e) => {
                          const val = e.target.value;
                          commitDesignChange(
                            (p) => ({
                              ...p,
                              productInfo: { ...p.productInfo, [k]: val },
                            }),
                            false
                          );
                        }}
                        className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Interactive Canvas Viewport */}
            <div className="rounded-2xl bg-slate-200/80 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-800 p-4 overflow-auto flex flex-col items-center justify-center min-h-[260px]">
              <div
                className="flex justify-between text-[9px] font-mono text-slate-500 mb-1 select-none"
                style={{ width: `${canvasWidthPx}px` }}
              >
                <span>0 มม.</span>
                <span>{Math.round(design.widthMm / 2)} มม.</span>
                <span>{design.widthMm} มม.</span>
              </div>

              <div
                ref={canvasBoxRef}
                onClick={() => setSelectedId(null)}
                style={{
                  width: `${canvasWidthPx}px`,
                  height: `${canvasHeightPx}px`,
                  backgroundImage: showGrid
                    ? `linear-gradient(to right, rgba(148,163,184,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.18) 1px, transparent 1px)`
                    : undefined,
                  backgroundSize: showGrid ? `${5 * pxPerMm}px ${5 * pxPerMm}px` : undefined,
                }}
                className="relative bg-white shadow-xl rounded-md border border-slate-300 overflow-hidden select-none shrink-0"
              >
                {design.elements.map((el) => {
                  const isSelected = el.id === selectedId;
                  const left = el.xMm * pxPerMm;
                  const top = el.yMm * pxPerMm;
                  const width = Math.max(8, el.widthMm * pxPerMm);
                  const height = Math.max(el.type === 'line' ? 6 : 10, el.heightMm * pxPerMm);
                  const displayText =
                    el.type === 'text'
                      ? resolveLabelElementDisplayText(el, design.productInfo)
                      : '';
                  const codePreview = codePreviews[el.id];

                  return (
                    <div
                      key={el.id}
                      onPointerDown={(e) => startElementDrag(e, el, 'move')}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedId(el.id);
                      }}
                      style={{
                        left: `${left}px`,
                        top: `${top}px`,
                        width: `${width}px`,
                        height: `${height}px`,
                        transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                      }}
                      className={`absolute touch-none cursor-move ${
                        isSelected
                          ? 'ring-2 ring-emerald-500 ring-offset-1 z-20'
                          : 'hover:ring-1 hover:ring-blue-400 z-10'
                      }`}
                    >
                      {el.type === 'rect' && (
                        <div
                          className="w-full h-full"
                          style={{
                            backgroundColor: el.backgroundColor || 'transparent',
                            borderStyle: 'solid',
                            borderColor: el.borderColor || el.color || '#0F172A',
                            borderWidth: `${Math.max(1, (el.borderWidthMm ?? 0.4) * pxPerMm)}px`,
                          }}
                        />
                      )}

                      {el.type === 'line' && (
                        <div className="w-full h-full flex items-center">
                          <div
                            className="w-full"
                            style={{
                              height: `${Math.max(1.5, (el.lineWidthMm ?? 0.4) * pxPerMm)}px`,
                              backgroundColor: el.color || '#0F172A',
                            }}
                          />
                        </div>
                      )}

                      {el.type === 'text' && (
                        <div
                          className="w-full h-full flex items-center overflow-hidden px-0.5"
                          style={{
                            fontSize: `${((el.fontSizePt || 10) * 25.4) / 72 * pxPerMm}px`,
                            fontFamily:
                              el.fontFamily || '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif',
                            fontWeight: el.fontWeight || 'normal',
                            fontStyle: el.fontStyle || 'normal',
                            lineHeight: el.lineHeight || 1.15,
                            color: el.color || '#0F172A',
                            justifyContent:
                              el.textAlign === 'center'
                                ? 'center'
                                : el.textAlign === 'right'
                                ? 'flex-end'
                                : 'flex-start',
                            textAlign: el.textAlign || 'left',
                          }}
                        >
                          <span className="break-words w-full">{displayText || 'ข้อความ'}</span>
                        </div>
                      )}

                      {(el.type === 'barcode' || el.type === 'qrcode') && (
                        <div className="w-full h-full flex items-center justify-center bg-white/60 overflow-hidden">
                          {codePreview?.dataUrl ? (
                            <img
                              src={codePreview.dataUrl}
                              alt={el.type}
                              draggable={false}
                              className="w-full h-full object-contain pointer-events-none"
                            />
                          ) : (
                            <div className="text-[9px] font-bold text-rose-600 text-center px-1 leading-tight">
                              {codePreview?.error || 'รหัสไม่ถูกต้อง'}
                            </div>
                          )}
                        </div>
                      )}

                      {el.type === 'image' && el.imageDataUrl && (
                        <img
                          src={el.imageDataUrl}
                          alt="label-asset"
                          draggable={false}
                          className="w-full h-full object-contain pointer-events-none"
                        />
                      )}

                      {isSelected && (
                        <div
                          onPointerDown={(e) => startElementDrag(e, el, 'resize')}
                          title="ลากเพื่อปรับขนาด"
                          className="absolute -right-2 -bottom-2 h-4 w-4 rounded-full bg-emerald-500 border-2 border-white shadow cursor-nwse-resize touch-none"
                        />
                      )}
                    </div>
                  );
                })}
              </div>

              {/* Quick Export & Print Bar */}
              <div className="mt-4 w-full flex flex-wrap items-center justify-center gap-2">
                <div className="flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 px-2.5 py-1.5">
                  <span className="text-xs font-bold text-slate-600 dark:text-slate-300">จำนวน:</span>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={copies}
                    onChange={(e) =>
                      setCopies(Math.max(1, Math.min(100, Number(e.target.value) || 1)))
                    }
                    className="w-12 rounded-lg bg-slate-100 dark:bg-[#0B1120] px-1.5 py-0.5 text-center text-xs font-bold font-mono"
                  />
                  <span className="text-xs text-slate-500">ดวง</span>
                </div>

                <button
                  type="button"
                  onClick={handleAddToBatchQueue}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold"
                >
                  <Plus className="h-3.5 w-3.5 text-emerald-500" /> เข้าคิวพิมพ์ป้าย
                </button>

                <button
                  type="button"
                  onClick={() => setPrintPreviewOpen(true)}
                  className="min-h-[36px] inline-flex items-center gap-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white shadow-sm"
                >
                  <Printer className="h-3.5 w-3.5" /> พรีวิว/พิมพ์/ส่งออก
                </button>
              </div>
            </div>
          </div>

          {/* Right Panel: Design Metadata + Object Inspector */}
          <div className="lg:col-span-5 space-y-3">
            <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  ชื่อแบบป้าย
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setNewTplName(design.name);
                    setSaveTplModalOpen(true);
                  }}
                  className="text-xs font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  + บันทึกเป็นแม่แบบ
                </button>
              </div>
              <input
                type="text"
                value={design.name}
                onChange={(e) => commitDesignChange((p) => ({ ...p, name: e.target.value }), false)}
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm font-bold"
              />

              <div className="grid grid-cols-3 gap-2 pt-1">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">กว้าง (มม.)</label>
                  <input
                    type="number"
                    min={15}
                    max={120}
                    value={customWidthInput}
                    onChange={(e) => setCustomWidthInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">สูง (มม.)</label>
                  <input
                    type="number"
                    min={10}
                    max={120}
                    value={customHeightInput}
                    onChange={(e) => setCustomHeightInput(e.target.value)}
                    className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono font-bold"
                  />
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    onClick={() =>
                      handleApplyPaperSize(
                        parseFloat(customWidthInput) || 50,
                        parseFloat(customHeightInput) || 30
                      )
                    }
                    className="w-full min-h-[34px] rounded-lg bg-slate-800 dark:bg-slate-700 text-white text-xs font-bold"
                  >
                    ปรับขนาด
                  </button>
                </div>
              </div>
            </div>

            {/* Object Inspector */}
            <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
              {selectedElement ? (
                <>
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-white">
                      คุณสมบัติ ({selectedElement.type.toUpperCase()})
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => moveSelectedLayer('backward')}
                        title="ส่งไปด้านหลัง (Layer Down)"
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#1E293B]"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => moveSelectedLayer('forward')}
                        title="นำมาด้านหน้า (Layer Up)"
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#1E293B]"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={duplicateSelectedElement}
                        title="ทำสำเนาองค์ประกอบ"
                        className="p-1.5 rounded-lg bg-slate-100 dark:bg-[#1E293B]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={deleteSelectedElement}
                        title="ลบองค์ประกอบ"
                        className="p-1.5 rounded-lg bg-rose-500/10 text-rose-600 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2">
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">X (มม.)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={selectedElement.xMm}
                        onChange={(e) =>
                          updateSelectedElement({ xMm: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">Y (มม.)</label>
                      <input
                        type="number"
                        step="0.5"
                        value={selectedElement.yMm}
                        onChange={(e) =>
                          updateSelectedElement({ yMm: parseFloat(e.target.value) || 0 })
                        }
                        className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">กว้าง</label>
                      <input
                        type="number"
                        step="0.5"
                        min={2}
                        value={selectedElement.widthMm}
                        onChange={(e) =>
                          updateSelectedElement({
                            widthMm: Math.max(2, parseFloat(e.target.value) || 5),
                          })
                        }
                        className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500">สูง</label>
                      <input
                        type="number"
                        step="0.5"
                        min={0.4}
                        value={selectedElement.heightMm}
                        onChange={(e) =>
                          updateSelectedElement({
                            heightMm: Math.max(0.4, parseFloat(e.target.value) || 5),
                          })
                        }
                        className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1">
                      <RotateCw className="h-3.5 w-3.5" /> หมุน ({selectedElement.rotation || 0}°)
                    </span>
                    <div className="flex items-center gap-1">
                      {[0, 90, 180, 270].map((deg) => (
                        <button
                          key={deg}
                          type="button"
                          onClick={() => updateSelectedElement({ rotation: deg })}
                          className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                            (selectedElement.rotation || 0) === deg
                              ? 'bg-emerald-500 text-white'
                              : 'bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {deg}°
                        </button>
                      ))}
                    </div>
                  </div>

                  {selectedElement.type === 'text' && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          เชื่อมโยงฟิลด์สินค้าอัตโนมัติ
                        </label>
                        <select
                          value={selectedElement.productFieldKey || ''}
                          onChange={(e) =>
                            updateSelectedElement({
                              productFieldKey: (e.target.value as ProductFieldKey) || undefined,
                            })
                          }
                          className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold"
                        >
                          {PRODUCT_FIELD_OPTIONS.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      {!selectedElement.productFieldKey && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            ข้อความ
                          </label>
                          <input
                            type="text"
                            value={selectedElement.text || ''}
                            onChange={(e) => updateSelectedElement({ text: e.target.value })}
                            className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
                          />
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            ฟอนต์
                          </label>
                          <select
                            value={selectedElement.fontFamily || FONT_FAMILIES[0].value}
                            onChange={(e) => updateSelectedElement({ fontFamily: e.target.value })}
                            className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-xs"
                          >
                            {FONT_FAMILIES.map((f) => (
                              <option key={f.label} value={f.value}>
                                {f.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            ขนาด (pt)
                          </label>
                          <input
                            type="number"
                            min={5}
                            max={42}
                            value={selectedElement.fontSizePt || 10}
                            onChange={(e) =>
                              updateSelectedElement({
                                fontSizePt: Math.max(5, Number(e.target.value) || 10),
                              })
                            }
                            className="w-full rounded-lg bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          ระยะบรรทัด (Line Height): {(selectedElement.lineHeight || 1.15).toFixed(2)}
                        </label>
                        <input
                          type="range"
                          min={0.9}
                          max={2.0}
                          step={0.05}
                          value={selectedElement.lineHeight || 1.15}
                          onChange={(e) =>
                            updateSelectedElement({ lineHeight: Number(e.target.value) })
                          }
                          className="w-full accent-emerald-500"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedElement({
                                fontWeight: selectedElement.fontWeight === 'bold' ? 'normal' : 'bold',
                              })
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-extrabold ${
                              selectedElement.fontWeight === 'bold'
                                ? 'bg-emerald-500 text-white'
                                : 'bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            B
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedElement({
                                fontStyle:
                                  selectedElement.fontStyle === 'italic' ? 'normal' : 'italic',
                              })
                            }
                            className={`px-2.5 py-1.5 rounded-lg text-xs italic font-bold ${
                              selectedElement.fontStyle === 'italic'
                                ? 'bg-emerald-500 text-white'
                                : 'bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            I
                          </button>
                        </div>

                        <div className="flex items-center gap-1">
                          {(['left', 'center', 'right'] as const).map((al) => (
                            <button
                              key={al}
                              type="button"
                              onClick={() => updateSelectedElement({ textAlign: al })}
                              className={`p-1.5 rounded-lg ${
                                (selectedElement.textAlign || 'left') === al
                                  ? 'bg-emerald-500 text-white'
                                  : 'bg-slate-100 dark:bg-[#1E293B] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {al === 'left' && <AlignLeft className="h-3.5 w-3.5" />}
                              {al === 'center' && <AlignCenter className="h-3.5 w-3.5" />}
                              {al === 'right' && <AlignRight className="h-3.5 w-3.5" />}
                            </button>
                          ))}
                        </div>

                        <input
                          type="color"
                          aria-label="สีข้อความ"
                          value={selectedElement.color || '#0F172A'}
                          onChange={(e) => updateSelectedElement({ color: e.target.value })}
                          className="h-8 w-10 rounded cursor-pointer border border-slate-300"
                        />
                      </div>
                    </div>
                  )}

                  {selectedElement.type === 'barcode' && (
                    <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          รูปแบบบาร์โค้ด
                        </label>
                        <select
                          value={selectedElement.barcodeFormat || 'EAN13'}
                          onChange={(e) =>
                            updateSelectedElement({
                              barcodeFormat: e.target.value as Exclude<BarcodeSymbology, 'QR'>,
                            })
                          }
                          className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
                        >
                          <option value="EAN13">EAN-13 (สินค้าทั่วไป 12-13 หลัก)</option>
                          <option value="EAN8">EAN-8 (สินค้าขนาดเล็ก 7-8 หลัก)</option>
                          <option value="CODE128">CODE 128 (ตัวเลข+อังกฤษ)</option>
                          <option value="CODE39">CODE 39 (A-Z, 0-9)</option>
                          <option value="UPCA">UPC-A (11-12 หลัก)</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          รหัสบาร์โค้ด
                        </label>
                        <input
                          type="text"
                          value={
                            selectedElement.productFieldKey
                              ? design.productInfo[selectedElement.productFieldKey]
                              : selectedElement.barcodeValue || ''
                          }
                          onChange={(e) => {
                            const val = e.target.value;
                            if (selectedElement.productFieldKey) {
                              const key = selectedElement.productFieldKey;
                              commitDesignChange((p) => ({
                                ...p,
                                productInfo: { ...p.productInfo, [key]: val },
                              }));
                            } else {
                              updateSelectedElement({ barcodeValue: val });
                            }
                          }}
                          className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-mono font-bold"
                        />
                        {barcodeValidation?.error ? (
                          <p className="mt-1 text-[11px] font-semibold text-rose-500">
                            {barcodeValidation.error}
                          </p>
                        ) : (
                          <p className="mt-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            ✓ รหัสบาร์โค้ดถูกต้อง {barcodeValidation?.scanHint ? `· ${barcodeValidation.scanHint}` : '· พร้อมสแกน'}
                          </p>
                        )}
                      </div>
                    </div>
                  )}

                  {selectedElement.type === 'qrcode' && (
                    <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <label className="block text-[11px] font-bold text-slate-500">
                        ข้อมูลใน QR Code
                      </label>
                      <input
                        type="text"
                        value={
                          selectedElement.productFieldKey
                            ? design.productInfo[selectedElement.productFieldKey]
                            : selectedElement.qrValue || ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          if (selectedElement.productFieldKey) {
                            const key = selectedElement.productFieldKey;
                            commitDesignChange((p) => ({
                              ...p,
                              productInfo: { ...p.productInfo, [key]: val },
                            }));
                          } else {
                            updateSelectedElement({ qrValue: val });
                          }
                        }}
                        className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-mono"
                      />
                    </div>
                  )}

                  {(selectedElement.type === 'rect' || selectedElement.type === 'line') && (
                    <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-500 mb-1">
                          {selectedElement.type === 'rect' ? 'สีเส้นขอบ' : 'สีเส้น'}
                        </label>
                        <input
                          type="color"
                          value={selectedElement.borderColor || selectedElement.color || '#0F172A'}
                          onChange={(e) =>
                            updateSelectedElement({
                              borderColor: e.target.value,
                              color: e.target.value,
                            })
                          }
                          className="h-8 w-full rounded cursor-pointer border border-slate-300"
                        />
                      </div>
                      {selectedElement.type === 'rect' && (
                        <div>
                          <label className="block text-[11px] font-bold text-slate-500 mb-1">
                            สีพื้นหลัง
                          </label>
                          <div className="flex items-center gap-1">
                            <input
                              type="color"
                              value={selectedElement.backgroundColor || '#FFFFFF'}
                              onChange={(e) =>
                                updateSelectedElement({ backgroundColor: e.target.value })
                              }
                              className="h-8 flex-1 rounded cursor-pointer border border-slate-300"
                            />
                            {selectedElement.backgroundColor && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateSelectedElement({ backgroundColor: undefined })
                                }
                                className="px-2 py-1 text-[10px] font-bold rounded bg-slate-100 dark:bg-slate-800"
                              >
                                โปร่งใส
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </>
              ) : (
                <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                  แตะที่องค์ประกอบบนป้ายสินค้าเพื่อแก้ไขตำแหน่ง ขนาด ระยะบรรทัด เลเยอร์ หรือรหัสบาร์โค้ด
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: LABEL TEMPLATES MANAGEMENT (BUG 19 — DEFAULT VIEW) */}
      {subTab === 'templates' && (
        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                ศูนย์รวมแม่แบบป้ายสินค้า (12 หมวดหมู่พร้อมใช้งาน)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                เลือกแม่แบบที่มีภาพตัวอย่างชัดเจนก่อนเริ่มออกแบบ หรือกดสร้างป้ายใหม่จากโครงร่างพื้นฐาน
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setNewTplName(design.name);
                setSaveTplModalOpen(true);
              }}
              className="min-h-[38px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3 py-1.5 text-xs font-bold text-white"
            >
              <Plus className="h-4 w-4" /> บันทึกป้ายปัจจุบันเป็นแม่แบบ
            </button>
          </div>

          {/* 4 Required Quick Action Buttons (BUG 19) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => {
                const customBase =
                  templates.find((t) => t.category === 'custom') || BUILT_IN_LABEL_TEMPLATES[0];
                handleApplyTemplate(customBase, true);
              }}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-sm"
            >
              <Plus className="h-4 w-4" /> สร้างป้ายใหม่
            </button>
            <button
              type="button"
              onClick={() => {
                setTemplateScope('all');
                setTemplateFilter('all');
              }}
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-extrabold ${
                templateScope === 'all'
                  ? 'bg-blue-600 text-white border-blue-500'
                  : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700'
              }`}
            >
              <Layers className="h-4 w-4" /> เลือกแม่แบบ
            </button>
            <button
              type="button"
              onClick={() => {
                setTemplateScope('mine');
                setTemplateFilter('all');
              }}
              className={`min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl border text-xs font-extrabold ${
                templateScope === 'mine'
                  ? 'bg-purple-600 text-white border-purple-500'
                  : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700'
              }`}
            >
              <FolderOpen className="h-4 w-4" /> แม่แบบของฉัน
            </button>
            <button
              type="button"
              onClick={() => setSubTab('print_labels')}
              className="min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs font-extrabold"
            >
              <HistoryIcon className="h-4 w-4 text-emerald-500" /> ประวัติป้าย
            </button>
          </div>

          {/* 12 Category Pills */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setTemplateFilter('all')}
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                templateFilter === 'all'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
              }`}
            >
              ทั้งหมด ({templates.filter((t) => (templateScope === 'mine' ? !t.isBuiltIn : true)).length})
            </button>
            {(Object.keys(TEMPLATE_CATEGORY_LABELS) as LabelTemplateCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setTemplateFilter(cat)}
                className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                  templateFilter === cat
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
                }`}
              >
                {TEMPLATE_CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          {filteredTemplates.length === 0 ? (
            <div className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-8 text-center text-xs text-slate-500 space-y-2">
              <p>
                {templateScope === 'mine'
                  ? 'ยังไม่มีแม่แบบที่สร้างเอง กด "บันทึกป้ายปัจจุบันเป็นแม่แบบ" หรือ "ทำสำเนา" จากแม่แบบมาตรฐานได้เลย'
                  : 'ไม่พบแม่แบบในหมวดหมู่นี้'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredTemplates.map((tpl) => (
                <div
                  key={tpl.id}
                  className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3 flex flex-col justify-between gap-2.5"
                >
                  <TemplateThumbnailPreview tpl={tpl} />

                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-extrabold px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        {TEMPLATE_CATEGORY_LABELS[tpl.category] || 'ป้ายกำหนดเอง'}
                      </span>
                      <span className="text-[11px] font-mono font-bold text-slate-500">
                        {tpl.widthMm}×{tpl.heightMm} มม.
                      </span>
                    </div>
                    <h3 className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white truncate">
                      {tpl.name}
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      {tpl.isBuiltIn ? 'แม่แบบมาตรฐาน' : 'แม่แบบของฉัน'} • {tpl.elements.length} องค์ประกอบ
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleApplyTemplate(tpl, true)}
                      className="flex-1 min-h-[36px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                    >
                      ใช้งาน / แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDuplicateTemplate(tpl)}
                      title="ทำสำเนาแม่แบบนี้เป็นแม่แบบของฉัน"
                      className="min-h-[36px] px-2.5 rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 text-xs font-bold"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {!tpl.isBuiltIn && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteTemplate(tpl.id)}
                        className="min-h-[36px] px-2.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold"
                        title="ลบแม่แบบ"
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

      {/* SUB-TAB 3: PRINT LABELS, BATCH QUEUE, SAVED DESIGNS & PRINT HISTORY (BUG 20) */}
      {subTab === 'print_labels' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Current Design Print & Export Card */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  พิมพ์ & ส่งออกป้ายปัจจุบัน ({design.name})
                </h2>
                <p className="text-[11px] text-slate-500">
                  ขนาดป้าย {design.widthMm}×{design.heightMm} มม. • โปรไฟล์:{' '}
                  {activePrinterProfile.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('editor')}
                className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline"
              >
                กลับไปแก้ไข
              </button>
            </div>

            <div className="flex items-center gap-2">
              <label className="text-xs font-bold text-slate-600 dark:text-slate-300">
                จำนวนดวงที่ต้องการพิมพ์:
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={copies}
                onChange={(e) => setCopies(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
                className="w-20 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-bold font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPrintPreviewOpen(true)}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-sm"
              >
                <Eye className="h-4 w-4" /> ดูตัวอย่าง & พิมพ์ (Preview/Print)
              </button>
              <button
                type="button"
                onClick={handleAddToBatchQueue}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                <Plus className="h-4 w-4 text-emerald-500" /> เพิ่มเข้าคิวพิมพ์ป้าย
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleExportQuick('pdf')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold"
              >
                <FileText className="h-3.5 w-3.5" /> PDF
              </button>
              <button
                type="button"
                onClick={() => void handleExportQuick('png')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-600 dark:text-blue-400 text-xs font-bold"
              >
                <FileImage className="h-3.5 w-3.5" /> PNG
              </button>
              <button
                type="button"
                onClick={() => void handleExportQuick('jpg')}
                className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold"
              >
                <Download className="h-3.5 w-3.5" /> JPG
              </button>
            </div>
          </div>

          {/* Batch Print Queue */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                คิวพิมพ์ป้ายหลายดวง ({batchQueue.length} รายการ)
              </h2>
              <button
                type="button"
                onClick={handleAddToBatchQueue}
                className="rounded-xl bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400"
              >
                + เพิ่มป้ายปัจจุบัน
              </button>
            </div>

            {batchQueue.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                ยังไม่มีรายการในคิวพิมพ์ กด "+ เพิ่มเข้าคิวพิมพ์ป้าย" เพื่อพิมพ์หรือส่งออก PDF หลายสินค้าพร้อมกัน
              </p>
            ) : (
              <div className="space-y-2">
                {batchQueue.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {item.design.productInfo.productName || item.design.name}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {item.design.widthMm}×{item.design.heightMm} มม. • {item.copies} ดวง
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBatchQueue((q) => q.filter((x) => x.id !== item.id))}
                      className="p-1.5 text-rose-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => void handleExportBatchPDF()}
                    className="flex-1 min-h-[38px] rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold"
                  >
                    ส่งออก PDF ทั้งชุด
                  </button>
                  <button
                    type="button"
                    disabled={!connectedPrinter || isPrinting}
                    onClick={() => void handlePrintBatchViaBluetooth()}
                    className="flex-1 min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold"
                  >
                    {isPrinting ? 'กำลังพิมพ์...' : 'พิมพ์ทั้งชุดผ่าน BLE'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Saved Designs */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                ป้ายสินค้าที่บันทึกไว้ ({savedDesigns.length})
              </h2>
              <button
                type="button"
                onClick={() => void handleSaveCurrentDesign(true)}
                className="rounded-xl bg-slate-100 dark:bg-[#1E293B] px-2.5 py-1.5 text-xs font-bold"
              >
                <Copy className="h-3.5 w-3.5 inline mr-1" /> บันทึกสำเนา
              </button>
            </div>

            {savedDesigns.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
                ยังไม่มีแบบป้ายที่บันทึก กด "บันทึกป้าย" ด้านบนเพื่อเก็บไว้ใช้ซ้ำแบบออฟไลน์
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {savedDesigns.map((d) => (
                  <div
                    key={d.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {d.name}
                      </p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {d.widthMm}×{d.heightMm} มม. • {d.productInfo.productName}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setDesign(d);
                          setSelectedId(d.elements[0]?.id ?? null);
                          setSubTab('editor');
                        }}
                        className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                      >
                        <FolderOpen className="h-3.5 w-3.5 inline mr-1" /> เปิดแก้ไข
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteSavedDesign(d.id)}
                        className="p-1.5 text-rose-500"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Label Print History */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              ประวัติการพิมพ์ / ส่งออกป้ายสินค้า ({printHistory.length})
            </h2>
            {printHistory.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ยังไม่มีประวัติการพิมพ์ป้ายสินค้า
              </p>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {printHistory.map((h) => (
                  <div
                    key={h.id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {h.designName}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {h.outputType.toUpperCase()} • {h.copies} ดวง •{' '}
                        {new Date(h.printedAt).toLocaleString('th-TH')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setDesign(h.snapshot);
                        setCopies(h.copies);
                        setPrintPreviewOpen(true);
                      }}
                      className="shrink-0 rounded-lg bg-blue-500/15 px-2.5 py-1 text-xs font-bold text-blue-600 dark:text-blue-400 inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> พิมพ์ซ้ำ
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: UNIVERSAL THERMAL PRINTER & SETTINGS (BUG 18) */}
      {subTab === 'printer_settings' && (
        <ThermalPrinterSettingsPanel
          profiles={printerProfiles}
          activeProfile={activePrinterProfile}
          onSelectProfile={(p) => setActivePrinterProfile(p)}
          onProfilesChanged={(nextList, nextActive) => {
            setPrinterProfiles(nextList);
            setActivePrinterProfile(nextActive);
          }}
          connectedPrinter={connectedPrinter}
          onConnectedPrinterChange={setConnectedPrinter}
        />
      )}

      {/* UNIVERSAL PRINT PREVIEW & PRINT CONTROL MODAL (BUG 20) */}
      <PrintPreviewModal
        isOpen={printPreviewOpen}
        onClose={() => setPrintPreviewOpen(false)}
        title={`พรีวิวก่อนพิมพ์: ${design.name} (${design.widthMm}×${design.heightMm} มม.)`}
        fileBaseName={design.name || 'label'}
        buildSourceCanvas={buildLabelCanvasForPreview}
        defaultCopies={copies}
        initialProfileOverride={{
          paperMode: 'label',
          paperWidthMm: design.widthMm,
          paperHeightMm: design.heightMm,
          orientation: design.widthMm >= design.heightMm ? 'landscape' : 'portrait',
        }}
        onPrintedSuccess={(_profile, printedCopies, output) => {
          void recordPrintHistory(design, output, printedCopies);
        }}
      />

      {/* POS PRODUCT PICKER MODAL */}
      {posPickerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
          onClick={() => setPosPickerOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl max-h-[85dvh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                ดึงสินค้าจากระบบขาย (POS) หรือคลังสินค้าป้าย
              </h3>
              <button type="button" onClick={() => setPosPickerOpen(false)} className="p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto space-y-2">
              {posProducts.length === 0 && savedProducts.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">
                  ยังไม่มีรายการขายในประวัติ สามารถบันทึกบิลขายในหน้า "คิดเงิน" หรือบันทึกข้อมูลสินค้าในแท็บ "ออกแบบป้าย"
                </p>
              ) : (
                <>
                  {posProducts.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        handleApplyProductToDesign(rec.productInfo, rec.productInfo.productName);
                        setPosPickerOpen(false);
                      }}
                      className="w-full text-left flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3 hover:border-emerald-500"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {rec.productInfo.productName}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          ราคา ฿{rec.productInfo.price} • {rec.productInfo.note}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                        เลือกใช้
                      </span>
                    </button>
                  ))}
                  {savedProducts.map((rec) => (
                    <div
                      key={rec.id}
                      className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          handleApplyProductToDesign(rec.productInfo, rec.productInfo.productName);
                          setPosPickerOpen(false);
                        }}
                        className="flex-1 text-left min-w-0"
                      >
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {rec.productInfo.productName} (คลังป้าย)
                        </p>
                        <p className="text-[11px] text-slate-500">
                          ราคา ฿{rec.productInfo.price} • {rec.productInfo.sku}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCatalogProduct(rec.id)}
                        className="p-1.5 text-rose-500"
                        title="ลบจากคลัง"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SAVE AS TEMPLATE MODAL */}
      {saveTplModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4"
          onClick={() => setSaveTplModalOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                บันทึกเป็นแม่แบบป้ายสินค้า
              </h3>
              <button type="button" onClick={() => setSaveTplModalOpen(false)} className="p-1">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                ชื่อแม่แบบ
              </label>
              <input
                type="text"
                value={newTplName}
                onChange={(e) => setNewTplName(e.target.value)}
                placeholder="เช่น ป้ายราคาร้านกาแฟ"
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
                หมวดหมู่ (12 หมวดหมู่)
              </label>
              <select
                value={newTplCategory}
                onChange={(e) => setNewTplCategory(e.target.value as LabelTemplateCategory)}
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-sm"
              >
                {(Object.keys(TEMPLATE_CATEGORY_LABELS) as LabelTemplateCategory[]).map((c) => (
                  <option key={c} value={c}>
                    {TEMPLATE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => void handleSaveAsTemplate()}
              className="w-full min-h-[42px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
            >
              <Check className="h-4 w-4" /> บันทึกแม่แบบ
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
