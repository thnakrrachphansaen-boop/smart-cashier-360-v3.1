import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Printer,
  Receipt,
  RotateCw,
  Search,
  Trash2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { GrabOrderRecord, GrabOrderType, OrderReceiptRecord } from '../types/grabOrder';
import { DarknessLevel, ThermalPrinterProfile } from '../types/printer';
import { formatTHB } from '../utils/calculatorEngine';
import { buildOrderReceiptFromOrder, renderOrderReceiptCanvas } from '../utils/grabOrderExport';
import { deleteOrderReceipt, saveOrderReceipt } from '../utils/grabOrderStorage';
import { triggerHaptic } from '../utils/haptics';
import { composeCanvasForThermalProfile } from '../utils/thermalRenderer';
import { PrintPreviewModal } from './PrintPreviewModal';

interface OrderReceiptPanelProps {
  orders: GrabOrderRecord[];
  receipts: OrderReceiptRecord[];
  onReceiptsChange: (next: OrderReceiptRecord[]) => void;
  activeProfile: ThermalPrinterProfile;
  selectedOrderForReceipt: GrabOrderRecord | null;
  backSignal?: number;
  onOverlayChange?: (open: boolean) => void;
}

const ORDER_RECEIPT_PAPERS = [
  { id: '58mm', label: '58 มม.', widthMm: 58, heightMm: 96, mode: 'continuous' as const },
  { id: '80mm', label: '80 มม.', widthMm: 80, heightMm: 120, mode: 'continuous' as const },
  { id: '110mm', label: '110 มม.', widthMm: 110, heightMm: 150, mode: 'continuous' as const },
  { id: '80x50', label: '80×50 มม.', widthMm: 80, heightMm: 50, mode: 'label' as const },
  { id: '100x75', label: '100×75 มม.', widthMm: 100, heightMm: 75, mode: 'label' as const },
  { id: '100x150', label: '100×150 มม.', widthMm: 100, heightMm: 150, mode: 'label' as const },
];

