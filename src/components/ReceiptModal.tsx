import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Download, Eye, FileText, Printer, RotateCw, Share2, X } from 'lucide-react';
import { TransactionRecord } from '../types/cashier';
import { ThermalPrinterProfile } from '../types/printer';
import { formatTHB } from '../utils/calculatorEngine';
import {
  formatPaymentMethodThai,
  formatThaiDateTime,
  renderReceiptCanvas,
} from '../utils/exportUtils';
import { DEFAULT_PRINTER_PROFILES } from '../utils/printerStorage';
import { composeCanvasForThermalProfile, exportAndSaveFile, shareExportedFile } from '../utils/thermalRenderer';
import { PrintPreviewModal } from './PrintPreviewModal';

interface ReceiptModalProps {
  transaction: TransactionRecord | null;
  onClose: () => void;
}

const RECEIPT_PAPER_OPTIONS = [
  { id: '58mm', label: 'ม้วน 58 มม.', widthMm: 58, heightMm: 120, mode: 'continuous' as const },
  { id: '80mm', label: 'ม้วน 80 มม.', widthMm: 80, heightMm: 150, mode: 'continuous' as const },
  { id: '110mm', label: 'ม้วน 110 มม.', widthMm: 110, heightMm: 180, mode: 'continuous' as const },
  { id: '30x20', label: '30 × 20', widthMm: 30, heightMm: 20, mode: 'label' as const },
  { id: '40x30', label: '40 × 30', widthMm: 40, heightMm: 30, mode: 'label' as const },
  { id: '50x30', label: '50 × 30', widthMm: 50, heightMm: 30, mode: 'label' as const },
  { id: '50x40', label: '50 × 40', widthMm: 50, heightMm: 40, mode: 'label' as const },
  { id: '50x80', label: '50 × 80', widthMm: 50, heightMm: 80, mode: 'label' as const },
  { id: '60x40', label: '60 × 40', widthMm: 60, heightMm: 40, mode: 'label' as const },
  { id: '70x40', label: '70 × 40', widthMm: 70, heightMm: 40, mode: 'label' as const },
  { id: '80x50', label: '80 × 50', widthMm: 80, heightMm: 50, mode: 'label' as const },
  { id: '100x75', label: '100 × 75', widthMm: 100, heightMm: 75, mode: 'label' as const },
  { id: '100x150', label: '100 × 150', widthMm: 100, heightMm: 150, mode: 'label' as const },
];

