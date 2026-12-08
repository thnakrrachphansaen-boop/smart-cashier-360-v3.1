import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Printer, ShoppingBag, UtensilsCrossed } from 'lucide-react';
import {
  GrabBatchQueueItem,
  GrabOrderRecord,
  GrabOrderType,
} from '../types/grabOrder';
import { ThermalPrinterProfile } from '../types/printer';
import { getDisplayOrderCode, renderGrabOrderCanvas } from '../utils/grabOrderExport';
import { saveGrabOrder } from '../utils/grabOrderStorage';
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

function nextOrderSuffix(orders: GrabOrderRecord[], type: GrabOrderType): string {
  let maxNumber = 0;
  let width = 3;
  for (const order of orders) {
    if (order.orderType !== type) continue;
    const match = order.orderNumber.match(/(\\d+)$/);
    if (!match) continue;
    const number = Number.parseInt(match[1], 10);
    if (Number.isFinite(number) && number > maxNumber) {
      maxNumber = number;
      width = Math.max(3, match[1].length);
    }
  }
  return String(maxNumber + 1).padStart(width, '0');
}

function cleanOrderNumber(value: string, type: GrabOrderType): string {
  return value
    .trim()
    .replace(/^#/, '')
    .replace(new RegExp('^' + type + '[-\\s]?', 'i'), '')
    .trim();
}

export const GrabQuickPrintPanel: React.FC<GrabQuickPrintPanelProps> = ({
  shopName,
  orders,
  onOrdersChange,
  activeProfile,
  backSignal = 0,
  onOverlayChange,
}) => {
  const [orderType, setOrderType] = useState<GrabOrderType>('GF');
  const [showOrderInput, setShowOrderInput] = useState(false);
  const [orderText, setOrderText] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [isPreparing, setIsPreparing] = useState(false);
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewSize, setPreviewSize] = useState({ width: 0, height: 0 });
  const [feedback, setFeedback] = useState('');
  const previousBackSignal = useRef(backSignal);
  const savedOrderRef = useRef<GrabOrderRecord | null>(null);

  const suffix = cleanOrderNumber(orderText, orderType);
  const orderNumber = suffix ? `${orderType}-${suffix}` : '';

  const draftOrder = useMemo<GrabOrderRecord>(() => {
    const timestamp = new Date().toISOString();
    return {
      id: `grab-quick-${orderType}-${suffix || 'new'}`,
      orderType,
      prefixMode: orderType,
      orderNumber,
      shopName: shopName || 'ร้านค้าของฉัน',
      paymentMethod: 'ไม่ระบุ',
      driverArrivalTime: nowThaiTime(),
      printStatus: 'pending',
      items: [],
      totalQuantity: 0,
      orderDateTime: nowThaiTime(),
      source: 'manual',
      createdAt: timestamp,
      updatedAt: timestamp,
    };
  }, [orderType, suffix, orderNumber, shopName]);

  useEffect(() => {
    onOverlayChange?.(previewOpen);
  }, [previewOpen, onOverlayChange]);

  useEffect(() => {
    if (previousBackSignal.current === backSignal) return;
    previousBackSignal.current = backSignal;
    if (previewOpen) setPreviewOpen(false);
  }, [backSignal, previewOpen]);

  useEffect(() => {
    if (!showOrderInput || !suffix) {
      setPreviewUrl('');
      return;
    }
    let cancelled = false;
    try {
      const source = renderGrabOrderCanvas(draftOrder, activeProfile);
      const composed = composeCanvasForThermalProfile(source, activeProfile, 16);
      if (!cancelled) {
        setPreviewUrl(composed.canvas.toDataURL('image/png'));
        setPreviewSize({
          width: composed.dims.pageWidthMm,
          height: composed.dims.pageHeightMm,
        });
      }
    } catch {
      if (!cancelled) setPreviewUrl('');
    }
    return () => {
      cancelled = true;
    };
  }, [showOrderInput, suffix, draftOrder, activeProfile]);

  const selectOrderType = (type: GrabOrderType) => {
    setOrderType(type);
    setOrderText(nextOrderSuffix(orders, type));
    setShowOrderInput(true);
    setFeedback('');
    triggerHaptic('tap');
  };

  const buildSourceCanvas = useCallback(
    async (profile: ThermalPrinterProfile) => renderGrabOrderCanvas(draftOrder, profile),
    [draftOrder]
  );

  const openPrintPreview = async () => {
    if (!suffix) {
      setFeedback('กรุณากรอกหมายเลขออเดอร์');
      triggerHaptic('error');
      return;
    }

    setIsPreparing(true);
    try {
      const existing = orders.find(
        (order) =>
          order.orderType === orderType &&
          order.orderNumber.toLowerCase() === orderNumber.toLowerCase()
      );
      const timestamp = new Date().toISOString();
      const record: GrabOrderRecord = {
        ...draftOrder,
        id: existing?.id || `grab-${Date.now()}`,
        items: existing?.items || [],
        totalQuantity: existing?.totalQuantity || 0,
        subtotal: existing?.subtotal,
        discount: existing?.discount,
        netTotal: existing?.netTotal,
        createdAt: existing?.createdAt || timestamp,
        updatedAt: timestamp,
        printStatus: 'pending',
      };
      const saved = await saveGrabOrder(record);
      savedOrderRef.current = record;
      onOrdersChange(saved);
      setPreviewOpen(true);
      setFeedback('');
      triggerHaptic('success');
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'เตรียมใบปะหน้าไม่สำเร็จ');
      triggerHaptic('error');
    } finally {
      setIsPreparing(false);
    }
  };

  const handlePrintedSuccess = async () => {
    const timestamp = new Date().toISOString();
    const existing = savedOrderRef.current || orders.find(
      (order) =>
        order.orderType === orderType &&
        order.orderNumber.toLowerCase() === orderNumber.toLowerCase()
    );
    const record: GrabOrderRecord = {
      ...draftOrder,
      id: existing?.id || `grab-${Date.now()}`,
      items: existing?.items || [],
      totalQuantity: existing?.totalQuantity || 0,
      subtotal: existing?.subtotal,
      discount: existing?.discount,
      netTotal: existing?.netTotal,
      createdAt: existing?.createdAt || timestamp,
      updatedAt: timestamp,
      printStatus: 'printed',
    };
    const saved = await saveGrabOrder(record);
    savedOrderRef.current = record;
    onOrdersChange(saved);
    setOrderText(nextOrderSuffix(saved, orderType));
    setFeedback(`พิมพ์ ${getDisplayOrderCode(record)} สำเร็จ`);
  };

  return (
    <div className="space-y-3">
      <div className="grab-quickprint-type-switcher grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => selectOrderType('GF')}
          aria-pressed={orderType === 'GF'}
          className={`min-h-[72px] rounded-2xl border px-3 py-2 flex items-center justify-center gap-2 font-black transition-colors ${
            orderType === 'GF'
              ? 'bg-[#065F46] text-white border-[#065F46]'
              : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <UtensilsCrossed className="h-5 w-5" />
          <span className="flex flex-col items-start leading-tight"><span>#GF · GrabFood</span><span className="mt-1 text-[11px] font-semibold opacity-90">พิมพ์ใบปะหน้าด่วน</span></span>
        </button>

        <button
          type="button"
          onClick={() => selectOrderType('GM')}
          aria-pressed={orderType === 'GM'}
          className={`min-h-[56px] rounded-2xl border px-3 py-3 flex items-center justify-center gap-2 font-black transition-colors ${
            orderType === 'GM'
              ? 'bg-[#1D4ED8] text-white border-[#1D4ED8]'
              : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
          }`}
        >
          <ShoppingBag className="h-5 w-5" />
          <span className="flex flex-col items-start leading-tight"><span>#GM · GrabMart</span><span className="mt-1 text-[11px] font-semibold opacity-90">พิมพ์ใบปะหน้าด่วน</span></span>
        </button>
      </div>

      {showOrderInput && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141C2F] p-3 space-y-3">
          <label className="block text-sm font-bold text-slate-800 dark:text-slate-100">
            ข้อความ / หมายเลขออเดอร์ {orderType === 'GF' ? '#GF' : '#GM'}
          </label>
          <input
            type="text"
            inputMode="text"
            autoComplete="off"
            value={orderText}
            onChange={(event) => {
              setOrderText(event.target.value);
              setFeedback('');
            }}
            placeholder="กรอกหมายเลขออเดอร์"
            className="w-full min-h-[54px] rounded-xl border-2 border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-4 text-xl font-black tracking-wide text-slate-900 dark:text-white"
          />

          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-[#0B1120] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-sm font-bold text-slate-800 dark:text-slate-100">
              <span>ตัวอย่างใบปะหน้า</span>
              {previewSize.width > 0 && (
                <span className="text-xs font-medium text-slate-500">
                  {previewSize.width} × {previewSize.height} มม.
                </span>
              )}
            </div>
            {previewUrl ? (
              <div className="mx-auto max-w-full overflow-hidden bg-white shadow-sm">
                <img
                  src={previewUrl}
                  alt="ตัวอย่างใบปะหน้า Grab"
                  className="block h-auto w-full"
                />
              </div>
            ) : (
              <div className="py-8 text-center text-sm text-slate-500">
                กรอกหมายเลขออเดอร์เพื่อแสดงตัวอย่าง
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => void openPrintPreview()}
            disabled={isPreparing || !suffix}
            className={`w-full min-h-[54px] rounded-xl text-white font-black inline-flex items-center justify-center gap-2 disabled:opacity-50 ${
              orderType === 'GF' ? 'bg-[#065F46]' : 'bg-[#1D4ED8]'
            }`}
          >
            <Printer className="h-5 w-5" />
            {isPreparing ? 'กำลังเตรียมใบปะหน้า...' : 'พิมพ์ใบปะหน้า'}
          </button>
        </section>
      )}

      {feedback && (
        <p role="status" className="rounded-lg px-3 py-2 text-sm font-bold text-center text-slate-700 dark:text-slate-200">
          {feedback}
        </p>
      )}

      <PrintPreviewModal
        isOpen={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={`พิมพ์ใบปะหน้า ${getDisplayOrderCode(draftOrder)}`}
        fileBaseName={`grab-${orderType}-${suffix || 'order'}`}
        defaultCopies={1}
        buildSourceCanvas={buildSourceCanvas}
        onPrintedSuccess={handlePrintedSuccess}
      />
    </div>
  );
};
