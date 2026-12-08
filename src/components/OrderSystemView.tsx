import React, { useEffect, useState } from 'react';
import {
  History as HistoryIcon,
  PlusCircle,
  Receipt,
  ShoppingBag,
  Sticker,
  Zap,
} from 'lucide-react';
import { AppSettings } from '../types/cashier';
import {
  GrabBatchQueueItem,
  GrabOrderRecord,
  OrderReceiptRecord,
} from '../types/grabOrder';
import { ThermalPrinterProfile } from '../types/printer';
import {
  ConnectedBluetoothPrinter,
  getActivePrinterState,
} from '../utils/bluetoothPrinter';
import { loadGrabOrders, loadOrderReceipts } from '../utils/grabOrderStorage';
import {
  DEFAULT_PRINTER_PROFILES,
  loadActivePrinterProfileId,
  loadPrinterProfiles,
  saveActivePrinterProfileId,
} from '../utils/printerStorage';
import { GrabOrderBuilderPanel } from './GrabOrderBuilderPanel';
import { GrabQuickPrintPanel } from './GrabQuickPrintPanel';
import { OrderReceiptPanel } from './OrderReceiptPanel';
import { ThermalPrinterSettingsPanel } from './ThermalPrinterSettingsPanel';

interface OrderSystemViewProps {
  settings: AppSettings;
  backSignal?: number;
  onHasOpenOverlayChange?: (open: boolean) => void;
  onSwitchToLabelDesigner?: () => void;
}

type OrderSubTab = 'quick_print' | 'builder' | 'history' | 'receipts' | 'printer';

