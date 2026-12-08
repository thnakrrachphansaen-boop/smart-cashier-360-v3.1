import React, { useMemo, useState } from 'react';
import {
  Calendar,
  Check,
  ChevronRight,
  Edit3,
  Plus,
  ShieldCheck,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { AppSettings, BillItem, DiscountType, PaymentMethod, TransactionRecord } from '../types/cashier';
import {
  calculateBillSummary,
  calculateChangeBreakdown,
  formatTHB,
  roundMoney,
} from '../utils/calculatorEngine';
import { formatPaymentMethodThai, formatThaiDateTime } from '../utils/exportUtils';
import { formatPromptPayDisplay } from '../utils/promptPay';

interface ReportsViewProps {
  transactions: TransactionRecord[];
  settings: AppSettings;
  onUpdateTransaction: (updated: TransactionRecord) => Promise<void>;
  onDeleteTransaction: (id: string) => Promise<void>;
}

type DatePreset = 'today' | '7days' | 'month' | 'custom' | 'all';

interface EditableItemDraft {
  id: string;
  label: string;
  quantity: number;
  unitPrice: number;
}

export const ReportsView: React.FC<ReportsViewProps> = ({
  transactions,
  settings,
  onUpdateTransaction,
  onDeleteTransaction,
}) => {
  const [preset, setPreset] = useState<DatePreset>('today');
  const [customDate, setCustomDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [showAllRows, setShowAllRows] = useState<boolean>(false);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  // BUG 09: Report detail + permission-guarded edit/delete
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [managerAuthorized, setManagerAuthorized] = useState<boolean>(false);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [confirmDelete, setConfirmDelete] = useState<boolean>(false);
  const [editItems, setEditItems] = useState<EditableItemDraft[]>([]);
  const [editDiscountType, setEditDiscountType] = useState<DiscountType>('amount');
  const [editDiscountValue, setEditDiscountValue] = useState<string>('0');
  const [editVatEnabled, setEditVatEnabled] = useState<boolean>(false);
  const [editMethod, setEditMethod] = useState<PaymentMethod>('cash');
  const [editCashReceived, setEditCashReceived] = useState<string>('0');
  const [actionMsg, setActionMsg] = useState<string>('');

  const todayStr = new Date().toLocaleDateString('en-CA');

  const filteredTransactions = useMemo(() => {
    const now = new Date();
    return transactions.filter((tx) => {
      const d = new Date(tx.createdAt);
      const dStr = d.toLocaleDateString('en-CA');
      if (preset === 'today') return dStr === todayStr;
      if (preset === 'custom') return dStr === customDate;
      if (preset === '7days') {
        const diff = (now.getTime() - d.getTime()) / (1000 * 60 * 60 * 24);
        return diff <= 7 && diff >= -1;
      }
      if (preset === 'month') {
        return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
      }
      return true;
    });
  }, [transactions, preset, customDate, todayStr]);

  const metrics = useMemo(() => {
    let subtotalBeforeDiscountTotal = 0;
    let totalRevenue = 0;
    let cashTotal = 0;
    let qrTotal = 0;
    let mixedTotal = 0;
    let discountTotal = 0;
    let vatTotal = 0;

    for (const tx of filteredTransactions) {
      subtotalBeforeDiscountTotal += tx.subtotalBeforeDiscount;
      totalRevenue += tx.netTotal;
      discountTotal += tx.discountAmount;
      vatTotal += tx.vatAmount;
      if (tx.paymentMethod === 'cash') cashTotal += tx.netTotal;
      else if (tx.paymentMethod === 'qr') qrTotal += tx.netTotal;
      else mixedTotal += tx.netTotal;
    }

    const count = filteredTransactions.length;
    return {
      subtotalBeforeDiscountTotal: roundMoney(subtotalBeforeDiscountTotal),
      totalRevenue: roundMoney(totalRevenue),
      count,
      averagePerBill: count > 0 ? roundMoney(totalRevenue / count) : 0,
      cashTotal: roundMoney(cashTotal),
      qrTotal: roundMoney(qrTotal),
      mixedTotal: roundMoney(mixedTotal),
      discountTotal: roundMoney(discountTotal),
      vatTotal: roundMoney(vatTotal),
    };
  }, [filteredTransactions]);

  const dailyRowsAll = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        label: string;
        count: number;
        cashTotal: number;
        qrTotal: number;
        mixedTotal: number;
        total: number;
      }
    >();
    for (const tx of filteredTransactions) {
      const d = new Date(tx.createdAt);
      const key = d.toLocaleDateString('en-CA');
      const label = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short' }).format(d);
      const existing = map.get(key) || {
        key,
        label,
        count: 0,
        cashTotal: 0,
        qrTotal: 0,
        mixedTotal: 0,
        total: 0,
      };
      existing.total = roundMoney(existing.total + tx.netTotal);
      existing.count += 1;
      if (tx.paymentMethod === 'cash') existing.cashTotal = roundMoney(existing.cashTotal + tx.netTotal);
      else if (tx.paymentMethod === 'qr') existing.qrTotal = roundMoney(existing.qrTotal + tx.netTotal);
      else existing.mixedTotal = roundMoney(existing.mixedTotal + tx.netTotal);
      map.set(key, existing);
    }
    return Array.from(map.values()).sort((a, b) => a.key.localeCompare(b.key));
  }, [filteredTransactions]);

  const dailySeries = useMemo(() => dailyRowsAll.slice(-14), [dailyRowsAll]);
  const maxDaily = useMemo(
    () => Math.max(1, ...dailySeries.map((d) => d.total)),
    [dailySeries]
  );

  const donutSegments = useMemo(() => {
    const sum = metrics.cashTotal + metrics.qrTotal + metrics.mixedTotal;
    if (sum <= 0) return [];
    const items = [
      { key: 'cash', label: 'เงินสด', value: metrics.cashTotal, color: '#10B981' },
      { key: 'qr', label: 'QR PromptPay', value: metrics.qrTotal, color: '#2563EB' },
      { key: 'mixed', label: 'เงินสด + QR', value: metrics.mixedTotal, color: '#F59E0B' },
    ].filter((i) => i.value > 0);

    const r = 42;
    const circumference = 2 * Math.PI * r;
    let offset = 0;

    return items.map((item) => {
      const pct = item.value / sum;
      const dash = pct * circumference;
      const seg = {
        ...item,
        pct: Math.round(pct * 100),
        dasharray: `${dash} ${circumference - dash}`,
        dashoffset: -offset,
      };
      offset += dash;
      return seg;
    });
  }, [metrics]);

  const periodLabel = useMemo(() => {
    if (preset === 'today') return 'วันนี้';
    if (preset === '7days') return '7 วันล่าสุด';
    if (preset === 'month') return 'เดือนนี้';
    if (preset === 'custom') return `วันที่ ${customDate}`;
    return 'ทั้งหมด';
  }, [preset, customDate]);

  const referenceCode = useMemo(() => {
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    return `RPT-${stamp}-${String(metrics.count).padStart(3, '0')}`;
  }, [metrics.count]);

  const notifyAction = (msg: string) => {
    setActionMsg(msg);
    setTimeout(() => setActionMsg(''), 3000);
  };

  const openDayTransactions = (dayKey: string) => setSelectedDayKey(dayKey);

  const selectedDay = dailyRowsAll.find((day) => day.key === selectedDayKey) || null;
  const selectedDayTransactions = selectedDayKey
    ? filteredTransactions
        .filter((tx) => new Date(tx.createdAt).toLocaleDateString('en-CA') === selectedDayKey)
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    : [];

  const openTransactionDetail = (tx: TransactionRecord) => {
    setSelectedTx(tx);
    setIsEditing(false);
    setConfirmDelete(false);
    const itemsSource =
      tx.items.length > 0
        ? tx.items
        : [{ id: '1', label: 'รายการคิดเงิน', amount: tx.subtotalBeforeDiscount, quantity: 1, unitPrice: tx.subtotalBeforeDiscount }];
    setEditItems(
      itemsSource.map((it) => {
        const qty = it.quantity && it.quantity > 0 ? it.quantity : 1;
        const unit = it.unitPrice ?? roundMoney(it.amount / qty);
        return {
          id: it.id,
          label: it.label,
          quantity: qty,
          unitPrice: unit,
        };
      })
    );
    setEditDiscountType(tx.discountType);
    setEditDiscountValue(String(tx.discountValue || 0));
    setEditVatEnabled(tx.vatEnabled);
    setEditMethod(tx.paymentMethod);
    setEditCashReceived(String(tx.cashReceived || tx.netTotal));
  };

  const editPreviewSummary = useMemo(() => {
    const subtotal = roundMoney(
      editItems.reduce((sum, it) => sum + roundMoney(Math.max(0, it.quantity) * Math.max(0, it.unitPrice)), 0)
    );
    const discVal = Math.max(0, parseFloat(editDiscountValue) || 0);
    return calculateBillSummary(subtotal, editDiscountType, discVal, editVatEnabled);
  }, [editItems, editDiscountType, editDiscountValue, editVatEnabled]);

  const handleSaveEdit = async () => {
    if (!selectedTx || !managerAuthorized) return;
    if (editItems.length === 0) return;

    const normalizedItems: BillItem[] = editItems.map((it, idx) => {
      const qty = Math.max(1, Number(it.quantity) || 1);
      const unit = Math.max(0, roundMoney(Number(it.unitPrice) || 0));
      const amount = roundMoney(qty * unit);
      return {
        id: it.id || `item-${idx + 1}`,
        label: it.label.trim() || `รายการที่ ${idx + 1}`,
        quantity: qty,
        unitPrice: unit,
        amount,
      };
    });

    const net = editPreviewSummary.netTotal;
    const cashInput = Math.max(0, roundMoney(parseFloat(editCashReceived) || 0));

    let cashReceived = 0;
    let qrAmount = 0;
    let totalReceived = 0;
    let changeAmount = 0;

    if (editMethod === 'cash') {
      cashReceived = Math.max(net, cashInput);
      totalReceived = cashReceived;
      changeAmount = roundMoney(cashReceived - net);
    } else if (editMethod === 'qr') {
      qrAmount = net;
      totalReceived = net;
      changeAmount = 0;
    } else {
      cashReceived = cashInput;
      qrAmount = Math.max(0, roundMoney(net - cashReceived));
      totalReceived = roundMoney(cashReceived + qrAmount);
      changeAmount = cashReceived > net ? roundMoney(cashReceived - net) : 0;
    }

    const updatedRecord: TransactionRecord = {
      ...selectedTx,
      items: normalizedItems,
      subtotalBeforeDiscount: editPreviewSummary.subtotalBeforeDiscount,
      discountType: editDiscountType,
      discountValue: Math.max(0, parseFloat(editDiscountValue) || 0),
      discountAmount: editPreviewSummary.discountAmount,
      vatEnabled: editVatEnabled,
      vatAmount: editPreviewSummary.vatAmount,
      netTotal: net,
      paymentMethod: editMethod,
      cashReceived,
      qrAmount,
      totalReceived,
      changeAmount,
      changeBreakdown: calculateChangeBreakdown(changeAmount),
      updatedAt: new Date().toISOString(),
    };

    await onUpdateTransaction(updatedRecord);
    setSelectedTx(updatedRecord);
    setIsEditing(false);
    notifyAction(`บันทึกการแก้ไขรายการ #${updatedRecord.receiptNo} แล้ว`);
  };

  const visibleTxRows = showAllRows ? filteredTransactions : filteredTransactions.slice(0, 20);

  return (
    <div className="space-y-4">
      {/* Header (BUG 10: Export moved centrally to SettingsView) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">รายงานสรุปยอด</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ช่วงข้อมูล: {periodLabel} · {metrics.count} รายการ · อ้างอิง {referenceCode}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setManagerAuthorized((v) => !v)}
          className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors self-start sm:self-auto ${
            managerAuthorized
              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              : 'bg-white dark:bg-[#141C2F] border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
          }`}
        >
          <ShieldCheck className="h-4 w-4 shrink-0" />
          <span>{managerAuthorized ? 'สิทธิ์แก้ไข/ลบ: เปิดอยู่' : 'เปิดสิทธิ์แก้ไข/ลบรายการ'}</span>
        </button>
      </div>

      {actionMsg && (
        <div
          role="status"
          className="rounded-xl bg-emerald-500/12 border border-emerald-500/30 px-4 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300"
        >
          {actionMsg}
        </div>
      )}

      {/* Date Filter Selector */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3 space-y-2.5">
        <div className="grid grid-cols-5 gap-1.5">
          {[
            { id: 'today', label: 'วันนี้' },
            { id: '7days', label: '7 วัน' },
            { id: 'month', label: 'เดือนนี้' },
            { id: 'custom', label: 'เลือกวัน' },
            { id: 'all', label: 'ทั้งหมด' },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setPreset(btn.id as DatePreset)}
              className={`min-h-[40px] rounded-xl text-xs font-bold transition-colors whitespace-nowrap ${
                preset === btn.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-[#0B1120] text-slate-600 dark:text-slate-300'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        {preset === 'custom' && (
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-slate-400" />
            <input
              type="date"
              value={customDate}
              onChange={(e) => setCustomDate(e.target.value)}
              aria-label="เลือกวันที่ต้องการดูรายงาน"
              className="min-h-[42px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-white"
            />
          </div>
        )}
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="col-span-2 lg:col-span-1 rounded-2xl bg-emerald-600 p-4 text-white">
          <div className="text-xs font-medium text-emerald-100">ยอดรับเงินรวม ({periodLabel})</div>
          <div className="mt-1 text-2xl sm:text-3xl font-extrabold font-mono tabular-nums">
            ฿{formatTHB(metrics.totalRevenue)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">จำนวนครั้ง / เฉลี่ยต่อบิล</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            {metrics.count} <span className="text-xs font-semibold text-slate-500">ครั้ง</span>
            <span className="block text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
              เฉลี่ย ฿{formatTHB(metrics.averagePerBill)}
            </span>
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดรับเงินสด</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
            ฿{formatTHB(metrics.cashTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดรับผ่าน QR</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-blue-600 dark:text-blue-400">
            ฿{formatTHB(metrics.qrTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ชำระแบบผสม</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            ฿{formatTHB(metrics.mixedTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดก่อนส่วนลด</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            ฿{formatTHB(metrics.subtotalBeforeDiscountTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอดส่วนลดรวม</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-amber-600 dark:text-amber-400">
            ฿{formatTHB(metrics.discountTotal)}
          </div>
        </div>

        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">ยอด VAT 7% รวม</div>
          <div className="mt-1 text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
            ฿{formatTHB(metrics.vatTotal)}
          </div>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-emerald-500" />
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">กราฟรายรับรายวัน</h2>
            </div>
            {hoveredDay && (
              <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">
                {hoveredDay}
              </span>
            )}
          </div>

          {dailySeries.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              ยังไม่มีข้อมูลรายรับในช่วงวันที่นี้
            </div>
          ) : (
            <div className="flex items-end gap-2 h-48 pt-6">
              {dailySeries.map((day) => {
                const heightPct = Math.max(8, Math.round((day.total / maxDaily) * 100));
                return (
                  <button
                    key={day.key}
                    type="button"
                    onClick={() => {
                      setHoveredDay(`${day.label}: ฿${formatTHB(day.total)} (${day.count} ครั้ง)`);
                      openDayTransactions(day.key);
                    }}
                    onMouseEnter={() =>
                      setHoveredDay(`${day.label}: ฿${formatTHB(day.total)} (${day.count} ครั้ง)`)
                    }
                    className="group flex-1 flex flex-col items-center justify-end h-full min-w-0 focus:outline-none"
                  >
                    <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mb-1 truncate w-full text-center">
                      {day.total >= 1000 ? `${(day.total / 1000).toFixed(1)}k` : Math.round(day.total)}
                    </span>
                    <div
                      style={{ height: `${heightPct}%` }}
                      className="w-full max-w-[36px] rounded-t-lg bg-emerald-500 group-hover:bg-emerald-400 transition-colors"
                    />
                    <span className="mt-1.5 text-[10px] font-medium text-slate-500 dark:text-slate-400 truncate w-full text-center">
                      {day.label}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-4">
            สัดส่วนช่องทางการชำระเงิน
          </h2>

          {donutSegments.length === 0 ? (
            <div className="flex h-48 items-center justify-center text-xs text-slate-500 dark:text-slate-400">
              ยังไม่มีข้อมูลสัดส่วนการชำระเงิน
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row items-center gap-5">
              <div className="relative h-36 w-36 shrink-0">
                <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke="currentColor"
                    className="text-slate-100 dark:text-slate-800"
                    strokeWidth="12"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.key}
                      cx="50"
                      cy="50"
                      r="42"
                      fill="none"
                      stroke={seg.color}
                      strokeWidth="12"
                      strokeDasharray={seg.dasharray}
                      strokeDashoffset={seg.dashoffset}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">รวม</span>
                  <span className="text-xs font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                    ฿{formatTHB(metrics.totalRevenue, false)}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2.5 text-xs">
                {donutSegments.map((seg) => (
                  <div key={seg.key} className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="h-3 w-3 rounded-sm shrink-0"
                        style={{ backgroundColor: seg.color }}
                      />
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {seg.label}
                      </span>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <span className="font-bold text-slate-900 dark:text-white">
                        ฿{formatTHB(seg.value, false)}
                      </span>
                      <span className="ml-1.5 text-slate-500">({seg.pct}%)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Reference Metadata & Daily Breakdown Table */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-4 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">ข้อมูลอ้างอิงรายงาน</h2>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-500 dark:text-slate-400">เลขที่อ้างอิง</span>
              <span className="font-mono font-bold text-slate-900 dark:text-white">{referenceCode}</span>
            </div>
            <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-500 dark:text-slate-400">ชื่อร้านค้า</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {settings.shopName || 'ร้านค้าของฉัน'}
              </span>
            </div>
            {settings.shopPhone && (
              <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
                <span className="text-slate-500 dark:text-slate-400">เบอร์ร้าน</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {settings.shopPhone}
                </span>
              </div>
            )}
            <div className="flex justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-1.5">
              <span className="text-slate-500 dark:text-slate-400">พร้อมเพย์อ้างอิง</span>
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {settings.promptPayNumber ? formatPromptPayDisplay(settings.promptPayNumber) : 'ไม่ได้ระบุ'}
              </span>
            </div>
            <div className="flex justify-between gap-2">
              <span className="text-slate-500 dark:text-slate-400">ช่วงข้อมูล</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400">{periodLabel}</span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-8 rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3">
            ตารางสรุปรายวันแยกตามช่องทางชำระเงิน
          </h2>
          {dailyRowsAll.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center">
              ยังไม่มีรายการคิดเงินในช่วงวันที่ที่เลือก
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left tabular-nums">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-3 font-semibold">วันที่</th>
                    <th className="py-2 px-2 text-right font-semibold">บิล</th>
                    <th className="py-2 px-2 text-right font-semibold">เงินสด</th>
                    <th className="py-2 px-2 text-right font-semibold">QR</th>
                    <th className="py-2 px-2 text-right font-semibold">ผสม</th>
                    <th className="py-2 pl-3 text-right font-semibold">ยอดสุทธิ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {[...dailyRowsAll].reverse().map((row) => (
                    <tr
                      key={row.key}
                      onClick={() => openDayTransactions(row.key)}
                      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') openDayTransactions(row.key); }}
                      tabIndex={0}
                      role="button"
                      aria-label={`ดูรายการบิลวันที่ ${row.label}`}
                      className="cursor-pointer hover:bg-emerald-50 dark:hover:bg-emerald-900/20 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-emerald-500"
                    >
                      <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {row.label}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        {row.count}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        ฿{formatTHB(row.cashTotal, false)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        ฿{formatTHB(row.qrTotal, false)}
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600 dark:text-slate-300 font-mono">
                        ฿{formatTHB(row.mixedTotal, false)}
                      </td>
                      <td className="py-2 pl-3 text-right font-bold text-emerald-600 dark:text-emerald-400 font-mono whitespace-nowrap">
                        ฿{formatTHB(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Clickable Report Transaction Details List (BUG 09) */}
      {filteredTransactions.length > 0 && (
        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                รายการใบเสร็จในรายงาน (แตะเพื่อดูรายละเอียด)
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                แสดง {visibleTxRows.length} จาก {filteredTransactions.length} รายการ
              </p>
            </div>
            {filteredTransactions.length > 20 && (
              <button
                type="button"
                onClick={() => setShowAllRows((v) => !v)}
                className="rounded-lg bg-slate-100 dark:bg-slate-800 px-3 py-1.5 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {showAllRows ? 'ย่อรายการ' : `ดูทั้งหมด (${filteredTransactions.length})`}
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
            {visibleTxRows.map((tx) => (
              <button
                key={tx.id}
                type="button"
                onClick={() => openTransactionDetail(tx)}
                className="flex w-full items-center justify-between gap-3 py-3 px-2 rounded-xl text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                    <span className="font-mono">#{tx.receiptNo}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      {formatPaymentMethodThai(tx.paymentMethod)}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {formatThaiDateTime(tx.createdAt)} ·{' '}
                    {tx.items.length > 0
                      ? tx.items.map((it) => `${it.label}${it.quantity && it.quantity > 1 ? ` x${it.quantity}` : ''}`).join(', ')
                      : 'รายการคิดเงิน'}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-sm font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                    ฿{formatTHB(tx.netTotal)}
                  </span>
                  <ChevronRight className="h-4 w-4 text-slate-400" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Daily Report Drill-down Modal */}
      {selectedDay && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`รายการบิลวันที่ ${selectedDay.label}`}
          className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
        >
          <div className="w-full sm:max-w-xl max-h-[92dvh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">รายการบิลวันที่ {selectedDay.label}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">{selectedDay.key} · {selectedDay.count} บิล · รวม ฿{formatTHB(selectedDay.total)}</p>
              </div>
              <button type="button" onClick={() => setSelectedDayKey(null)} aria-label="ปิดรายการรายวัน" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-emerald-500/10 p-3"><div className="text-slate-500 dark:text-slate-400">เงินสด</div><div className="mt-1 font-mono font-bold text-emerald-600">฿{formatTHB(selectedDay.cashTotal)}</div></div>
              <div className="rounded-xl bg-blue-500/10 p-3"><div className="text-slate-500 dark:text-slate-400">QR</div><div className="mt-1 font-mono font-bold text-blue-600">฿{formatTHB(selectedDay.qrTotal)}</div></div>
              <div className="rounded-xl bg-amber-500/10 p-3"><div className="text-slate-500 dark:text-slate-400">ผสม</div><div className="mt-1 font-mono font-bold text-amber-600">฿{formatTHB(selectedDay.mixedTotal)}</div></div>
            </div>
            {selectedDayTransactions.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">ไม่พบรายการบิลในวันนี้</p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedDayTransactions.map((tx) => (
                  <button key={tx.id} type="button" onClick={() => { setSelectedDayKey(null); openTransactionDetail(tx); }} className="flex w-full items-center justify-between gap-3 rounded-xl px-2 py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <div className="min-w-0"><div className="text-sm font-bold text-slate-900 dark:text-white">บิล #{tx.receiptNo}</div><div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">{formatThaiDateTime(tx.createdAt)} · {formatPaymentMethodThai(tx.paymentMethod)}</div></div>
                    <div className="flex shrink-0 items-center gap-2"><span className="font-mono text-sm font-extrabold text-emerald-600 dark:text-emerald-400">฿{formatTHB(tx.netTotal)}</span><ChevronRight className="h-4 w-4 text-slate-400" /></div>
                  </button>
                ))}
              </div>
            )}
            <p className="text-center text-[11px] text-slate-500 dark:text-slate-400">แตะบิลเพื่อดูรายละเอียดสินค้าและการชำระเงิน</p>
          </div>
        </div>
      )}

      {/* Report Transaction Detail & Edit Modal (BUG 09) */}
      {selectedTx && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="รายละเอียดรายการในรายงาน"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm sm:p-4"
        >
          <div className="w-full sm:max-w-lg max-h-[92dvh] overflow-y-auto custom-scrollbar rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 pb-safe">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  รายละเอียด #{selectedTx.receiptNo}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatThaiDateTime(selectedTx.createdAt)}
                  {selectedTx.updatedAt ? ` (แก้ไขล่าสุด ${formatThaiDateTime(selectedTx.updatedAt)})` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedTx(null);
                  setIsEditing(false);
                  setConfirmDelete(false);
                }}
                aria-label="ปิดรายละเอียด"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!isEditing ? (
              <>
                <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
                  <div className="text-xs font-bold text-slate-600 dark:text-slate-300">
                    รายการสินค้า / บริการ
                  </div>
                  <div className="divide-y divide-slate-200/70 dark:divide-slate-800">
                    {(selectedTx.items.length > 0
                      ? selectedTx.items
                      : [
                          {
                            id: '1',
                            label: 'รายการคิดเงิน',
                            amount: selectedTx.subtotalBeforeDiscount,
                            quantity: 1,
                            unitPrice: selectedTx.subtotalBeforeDiscount,
                          },
                        ]
                    ).map((it) => {
                      const qty = it.quantity && it.quantity > 0 ? it.quantity : 1;
                      const unit = it.unitPrice ?? roundMoney(it.amount / qty);
                      return (
                        <div key={it.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {it.label}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                              จำนวน {qty} × ฿{formatTHB(unit)}
                            </div>
                          </div>
                          <div className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                            ฿{formatTHB(it.amount)}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-xs tabular-nums">
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>ยอดก่อนส่วนลด</span>
                      <span>฿{formatTHB(selectedTx.subtotalBeforeDiscount)}</span>
                    </div>
                    <div className="flex justify-between text-amber-600 dark:text-amber-400">
                      <span>ส่วนลด</span>
                      <span>-฿{formatTHB(selectedTx.discountAmount)}</span>
                    </div>
                    <div className="flex justify-between text-blue-600 dark:text-blue-400">
                      <span>VAT 7%</span>
                      <span>{selectedTx.vatEnabled ? `฿${formatTHB(selectedTx.vatAmount)}` : 'ปิด (฿0.00)'}</span>
                    </div>
                    <div className="flex justify-between text-base font-extrabold pt-1 border-t border-slate-200 dark:border-slate-800">
                      <span>ยอดสุทธิ</span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        ฿{formatTHB(selectedTx.netTotal)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400 pt-1">
                      <span>ช่องทางชำระ</span>
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {formatPaymentMethodThai(selectedTx.paymentMethod)}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-600 dark:text-slate-400">
                      <span>รับเงินรวม / เงินทอน</span>
                      <span>
                        ฿{formatTHB(selectedTx.totalReceived)} / ฿{formatTHB(selectedTx.changeAmount)}
                      </span>
                    </div>
                  </div>
                </div>

                {!managerAuthorized ? (
                  <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-3 flex items-center justify-between gap-2">
                    <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
                      ต้องเปิดสิทธิ์ผู้ดูแลก่อนแก้ไขหรือลบรายการ
                    </span>
                    <button
                      type="button"
                      onClick={() => setManagerAuthorized(true)}
                      className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-bold text-slate-950 shrink-0"
                    >
                      เปิดสิทธิ์
                    </button>
                  </div>
                ) : confirmDelete ? (
                  <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-2.5">
                    <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                      ยืนยันลบรายการ #{selectedTx.receiptNo} ออกจากรายงานและประวัติ?
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(false)}
                        className="min-h-[42px] rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                      >
                        ยกเลิก
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const targetId = selectedTx.id;
                          await onDeleteTransaction(targetId);
                          setSelectedTx(null);
                          setConfirmDelete(false);
                          notifyAction('ลบรายการออกจากรายงานแล้ว');
                        }}
                        className="min-h-[42px] rounded-xl bg-rose-600 text-white text-xs font-bold"
                      >
                        ยืนยันลบ
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(true)}
                      className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/35 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                    >
                      <Trash2 className="h-4 w-4" />
                      <span>ลบรายการ</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsEditing(true)}
                      className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-xs font-bold text-white hover:bg-blue-500"
                    >
                      <Edit3 className="h-4 w-4" />
                      <span>แก้ไขรายการ</span>
                    </button>
                  </div>
                )}
              </>
            ) : (
              /* Edit Form */
              <div className="space-y-3">
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      แก้ไขรายการสินค้า (ชื่อ, จำนวน, ราคา)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setEditItems((prev) => [
                          ...prev,
                          {
                            id: `item-${Date.now()}`,
                            label: `รายการที่ ${prev.length + 1}`,
                            quantity: 1,
                            unitPrice: 0,
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>เพิ่ม</span>
                    </button>
                  </div>

                  {editItems.map((it, idx) => (
                    <div
                      key={it.id}
                      className="rounded-xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-2.5 space-y-2"
                    >
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={it.label}
                          onChange={(e) =>
                            setEditItems((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, label: e.target.value } : row))
                            )
                          }
                          placeholder="ชื่อสินค้า"
                          className="min-h-[38px] flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2F] px-2.5 text-xs font-semibold"
                        />
                        {editItems.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditItems((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="ลบรายการนี้"
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-500/10"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-xs">
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">จำนวน</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            value={it.quantity}
                            onChange={(e) =>
                              setEditItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, quantity: Math.max(1, Number(e.target.value) || 1) } : row
                                )
                              )
                            }
                            className="min-h-[36px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2F] px-2 font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">ราคา/หน่วย</label>
                          <input
                            type="number"
                            min="0"
                            step="any"
                            value={it.unitPrice}
                            onChange={(e) =>
                              setEditItems((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, unitPrice: Math.max(0, Number(e.target.value) || 0) } : row
                                )
                              )
                            }
                            className="min-h-[36px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141C2F] px-2 font-mono font-bold"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-slate-500 mb-0.5">รวม</label>
                          <div className="min-h-[36px] flex items-center justify-end rounded-lg bg-slate-100 dark:bg-slate-800 px-2 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            ฿{formatTHB(roundMoney(it.quantity * it.unitPrice))}
                          </div>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Discount, VAT & Method */}
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">ส่วนลด</label>
                    <div className="flex gap-1">
                      <select
                        value={editDiscountType}
                        onChange={(e) => setEditDiscountType(e.target.value as DiscountType)}
                        className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 text-xs font-bold"
                      >
                        <option value="amount">฿</option>
                        <option value="percent">%</option>
                      </select>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        value={editDiscountValue}
                        onChange={(e) => setEditDiscountValue(e.target.value)}
                        className="min-h-[38px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 font-mono font-bold"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">ช่องทางชำระ</label>
                    <select
                      value={editMethod}
                      onChange={(e) => setEditMethod(e.target.value as PaymentMethod)}
                      className="min-h-[38px] w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-2 text-xs font-bold"
                    >
                      <option value="cash">เงินสด</option>
                      <option value="qr">QR พร้อมเพย์</option>
                      <option value="mixed">เงินสด + QR</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0B1120] px-3 py-2 text-xs">
                  <span className="font-semibold">VAT 7%</span>
                  <button
                    type="button"
                    onClick={() => setEditVatEnabled((v) => !v)}
                    className={`rounded-lg px-3 py-1 font-bold ${
                      editVatEnabled ? 'bg-blue-600 text-white' : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  >
                    {editVatEnabled ? 'เปิด' : 'ปิด'}
                  </button>
                </div>

                {(editMethod === 'cash' || editMethod === 'mixed') && (
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-500 mb-1">
                      เงินสดที่รับ (บาท)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={editCashReceived}
                      onChange={(e) => setEditCashReceived(e.target.value)}
                      className="min-h-[40px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B1120] px-3 font-mono font-bold text-sm"
                    />
                  </div>
                )}

                <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 flex items-center justify-between text-sm font-extrabold">
                  <span>ยอดสุทธิใหม่</span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    ฿{formatTHB(editPreviewSummary.netTotal)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setIsEditing(false)}
                    className="min-h-[46px] rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSaveEdit()}
                    className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-500"
                  >
                    <Check className="h-4 w-4" />
                    <span>บันทึกการแก้ไข</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
