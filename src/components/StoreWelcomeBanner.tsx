import React from 'react';
import { CheckCircle2, QrCode, Smartphone, Sparkles } from 'lucide-react';

interface StoreWelcomeBannerProps {
  shopName?: string;
}

/**
 * Convenience-store inspired welcome header for SMART CASHIER 360.
 * Keeps the existing cashier workflows and uses an original brand treatment.
 */
export const StoreWelcomeBanner: React.FC<StoreWelcomeBannerProps> = ({
  shopName = 'ร้านค้าของฉัน',
}) => (
  <section
    aria-label="หน้าต้อนรับ SMART CASHIER 360"
    className="retail-welcome relative mb-2 sm:mb-3 overflow-hidden rounded-[22px] border border-emerald-200 bg-white shadow-sm dark:border-emerald-900/60 dark:bg-[#10251d]"
  >
    <div className="retail-brand-stripe h-2" />
    <div className="flex min-h-[100px] items-center justify-between gap-3 px-4 py-3 sm:min-h-[118px] sm:px-5">
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.16em] text-emerald-700 dark:text-emerald-300">
          <Sparkles className="h-3.5 w-3.5" />
          SMART CASHIER 360
        </div>
        <h1 className="truncate text-xl font-black leading-tight text-slate-900 dark:text-white sm:text-2xl">
          {shopName || 'ร้านค้าของฉัน'}
        </h1>
        <p className="mt-1 text-xs font-semibold text-slate-600 dark:text-slate-300 sm:text-sm">
          ระบบคิดเงินและรับชำระผ่าน QR พร้อมเพย์
        </p>
        <div className="mt-2 inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3" />
          พร้อมให้บริการ
        </div>
      </div>
      <div className="retail-mascot relative flex h-[82px] w-[92px] shrink-0 items-center justify-center sm:h-[96px] sm:w-[112px]" aria-label="มาสคอตแนะนำการสแกนจ่าย">
        <div className="retail-mascot-orbit absolute inset-1 rounded-[28px]" />
        <div className="relative flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[#FFF4E6] dark:bg-[#24382d]">
          <div className="relative mt-2 flex h-11 w-9 items-center justify-center rounded-t-[18px] rounded-b-xl bg-[#16834A] shadow-sm">
            <span className="absolute -top-5 h-7 w-7 rounded-full border-[3px] border-white bg-[#F2C49A] dark:border-[#d7e5d9]" />
            <div className="absolute right-[-13px] top-1 flex h-8 w-5 rotate-[-8deg] items-center justify-center rounded-md border-2 border-slate-700 bg-white shadow">
              <QrCode className="h-4 w-4 text-slate-900" />
            </div>
            <Smartphone className="absolute -bottom-1 -right-4 h-4 w-4 text-[#E65A36]" />
          </div>
        </div>
      </div>
    </div>
    <div className="flex h-1.5">
      <div className="w-1/3 bg-[#F2A900]" />
      <div className="w-1/3 bg-[#E53935]" />
      <div className="w-1/3 bg-[#16834A]" />
    </div>
  </section>
);
