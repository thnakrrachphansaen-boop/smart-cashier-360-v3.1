import React, { useEffect, useState } from 'react';
import { Printer, ShoppingBag } from 'lucide-react';
import { AppSettings } from '../types/cashier';
import { GrabBatchQueueItem, GrabOrderRecord } from '../types/grabOrder';
import { ThermalPrinterProfile } from '../types/printer';
import { ConnectedBluetoothPrinter, getActivePrinterState } from '../utils/bluetoothPrinter';
import { loadGrabOrders } from '../utils/grabOrderStorage';
import {
  DEFAULT_PRINTER_PROFILES,
  loadActivePrinterProfileId,
  loadPrinterProfiles,
  saveActivePrinterProfileId,
} from '../utils/printerStorage';
import { GrabQuickPrintPanel } from './GrabQuickPrintPanel';
import { ThermalPrinterSettingsPanel } from './ThermalPrinterSettingsPanel';

interface OrderSystemViewProps {
  settings: AppSettings;
  backSignal?: number;
  onHasOpenOverlayChange?: (open: boolean) => void;
  onSwitchToLabelDesigner?: () => void;
}

export const OrderSystemView: React.FC<OrderSystemViewProps> = ({
  settings,
  backSignal = 0,
  onHasOpenOverlayChange,
}) => {
  const [orders, setOrders] = useState<GrabOrderRecord[]>([]);
  const [batchQueue, setBatchQueue] = useState<GrabBatchQueueItem[]>([]);
  const [printerProfiles, setPrinterProfiles] = useState<ThermalPrinterProfile[]>(DEFAULT_PRINTER_PROFILES);
  const [activeProfile, setActiveProfile] = useState<ThermalPrinterProfile>(DEFAULT_PRINTER_PROFILES[0]);
  const [connectedPrinter, setConnectedPrinter] = useState<ConnectedBluetoothPrinter | null>(() => getActivePrinterState());
  const [printerSettingsOpen, setPrinterSettingsOpen] = useState(false);
  const [childOverlayOpen, setChildOverlayOpen] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      const [loadedOrders, profiles] = await Promise.all([loadGrabOrders(), loadPrinterProfiles()]);
      if (!active) return;
      setOrders(loadedOrders);
      setPrinterProfiles(profiles);
      const activeId = loadActivePrinterProfileId();
      setActiveProfile(profiles.find((profile) => profile.id === activeId) || profiles[0]);
    })();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    onHasOpenOverlayChange?.(childOverlayOpen);
  }, [childOverlayOpen, onHasOpenOverlayChange]);

  return (
    <div className="space-y-4">
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4 shadow-sm">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#065F46]/12 text-[#065F46] dark:text-emerald-400 shrink-0">
            <ShoppingBag className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-tight">
              พิมพ์ใบปะหน้าออเดอร์ Grab
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              เลือก GrabFood หรือ GrabMart แล้วกรอกหมายเลขออเดอร์เพื่อดูตัวอย่างและพิมพ์
            </p>
          </div>
        </div>
      </div>

      <GrabQuickPrintPanel
        shopName={settings.shopName}
        orders={orders}
        onOrdersChange={setOrders}
        activeProfile={activeProfile}
        batchQueue={batchQueue}
        onBatchQueueChange={setBatchQueue}
        backSignal={backSignal}
        onOverlayChange={setChildOverlayOpen}
      />

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#141C2F] p-3">
        <button
          type="button"
          aria-expanded={printerSettingsOpen}
          onClick={() => setPrinterSettingsOpen((open) => !open)}
          className="flex w-full min-h-[42px] items-center justify-between gap-2 text-left text-xs font-bold text-slate-700 dark:text-slate-200"
        >
          <span className="inline-flex items-center gap-2">
            <Printer className="h-4 w-4" />
            {connectedPrinter ? `เครื่องพิมพ์ที่เชื่อมต่อ: ${connectedPrinter.deviceName}` : 'ตั้งค่าเครื่องพิมพ์'}
          </span>
          <span>{printerSettingsOpen ? 'ปิด' : 'ตั้งค่า'}</span>
        </button>
        {printerSettingsOpen && (
          <div className="mt-3 border-t border-slate-200 dark:border-slate-700 pt-3">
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
          </div>
        )}
      </section>
    </div>
  );
};
