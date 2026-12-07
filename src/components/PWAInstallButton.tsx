import React, { useState } from 'react';
import { Download, Smartphone, WifiOff, X, Share } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ variant?: 'compact' | 'full' }> = ({
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    if (variant === 'full') {
      return (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700 dark:text-emerald-300">
          ติดตั้งแอป SMART CASHIER 360 บนอุปกรณ์นี้แล้ว (โหมดแอปเต็มหน้าจอ)
        </div>
      );
    }
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className={
          variant === 'full'
            ? 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-3 text-sm font-semibold text-white hover:bg-emerald-500 active:scale-[0.98] transition-all whitespace-nowrap'
            : 'flex min-h-[40px] items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 active:scale-[0.98] transition-all whitespace-nowrap shrink-0'
        }
      >
        <Download className="h-4 w-4 shrink-0" />
        <span>ติดตั้งแอป</span>
      </button>
    );
  }

  if (isIOS || variant === 'full') {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowGuide(true)}
          className={
            variant === 'full'
              ? 'flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 px-4 py-3 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors whitespace-nowrap'
              : 'flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0'
          }
        >
          <Smartphone className="h-4 w-4 shrink-0" />
          <span>วิธีติดตั้งบนมือถือ</span>
        </button>

        {showGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  ติดตั้ง SMART CASHIER 360
                </h3>
                <button
                  type="button"
                  onClick={() => setShowGuide(false)}
                  aria-label="ปิดหน้าต่าง"
                  className="flex h-10 w-10 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              {isIOS ? (
                <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <span className="font-bold text-emerald-500">1.</span>
                    <span>
                      แตะปุ่ม <Share className="inline h-4 w-4 mx-0.5" /> <strong>แชร์</strong> ที่แถบด้านล่างของ Safari
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-bold text-emerald-500">2.</span>
                    <span>
                      เลื่อนลงแล้วเลือก <strong>เพิ่มไปยังหน้าจอโฮม (Add to Home Screen)</strong>
                    </span>
                  </li>
                </ol>
              ) : (
                <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                  <li className="flex items-start gap-2">
                    <span className="font-bold text-emerald-500">1.</span>
                    <span>
                      เปิดเมนูจุดสามจุด <strong>(⋮)</strong> มุมขวาบนของ Google Chrome Android
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-bold text-emerald-500">2.</span>
                    <span>
                      เลือก <strong>เพิ่มลงในหน้าจอหลัก</strong> หรือ <strong>ติดตั้งแอป</strong> เพื่อใช้งานแบบออฟไลน์และเต็มหน้าจอ
                    </span>
                  </li>
                </ol>
              )}
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="mt-5 min-h-[44px] w-full rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-sm font-semibold hover:opacity-90 transition-opacity"
              >
                เข้าใจแล้ว
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineBanner: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      className="flex items-center justify-center gap-2 bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" />
      <span>โหมดออฟไลน์ — คิดเงิน สร้าง QR และบันทึกข้อมูลในเครื่องได้ตามปกติ</span>
    </div>
  );
};
