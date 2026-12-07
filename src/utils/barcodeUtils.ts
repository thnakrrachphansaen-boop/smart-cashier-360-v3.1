import JsBarcode from 'jsbarcode';
import QRCode from 'qrcode';
import { BarcodeSymbology } from '../types/label';

export function computeEAN13CheckDigit(digits12: string): string {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    const n = Number(digits12[i]);
    sum += i % 2 === 0 ? n : n * 3;
  }
  return String((10 - (sum % 10)) % 10);
}

export function computeEAN8CheckDigit(digits7: string): string {
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    const n = Number(digits7[i]);
    sum += i % 2 === 0 ? n * 3 : n;
  }
  return String((10 - (sum % 10)) % 10);
}

export function computeUPCACheckDigit(digits11: string): string {
  let sum = 0;
  for (let i = 0; i < 11; i++) {
    const n = Number(digits11[i]);
    sum += i % 2 === 0 ? n * 3 : n;
  }
  return String((10 - (sum % 10)) % 10);
}

export function validateBarcodeValue(
  format: BarcodeSymbology,
  rawValue: string
): { valid: boolean; normalized: string; error?: string } {
  const value = rawValue.trim();
  if (!value) {
    return { valid: false, normalized: '', error: 'กรุณากรอกข้อมูลรหัสสำหรับสร้างบาร์โค้ด/QR' };
  }

  if (format === 'QR') {
    return { valid: true, normalized: value };
  }

  if (format === 'EAN13') {
    const digits = value.replace(/\D/g, '');
    if (digits.length === 12) {
      return { valid: true, normalized: digits + computeEAN13CheckDigit(digits) };
    }
    if (digits.length === 13) {
      const expected = computeEAN13CheckDigit(digits.slice(0, 12));
      if (digits[12] !== expected) {
        return {
          valid: false,
          normalized: digits,
          error: `EAN-13 หลักตรวจสอบไม่ถูกต้อง (ควรลงท้ายด้วย ${expected})`,
        };
      }
      return { valid: true, normalized: digits };
    }
    return { valid: false, normalized: digits, error: 'EAN-13 ต้องเป็นตัวเลข 12 หรือ 13 หลัก' };
  }

  if (format === 'EAN8') {
    const digits = value.replace(/\D/g, '');
    if (digits.length === 7) {
      return { valid: true, normalized: digits + computeEAN8CheckDigit(digits) };
    }
    if (digits.length === 8) {
      const expected = computeEAN8CheckDigit(digits.slice(0, 7));
      if (digits[7] !== expected) {
        return {
          valid: false,
          normalized: digits,
          error: `EAN-8 หลักตรวจสอบไม่ถูกต้อง (ควรลงท้ายด้วย ${expected})`,
        };
      }
      return { valid: true, normalized: digits };
    }
    return { valid: false, normalized: digits, error: 'EAN-8 ต้องเป็นตัวเลข 7 หรือ 8 หลัก' };
  }

  if (format === 'UPCA') {
    const digits = value.replace(/\D/g, '');
    if (digits.length === 11) {
      return { valid: true, normalized: digits + computeUPCACheckDigit(digits) };
    }
    if (digits.length === 12) {
      const expected = computeUPCACheckDigit(digits.slice(0, 11));
      if (digits[11] !== expected) {
        return {
          valid: false,
          normalized: digits,
          error: `UPC-A หลักตรวจสอบไม่ถูกต้อง (ควรลงท้ายด้วย ${expected})`,
        };
      }
      return { valid: true, normalized: digits };
    }
    return { valid: false, normalized: digits, error: 'UPC-A ต้องเป็นตัวเลข 11 หรือ 12 หลัก' };
  }

  if (format === 'CODE39') {
    const upper = value.toUpperCase();
    if (!/^[0-9A-Z\-. $/+%]+$/.test(upper)) {
      return {
        valid: false,
        normalized: upper,
        error: 'CODE 39 รองรับเฉพาะ A-Z, 0-9 และอักขระ - . $ / + % ช่องว่าง',
      };
    }
    return { valid: true, normalized: upper };
  }

  // CODE 128 supports printable ASCII
  if (!/^[\x20-\x7E]+$/.test(value)) {
    return {
      valid: false,
      normalized: value,
      error: 'CODE 128 รองรับอักขระภาษาอังกฤษและตัวเลข (ASCII)',
    };
  }
  return { valid: true, normalized: value };
}

export function renderBarcodeDataUrl(
  format: Exclude<BarcodeSymbology, 'QR'>,
  rawValue: string,
  color = '#000000'
): { ok: boolean; dataUrl?: string; normalized?: string; error?: string } {
  const check = validateBarcodeValue(format, rawValue);
  if (!check.valid) {
    return { ok: false, error: check.error };
  }

  try {
    const canvas = document.createElement('canvas');
    const jsFormat = format === 'UPCA' ? 'UPC' : format;
    let isValidJs = true;
    JsBarcode(canvas, check.normalized, {
      format: jsFormat,
      width: 2,
      height: 70,
      margin: 6,
      displayValue: true,
      fontSize: 14,
      background: 'rgba(255,255,255,0)',
      lineColor: color,
      valid: (v) => {
        isValidJs = v;
      },
    });
    if (!isValidJs) {
      return { ok: false, error: 'ไม่สามารถสร้างบาร์โค้ดจากข้อมูลนี้ได้' };
    }
    return { ok: true, dataUrl: canvas.toDataURL('image/png'), normalized: check.normalized };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถสร้างบาร์โค้ดได้',
    };
  }
}

export async function renderQRDataUrl(
  rawValue: string,
  color = '#000000',
  sizePx = 256
): Promise<{ ok: boolean; dataUrl?: string; error?: string }> {
  const val = rawValue.trim();
  if (!val) {
    return { ok: false, error: 'กรุณากรอกข้อมูลสำหรับ QR Code' };
  }
  try {
    const url = await QRCode.toDataURL(val, {
      width: sizePx,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: color, light: '#FFFFFF' },
    });
    return { ok: true, dataUrl: url };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'ไม่สามารถสร้าง QR Code ได้',
    };
  }
}
