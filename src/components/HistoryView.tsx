import React, { useMemo, useState } from 'react';
import { Banknote, Download, FileImage, FileSpreadsheet, FileText, QrCode, Receipt, Search, Trash2, Wallet, X } from 'lucide-react';
import { PaymentMethod, TransactionRecord } from '../types/cashier';
import { calculateBillSummary, calculateChangeBreakdown, formatTHB } from '../utils/calculatorEngine';
import { exportTransactionsToCSV, exportTransactionsToJPG, exportTransactionsToPDF, exportTransactionsToPNG, exportTransactionsToXLSX, formatPaymentMethodThai, formatThaiDateTime } from '../utils/exportUtils';

interface HistoryViewProps {
  transactions: TransactionRecord[];
  onOpenReceipt: (tx: TransactionRecord) => void;
  onDeleteTransaction: (id: string) => Promise<void>;
  onUpdateTransaction: (tx: TransactionRecord) => Promise<void>;
}

export const HistoryView: React.FC<HistoryViewProps> = ({
  transactions,
  onOpenReceipt,
  onDeleteTransaction,
  onUpdateTransaction,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [methodFilter, setMethodFilter] = useState<'all' | PaymentMethod>('all');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [selectedTx, setSelectedTx] = useState<TransactionRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editMode, setEditMode] = useState(false);
  const [editSubtotal, setEditSubtotal] = useState('');
  const [editDiscount, setEditDiscount] = useState('');
  const [editVat, setEditVat] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);

  const filtered = useMemo(() => {
    return transactions.filter((tx) => {
      if (methodFilter !== 'all' && tx.paymentMethod !== methodFilter) return false;
      if (dateFilter) {
        const txDate = new Date(tx.createdAt).toLocaleDateString('en-CA');
        if (txDate !== dateFilter) return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const matchReceipt = tx.receiptNo.toLowerCase().includes(q);
        const matchTotal = tx.netTotal.toFixed(2).includes(q);
        const matchItem = tx.items.some((i) => i.label.toLowerCase().includes(q));
        if (!matchReceipt && !matchTotal && !matchItem) return false;
      }
      return true;
    });
  }, [transactions, methodFilter, dateFilter, searchQuery]);

  const handleExport = async (
    format: 'xlsx' | 'csv' | 'pdf' | 'png' | 'jpg',
    records: TransactionRecord[] = filtered,
    labelOverride?: string
  ) => {
    if (records.length === 0) return;
    try {
      const label = labelOverride || (dateFilter ? `วันที่ ${dateFilter}` : methodFilter === 'all' ? 'รายการที่กรองไว้' : `ช่องทาง ${formatPaymentMethodThai(methodFilter)}`);
      if (format === 'xlsx') exportTransactionsToXLSX(records);
      if (format === 'csv') exportTransactionsToCSV(records);
      if (format === 'pdf') await exportTransactionsToPDF(records, label);
      if (format === 'png') await exportTransactionsToPNG(records, label);
      if (format === 'jpg') await exportTransactionsToJPG(records, label);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : 'ส่งออกไฟล์ไม่สำเร็จ กรุณาลองอีกครั้ง');
    }
  };

  const methodIcon = (method: PaymentMethod) => {
    if (method === 'cash') return <Banknote className="h-4 w-4 text-emerald-500" />;
    if (method === 'qr') return <QrCode className="h-4 w-4 text-blue-500" />;
    return <Wallet className="h-4 w-4 text-amber-500" />;
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">ประวัติการคิดเงิน</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            ทั้งหมด {transactions.length} รายการ · แสดง {filtered.length} รายการ (กดดูรายละเอียดและส่งออกไฟล์ได้)
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3.5 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาเลขใบเสร็จ หรือยอดเงิน..."
              className="min-h-[44px] w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] pl-10 pr-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
          <div className="flex gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="กรองตามวันที่"
              className="min-h-[44px] flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B1120] px-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
            {dateFilter && (
              <button
                type="button"
                onClick={() => setDateFilter('')}
                className="min-h-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 px-3 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                ทุกวัน
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-4 gap-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1120] p-1">
          {[
            { id: 'all', label: 'ทั้งหมด' },
            { id: 'cash', label: 'เงินสด' },
            { id: 'qr', label: 'QR' },
            { id: 'mixed', label: 'ผสม' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMethodFilter(tab.id as 'all' | PaymentMethod)}
              className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors whitespace-nowrap ${
                methodFilter === tab.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">ส่งออกประวัติที่แสดง ({filtered.length})</span>
          <span className="text-[10px] text-slate-500">บันทึกเป็นไฟล์ในอุปกรณ์</span>
        </div>
        <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
          {([
            { id: 'xlsx', label: 'Excel', icon: FileSpreadsheet },
            { id: 'csv', label: 'CSV', icon: Download },
            { id: 'pdf', label: 'PDF', icon: FileText },
            { id: 'png', label: 'PNG', icon: FileImage },
            { id: 'jpg', label: 'JPG', icon: FileImage },
          ] as const).map((item) => {
            const Icon = item.icon;
            return (
              <button key={item.id} type="button" disabled={filtered.length === 0}
                onClick={() => void handleExport(item.id)}
                className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 px-2 text-xs font-bold text-slate-700 dark:text-slate-100 disabled:opacity-40">
                <Icon className="h-3.5 w-3.5" />{item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Transactions List */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-10 text-center">
          <Receipt className="mx-auto h-10 w-10 text-slate-400 mb-3" />
          <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
            ยังไม่มีประวัติการคิดเงินที่ตรงกับเงื่อนไข
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            เมื่อบันทึกการรับชำระเงิน รายการจะแสดงที่นี่โดยอัตโนมัติ
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
          {filtered.map((tx) => (
            <button
              key={tx.id}
              type="button"
              onClick={() => setSelectedTx(tx)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 dark:bg-[#0B1120]">
                  {methodIcon(tx.paymentMethod)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                    <span className="font-mono">#{tx.receiptNo}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                      {formatPaymentMethodThai(tx.paymentMethod)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {formatThaiDateTime(tx.createdAt)}
                    {tx.items.length > 0 ? ` · ${tx.items.length} รายการ` : ''}
                  </div>
                </div>
              </div>

              <div className="text-right shrink-0">
                <div className="text-base font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  ฿{formatTHB(tx.netTotal)}
                </div>
                {tx.changeAmount > 0 && (
                  <div className="text-[11px] font-medium tabular-nums text-blue-600 dark:text-blue-400">
                    ทอน ฿{formatTHB(tx.changeAmount)}
                  </div>
                )}
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Detail Modal */}
      {selectedTx && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="รายละเอียดรายการ"
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm px-0 pt-safe pb-safe sm:p-4"
        >
          <div className="w-full sm:max-w-md max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain rounded-t-3xl sm:rounded-3xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xl space-y-4" style={{ maxHeight: "calc(100dvh - env(safe-area-inset-top, 0px) - env(safe-area-inset-bottom, 0px) - 8px)" }}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  รายละเอียด #{selectedTx.receiptNo}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {formatThaiDateTime(selectedTx.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedTx(null);
                  setConfirmDeleteId(null);
                }}
                aria-label="ปิดรายละเอียด"
                className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <section aria-label="ส่งออกรายการนี้" className="rounded-2xl border border-emerald-500/20 bg-emerald-500/5 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">ดาวน์โหลดรายการนี้</span>
                <span className="text-[10px] text-slate-500">เฉพาะใบเสร็จ #{selectedTx.receiptNo}</span>
              </div>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                {([
                  { id: 'xlsx', label: 'Excel', icon: FileSpreadsheet },
                  { id: 'csv', label: 'CSV', icon: Download },
                  { id: 'pdf', label: 'PDF', icon: FileText },
                  { id: 'png', label: 'PNG', icon: FileImage },
                  { id: 'jpg', label: 'JPG', icon: FileImage },
                ] as const).map((item) => {
                  const Icon = item.icon;
                  return (
                    <button key={item.id} type="button"
                      onClick={() => void handleExport(item.id, [selectedTx], `ใบเสร็จ ${selectedTx.receiptNo}`)}
                      className="flex min-h-[42px] items-center justify-center gap-1 rounded-xl bg-white dark:bg-slate-800 px-2 text-xs font-bold text-slate-700 dark:text-slate-100 border border-slate-200 dark:border-slate-700">
                      <Icon className="h-3.5 w-3.5" />{item.label}
                    </button>
                  );
                })}
              </div>
            </section>

            {editMode && (
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
                <p className="text-xs font-bold text-slate-800 dark:text-slate-100">แก้ไขยอดรายการย้อนหลัง #{selectedTx.receiptNo}</p>
                <label className="block space-y-1 text-xs font-semibold"><span>ยอดก่อนส่วนลด (บาท)</span><input type="number" min="0" step="0.01" value={editSubtotal} onChange={(e) => setEditSubtotal(e.target.value)} className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-base" /></label>
                <label className="block space-y-1 text-xs font-semibold"><span>ส่วนลด ({selectedTx.discountType === 'percent' ? '%' : 'บาท'})</span><input type="number" min="0" step="0.01" value={editDiscount} onChange={(e) => setEditDiscount(e.target.value)} className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-slate-700 bg-transparent px-3 text-base" /></label>
                <label className="flex items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={editVat} onChange={(e) => setEditVat(e.target.checked)} />คิด VAT 7%</label>
                <p className="text-[11px] text-slate-500">ระบบจะคำนวณส่วนลด VAT ยอดสุทธิ และเงินทอนใหม่ โดยเก็บเลขที่ใบเสร็จเดิม</p>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={savingEdit} onClick={() => setEditMode(false)} className="min-h-[42px] rounded-lg bg-slate-200 dark:bg-slate-700 text-xs font-bold">ยกเลิก</button>
                  <button type="button" disabled={savingEdit} onClick={async () => {
                    const subtotal = Number(editSubtotal);
                    const discount = Number(editDiscount);
                    if (!Number.isFinite(subtotal) || subtotal < 0 || !Number.isFinite(discount) || discount < 0) {
                      window.alert('กรุณาตรวจสอบยอดเงินและส่วนลด');
                      return;
                    }
                    const summary = calculateBillSummary(subtotal, selectedTx.discountType, discount, editVat);
                    const nextTx: TransactionRecord = {
                      ...selectedTx,
                      subtotalBeforeDiscount: summary.subtotalBeforeDiscount,
                      discountValue: discount,
                      discountAmount: summary.discountAmount,
                      vatEnabled: editVat,
                      vatAmount: summary.vatAmount,
                      netTotal: summary.netTotal,
                      changeAmount: Math.max(0, Math.round((selectedTx.totalReceived - summary.netTotal) * 100) / 100),
                      changeBreakdown: calculateChangeBreakdown(Math.max(0, selectedTx.totalReceived - summary.netTotal)),
                      updatedAt: new Date().toISOString(),
                    };
                    if (!window.confirm('ยืนยันบันทึกการแก้ไขรายการนี้หรือไม่?')) return;
                    setSavingEdit(true);
                    try {
                      await onUpdateTransaction(nextTx);
                      setSelectedTx(nextTx);
                      setEditMode(false);
                    } finally { setSavingEdit(false); }
                  }} className="min-h-[42px] rounded-lg bg-emerald-600 text-white text-xs font-bold">{savingEdit ? 'กำลังบันทึก…' : 'ยืนยันบันทึก'}</button>
                </div>
              </div>
            )}

            <div className="rounded-2xl bg-slate-50 dark:bg-[#0B1120] border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-sm tabular-nums">
              {selectedTx.items.length > 0 && (
                <div className="pb-2 border-b border-slate-200 dark:border-slate-800 space-y-1">
                  <div className="text-xs font-bold text-slate-500 dark:text-slate-400">รายการคำนวณ</div>
                  {selectedTx.items.map((it) => (
                    <div key={it.id} className="flex justify-between text-xs">
                      <span className="text-slate-700 dark:text-slate-300">
                        {it.label} {it.expression ? `(${it.expression})` : ''}
                      </span>
                      <span className="font-mono font-semibold">฿{formatTHB(it.amount)}</span>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>ยอดก่อนส่วนลด</span>
                <span>฿{formatTHB(selectedTx.subtotalBeforeDiscount)}</span>
              </div>
              <div className="flex justify-between text-xs text-amber-600 dark:text-amber-400">
                <span>ส่วนลด</span>
                <span>-฿{formatTHB(selectedTx.discountAmount)}</span>
              </div>
              <div className="flex justify-between text-xs text-blue-600 dark:text-blue-400">
                <span>VAT 7%</span>
                <span>{selectedTx.vatEnabled ? `฿${formatTHB(selectedTx.vatAmount)}` : 'ปิด (฿0.00)'}</span>
              </div>
              <div className="flex justify-between text-base font-extrabold pt-1 border-t border-slate-200 dark:border-slate-800">
                <span>ยอดสุทธิ</span>
                <span className="text-emerald-600 dark:text-emerald-400">
                  ฿{formatTHB(selectedTx.netTotal)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400 pt-1">
                <span>ช่องทางชำระ</span>
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {formatPaymentMethodThai(selectedTx.paymentMethod)}
                </span>
              </div>
              <div className="flex justify-between text-xs text-slate-600 dark:text-slate-400">
                <span>จำนวนเงินที่รับรวม</span>
                <span>฿{formatTHB(selectedTx.totalReceived)}</span>
              </div>
              <div className="flex justify-between text-xs text-blue-600 dark:text-blue-400 font-semibold">
                <span>เงินทอน</span>
                <span>฿{formatTHB(selectedTx.changeAmount)}</span>
              </div>
            </div>

            {confirmDeleteId === selectedTx.id ? (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 p-3 space-y-2.5">
                <p className="text-xs font-bold text-rose-600 dark:text-rose-400">
                  ยืนยันลบประวัติรายการ #{selectedTx.receiptNo} หรือไม่?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="min-h-[42px] rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                  >
                    ยกเลิก
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await onDeleteTransaction(selectedTx.id);
                      setSelectedTx(null);
                      setConfirmDeleteId(null);
                    }}
                    className="min-h-[42px] rounded-xl bg-rose-600 text-white text-xs font-bold"
                  >
                    ยืนยันลบ
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setEditSubtotal(String(selectedTx.subtotalBeforeDiscount));
                    setEditDiscount(String(selectedTx.discountValue));
                    setEditVat(selectedTx.vatEnabled);
                    setEditMode((v) => !v);
                  }}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-blue-500/30 px-3 text-xs font-bold text-blue-600 dark:text-blue-400 hover:bg-blue-500/10"
                >
                  แก้ไขยอด
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(selectedTx.id)}
                  className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 px-4 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
                >
                  <Trash2 className="h-4 w-4" />
                  <span>ลบ</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const target = selectedTx;
                    setSelectedTx(null);
                    onOpenReceipt(target);
                  }}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-500"
                >
                  <Receipt className="h-4 w-4" />
                  <span>ดู / พิมพ์ใบเสร็จ</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
