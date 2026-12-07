import {
  LabelElement,
  LabelPaperPreset,
  LabelProductInfo,
  LabelTemplate,
  LabelTemplateCategory,
} from '../types/label';

export const LABEL_PAPER_PRESETS: LabelPaperPreset[] = [
  { id: '30x20', name: '30 × 20 มม.', widthMm: 30, heightMm: 20 },
  { id: '40x30', name: '40 × 30 มม.', widthMm: 40, heightMm: 30 },
  { id: '50x30', name: '50 × 30 มม.', widthMm: 50, heightMm: 30 },
  { id: '60x40', name: '60 × 40 มม.', widthMm: 60, heightMm: 40 },
  { id: '50x50', name: '50 × 50 มม.', widthMm: 50, heightMm: 50 },
  { id: '80x50', name: '80 × 50 มม.', widthMm: 80, heightMm: 50 },
];

export const EMPTY_PRODUCT_INFO: LabelProductInfo = {
  productName: 'กาแฟคั่วบดอาราบิก้า',
  price: '120',
  specialPrice: '99',
  sku: 'SC-001',
  barcode: '8850123456788',
  qrValue: 'https://smartcashier360.local/item/SC-001',
  mfgDate: '07/12/2569',
  expDate: '07/06/2570',
  openDate: '07/12/2569',
  note: 'เก็บในที่แห้งและเย็น',
  manufacturer: 'ร้านค้า SMART CASHIER 360',
};

export const TEMPLATE_CATEGORY_LABELS: Record<LabelTemplateCategory, string> = {
  product: 'ป้ายสินค้า',
  price: 'ป้ายราคา',
  promotion: 'ป้ายโปรโมชั่น',
  discount: 'ป้ายลดราคา',
  mfg_date: 'ป้ายวันผลิต',
  exp_date: 'ป้ายวันหมดอายุ',
  food: 'ป้ายอาหาร',
  ingredient: 'ป้ายวัตถุดิบ',
  shelf: 'ป้ายชั้นวาง',
  barcode: 'ป้าย Barcode',
  qrcode: 'ป้าย QR Code',
  custom: 'ป้ายกำหนดเอง',
};

export function resolveLabelElementDisplayText(
  el: LabelElement,
  product: LabelProductInfo
): string {
  if (!el.productFieldKey) return el.text || '';
  const raw = product[el.productFieldKey] || '';
  if (el.productFieldKey === 'price') return raw ? `฿${raw}` : el.text || '';
  if (el.productFieldKey === 'specialPrice') return raw ? `พิเศษ ฿${raw}` : el.text || '';
  if (el.productFieldKey === 'sku') return raw ? `SKU: ${raw}` : el.text || '';
  if (el.productFieldKey === 'mfgDate') return raw ? `ผลิต: ${raw}` : el.text || '';
  if (el.productFieldKey === 'expDate') return raw ? `หมดอายุ: ${raw}` : el.text || '';
  if (el.productFieldKey === 'openDate') return raw ? `เปิดใช้: ${raw}` : el.text || '';
  return raw || el.text || '';
}

const nowIso = '2026-12-07T00:00:00.000Z';

