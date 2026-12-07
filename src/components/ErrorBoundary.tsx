import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';

interface State {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      errorMessage: error?.message || 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('SMART CASHIER 360 ErrorBoundary caught:', error, info);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#F4F6FA] dark:bg-[#0B1120] p-6 text-slate-900 dark:text-slate-100">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-[#141C2F] border border-slate-200 dark:border-slate-800 p-6 shadow-xl text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
              <AlertTriangle className="h-7 w-7" />
            </div>
            <h1 className="text-xl font-bold mb-2">พบข้อขัดข้องชั่วคราว</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-5">
              ข้อมูลประวัติการคิดเงินของคุณยังถูกเก็บรักษาไว้ในเครื่องอย่างปลอดภัย ({this.state.errorMessage})
            </p>
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 px-5 py-3 text-sm font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              เปิดแอปใหม่อีกครั้ง
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