export const OrderReceiptPanel: React.FC<OrderReceiptPanelProps> = ({
  orders,
  receipts,
  onReceiptsChange,
  activeProfile,
  selectedOrderForReceipt,
  backSignal = 0,
  onOverlayChange,
}) => {
  const [sourceOrderId, setSourceOrderId] = useState<string>(
    () => selectedOrderForReceipt?.id || orders[0]?.id || ''
  );
  const [selectedPaperId, setSelectedPaperId] = useState<string>(
    activeProfile.paperWidthMm >= 100 ? '110mm' : activeProfile.paperWidthMm >= 76 ? '80mm' : '58mm'
  );
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [fontScale, setFontScale] = useState<number>(1.0);
  const [previewZoom, setPreviewZoom] = useState<number>(1.0);
  const [darknessLevel, setDarknessLevel] = useState<DarknessLevel>(activeProfile.darknessLevel);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | GrabOrderType>('ALL');
  const [activeReceipt, setActiveReceipt] = useState<OrderReceiptRecord | null>(null);
  const [previewOpen, setPreviewOpen] = useState<boolean>(false);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string>('');
  const [liveDims, setLiveDims] = useState<{ w: number; h: number }>({ w: 58, h: 96 });
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const prevBackRef = React.useRef<number>(backSignal);

  const selectedPaper = useMemo(
    () => ORDER_RECEIPT_PAPERS.find((p) => p.id === selectedPaperId) || ORDER_RECEIPT_PAPERS[0],
    [selectedPaperId]
  );

  useEffect(() => {
    onOverlayChange?.(previewOpen);
  }, [previewOpen, onOverlayChange]);

  useEffect(() => {
    if (backSignal === prevBackRef.current) return;
    prevBackRef.current = backSignal;
    if (previewOpen) {
      setPreviewOpen(false);
    }
  }, [backSignal, previewOpen]);

  useEffect(() => {
    if (selectedOrderForReceipt) {
      setSourceOrderId(selectedOrderForReceipt.id);
    } else if (!sourceOrderId && orders.length > 0) {
      setSourceOrderId(orders[0].id);
    }
  }, [selectedOrderForReceipt, orders, sourceOrderId]);

  const sourceOrder = useMemo(
    () => orders.find((o) => o.id === sourceOrderId) || null,
    [orders, sourceOrderId]
  );

  // Live draft receipt derived directly from sourceOrder (without mutating sourceOrder)
  const draftReceipt = useMemo(() => {
    if (!sourceOrder) return null;
    return buildOrderReceiptFromOrder(sourceOrder, {
      paperWidthMm: selectedPaper.widthMm,
      fontScale,
      darknessLevel,
    });
  }, [sourceOrder, selectedPaper.widthMm, fontScale, darknessLevel]);

  const effectiveProfileOverride = useMemo<Partial<ThermalPrinterProfile>>(
    () => ({
      paperPreset:
        selectedPaper.id === '58mm' || selectedPaper.id === '80mm' || selectedPaper.id === '110mm'
          ? (selectedPaper.id as ThermalPrinterProfile['paperPreset'])
          : 'custom',
      paperWidthMm: selectedPaper.widthMm,
      paperHeightMm: selectedPaper.heightMm,
      paperMode: selectedPaper.mode,
      orientation,
      fontScale,
      darknessLevel,
      marginTopMm: 2,
      marginBottomMm: 2,
      marginLeftMm: 2,
      marginRightMm: 2,
      autoFitMode: selectedPaper.mode === 'label' ? 'fit_printable' : 'fit_width',
      maintainAspectRatio: true,
    }),
    [selectedPaper, orientation, fontScale, darknessLevel]
  );

  // Real-time sharp 16 px/mm canvas preview
  useEffect(() => {
    if (!draftReceipt) {
      setLivePreviewUrl('');
      return;
    }
    try {
      const mergedProfile: ThermalPrinterProfile = {
        ...activeProfile,
        ...effectiveProfileOverride,
      };
      const raw = renderOrderReceiptCanvas(draftReceipt, mergedProfile);
      const composed = composeCanvasForThermalProfile(raw, mergedProfile, 16);
      setLiveDims({ w: composed.dims.pageWidthMm, h: composed.dims.pageHeightMm });
      setLivePreviewUrl(composed.canvas.toDataURL('image/png'));
    } catch {
      // Safe fallback
    }
  }, [draftReceipt, activeProfile, effectiveProfileOverride]);

  const filteredHistory = useMemo(() => {
    return receipts.filter((r) => {
      if (typeFilter !== 'ALL' && r.orderType !== typeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        return (
          r.orderNumber.toLowerCase().includes(q) ||
          r.receiptNumber.toLowerCase().includes(q) ||
          r.shopName.toLowerCase().includes(q) ||
          (r.customerName || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [receipts, typeFilter, searchQuery]);

  const notify = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => setFeedback(null), 4000);
  };

  const handleCreateAndPreview = async () => {
    if (!draftReceipt) return;
    if (!draftReceipt.orderNumber.trim()) {
      notify('err', 'ออเดอร์นี้ยังขาดหมายเลขออเดอร์ กรุณาแก้ไขในหน้าสร้างออเดอร์ก่อน');
      triggerHaptic('error');
      return;
    }

    // Prevent duplicate identical receipt saved back-to-back for the same orderId within 15s
    const recentDup = receipts.find(
      (r) =>
        r.orderId === draftReceipt.orderId &&
        Math.abs(Date.now() - new Date(r.createdAt).getTime()) < 15000
    );
    const receiptToUse = recentDup || draftReceipt;
    if (!recentDup) {
      const next = await saveOrderReceipt(draftReceipt);
      onReceiptsChange(next);
    }
    setActiveReceipt(receiptToUse);
    setPreviewOpen(true);
    triggerHaptic('success');
    notify('ok', `สร้างใบเสร็จออเดอร์ #${receiptToUse.orderNumber} เรียบร้อยแล้ว`);
  };

  const buildReceiptCanvas = useCallback(
    async (profile: ThermalPrinterProfile) => {
      const target = activeReceipt || draftReceipt;
      if (!target) throw new Error('ยังไม่ได้เลือกออเดอร์');
      return renderOrderReceiptCanvas(target, profile);
    },
    [activeReceipt, draftReceipt]
  );

  const handleDeleteReceipt = async (id: string) => {
    const next = await deleteOrderReceipt(id);
    onReceiptsChange(next);
  };

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Generator & Live High-DPI Thermal Receipt Preview */}
        <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div>
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Receipt className="h-4 w-4 text-emerald-500" />
              สร้างใบเสร็จออเดอร์ความคมชัดสูง
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              จัดองค์ประกอบเต็มหน้ากระดาษและย่อ/ขยายอัตโนมัติตามขนาดกระดาษที่เลือก
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-600 dark:text-slate-300 mb-1">
              เลือกออเดอร์ต้นทาง ({orders.length})
            </label>
            <select
              value={sourceOrderId}
              onChange={(e) => setSourceOrderId(e.target.value)}
              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
            >
              {orders.length === 0 ? (
                <option value="">ยังไม่มีออเดอร์ — กรุณาสร้างในแท็บ พิมพ์ด่วน! หรือ สร้างออเดอร์</option>
              ) : (
                orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    #{o.orderType} #{o.orderNumber} · {o.shopName} ({o.items.length} รายการ)
                  </option>
                ))
              )}
            </select>
          </div>

          {draftReceipt && (
            <>
              {draftReceipt.missingFields.length > 0 && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 p-2.5 text-[11px] text-amber-800 dark:text-amber-300 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold">ข้อมูลต้นทางที่ไม่มี (ระบบจะไม่สร้างยอดเท็จ): </span>
                    {draftReceipt.missingFields.join(', ')}
                  </div>
                </div>
              )}

              {/* Paper size chips */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>ขนาดกระดาษใบเสร็จ</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    {liveDims.w} × {liveDims.h} มม.
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {ORDER_RECEIPT_PAPERS.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setSelectedPaperId(p.id)}
                      className={`min-h-[34px] rounded-xl border text-[11px] font-bold transition-colors ${
                        selectedPaperId === p.id
                          ? 'bg-[#065F46] text-white border-[#065F46]'
                          : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Scale, Orientation & Darkness Controls */}
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    ขยายเนื้อหา ({Math.round(fontScale * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.75}
                    max={1.4}
                    step={0.05}
                    value={fontScale}
                    onChange={(e) => setFontScale(Number(e.target.value))}
                    className="w-full accent-emerald-600 mt-1"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">ความเข้ม</label>
                  <select
                    value={darknessLevel}
                    onChange={(e) => setDarknessLevel(e.target.value as DarknessLevel)}
                    className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1.5 text-xs font-bold"
                  >
                    <option value="light">Light</option>
                    <option value="normal">Normal</option>
                    <option value="dark">Dark</option>
                    <option value="extra_dark">Extra Dark</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">แนวกระดาษ</label>
                  <button
                    type="button"
                    onClick={() =>
                      setOrientation((o) => (o === 'portrait' ? 'landscape' : 'portrait'))
                    }
                    disabled={selectedPaper.mode === 'continuous'}
                    className="w-full min-h-[32px] rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2 py-1 text-[11px] font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50"
                  >
                    <RotateCw className="h-3 w-3 text-blue-500" />
                    <span>{orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'}</span>
                  </button>
                </div>
              </div>

              {/* Live High-DPI WYSIWYG Preview */}
              <div className="rounded-2xl bg-slate-200/80 dark:bg-[#070B14] border border-slate-300 dark:border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  <span>ตัวอย่างความคมชัดจริง</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewZoom((z) => Math.max(0.6, Number((z - 0.15).toFixed(2))))
                      }
                      className="p-1 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-300 dark:border-slate-700"
                    >
                      <ZoomOut className="h-3 w-3" />
                    </button>
                    <span className="font-mono w-10 text-center">{Math.round(previewZoom * 100)}%</span>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviewZoom((z) => Math.min(1.5, Number((z + 0.15).toFixed(2))))
                      }
                      className="p-1 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-300 dark:border-slate-700"
                    >
                      <ZoomIn className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="max-h-[340px] overflow-auto flex justify-center">
                  {livePreviewUrl ? (
                    <div
                      className="bg-white shadow-lg border border-slate-300 shrink-0"
                      style={{ width: `${Math.round(liveDims.w * 3.4 * previewZoom)}px` }}
                    >
                      <img
                        src={livePreviewUrl}
                        alt="ตัวอย่างใบเสร็จออเดอร์ความคมชัดสูง"
                        className="w-full h-auto block"
                      />
                    </div>
                  ) : null}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleCreateAndPreview()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-sm"
              >
                <Printer className="h-4 w-4" /> บันทึกใบเสร็จ & พิมพ์ / ส่งออก (PDF / PNG)
              </button>
            </>
          )}
        </div>

        {/* Right: Order Receipt History */}
        <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FileText className="h-4 w-4 text-blue-500" /> ประวัติใบเสร็จออเดอร์ ({receipts.length})
            </h3>
            <div className="flex items-center gap-1">
              {(['ALL', 'GF', 'GM'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-bold ${
                    typeFilter === t
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t === 'ALL' ? 'ทั้งหมด' : `#${t}`}
                </button>
              ))}
            </div>
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาด้วยหมายเลขออเดอร์ เลขใบเสร็จ หรือชื่อร้าน..."
              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 pl-9 pr-3 py-2 text-xs"
            />
          </div>

          {filteredHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              ยังไม่มีประวัติใบเสร็จออเดอร์
            </div>
          ) : (
            <div className="space-y-2 max-h-[460px] overflow-y-auto">
              {filteredHistory.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-extrabold ${
                          r.orderType === 'GF'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                            : 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        }`}
                      >
                        #{r.orderType}
                      </span>
                      <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-white truncate">
                        #{r.orderNumber}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                      {r.receiptNumber} · {r.items.length} รายการ ·{' '}
                      {r.netTotal !== undefined ? `฿${formatTHB(r.netTotal)}` : 'ไม่ระบุยอด'}
                    </p>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveReceipt(r);
                        setPreviewOpen(true);
                      }}
                      className="rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-xs font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> ดู/พิมพ์ซ้ำ
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteReceipt(r.id)}
                      className="p-1.5 text-rose-500"
                      title="ลบใบเสร็จ"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <PrintPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`ใบเสร็จออเดอร์ #${(activeReceipt || draftReceipt)?.orderType || 'GF'} #${
          (activeReceipt || draftReceipt)?.orderNumber || ''
        }`}
        fileBaseName={`order-receipt-${(activeReceipt || draftReceipt)?.orderNumber || 'grab'}`}
        buildSourceCanvas={buildReceiptCanvas}
        initialProfileOverride={effectiveProfileOverride}
      />
    </div>
  );
};