export const ReceiptModal: React.FC<ReceiptModalProps> = ({ transaction, onClose }) => {
  const [feedback, setFeedback] = useState<string>('');
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [paperOptionId, setPaperOptionId] = useState<string>(() => { try { return localStorage.getItem('sc360_receipt_paper_id_v1') || '80mm'; } catch { return '80mm'; } });
  const [customWidthMm, setCustomWidthMm] = useState<number>(() => { try { return Number(localStorage.getItem('sc360_receipt_custom_width_v1')) || 80; } catch { return 80; } });
  const [customHeightMm, setCustomHeightMm] = useState<number>(() => { try { return Number(localStorage.getItem('sc360_receipt_custom_height_v1')) || 100; } catch { return 100; } });
  const [customHeightMode, setCustomHeightMode] = useState<'auto' | 'fixed'>(() => { try { return localStorage.getItem('sc360_receipt_custom_height_mode_v1') === 'fixed' ? 'fixed' : 'auto'; } catch { return 'auto'; } });
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [fontScale, setFontScale] = useState<number>(1.0);
  const [viewMode, setViewMode] = useState<'crisp_canvas' | 'card'>('crisp_canvas');
  const [livePreviewUrl, setLivePreviewUrl] = useState<string>('');
  const [liveDimsLabel, setLiveDimsLabel] = useState<string>('80 × 120 มม.');

  const selectedPaper = useMemo(
    () => paperOptionId === 'custom'
      ? { id: 'custom', label: 'กำหนดเอง', widthMm: Math.max(20, Math.min(120, customWidthMm)), heightMm: Math.max(15, Math.min(300, customHeightMm)), mode: (customHeightMode === 'auto' ? 'continuous' : 'label') as 'continuous' | 'label' }
      : RECEIPT_PAPER_OPTIONS.find((o) => o.id === paperOptionId) || RECEIPT_PAPER_OPTIONS[1],
    [paperOptionId, customWidthMm, customHeightMm, customHeightMode]
  );

  useEffect(() => {
    try {
      localStorage.setItem('sc360_receipt_paper_id_v1', paperOptionId);
      localStorage.setItem('sc360_receipt_custom_width_v1', String(customWidthMm));
      localStorage.setItem('sc360_receipt_custom_height_v1', String(customHeightMm));
      localStorage.setItem('sc360_receipt_custom_height_mode_v1', customHeightMode);
    } catch { /* storage may be unavailable in private browsing */ }
  }, [paperOptionId, customWidthMm, customHeightMm, customHeightMode]);

  const receiptProfileOverride = useMemo<Partial<ThermalPrinterProfile>>(
    () => ({
      paperPreset:
        selectedPaper.id === '58mm' || selectedPaper.id === '80mm' || selectedPaper.id === '110mm'
          ? (selectedPaper.id as ThermalPrinterProfile['paperPreset'])
          : 'custom',
      paperMode: selectedPaper.mode,
      paperWidthMm: selectedPaper.widthMm,
      paperHeightMm: selectedPaper.heightMm,
      orientation,
      fontScale,
      marginTopMm: 2,
      marginBottomMm: 2,
      marginLeftMm: 2,
      marginRightMm: 2,
      autoFitMode: selectedPaper.mode === 'label' ? 'fit_printable' : 'fit_width',
      maintainAspectRatio: true,
    }),
    [selectedPaper, orientation, fontScale]
  );

  const buildReceiptSource = useCallback(
    async (profile: ThermalPrinterProfile) => {
      if (!transaction) throw new Error('ไม่มีข้อมูลใบเสร็จ');
      return renderReceiptCanvas(transaction, profile);
    },
    [transaction]
  );

  useEffect(() => {
    if (!transaction) return;
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...DEFAULT_PRINTER_PROFILES[0],
        ...receiptProfileOverride,
        maxSupportedWidthMm: Math.max(110, selectedPaper.widthMm),
      };
      const raw = renderReceiptCanvas(transaction, mergedProfile);
      const composed = composeCanvasForThermalProfile(raw, mergedProfile, 16);
      setLivePreviewUrl(composed.canvas.toDataURL('image/png'));
      setLiveDimsLabel(`${composed.dims.pageWidthMm} × ${composed.dims.pageHeightMm} มม.`);
    } catch {
      // Fallback to card view if canvas unavailable
    }
  }, [transaction, receiptProfileOverride]);

  if (!transaction) return null;

  const notify = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 3000);
  };

  const renderComposedForExport = () => {
    const mergedProfile: ThermalPrinterProfile = {
      ...DEFAULT_PRINTER_PROFILES[0],
      ...receiptProfileOverride,
      maxSupportedWidthMm: Math.max(110, selectedPaper.widthMm),
    };
    const raw = renderReceiptCanvas(transaction, mergedProfile);
    return composeCanvasForThermalProfile(raw, mergedProfile, 16);
  };

  const handleDownloadPNG = async () => {
    try {
      const composed = renderComposedForExport();
      const blob = await new Promise<Blob | null>((resolve) => composed.canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ PNG ได้');
      const filename = `receipt-${transaction.receiptNo}-${composed.dims.pageWidthMm}mm.png`;
      await exportAndSaveFile(blob, filename, 'image/png');
      notify(`บันทึก ${filename} แล้ว`);
    } catch {
      notify('ไม่สามารถบันทึกรูปภาพได้');
    }
  };

  const handleDownloadPDF = async () => {
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...DEFAULT_PRINTER_PROFILES[0],
        ...receiptProfileOverride,
        maxSupportedWidthMm: Math.max(110, selectedPaper.widthMm),
      };
      const composed = composeCanvasForThermalProfile(renderReceiptCanvas(transaction, mergedProfile), mergedProfile, 16);
      const { jsPDF } = await import('jspdf');
      const pdfWidth = composed.dims.pageWidthMm;
      const pdfHeight = composed.dims.pageHeightMm;
      const doc = new jsPDF({ orientation: pdfWidth >= pdfHeight ? 'landscape' : 'portrait', unit: 'mm', format: [pdfWidth, pdfHeight] });
      doc.addImage(composed.canvas.toDataURL('image/png'), 'PNG', 0, 0, pdfWidth, pdfHeight, undefined, 'FAST');
      const blob = doc.output('blob');
      const filename = `receipt-${transaction.receiptNo}-${pdfWidth}mm.pdf`;
      await exportAndSaveFile(blob, filename, 'application/pdf');
      notify(`บันทึก ${filename} แล้ว`);
    } catch {
      notify('ไม่สามารถสร้างไฟล์ PDF ได้');
    }
  };

  const handleShare = async () => {
    try {
      const composed = renderComposedForExport();
      const blob = await new Promise<Blob | null>((resolve) => composed.canvas.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ PNG ได้');
      await shareExportedFile(blob, `receipt-${transaction.receiptNo}.png`, `ใบเสร็จ ${transaction.receiptNo}`);
      notify('เปิดหน้าต่างแชร์ไฟล์เรียบร้อย');
    } catch {
      notify('ไม่สามารถแชร์ใบเสร็จได้');
    }
  };

  const displayItems =
    transaction.items.length > 0
      ? transaction.items
      : [{ id: '1', label: 'รายการคิดเงิน', amount: transaction.subtotalBeforeDiscount }];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="ใบเสร็จรับเงิน"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[94dvh] overflow-y-auto custom-scrollbar rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">ใบเสร็จรับเงิน</h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setViewMode((v) => (v === 'crisp_canvas' ? 'card' : 'crisp_canvas'))}
              className="rounded-xl bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1"
            >
              <Eye className="h-3.5 w-3.5" />
              <span>{viewMode === 'crisp_canvas' ? 'มุมมองสรุป' : 'ตัวอย่างพิมพ์จริง'}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="ปิดใบเสร็จ"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-5 space-y-3">
          {/* Crisp High-DPI Full-Page Preview OR Card View */}
          {viewMode === 'crisp_canvas' && livePreviewUrl ? (
            <div className="rounded-2xl bg-slate-200/80 dark:bg-[#070B14] border border-slate-300 dark:border-slate-800 p-3 flex flex-col items-center max-h-[42dvh] overflow-y-auto">
              <div className="bg-white shadow-lg border border-slate-300 w-full max-w-[340px]">
                <img
                  src={livePreviewUrl}
                  alt="ตัวอย่างใบเสร็จความคมชัดสูง"
                  className="w-full h-auto block"
                />
              </div>
            </div>
          ) : (
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4 text-sm">
              <div className="text-center pb-3 border-b border-dashed border-slate-300 dark:border-slate-700">
                <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {transaction.shopName}
                </div>
                {transaction.shopPhone && (
                  <div className="text-xs font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                    โทร. {transaction.shopPhone}
                  </div>
                )}
                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  ใบเสร็จรับเงินอย่างย่อ
                </div>
                <div className="mt-1.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                  #{transaction.receiptNo} · {formatThaiDateTime(transaction.createdAt)}
                </div>
              </div>

              <div className="py-3 space-y-2 border-b border-dashed border-slate-300 dark:border-slate-700">
                {displayItems.map((item) => (
                  <div key={item.id} className="flex justify-between gap-2 text-slate-700 dark:text-slate-200">
                    <span className="truncate">
                      {item.label}
                      {item.expression && (
                        <span className="ml-1 font-mono text-xs text-slate-400">({item.expression})</span>
                      )}
                    </span>
                    <span className="font-mono font-semibold tabular-nums shrink-0">
                      ฿{formatTHB(item.amount)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="py-3 space-y-1.5 border-b border-dashed border-slate-300 dark:border-slate-700 tabular-nums">
                <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                  <span>ยอดรวมก่อนส่วนลด</span>
                  <span>฿{formatTHB(transaction.subtotalBeforeDiscount)}</span>
                </div>
                {transaction.discountAmount > 0 && (
                  <div className="flex justify-between text-xs text-amber-600 dark:text-amber-400">
                    <span>
                      ส่วนลด{' '}
                      {transaction.discountType === 'percent' ? `(${transaction.discountValue}%)` : ''}
                    </span>
                    <span>-฿{formatTHB(transaction.discountAmount)}</span>
                  </div>
                )}
                {transaction.vatEnabled && (
                  <div className="flex justify-between text-xs text-blue-600 dark:text-blue-400">
                    <span>ภาษีมูลค่าเพิ่ม (VAT 7%)</span>
                    <span>฿{formatTHB(transaction.vatAmount)}</span>
                  </div>
                )}
                <div className="flex justify-between items-baseline pt-1.5 text-base font-extrabold text-slate-900 dark:text-white">
                  <span>ยอดสุทธิ</span>
                  <span className="text-xl text-emerald-600 dark:text-emerald-400 font-mono">
                    ฿{formatTHB(transaction.netTotal)}
                  </span>
                </div>
              </div>

              <div className="pt-3 space-y-1.5 text-xs tabular-nums">
                <div className="flex justify-between font-semibold text-slate-800 dark:text-slate-200">
                  <span>ช่องทางการชำระเงิน</span>
                  <span>{formatPaymentMethodThai(transaction.paymentMethod)}</span>
                </div>
                {transaction.cashReceived > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>รับเงินสด</span>
                    <span>฿{formatTHB(transaction.cashReceived)}</span>
                  </div>
                )}
                {transaction.qrAmount > 0 && (
                  <div className="flex justify-between text-slate-600 dark:text-slate-400">
                    <span>รับผ่าน QR PromptPay</span>
                    <span>฿{formatTHB(transaction.qrAmount)}</span>
                  </div>
                )}
                {transaction.changeAmount > 0 && (
                  <div className="flex justify-between font-bold text-blue-600 dark:text-blue-400">
                    <span>เงินทอน</span>
                    <span>฿{formatTHB(transaction.changeAmount)}</span>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Paper Size & Scale Bar — collapsed by default */}
          <details className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 overflow-hidden">
            <summary className="flex min-h-[46px] cursor-pointer list-none items-center justify-between gap-3 px-3 py-2.5 text-[12px] font-bold text-slate-700 dark:text-slate-200 [&::-webkit-details-marker]:hidden">
              <span>ปรับขนาดกระดาษ & สัดส่วนใบเสร็จ</span>
              <span className="flex items-center gap-2">
                <span className="font-mono text-emerald-600 dark:text-emerald-400">{liveDimsLabel}</span>
                <span aria-hidden="true" className="text-base">⌄</span>
              </span>
            </summary>
            <div className="border-t border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5 max-h-36 overflow-y-auto pr-1">
              {RECEIPT_PAPER_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setPaperOptionId(opt.id);
                    setOrientation(opt.widthMm >= opt.heightMm ? 'landscape' : 'portrait');
                  }}
                  className={`min-h-[32px] rounded-lg border px-1.5 text-[11px] font-bold transition-colors ${
                    paperOptionId === opt.id
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setPaperOptionId('custom');
                  setOrientation(customWidthMm >= customHeightMm ? 'landscape' : 'portrait');
                }}
                className={`min-h-[32px] rounded-lg border px-2 text-[11px] font-bold transition-colors ${paperOptionId === 'custom' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}`}
              >กำหนดเอง</button>
            </div>
            {paperOptionId === 'custom' && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-emerald-500/20 p-2">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">กว้าง (มม.)
                  <input type="number" min="20" max="120" value={customWidthMm} onChange={(e) => setCustomWidthMm(Math.max(20, Math.min(120, Number(e.target.value) || 20)))} className="mt-1 w-full rounded-lg border bg-white dark:bg-slate-900 px-2 py-2 text-sm" />
                </label>
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">สูง (มม.)
                  <input type="number" min="15" max="300" value={customHeightMm} onChange={(e) => setCustomHeightMm(Math.max(15, Math.min(300, Number(e.target.value) || 15)))} disabled={customHeightMode === 'auto'} className="mt-1 w-full rounded-lg border bg-white dark:bg-slate-900 px-2 py-2 text-sm disabled:opacity-50" />
                </label>
                <div className="col-span-2 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => setCustomHeightMode('auto')} className={`rounded-lg px-2 py-2 text-[11px] font-bold border ${customHeightMode === 'auto' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white dark:bg-slate-900'}`}>ความยาวไหลตามเนื้อหา</button>
                  <button type="button" onClick={() => setCustomHeightMode('fixed')} className={`rounded-lg px-2 py-2 text-[11px] font-bold border ${customHeightMode === 'fixed' ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white dark:bg-slate-900'}`}>ล็อกความสูงคงที่</button>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <div className="flex justify-between text-[10px] font-bold text-slate-500 mb-0.5">
                  <span>ย่อ / ขยายข้อความและตาราง</span>
                  <span className="font-mono">{Math.round(fontScale * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0.75}
                  max={1.4}
                  step={0.05}
                  value={fontScale}
                  onChange={(e) => setFontScale(Number(e.target.value))}
                  className="w-full accent-emerald-600"
                />
              </div>
              {(selectedPaper.mode === 'label' || selectedPaper.id === 'custom') && (
                <button
                  type="button"
                  onClick={() =>
                    setOrientation((o) => (o === 'portrait' ? 'landscape' : 'portrait'))
                  }
                  className="min-h-[34px] px-2.5 rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 text-[11px] font-bold inline-flex items-center gap-1 shrink-0"
                >
                  <RotateCw className="h-3.5 w-3.5 text-blue-500" />
                  <span>{orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'}</span>
                </button>
              )}
            </div>
          </div>
          </details>

          {feedback && (
            <p className="text-center text-xs font-semibold text-emerald-600 dark:text-emerald-400">
              {feedback}
            </p>
          )}

          {/* Export / Print Preview / Share Buttons */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button
              type="button"
              onClick={() => setPreviewOpen(true)}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-emerald-500/12 border border-emerald-500/30 p-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20"
            >
              <Printer className="h-4 w-4" />
              <span>พิมพ์ความร้อน</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPNG()}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <Download className="h-4 w-4" />
              <span>รูป PNG</span>
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadPDF()}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 p-2 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              <FileText className="h-4 w-4" />
              <span>ไฟล์ PDF</span>
            </button>
            <button
              type="button"
              onClick={() => void handleShare()}
              className="flex min-h-[46px] flex-col items-center justify-center gap-1 rounded-xl bg-blue-600 p-2 text-xs font-bold text-white hover:bg-blue-500"
            >
              <Share2 className="h-4 w-4" />
              <span>แชร์</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[46px] w-full rounded-2xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500"
          >
            เสร็จสิ้น / คิดเงินรายการถัดไป
          </button>
        </div>
      </div>

      <PrintPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`พรีวิวใบเสร็จ #${transaction.receiptNo}`}
        fileBaseName={`receipt-${transaction.receiptNo}`}
        buildSourceCanvas={buildReceiptSource}
        initialProfileOverride={receiptProfileOverride}
      />
    </div>
  );
};
