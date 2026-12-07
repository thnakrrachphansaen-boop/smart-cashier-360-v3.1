import React, { useMemo, useState } from 'react';
import {
  Bluetooth,
  BluetoothConnected,
  BluetoothOff,
  Check,
  Info,
  Plus,
  Printer,
  RotateCw,
  Save,
  Trash2,
} from 'lucide-react';
import {
  AutoFitMode,
  DarknessLevel,
  PaperMode,
  PrinterConnectionType,
  ThermalPaperPresetId,
  ThermalPrinterProfile,
  ThermalPrinterProtocol,
} from '../types/printer';
import {
  connectBluetoothPrinter,
  ConnectedBluetoothPrinter,
  disconnectBluetoothPrinter,
  isWebBluetoothSupported,
  printBluetoothTestLabel,
  PROTOCOL_LABELS,
} from '../utils/bluetoothPrinter';
import { triggerHaptic } from '../utils/haptics';
import {
  DARKNESS_PRESETS,
  deletePrinterProfile,
  PRINTER_CAPABILITY_MATRIX,
  saveActivePrinterProfileId,
  savePrinterProfile,
  THERMAL_PAPER_PRESETS,
} from '../utils/printerStorage';
import { getEffectivePaperDimensions } from '../utils/thermalRenderer';

interface ThermalPrinterSettingsPanelProps {
  profiles: ThermalPrinterProfile[];
  activeProfile: ThermalPrinterProfile;
  onSelectProfile: (profile: ThermalPrinterProfile) => void;
  onProfilesChanged: (profiles: ThermalPrinterProfile[], nextActive: ThermalPrinterProfile) => void;
  connectedPrinter: ConnectedBluetoothPrinter | null;
  onConnectedPrinterChange: (state: ConnectedBluetoothPrinter | null) => void;
}

