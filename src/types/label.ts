export type LabelElementType = 'text' | 'barcode' | 'qrcode' | 'rect' | 'line' | 'image';

export type BarcodeSymbology = 'QR' | 'EAN13' | 'EAN8' | 'CODE128' | 'CODE39' | 'UPCA';

export type LabelTemplateCategory =
  | 'product'
  | 'price'
  | 'promotion'
  | 'discount'
  | 'mfg_date'
  | 'exp_date'
  | 'food'
  | 'ingredient'
  | 'shelf'
  | 'barcode'
  | 'qrcode'
  | 'custom';

export interface LabelPaperPreset {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
}

export interface LabelProductInfo {
  productName: string;
  price: string;
  specialPrice: string;
  sku: string;
  barcode: string;
  qrValue: string;
  mfgDate: string;
  expDate: string;
  openDate: string;
  note: string;
  manufacturer: string;
}

export type ProductFieldKey = keyof LabelProductInfo;

export interface LabelElement {
  id: string;
  type: LabelElementType;
  xMm: number;
  yMm: number;
  widthMm: number;
  heightMm: number;
  rotation: number;
  text?: string;
  fontSizePt?: number;
  fontFamily?: string;
  fontWeight?: 'normal' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textAlign?: 'left' | 'center' | 'right';
  lineHeight?: number;
  color?: string;
  backgroundColor?: string;
  borderColor?: string;
  borderWidthMm?: number;
  lineWidthMm?: number;
  barcodeFormat?: Exclude<BarcodeSymbology, 'QR'>;
  barcodeValue?: string;
  qrValue?: string;
  imageDataUrl?: string;
  productFieldKey?: ProductFieldKey;
  roleTag?: 'logo' | 'price' | 'product_name' | 'date';
}

export interface LabelDesign {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  elements: LabelElement[];
  productInfo: LabelProductInfo;
  createdAt: string;
  updatedAt: string;
}

export interface LabelTemplate {
  id: string;
  name: string;
  category: LabelTemplateCategory;
  isBuiltIn: boolean;
  widthMm: number;
  heightMm: number;
  elements: LabelElement[];
  productInfo: LabelProductInfo;
  updatedAt: string;
}

export interface LabelProductRecord {
  id: string;
  productInfo: LabelProductInfo;
  source: 'manual' | 'pos';
  updatedAt: string;
}

export interface LabelPrintHistoryItem {
  id: string;
  designId: string;
  designName: string;
  widthMm: number;
  heightMm: number;
  copies: number;
  outputType: 'bluetooth' | 'png' | 'jpg' | 'pdf';
  printedAt: string;
  snapshot: LabelDesign;
}

export type PrinterProtocol = 'tspl' | 'escpos' | 'cpcl';

export interface BluetoothPrinterSettings {
  protocol: PrinterProtocol;
  darkness: number; // 1 - 15
  speed: number; // 1 - 5
  paperWidthMm: number;
  paperHeightMm: number;
  lastDeviceName?: string;
}
