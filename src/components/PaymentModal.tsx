import React, { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  AlertCircle,
  ArrowLeft,
  Banknote,
  CalendarClock,
  CheckCircle2,
  CreditCard,
  Download,
  EyeOff,
  Hash,
  Maximize2,
  Phone,
  QrCode,
  ShieldAlert,
  Volume2,
  VolumeX,
  Wallet,
  X,
} from 'lucide-react';
import { AppSettings, PaymentMethod, PromptPayType } from '../types/cashier';
import { BillSummary, calculateChangeBreakdown, formatTHB, roundMoney } from '../utils/calculatorEngine';
import { formatPromptPayDisplay, generatePromptPayPayload, validatePromptPayTarget } from '../utils/promptPay';
import { downloadCanvasAsPNG, formatScanDateTime, renderPromptPayCardCanvas } from '../utils/exportUtils';
import { triggerHaptic } from '../utils/haptics';
import {
  announcePaymentCompleted,
  isVoiceAnnouncementSupported,
  stopVoiceAnnouncement,
  warmUpThaiVoices,
  speakThaiText,
  saveVoiceEnabled,
} from '../utils/voiceAnnouncement';

interface PaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMethod: PaymentMethod;
  transactionRefNo: string;
  summary: BillSummary;
  settings: AppSettings;
  onUpdatePromptPayNumber: (target: string, type: PromptPayType) => Promise<void>;
  onToggleVoiceSetting: (enabled: boolean) => Promise<void>;
  onConfirmSave: (paymentData: {
    paymentMethod: PaymentMethod;
    cashReceived: number;
    qrAmount: number;
    totalReceived: number;
    changeAmount: number;
    receiptNo: string;
    createdAt: string;
    promptPayType?: PromptPayType;
    promptPayNumber?: string;
  }) => Promise<void>;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  onClose,
  initialMethod,
  transactionRefNo,
  summary,
  settings,
  onUpdatePromptPayNumber,
  onToggleVoiceSetting,
  onConfirmSave,
}) => {
  const [method, setMethod] = useState<PaymentMethod>(initialMethod);
  const [cashInput, setCashInput] = useState<string>('');
  const [qrAmountInput, setQrAmountInput] = useState<string>('');
  const [promptPayType, setPromptPayType] = useState<PromptPayType>(settings.promptPayType || 'mobile');
  const [phoneInput, setPhoneInput] = useState<string>(settings.promptPayNumber || '');
  const [phoneSavedMsg, setPhoneSavedMsg] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [qrError, setQrError] = useState<string>('');
  const [qrViewMode, setQrViewMode] = useState<'hidden' | 'inline' | 'fullscreen'>('hidden');
  const [isGeneratingQR, setIsGeneratingQR] = useState<boolean>(false);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [saveError, setSaveError] = useState<string>('');
  const [scanNow, setScanNow] = useState<Date>(() => new Date());

  const saveLockRef = useRef<boolean>(false);
  const initializedOpenRef = useRef<boolean>(false);
  const voiceEnabledRef = useRef<boolean>(settings.voiceEnabled);
  const voiceSupported = useMemo(() => isVoiceAnnouncementSupported(), []);

  useEffect(() => {
    voiceEnabledRef.current = settings.voiceEnabled;
  }, [settings.voiceEnabled]);

  // Initialize modal inputs only when opening
  useEffect(() => {
    if (isOpen && !initializedOpenRef.current) {
      initializedOpenRef.current = true;
      setMethod(initialMethod);
      setCashInput('');
      setQrAmountInput(summary.netTotal > 0 ? String(summary.netTotal) : '');
      setPromptPayType(settings.promptPayType || 'mobile');
      setPhoneInput(settings.promptPayNumber || '');
      setQrViewMode('hidden');
      setQrDataUrl('');
      setIsGeneratingQR(false);
      setSaveError('');
      setQrError('');
      setPhoneSavedMsg('');
      setScanNow(new Date());
      saveLockRef.current = false;
      warmUpThaiVoices();
    } else if (!isOpen) {
      initializedOpenRef.current = false;
    }
  }, [isOpen, initialMethod, settings.promptPayNumber, settings.promptPayType, summary.netTotal]);

  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => {
      setScanNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, [isOpen]);

  const cashNum = useMemo(() => {
    const parsed = parseFloat(cashInput);
    return Number.isFinite(parsed) && parsed > 0 ? roundMoney(parsed) : 0;
  }, [cashInput]);

  const qrInputNum = useMemo(() => {
    const parsed = parseFloat(qrAmountInput);
    return Number.isFinite(parsed) && parsed > 0 ? roundMoney(parsed) : 0;
  }, [qrAmountInput]);

  const paymentCalc = useMemo(() => {
    const due = summary.netTotal;
    if (method === 'cash') {
      const diff = roundMoney(cashNum - due);
      const change = diff > 0 ? diff : 0;
      const shortfall = diff < 0 ? Math.abs(diff) : 0;
      return {
        cashReceived: cashNum,
        qrAmount: 0,
        totalReceived: cashNum,
        changeAmount: change,
        shortfall,
        canSave: cashNum >= due && due > 0,
      };
    }

    if (method === 'qr') {
      return {
        cashReceived: 0,
        qrAmount: qrInputNum,
        totalReceived: qrInputNum,
        changeAmount: 0,
        shortfall: 0,
        canSave: qrInputNum > 0,
      };
    }

    const remainingForQr = Math.max(0, roundMoney(due - cashNum));
    const change = cashNum > due ? roundMoney(cashNum - due) : 0;
    return {
      cashReceived: cashNum,
      qrAmount: remainingForQr,
      totalReceived: roundMoney(cashNum + remainingForQr),
      changeAmount: change,
      shortfall: 0,
      canSave: due > 0,
    };
  }, [method, cashNum, qrInputNum, summary.netTotal]);

  const changeBreakdown = useMemo(
    () => calculateChangeBreakdown(paymentCalc.changeAmount),
    [paymentCalc.changeAmount]
  );

  const activeQrAmount = method === 'qr' ? qrInputNum : method === 'mixed' ? paymentCalc.qrAmount : 0;
  const targetValidation = useMemo(
    () => validatePromptPayTarget(phoneInput, promptPayType),
    [phoneInput, promptPayType]
  );

  // Only generate QR image when QR display is explicitly opened (prevents duplicate or unwanted QR)
  useEffect(() => {
    let cancelled = false;
    if (
      !isOpen ||
      qrViewMode === 'hidden' ||
      activeQrAmount <= 0 ||
      (method !== 'qr' && method !== 'mixed')
    ) {
      if (qrViewMode === 'hidden') {
        setQrDataUrl('');
      }
      return;
    }

    if (!targetValidation.valid) {
      setQrDataUrl('');
      setQrError(targetValidation.message || 'ข้อมูลพร้อมเพย์ไม่ถูกต้อง');
      return;
    }

    (async () => {
      try {
        const payload = generatePromptPayPayload(
          targetValidation.sanitized,
          activeQrAmount,
          promptPayType
        );
        const url = await QRCode.toDataURL(payload, {
          width: 512,
          margin: 2,
          errorCorrectionLevel: 'M',
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
        if (!cancelled) {
          setQrDataUrl(url);
          setQrError('');
        }
      } catch (err) {
        if (!cancelled) {
          setQrDataUrl('');
          setQrError(err instanceof Error ? err.message : 'ไม่สามารถสร้าง QR ได้');
          setQrViewMode('hidden');
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, qrViewMode, activeQrAmount, method, targetValidation, promptPayType]);

  // Close QR if amount drops to 0 or method changes to cash
  useEffect(() => {
    if (method === 'cash' || activeQrAmount <= 0) {
      setQrViewMode('hidden');
      setQrDataUrl('');
    }
  }, [method, activeQrAmount]);

  if (!isOpen) return null;

  const scanDateTime = formatScanDateTime(scanNow);
  // The announcement is intentionally active only after the customer opens the full-screen QR.
  // This also supports mixed cash + QR because activeQrAmount is the remaining QR balance.
  const showFullscreenQrAnnouncement =
    qrViewMode === 'fullscreen' &&
    (method === 'qr' || method === 'mixed') &&
    settings.marqueeEnabled &&
    Boolean(settings.marqueeText?.trim());

  const handleSavePhone = async () => {
    if (!targetValidation.valid) {
      setQrError(targetValidation.message || 'ข้อมูลพร้อมเพย์ไม่ถูกต้อง');
      triggerHaptic('error');
      return;
    }
    await onUpdatePromptPayNumber(targetValidation.sanitized, promptPayType);
    setPhoneInput(targetValidation.sanitized);
    setQrError('');
    setPhoneSavedMsg('บันทึกข้อมูลพร้อมเพย์แล้ว');
    triggerHaptic('success');
    setTimeout(() => setPhoneSavedMsg(''), 2500);
  };

  const handleDownloadQR = async () => {
    if (!targetValidation.valid || activeQrAmount <= 0) return;
    try {
      const payload = generatePromptPayPayload(
        targetValidation.sanitized,
        activeQrAmount,
        promptPayType
      );
      const canvas = await renderPromptPayCardCanvas({
        payload,
        amount: activeQrAmount,
        promptPayNumber: targetValidation.sanitized,
        shopName: settings.shopName,
        accountName: settings.promptPayAccountName,
        transactionRefNo,
        timestampText: scanDateTime.fullText,
      });
      const filename = `promptpay-${transactionRefNo}-${activeQrAmount.toFixed(2)}.png`;
      if (Capacitor.isNativePlatform()) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ PNG ได้');
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = '';
        for (let offset = 0; offset < bytes.length; offset += 0x8000) {
          binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
        }
        const saved = await Filesystem.writeFile({
          path: `SMART-CASHIER-360/${filename}`,
          data: btoa(binary),
          directory: Directory.Documents,
          recursive: true,
        });
        await Share.share({
          title: 'บันทึกภาพ PromptPay QR',
          text: 'ไฟล์ PNG ถูกบันทึกไว้ในโฟลเดอร์ Documents/SMART-CASHIER-360 แล้ว',
          url: saved.uri,
          dialogTitle: 'บันทึกหรือแชร์ภาพ QR',
        });
      } else {
        await downloadCanvasAsPNG(canvas, filename);
      }
    } catch {
      setQrError('ไม่สามารถบันทึกไฟล์ PNG ได้');
    }
  };

  const handleQuickBanknote = (val: number) => {
    setCashInput(String(roundMoney(cashNum + val)));
  };

  const handleExactCash = () => {
    setCashInput(String(summary.netTotal));
  };

  const handleClose = () => {
    if (qrViewMode === 'fullscreen') {
      setQrViewMode('hidden');
      return;
    }
    stopVoiceAnnouncement();
    onClose();
  };

  const handleToggleVoice = async () => {
    const next = !settings.voiceEnabled;
    voiceEnabledRef.current = next;
    saveVoiceEnabled(next);
    await onToggleVoiceSetting(next);
    if (!next) {
      stopVoiceAnnouncement();
    }
  };

  const handleSelectMethod = (nextMethod: PaymentMethod) => {
    if (voiceEnabledRef.current) {
      const spokenLabel =
        nextMethod === 'cash' ? 'เงินสด' :
        nextMethod === 'qr' ? 'QR พร้อมเพย์' : 'เงินสดบวก QR';
      void speakThaiText(spokenLabel, true);
    }
    if (nextMethod === method) return;
    setMethod(nextMethod);
    setQrViewMode('hidden');
    setQrDataUrl('');
    setQrError('');
    if (nextMethod === 'qr' && !qrAmountInput && summary.netTotal > 0) {
      setQrAmountInput(String(summary.netTotal));
    }
  };

  const handleToggleQRDisplay = async (targetMode: 'inline' | 'fullscreen') => {
    if (qrViewMode === targetMode) {
      setQrViewMode('hidden');
      setQrDataUrl('');
      return;
    }

    if (activeQrAmount <= 0) {
      setQrError('กรุณากรอกหรือเลือกยอดเงินที่ต้องการรับชำระให้มากกว่า 0 บาท');
      triggerHaptic('error');
      return;
    }
    if (!targetValidation.valid) {
      setQrError(
        phoneInput
          ? targetValidation.message || 'ข้อมูลพร้อมเพย์ไม่ถูกต้อง'
          : 'กรุณากรอกข้อมูลพร้อมเพย์ก่อนแสดง QR'
      );
      triggerHaptic('error');
      return;
    }

    setIsGeneratingQR(true);
    try {
      const payload = generatePromptPayPayload(
        targetValidation.sanitized,
        activeQrAmount,
        promptPayType
      );
      const url = await QRCode.toDataURL(payload, {
        width: 512,
        margin: 2,
        errorCorrectionLevel: 'M',
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
      setQrDataUrl(url);
      setQrError('');
      setScanNow(new Date());
      setQrViewMode(targetMode);
      triggerHaptic('action');
    } catch (err) {
      setQrError(err instanceof Error ? err.message : 'ไม่สามารถสร้าง PromptPay QR ได้');
      setQrViewMode('hidden');
      triggerHaptic('error');
    } finally {
      setIsGeneratingQR(false);
    }
  };

  const handleSave = async () => {
    if (saveLockRef.current || isSaving) return;
    if (!paymentCalc.canSave) {
      setSaveError('กรุณารับเงินให้ครบตามยอดสุทธิก่อนบันทึก');
      triggerHaptic('error');
      return;
    }
    if ((method === 'qr' || (method === 'mixed' && paymentCalc.qrAmount > 0)) && !targetValidation.valid) {
      setSaveError(targetValidation.message || 'กรุณากรอกข้อมูลพร้อมเพย์ที่ถูกต้องก่อนบันทึก');
      triggerHaptic('error');
      return;
    }

    saveLockRef.current = true;
    setIsSaving(true);
    setSaveError('');
    try {
      if (
        targetValidation.valid &&
        (targetValidation.sanitized !== settings.promptPayNumber ||
          promptPayType !== settings.promptPayType)
      ) {
        await onUpdatePromptPayNumber(targetValidation.sanitized, promptPayType);
      }

      await onConfirmSave({
        paymentMethod: method,
        cashReceived: paymentCalc.cashReceived,
        qrAmount: paymentCalc.qrAmount,
        totalReceived: paymentCalc.totalReceived,
        changeAmount: paymentCalc.changeAmount,
        receiptNo: transactionRefNo,
        createdAt: new Date().toISOString(),
        promptPayType: paymentCalc.qrAmount > 0 ? promptPayType : undefined,
        promptPayNumber: paymentCalc.qrAmount > 0 ? targetValidation.sanitized : undefined,
      });

      triggerHaptic('success');

      // BUG 01: Announce payment amount in Thai once on save completion
      void announcePaymentCompleted({
        dedupKey: transactionRefNo,
        method,
        netTotal: summary.netTotal,
        changeAmount: paymentCalc.changeAmount,
        enabled: voiceEnabledRef.current,
      });
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'บันทึกไม่สำเร็จ กรุณาลองใหม่');
      triggerHaptic('error');
      saveLockRef.current = false;
    } finally {
      setIsSaving(false);
    }
  };

  // FULLSCREEN QR OVERLAY (Shown exclusively when qrViewMode === 'fullscreen' — zero duplicate QR)
  if (qrViewMode === 'fullscreen' && qrDataUrl && activeQrAmount > 0) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="PromptPay QR เต็มหน้าจอ"
        className="fixed inset-0 z-50 flex flex-col items-center justify-between overflow-y-auto bg-white text-slate-900 p-4 sm:p-6 pt-safe pb-safe"
      >
        <div className="w-full max-w-md flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setQrViewMode('hidden')}
            aria-label="ปิดหน้าจอ QR เพื่อกลับไปหน้าชำระเงิน"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-slate-100 border border-slate-200 px-4 py-2 text-xs sm:text-sm font-bold text-slate-800 hover:bg-slate-200 whitespace-nowrap"
          >
            <ArrowLeft className="h-4 w-4 shrink-0" />
            <span>ปิด QR</span>
          </button>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void handleDownloadQR()}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-blue-600 px-3.5 py-2 text-xs sm:text-sm font-bold text-white hover:bg-blue-500 whitespace-nowrap"
            >
              <Download className="h-4 w-4 shrink-0" />
              <span>บันทึก PNG</span>
            </button>
            <button
              type="button"
              onClick={() => setQrViewMode('hidden')}
              aria-label="ปิดหน้าต่าง QR"
              className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 border border-slate-200 text-slate-700 hover:bg-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="flex flex-col items-center justify-center text-center max-w-md w-full my-auto py-3">
          <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm mb-3">
            <p className="text-xs sm:text-sm font-extrabold tracking-wide text-[#113F67] mb-2">
              Thai QR Payment · พร้อมเพย์
            </p>
            <div className="grid grid-cols-1 gap-2 text-left">
              <div className="min-w-0 rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2">
                <div className="text-[11px] font-bold text-emerald-800">ชื่อร้านค้า</div>
                <div className="break-words text-base sm:text-lg font-black leading-snug text-slate-900">{settings.shopName || 'ร้านค้า'}</div>
              </div>
              <div className="min-w-0 rounded-xl bg-blue-50 border border-blue-200 px-3 py-2">
                <div className="text-[11px] font-bold text-blue-800">ชื่อผู้รับเงิน</div>
                <div className="break-words text-base sm:text-lg font-black leading-snug text-blue-900">{settings.promptPayAccountName || 'ไม่ได้ระบุชื่อผู้รับเงิน'}</div>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border-2 border-slate-200 bg-white p-3 sm:p-4 shadow-xl">
            <img
              src={qrDataUrl}
              alt="PromptPay QR Code แบบเต็มหน้าจอ"
              className="w-52 h-52 sm:w-64 sm:h-64 max-w-[68vw] max-h-[34vh] object-contain mx-auto"
            />
          </div>

          <p className="mt-4 text-sm sm:text-base font-extrabold text-slate-700">ยอดที่ต้องชำระ</p>
          <p className="text-4xl sm:text-5xl font-black tabular-nums tracking-tight text-slate-950 mt-1">
            ฿ {formatTHB(activeQrAmount)}
          </p>
          <p className="mt-1.5 text-xs sm:text-sm font-semibold text-slate-600">
            {promptPayType === 'national_id' ? 'บัตรประชาชน' : 'เบอร์มือถือ'}:{' '}
            {formatPromptPayDisplay(targetValidation.sanitized)}
          </p>

          {/* Only mount the marquee after the user explicitly opens full-screen QR. */}
          {showFullscreenQrAnnouncement && (
            <div
              key={`qr-announcement-${transactionRefNo}-${settings.marqueeDirection}`}
              className={`sc360-marquee sc360-marquee-${settings.marqueeDirection} ${settings.marqueeLoop ? 'sc360-marquee-loop' : 'sc360-marquee-once'} ${settings.marqueeBlinkMode === 'border' ? 'sc360-marquee-border-blink' : settings.marqueeBlinkMode === 'box' ? 'sc360-marquee-box-blink' : ''} mt-3 w-full max-w-sm overflow-hidden rounded-xl border border-slate-200`}
              role="status"
              aria-label="ข้อความประชาสัมพันธ์"
              style={{
                color: settings.marqueeTextColor,
                backgroundColor: settings.marqueeBackgroundColor,
                fontSize: `${settings.marqueeFontSize}px`,
                height: `${Math.max(48, Math.min(160, Math.round(settings.marqueeFontSize * 1.55 + 16)))}px`,
                minHeight: `${Math.max(48, Math.min(160, Math.round(settings.marqueeFontSize * 1.55 + 16)))}px`,
              }}
            >
              <span
                className="font-bold"
                style={{
                  animationDuration: `${Math.max(5, 125 - Math.min(120, settings.marqueeSpeed))}s`,
                  animationPlayState: 'running',
                }}
              >
                <span
                  className={settings.marqueeBlinkMode === 'text' ? 'sc360-marquee-text-blink' : ''}
                  style={{ fontSize: `${settings.marqueeFontSize}px`, lineHeight: 1.05 }}
                >
                  {settings.marqueeText}
                </span>
              </span>
            </div>
          )}

          <div className="mt-3.5 w-full max-w-sm rounded-2xl bg-slate-100 border border-slate-200 px-3.5 py-2.5 text-[11px] sm:text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-slate-500 font-semibold shrink-0">
                <Hash className="h-3 w-3 text-blue-600 shrink-0" />
                <span>หมายเลขทำรายการ</span>
              </span>
              <span className="font-mono font-bold text-slate-900 whitespace-nowrap truncate">
                {transactionRefNo}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1 text-slate-500 font-semibold shrink-0">
                <CalendarClock className="h-3 w-3 text-emerald-600 shrink-0" />
                <span>วัน/เวลา</span>
              </span>
              <span className="font-mono font-semibold tabular-nums text-slate-800 whitespace-nowrap">
                {scanDateTime.dateText} · {scanDateTime.timeText}
              </span>
            </div>
          </div>
        </div>

        <div className="w-full max-w-md rounded-xl bg-amber-50 border border-amber-200 px-4 py-2.5 text-center text-[11px] sm:text-xs font-medium text-amber-800">
          กรุณาตรวจสอบรายการและยอดเงินเข้าบัญชีธนาคารจริงก่อนกดบันทึกชำระเงิน
        </div>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="หน้าต่างรับชำระเงิน"
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
    >
      <div className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto custom-scrollbar rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 shadow-2xl pb-safe">
        {/* Top Handle & Header */}
        <div className="sticky top-0 z-10 bg-white/95 dark:bg-[#141C2F]/95 backdrop-blur-md px-5 pt-3 pb-3 border-b border-slate-100 dark:border-slate-800">
          <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-slate-300 dark:bg-slate-700 sm:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">รับชำระเงิน</h2>
              <p className="text-base sm:text-lg font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                ยอดสุทธิที่ต้องชำระ ฿{formatTHB(summary.netTotal)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {voiceSupported && (
                <button
                  type="button"
                  onClick={() => void handleToggleVoice()}
                  aria-pressed={settings.voiceEnabled}
                  aria-label={settings.voiceEnabled ? 'ปิดเสียงประกาศ' : 'เปิดเสียงประกาศ'}
                  className={`inline-flex h-11 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                    settings.voiceEnabled
                      ? 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/20'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {settings.voiceEnabled ? (
                    <>
                      <Volume2 className="h-4 w-4 shrink-0" />
                      <span>เปิดเสียง</span>
                    </>
                  ) : (
                    <>
                      <VolumeX className="h-4 w-4 shrink-0" />
                      <span>ปิดเสียง</span>
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={handleClose}
                aria-label="กลับไปหน้าเครื่องคิดเงิน"
                className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>

          {/* 3-Tab Payment Mode Switch */}
          <div className="mt-3 grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => handleSelectMethod('cash')}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                method === 'cash'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300'
              }`}
            >
              <Banknote className="h-4 w-4 shrink-0" />
              <span>เงินสด</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectMethod('qr')}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                method === 'qr'
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300'
              }`}
            >
              <QrCode className="h-4 w-4 shrink-0" />
              <span>QR พร้อมเพย์</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectMethod('mixed')}
              className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap ${
                method === 'mixed'
                  ? 'bg-amber-500 text-slate-950 shadow-sm'
                  : 'bg-slate-100 dark:bg-[#0B1120] text-slate-700 dark:text-slate-300'
              }`}
            >
              <Wallet className="h-4 w-4 shrink-0" />
              <span>เงินสด + QR</span>
            </button>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Two Hero Stat Tiles */}
          <div className="grid grid-cols-2 gap-3">
            <div className="rounded-2xl bg-emerald-600 p-3.5 text-white">
              <div className="text-xs font-medium text-emerald-100">
                {method === 'qr' ? 'รับผ่าน QR' : 'รับเงินสดมา'}
              </div>
              <div className="mt-1 text-2xl font-extrabold tabular-nums">
                ฿ {formatTHB(method === 'qr' ? paymentCalc.qrAmount : paymentCalc.cashReceived, false)}
              </div>
            </div>

            {method === 'mixed' && paymentCalc.qrAmount > 0 ? (
              <div className="rounded-2xl bg-blue-600 p-3.5 text-white">
                <div className="text-xs font-medium text-blue-100">ยอดสแกน QR คงเหลือ</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums">
                  ฿ {formatTHB(paymentCalc.qrAmount)}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl bg-blue-600 p-3.5 text-white">
                <div className="text-xs font-medium text-blue-100">เงินทอน</div>
                <div className="mt-1 text-2xl font-extrabold tabular-nums">
                  ฿ {formatTHB(paymentCalc.changeAmount, false)}
                </div>
              </div>
            )}
          </div>

          {/* CASH / MIXED CASH INPUT SECTION */}
          {(method === 'cash' || method === 'mixed') && (
            <div className="space-y-3 rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="cash-received-input"
                  className="text-sm font-bold text-slate-800 dark:text-slate-100"
                >
                  {method === 'cash' ? 'จำนวนเงินที่ลูกค้าจ่าย (บาท)' : 'ส่วนที่จ่ายด้วยเงินสด (บาท)'}
                </label>
                {cashInput && (
                  <button
                    type="button"
                    onClick={() => setCashInput('')}
                    className="text-xs font-semibold text-rose-500 hover:underline"
                  >
                    ล้างจำนวนเงิน
                  </button>
                )}
              </div>

              <input
                id="cash-received-input"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={cashInput}
                onChange={(e) => setCashInput(e.target.value)}
                placeholder="กรอกจำนวนเงินสด..."
                className="min-h-[52px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141C2F] px-4 py-2.5 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />

              {/* Quick Banknote Buttons */}
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                <button
                  type="button"
                  onClick={handleExactCash}
                  className="min-h-[42px] rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 active:scale-[0.97]"
                >
                  รับพอดี
                </button>
                {[20, 50, 100, 500, 1000].map((note) => (
                  <button
                    key={note}
                    type="button"
                    onClick={() => handleQuickBanknote(note)}
                    className="min-h-[42px] rounded-xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-700 text-xs font-bold tabular-nums text-slate-800 dark:text-slate-100 hover:border-emerald-500 active:scale-[0.97]"
                  >
                    +฿{note}
                  </button>
                ))}
              </div>

              {method === 'cash' && paymentCalc.shortfall > 0 && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl bg-rose-500/12 border border-rose-500/30 px-3.5 py-2.5 text-sm font-semibold text-rose-600 dark:text-rose-400"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>
                    เงินที่รับไม่เพียงพอ — ต้องรับเพิ่มอีก{' '}
                    <strong className="tabular-nums">฿{formatTHB(paymentCalc.shortfall)}</strong>
                  </span>
                </div>
              )}

              {paymentCalc.changeAmount > 0 && changeBreakdown.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300 mb-2">
                    แนะนำการแยกเงินทอน (รวม ฿{formatTHB(paymentCalc.changeAmount)})
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {changeBreakdown.map((part) => (
                      <div
                        key={part.label}
                        className="flex items-center justify-between rounded-lg bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs"
                      >
                        <span className="text-slate-700 dark:text-slate-300 font-medium">
                          {part.label}
                        </span>
                        <span className="font-bold text-blue-600 dark:text-blue-400 tabular-nums">
                          {part.count} {part.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* PROMPTPAY QR SECTION (BUG 08 & BUG 12) */}
          {(method === 'qr' || (method === 'mixed' && paymentCalc.qrAmount > 0)) && (
            <div className="space-y-3 rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4">
              {method === 'qr' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="qr-amount-input"
                      className="text-xs sm:text-sm font-bold text-slate-800 dark:text-slate-100"
                    >
                      ยอดเงินที่ต้องการรับชำระ (บาท)
                    </label>
                    {summary.netTotal > 0 && qrInputNum !== summary.netTotal && (
                      <button
                        type="button"
                        onClick={() => setQrAmountInput(String(summary.netTotal))}
                        className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        ใช้ยอดบิล ฿{formatTHB(summary.netTotal)}
                      </button>
                    )}
                  </div>

                  <input
                    id="qr-amount-input"
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step="any"
                    value={qrAmountInput}
                    onChange={(e) => setQrAmountInput(e.target.value)}
                    placeholder="กรอกยอดเงินที่ต้องการสร้าง QR..."
                    className="min-h-[52px] w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141C2F] px-4 py-2.5 text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />

                  <div className="grid grid-cols-4 gap-1.5">
                    {summary.netTotal > 0 && (
                      <button
                        type="button"
                        onClick={() => setQrAmountInput(String(summary.netTotal))}
                        className={`min-h-[38px] rounded-xl text-xs font-bold tabular-nums transition-colors ${
                          qrInputNum === summary.netTotal
                            ? 'bg-blue-600 text-white'
                            : 'bg-blue-500/12 text-blue-700 dark:text-blue-300 hover:bg-blue-500/20'
                        }`}
                      >
                        ยอดบิล
                      </button>
                    )}
                    {[100, 500, 1000].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setQrAmountInput(String(preset))}
                        className={`min-h-[38px] rounded-xl border text-xs font-bold tabular-nums transition-colors ${
                          qrInputNum === preset
                            ? 'bg-blue-600 text-white border-blue-600'
                            : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:border-blue-500'
                        }`}
                      >
                        ฿{preset.toLocaleString()}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* PromptPay Type Selection (BUG 12) */}
              <div className="space-y-2">
                <span className="block text-xs font-bold text-slate-700 dark:text-slate-300">
                  ประเภทพร้อมเพย์
                </span>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPromptPayType('mobile');
                      setQrError('');
                      setQrViewMode('hidden');
                    }}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors ${
                      promptPayType === 'mobile'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-[#141C2F] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <Phone className="h-3.5 w-3.5" />
                    <span>เบอร์โทรศัพท์ (10 หลัก)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPromptPayType('national_id');
                      setQrError('');
                      setQrViewMode('hidden');
                    }}
                    className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-xl border text-xs font-bold transition-colors ${
                      promptPayType === 'national_id'
                        ? 'bg-blue-600 text-white border-blue-600'
                        : 'bg-white dark:bg-[#141C2F] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <CreditCard className="h-3.5 w-3.5" />
                    <span>เลขบัตรประชาชน (13 หลัก)</span>
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="promptpay-target-input"
                  className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  {promptPayType === 'national_id'
                    ? 'เลขประจำตัวประชาชน 13 หลัก'
                    : 'เบอร์โทรศัพท์พร้อมเพย์ 10 หลัก'}
                </label>
                <div className="flex gap-2">
                  <input
                    id="promptpay-target-input"
                    type="tel"
                    inputMode="numeric"
                    maxLength={promptPayType === 'national_id' ? 17 : 12}
                    value={phoneInput}
                    onChange={(e) => {
                      setPhoneInput(e.target.value);
                      setQrError('');
                    }}
                    placeholder={
                      promptPayType === 'national_id' ? 'เช่น 1234567890121' : 'เช่น 0812345678'
                    }
                    className="min-h-[44px] flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#141C2F] px-3.5 py-2 text-sm font-semibold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSavePhone()}
                    className="min-h-[44px] rounded-xl bg-slate-900 dark:bg-slate-700 px-3.5 text-xs font-bold text-white hover:opacity-90 whitespace-nowrap"
                  >
                    บันทึก
                  </button>
                </div>
                {phoneSavedMsg && (
                  <p className="mt-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {phoneSavedMsg}
                  </p>
                )}
              </div>

              {/* QR Display Trigger Buttons (BUG 08: opens/closes cleanly, no duplicate QR) */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isGeneratingQR}
                  onClick={() => void handleToggleQRDisplay('inline')}
                  className={`flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl px-3 text-xs sm:text-sm font-extrabold transition-all active:scale-[0.98] ${
                    qrViewMode === 'inline'
                      ? 'bg-slate-800 text-white dark:bg-slate-700'
                      : 'bg-blue-600 text-white shadow-md shadow-blue-600/20 hover:bg-blue-500'
                  }`}
                >
                  {qrViewMode === 'inline' ? (
                    <>
                      <EyeOff className="h-4 w-4 shrink-0" />
                      <span>ปิด QR</span>
                    </>
                  ) : (
                    <>
                      <QrCode className="h-4 w-4 shrink-0" />
                      <span>{isGeneratingQR ? 'กำลังสร้าง...' : 'แสดง QR'}</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={isGeneratingQR}
                  onClick={() => void handleToggleQRDisplay('fullscreen')}
                  className="flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-blue-600/40 bg-blue-500/10 px-3 text-xs sm:text-sm font-extrabold text-blue-700 dark:text-blue-300 hover:bg-blue-500/20 active:scale-[0.98] transition-all"
                >
                  <Maximize2 className="h-4 w-4 shrink-0" />
                  <span>QR เต็มหน้าจอ</span>
                </button>
              </div>

              {qrError && (
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 text-xs font-medium text-amber-700 dark:text-amber-300">
                  {qrError}
                </div>
              )}

              {/* Single Inline QR Card (Only shown when qrViewMode === 'inline') */}
              {!qrError && qrViewMode === 'inline' && qrDataUrl && (
                <div className="flex flex-col items-center rounded-2xl bg-white p-4 text-slate-900 border border-slate-200">
                  <div className="w-full flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-[#113F67]">
                      Thai QR Payment · PromptPay
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setQrViewMode('hidden');
                        setQrDataUrl('');
                      }}
                      className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-200"
                    >
                      ปิด QR
                    </button>
                  </div>
                  {settings.promptPayAccountName && <p className="mb-2 text-xs font-bold text-slate-700">ชื่อบัญชีรับเงิน: {settings.promptPayAccountName}</p>}
                  <img
                    src={qrDataUrl}
                    alt="PromptPay QR Code"
                    className="w-44 h-44 sm:w-52 sm:h-52 max-w-[65vw] object-contain"
                  />
                  <div className="mt-2 text-center">
                    <div className="text-xs font-semibold text-slate-500">ยอดชำระผ่าน QR</div>
                    <div className="text-2xl font-black tabular-nums text-slate-900">
                      ฿ {formatTHB(activeQrAmount)}
                    </div>
                    <div className="text-xs text-slate-600 mt-0.5">
                      {formatPromptPayDisplay(targetValidation.sanitized)}
                    </div>
                  </div>

                  <div className="mt-2.5 w-full rounded-xl bg-slate-50 border border-slate-200 px-2.5 py-2 text-[11px] space-y-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-slate-500 font-semibold">หมายเลขทำรายการ</span>
                      <span className="font-mono font-bold text-slate-900 truncate">
                        {transactionRefNo}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-slate-500 font-semibold">วัน/เวลา</span>
                      <span className="font-mono font-semibold tabular-nums text-slate-800">
                        {scanDateTime.dateText} · {scanDateTime.timeText}
                      </span>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleDownloadQR()}
                    className="mt-3 flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-800 hover:bg-slate-200"
                  >
                    <Download className="h-4 w-4" />
                    <span>ดาวน์โหลด PNG</span>
                  </button>
                </div>
              )}

              <div className="flex items-start gap-2 rounded-xl bg-amber-500/10 border border-amber-500/25 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-300">
                <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                <span>
                  กรุณาตรวจสอบรายการและยอดเงินเข้าบัญชีธนาคารจริงก่อนกดบันทึกชำระเงิน
                </span>
              </div>
            </div>
          )}

          {saveError && (
            <p role="alert" className="text-xs font-semibold text-rose-600 dark:text-rose-400">
              {saveError}
            </p>
          )}

          {/* Save Action */}
          <div className="flex gap-2.5 pt-1">
            <button
              type="button"
              onClick={handleClose}
              className="min-h-[50px] rounded-2xl border border-slate-200 dark:border-slate-700 px-4 text-sm font-bold text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              กลับ
            </button>
            <button
              type="button"
              disabled={!paymentCalc.canSave || isSaving}
              onClick={() => void handleSave()}
              className="flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-5 text-sm font-bold text-white shadow-lg shadow-emerald-600/20 hover:bg-emerald-500 disabled:opacity-45 disabled:cursor-not-allowed active:scale-[0.98] transition-all"
            >
              <CheckCircle2 className="h-5 w-5" />
              <span>{isSaving ? 'กำลังบันทึก...' : 'บันทึกการชำระเงิน & ออกใบเสร็จ'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