export const ThermalPrinterSettingsPanel: React.FC<ThermalPrinterSettingsPanelProps> = ({
  profiles,
  activeProfile,
  onSelectProfile,
  onProfilesChanged,
  connectedPrinter,
  onConnectedPrinterChange,
}) => {
  const [draft, setDraft] = useState<ThermalPrinterProfile>(activeProfile);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [isTesting, setIsTesting] = useState<boolean>(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);

  React.useEffect(() => {
    setDraft(activeProfile);
  }, [activeProfile]);

  const printableDims = useMemo(() => getEffectivePaperDimensions(draft), [draft]);

  const notify = (type: 'ok' | 'err' | 'info', text: string) => {
    setMsg({ type, text });
    setTimeout(() => setMsg(null), 4000);
  };

  const updateDraft = (patch: Partial<ThermalPrinterProfile>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const handleSave = async () => {
    const nextList = await savePrinterProfile(draft);
    const saved = nextList.find((p) => p.id === draft.id) || draft;
    saveActivePrinterProfileId(saved.id);
    onProfilesChanged(nextList, saved);
    triggerHaptic('success');
    notify('ok', `บันทึกโปรไฟล์เครื่องพิมพ์ "${saved.name}" เรียบร้อยแล้ว`);
  };

  const handleCreateNewProfile = async () => {
    const created: ThermalPrinterProfile = {
      ...draft,
      id: `profile-${Date.now()}`,
      name: `${draft.name} (ใหม่)`,
      updatedAt: new Date().toISOString(),
    };
    const nextList = await savePrinterProfile(created);
    saveActivePrinterProfileId(created.id);
    onProfilesChanged(nextList, created);
    setDraft(created);
    triggerHaptic('success');
    notify('ok', 'สร้างโปรไฟล์เครื่องพิมพ์ใหม่แล้ว');
  };

  const handleDeleteProfile = async () => {
    if (profiles.length <= 1) {
      notify('err', 'ต้องมีโปรไฟล์เครื่องพิมพ์อย่างน้อย 1 รายการ');
      return;
    }
    const nextList = await deletePrinterProfile(draft.id);
    const nextActive = nextList[0];
    saveActivePrinterProfileId(nextActive.id);
    onProfilesChanged(nextList, nextActive);
    setDraft(nextActive);
    notify('info', 'ลบโปรไฟล์เครื่องพิมพ์แล้ว');
  };

  const handleConnectBt = async () => {
    setIsConnecting(true);
    try {
      const state = await connectBluetoothPrinter(() => {
        onConnectedPrinterChange(null);
        notify('info', 'เครื่องพิมพ์ Bluetooth ตัดการเชื่อมต่อแล้ว');
      });
      onConnectedPrinterChange(state);
      const nextDraft = { ...draft, lastDeviceName: state.deviceName };
      setDraft(nextDraft);
      const nextList = await savePrinterProfile(nextDraft);
      onProfilesChanged(nextList, nextDraft);
      triggerHaptic('success');
      notify('ok', `เชื่อมต่อ ${state.deviceName} สำเร็จ`);
    } catch (err) {
      triggerHaptic('error');
      notify('err', err instanceof Error ? err.message : 'เชื่อมต่อ Bluetooth ไม่สำเร็จ');
    } finally {
      setIsConnecting(false);
    }
  };

  const handleDisconnectBt = () => {
    disconnectBluetoothPrinter();
    onConnectedPrinterChange(null);
    notify('info', 'ตัดการเชื่อมต่อเครื่องพิมพ์แล้ว');
  };

  const handleTestPrint = async () => {
    setIsTesting(true);
    try {
      await printBluetoothTestLabel(draft);
      triggerHaptic('success');
      notify('ok', 'ส่งคำสั่งทดสอบพิมพ์แล้ว');
    } catch (err) {
      triggerHaptic('error');
      notify('err', err instanceof Error ? err.message : 'ทดสอบพิมพ์ไม่สำเร็จ');
    } finally {
      setIsTesting(false);
    }
  };

  return (
    <div className="space-y-4">
      {msg && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 text-xs font-bold ${
            msg.type === 'ok'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : msg.type === 'err'
              ? 'bg-rose-50 dark:bg-rose-500/10 border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300'
              : 'bg-blue-50 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30 text-blue-700 dark:text-blue-300'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Profile Selector + Connection + Test Print */}
        <div className="lg:col-span-5 space-y-4">
          {/* Printer Profile Manager */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Printer className="h-4 w-4 text-emerald-500" /> โปรไฟล์เครื่องพิมพ์ที่บันทึกไว้
              </h2>
              <button
                type="button"
                onClick={() => void handleCreateNewProfile()}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400"
              >
                <Plus className="h-3.5 w-3.5" /> สร้างใหม่
              </button>
            </div>

            <select
              value={draft.id}
              onChange={(e) => {
                const found = profiles.find((p) => p.id === e.target.value);
                if (found) {
                  saveActivePrinterProfileId(found.id);
                  onSelectProfile(found);
                  setDraft(found);
                }
              }}
              className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.paperWidthMm} มม. · {p.protocol.toUpperCase()})
                </option>
              ))}
            </select>

            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">ชื่อโปรไฟล์</label>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => updateDraft({ name: e.target.value })}
                className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">การเชื่อมต่อ</label>
                <select
                  value={draft.connectionType}
                  onChange={(e) =>
                    updateDraft({ connectionType: e.target.value as PrinterConnectionType })
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold"
                >
                  <option value="ble">Bluetooth BLE</option>
                  <option value="classic_spp">Bluetooth Classic (SPP)</option>
                  <option value="usb">USB</option>
                  <option value="manufacturer_sdk">SDK ผู้ผลิต</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">ชุดคำสั่งพิมพ์</label>
                <select
                  value={draft.protocol}
                  onChange={(e) =>
                    updateDraft({ protocol: e.target.value as ThermalPrinterProtocol })
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold"
                >
                  {(Object.keys(PROTOCOL_LABELS) as ThermalPrinterProtocol[]).map((k) => (
                    <option key={k} value={k}>
                      {k.toUpperCase()}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleSave()}
                className="flex-1 min-h-[38px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                <Save className="h-3.5 w-3.5" /> บันทึกโปรไฟล์นี้
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteProfile()}
                className="min-h-[38px] px-3 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold"
                title="ลบโปรไฟล์"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Bluetooth BLE Connection */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {connectedPrinter ? (
                  <BluetoothConnected className="h-5 w-5 text-emerald-500" />
                ) : (
                  <Bluetooth className="h-5 w-5 text-blue-500" />
                )}
                <div>
                  <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                    สถานะเครื่องพิมพ์ BLE
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {connectedPrinter
                      ? `เชื่อมต่ออยู่: ${connectedPrinter.deviceName}`
                      : draft.lastDeviceName
                      ? `ล่าสุด: ${draft.lastDeviceName} (ยังไม่เชื่อมต่อ)`
                      : 'ยังไม่ได้เชื่อมต่อ'}
                  </div>
                </div>
              </div>

              {connectedPrinter ? (
                <button
                  type="button"
                  onClick={handleDisconnectBt}
                  className="rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1"
                >
                  <BluetoothOff className="h-3.5 w-3.5" /> ตัดการเชื่อมต่อ
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isConnecting || !isWebBluetoothSupported()}
                  onClick={() => void handleConnectBt()}
                  className="rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white px-3 py-1.5 text-xs font-bold"
                >
                  {isConnecting ? 'กำลังค้นหา...' : 'ค้นหา BLE'}
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={!connectedPrinter || isTesting}
              onClick={() => void handleTestPrint()}
              className="w-full min-h-[38px] rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 disabled:opacity-50 text-xs font-bold"
            >
              {isTesting ? 'กำลังทดสอบพิมพ์...' : 'ทดสอบพิมพ์ตามโปรไฟล์นี้'}
            </button>
          </div>

          {/* Printer Compatibility Matrix (Honest Capabilities - Part 3.E) */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
            <h3 className="text-xs font-extrabold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
              <Info className="h-4 w-4 text-blue-500" />
              ความเข้ากันได้ของเครื่องพิมพ์ (ตรวจสอบตามจริง)
            </h3>
            <div className="space-y-2">
              {PRINTER_CAPABILITY_MATRIX.map((cap) => (
                <div
                  key={cap.connectionType}
                  className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5 text-[11px]"
                >
                  <div className="flex items-center justify-between gap-2 font-bold">
                    <span className="text-slate-800 dark:text-slate-100">{cap.title}</span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] ${
                        cap.supportedInWebApk
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {cap.supportedInWebApk ? 'รองรับผ่าน BLE' : 'ต้องใช้ Plugin/ส่งออกไฟล์'}
                    </span>
                  </div>
                  <p className="text-slate-500 dark:text-slate-400 mt-1">{cap.requirementNote}</p>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Paper Size, Page Layout, Auto Fit, Darkness & Density */}
        <div className="lg:col-span-7 space-y-4">
          {/* Paper Size & Orientation */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              ขนาดกระดาษ & ทิศทางการพิมพ์ (BUG 18.A / 18.B)
            </h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">ชุดขนาดกระดาษ</label>
                <select
                  value={draft.paperPreset}
                  onChange={(e) => {
                    const pid = e.target.value as ThermalPaperPresetId;
                    const found = THERMAL_PAPER_PRESETS.find((x) => x.id === pid);
                    if (found) {
                      updateDraft({
                        paperPreset: pid,
                        paperMode: found.mode,
                        paperWidthMm: found.widthMm,
                        paperHeightMm: found.heightMm,
                      });
                    } else {
                      updateDraft({ paperPreset: 'custom' });
                    }
                  }}
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
                >
                  {THERMAL_PAPER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  <option value="custom">กำหนดขนาดเอง</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">ประเภทกระดาษ</label>
                <select
                  value={draft.paperMode}
                  onChange={(e) => updateDraft({ paperMode: e.target.value as PaperMode })}
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
                >
                  <option value="continuous">กระดาษม้วนต่อเนื่อง (Continuous Roll)</option>
                  <option value="label">กระดาษฉลากมีช่องว่าง (Label / Gap)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">กว้าง (มม.)</label>
                <input
                  type="number"
                  min={20}
                  max={120}
                  value={draft.paperWidthMm}
                  onChange={(e) =>
                    updateDraft({
                      paperPreset: 'custom',
                      paperWidthMm: Math.max(20, Number(e.target.value) || 58),
                    })
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">สูง (มม.)</label>
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={draft.paperHeightMm}
                  onChange={(e) =>
                    updateDraft({
                      paperPreset: 'custom',
                      paperHeightMm: Math.max(15, Number(e.target.value) || 100),
                    })
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-3 py-1.5 text-xs font-mono font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">
                  ความกว้างเครื่องรับได้สูงสุด
                </label>
                <select
                  value={draft.maxSupportedWidthMm}
                  onChange={(e) => updateDraft({ maxSupportedWidthMm: Number(e.target.value) })}
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold"
                >
                  <option value={58}>58 มม.</option>
                  <option value={80}>80 มม.</option>
                  <option value={110}>110 มม.</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500 mb-1">ทิศทาง (Orientation)</label>
                <button
                  type="button"
                  onClick={() =>
                    updateDraft({
                      orientation: draft.orientation === 'portrait' ? 'landscape' : 'portrait',
                    })
                  }
                  className="w-full min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 text-xs font-bold"
                >
                  <RotateCw className="h-3.5 w-3.5 text-blue-500" />
                  <span>{draft.orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Page Layout & Margins + Auto Fit */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                ระยะขอบ พื้นที่พิมพ์จริง & Auto Fit (BUG 18.C / 18.D)
              </h3>
              <span className="rounded-lg bg-emerald-500/12 px-2.5 py-1 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300">
                พื้นที่พิมพ์จริง: {printableDims.printableWidthMm} × {printableDims.printableHeightMm} มม.
              </span>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {[
                { key: 'marginTopMm' as const, label: 'ขอบบน (มม.)' },
                { key: 'marginBottomMm' as const, label: 'ขอบล่าง (มม.)' },
                { key: 'marginLeftMm' as const, label: 'ขอบซ้าย (มม.)' },
                { key: 'marginRightMm' as const, label: 'ขอบขวา (มม.)' },
              ].map((m) => (
                <div key={m.key}>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">{m.label}</label>
                  <input
                    type="number"
                    min={0}
                    max={20}
                    step={0.5}
                    value={draft[m.key]}
                    onChange={(e) =>
                      updateDraft({ [m.key]: Math.max(0, Math.min(20, Number(e.target.value) || 0)) })
                    }
                    className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">
                  Auto Fit (ปรับพอดีกระดาษ)
                </label>
                <select
                  value={draft.autoFitMode}
                  onChange={(e) => updateDraft({ autoFitMode: e.target.value as AutoFitMode })}
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold"
                >
                  <option value="fit_width">Fit to Width</option>
                  <option value="fit_height">Fit to Height</option>
                  <option value="fit_printable">Fit to Printable Area</option>
                  <option value="auto_scale">Auto Scale</option>
                  <option value="none">ขนาดจริง (100%)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">จัดตำแหน่ง</label>
                <select
                  value={draft.textAlign}
                  onChange={(e) =>
                    updateDraft({ textAlign: e.target.value as ThermalPrinterProfile['textAlign'] })
                  }
                  className="w-full rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-700 px-2.5 py-2 text-xs font-bold"
                >
                  <option value="left">ชิดซ้าย</option>
                  <option value="center">กึ่งกลาง</option>
                  <option value="right">ชิดขวา</option>
                </select>
              </div>
              <div className="flex items-end">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 pb-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={draft.maintainAspectRatio}
                    onChange={(e) => updateDraft({ maintainAspectRatio: e.target.checked })}
                    className="rounded accent-emerald-500"
                  />
                  <span>Maintain Aspect Ratio</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-500">
                  ระยะบรรทัด: {draft.lineSpacing.toFixed(2)}
                </label>
                <input
                  type="range"
                  min={0.9}
                  max={2.0}
                  step={0.05}
                  value={draft.lineSpacing}
                  onChange={(e) => updateDraft({ lineSpacing: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500">
                  ขนาดตัวอักษร: {Math.round(draft.fontScale * 100)}%
                </label>
                <input
                  type="range"
                  min={0.7}
                  max={1.6}
                  step={0.05}
                  value={draft.fontScale}
                  onChange={(e) => updateDraft({ fontScale: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-500">
                  สเกลภาพ: {Math.round(draft.imageScale * 100)}%
                </label>
                <input
                  type="range"
                  min={0.6}
                  max={1.5}
                  step={0.05}
                  value={draft.imageScale}
                  onChange={(e) => updateDraft({ imageScale: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>
          </div>

          {/* Print Darkness & Density */}
          <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
              ความเข้มและความหนาแน่นจุดพิมพ์ (ส่งผลต่อคำสั่งพิมพ์จริง)
            </h3>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['light', 'normal', 'dark', 'extra_dark'] as DarknessLevel[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() =>
                    updateDraft({
                      darknessLevel: lvl,
                      darknessValue: DARKNESS_PRESETS[lvl].tsplDensity,
                    })
                  }
                  className={`min-h-[38px] rounded-xl text-xs font-bold border transition-colors ${
                    draft.darknessLevel === lvl
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-50 dark:bg-[#0B1120] border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {DARKNESS_PRESETS[lvl].label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  ความเข้มละเอียด: {draft.darknessValue}/15
                </label>
                <input
                  type="range"
                  min={1}
                  max={15}
                  value={draft.darknessValue}
                  onChange={(e) => updateDraft({ darknessValue: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  ความหนาแน่น: {draft.densityLevel}/5
                </label>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={draft.densityLevel}
                  onChange={(e) => updateDraft({ densityLevel: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-500">
                  ความเร็วพิมพ์: {draft.speed}/5
                </label>
                <input
                  type="range"
                  min={1}
                  max={5}
                  value={draft.speed}
                  onChange={(e) => updateDraft({ speed: Number(e.target.value) })}
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>

            <div className="pt-1 flex justify-end">
              <button
                type="button"
                onClick={() => void handleSave()}
                className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 px-4 text-xs font-bold text-white shadow-sm"
              >
                <Check className="h-4 w-4" /> บันทึกการตั้งค่าเครื่องพิมพ์
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
