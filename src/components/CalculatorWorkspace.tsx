import React, { useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  Delete,
  Layers,
  Moon,
  Percent,
  Plus,
  QrCode,
  RotateCcw,
  Sun,
  Trash2,
  Wallet,
} from 'lucide-react';
import { AppSettings, BillItem, DiscountType, PaymentMethod } from '../types/cashier';
import { calculateBillSummary, evaluateExpression, formatTHB, roundMoney } from '../utils/calculatorEngine';
import { triggerHaptic } from '../utils/haptics';
import { playCalcSound } from '../utils/soundEffects';

interface CalculatorWorkspaceProps {
  items: BillItem[];
  onAddItem: (item: BillItem) => void;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
  discountType: DiscountType;
  setDiscountType: (t: DiscountType) => void;
  discountInput: string;
  setDiscountInput: (v: string) => void;
  vatEnabled: boolean;
  setVatEnabled: (v: boolean) => void;
  selectedMethod: PaymentMethod;
  onSelectMethodAndPay: (method: PaymentMethod, pendingAmount: number) => void;
  resetCounter: number;
  calcSoundEnabled: boolean;
  theme?: 'dark' | 'light';
  settings: AppSettings;
  onToggleTheme?: () => void;
}

export const CalculatorWorkspace: React.FC<CalculatorWorkspaceProps> = ({
  items,
  onAddItem,
  onRemoveItem,
  onClearAll,
  discountType,
  setDiscountType,
  discountInput,
  setDiscountInput,
  vatEnabled,
  setVatEnabled,
  selectedMethod,
  onSelectMethodAndPay,
  resetCounter,
  calcSoundEnabled,
  theme = 'dark',
  settings,
  onToggleTheme,
}) => {
  const [expression, setExpression] = useState<string>('');
  const [calcError, setCalcError] = useState<string>('');
  const [showOptions, setShowOptions] = useState<boolean>(false);
  const [showItemsList, setShowItemsList] = useState<boolean>(false);

  useEffect(() => {
    setExpression('');
    setCalcError('');
  }, [resetCounter]);

  const itemsTotal = useMemo(
    () => roundMoney(items.reduce((acc, item) => acc + item.amount, 0)),
    [items]
  );

  const evalState = useMemo(() => evaluateExpression(expression), [expression]);

  // If user has items in list AND an active expression in calculator, preview total includes both
  // unless expression is empty.
  const currentExprValue = evalState.valid ? Math.max(0, evalState.value) : 0;
  const combinedSubtotal = useMemo(
    () => roundMoney(itemsTotal + currentExprValue),
    [itemsTotal, currentExprValue]
  );

  const numericDiscount = parseFloat(discountInput) || 0;
  const summary = useMemo(
    () => calculateBillSummary(combinedSubtotal, discountType, numericDiscount, vatEnabled),
    [combinedSubtotal, discountType, numericDiscount, vatEnabled]
  );

  const appendToken = (token: string) => {
    setCalcError('');
    const operators = ['+', '-', '×', '÷'];

    if (operators.includes(token)) {
      playCalcSound('operator', calcSoundEnabled);
      if (!expression) {
        if (token === '-') {
          setExpression('-');
        }
        return;
      }
      const lastChar = expression.slice(-1);
      if (operators.includes(lastChar)) {
        setExpression(expression.slice(0, -1) + token);
        return;
      }
      setExpression(expression + token);
      return;
    }

    if (token === '.') {
      const segments = expression.split(/[+\-×÷]/);
      const lastSeg = segments[segments.length - 1] ?? '';
      if (lastSeg.includes('.')) return;
      playCalcSound('digit', calcSoundEnabled);
      if (lastSeg === '') {
        setExpression(expression + '0.');
        return;
      }
      setExpression(expression + '.');
      return;
    }

    // Digits 0-9
    if (expression.length >= 24) return;
    playCalcSound('digit', calcSoundEnabled);
    if (expression === '0' && token === '0') return;
    if (expression === '0' && token !== '0') {
      setExpression(token);
      return;
    }
    setExpression(expression + token);
  };

  const handleBackspace = () => {
    setCalcError('');
    playCalcSound('delete', calcSoundEnabled);
    setExpression((prev) => prev.slice(0, -1));
  };

  const handleClearAC = () => {
    setCalcError('');
    playCalcSound('clear', calcSoundEnabled);
    setExpression('');
    onClearAll();
  };

  const handleEquals = () => {
    if (!expression.trim()) return;
    const res = evaluateExpression(expression);
    if (!res.valid) {
      setCalcError(res.error || 'รูปแบบการคำนวณไม่ถูกต้อง');
      triggerHaptic('error');
      return;
    }
    playCalcSound('equals', calcSoundEnabled);
    setCalcError('');
    setExpression(res.value === 0 ? '' : String(res.value));
  };

  const handleAddExpressionAsItem = () => {
    if (!expression.trim()) {
      setCalcError('กรุณากดตัวเลขก่อนเพิ่มรายการ');
      triggerHaptic('error');
      return;
    }
    const res = evaluateExpression(expression);
    if (!res.valid) {
      setCalcError(res.error || 'รูปแบบการคำนวณไม่ถูกต้อง');
      triggerHaptic('error');
      return;
    }
    if (res.value <= 0) {
      setCalcError('ยอดรายการต้องมากกว่า 0 บาท');
      triggerHaptic('error');
      return;
    }

    playCalcSound('equals', calcSoundEnabled);
    const hasOperator = /[+\-×÷]/.test(expression.replace(/^-/, ''));
    onAddItem({
      id: `item-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: `รายการที่ ${items.length + 1}`,
      expression: hasOperator ? expression : undefined,
      amount: res.value,
      quantity: 1,
      unitPrice: res.value,
    });
    setExpression('');
    setCalcError('');
  };

  const handleStartPayment = (method: PaymentMethod) => {
    if (expression.trim()) {
      const res = evaluateExpression(expression);
      if (!res.valid) {
        setCalcError(res.error || 'กรุณาตรวจสอบตัวเลขที่คำนวณ');
        triggerHaptic('error');
        return;
      }
      if (res.value < 0) {
        setCalcError('ยอดชำระต้องไม่ติดลบ');
        triggerHaptic('error');
        return;
      }
    }
    if (summary.netTotal <= 0) {
      setCalcError('กรุณาคิดเงินอย่างน้อย 1 รายการก่อนรับชำระ');
      triggerHaptic('error');
      return;
    }
    playCalcSound('operator', calcSoundEnabled);
    onSelectMethodAndPay(method, currentExprValue);
  };

  // Keyboard support for desktop/tablet/Bluetooth keypads
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        return;
      }
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendToken(e.key);
      } else if (e.key === '+') {
        e.preventDefault();
        appendToken('+');
      } else if (e.key === '-') {
        e.preventDefault();
        appendToken('-');
      } else if (e.key === '*') {
        e.preventDefault();
        appendToken('×');
      } else if (e.key === '/') {
        e.preventDefault();
        appendToken('÷');
      } else if (e.key === '.') {
        e.preventDefault();
        appendToken('.');
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter' || e.key === '=') {
        e.preventDefault();
        handleEquals();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        handleClearAC();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const hasDiscountOrVat = summary.discountAmount > 0 || vatEnabled;

  return (
    <div className="calculator-workspace-layout w-full min-h-0 flex flex-col lg:grid lg:grid-cols-12 landscape:grid landscape:grid-cols-12 gap-2 sm:gap-4 lg:gap-6">
      {/* LEFT/TOP COLUMN: Enlarged Payment Display, Quick Options, Larger Payment Triggers */}
      <div className="calculator-left-column shrink-0 lg:col-span-6 landscape:col-span-6 flex flex-col gap-2 sm:gap-3 lg:h-full lg:min-h-0 landscape:h-full landscape:min-h-0">
        {/* Primary Total Display Card */}
        <section
          aria-label="หน้าจอแสดงยอดเงิน"
          className="rounded-2xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3 sm:p-5 shadow-sm lg:flex-1 lg:min-h-0 lg:flex lg:flex-col lg:justify-between"
        >
          <div>
            {/* Compact Top Row: Prominent Label + Items trigger + Discount trigger + VAT toggle + Quick Theme */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <span className="text-base sm:text-xl lg:text-2xl leading-tight font-black tracking-tight text-emerald-700 dark:text-emerald-400 shrink-0">
                ยอดที่ต้องชำระ
              </span>
              <div className="flex items-center gap-1.5">
                {items.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowItemsList((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                  >
                    <Layers className="h-3.5 w-3.5" />
                    <span>{items.length} รายการ</span>
                  </button>
                )}

                {onToggleTheme && (
                  <button
                    type="button"
                    onClick={onToggleTheme}
                    aria-label={theme === 'dark' ? 'เปลี่ยนเป็นธีมกลางวัน' : 'เปลี่ยนเป็นธีมกลางคืน'}
                    title={theme === 'dark' ? 'ธีมกลางวัน' : 'ธีมกลางคืน'}
                    className="md:hidden landscape:hidden flex h-7 w-7 items-center justify-center rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                  >
                    {theme === 'dark' ? (
                      <Sun className="h-3.5 w-3.5 text-amber-400" />
                    ) : (
                      <Moon className="h-3.5 w-3.5 text-blue-600" />
                    )}
                  </button>
                )}
              </div>
            </div>

            {settings.marqueeEnabled && settings.marqueeText.trim() && (
              <div
                className={`sc360-marquee sc360-marquee-${settings.marqueeDirection} ${settings.marqueeLoop ? 'sc360-marquee-loop' : 'sc360-marquee-once'} ${settings.marqueeBlinkMode === 'border' ? 'sc360-marquee-border-blink' : ''}`} 
                role="status"
                aria-label="ข้อความประชาสัมพันธ์"
                style={{
                  color: settings.marqueeTextColor,
                  backgroundColor: settings.marqueeBackgroundColor,
                  fontSize: `${settings.marqueeFontSize}px`,
                  height: `${Math.max(48, Math.min(160, Math.round(settings.marqueeFontSize * 1.55 + 16)))}px`,
                  minHeight: `${Math.max(48, Math.min(160, Math.round(settings.marqueeFontSize * 1.55 + 16)))}px`,
                  paddingInline: '0.85rem',
                }}
              >
                <span style={{ animationDuration: `${Math.max(5, 125 - Math.min(120, settings.marqueeSpeed))}s` }}>
                  <span className={settings.marqueeBlinkMode === 'text' ? 'sc360-marquee-text-blink' : ''} style={{ fontSize: `${settings.marqueeFontSize}px`, lineHeight: 1.05 }}>{settings.marqueeText}</span>
                </span>
              </div>
            )}

            {/* Dominant Net Total - Enlarged for high-contrast visibility */}
            <div className="my-2 sm:my-3 flex w-full min-w-0 flex-col gap-2 rounded-2xl bg-emerald-500/8 dark:bg-emerald-500/10 border border-emerald-500/20 px-2.5 py-2.5 sm:px-5 sm:py-3">
              <div className="flex w-full min-w-0 items-center justify-between gap-2">
                <span className="text-4xl sm:text-6xl font-black text-emerald-600 dark:text-emerald-400 shrink-0">฿</span>
                <div className="min-w-0 flex-1 flex items-center justify-end overflow-hidden">
                  <span
                    className="block min-w-0 w-full text-right leading-[1.05] font-black tracking-tight tabular-nums text-slate-950 dark:text-white"
                    style={{
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'clip',
                      fontSize: `clamp(1.3rem, ${Math.min(18, 108 / Math.max(1, formatTHB(summary.netTotal).length))}vw, 6.25rem)`,
                    }}
                  >
                    {formatTHB(summary.netTotal)}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-emerald-500/15 pt-1.5 text-sm sm:text-base">
                <span className="font-bold text-slate-500 dark:text-slate-300">รับชำระเงิน</span>
                <span className="font-extrabold tabular-nums text-slate-800 dark:text-white">฿0.00</span>
              </div>
              {(settings.showDiscountControl || settings.showVatControl) && (
                <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-emerald-500/20 pt-2">
                  {settings.showDiscountControl && (
                    <button
                      type="button"
                      onClick={() => setShowOptions((v) => !v)}
                      aria-label="ตั้งค่าส่วนลด"
                      aria-pressed={showOptions}
                      className={`inline-flex min-h-[30px] items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${
                        summary.discountAmount > 0 || showOptions
                          ? 'bg-amber-500 text-white'
                          : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <Percent className="h-3.5 w-3.5" />
                      <span>{summary.discountAmount > 0 ? `ส่วนลด -฿${formatTHB(summary.discountAmount, false)}` : 'ส่วนลด'}</span>
                    </button>
                  )}
                  {settings.showVatControl && (
                    <button
                      type="button"
                      onClick={() => setVatEnabled(!vatEnabled)}
                      aria-pressed={vatEnabled}
                      className={`min-h-[30px] rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors whitespace-nowrap ${vatEnabled ? 'bg-blue-600 text-white' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'}`}
                    >
                      VAT 7% {vatEnabled ? 'เปิด' : 'ปิด'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Active expression / live input strip */}
            <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-100 dark:bg-[#0B1120] px-3 py-2 sm:py-2.5 border border-slate-200/70 dark:border-slate-800">
              <span className="text-xs sm:text-sm font-semibold text-slate-500 dark:text-slate-400 shrink-0">
                กำลังคำนวณ
              </span>
              <span className="min-w-0 flex-1 text-right font-mono text-base sm:text-2xl font-extrabold tabular-nums text-slate-900 dark:text-white whitespace-normal break-all">
                {expression || '0'}
              </span>
            </div>

            {calcError && (
              <p role="alert" className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                {calcError}
              </p>
            )}
          </div>

          {/* Compact breakdown line when discount/VAT active */}
          {hasDiscountOrVat && (
            <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] sm:text-xs tabular-nums text-slate-600 dark:text-slate-400">
              <span>ก่อนลด ฿{formatTHB(summary.subtotalBeforeDiscount)}</span>
              {summary.discountAmount > 0 && (
                <span className="text-amber-600 dark:text-amber-400 font-semibold">
                  ลด -฿{formatTHB(summary.discountAmount)}
                </span>
              )}
              {vatEnabled && (
                <span className="text-blue-600 dark:text-blue-400 font-semibold">
                  VAT +฿{formatTHB(summary.vatAmount)}
                </span>
              )}
            </div>
          )}

          {/* Desktop inline Discount / Items panels (hidden on small screens where modals are used) */}
          {showOptions && (
            <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-2">
                <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-[#0B1120] p-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setDiscountType('amount')}
                    className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      discountType === 'amount'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    ลด (บาท)
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`min-h-[34px] rounded-lg px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                      discountType === 'percent'
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    ลด (%)
                  </button>
                </div>

                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  max={discountType === 'percent' ? 100 : undefined}
                  step="any"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                  placeholder={discountType === 'percent' ? 'เช่น 10%' : 'เช่น 20 บาท'}
                  aria-label="ระบุส่วนลด"
                  className="min-h-[38px] flex-1 min-w-[120px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 py-1 text-sm font-semibold tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                />

                {discountInput && (
                  <button
                    type="button"
                    onClick={() => setDiscountInput('')}
                    className="min-h-[38px] rounded-xl px-2.5 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                  >
                    ล้าง
                  </button>
                )}
              </div>
            </div>
          )}

          {items.length > 0 && showItemsList && (
            <div className="hidden lg:block mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  รายการที่เพิ่มไว้ ({items.length})
                </span>
                <button
                  type="button"
                  onClick={onClearAll}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-600 dark:text-rose-400 hover:underline"
                >
                  <RotateCcw className="h-3 w-3" />
                  ล้างรายการ
                </button>
              </div>
              <ul className="max-h-36 overflow-y-auto custom-scrollbar space-y-1 pr-1">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 dark:bg-[#0B1120]/70 px-2.5 py-1 text-xs"
                  >
                    <div className="min-w-0 truncate text-slate-700 dark:text-slate-300">
                      <span className="font-medium">{item.label}</span>
                      {item.expression && (
                        <span className="ml-1.5 font-mono text-slate-400">({item.expression})</span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                        ฿{formatTHB(item.amount)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRemoveItem(item.id)}
                        aria-label={`ลบ ${item.label}`}
                        className="flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {/* Enlarged Finger-Friendly Payment Method Selection Cards */}
        <section aria-label="เลือกวิธีรับชำระเงิน">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            <button
              type="button"
              data-haptic="action"
              onClick={() => handleStartPayment('cash')}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] sm:min-h-[72px] rounded-2xl border-2 px-2 py-2 transition-all active:scale-[0.97] ${
                selectedMethod === 'cash'
                  ? 'bg-emerald-600 text-white border-emerald-500 shadow-md shadow-emerald-600/20'
                  : 'bg-white dark:bg-[#141C2F] text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-emerald-500/60'
              }`}
            >
              <Banknote className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
              <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap">เงินสด</span>
            </button>

            <button
              type="button"
              data-haptic="action"
              onClick={() => handleStartPayment('qr')}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] sm:min-h-[72px] rounded-2xl border-2 px-2 py-2 transition-all active:scale-[0.97] ${
                selectedMethod === 'qr'
                  ? 'bg-blue-600 text-white border-blue-500 shadow-md shadow-blue-600/20'
                  : 'bg-white dark:bg-[#141C2F] text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-blue-500/60'
              }`}
            >
              <QrCode className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
              <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap">พร้อมเพย์ QR</span>
            </button>

            <button
              type="button"
              data-haptic="action"
              onClick={() => handleStartPayment('mixed')}
              className={`flex flex-col items-center justify-center gap-1 min-h-[54px] sm:min-h-[72px] rounded-2xl border-2 px-2 py-2 transition-all active:scale-[0.97] ${
                selectedMethod === 'mixed'
                  ? 'bg-amber-500 text-slate-950 border-amber-400 shadow-md shadow-amber-500/20'
                  : 'bg-white dark:bg-[#141C2F] text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-800 hover:border-amber-500/60'
              }`}
            >
              <Wallet className="h-5 w-5 sm:h-6 sm:w-6 shrink-0" />
              <span className="text-xs sm:text-sm font-extrabold whitespace-nowrap">เงินสด + QR</span>
            </button>
          </div>
        </section>
      </div>

      {/* RIGHT/BOTTOM COLUMN: Larger Number Buttons + Smaller Operator Keys */}
      <div className="calculator-right-column flex-1 min-h-0 flex flex-col lg:col-span-6 landscape:col-span-6 lg:h-full">
        <section
          aria-label="แป้นเครื่องคิดเลข"
          className="flex-1 min-h-0 flex flex-col rounded-2xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-2 sm:p-4 shadow-sm"
        >
          <div className="shrink-0 flex items-center justify-between mb-1.5 sm:mb-2">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-800 dark:text-slate-100">
              เครื่องคิดเลข
            </h2>
            <button
              type="button"
              data-haptic="action"
              onClick={handleAddExpressionAsItem}
              className="inline-flex min-h-[32px] sm:min-h-[36px] items-center gap-1 rounded-xl bg-emerald-500/15 px-2.5 sm:px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25 active:scale-[0.97] transition-all whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
              <span>เพิ่มรายการคำนวณ</span>
            </button>
          </div>

          <div className="calculator-keypad flex-1 min-h-0 grid grid-cols-[1.22fr_1.22fr_1.22fr_0.78fr] grid-rows-[repeat(5,minmax(48px,1fr))] gap-1.5 sm:gap-2">
            {/* Row 1: Compact utility & operator keys (AC, Backspace, ÷, ×) */}
            <button
              type="button"
              data-haptic="operator"
              onClick={handleClearAC}
              className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-rose-500/12 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400 font-bold text-sm sm:text-base hover:bg-rose-500/20 active:scale-[0.96] transition-all"
            >
              AC
            </button>
            <button
              type="button"
              data-haptic="operator"
              onClick={handleBackspace}
              aria-label="ลบตัวเลขย้อนหลัง"
              className="flex h-full min-h-[54px] items-center justify-center rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-[#1E293B] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all"
            >
              <Delete className="h-4 w-4 sm:h-5 sm:w-5" />
            </button>
            <button
              type="button"
              data-haptic="operator"
              onClick={() => appendToken('÷')}
              className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-base sm:text-lg hover:bg-amber-500/25 active:scale-[0.96] transition-all"
            >
              ÷
            </button>
            <button
              type="button"
              data-haptic="operator"
              onClick={() => appendToken('×')}
              className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-base sm:text-lg hover:bg-amber-500/25 active:scale-[0.96] transition-all"
            >
              ×
            </button>

            {/* Row 2: Large 7, 8, 9 + smaller - */}
            {['7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendToken(digit)}
                className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-[#1E293B] border border-slate-200/70 dark:border-slate-700/60 text-slate-950 dark:text-white font-black text-3xl sm:text-4xl lg:text-[2.75rem] leading-none tabular-nums hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              data-haptic="operator"
              onClick={() => appendToken('-')}
              className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-base sm:text-lg hover:bg-amber-500/25 active:scale-[0.96] transition-all"
            >
              −
            </button>

            {/* Row 3: Large 4, 5, 6 + smaller + */}
            {['4', '5', '6'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendToken(digit)}
                className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-[#1E293B] border border-slate-200/70 dark:border-slate-700/60 text-slate-950 dark:text-white font-black text-3xl sm:text-4xl lg:text-[2.75rem] leading-none tabular-nums hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              data-haptic="operator"
              onClick={() => appendToken('+')}
              className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-amber-500/15 text-amber-700 dark:text-amber-300 font-bold text-base sm:text-lg hover:bg-amber-500/25 active:scale-[0.96] transition-all"
            >
              +
            </button>

            {/* Row 4: Large 1, 2, 3 + compact = (spans 2 rows) */}
            {['1', '2', '3'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => appendToken(digit)}
                className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-[#1E293B] border border-slate-200/70 dark:border-slate-700/60 text-slate-950 dark:text-white font-black text-3xl sm:text-4xl lg:text-[2.75rem] leading-none tabular-nums hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              data-haptic="operator"
              onClick={handleEquals}
              aria-label="เท่ากับ"
              className="row-span-2 h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-blue-600 text-white font-bold text-xl sm:text-2xl shadow-md shadow-blue-600/25 hover:bg-blue-500 active:scale-[0.96] transition-all"
            >
              =
            </button>

            {/* Row 5: Large 0 (col-span-2), . */}
            <button
              type="button"
              onClick={() => appendToken('0')}
              className="col-span-2 h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-[#1E293B] border border-slate-200/70 dark:border-slate-700/60 text-slate-950 dark:text-white font-black text-3xl sm:text-4xl lg:text-[2.75rem] leading-none tabular-nums hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all"
            >
              0
            </button>
            <button
              type="button"
              onClick={() => appendToken('.')}
              className="h-full min-h-[54px] rounded-xl sm:rounded-2xl bg-slate-100 dark:bg-[#1E293B] border border-slate-200/70 dark:border-slate-700/60 text-slate-950 dark:text-white font-black text-3xl sm:text-4xl lg:text-[2.75rem] leading-none hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-[0.96] transition-all"
            >
              .
            </button>
          </div>

          {/* Primary Confirm Payment CTA - Enlarged for finger ergonomics & visibility */}
          <button
            type="button"
            data-haptic="action"
            onClick={() => handleStartPayment(selectedMethod)}
            className="calculator-payment-cta mt-2 sm:mt-3 shrink-0 flex min-h-[54px] sm:min-h-[60px] w-full items-center justify-center gap-2.5 rounded-2xl bg-emerald-600 px-4 text-lg sm:text-xl font-black text-white shadow-lg shadow-emerald-600/25 hover:bg-emerald-500 active:scale-[0.98] transition-all"
          >
            <span>รับชำระเงิน</span>
            <span className="calculator-payment-amount font-mono tabular-nums text-xl sm:text-2xl">
              ฿{formatTHB(summary.netTotal)}
            </span>
          </button>
        </section>
      </div>

      {/* Mobile / Compact Sheet for Discount */}
      {showOptions && (
        <div className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-t-3xl bg-white dark:bg-[#141C2F] border-t border-slate-200 dark:border-slate-800 p-5 space-y-4 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">ตั้งค่าส่วนลด</h3>
              <button
                type="button"
                onClick={() => setShowOptions(false)}
                className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-xs font-bold"
              >
                เสร็จสิ้น
              </button>
            </div>
            <div className="grid grid-cols-2 rounded-xl bg-slate-100 dark:bg-[#0B1120] p-1">
              <button
                type="button"
                onClick={() => setDiscountType('amount')}
                className={`min-h-[42px] rounded-lg text-xs font-bold ${
                  discountType === 'amount'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                ลดเป็นบาท (฿)
              </button>
              <button
                type="button"
                onClick={() => setDiscountType('percent')}
                className={`min-h-[42px] rounded-lg text-xs font-bold ${
                  discountType === 'percent'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-500'
                }`}
              >
                ลดเป็นเปอร์เซ็นต์ (%)
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                inputMode="decimal"
                min="0"
                max={discountType === 'percent' ? 100 : undefined}
                step="any"
                value={discountInput}
                onChange={(e) => setDiscountInput(e.target.value)}
                placeholder={discountType === 'percent' ? 'เช่น 10%' : 'เช่น 20 บาท'}
                className="min-h-[48px] flex-1 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-4 text-base font-bold tabular-nums text-slate-900 dark:text-white"
              />
              {discountInput && (
                <button
                  type="button"
                  onClick={() => setDiscountInput('')}
                  className="min-h-[48px] rounded-xl bg-rose-500/15 px-4 text-xs font-bold text-rose-600 dark:text-rose-400"
                >
                  ล้าง
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Mobile / Compact Sheet for Items List */}
      {items.length > 0 && showItemsList && (
        <div className="lg:hidden fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[75vh] flex flex-col rounded-t-3xl bg-white dark:bg-[#141C2F] border-t border-slate-200 dark:border-slate-800 p-5 space-y-3 pb-safe">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                รายการที่เพิ่มไว้ ({items.length})
              </h3>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClearAll();
                    setShowItemsList(false);
                  }}
                  className="min-h-[38px] rounded-xl bg-rose-500/12 px-3 text-xs font-bold text-rose-600 dark:text-rose-400"
                >
                  ล้างทั้งหมด
                </button>
                <button
                  type="button"
                  onClick={() => setShowItemsList(false)}
                  className="min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-xs font-bold"
                >
                  ปิด
                </button>
              </div>
            </div>
            <ul className="flex-1 overflow-y-auto custom-scrollbar space-y-1.5">
              {items.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-sm"
                >
                  <div className="min-w-0 truncate text-slate-700 dark:text-slate-200">
                    <span className="font-semibold">{item.label}</span>
                    {item.expression && (
                      <span className="ml-1.5 font-mono text-xs text-slate-400">
                        ({item.expression})
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold tabular-nums">
                      ฿{formatTHB(item.amount)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.id)}
                      aria-label={`ลบ ${item.label}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:text-rose-500"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
};
