export type GrabOrderType = 'GF' | 'GM';

export type GrabPrefixMode = 'GF' | 'GM' | 'CUSTOM';

export type GrabPaymentMethod =
  | 'เงินสด'
  | 'GrabPay'
  | 'ชำระเงินผ่าน QR'
  | 'โอนจ่าย'
  | 'อื่นๆ'
  | 'ไม่ระบุ';

export type GrabPrintStatus = 'pending' | 'printed';

export type GrabLabelOrientation = 'portrait' | 'landscape';
export type GrabLabelFontSize = 'small' | 'medium' | 'large';
export type GrabLabelMargin = 'narrow' | 'standard' | 'wide';
export type GrabPreviewMode = 'real' | 'sample' | 'test';
export type GrabDocumentStyle = 'bag_tag' | 'ticket';

export interface GrabThermalPaperPreset {
  id: string;
  label: string;
  subLabel: string;
  widthMm: number;
  heightMm: number;
  dots: number;
  mode: 'continuous' | 'label';
  isCustom?: boolean;
}

export interface GrabLabelFormatConfig {
  orientation: GrabLabelOrientation;
  paperPresetId: string;
  fontSize: GrabLabelFontSize;
  margin: GrabLabelMargin;
  documentStyle: GrabDocumentStyle;
}

export interface GrabOrderItem {
  id: string;
  name: string;
  quantity: number;
  options?: string;
  note?: string;
  unitPrice?: number;
  totalPrice?: number;
}

export interface GrabOrderRecord {
  id: string;
  orderType: GrabOrderType;
  prefixMode?: GrabPrefixMode;
  customPrefix?: string;
  orderNumber: string;
  shopName: string;
  customerName?: string;
  paymentMethod?: GrabPaymentMethod;
  driverArrivalTime?: string;
  printStatus?: GrabPrintStatus;
  items: GrabOrderItem[];
  totalQuantity?: number;
  subtotal?: number;
  discount?: number;
  netTotal?: number;
  notes?: string;
  orderDateTime: string;
  source: 'manual' | 'ocr' | 'clipboard';
  ocrRawText?: string;
  ocrConfidenceNote?: string;
  createdAt: string;
  updatedAt: string;
}

export type BatchPrintStatus = 'pending' | 'printing' | 'printed' | 'error';

export interface GrabBatchQueueItem {
  id: string;
  orderId: string;
  orderSnapshot: GrabOrderRecord;
  copies: number;
  status: BatchPrintStatus;
  errorMessage?: string;
}

export interface OrderReceiptRecord {
  id: string;
  receiptNumber: string;
  orderId: string;
  orderType: GrabOrderType;
  orderNumber: string;
  shopName: string;
  customerName?: string;
  paymentMethod?: GrabPaymentMethod;
  items: GrabOrderItem[];
  subtotal?: number;
  discount?: number;
  netTotal?: number;
  notes?: string;
  orderDateTime: string;
  paperWidthMm: number;
  fontScale: number;
  darknessLevel: 'light' | 'normal' | 'dark' | 'extra_dark';
  missingFields: string[];
  createdAt: string;
}
