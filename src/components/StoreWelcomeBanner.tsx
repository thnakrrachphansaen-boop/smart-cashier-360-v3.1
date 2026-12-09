import React from 'react';
import { CheckCircle2, PlayCircle, Sparkles } from 'lucide-react';

/**
 * Brand header for the cashier workspace.
 * Uses a convenience-store inspired palette while keeping SMART CASHIER 360
 * as the app's own identity (not an official 7-Eleven interface).
 */
export const StoreWelcomeBanner: React.FC = () => (
  <section
    aria-label="หน้าต้อนรับ SMART CASHIER 360"
    className="relative mb-2 sm:mb-3 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm dark:border-emerald-900/60 dark:bg-[#10251d]"
  >
    <div className="h-1.5 bg-gradient-to-r from-orange-400 via-red-500 to-emerald-600" />
    <div className="flex min-h-[92px] items-center justify-between gap-3 px-3 py-3 sm:min-h-[112px] sm:px-5">
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">
          <Sparkles className="h-3.5 w-3.5" />
          SMART CASHIER 360
        </div>
        <h1 className="text-xl font-black leading-tight text-slate-900 dark:text-white sm:text-2xl">
          ยินดีต้อนรับ
        </h1>
        <p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
          สะดวก ง่าย จ่ายได้ทุกช่องทาง
        </p>
        <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          พร้อมให้บริการ
        </div>
      </div>
      <div className="flex h-[76px] w-[104px] shrink-0 items-center justify-center rounded-xl border border-dashed border-emerald-300 bg-gradient-to-br from-emerald-50 via-white to-orange-50 dark:border-emerald-800 dark:from-emerald-950 dark:via-[#10251d] dark:to-orange-950/30 sm:h-[88px] sm:w-[132px]">
        <div className="flex flex-col items-center gap-1 text-emerald-700 dark:text-emerald-300">
          <PlayCircle className="h-7 w-7" />
          <span className="text-[9px] font-bold">วิดีโอ / มาสคอต</span>
        </div>
      </div>
    </div>
    <div className="flex h-1">
      <div className="w-1/3 bg-orange-400" />
      <div className="w-1/3 bg-red-500" />
      <div className="w-1/3 bg-emerald-600" />
    </div>
  </section>
);
