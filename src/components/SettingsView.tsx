import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  CreditCard,
  DatabaseBackup,
  Download,
  FileImage,
  FileSpreadsheet,
  FileText,
  Moon,
  Phone,
  Store,
  Sun,
  Trash2,
  Type,
  LayoutGrid,
  RotateCcw,
  Upload,
  Vibrate,
  Volume2,
} from 'lucide-react';
import { AppSettings, PromptPayType, TransactionRecord } from '../types/cashier';
import { roundMoney } from '../utils/calculatorEngine';
import {
  exportBackupJSON,
  exportReportSummaryToXLSX,
  exportTransactionsToCSV,
  exportTransactionsToJPG,
  exportTransactionsToPDF,
  exportTransactionsToPNG,
  exportTransactionsToXLSX,
  ReportSummaryExport,
} from '../utils/exportUtils';
import { triggerHaptic } from '../utils/haptics';
import { formatPromptPayDisplay, validatePromptPayTarget } from '../utils/promptPay';
import { getKeypadVolume, playCalcSound, setKeypadVolume } from '../utils/soundEffects';
import { validateBackupPayload } from '../utils/storage';
import { getVoiceVolume, setVoiceVolume, speakThaiText } from '../utils/voiceAnnouncement';

interface SettingsViewProps {
  settings: AppSettings;
  transactions: TransactionRecord[];
  onSaveSettings: (next: AppSettings) => Promise<void>;
  onRestoreBackup: (nextSettings: AppSettings, nextTxs: TransactionRecord[]) => Promise<void>;
  onClearHistory: () => Promise<void>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  transactions,
  onSaveSettings,
  onRestoreBackup,
  onClearHistory,
}) => {
  const [shopName, setShopName] = useState<string>(settings.shopName);
  const [shopPhone, setShopPhone] = useState<string>(settings.shopPhone || '');
  const [promptPayAccountName, setPromptPayAccountName] = useState<string>(settings.promptPayAccountName || '');
  const [promptPayType, setPromptPayType] = useState<PromptPayType>(settings.promptPayType || 'mobile');
  const [promptPayNumber, setPromptPayNumber] = useState<string>(settings.promptPayNumber);
  const [defaultVat, setDefaultVat] = useState<boolean>(settings.defaultVatEnabled);
  const [statusMsg, setStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmClear, setConfirmClear] = useState<boolean>(false);
  const [voiceVolume, setVoiceVolumeState] = useState<number>(() => getVoiceVolume());
  const [keypadVolume, setKeypadVolumeState] = useState<number>(() => getKeypadVolume());
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setShopName(settings.shopName);
    setShopPhone(settings.shopPhone || '');
    setPromptPayAccountName(settings.promptPayAccountName || '');
    setPromptPayType(settings.promptPayType || 'mobile');
    setPromptPayNumber(settings.promptPayNumber);
    setDefaultVat(settings.defaultVatEnabled);
  }, [settings]);

  const showMsg = (type: 'ok' | 'err', text: string) => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 4000);
  };

  const handleSaveShopConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedShopPhone = shopPhone.trim();
    if (cleanedShopPhone) {
      const digits = cleanedShopPhone.replace(/\D/g, '');
      if (digits.length < 9 || digits.length > 10) {
        showMsg('err', 'เบอร์โทรศัพท์ร้านค้าควรเป็นตัวเลข 9-10 หลัก');
        triggerHaptic('error');
        return;
      }
    }

    const trimmedPP = promptPayNumber.trim();
    if (trimmedPP) {
      const check = validatePromptPayTarget(trimmedPP, promptPayType);
      if (!check.valid) {
        showMsg('err', check.message || 'ข้อมูลพร้อมเพย์ไม่ถูกต้อง');
        triggerHaptic('error');
        return;
      }
      await onSaveSettings({
        ...settings,
        shopName: shopName.trim() || 'ร้านค้าของฉัน',
        shopPhone: cleanedShopPhone,
        promptPayAccountName: promptPayAccountName.trim(),
        promptPayType,
        promptPayNumber: check.sanitized,
        defaultVatEnabled: defaultVat,
      });
      setPromptPayNumber(check.sanitized);
    } else {
      await onSaveSettings({
        ...settings,
        shopName: shopName.trim() || 'ร้านค้าของฉัน',
        shopPhone: cleanedShopPhone,
        promptPayAccountName: promptPayAccountName.trim(),
        promptPayType,
        promptPayNumber: '',
        defaultVatEnabled: defaultVat,
      });
    }
    triggerHaptic('success');
    showMsg('ok', 'บันทึกข้อมูลร้านค้าและพร้อมเพย์เรียบร้อยแล้ว');
  };

  const handleThemeToggle = async (theme: 'dark' | 'light') => {
    await onSaveSettings({ ...settings, theme });
  };

  const handleUiScaleChange = async (uiScale: AppSettings['uiScale']) => {
    await onSaveSettings({ ...settings, uiScale });
    showMsg('ok', `ปรับขนาดตัวอักษรและปุ่มเป็น ${Math.round(uiScale * 100)}% แล้ว`);
  };

  const handleLayoutDensityChange = async (layoutDensity: AppSettings['layoutDensity']) => {
    await onSaveSettings({ ...settings, layoutDensity });
    const labels = { compact: 'กระชับ', normal: 'ปกติ', spacious: 'โปร่งสบาย' };
    showMsg('ok', `ปรับระยะห่าง Layout เป็นแบบ${labels[layoutDensity]}แล้ว`);
  };

  const handleResetDisplaySettings = async () => {
    await onSaveSettings({ ...settings, uiScale: 1, layoutDensity: 'normal' });
    showMsg('ok', 'รีเซ็ตขนาดและระยะ Layout เป็นค่าเริ่มต้นแล้ว');
  };

  const handleHapticToggle = async () => {
    const next = !settings.hapticEnabled;
    await onSaveSettings({ ...settings, hapticEnabled: next });
    if (next) triggerHaptic('action', true);
    showMsg('ok', next ? 'เปิดระบบสั่นเมื่อกดปุ่มแล้ว' : 'ปิดระบบสั่นเมื่อกดปุ่มแล้ว');
  };

  const handleVoiceToggle = async () => {
    const next = !settings.voiceEnabled;
    await onSaveSettings({ ...settings, voiceEnabled: next });
    showMsg('ok', next ? 'เปิดเสียงประกาศยอดเงินแล้ว' : 'ปิดเสียงประกาศยอดเงินแล้ว');
  };

  const handleCalcSoundToggle = async () => {
    const next = !settings.calcSoundEnabled;
    await onSaveSettings({ ...settings, calcSoundEnabled: next });
    if (next) playCalcSound('equals', true);
    showMsg('ok', next ? 'เปิดเสียงกดปุ่มเครื่องคิดเลขแล้ว' : 'ปิดเสียงกดปุ่มเครื่องคิดเลขแล้ว');
  };

  const buildReportExportData = (): ReportSummaryExport => {
    let subtotalBeforeDiscountTotal = 0;
    let totalRevenue = 0;
    let cashTotal = 0;
    let qrTotal = 0;
    let mixedTotal = 0;
    let discountTotal = 0;
    let vatTotal = 0;

    const dailyMap = new Map<
      string,
      { key: string; dateLabel: string; count: number; cashTotal: number; qrTotal: number; mixedTotal: number; total: number }
    >();

    for (const tx of transactions) {
      subtotalBeforeDiscountTotal += tx.subtotalBeforeDiscount;
      totalRevenue += tx.netTotal;
      discountTotal += tx.discountAmount;
      vatTotal += tx.vatAmount;
      if (tx.paymentMethod === 'cash') cashTotal += tx.netTotal;
      else if (tx.paymentMethod === 'qr') qrTotal += tx.netTotal;
      else mixedTotal += tx.netTotal;

      const d = new Date(tx.createdAt);
      const key = d.toLocaleDateString('en-CA');
      const dateLabel = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' }).format(d);
      const row = dailyMap.get(key) || {
        key,
        dateLabel,
        count: 0,
        cashTotal: 0,
        qrTotal: 0,
        mixedTotal: 0,
        total: 0,
      };
      row.count += 1;
      row.total = roundMoney(row.total + tx.netTotal);
      if (tx.paymentMethod === 'cash') row.cashTotal = roundMoney(row.cashTotal + tx.netTotal);
      else if (tx.paymentMethod === 'qr') row.qrTotal = roundMoney(row.qrTotal + tx.netTotal);
      else row.mixedTotal = roundMoney(row.mixedTotal + tx.netTotal);
      dailyMap.set(key, row);
    }

    const count = transactions.length;
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return {
      referenceCode: `RPT-${stamp}-${String(count).padStart(3, '0')}`,
      generatedAt: new Date().toISOString(),
      periodLabel: 'ทั้งหมด',
      shopName: settings.shopName,
      promptPayNumber: settings.promptPayNumber,
      subtotalBeforeDiscountTotal: roundMoney(subtotalBeforeDiscountTotal),
      totalRevenue: roundMoney(totalRevenue),
      count,
      averagePerBill: count > 0 ? roundMoney(totalRevenue / count) : 0,
      cashTotal: roundMoney(cashTotal),
      qrTotal: roundMoney(qrTotal),
      mixedTotal: roundMoney(mixedTotal),
      discountTotal: roundMoney(discountTotal),
      vatTotal: roundMoney(vatTotal),
      dailyRows: Array.from(dailyMap.values())
        .sort((a, b) => b.key.localeCompare(a.key))
        .map(({ dateLabel, count: c, cashTotal: ct, qrTotal: qt, mixedTotal: mt, total }) => ({
          dateLabel,
          count: c,
          cashTotal: ct,
          qrTotal: qt,
          mixedTotal: mt,
          total,
        })),
      transactions,
    };
  };

  const ensureHasTransactions = (): boolean => {
    if (transactions.length === 0) {
      showMsg('err', 'ยังไม่มีรายการขายสำหรับส่งออก กรุณาบันทึกรายการก่อน');
      triggerHaptic('error');
      return false;
    }
    return true;
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const check = validateBackupPayload(parsed);
      if (!check.valid || !check.data) {
        showMsg('err', check.error || 'ไฟล์สำรองข้อมูลไม่ถูกต้อง');
        triggerHaptic('error');
        return;
      }
      await onRestoreBackup(check.data.settings, check.data.transactions);
      triggerHaptic('success');
      showMsg('ok', `นำเข้าข้อมูลสำเร็จ (${check.data.transactions.length} รายการ)`);
    } catch {
      showMsg('err', 'ไม่สามารถอ่านไฟล์ JSON ได้ กรุณาตรวจสอบไฟล์สำรอง');
      triggerHaptic('error');
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const currentPPCheck = promptPayNumber.trim()
    ? validatePromptPayTarget(promptPayNumber, promptPayType)
    : null;

  return (
    <div className="space-y-4 max-w-2xl mx-auto">
      <div>
        <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">ตั้งค่า & จัดการข้อมูล</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          กำหนดข้อมูลร้านค้า พร้อมเพย์ เสียง ระบบสั่น และส่งออก/สำรองข้อมูลทั้งหมด
        </p>
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`rounded-xl px-4 py-3 text-xs font-bold border ${
            statusMsg.type === 'ok'
              ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-rose-500/12 border-rose-500/30 text-rose-700 dark:text-rose-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Calculator controls and customer announcement marquee */}
      <section className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">การแสดงผลหน้าเครื่องคิดเงิน</h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">เลือกแสดงปุ่มส่วนลดและ VAT ภายในกรอบเครื่องคิดเลข</p>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={settings.showDiscountControl} onClick={() => void onSaveSettings({ ...settings, showDiscountControl: !settings.showDiscountControl })} className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold ${settings.showDiscountControl ? 'border-emerald-500 bg-emerald-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>ส่วนลด: {settings.showDiscountControl ? 'แสดง' : 'ซ่อน'}</button>
          <button type="button" aria-pressed={settings.showVatControl} onClick={() => void onSaveSettings({ ...settings, showVatControl: !settings.showVatControl })} className={`min-h-[44px] rounded-xl border px-3 text-xs font-bold ${settings.showVatControl ? 'border-emerald-500 bg-emerald-600 text-white' : 'border-slate-300 dark:border-slate-700'}`}>VAT 7%: {settings.showVatControl ? 'แสดง' : 'ซ่อน'}</button>
        </div>
      </section>

      <section className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">ข้อความประชาสัมพันธ์วิ่ง</h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">แสดงข้อความต้อนรับลูกค้าบนหน้าเครื่องคิดเงิน</p>
          </div>
          <button type="button" aria-pressed={settings.marqueeEnabled} onClick={() => void onSaveSettings({ ...settings, marqueeEnabled: !settings.marqueeEnabled })} className={`rounded-lg px-3 py-2 text-xs font-bold ${settings.marqueeEnabled ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700'}`}>{settings.marqueeEnabled ? 'เปิด' : 'ปิด'}</button>
        </div>
        <label className="block space-y-1 text-xs font-semibold">
          <span>ข้อความ</span>
          <input value={settings.marqueeText} onChange={(e) => void onSaveSettings({ ...settings, marqueeText: e.target.value })} maxLength={180} className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm" placeholder="เช่น ยินดีต้อนรับ ขอบคุณที่ใช้บริการ" />
        </label>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-stretch">
          <label className="space-y-1 text-xs font-semibold">
            <span className="flex items-center justify-between"><span>ขนาดตัวอักษร</span><strong>{settings.marqueeFontSize}px</strong></span>
            <input type="range" min="10" max="96" step="1" value={Math.min(96, Math.max(10, settings.marqueeFontSize))} onChange={(e) => void onSaveSettings({ ...settings, marqueeFontSize: Number(e.target.value) })} className="w-full accent-emerald-500" />
            <span className="flex justify-between text-[10px] text-slate-500"><span>เล็ก 10px</span><span>ใหญ่ 96px</span></span>
          </label>
          <label className="space-y-1 text-xs font-semibold">
            <span className="flex items-center justify-between"><span>ความเร็วข้อความวิ่ง</span><strong>{Math.min(120, settings.marqueeSpeed)}/120</strong></span>
            <input type="range" min="5" max="120" step="1" value={Math.min(120, settings.marqueeSpeed)} onChange={(e) => void onSaveSettings({ ...settings, marqueeSpeed: Math.min(120, Math.max(5, Number(e.target.value))) })} className="w-full accent-emerald-500" />
            <span className="flex justify-between text-[10px] text-slate-500"><span>ช้า 5</span><span>เร็วสูงสุด 120</span></span>
          </label>
          <label className="space-y-1 text-xs font-semibold"><span>สีข้อความ</span><input type="color" value={settings.marqueeTextColor} onChange={(e) => void onSaveSettings({ ...settings, marqueeTextColor: e.target.value })} className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent p-1" /></label>
          <label className="space-y-1 text-xs font-semibold"><span>สีพื้นหลัง</span><input type="color" value={settings.marqueeBackgroundColor} onChange={(e) => void onSaveSettings({ ...settings, marqueeBackgroundColor: e.target.value })} className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent p-1" /></label>
        </div>
        <div className="space-y-2">
          <div className="text-xs font-semibold">ชุดสีสำเร็จรูป</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <button type="button" onClick={() => void onSaveSettings({ ...settings, marqueeTextColor: '#FFFFFF', marqueeBackgroundColor: '#14532D' })} className="min-h-[38px] rounded-lg border border-emerald-700 bg-[#14532D] text-xs font-bold text-white">เขียว</button>
            <button type="button" onClick={() => void onSaveSettings({ ...settings, marqueeTextColor: '#FFFFFF', marqueeBackgroundColor: '#1D4ED8' })} className="min-h-[38px] rounded-lg border border-blue-700 bg-[#1D4ED8] text-xs font-bold text-white">น้ำเงิน</button>
            <button type="button" onClick={() => void onSaveSettings({ ...settings, marqueeTextColor: '#1F2937', marqueeBackgroundColor: '#FACC15' })} className="min-h-[38px] rounded-lg border border-amber-500 bg-[#FACC15] text-xs font-bold text-slate-900">เหลือง</button>
            <button type="button" onClick={() => void onSaveSettings({ ...settings, marqueeTextColor: '#FFFFFF', marqueeBackgroundColor: '#111827' })} className="min-h-[38px] rounded-lg border border-slate-700 bg-[#111827] text-xs font-bold text-white">เข้ม</button>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1 text-xs font-semibold"><span>ทิศทาง</span><select value={settings.marqueeDirection} onChange={(e) => void onSaveSettings({ ...settings, marqueeDirection: e.target.value as AppSettings['marqueeDirection'] })} className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-2"><option value="left">ซ้าย</option><option value="right">ขวา</option><option value="up">ขึ้น</option><option value="down">ลง</option></select></label>
          <label className="flex items-center gap-2 pt-4 text-xs font-semibold"><input type="checkbox" checked={settings.marqueeLoop} onChange={(e) => void onSaveSettings({ ...settings, marqueeLoop: e.target.checked })} />วนซ้ำต่อเนื่อง</label>
        </div>
        <label className="block space-y-1 text-xs font-semibold">
          <span>เอฟเฟกต์กระพริบ</span>
          <select
            value={settings.marqueeBlinkMode ?? (settings.marqueeBlink ? 'text' : 'none')}
            onChange={(e) => void onSaveSettings({ ...settings, marqueeBlinkMode: e.target.value as AppSettings['marqueeBlinkMode'], marqueeBlink: false })}
            className="w-full min-h-[42px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3"
          >
            <option value="none">ไม่กระพริบ</option>
            <option value="text">ข้อความกระพริบ</option>
            <option value="box">กล่องข้อความกระพริบ</option>
            <option value="border">กรอบกระพริบ</option>
          </select>
        </label>
        <div className={`sc360-marquee sc360-marquee-${settings.marqueeDirection} ${settings.marqueeLoop ? 'sc360-marquee-loop' : 'sc360-marquee-once'} ${settings.marqueeBlinkMode === 'border' ? 'sc360-marquee-border-blink' : settings.marqueeBlinkMode === 'box' ? 'sc360-marquee-box-blink' : ''} border border-slate-300 dark:border-slate-700`} role="status" aria-label="ตัวอย่างข้อความประชาสัมพันธ์" style={{ color: settings.marqueeTextColor, backgroundColor: settings.marqueeBackgroundColor, fontSize: `${settings.marqueeFontSize}px`, height: `${Math.max(48, Math.min(160, Math.round(settings.marqueeFontSize * 1.55 + 16)))}px`, minHeight: `${Math.max(48, Math.min(160, Math.round(settings.marqueeFontSize * 1.55 + 16)))}px` }}>
          <span className="font-bold" style={{ animationDuration: `${Math.max(5, 125 - Math.min(120, settings.marqueeSpeed))}s` }}>
            <span className={settings.marqueeBlinkMode === 'text' ? 'sc360-marquee-text-blink' : ''} style={{ fontSize: `${settings.marqueeFontSize}px`, lineHeight: 1.05 }}>{settings.marqueeText || 'ตัวอย่างข้อความประชาสัมพันธ์'}</span>
          </span>
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400">ปรับค่าแล้วบันทึกอัตโนมัติ · เลือกกระพริบได้ทั้งข้อความ กล่องข้อความ หรือกรอบ</p>
      </section>

      {/* Display size and layout density controls */}
      <section className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <LayoutGrid className="h-4 w-4 text-emerald-500" />
            ขนาดและระยะ Layout หน้าจอ
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            ปรับขนาดตัวอักษรและความหนาแน่นของพื้นที่แยกจากกัน มีผลกับทุกหน้า
          </p>
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs text-slate-600 dark:text-slate-300">
          <Type className="mr-1 inline h-4 w-4 text-blue-500" />
          ขนาดตัวอักษรและปุ่มถูกล็อกไว้ที่ 100% เพื่อป้องกันการขยายหน้าจอโดยไม่ตั้งใจ
        </div>

        <div className="border-t border-slate-100 pt-4 dark:border-slate-800 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-800 dark:text-slate-200">
            <LayoutGrid className="h-4 w-4 text-blue-500" />
            <span>ส่วนที่ 2: ระยะห่างและความหนาแน่นของ Layout</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {([
              { value: 'compact', label: 'กระชับ', description: 'ลดช่องว่าง แสดงข้อมูลได้มากขึ้น' },
              { value: 'normal', label: 'ปกติ', description: 'ระยะห่างมาตรฐาน' },
              { value: 'spacious', label: 'โปร่งสบาย', description: 'เพิ่มพื้นที่ อ่านและกดง่ายขึ้น' },
            ] as const).map((option) => (
              <button
                key={option.value}
                type="button"
                aria-pressed={(settings.layoutDensity ?? 'normal') === option.value}
                onClick={() => void handleLayoutDensityChange(option.value)}
                className={`flex min-h-[58px] flex-col items-center justify-center rounded-xl border px-2 py-2 text-center transition-colors ${
                  (settings.layoutDensity ?? 'normal') === option.value
                    ? 'border-emerald-500 bg-emerald-600 text-white'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-700 dark:bg-[#0B1120] dark:text-slate-300'
                }`}
              >
                <span className="text-xs font-bold">{option.label}</span>
                <span className="mt-0.5 text-[10px] opacity-80">{option.description}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            ค่าปัจจุบัน: UI 100% · Layout {
              (settings.layoutDensity ?? 'normal') === 'compact'
                ? 'กระชับ'
                : (settings.layoutDensity ?? 'normal') === 'spacious'
                ? 'โปร่งสบาย'
                : 'ปกติ'
            }
          </p>
          <button
            type="button"
            onClick={() => void handleResetDisplaySettings()}
            disabled={(settings.uiScale ?? 1) === 1 && (settings.layoutDensity ?? 'normal') === 'normal'}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-xl border border-slate-300 px-3 text-xs font-bold text-slate-700 transition-colors hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            รีเซ็ตเป็นค่าเริ่มต้น
          </button>
        </div>
      </section>

      {/* Shop & PromptPay Form (BUG 11 & BUG 12) */}
      <form
        onSubmit={(e) => void handleSaveShopConfig(e)}
        className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4"
      >
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <Store className="h-4 w-4 text-emerald-500" />
          <span>ข้อมูลร้านค้า & พร้อมเพย์</span>
        </div>

        {/* Keep shop and recipient identity side-by-side, with clear hierarchy and no overlapping fields. */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0 w-full rounded-xl border-2 border-emerald-200 dark:border-emerald-900/70 bg-emerald-50/70 dark:bg-emerald-950/20 p-4">
            <label htmlFor="settings-shop-name" className="mb-2 block text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
              ชื่อร้านค้า
            </label>
            <input
              id="settings-shop-name"
              type="text"
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="เช่น ร้านกาแฟสุขใจ"
              className="min-h-[48px] w-full rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-[#0B1120] px-3.5 text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            <p className="mt-1.5 text-[11px] font-medium text-emerald-800/80 dark:text-emerald-300/80">ชื่อร้านที่แสดงบนใบเสร็จและ QR</p>
          </div>

          <div className="min-w-0 w-full rounded-xl border-2 border-blue-200 dark:border-blue-900/70 bg-blue-50/70 dark:bg-blue-950/20 p-4">
            <label htmlFor="settings-promptpay-account-name" className="mb-2 block text-sm font-extrabold text-blue-900 dark:text-blue-200">
              ชื่อผู้รับเงิน / เจ้าของบัญชี
            </label>
            <input
              id="settings-promptpay-account-name"
              type="text"
              maxLength={60}
              value={promptPayAccountName}
              onChange={(e) => setPromptPayAccountName(e.target.value)}
              placeholder="กรอกชื่อผู้รับเงิน"
              className="min-h-[48px] w-full rounded-xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-[#0B1120] px-3.5 text-base font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <p className="mt-1.5 text-[11px] font-medium text-blue-800/80 dark:text-blue-300/80">ชื่อผู้รับที่แสดงประกอบหน้าจอ QR</p>
          </div>
        </div>

        <div className="min-w-0">
          <label htmlFor="settings-shop-phone" className="mb-1.5 block text-xs font-semibold text-slate-600 dark:text-slate-400">
            เบอร์โทรศัพท์ร้านค้า (แสดงบนใบเสร็จ)
          </label>
          <input
            id="settings-shop-phone"
            type="tel"
            inputMode="tel"
            value={shopPhone}
            onChange={(e) => setShopPhone(e.target.value)}
            placeholder="เช่น 0812345678"
            className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 text-sm font-mono font-medium text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] p-3">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">ตัวอย่างการแสดงผล</div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">ร้านค้า</div>
              <div className="break-words text-base font-extrabold leading-snug text-slate-900 dark:text-white">{shopName.trim() || 'ชื่อร้านค้าของคุณ'}</div>
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">ผู้รับเงิน</div>
              <div className="break-words text-base font-extrabold leading-snug text-blue-700 dark:text-blue-300">{promptPayAccountName.trim() || 'ชื่อผู้รับเงิน'}</div>
            </div>
          </div>
        </div>

        {/* PromptPay Type Selection (BUG 12) */}
        <div className="space-y-2">
          <span className="block text-xs font-semibold text-slate-600 dark:text-slate-400">
            ประเภทพร้อมเพย์สำหรับรับชำระเงิน
          </span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setPromptPayType('mobile')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors ${
                promptPayType === 'mobile'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Phone className="h-3.5 w-3.5" />
              <span>เบอร์โทรศัพท์ (10 หลัก)</span>
            </button>
            <button
              type="button"
              onClick={() => setPromptPayType('national_id')}
              className={`flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors ${
                promptPayType === 'national_id'
                  ? 'bg-blue-600 text-white border-blue-600'
                  : 'bg-slate-50 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              <CreditCard className="h-3.5 w-3.5" />
              <span>เลขบัตรประชาชน (13 หลัก)</span>
            </button>
          </div>
        </div>

        <div>
          <label
            htmlFor="settings-promptpay"
            className="block text-xs font-semibold text-slate-600 dark:text-slate-400 mb-1.5"
          >
            {promptPayType === 'national_id'
              ? 'เลขประจำตัวประชาชนพร้อมเพย์ (13 หลัก)'
              : 'เบอร์โทรศัพท์พร้อมเพย์ (10 หลัก)'}
          </label>
          <input
            id="settings-promptpay"
            type="tel"
            inputMode="numeric"
            maxLength={promptPayType === 'national_id' ? 17 : 12}
            value={promptPayNumber}
            onChange={(e) => setPromptPayNumber(e.target.value)}
            placeholder={promptPayType === 'national_id' ? 'เช่น 1234567890121' : 'เช่น 0812345678'}
            className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3.5 text-sm font-mono font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
          {currentPPCheck && (
            <p
              className={`mt-1 text-xs font-semibold ${
                currentPPCheck.valid
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {currentPPCheck.valid
                ? `พร้อมเพย์ถูกต้อง (${promptPayType === 'national_id' ? 'บัตรประชาชน' : 'เบอร์มือถือ'}): ${formatPromptPayDisplay(currentPPCheck.sanitized)}`
                : currentPPCheck.message}
            </p>
          )}
        </div>

        <div className="flex items-center justify-between py-1">
          <div>
            <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
              เปิด VAT 7% เป็นค่าเริ่มต้น
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400">
              เปิดอัตโนมัติทุกครั้งที่เริ่มคิดเงินรายการใหม่
            </div>
          </div>
          <button
            type="button"
            onClick={() => setDefaultVat((v) => !v)}
            aria-pressed={defaultVat}
            className={`min-h-[40px] rounded-xl px-4 text-xs font-bold transition-colors ${
              defaultVat
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {defaultVat ? 'เปิดอยู่' : 'ปิดอยู่'}
          </button>
        </div>

        {/* Saved Summary Card */}
        <div className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5 text-xs space-y-1">
          <div className="font-bold text-slate-700 dark:text-slate-200">ข้อมูลที่บันทึกไว้ปัจจุบัน</div>
          <div className="text-slate-600 dark:text-slate-400">
            ร้าน: <strong className="text-slate-900 dark:text-white">{settings.shopName}</strong>
            {settings.promptPayAccountName ? ` · ชื่อบัญชีรับเงิน ${settings.promptPayAccountName}` : ''}
            {settings.shopPhone ? ` · โทร ${settings.shopPhone}` : ''}
          </div>
          <div className="text-slate-600 dark:text-slate-400">
            พร้อมเพย์ ({settings.promptPayType === 'national_id' ? 'บัตรประชาชน' : 'เบอร์มือถือ'}):{' '}
            <strong className="font-mono text-slate-900 dark:text-white">
              {settings.promptPayNumber ? formatPromptPayDisplay(settings.promptPayNumber) : 'ยังไม่ได้ตั้งค่า'}
            </strong>
          </div>
        </div>

        <button
          type="submit"
          className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white hover:bg-emerald-500"
        >
          <Check className="h-4 w-4" />
          <span>บันทึกข้อมูลร้านค้าและพร้อมเพย์</span>
        </button>
      </form>

      {/* Theme, Sound & Haptics (BUG 04, 05, 07, 14) */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4">
        <div className="text-sm font-bold text-slate-900 dark:text-white">หน้าจอ เสียง และระบบสั่น</div>
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => void handleThemeToggle('dark')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-xs sm:text-sm font-bold transition-all ${
              settings.theme === 'dark'
                ? 'bg-slate-900 text-white border-emerald-500'
                : 'bg-slate-50 text-slate-700 border-slate-200'
            }`}
          >
            <Moon className="h-4 w-4" />
            <span>โหมดมืด (Dark)</span>
          </button>
          <button
            type="button"
            onClick={() => void handleThemeToggle('light')}
            className={`flex min-h-[48px] items-center justify-center gap-2 rounded-xl border text-xs sm:text-sm font-bold transition-all ${
              settings.theme === 'light'
                ? 'bg-white text-slate-900 border-emerald-500 shadow-sm'
                : 'bg-slate-800 text-slate-300 border-slate-700'
            }`}
          >
            <Sun className="h-4 w-4" />
            <span>โหมดสว่าง (Light)</span>
          </button>
        </div>

        {/* Voice Announcement Setting (BUG 04) */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Volume2 className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                เสียงประกาศยอดรับชำระเงิน (ภาษาไทย)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                ประกาศยอดเงินเมื่อบันทึกการชำระเงินสำเร็จ
              </div>
              <button
                type="button"
                onClick={() => void speakThaiText('รับชำระเงิน จำนวน 100 บาท เรียบร้อยแล้ว ขอบคุณครับ', settings.voiceEnabled)}
                disabled={!settings.voiceEnabled || voiceVolume === 0}
                className="mt-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
              >
                ทดสอบเสียงประกาศ
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleVoiceToggle()}
            aria-pressed={settings.voiceEnabled}
            className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold transition-colors ${
              settings.voiceEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {settings.voiceEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}
          </button>
        </div>
        <div className={`rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 ${!settings.voiceEnabled ? 'opacity-45' : ''}`}>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="sc360-voice-volume" className="text-xs font-semibold text-slate-700 dark:text-slate-300">ระดับเสียงประกาศ</label>
            <span className="text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">{voiceVolume}%</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="ลดเสียงประกาศ" disabled={!settings.voiceEnabled || voiceVolume === 0} onClick={() => { const v=Math.max(0,voiceVolume-5);setVoiceVolumeState(v);setVoiceVolume(v); }} className="h-9 w-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold disabled:opacity-30">−</button>
            <input id="sc360-voice-volume" type="range" min="0" max="100" step="1" value={voiceVolume} disabled={!settings.voiceEnabled} onChange={(e) => { const v=Number(e.target.value);setVoiceVolumeState(v);setVoiceVolume(v); }} className="min-w-0 flex-1 accent-emerald-500 disabled:cursor-not-allowed" />
            <button type="button" aria-label="เพิ่มเสียงประกาศ" disabled={!settings.voiceEnabled || voiceVolume === 100} onClick={() => { const v=Math.min(100,voiceVolume+5);setVoiceVolumeState(v);setVoiceVolume(v); }} className="h-9 w-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold disabled:opacity-30">+</button>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">เสียงบี๊บยืนยันรับเงินจะใช้ระดับเสียงชุดนี้ และปิดพร้อมสวิตช์เสียงประกาศ</p>
        </div>

        {/* Calculator Button Sound Setting (BUG 14) */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Volume2 className="h-4 w-4 text-blue-500 mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                เสียงกดปุ่มเครื่องคิดเลข
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                เสียงตัวเลข เครื่องหมาย ลบ และเท่ากับ (ไม่รบกวนเสียงประกาศ)
              </div>
              <button
                type="button"
                onClick={() => playCalcSound('equals', settings.calcSoundEnabled)}
                disabled={!settings.calcSoundEnabled || keypadVolume === 0}
                className="mt-1 text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline disabled:cursor-not-allowed disabled:opacity-40"
              >
                ทดสอบเสียงปุ่มกด
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleCalcSoundToggle()}
            aria-pressed={settings.calcSoundEnabled}
            className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold transition-colors ${
              settings.calcSoundEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {settings.calcSoundEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}
          </button>
        </div>
        <div className={`rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 ${!settings.calcSoundEnabled ? 'opacity-45' : ''}`}>
          <div className="flex items-center justify-between gap-3">
            <label htmlFor="sc360-keypad-volume" className="text-xs font-semibold text-slate-700 dark:text-slate-300">ระดับเสียงปุ่มเครื่องคิดเลข</label>
            <span className="text-xs font-bold tabular-nums text-blue-600 dark:text-blue-400">{keypadVolume}%</span>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" aria-label="ลดเสียงปุ่มเครื่องคิดเลข" disabled={!settings.calcSoundEnabled || keypadVolume === 0} onClick={() => { const v=Math.max(0,keypadVolume-5);setKeypadVolumeState(v);setKeypadVolume(v); }} className="h-9 w-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold disabled:opacity-30">−</button>
            <input id="sc360-keypad-volume" type="range" min="0" max="100" step="1" value={keypadVolume} disabled={!settings.calcSoundEnabled} onChange={(e) => { const v=Number(e.target.value);setKeypadVolumeState(v);setKeypadVolume(v); }} className="min-w-0 flex-1 accent-blue-500 disabled:cursor-not-allowed" />
            <button type="button" aria-label="เพิ่มเสียงปุ่มเครื่องคิดเลข" disabled={!settings.calcSoundEnabled || keypadVolume === 100} onClick={() => { const v=Math.min(100,keypadVolume+5);setKeypadVolumeState(v);setKeypadVolume(v); }} className="h-9 w-9 rounded-lg border border-slate-300 dark:border-slate-700 font-bold disabled:opacity-30">+</button>
          </div>
        </div>

        {/* Haptic Feedback Setting (BUG 05) */}
        <div className="flex items-center justify-between gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-start gap-2.5">
            <Vibrate className="h-4 w-4 text-emerald-500 mt-0.5 shrink-0" />
            <div>
              <div className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                สั่นเมื่อกดปุ่ม (Haptic Feedback)
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                สั่นเมื่อกดปุ่มสำคัญ บันทึกสำเร็จ และรับชำระเงิน
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleHapticToggle()}
            aria-pressed={settings.hapticEnabled}
            data-haptic="none"
            className={`min-h-[40px] shrink-0 rounded-xl px-4 text-xs font-bold transition-colors ${
              settings.hapticEnabled
                ? 'bg-emerald-600 text-white'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {settings.hapticEnabled ? 'เปิดอยู่' : 'ปิดอยู่'}
          </button>
        </div>
      </div>

      {/* Unified Export / Backup / Restore / Clear (BUG 02 & BUG 10) */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <DatabaseBackup className="h-4 w-4 text-blue-500" />
            <span>ส่งออกข้อมูล & สำรองข้อมูล ({transactions.length} รายการ)</span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => {
              if (!ensureHasTransactions()) return;
              try {
                exportTransactionsToXLSX(transactions);
                showMsg('ok', 'ส่งออกไฟล์ Excel (.xlsx) ประวัติการขายแล้ว');
              } catch (err) {
                showMsg('err', err instanceof Error ? err.message : 'ส่งออก Excel ไม่สำเร็จ');
              }
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 text-xs font-bold text-white hover:bg-emerald-500"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span>Excel (.xlsx)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!ensureHasTransactions()) return;
              try {
                exportReportSummaryToXLSX(buildReportExportData());
                showMsg('ok', 'ส่งออกรายงานสรุปยอด Excel (.xlsx) แล้ว');
              } catch (err) {
                showMsg('err', err instanceof Error ? err.message : 'ส่งออกรายงาน Excel ไม่สำเร็จ');
              }
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-bold text-white hover:bg-teal-500"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span>รายงาน .xlsx</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!ensureHasTransactions()) return;
              try {
                exportTransactionsToCSV(transactions);
                showMsg('ok', 'ส่งออกไฟล์ CSV (ภาษาไทย) แล้ว');
              } catch (err) {
                showMsg('err', err instanceof Error ? err.message : 'ส่งออก CSV ไม่สำเร็จ');
              }
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-800 px-3 text-xs font-bold text-white hover:bg-slate-700"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>CSV ภาษาไทย</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (!ensureHasTransactions()) return;
              try {
                exportTransactionsToPDF(transactions, 'รายการทั้งหมด');
                showMsg('ok', 'ส่งออกไฟล์ PDF ประวัติการขายแล้ว');
              } catch {
                showMsg('err', 'ไม่สามารถสร้างไฟล์ PDF ได้');
              }
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 px-3 text-xs font-bold text-white hover:bg-blue-500"
          >
            <FileText className="h-4 w-4 shrink-0" />
            <span>PDF</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              if (!ensureHasTransactions()) return;
              try {
                await exportTransactionsToPNG(transactions, 'รายการทั้งหมด');
                showMsg('ok', 'ส่งออกไฟล์รูปภาพ PNG แล้ว');
              } catch {
                showMsg('err', 'ไม่สามารถสร้างไฟล์ PNG ได้');
              }
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700"
          >
            <FileImage className="h-4 w-4 shrink-0" />
            <span>รูป PNG</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              if (!ensureHasTransactions()) return;
              try {
                await exportTransactionsToJPG(transactions, 'รายการทั้งหมด');
                showMsg('ok', 'ส่งออกไฟล์รูปภาพ JPG แล้ว');
              } catch {
                showMsg('err', 'ไม่สามารถสร้างไฟล์ JPG ได้');
              }
            }}
            className="flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-amber-500 px-3 text-xs font-bold text-slate-950 hover:bg-amber-400"
          >
            <FileImage className="h-4 w-4 shrink-0" />
            <span>รูป JPG</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
          <button
            type="button"
            onClick={() => {
              exportBackupJSON(settings, transactions);
              showMsg('ok', 'สำรองข้อมูล JSON เรียบร้อย');
            }}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 text-xs font-bold text-white hover:bg-blue-500"
          >
            <Download className="h-4 w-4" />
            <span>สำรองข้อมูลทั้งหมด (JSON)</span>
          </button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 px-4 text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <Upload className="h-4 w-4" />
            <span>นำเข้าข้อมูลสำรอง (JSON)</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </div>

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          {confirmClear ? (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3.5 space-y-2.5">
              <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                ยืนยันล้างประวัติการคิดเงินทั้งหมด ({transactions.length} รายการ)? การกระทำนี้ไม่สามารถกู้คืนได้หากไม่ได้สำรอง JSON ไว้
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[42px] rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                >
                  ยกเลิก
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onClearHistory();
                    setConfirmClear(false);
                    showMsg('ok', 'ล้างประวัติการคิดเงินทั้งหมดเรียบร้อย');
                  }}
                  className="min-h-[42px] rounded-xl bg-rose-600 text-white text-xs font-bold"
                >
                  ยืนยันล้างข้อมูล
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              disabled={transactions.length === 0}
              onClick={() => setConfirmClear(true)}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-rose-500/30 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 disabled:opacity-40"
            >
              <Trash2 className="h-4 w-4" />
              <span>ล้างประวัติทั้งหมด</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