export const OrderSystemView: React.FC<OrderSystemViewProps> = ({
  settings,
  backSignal = 0,
  onHasOpenOverlayChange,
  onSwitchToLabelDesigner,
}) => {
  const [subTab, setSubTab] = useState<OrderSubTab>('quick_print');
  const [orders, setOrders] = useState<GrabOrderRecord[]>([]);
  const [receipts, setReceipts] = useState<OrderReceiptRecord[]>([]);
  const [batchQueue, setBatchQueue] = useState<GrabBatchQueueItem[]>([]);
  const [draftOrderToLoad, setDraftOrderToLoad] = useState<GrabOrderRecord | null>(null);
  const [selectedOrderForReceipt, setSelectedOrderForReceipt] =
    useState<GrabOrderRecord | null>(null);
  const [printerProfiles, setPrinterProfiles] = useState<ThermalPrinterProfile[]>(
    DEFAULT_PRINTER_PROFILES
  );
  const [activeProfile, setActiveProfile] = useState<ThermalPrinterProfile>(
    DEFAULT_PRINTER_PROFILES[0]
  );
  const [connectedPrinter, setConnectedPrinter] = useState<ConnectedBluetoothPrinter | null>(() =>
    getActivePrinterState()
  );
  const [childOverlayOpen, setChildOverlayOpen] = useState<boolean>(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedOrders, loadedReceipts, profiles] = await Promise.all([
        loadGrabOrders(),
        loadOrderReceipts(),
        loadPrinterProfiles(),
      ]);
      if (!active) return;
      setOrders(loadedOrders);
      setReceipts(loadedReceipts);
      setPrinterProfiles(profiles);
      const activeId = loadActivePrinterProfileId();
      setActiveProfile(profiles.find((p) => p.id === activeId) || profiles[0]);
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    onHasOpenOverlayChange?.(childOverlayOpen);
  }, [childOverlayOpen, onHasOpenOverlayChange]);

  const TABS: Array<{
    id: OrderSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'quick_print', label: 'พิมพ์ด่วน!', icon: Zap },
    { id: 'builder', label: 'สร้างออเดอร์', icon: PlusCircle },
    { id: 'history', label: 'ประวัติออเดอร์', icon: HistoryIcon },
    { id: 'receipts', label: 'ใบเสร็จออเดอร์', icon: Receipt },
  ];

  return (
    <div className="space-y-4">
      {/* Clean Dedicated ORDER SYSTEM Header */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#065F46]/12 text-[#065F46] dark:text-emerald-400 shrink-0">
              <ShoppingBag className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight">
                ระบบออเดอร์ Grab (#GF / #GM)
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                ทั้งหมด {orders.length} ออเดอร์ · คิวพิมพ์ {batchQueue.length} · เครื่องพิมพ์{' '}
                {activeProfile.paperWidthMm} มม.
              </p>
            </div>
          </div>


        </div>




      </div>

      {/* SECTION 1: พิมพ์ด่วน! */}
      {subTab === 'quick_print' && (
        <GrabQuickPrintPanel
          shopName={settings.shopName}
          orders={orders}
          onOrdersChange={setOrders}
          activeProfile={activeProfile}
          batchQueue={batchQueue}
          onBatchQueueChange={setBatchQueue}
          onOpenFullBuilderWithOrder={(ord) => {
            setDraftOrderToLoad(ord);
            setSubTab('builder');
          }}
          backSignal={backSignal}
          onOverlayChange={setChildOverlayOpen}
        />
      )}

      {/* SECTION 2: สร้างออเดอร์ (Full Builder) */}
      {subTab === 'builder' && (
        <GrabOrderBuilderPanel
          mode="builder"
          shopName={settings.shopName}
          orders={orders}
          onOrdersChange={setOrders}
          activeProfile={activeProfile}
          batchQueue={batchQueue}
          onBatchQueueChange={setBatchQueue}
          draftOrderToLoad={draftOrderToLoad}
          onDraftLoaded={() => setDraftOrderToLoad(null)}
          onCreateReceiptFromOrder={(ord) => {
            setSelectedOrderForReceipt(ord);
            setSubTab('receipts');
          }}
          backSignal={backSignal}
          onOverlayChange={setChildOverlayOpen}
        />
      )}

      {/* SECTION 3: ประวัติออเดอร์ */}
      {subTab === 'history' && (
        <GrabOrderBuilderPanel
          mode="history"
          shopName={settings.shopName}
          orders={orders}
          onOrdersChange={setOrders}
          activeProfile={activeProfile}
          batchQueue={batchQueue}
          onBatchQueueChange={setBatchQueue}
          onEditOrderInBuilder={(ord) => {
            setDraftOrderToLoad(ord);
            setSubTab('builder');
          }}
          onCreateReceiptFromOrder={(ord) => {
            setSelectedOrderForReceipt(ord);
            setSubTab('receipts');
          }}
          backSignal={backSignal}
          onOverlayChange={setChildOverlayOpen}
        />
      )}

      {/* SECTION 4: ใบเสร็จออเดอร์ */}
      {subTab === 'receipts' && (
        <OrderReceiptPanel
          orders={orders}
          receipts={receipts}
          onReceiptsChange={setReceipts}
          activeProfile={activeProfile}
          selectedOrderForReceipt={selectedOrderForReceipt}
          backSignal={backSignal}
          onOverlayChange={setChildOverlayOpen}
        />
      )}


      {/* Main order navigation moved to the bottom for easier access.
          GF/GM quick-print selector is now the first control under the header. */}
      <nav aria-label="เมนูออเดอร์" className="order-system-bottom-nav mt-4 sticky bottom-0 z-10 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md p-1.5 shadow-lg">
        <div className="grid grid-cols-4 gap-1">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  setChildOverlayOpen(false);
                  setSubTab(t.id);
                }}
                className={`min-h-[46px] min-w-0 flex flex-col items-center justify-center gap-1 rounded-xl px-1 py-1 text-[10px] sm:text-xs font-extrabold transition-colors ${
                  active
                    ? 'bg-[#065F46] text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="leading-tight text-center">{t.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* ตั้งค่าและเครื่องมือรองอยู่ล่างสุด เพื่อให้เข้าถึงการพิมพ์ด่วนก่อน */}
      <div className="mt-5 border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
        <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">การตั้งค่าและเครื่องมือเพิ่มเติม</div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab(subTab === 'printer' ? 'quick_print' : 'printer')}
            className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold ${
              connectedPrinter
                ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-100 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
            }`}
          >
            <span>{connectedPrinter ? `เครื่องพิมพ์: ${connectedPrinter.deviceName}` : 'ตั้งค่าเครื่องพิมพ์'}</span>
          </button>
          {onSwitchToLabelDesigner && (
            <button
              type="button"
              onClick={onSwitchToLabelDesigner}
              className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200"
            >
              <Sticker className="h-3.5 w-3.5 text-emerald-600" /> ออกแบบป้ายสินค้า
            </button>
          )}
        </div>
        {subTab === 'printer' && (
          <ThermalPrinterSettingsPanel
            profiles={printerProfiles}
            activeProfile={activeProfile}
            onSelectProfile={(profile) => {
              setActiveProfile(profile);
              saveActivePrinterProfileId(profile.id);
            }}
            onProfilesChanged={(nextList, nextActive) => {
              setPrinterProfiles(nextList);
              setActiveProfile(nextActive);
              saveActivePrinterProfileId(nextActive.id);
            }}
            connectedPrinter={connectedPrinter}
            onConnectedPrinterChange={setConnectedPrinter}
          />
        )}
      </div>
    </div>
  );
};
