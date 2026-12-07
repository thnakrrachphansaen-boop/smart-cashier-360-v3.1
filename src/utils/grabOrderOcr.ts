import { createWorker } from 'tesseract.js';
import {
  GrabOrderItem,
  GrabOrderType,
  GrabPaymentMethod,
} from '../types/grabOrder';

export interface OcrParseResult {
  rawText: string;
  orderType: GrabOrderType;
  orderNumber: string;
  orderSuffix: string;
  shopName: string;
  customerName: string;
  paymentMethod?: GrabPaymentMethod;
  driverArrivalTime?: string;
  items: GrabOrderItem[];
  subtotal?: number;
  discount?: number;
  netTotal?: number;
  notes: string;
  confidenceNote: string;
}

function detectPaymentMethod(text: string): GrabPaymentMethod | undefined {
  if (/grab\s*pay|แกร็บ\s*เพย์/i.test(text)) return 'GrabPay';
  if (/qr|พร้อมเพย์|promptpay|สแกนจ่าย/i.test(text)) return 'ชำระเงินผ่าน QR';
  if (/โอน|transfer|bank/i.test(text)) return 'โอนจ่าย';
  if (/เงินสด|cash/i.test(text)) return 'เงินสด';
  if (/อื่นๆ|other/i.test(text)) return 'อื่นๆ';
  return undefined;
}

/**
 * Parse raw OCR or pasted GrabFood/GrabMart order text / clipboard text into structured fields
 * for mandatory user review before creating an order document.
 */
