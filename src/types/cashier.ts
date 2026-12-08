export type PaymentMethod = 'cash' | 'qr' | 'mixed';

export type DiscountType = 'amount' | 'percent';

export type ThemeMode = 'dark' | 'light';

export type ActiveTab =
  | 'calculator'
  | 'history'
  | 'reports'
  | 'label_designer'
  | 'order_system'
  | 'settings';

export type PromptPayType = 'mobile' | 'national_id';

export interface BillItem {
  id: string;
  label: string;
  expression?: string;
  amount: number;
  quantity?: number;
  unitPrice?: number;
}

export interface ChangeDenomination {
  value: number;
  label: string;
  unit: 'ใบ' | 'เหรียญ';
  type: 'banknote' | 'coin';
  count: number;
}

export interface TransactionRecord {
  id: string;
  receiptNo: string;
  createdAt: string; // ISO 8601
  items: BillItem[];
  subtotalBeforeDiscount: number;
  discountType: DiscountType;
  discountValue: number;
  discountAmount: number;
  vatEnabled: boolean;
  vatAmount: number;
  netTotal: number;
  paymentMethod: PaymentMethod;
  cashReceived: number;
  qrAmount: number;
  totalReceived: number;
  changeAmount: number;
  changeBreakdown: ChangeDenomination[];
  promptPayNumber?: string;
  promptPayType?: PromptPayType;
  shopName: string;
  shopPhone?: string;
  updatedAt?: string;
}

export interface AppSettings {
  shopName: string;
  shopPhone: string;
  promptPayAccountName: string;
  promptPayType: PromptPayType;
  promptPayNumber: string;
  defaultVatEnabled: boolean;
  theme: ThemeMode;
  hapticEnabled: boolean;
  voiceEnabled: boolean;
  calcSoundEnabled: boolean;
  uiScale: 0.9 | 1 | 1.1 | 1.2;
  layoutDensity: 'compact' | 'normal' | 'spacious';
  showDiscountControl: boolean;
  showVatControl: boolean;
  marqueeEnabled: boolean;
  marqueeText: string;
  marqueeFontSize: number;
  marqueeTextColor: string;
  marqueeBackgroundColor: string;
  marqueeSpeed: number;
  marqueeDirection: 'left' | 'right' | 'up' | 'down';
  marqueeLoop: boolean;
  /** none = no blink, border = blink the frame, text = blink only the text */
  marqueeBlinkMode: 'none' | 'box' | 'border' | 'text';
  marqueeBlink: boolean;
}

export interface BackupPayload {
  app: 'SMART_CASHIER_360';
  version: 1;
  exportedAt: string;
  settings: AppSettings;
  transactions: TransactionRecord[];
}
