import { PromptPayType } from '../types/cashier';

/**
 * EMVCo PromptPay QR Payload Generator (BOT / Thai QR Payment Standard)
 * Supports Thai Mobile Numbers (10 digits starting with 06/08/09) and 13-digit Thai National IDs.
 */

function tlv(tag: string, value: string): string {
  const len = value.length.toString().padStart(2, '0');
  return `${tag}${len}${value}`;
}

/**
 * CRC-16/CCITT-FALSE (polynomial 0x1021, initial value 0xFFFF, no reflection, no final XOR)
 */
export function crc16CCITT(payload: string): string {
  let crc = 0xffff;
  for (let i = 0; i < payload.length; i++) {
    crc ^= payload.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function sanitizePromptPayTarget(input: string): string {
  return input.replace(/[^0-9]/g, '');
}

/**
 * Verify 13-digit Thai National ID check digit (Mod 11 algorithm).
 */
export function isValidThaiNationalId(id13: string): boolean {
  if (!/^[0-9]{13}$/.test(id13)) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(id13[i]) * (13 - i);
  }
  const checkDigit = (11 - (sum % 11)) % 10;
  return checkDigit === Number(id13[12]);
}

export function isValidThaiMobile(digits: string): boolean {
  return /^0[689][0-9]{8}$/.test(digits);
}

export function validatePromptPayTarget(
  input: string,
  expectedType?: PromptPayType
): {
  valid: boolean;
  sanitized: string;
  kind: 'mobile' | 'national_id' | 'invalid';
  message?: string;
} {
  let digits = sanitizePromptPayTarget(input);

  if (!digits) {
    return {
      valid: false,
      sanitized: '',
      kind: 'invalid',
      message:
        expectedType === 'national_id'
          ? 'กรุณาระบุเลขประจำตัวประชาชน 13 หลัก'
          : 'กรุณาระบุเบอร์โทรศัพท์พร้อมเพย์ 10 หลัก',
    };
  }

  // Normalize 66 + 9 digits to 0 + 9 digits when checking mobile
  if (/^66[689][0-9]{8}$/.test(digits)) {
    digits = '0' + digits.slice(2);
  }

  if (expectedType === 'mobile') {
    if (isValidThaiMobile(digits)) {
      return { valid: true, sanitized: digits, kind: 'mobile' };
    }
    return {
      valid: false,
      sanitized: digits,
      kind: 'invalid',
      message: 'เบอร์มือถือพร้อมเพย์ต้องเป็นตัวเลข 10 หลักขึ้นต้นด้วย 06, 08 หรือ 09',
    };
  }

  if (expectedType === 'national_id') {
    if (!/^[0-9]{13}$/.test(digits)) {
      return {
        valid: false,
        sanitized: digits,
        kind: 'invalid',
        message: 'เลขประจำตัวประชาชนต้องมี 13 หลัก',
      };
    }
    if (!isValidThaiNationalId(digits)) {
      return {
        valid: false,
        sanitized: digits,
        kind: 'invalid',
        message: 'เลขประจำตัวประชาชนไม่ถูกต้อง (เลขตรวจสอบไม่ผ่าน)',
      };
    }
    return { valid: true, sanitized: digits, kind: 'national_id' };
  }

  // Auto-detect when expectedType is omitted
  if (isValidThaiMobile(digits)) {
    return { valid: true, sanitized: digits, kind: 'mobile' };
  }

  if (/^[0-9]{13}$/.test(digits)) {
    if (!isValidThaiNationalId(digits)) {
      return {
        valid: false,
        sanitized: digits,
        kind: 'invalid',
        message: 'เลขประจำตัวประชาชน 13 หลักไม่ถูกต้อง (เลขตรวจสอบไม่ผ่าน)',
      };
    }
    return { valid: true, sanitized: digits, kind: 'national_id' };
  }

  return {
    valid: false,
    sanitized: digits,
    kind: 'invalid',
    message: 'กรุณากรอกเบอร์มือถือ 10 หลัก (06/08/09) หรือเลขประจำตัวประชาชน 13 หลักที่ถูกต้อง',
  };
}

export function formatPromptPayDisplay(input: string): string {
  const digits = sanitizePromptPayTarget(input);
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  if (digits.length === 13) {
    return `${digits[0]}-${digits.slice(1, 5)}-${digits.slice(5, 10)}-${digits.slice(10, 12)}-${digits[12]}`;
  }
  return input;
}

/**
 * Generates an official EMVCo PromptPay QR string.
 * Rejects invalid targets or invalid negative/NaN amounts so unusable QR codes are never generated.
 */
export function generatePromptPayPayload(
  target: string,
  amount?: number,
  expectedType?: PromptPayType
): string {
  const check = validatePromptPayTarget(target, expectedType);
  if (!check.valid) {
    throw new Error(check.message || 'หมายเลขพร้อมเพย์ไม่ถูกต้อง');
  }

  if (amount !== undefined && (!Number.isFinite(amount) || amount <= 0 || amount > 9999999.99)) {
    throw new Error('ยอดเงินสำหรับสร้าง QR ต้องมากกว่า 0 บาท');
  }

  let accountSubTag = '';
  if (check.kind === 'mobile') {
    // Format: 0066 + 9 digits without leading 0 => 13 characters total
    const intlMobile = '0066' + check.sanitized.slice(1);
    accountSubTag = tlv('01', intlMobile);
  } else {
    // 13-digit National ID
    accountSubTag = tlv('02', check.sanitized);
  }

  // Tag 29: Merchant Account Information for PromptPay
  // Subtag 00: AID = A000000677010111 (PromptPay Consumer/Merchant Present)
  const merchantInfo = tlv('00', 'A000000677010111') + accountSubTag;

  const hasAmount = typeof amount === 'number' && Number.isFinite(amount) && amount > 0;

  const fields: string[] = [
    tlv('00', '01'), // Payload Format Indicator
    tlv('01', hasAmount ? '12' : '11'), // 11 = static, 12 = dynamic (with amount)
    tlv('29', merchantInfo),
    tlv('53', '764'), // Currency Code: THB (764)
  ];

  if (hasAmount) {
    const formattedAmount = amount!.toFixed(2);
    fields.push(tlv('54', formattedAmount));
  }

  fields.push(tlv('58', 'TH')); // Country Code

  // Append Tag 63 header ('6304') before calculating CRC16
  const rawWithoutCrc = fields.join('') + '6304';
  const crc = crc16CCITT(rawWithoutCrc);
  return rawWithoutCrc + crc;
}