export function parseGrabOrderText(
  rawText: string,
  defaultShopName = ''
): OcrParseResult {
  const normalized = rawText.replace(/\r/g, '\n');
  const lines = normalized
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Detect #GF vs #GM
  let orderType: GrabOrderType = 'GF';
  if (/#?gm[-\s]|#gm\b|grab\s*mart|แกร็บ\s*มาร์ท/i.test(normalized)) {
    orderType = 'GM';
  } else if (/#?gf[-\s]|#gf\b|grab\s*food|แกร็บ\s*ฟู้ด/i.test(normalized)) {
    orderType = 'GF';
  }

  // Detect order number (e.g., #GF-104, GF-123, GM-456, #GF123, A-987, Order #12345, plain "104")
  let orderNumber = '';
  let orderSuffix = '';
  const codeMatch =
    normalized.match(/#?(GF|GM)[-\s]?([A-Z0-9]{1,12})/i) ||
    normalized.match(/(?:order\s*(?:id|no|#)?|หมายเลขออเดอร์|เลขออเดอร์)[:\s#]*([A-Z0-9-]{2,16})/i) ||
    normalized.match(/\b([A-Z]-\d{2,6})\b/);

  if (codeMatch) {
    if (codeMatch[2] && /^(GF|GM)$/i.test(codeMatch[1])) {
      orderType = codeMatch[1].toUpperCase() === 'GM' ? 'GM' : 'GF';
      orderSuffix = codeMatch[2].toUpperCase();
      orderNumber = `${orderType}-${orderSuffix}`;
    } else {
      orderNumber = (codeMatch[1] || codeMatch[0]).replace(/^#/, '').trim().toUpperCase();
      const parts = orderNumber.split('-');
      orderSuffix = parts.length > 1 ? parts.slice(1).join('-') : orderNumber;
    }
  } else {
    const soloDigits = normalized.trim().match(/^#?(\d{1,6})$/);
    if (soloDigits) {
      orderSuffix = soloDigits[1];
      orderNumber = `${orderType}-${orderSuffix}`;
    }
  }

  // Detect shop name, customer name, driver arrival time
  let shopName = defaultShopName;
  let customerName = '';
  let driverArrivalTime = '';
  for (const line of lines) {
    const shopMatch = line.match(/^(?:ร้าน|shop|store|merchant)[:\s]+(.+)$/i);
    if (shopMatch && !shopName) {
      shopName = shopMatch[1].trim();
      continue;
    }
    const custMatch = line.match(/^(?:ลูกค้า|ผู้รับ|customer|recipient)[:\s]+(.+)$/i);
    if (custMatch && !customerName) {
      customerName = custMatch[1].trim();
      continue;
    }
    const arrivalMatch = line.match(
      /(?:คนขับมาถึงในเวลา|คนขับมาถึง|driver\s*arrival|pickup\s*time)[:\s]+(.+)$/i
    );
    if (arrivalMatch && !driverArrivalTime) {
      driverArrivalTime = arrivalMatch[1].trim();
    }
  }

  const paymentMethod = detectPaymentMethod(normalized);

  // Detect totals only when explicitly found
  let subtotal: number | undefined;
  let discount: number | undefined;
  let netTotal: number | undefined;

  for (const line of lines) {
    const subM = line.match(/(?:subtotal|ยอดรวม|รวมค่าอาหาร|รวมสินค้า)[^\d]*([\d,]+(?:\.\d{1,2})?)/i);
    if (subM) {
      const n = parseFloat(subM[1].replace(/,/g, ''));
      if (Number.isFinite(n)) subtotal = n;
    }
    const discM = line.match(/(?:discount|ส่วนลด|promo)[^\d-]*-?\s*([\d,]+(?:\.\d{1,2})?)/i);
    if (discM) {
      const n = parseFloat(discM[1].replace(/,/g, ''));
      if (Number.isFinite(n)) discount = n;
    }
    const netM = line.match(/(?:total|ยอดสุทธิ|ยอดชำระ|รวมทั้งหมด|สุทธิ)[^\d]*([\d,]+(?:\.\d{1,2})?)/i);
    if (netM && !/subtotal/i.test(line)) {
      const n = parseFloat(netM[1].replace(/,/g, ''));
      if (Number.isFinite(n)) netTotal = n;
    }
  }

  // Detect notes
  const noteLines: string[] = [];
  for (const line of lines) {
    const nMatch = line.match(/^(?:หมายเหตุ|note|notes|เพิ่มเติม)[:\s]+(.+)$/i);
    if (nMatch) noteLines.push(nMatch[1].trim());
  }

  // Detect item lines (e.g., "2x ข้าวมันไก่ 120", "1 x ชานมไข่มุก", "ชาไทย x2 65.00")
  const items: GrabOrderItem[] = [];
  const skipRegex =
    /^(?:#?gf|#?gm|grab|order|หมายเลขออเดอร์|เลขออเดอร์|ลูกค้า|ผู้รับ|customer|ร้าน|shop|store|subtotal|ยอดรวม|discount|ส่วนลด|total|ยอดสุทธิ|รวมทั้งหมด|หมายเหตุ|note|วิธีชำระเงิน|คนขับ)/i;

  for (const line of lines) {
    if (skipRegex.test(line)) continue;
    // Pattern 1: "2x Item Name 120.00" or "2 x Item Name"
    let m = line.match(/^(\d+)\s*[x×]\s+(.+?)(?:\s+฿?([\d,]+(?:\.\d{1,2})?))?$/i);
    if (m) {
      const qty = Math.max(1, parseInt(m[1], 10) || 1);
      const name = m[2].trim();
      const priceVal = m[3] ? parseFloat(m[3].replace(/,/g, '')) : undefined;
      if (name.length >= 2) {
        items.push({
          id: `ocr-item-${items.length + 1}-${Date.now()}`,
          name,
          quantity: qty,
          totalPrice: priceVal && Number.isFinite(priceVal) ? priceVal : undefined,
          unitPrice:
            priceVal && Number.isFinite(priceVal) && qty > 0
              ? Number((priceVal / qty).toFixed(2))
              : undefined,
        });
      }
      continue;
    }

    // Pattern 2: "Item Name x2 120" or "Item Name × 2"
    m = line.match(/^(.+?)\s+[x×]\s*(\d+)(?:\s+฿?([\d,]+(?:\.\d{1,2})?))?$/i);
    if (m) {
      const name = m[1].trim();
      const qty = Math.max(1, parseInt(m[2], 10) || 1);
      const priceVal = m[3] ? parseFloat(m[3].replace(/,/g, '')) : undefined;
      if (name.length >= 2) {
        items.push({
          id: `ocr-item-${items.length + 1}-${Date.now()}`,
          name,
          quantity: qty,
          totalPrice: priceVal && Number.isFinite(priceVal) ? priceVal : undefined,
          unitPrice:
            priceVal && Number.isFinite(priceVal) && qty > 0
              ? Number((priceVal / qty).toFixed(2))
              : undefined,
        });
      }
    }
  }

  return {
    rawText,
    orderType,
    orderNumber,
    orderSuffix,
    shopName,
    customerName,
    paymentMethod,
    driverArrivalTime: driverArrivalTime || undefined,
    items,
    subtotal,
    discount,
    netTotal,
    notes: noteLines.join(' / '),
    confidenceNote:
      'โปรดตรวจสอบหมายเลขออเดอร์ รายการสินค้า จำนวน และยอดเงินจาก OCR ให้ถูกต้องก่อนกดยืนยันสร้างเอกสาร',
  };
}

export async function runGrabOrderImageOcr(
  file: File,
  defaultShopName: string,
  onProgress?: (pct: number, statusText: string) => void
): Promise<OcrParseResult> {
  onProgress?.(5, 'กำลังเตรียมระบบอ่านภาพ OCR...');
  let worker: Awaited<ReturnType<typeof createWorker>> | null = null;
  try {
    try {
      worker = await createWorker('tha+eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            onProgress?.(20 + Math.round((m.progress || 0) * 75), 'กำลังอ่านข้อความจากภาพออเดอร์...');
          } else {
            onProgress?.(15, 'กำลังโหลดชุดภาษา OCR (ไทย/อังกฤษ)...');
          }
        },
      });
    } catch {
      onProgress?.(15, 'ใช้ชุดภาษาอังกฤษสำรอง...');
      worker = await createWorker('eng', 1, {
        logger: (m) => {
          if (m.status === 'recognizing text') {
            onProgress?.(20 + Math.round((m.progress || 0) * 75), 'กำลังอ่านข้อความจากภาพ...');
          }
        },
      });
    }

    const ret = await worker.recognize(file);
    onProgress?.(98, 'กำลังวิเคราะห์ข้อมูลออเดอร์...');
    const parsed = parseGrabOrderText(ret.data.text || '', defaultShopName);
    if (!parsed.rawText.trim()) {
      parsed.confidenceNote = 'ไม่พบข้อความชัดเจนในภาพ กรุณากรอกหรือแก้ไขข้อมูลด้วยตนเองด้านล่าง';
    }
    return parsed;
  } finally {
    if (worker) {
      await worker.terminate().catch(() => {});
    }
  }
}
