import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bluetooth,
  BluetoothConnected,
  Download,
  FileImage,
  FileText,
  Printer,
  RotateCw,
  Sliders,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  AutoFitMode,
  DarknessLevel,
  PageOrientation,
  ThermalPaperPresetId,
  ThermalPrinterProfile,
} from '../types/printer';
import {
  connectBluetoothPrinter,
  ConnectedBluetoothPrinter,
  getActivePrinterState,
  isWebBluetoothSupported,
  printBluetoothTestLabel,
  printCanvasWithProfile,
} from '../utils/bluetoothPrinter';
import { triggerHaptic } from '../utils/haptics';
import {
  DARKNESS_PRESETS,
  loadActivePrinterProfileId,
  loadPrinterProfiles,
  saveActivePrinterProfileId,
  savePrinterProfile,
  THERMAL_PAPER_PRESETS,
} from '../utils/printerStorage';
import {
  composeCanvasForThermalProfile,
  EffectivePaperDimensions,
  exportComposedCanvasAsJPG,
  exportComposedCanvasAsPDF,
  exportComposedCanvasAsPNG,
} from '../utils/thermalRenderer';

interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  fileBaseName: string;
  /** Function returning the raw high-res HTMLCanvasElement to preview & print */
  buildSourceCanvas: (profile: ThermalPrinterProfile) => Promise<HTMLCanvasElement>;
  defaultCopies?: number;
  initialProfileOverride?: Partial<ThermalPrinterProfile>;
  onPrintedSuccess?: (profile: ThermalPrinterProfile, copies: number, output: 'bluetooth' | 'pdf' | 'png' | 'jpg') => void;
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  isOpen,
  onClose,
  title,
  fileBaseName,
  buildSourceCanvas,
  defaultCopies = 1,
  initialProfileOverride,
  onPrintedSuccess,
}) => {
  const [profiles, setProfiles] = useState<ThermalPrinterProfile[]>([]);
  const [activeProfile, setActiveProfile] = useState<ThermalPrinterProfile | null>(null);
  const [copies, setCopies] = useState<number>(defaultCopies);
  const [zoom, setZoom] = useState<number>(1.0);
  const [previewUrl, setPreviewUrl] = useState<string>('');
  const [dims, setDims] = useState<EffectivePaperDimensions | null>(null);
  const [clippedWarning, setClippedWarning] = useState<string>('');
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [connectedPrinter, setConnectedPrinter] = useState<ConnectedBluetoothPrinter | null>(() =>
    getActivePrinterState()
  );
  const [isPrinting, setIsPrinting] = useState<boolean>(false);
  const [isConnecting, setIsConnecting] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err' | 'info'; text: string } | null>(null);
  const cancelPrintRef = useRef<boolean>(false);
  const composedCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setCopies(defaultCopies);
    setFeedback(null);
    let mounted = true;
    (async () => {
      const list = await loadPrinterProfiles();
      if (!mounted) return;
      setProfiles(list);
      const activeId = loadActivePrinterProfileId();
      const base = list.find((p) => p.id === activeId) || list[0];
      setActiveProfile(
        initialProfileOverride ? { ...base, ...initialProfileOverride } : base
      );
      setConnectedPrinter(getActivePrinterState());
    })();
    return () => {
      mounted = false;
    };
  }, [isOpen, defaultCopies, initialProfileOverride]);

  // Re-compose preview whenever activeProfile or buildSourceCanvas changes
  useEffect(() => {
    if (!isOpen || !activeProfile) return;
    let cancelled = false;
    setIsRendering(true);
    (async () => {
      try {
        if (document.fonts?.ready) await document.fonts.ready;
        const src = await buildSourceCanvas(activeProfile);
        if (cancelled) return;
        const composed = composeCanvasForThermalProfile(src, activeProfile, 16);
        composedCanvasRef.current = composed.canvas;
        setDims(composed.dims);
        setClippedWarning(composed.clippedWarning || '');
        setPreviewUrl(composed.canvas.toDataURL('image/png'));
      } catch (err) {
        if (!cancelled) {
          setFeedback({
            type: 'err',
            text: err instanceof Error ? err.message : 'ไม่สามารถสร้างตัวอย่างก่อนพิมพ์ได้',
          });
        }
      } finally {
        if (!cancelled) setIsRendering(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeProfile, buildSourceCanvas]);

  const previewPixelWidth = useMemo(() => {
    if (!dims) return 260;
    const basePx = Math.max(195, Math.min(360, dims.pageWidthMm * 4.4));
    return Math.round(basePx * zoom);
  }, [dims, zoom]);

  if (!isOpen || !activeProfile) return null;

  const updateActive = (patch: Partial<ThermalPrinterProfile>) => {
    setActiveProfile((prev) => (prev ? { ...prev, ...patch } : prev));
  };

  const handleSelectProfile = (id: string) => {
    const found = profiles.find((p) => p.id === id);
    if (!found) return;
    saveActivePrinterProfileId(found.id);
    setActiveProfile(found);
  };

  const handleSaveCurrentProfile = async () => {
    if (!activeProfile) return;
    const nextList = await savePrinterProfile(activeProfile);
    setProfiles(nextList);
    saveActivePrinterProfileId(activeProfile.id);
    triggerHaptic('success');
    setFeedback({ type: 'ok', text: `บันทึกโปรไฟล์ "${activeProfile.name}" แล้ว` });
  };

  const handleConnectBt = async () => {
    setIsConnecting(true);
    try {
      const state = await connectBluetoothPrinter(() => {
        setConnectedPrinter(null);
      });
      setConnectedPrinter(state);
      updateActive({ lastDeviceName: state.deviceName });
      triggerHaptic('success');
      setFeedback({ type: 'ok', text: `เชื่อมต่อ ${state.deviceName} สำเร็จ` });
    } catch (err) {
      triggerHaptic('error');
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'เชื่อมต่อ Bluetooth ไม่สำเร็จ',
      });
    } finally {
      setIsConnecting(false);
    }
  };

  const handlePrintNow = async () => {
    if (!composedCanvasRef.current || !activeProfile) return;
    cancelPrintRef.current = false;
    setIsPrinting(true);
    setFeedback(null);
    try {
      await printCanvasWithProfile(
        composedCanvasRef.current,
        activeProfile,
        copies,
        () => cancelPrintRef.current
      );
      triggerHaptic('success');
      setFeedback({ type: 'ok', text: `ส่งพิมพ์ ${copies} ชุดเรียบร้อยแล้ว` });
      onPrintedSuccess?.(activeProfile, copies, 'bluetooth');
    } catch (err) {
      triggerHaptic('error');
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ส่งคำสั่งพิมพ์ไม่สำเร็จ',
      });
    } finally {
      setIsPrinting(false);
    }
  };

  const handleTestPrint = async () => {
    if (!activeProfile) return;
    cancelPrintRef.current = false;
    setIsPrinting(true);
    try {
      await printBluetoothTestLabel(activeProfile);
      triggerHaptic('success');
      setFeedback({ type: 'ok', text: 'ส่งคำสั่งทดสอบพิมพ์แล้ว' });
    } catch (err) {
      triggerHaptic('error');
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ทดสอบพิมพ์ไม่สำเร็จ',
      });
    } finally {
      setIsPrinting(false);
    }
  };

  const handleExportDoc = async (fmt: 'pdf' | 'png' | 'jpg') => {
    if (isRendering || isExporting || !composedCanvasRef.current || !dims || !activeProfile) {
      setFeedback({ type: 'info', text: 'กำลังเตรียมเอกสาร กรุณารอสักครู่แล้วลองใหม่' });
      return;
    }
    setIsExporting(true);
    setFeedback({ type: 'info', text: `กำลังสร้างไฟล์ ${fmt.toUpperCase()}...` });
    try {
      const cleanName = `${fileBaseName}-${dims.pageWidthMm}x${dims.pageHeightMm}mm`;
      if (fmt === 'png') await exportComposedCanvasAsPNG(composedCanvasRef.current, cleanName);
      if (fmt === 'jpg') await exportComposedCanvasAsJPG(composedCanvasRef.current, cleanName);
      if (fmt === 'pdf') {
        await exportComposedCanvasAsPDF(
          composedCanvasRef.current,
          dims.pageWidthMm,
          dims.pageHeightMm,
          copies,
          cleanName
        );
      }
      triggerHaptic('success');
      setFeedback({ type: 'ok', text: `บันทึกไฟล์สำเร็จ: ${cleanName}.${fmt}` });
      onPrintedSuccess?.(activeProfile, copies, fmt);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'ส่งออกไฟล์ไม่สำเร็จ',
      });
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/75 backdrop-blur-sm pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom))] flex flex-col rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header + Stepper */}
        <div className="shrink-0 px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Printer className="h-4 w-4 text-emerald-500" />
              <span>{title}</span>
            </h2>
            <p className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              ขั้นตอน: เลือกข้อมูล → ขนาดกระดาษ → ตั้งค่าหน้ากระดาษ → ดูตัวอย่าง → ปรับแต่ง → พิมพ์/ส่งออก
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่างพรีวิว"
            className="h-9 w-9 flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[calc(1.5rem+env(safe-area-inset-bottom))] grid grid-cols-1 lg:grid-cols-12 gap-4">
          {/* Left: Live Paper Preview */}
          <div className="lg:col-span-7 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-100 dark:bg-[#0B1120] px-3 py-2">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                ขนาดจริง: {dims ? `${dims.pageWidthMm} × ${dims.pageHeightMm} มม.` : 'กำลังคำนวณ...'} (
                {activeProfile.orientation === 'portrait' ? 'แนวตั้ง' : 'แนวนอน'})
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.15).toFixed(2))))}
                  className="p-1.5 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700"
                  title="ซูมออก"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="text-xs font-mono font-bold w-11 text-center">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoom((z) => Math.min(2, Number((z + 0.15).toFixed(2))))}
                  className="p-1.5 rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700"
                  title="ซูมเข้า"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {clippedWarning && (
              <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 px-3 py-2 text-xs font-semibold text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                <span>{clippedWarning}</span>
              </div>
            )}

            <div className="flex-1 min-h-[260px] max-h-[52dvh] overflow-auto rounded-2xl bg-slate-200/80 dark:bg-[#0B1120] border border-slate-300 dark:border-slate-800 p-4 flex items-start justify-center">
              {isRendering && !previewUrl ? (
                <div className="py-12 text-xs font-bold text-slate-500">กำลังสร้างตัวอย่างเอกสาร...</div>
              ) : (
                previewUrl && (
                  <div
                    className="relative bg-white shadow-xl border border-slate-400/50 shrink-0"
                    style={{ width: `${previewPixelWidth}px` }}
                  >
                    <img
                      src={previewUrl}
                      alt="ตัวอย่างก่อนพิมพ์"
                      className="w-full h-auto block"
                    />
                  </div>
                )
              )}
            </div>
          </div>

          {/* Right: Paper, Layout, Darkness, Printer & Export Controls */}
          <div className="lg:col-span-5 space-y-3">
            {/* Profile Picker */}
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-extrabold text-slate-800 dark:text-white inline-flex items-center gap-1.5">
                  <Sliders className="h-3.5 w-3.5 text-emerald-500" />
                  โปรไฟล์เครื่องพิมพ์ & กระดาษ
                </span>
                <button
                  type="button"
                  onClick={() => void handleSaveCurrentProfile()}
                  className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
                >
                  บันทึกโปรไฟล์
                </button>
              </div>

              <select
                value={activeProfile.id}
                onChange={(e) => handleSelectProfile(e.target.value)}
                className="w-full rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold"
              >
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">ขนาดกระดาษ</label>
                  <select
                    value={activeProfile.paperPreset}
                    onChange={(e) => {
                      const pid = e.target.value as ThermalPaperPresetId;
                      const found = THERMAL_PAPER_PRESETS.find((x) => x.id === pid);
                      if (found) {
                        const isLabel = found.mode === 'label';
                        const tightMargin = isLabel
                          ? Math.min(activeProfile.marginLeftMm, 1)
                          : Math.min(activeProfile.marginLeftMm, 2);
                        updateActive({
                          paperPreset: pid,
                          paperMode: found.mode,
                          paperWidthMm: found.widthMm,
                          paperHeightMm: found.heightMm,
                          autoFitMode: isLabel || activeProfile.orientation === 'landscape' ? 'fit_printable' : 'fit_width',
                          marginTopMm: tightMargin,
                          marginBottomMm: tightMargin,
                          marginLeftMm: tightMargin,
                          marginRightMm: tightMargin,
                        });
                      } else {
                        updateActive({ paperPreset: 'custom' });
                      }
                    }}
                    className="w-full rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold"
                  >
                    {THERMAL_PAPER_PRESETS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                    <option value="custom">กำหนดขนาดเอง (มม.)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">ทิศทางกระดาษ</label>
                  <button
                    type="button"
                    onClick={() => {
                      const nextOrient =
                        activeProfile.orientation === 'portrait' ? 'landscape' : 'portrait';
                      updateActive({
                        orientation: nextOrient,
                        autoFitMode:
                          nextOrient === 'landscape' || activeProfile.paperMode === 'label'
                            ? 'fit_printable'
                            : 'fit_width',
                      });
                    }}
                    className="w-full min-h-[32px] inline-flex items-center justify-center gap-1 rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold"
                  >
                    <RotateCw className="h-3.5 w-3.5 text-blue-500" />
                    <span>
                      {activeProfile.orientation === 'portrait' ? 'แนวตั้ง (Portrait)' : 'แนวนอน (Landscape)'}
                    </span>
                  </button>
                </div>
              </div>

              {activeProfile.paperPreset === 'custom' && (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">กว้าง (มม.)</label>
                    <input
                      type="number"
                      min={20}
                      max={120}
                      value={activeProfile.paperWidthMm}
                      onChange={(e) =>
                        updateActive({ paperWidthMm: Math.max(20, Number(e.target.value) || 58) })
                      }
                      className="w-full rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 mb-1">สูง (มม.)</label>
                    <input
                      type="number"
                      min={15}
                      max={300}
                      value={activeProfile.paperHeightMm}
                      onChange={(e) =>
                        updateActive({ paperHeightMm: Math.max(15, Number(e.target.value) || 40) })
                      }
                      className="w-full rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-mono"
                    />
                  </div>
                </div>
              )}

              {/* Margins & Font Scale for Full-Page Fit */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    ระยะขอบกระดาษ ({activeProfile.marginLeftMm} มม.)
                  </label>
                  <div className="grid grid-cols-3 gap-1">
                    {[
                      { label: 'เต็มขอบ', mm: 0 },
                      { label: 'แคบ', mm: 1 },
                      { label: 'ปกติ', mm: 2 },
                    ].map((opt) => (
                      <button
                        key={opt.mm}
                        type="button"
                        onClick={() =>
                          updateActive({
                            marginTopMm: opt.mm,
                            marginBottomMm: opt.mm,
                            marginLeftMm: opt.mm,
                            marginRightMm: opt.mm,
                          })
                        }
                        className={`rounded-lg py-1 text-[10px] font-bold border transition-colors ${
                          Math.round(activeProfile.marginLeftMm) === opt.mm
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">
                    ขยายข้อความเต็มหน้า: {Math.round(activeProfile.fontScale * 100)}%
                  </label>
                  <input
                    type="range"
                    min={0.75}
                    max={1.4}
                    step={0.05}
                    value={activeProfile.fontScale}
                    onChange={(e) => updateActive({ fontScale: Number(e.target.value) })}
                    className="w-full accent-emerald-500"
                  />
                </div>
              </div>

              {/* Auto Fit & Aspect Ratio */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-500 mb-1">Auto Fit</label>
                  <select
                    value={activeProfile.autoFitMode}
                    onChange={(e) => updateActive({ autoFitMode: e.target.value as AutoFitMode })}
                    className="w-full rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-bold"
                  >
                    <option value="fit_printable">เต็มหน้ากระดาษ (Fit Printable)</option>
                    <option value="fit_width">พอดีความกว้าง (Fit Width)</option>
                    <option value="fit_height">พอดีความสูง (Fit Height)</option>
                    <option value="auto_scale">Auto Scale</option>
                    <option value="none">ขนาดจริง 100%</option>
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer pb-1.5">
                    <input
                      type="checkbox"
                      checked={activeProfile.maintainAspectRatio}
                      onChange={(e) => updateActive({ maintainAspectRatio: e.target.checked })}
                      className="rounded accent-emerald-500"
                    />
                    <span>คงสัดส่วนภาพ</span>
                  </label>
                </div>
              </div>

              {/* Darkness & Density (BUG 20.B & 20.C) */}
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <label className="block text-[10px] font-bold text-slate-500">
                  ระดับความเข้มการพิมพ์ (ส่งผลต่อคำสั่งเครื่องพิมพ์จริง)
                </label>
                <div className="grid grid-cols-4 gap-1">
                  {(['light', 'normal', 'dark', 'extra_dark'] as DarknessLevel[]).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() =>
                        updateActive({
                          darknessLevel: lvl,
                          darknessValue: DARKNESS_PRESETS[lvl].tsplDensity,
                        })
                      }
                      className={`rounded-lg py-1.5 text-[10px] font-bold transition-colors ${
                        activeProfile.darknessLevel === lvl
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {lvl === 'light'
                        ? 'Light'
                        : lvl === 'normal'
                        ? 'Normal'
                        : lvl === 'dark'
                        ? 'Dark'
                        : 'Extra Dark'}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      ความหนาแน่นจุดพิมพ์: {activeProfile.densityLevel}/5
                    </label>
                    <input
                      type="range"
                      min={1}
                      max={5}
                      value={activeProfile.densityLevel}
                      onChange={(e) => updateActive({ densityLevel: Number(e.target.value) })}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500">
                      จำนวนสำเนา
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={copies}
                      onChange={(e) => setCopies(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                      className="w-full rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-xs font-mono font-bold"
                    />
                  </div>
                </div>
              </div>
            </div>

            {feedback && (
              <div
                className={`rounded-xl px-3 py-2 text-xs font-bold ${
                  feedback.type === 'ok'
                    ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : feedback.type === 'err'
                    ? 'bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300'
                    : 'bg-blue-50 dark:bg-blue-500/10 text-blue-700 dark:text-blue-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {/* Print & Export Actions */}
            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 inline-flex items-center gap-1.5">
                  {connectedPrinter ? (
                    <BluetoothConnected className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Bluetooth className="h-4 w-4 text-blue-500" />
                  )}
                  <span>
                    {connectedPrinter ? connectedPrinter.deviceName : 'ยังไม่เชื่อมต่อ BLE'}
                  </span>
                </span>
                {!connectedPrinter && (
                  <button
                    type="button"
                    disabled={isConnecting || !isWebBluetoothSupported()}
                    onClick={() => void handleConnectBt()}
                    className="rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 px-2.5 py-1 text-[11px] font-bold text-white"
                  >
                    {isConnecting ? 'กำลังค้นหา...' : 'เชื่อมต่อ BLE'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={!connectedPrinter || isPrinting}
                  onClick={() => void handleTestPrint()}
                  className="min-h-[38px] rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 disabled:opacity-50 text-xs font-bold"
                >
                  ทดสอบพิมพ์
                </button>
                {isPrinting ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelPrintRef.current = true;
                    }}
                    className="min-h-[38px] rounded-xl bg-rose-600 text-white text-xs font-bold"
                  >
                    ยกเลิกการพิมพ์
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!connectedPrinter || isRendering}
                    onClick={() => void handlePrintNow()}
                    className="min-h-[38px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                  >
                    <Printer className="h-3.5 w-3.5" /> พิมพ์ ({copies} ชุด)
                  </button>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="text-[10px] font-bold text-slate-500 mb-1.5">
                  {isExporting ? 'กำลังสร้างไฟล์ กรุณารอสักครู่...' : 'ส่งออกเอกสารพร้อมพิมพ์ (PDF / PNG / JPG)'}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    disabled={isRendering || isExporting || !previewUrl || !dims}
                    onClick={() => void handleExportDoc('pdf')}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold"
                  >
                    <FileText className="h-3.5 w-3.5" /> PDF
                  </button>
                  <button
                    type="button"
                    disabled={isRendering || isExporting || !previewUrl || !dims}
                    onClick={() => void handleExportDoc('png')}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-blue-500/10 border border-blue-500/30 text-blue-600 dark:text-blue-400 text-xs font-bold"
                  >
                    <FileImage className="h-3.5 w-3.5" /> PNG
                  </button>
                  <button
                    type="button"
                    disabled={isRendering || isExporting || !previewUrl || !dims}
                    onClick={() => void handleExportDoc('jpg')}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold"
                  >
                    <Download className="h-3.5 w-3.5" /> JPG
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
