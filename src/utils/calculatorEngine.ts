import { ChangeDenomination, DiscountType } from '../types/cashier';

/**
 * Round to 2 decimal places safely avoiding IEEE-754 float artifacts (e.g. 0.1 + 0.2).
 */
export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Format THB currency nicely with Thai locale and 2 decimals (or compact when whole).
 */
export function formatTHB(value: number, alwaysDecimals = true): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('th-TH', {
    minimumFractionDigits: alwaysDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(safe);
}

/**
 * Normalize display expression operators (+, -, ×, ÷) to parser symbols.
 */
export function normalizeExpression(expr: string): string {
  return expr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/,/g, '')
    .trim();
}

/**
 * Safe recursive-descent arithmetic expression evaluator (no eval/Function).
 * Supports +, -, *, / and decimal numbers with standard operator precedence.
 */
export function evaluateExpression(rawExpr: string): { valid: boolean; value: number; error?: string } {
  const expr = normalizeExpression(rawExpr);
  if (!expr) {
    return { valid: true, value: 0 };
  }

  // Strip trailing operator so user can preview partial expressions safely if needed
  const cleaned = expr.replace(/[+\-*/.]+$/, '');
  if (!cleaned) {
    return { valid: true, value: 0 };
  }

  let pos = 0;

  const skipSpaces = () => {
    while (pos < cleaned.length && cleaned[pos] === ' ') pos++;
  };

  const parseNumber = (): number => {
    skipSpaces();
    let sign = 1;
    if (cleaned[pos] === '-') {
      sign = -1;
      pos++;
    } else if (cleaned[pos] === '+') {
      pos++;
    }
    skipSpaces();

    const start = pos;
    let hasDot = false;
    while (pos < cleaned.length) {
      const ch = cleaned[pos];
      if (ch >= '0' && ch <= '9') {
        pos++;
      } else if (ch === '.' && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }

    if (pos === start) {
      throw new Error('รูปแบบนิพจน์ไม่ถูกต้อง');
    }

    const num = Number(cleaned.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new Error('ตัวเลขเกินขอบเขต');
    }
    return sign * num;
  };

  const parseTerm = (): number => {
    let left = parseNumber();
    while (pos < cleaned.length) {
      skipSpaces();
      const op = cleaned[pos];
      if (op === '*' || op === '/') {
        pos++;
        const right = parseNumber();
        if (op === '*') {
          left = left * right;
        } else {
          if (right === 0) {
            throw new Error('ไม่สามารถหารด้วย 0 ได้');
          }
          left = left / right;
        }
      } else {
        break;
      }
    }
    return left;
  };

  const parseExpr = (): number => {
    let left = parseTerm();
    while (pos < cleaned.length) {
      skipSpaces();
      const op = cleaned[pos];
      if (op === '+' || op === '-') {
        pos++;
        const right = parseTerm();
        left = op === '+' ? left + right : left - right;
      } else {
        break;
      }
    }
    return left;
  };

  try {
    const result = parseExpr();
    if (pos < cleaned.length) {
      return { valid: false, value: 0, error: 'รูปแบบการคำนวณไม่ถูกต้อง' };
    }
    if (!Number.isFinite(result)) {
      return { valid: false, value: 0, error: 'ผลลัพธ์ไม่ถูกต้อง' };
    }
    return { valid: true, value: roundMoney(result) };
  } catch (err) {
    return {
      valid: false,
      value: 0,
      error: err instanceof Error ? err.message : 'คำนวณไม่สำเร็จ',
    };
  }
}

export interface BillSummary {
  subtotalBeforeDiscount: number;
  discountAmount: number;
  afterDiscount: number;
  vatAmount: number;
  netTotal: number;
}

/**
 * Compute subtotal, discount, VAT 7%, and net total reliably.
 */
export function calculateBillSummary(
  subtotal: number,
  discountType: DiscountType,
  discountValue: number,
  vatEnabled: boolean
): BillSummary {
  const safeSubtotal = Math.max(0, roundMoney(subtotal));
  const safeDiscountInput = Math.max(0, Number.isFinite(discountValue) ? discountValue : 0);

  let discountAmount = 0;
  if (discountType === 'percent') {
    const cappedPct = Math.min(100, safeDiscountInput);
    discountAmount = roundMoney((safeSubtotal * cappedPct) / 100);
  } else {
    discountAmount = roundMoney(Math.min(safeSubtotal, safeDiscountInput));
  }

  const afterDiscount = Math.max(0, roundMoney(safeSubtotal - discountAmount));
  const vatAmount = vatEnabled ? roundMoney(afterDiscount * 0.07) : 0;
  const netTotal = roundMoney(afterDiscount + vatAmount);

  return {
    subtotalBeforeDiscount: safeSubtotal,
    discountAmount,
    afterDiscount,
    vatAmount,
    netTotal,
  };
}

/**
 * Greedy Thai Baht banknote & coin denomination breakdown for change.
 */
export function calculateChangeBreakdown(changeAmount: number): ChangeDenomination[] {
  const safeChange = roundMoney(changeAmount);
  if (safeChange <= 0) return [];

  // Work in satang (integers) to avoid any floating-point drift
  let remainingSatang = Math.round(safeChange * 100);

  const denominations: Array<{
    satang: number;
    value: number;
    label: string;
    unit: 'ใบ' | 'เหรียญ';
    type: 'banknote' | 'coin';
  }> = [
    { satang: 100000, value: 1000, label: 'ธนบัตร 1,000 บาท', unit: 'ใบ', type: 'banknote' },
    { satang: 50000, value: 500, label: 'ธนบัตร 500 บาท', unit: 'ใบ', type: 'banknote' },
    { satang: 10000, value: 100, label: 'ธนบัตร 100 บาท', unit: 'ใบ', type: 'banknote' },
    { satang: 5000, value: 50, label: 'ธนบัตร 50 บาท', unit: 'ใบ', type: 'banknote' },
    { satang: 2000, value: 20, label: 'ธนบัตร 20 บาท', unit: 'ใบ', type: 'banknote' },
    { satang: 1000, value: 10, label: 'เหรียญ 10 บาท', unit: 'เหรียญ', type: 'coin' },
    { satang: 500, value: 5, label: 'เหรียญ 5 บาท', unit: 'เหรียญ', type: 'coin' },
    { satang: 200, value: 2, label: 'เหรียญ 2 บาท', unit: 'เหรียญ', type: 'coin' },
    { satang: 100, value: 1, label: 'เหรียญ 1 บาท', unit: 'เหรียญ', type: 'coin' },
    { satang: 50, value: 0.5, label: 'เหรียญ 50 สตางค์', unit: 'เหรียญ', type: 'coin' },
    { satang: 25, value: 0.25, label: 'เหรียญ 25 สตางค์', unit: 'เหรียญ', type: 'coin' },
  ];

  const breakdown: ChangeDenomination[] = [];
  for (const denom of denominations) {
    if (remainingSatang >= denom.satang) {
      const count = Math.floor(remainingSatang / denom.satang);
      remainingSatang -= count * denom.satang;
      breakdown.push({
        value: denom.value,
        label: denom.label,
        unit: denom.unit,
        type: denom.type,
        count,
      });
    }
  }

  return breakdown;
}