export const BUILT_IN_LABEL_TEMPLATES: LabelTemplate[] = [
  {
    id: 'tpl-product',
    name: 'ป้ายสินค้ามาตรฐาน',
    category: 'product',
    isBuiltIn: true,
    widthMm: 50,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 48, heightMm: 28, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.4 },
      { id: 'e2', type: 'text', xMm: 3, yMm: 2.5, widthMm: 44, heightMm: 6, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 11, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e3', type: 'text', xMm: 3, yMm: 9, widthMm: 24, heightMm: 4.5, rotation: 0, text: 'SKU: SC-001', productFieldKey: 'sku', fontSizePt: 7, textAlign: 'left', color: '#334155' },
      { id: 'e4', type: 'text', xMm: 27, yMm: 8.5, widthMm: 20, heightMm: 6, rotation: 0, text: '฿120', productFieldKey: 'price', roleTag: 'price', fontSizePt: 12, fontWeight: 'bold', textAlign: 'right', color: '#0F172A' },
      { id: 'e5', type: 'barcode', xMm: 5, yMm: 15.5, widthMm: 40, heightMm: 12, rotation: 0, barcodeFormat: 'EAN13', barcodeValue: '8850123456788', productFieldKey: 'barcode', color: '#000000' },
    ],
  },
  {
    id: 'tpl-price',
    name: 'ป้ายราคาเด่นชัด',
    category: 'price',
    isBuiltIn: true,
    widthMm: 40,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 38, heightMm: 28, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.5 },
      { id: 'e2', type: 'text', xMm: 2.5, yMm: 2.5, widthMm: 35, heightMm: 6.5, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 10, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e3', type: 'line', xMm: 3, yMm: 10, widthMm: 34, heightMm: 0.5, rotation: 0, lineWidthMm: 0.4, color: '#0F172A' },
      { id: 'e4', type: 'text', xMm: 3, yMm: 12, widthMm: 34, heightMm: 11, rotation: 0, text: '฿120', productFieldKey: 'price', roleTag: 'price', fontSizePt: 20, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 3, yMm: 24, widthMm: 34, heightMm: 4, rotation: 0, text: 'SKU: SC-001', productFieldKey: 'sku', fontSizePt: 7, textAlign: 'center', color: '#475569' },
    ],
  },
  {
    id: 'tpl-discount',
    name: 'ป้ายลดราคา',
    category: 'discount',
    isBuiltIn: true,
    widthMm: 50,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 48, heightMm: 7.5, rotation: 0, backgroundColor: '#0F172A', borderColor: '#0F172A', borderWidthMm: 0.3 },
      { id: 'e2', type: 'text', xMm: 2, yMm: 2, widthMm: 46, heightMm: 5.5, rotation: 0, text: 'ลดราคาพิเศษ · SALE', fontSizePt: 10, fontWeight: 'bold', textAlign: 'center', color: '#FFFFFF' },
      { id: 'e3', type: 'text', xMm: 3, yMm: 10, widthMm: 44, heightMm: 5.5, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 10, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e4', type: 'text', xMm: 3, yMm: 16, widthMm: 18, heightMm: 5, rotation: 0, text: 'ปกติ ฿120', fontSizePt: 8, textAlign: 'left', color: '#475569' },
      { id: 'e5', type: 'text', xMm: 20, yMm: 15.5, widthMm: 27, heightMm: 9, rotation: 0, text: 'พิเศษ ฿99', productFieldKey: 'specialPrice', roleTag: 'price', fontSizePt: 14, fontWeight: 'bold', textAlign: 'right', color: '#0F172A' },
      { id: 'e6', type: 'text', xMm: 3, yMm: 24.5, widthMm: 44, heightMm: 4, rotation: 0, text: 'เก็บในที่แห้งและเย็น', productFieldKey: 'note', fontSizePt: 7, textAlign: 'center', color: '#475569' },
    ],
  },
  {
    id: 'tpl-promotion',
    name: 'ป้ายโปรโมชั่น',
    category: 'promotion',
    isBuiltIn: true,
    widthMm: 60,
    heightMm: 40,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1.5, yMm: 1.5, widthMm: 57, heightMm: 37, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.6 },
      { id: 'e2', type: 'rect', xMm: 1.5, yMm: 1.5, widthMm: 57, heightMm: 9, rotation: 0, backgroundColor: '#0F172A', borderColor: '#0F172A', borderWidthMm: 0.3 },
      { id: 'e3', type: 'text', xMm: 3, yMm: 3, widthMm: 54, heightMm: 6, rotation: 0, text: 'โปรโมชั่นสุดคุ้ม', fontSizePt: 12, fontWeight: 'bold', textAlign: 'center', color: '#FFFFFF' },
      { id: 'e4', type: 'text', xMm: 4, yMm: 12, widthMm: 52, heightMm: 7, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 12, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 4, yMm: 20, widthMm: 52, heightMm: 10, rotation: 0, text: 'พิเศษ ฿99', productFieldKey: 'specialPrice', roleTag: 'price', fontSizePt: 17, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e6', type: 'text', xMm: 4, yMm: 31.5, widthMm: 52, heightMm: 5, rotation: 0, text: 'เก็บในที่แห้งและเย็น', productFieldKey: 'note', fontSizePt: 8, textAlign: 'center', color: '#334155' },
    ],
  },
  {
    id: 'tpl-mfg-date',
    name: 'ป้ายวันผลิต (MFG)',
    category: 'mfg_date',
    isBuiltIn: true,
    widthMm: 40,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 38, heightMm: 28, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.4 },
      { id: 'e2', type: 'rect', xMm: 1, yMm: 1, widthMm: 38, heightMm: 6.5, rotation: 0, backgroundColor: '#0F172A', borderColor: '#0F172A', borderWidthMm: 0.3 },
      { id: 'e3', type: 'text', xMm: 2, yMm: 2, widthMm: 36, heightMm: 4.5, rotation: 0, text: 'วันที่ผลิต · MFG DATE', fontSizePt: 8, fontWeight: 'bold', textAlign: 'center', color: '#FFFFFF' },
      { id: 'e4', type: 'text', xMm: 2.5, yMm: 9, widthMm: 35, heightMm: 6, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 9.5, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 3, yMm: 16, widthMm: 34, heightMm: 6, rotation: 0, text: 'ผลิต: 07/12/2569', productFieldKey: 'mfgDate', roleTag: 'date', fontSizePt: 10, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e6', type: 'text', xMm: 3, yMm: 22.5, widthMm: 34, heightMm: 4.5, rotation: 0, text: 'ร้านค้า SMART CASHIER 360', productFieldKey: 'manufacturer', fontSizePt: 7, textAlign: 'center', color: '#475569' },
    ],
  },
  {
    id: 'tpl-expiry',
    name: 'ป้ายวันหมดอายุ (EXP)',
    category: 'exp_date',
    isBuiltIn: true,
    widthMm: 40,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 38, heightMm: 28, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.4 },
      { id: 'e2', type: 'text', xMm: 2.5, yMm: 2, widthMm: 35, heightMm: 6, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 9, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e3', type: 'line', xMm: 2.5, yMm: 8.5, widthMm: 35, heightMm: 0.4, rotation: 0, lineWidthMm: 0.3, color: '#0F172A' },
      { id: 'e4', type: 'text', xMm: 3, yMm: 10, widthMm: 34, heightMm: 5, rotation: 0, text: 'ผลิต: 07/12/2569', productFieldKey: 'mfgDate', roleTag: 'date', fontSizePt: 8, textAlign: 'left', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 3, yMm: 15.5, widthMm: 34, heightMm: 5.5, rotation: 0, text: 'หมดอายุ: 07/06/2570', productFieldKey: 'expDate', roleTag: 'date', fontSizePt: 9.5, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e6', type: 'text', xMm: 3, yMm: 22, widthMm: 34, heightMm: 5, rotation: 0, text: 'เปิดใช้: 07/12/2569', productFieldKey: 'openDate', roleTag: 'date', fontSizePt: 8, textAlign: 'left', color: '#334155' },
    ],
  },
  {
    id: 'tpl-food',
    name: 'ป้ายอาหารและเครื่องดื่ม',
    category: 'food',
    isBuiltIn: true,
    widthMm: 50,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 48, heightMm: 28, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.4 },
      { id: 'e2', type: 'text', xMm: 3, yMm: 2.5, widthMm: 44, heightMm: 6, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', fontSizePt: 11, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e3', type: 'text', xMm: 3, yMm: 9, widthMm: 44, heightMm: 4.5, rotation: 0, text: 'ร้านค้า SMART CASHIER 360', productFieldKey: 'manufacturer', fontSizePt: 7.5, textAlign: 'left', color: '#334155' },
      { id: 'e4', type: 'text', xMm: 3, yMm: 14.5, widthMm: 24, heightMm: 4.5, rotation: 0, text: 'ผลิต: 07/12/2569', productFieldKey: 'mfgDate', fontSizePt: 7.5, textAlign: 'left', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 3, yMm: 19.5, widthMm: 26, heightMm: 4.5, rotation: 0, text: 'หมดอายุ: 07/06/2570', productFieldKey: 'expDate', fontSizePt: 7.5, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e6', type: 'text', xMm: 30, yMm: 15, widthMm: 17, heightMm: 7, rotation: 0, text: '฿120', productFieldKey: 'price', fontSizePt: 12, fontWeight: 'bold', textAlign: 'right', color: '#0F172A' },
      { id: 'e7', type: 'text', xMm: 3, yMm: 24.5, widthMm: 44, heightMm: 4, rotation: 0, text: 'เก็บในที่แห้งและเย็น', productFieldKey: 'note', fontSizePt: 7, textAlign: 'left', color: '#475569' },
    ],
  },
  {
    id: 'tpl-ingredient',
    name: 'ป้ายวัตถุดิบในครัว',
    category: 'ingredient',
    isBuiltIn: true,
    widthMm: 50,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 48, heightMm: 6.5, rotation: 0, backgroundColor: '#0F172A', borderColor: '#0F172A', borderWidthMm: 0.3 },
      { id: 'e2', type: 'text', xMm: 2.5, yMm: 2, widthMm: 45, heightMm: 4.5, rotation: 0, text: 'ป้ายวัตถุดิบ · INGREDIENT', fontSizePt: 8.5, fontWeight: 'bold', textAlign: 'center', color: '#FFFFFF' },
      { id: 'e3', type: 'text', xMm: 2.5, yMm: 9, widthMm: 45, heightMm: 6, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', fontSizePt: 10.5, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e4', type: 'text', xMm: 2.5, yMm: 15.5, widthMm: 22, heightMm: 4.5, rotation: 0, text: 'เปิดใช้: 07/12/2569', productFieldKey: 'openDate', fontSizePt: 7.5, textAlign: 'left', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 25, yMm: 15.5, widthMm: 23, heightMm: 4.5, rotation: 0, text: 'หมดอายุ: 07/06/2570', productFieldKey: 'expDate', fontSizePt: 7.5, fontWeight: 'bold', textAlign: 'right', color: '#0F172A' },
      { id: 'e6', type: 'text', xMm: 2.5, yMm: 21.5, widthMm: 45, heightMm: 6, rotation: 0, text: 'เก็บในที่แห้งและเย็น', productFieldKey: 'note', fontSizePt: 7.5, textAlign: 'left', color: '#475569' },
    ],
  },
  {
    id: 'tpl-shelf',
    name: 'ป้ายชั้นวางสินค้า',
    category: 'shelf',
    isBuiltIn: true,
    widthMm: 60,
    heightMm: 40,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 58, heightMm: 38, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.5 },
      { id: 'e2', type: 'text', xMm: 3, yMm: 3, widthMm: 54, heightMm: 7, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', fontSizePt: 12, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e3', type: 'text', xMm: 3, yMm: 10.5, widthMm: 28, heightMm: 5, rotation: 0, text: 'SKU: SC-001', productFieldKey: 'sku', fontSizePt: 8, textAlign: 'left', color: '#334155' },
      { id: 'e4', type: 'text', xMm: 30, yMm: 10, widthMm: 27, heightMm: 10, rotation: 0, text: '฿120', productFieldKey: 'price', fontSizePt: 18, fontWeight: 'bold', textAlign: 'right', color: '#0F172A' },
      { id: 'e5', type: 'barcode', xMm: 4, yMm: 22, widthMm: 52, heightMm: 15, rotation: 0, barcodeFormat: 'CODE128', barcodeValue: 'SC-001', productFieldKey: 'sku', color: '#000000' },
    ],
  },
  {
    id: 'tpl-barcode',
    name: 'ป้ายบาร์โค้ดล้วน',
    category: 'barcode',
    isBuiltIn: true,
    widthMm: 40,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'text', xMm: 2, yMm: 2, widthMm: 36, heightMm: 5.5, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', fontSizePt: 9, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e2', type: 'barcode', xMm: 3, yMm: 8.5, widthMm: 34, heightMm: 14.5, rotation: 0, barcodeFormat: 'EAN13', barcodeValue: '8850123456788', productFieldKey: 'barcode', color: '#000000' },
      { id: 'e3', type: 'text', xMm: 2, yMm: 24, widthMm: 36, heightMm: 4.5, rotation: 0, text: '฿120', productFieldKey: 'price', fontSizePt: 9, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
    ],
  },
  {
    id: 'tpl-qrcode',
    name: 'ป้าย QR Code สินค้า',
    category: 'qrcode',
    isBuiltIn: true,
    widthMm: 50,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1, yMm: 1, widthMm: 48, heightMm: 28, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.4 },
      { id: 'e2', type: 'qrcode', xMm: 3, yMm: 3.5, widthMm: 23, heightMm: 23, rotation: 0, qrValue: 'https://smartcashier360.local/item/SC-001', productFieldKey: 'qrValue', color: '#000000' },
      { id: 'e3', type: 'text', xMm: 27, yMm: 4, widthMm: 20, heightMm: 8, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', fontSizePt: 9, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e4', type: 'text', xMm: 27, yMm: 13, widthMm: 20, heightMm: 6, rotation: 0, text: '฿120', productFieldKey: 'price', roleTag: 'price', fontSizePt: 12, fontWeight: 'bold', textAlign: 'left', color: '#0F172A' },
      { id: 'e5', type: 'text', xMm: 27, yMm: 20.5, widthMm: 20, heightMm: 5, rotation: 0, text: 'SKU: SC-001', productFieldKey: 'sku', fontSizePt: 7, textAlign: 'left', color: '#475569' },
    ],
  },
  {
    id: 'tpl-custom-blank',
    name: 'ป้ายกำหนดเอง (โครงร่างพื้นฐาน)',
    category: 'custom',
    isBuiltIn: true,
    widthMm: 50,
    heightMm: 30,
    productInfo: { ...EMPTY_PRODUCT_INFO },
    updatedAt: nowIso,
    elements: [
      { id: 'e1', type: 'rect', xMm: 1.5, yMm: 1.5, widthMm: 47, heightMm: 27, rotation: 0, borderColor: '#0F172A', borderWidthMm: 0.35 },
      { id: 'e2', type: 'text', xMm: 3, yMm: 4, widthMm: 44, heightMm: 7, rotation: 0, text: 'กาแฟคั่วบดอาราบิก้า', productFieldKey: 'productName', roleTag: 'product_name', fontSizePt: 11, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e3', type: 'text', xMm: 3, yMm: 13, widthMm: 44, heightMm: 8, rotation: 0, text: '฿120', productFieldKey: 'price', roleTag: 'price', fontSizePt: 15, fontWeight: 'bold', textAlign: 'center', color: '#0F172A' },
      { id: 'e4', type: 'text', xMm: 3, yMm: 22.5, widthMm: 44, heightMm: 4.5, rotation: 0, text: 'เก็บในที่แห้งและเย็น', productFieldKey: 'note', fontSizePt: 7.5, textAlign: 'center', color: '#475569' },
    ],
  },
];
