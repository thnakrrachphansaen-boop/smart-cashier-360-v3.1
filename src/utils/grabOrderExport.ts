import {
  GrabLabelFormatConfig,
  GrabOrderRecord,
  GrabThermalPaperPreset,
  OrderReceiptRecord,
} from '../types/grabOrder';
import { ThermalPrinterProfile } from '../types/printer';
import { formatTHB } from './calculatorEngine';
import {
  DEFAULT_GRAB_LABEL_FORMAT,
  GRAB_THERMAL_PAPER_PRESETS,
  resolveGrabPaperDimensions,
} from './grabOrderStorage';

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth || !cur) {
      cur = test;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

/**
 * Compute the largest font size (up to maxFontPx) where text fits inside maxWidthPx.
 */
function fitFontSize(
  ctx: CanvasRenderingContext2D,
  text: string,
  fontTemplate: (sizePx: number) => string,
  maxFontPx: number,
  minFontPx: number,
  maxWidthPx: number
): number {
  let size = Math.round(maxFontPx);
  while (size > minFontPx) {
    ctx.font = fontTemplate(size);
    if (ctx.measureText(text).width <= maxWidthPx) {
      return size;
    }
    size -= 1;
  }
  return Math.round(minFontPx);
}

function drawOutlineStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number,
  innerRadius: number
) {
  let rot = (Math.PI / 2) * 3;
  const step = Math.PI / 5;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerRadius);
  for (let i = 0; i < 5; i++) {
    ctx.lineTo(cx + Math.cos(rot) * outerRadius, cy + Math.sin(rot) * outerRadius);
    rot += step;
    ctx.lineTo(cx + Math.cos(rot) * innerRadius, cy + Math.sin(rot) * innerRadius);
    rot += step;
  }
  ctx.closePath();
  ctx.stroke();
}

export function getGrabBannerTitle(order: GrabOrderRecord): string {
  if (order.prefixMode === 'CUSTOM' && order.customPrefix?.trim()) {
    return order.customPrefix.trim().replace(/-+$/, '').toUpperCase();
  }
  return order.orderType === 'GM' ? 'GRAB MART' : 'GRAB FOOD';
}

export function getDisplayOrderCode(order: GrabOrderRecord): string {
  const clean = (order.orderNumber || '').replace(/^#/, '').trim();
  return clean ? `#${clean}` : '#---';
}

/**
 * Resolve effective paper dimensions & margins from formatConfig + optional ThermalPrinterProfile override.
 */
function resolveBagTagTargetMetrics(
  formatConfig: GrabLabelFormatConfig,
  customPapers: GrabThermalPaperPreset[],
  profile?: Partial<ThermalPrinterProfile>
) {
  const allPresets = [...GRAB_THERMAL_PAPER_PRESETS, ...customPapers];
  const preset =
    allPresets.find((p) => p.id === formatConfig.paperPresetId) || GRAB_THERMAL_PAPER_PRESETS[0];

  const orientation = profile?.orientation || formatConfig.orientation;
  const baseDims = resolveGrabPaperDimensions(preset, orientation);

  const rawW = profile?.paperWidthMm || baseDims.widthMm;
  const rawH = profile?.paperHeightMm || baseDims.heightMm;
  const paperMode =
    profile?.paperMode ||
    (formatConfig.documentStyle === 'bag_tag' && orientation === 'landscape'
      ? 'label'
      : preset.mode);

  const shortSide = Math.min(rawW, rawH);
  const longSide = Math.max(rawW, rawH);
  const widthMm = orientation === 'landscape' ? longSide : shortSide;
  const heightMm = orientation === 'landscape' ? shortSide : longSide;

  const baseMarginMm =
    formatConfig.margin === 'narrow' ? 0.5 : formatConfig.margin === 'wide' ? 3.5 : 1.5;

  // Match thermalRenderer.ts getEffectivePaperDimensions margin clamp exactly so aspect ratios match 1:1
  const hasExternalComposer = Boolean(profile);
  const mLeft = hasExternalComposer
    ? Math.min(profile?.marginLeftMm ?? baseMarginMm, Math.floor(widthMm * 0.2))
    : 0;
  const mRight = hasExternalComposer
    ? Math.min(profile?.marginRightMm ?? baseMarginMm, Math.floor(widthMm * 0.2))
    : 0;
  const mTop = hasExternalComposer
    ? Math.min(profile?.marginTopMm ?? baseMarginMm, Math.floor(heightMm * 0.2))
    : 0;
  const mBottom = hasExternalComposer
    ? Math.min(profile?.marginBottomMm ?? baseMarginMm, Math.floor(heightMm * 0.2))
    : 0;

  const targetWidthMm = hasExternalComposer ? Math.max(10, widthMm - mLeft - mRight) : widthMm;
  const targetHeightMm = hasExternalComposer ? Math.max(10, heightMm - mTop - mBottom) : heightMm;

  const marginXMm = hasExternalComposer ? 0 : clamp(baseMarginMm, 0.5, widthMm * 0.12);
  const marginYMm = hasExternalComposer ? 0 : clamp(baseMarginMm, 0.5, heightMm * 0.12);

  const fontSizeMul =
    formatConfig.fontSize === 'small' ? 0.9 : formatConfig.fontSize === 'large' ? 1.16 : 1.0;
  const profileFontMul = profile?.fontScale ? clamp(profile.fontScale, 0.75, 1.5) : 1.0;
  const effectiveFontMul = profile?.fontScale ? profileFontMul : fontSizeMul;

  return {
    preset,
    paperMode,
    orientation,
    widthMm: targetWidthMm,
    heightMm: targetHeightMm,
    marginXMm,
    marginYMm,
    fontMul: effectiveFontMul,
    hasExternalComposer,
  };
}

/**
 * Render the Thermal Bag Tag label proportionally scaled to fill 100% of the paper
 * for any thermal paper size (30x20, 40x30, 50x30, 58x40, 60x40, 80x50, 100x75, 100x150, 58mm, 80mm, custom)
 * and either portrait or landscape orientation at crisp 16 px/mm.
 */
export function renderGrabBagTagCanvas(
  order: GrabOrderRecord,
  formatConfig: GrabLabelFormatConfig = DEFAULT_GRAB_LABEL_FORMAT,
  customPapers: GrabThermalPaperPreset[] = [],
  profile?: Partial<ThermalPrinterProfile>
): HTMLCanvasElement {
  const m = resolveBagTagTargetMetrics(formatConfig, customPapers, profile);
  const pxPerMm = 16; // 406 DPI crisp canvas (downsampled cleanly to 203 DPI only on BT hardware send)
  const pxScale = pxPerMm / 8;

  const width = Math.max(160, Math.round(m.widthMm * pxPerMm));
  const targetHeight = Math.max(120, Math.round(m.heightMm * pxPerMm));

  const padX = m.hasExternalComposer
    ? Math.round(0.2 * pxPerMm)
    : Math.round(m.marginXMm * pxPerMm);
  const padY = m.hasExternalComposer
    ? Math.round(0.2 * pxPerMm)
    : Math.round(m.marginYMm * pxPerMm);
  const contentW = Math.max(120, width - padX * 2);

  const validItems = order.items.filter((i) => i.name.trim().length > 0);
  const hasNotes = Boolean(order.notes?.trim());
  const hasItems = validItems.length > 0;
  const hasExtras = hasItems || hasNotes;

  const isPortraitLayout = m.orientation === 'portrait' && m.widthMm <= m.heightMm;
  let height = targetHeight;
  if (m.paperMode === 'continuous' && isPortraitLayout) {
    const minRollHeight = Math.round(width * 1.1);
    const itemsExtraPx = hasItems ? Math.min(6, validItems.length) * 24 * pxScale + 28 * pxScale : 0;
    const notesExtraPx = hasNotes ? 34 * pxScale : 0;
    height = Math.max(targetHeight, minRollHeight + itemsExtraPx + notesExtraPx);
  }

  const contentH = Math.max(100, height - padY * 2);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Full-width top header banner scaled cleanly to paper height
  const bannerH = clamp(
    Math.round(contentH * (isPortraitLayout ? 0.145 : 0.185)),
    24 * pxScale,
    120 * pxScale
  );
  const bannerText = getGrabBannerTitle(order);

  ctx.fillStyle = '#000000';
  ctx.fillRect(padX, padY, contentW, bannerH);

  const bannerFontPx = fitFontSize(
    ctx,
    bannerText,
    (sz) => `900 ${sz}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`,
    bannerH * 0.72 * m.fontMul,
    10 * pxScale,
    contentW - 8 * pxScale
  );
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `900 ${bannerFontPx}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(bannerText, width / 2, padY + bannerH / 2);

  const extrasReserveH = hasExtras
    ? clamp(
        Math.round(
          (hasItems && hasNotes ? 58 : 34) *
            pxScale *
            clamp(contentW / (500 * pxScale), 0.72, 1.45) *
            m.fontMul
        ),
        24 * pxScale,
        Math.round(contentH * 0.24)
      )
    : 0;

  const bodyTop = padY + bannerH + clamp(Math.round(contentH * 0.028), 4 * pxScale, 20 * pxScale);
  const bodyBottom = padY + contentH - (extrasReserveH > 0 ? extrasReserveH + 4 * pxScale : 0);
  const bodyH = Math.max(80 * pxScale, bodyBottom - bodyTop);

  const orderCode = getDisplayOrderCode(order);
  const arrivalStr = order.driverArrivalTime || order.orderDateTime || '';
  const payMethod = order.paymentMethod || 'ไม่ระบุ';

  if (isPortraitLayout) {
    // FULL-PAGE EDGE-TO-EDGE PORTRAIT LAYOUT (30x50, 40x60, 58mm, 100x150, etc.)
    const topZoneH = Math.round(bodyH * 0.34);
    const midZoneH = Math.round(bodyH * 0.25);
    const botZoneH = Math.max(50 * pxScale, bodyH - topZoneH - midZoneH);

    // 1. Giant Order Number expanding across full width
    const giantFont = fitFontSize(
      ctx,
      orderCode,
      (sz) => `900 ${sz}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`,
      Math.min(topZoneH * 0.66, contentW * 0.48) * m.fontMul,
      16 * pxScale,
      contentW * 0.96
    );
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${giantFont}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`;
    const codeY = bodyTop + topZoneH * 0.36;
    ctx.fillText(orderCode, width / 2, codeY);

    const arrivalLabel = `คนขับมาถึงในเวลา: ${arrivalStr}`;
    const arrivalFont = fitFontSize(
      ctx,
      arrivalLabel,
      (sz) => `600 ${sz}px "Noto Sans Thai", sans-serif`,
      clamp(topZoneH * 0.16, 10 * pxScale, 26 * pxScale) * m.fontMul,
      7.5 * pxScale,
      contentW * 0.97
    );
    ctx.font = `600 ${arrivalFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(arrivalLabel, width / 2, Math.min(bodyTop + topZoneH - arrivalFont * 0.65, codeY + giantFont * 0.6 + arrivalFont * 0.55));

    // Full-width dashed horizontal divider
    const divY = bodyTop + topZoneH;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2, Math.round(contentW / 240));
    ctx.setLineDash([5 * pxScale, 4 * pxScale]);
    ctx.beginPath();
    ctx.moveTo(padX, divY);
    ctx.lineTo(width - padX, divY);
    ctx.stroke();
    ctx.setLineDash([]);

    // 2. Full-width Bordered Payment Box
    const boxW = Math.round(contentW * 0.97);
    const boxH = clamp(Math.round(midZoneH * 0.8), 34 * pxScale, Math.round(midZoneH * 0.92));
    const boxX = (width - boxW) / 2;
    const boxY = divY + Math.round((midZoneH - boxH) / 2);

    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2.5, Math.round(contentW / 210));
    ctx.strokeRect(boxX, boxY, boxW, boxH);

    const payLabelFont = clamp(Math.round(boxH * 0.27 * m.fontMul), 8.5 * pxScale, 24 * pxScale);
    ctx.fillStyle = '#000000';
    ctx.font = `700 ${payLabelFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('ชำระเงิน:', width / 2, boxY + boxH * 0.27);

    const payValFont = fitFontSize(
      ctx,
      payMethod,
      (sz) => `900 ${sz}px "Noto Sans Thai", sans-serif`,
      boxH * 0.46 * m.fontMul,
      11 * pxScale,
      boxW - 12 * pxScale
    );
    ctx.font = `900 ${payValFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(payMethod, width / 2, boxY + boxH * 0.71);

    // 3. Bottom Zone: Thank you + 5 Stars evenly filling remaining height down to bottom edge
    const botTop = bodyTop + topZoneH + midZoneH;
    const t1Font = fitFontSize(
      ctx,
      'ขอบคุณที่ใช้บริการ',
      (sz) => `900 ${sz}px "Noto Sans Thai", sans-serif`,
      clamp(botZoneH * 0.19, 10 * pxScale, 32 * pxScale) * m.fontMul,
      8.5 * pxScale,
      contentW * 0.96
    );
    const t2Font = fitFontSize(
      ctx,
      'ให้ไรเดอร์ ด้วยนะครับ',
      (sz) => `800 ${sz}px "Noto Sans Thai", sans-serif`,
      clamp(t1Font * 0.84, 8 * pxScale, 26 * pxScale),
      7.5 * pxScale,
      contentW * 0.96
    );
    const starOuterR = clamp(
      Math.round(Math.min(contentW * 0.062, botZoneH * 0.13) * m.fontMul),
      5 * pxScale,
      24 * pxScale
    );
    const starGap = clamp(Math.round(starOuterR * 2.65), 14 * pxScale, Math.floor((contentW * 0.9) / 5));

    ctx.font = `900 ${t1Font}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('ขอบคุณที่ใช้บริการ', width / 2, botTop + botZoneH * 0.16);

    ctx.font = `700 ${t2Font}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('หากประทับใจ กด', width / 2, botTop + botZoneH * 0.37);

    const starsY = botTop + botZoneH * 0.62;
    const firstStarX = width / 2 - starGap * 2;
    ctx.lineWidth = Math.max(2, starOuterR * 0.19);
    for (let i = 0; i < 5; i++) {
      drawOutlineStar(ctx, firstStarX + i * starGap, starsY, starOuterR, starOuterR * 0.45);
    }

    ctx.font = `800 ${t2Font}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('ให้ไรเดอร์ ด้วยนะครับ', width / 2, botTop + botZoneH * 0.87);
  } else {
    // FULL-PAGE 2-COLUMN HORIZONTAL LAYOUT (fills 50x30, 80x50, 100x75, 100x150 landscape edge-to-edge)
    const leftW = Math.round(contentW * 0.54);
    const dividerX = padX + leftW;
    const colGap = clamp(Math.round(contentW * 0.018), 5 * pxScale, 16 * pxScale);
    const rightX = dividerX + colGap;
    const rightW = Math.max(60 * pxScale, padX + contentW - rightX);

    // Vertical dashed divider across full body height
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2, Math.round(contentW / 320));
    ctx.setLineDash([4.5 * pxScale, 4.5 * pxScale]);
    ctx.beginPath();
    ctx.moveTo(dividerX, bodyTop);
    ctx.lineTo(dividerX, bodyBottom);
    ctx.stroke();
    ctx.setLineDash([]);

    // Left Column: Giant Order Code + Driver Arrival Time centered vertically
    const leftCenterX = padX + (leftW - colGap / 2) / 2;
    const giantFont = fitFontSize(
      ctx,
      orderCode,
      (sz) => `900 ${sz}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`,
      Math.min(bodyH * 0.5, leftW * 0.54) * m.fontMul,
      14 * pxScale,
      leftW - colGap - 4 * pxScale
    );

    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${giantFont}px "Plus Jakarta Sans", "JetBrains Mono", sans-serif`;
    const codeCenterY = bodyTop + bodyH * 0.41;
    ctx.fillText(orderCode, leftCenterX, codeCenterY);

    const arrivalText = `คนขับมาถึงในเวลา: ${arrivalStr}`;
    const arrivalFont = fitFontSize(
      ctx,
      arrivalText,
      (sz) => `600 ${sz}px "Noto Sans Thai", sans-serif`,
      clamp(bodyH * 0.105, 8 * pxScale, 24 * pxScale) * m.fontMul,
      7 * pxScale,
      leftW - colGap - 4 * pxScale
    );
    ctx.font = `600 ${arrivalFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(arrivalText, leftCenterX, codeCenterY + giantFont * 0.62 + arrivalFont * 0.65);

    if (order.customerName?.trim()) {
      const custText = `ลูกค้า: ${order.customerName.trim()}`;
      const custFont = fitFontSize(
        ctx,
        custText,
        (sz) => `700 ${sz}px "Noto Sans Thai", sans-serif`,
        arrivalFont * 0.95,
        7 * pxScale,
        leftW - colGap - 4 * pxScale
      );
      ctx.font = `700 ${custFont}px "Noto Sans Thai", sans-serif`;
      ctx.fillText(
        custText,
        leftCenterX,
        codeCenterY + giantFont * 0.62 + arrivalFont * 1.9 + 3 * pxScale
      );
    }

    // Right Column: Payment Box (top 36% of bodyH) + Thank-you & 5 Stars filling remaining 64%
    const rightCenterX = rightX + rightW / 2;
    const boxH = clamp(Math.round(bodyH * 0.36), 28 * pxScale, Math.round(bodyH * 0.42));
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2.5, Math.round(contentW / 250));
    ctx.strokeRect(rightX, bodyTop, rightW, boxH);

    const payLabelFont = clamp(Math.round(boxH * 0.27 * m.fontMul), 7.5 * pxScale, 24 * pxScale);
    ctx.fillStyle = '#000000';
    ctx.font = `700 ${payLabelFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('ชำระเงิน:', rightCenterX, bodyTop + boxH * 0.27);

    const payValFont = fitFontSize(
      ctx,
      payMethod,
      (sz) => `900 ${sz}px "Noto Sans Thai", sans-serif`,
      boxH * 0.46 * m.fontMul,
      10 * pxScale,
      rightW - 10 * pxScale
    );
    ctx.font = `900 ${payValFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(payMethod, rightCenterX, bodyTop + boxH * 0.72);

    const thankTop = bodyTop + boxH + clamp(Math.round(bodyH * 0.03), 3 * pxScale, 12 * pxScale);
    const thankH = Math.max(40 * pxScale, bodyBottom - thankTop);

    const t1Font = fitFontSize(
      ctx,
      'ขอบคุณที่ใช้บริการ',
      (sz) => `900 ${sz}px "Noto Sans Thai", sans-serif`,
      clamp(thankH * 0.2, 9 * pxScale, 30 * pxScale) * m.fontMul,
      7.5 * pxScale,
      rightW - 4 * pxScale
    );
    const t2Font = fitFontSize(
      ctx,
      'ให้ไรเดอร์ ด้วยนะครับ',
      (sz) => `800 ${sz}px "Noto Sans Thai", sans-serif`,
      clamp(t1Font * 0.84, 7.5 * pxScale, 24 * pxScale),
      6.5 * pxScale,
      rightW - 4 * pxScale
    );
    const starOuterR = clamp(
      Math.round(Math.min(rightW * 0.072, thankH * 0.13) * m.fontMul),
      4.5 * pxScale,
      20 * pxScale
    );
    const starGap = clamp(Math.floor((rightW - 8 * pxScale) / 5), starOuterR * 2.1, starOuterR * 2.8);

    ctx.font = `900 ${t1Font}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('ขอบคุณที่ใช้บริการ', rightCenterX, thankTop + thankH * 0.15);

    ctx.font = `700 ${t2Font}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('หากประทับใจ กด', rightCenterX, thankTop + thankH * 0.37);

    const starsY = thankTop + thankH * 0.61;
    const firstStarX = rightCenterX - starGap * 2;
    ctx.lineWidth = Math.max(2, starOuterR * 0.19);
    for (let i = 0; i < 5; i++) {
      drawOutlineStar(ctx, firstStarX + i * starGap, starsY, starOuterR, starOuterR * 0.45);
    }

    ctx.font = `800 ${t2Font}px "Noto Sans Thai", sans-serif`;
    ctx.fillText('ให้ไรเดอร์ ด้วยนะครับ', rightCenterX, thankTop + thankH * 0.87);
  }

  // Bottom strip inside printable area when items or notes exist
  if (extrasReserveH > 0) {
    const stripTop = bodyBottom + 4 * pxScale;
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = Math.max(2, 1.5 * pxScale);
    ctx.setLineDash([4 * pxScale, 4 * pxScale]);
    ctx.beginPath();
    ctx.moveTo(padX, stripTop);
    ctx.lineTo(width - padX, stripTop);
    ctx.stroke();
    ctx.setLineDash([]);

    const extraFont = clamp(
      Math.round(12.5 * pxScale * clamp(contentW / (540 * pxScale), 0.78, 1.35) * m.fontMul),
      8.5 * pxScale,
      20 * pxScale
    );
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000000';
    let ey = stripTop + Math.round(extraFont * 0.95) + 3 * pxScale;

    if (hasItems) {
      const summaryLine = validItems
        .slice(0, 4)
        .map((i) => `${i.quantity}x ${i.name}`)
        .join(', ');
      const suffix = validItems.length > 4 ? ` (+${validItems.length - 4})` : '';
      const totalQty = validItems.reduce((s, i) => s + i.quantity, 0);
      const netStr =
        order.netTotal !== undefined ? ` · ฿${formatTHB(order.netTotal)}` : '';
      ctx.font = `700 ${extraFont}px "Noto Sans Thai", sans-serif`;
      ctx.fillText(
        `สินค้า (${totalQty} ชิ้น${netStr}): ${summaryLine}${suffix}`,
        padX,
        ey,
        contentW
      );
      ey += Math.round(extraFont * 1.32);
    }
    if (hasNotes) {
      ctx.font = `600 ${extraFont}px "Noto Sans Thai", sans-serif`;
      ctx.fillText(`หมายเหตุ: ${order.notes!.trim()}`, padX, ey, contentW);
    }
  }

  return canvas;
}

/**
 * Render a clean, crisp 16 px/mm GrabFood (#GF) or GrabMart (#GM) Order Ticket or Bag Tag
 * scaled proportionally to fill the target paper width & height edge-to-edge.
 */
export function renderGrabOrderCanvas(
  order: GrabOrderRecord,
  profile?: Partial<ThermalPrinterProfile>,
  formatConfig?: GrabLabelFormatConfig,
  customPapers?: GrabThermalPaperPreset[]
): HTMLCanvasElement {
  if (formatConfig?.documentStyle === 'bag_tag') {
    return renderGrabBagTagCanvas(order, formatConfig, customPapers, profile);
  }

  const m = resolveBagTagTargetMetrics(
    formatConfig || DEFAULT_GRAB_LABEL_FORMAT,
    customPapers || [],
    profile
  );

  const pxPerMm = 16; // 406 DPI
  const pxScale = pxPerMm / 8;
  const widthMm = Math.max(20, m.widthMm);
  const width = Math.round(widthMm * pxPerMm);
  const padX = m.hasExternalComposer
    ? Math.round(0.3 * pxPerMm)
    : Math.round(m.marginXMm * pxPerMm);
  const padY = m.hasExternalComposer
    ? Math.round(0.3 * pxPerMm)
    : Math.round(m.marginYMm * pxPerMm);
  const contentW = Math.max(100, width - padX * 2);

  // Scale typography proportionally to paper width (normalized against 58mm base)
  const widthScale = clamp(widthMm / 58, 0.56, 1.75);
  const baseFontScale = widthScale * m.fontMul * pxScale;
  const lineRatio = profile?.lineSpacing || 1.2;

  const validItems = order.items.filter((it) => it.name.trim().length > 0);

  const measureTicket = (scaleFactor: number) => {
    const probe = document.createElement('canvas');
    probe.width = width;
    probe.height = 100;
    const pCtx = probe.getContext('2d')!;

    const baseFont = Math.max(16, Math.round(17 * scaleFactor));
    const smallFont = Math.max(14, Math.round(13.5 * scaleFactor));
    const titleFont = Math.max(20, Math.round(21 * scaleFactor));
    const giantOrderFont = Math.max(28, Math.round(36 * scaleFactor));
    const badgeH = Math.max(36, Math.round(42 * scaleFactor));
    const lineGap = Math.max(4, Math.round(4.5 * lineRatio * scaleFactor));
    const gap = Math.max(4, Math.round(8 * scaleFactor));

    let y = padY * 2 + badgeH + gap * 1.4;
    y += giantOrderFont + gap * 1.5;
    y += titleFont + gap;
    if (order.customerName) y += baseFont + gap;
    if (order.paymentMethod) y += baseFont + gap;
    y += smallFont + gap * 2;

    const priceReserve = Math.round(82 * (scaleFactor / pxScale));
    const wrappedItems = validItems.map((item) => {
      pCtx.font = `bold ${baseFont}px "Noto Sans Thai", sans-serif`;
      const lines = wrapLines(pCtx, `${item.quantity}x ${item.name}`, Math.max(80, contentW - priceReserve));
      return { item, lines };
    });

    if (wrappedItems.length === 0) {
      y += baseFont + gap * 1.8;
    } else {
      for (const wItem of wrappedItems) {
        y += wItem.lines.length * (baseFont + lineGap);
        if (wItem.item.options) {
          pCtx.font = `${smallFont}px "Noto Sans Thai", sans-serif`;
          y += wrapLines(pCtx, `• ${wItem.item.options}`, contentW - 14).length * (smallFont + 5);
        }
        if (wItem.item.note) {
          pCtx.font = `${smallFont}px "Noto Sans Thai", sans-serif`;
          y += wrapLines(pCtx, `หมายเหตุ: ${wItem.item.note}`, contentW - 14).length * (smallFont + 5);
        }
        y += gap;
      }
    }

    y += gap * 2.2;
    if (order.notes) {
      pCtx.font = `bold ${smallFont}px "Noto Sans Thai", sans-serif`;
      y += wrapLines(pCtx, `หมายเหตุออเดอร์: ${order.notes}`, contentW).length * (smallFont + 6) + gap;
    }
    const totalQty = validItems.reduce((s, it) => s + it.quantity, 0);
    if (totalQty > 0) y += smallFont + gap;
    if (order.subtotal !== undefined) y += baseFont + gap;
    if (order.discount !== undefined && order.discount > 0) y += baseFont + gap;
    if (order.netTotal !== undefined) y += titleFont + gap * 1.4;

    return {
      estY: y,
      baseFont,
      smallFont,
      titleFont,
      giantOrderFont,
      badgeH,
      lineGap,
      gap,
      wrappedItems,
    };
  };

  let layout = measureTicket(baseFontScale);
  const fixedHeightPx =
    m.paperMode === 'label' || m.orientation === 'landscape'
      ? Math.round(m.heightMm * pxPerMm)
      : 0;

  // Shrink slightly if overflowing fixed sticker height; expand cleanly if taller label has space
  if (fixedHeightPx > 0 && layout.estY > fixedHeightPx) {
    const shrink = clamp((fixedHeightPx / layout.estY) * 0.95, 0.45, 1.0);
    layout = measureTicket(baseFontScale * shrink);
  } else if (fixedHeightPx > 0 && layout.estY < fixedHeightPx * 0.72) {
    const grow = clamp(Math.sqrt(fixedHeightPx / layout.estY) * 0.92, 1.0, 1.55);
    const grown = measureTicket(baseFontScale * grow);
    if (grown.estY <= fixedHeightPx) {
      layout = grown;
    }
  }

  const finalHeight =
    fixedHeightPx > 0
      ? Math.max(fixedHeightPx, Math.round(layout.estY))
      : Math.max(Math.round(36 * pxPerMm), Math.round(layout.estY));

  const extraSpace = Math.max(0, finalHeight - layout.estY);
  const extraGap = fixedHeightPx > 0 ? extraSpace / 5 : 0;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let cy = padY + extraGap * 0.3;
  const tagText =
    order.prefixMode === 'CUSTOM' && order.customPrefix?.trim()
      ? order.customPrefix.trim().replace(/-+$/, '').toUpperCase()
      : order.orderType === 'GF'
      ? '#GF  GRAB FOOD'
      : '#GM  GRAB MART';

  // Top Header Box (#GF / #GM) full width
  ctx.fillStyle = '#000000';
  ctx.fillRect(padX, cy, contentW, layout.badgeH);
  ctx.fillStyle = '#FFFFFF';
  const badgeFont = fitFontSize(
    ctx,
    tagText,
    (sz) => `900 ${sz}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`,
    layout.badgeH * 0.62,
    14,
    contentW - 16
  );
  ctx.font = `900 ${badgeFont}px "Plus Jakarta Sans", "Noto Sans Thai", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(tagText, width / 2, cy + layout.badgeH / 2);
  cy += layout.badgeH + layout.gap * 1.4 + extraGap * 0.5;

  // Giant Order Number filling full width
  ctx.fillStyle = '#000000';
  const fittedGiant = fitFontSize(
    ctx,
    getDisplayOrderCode(order),
    (sz) => `900 ${sz}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`,
    layout.giantOrderFont,
    18,
    contentW * 0.96
  );
  ctx.font = `900 ${fittedGiant}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText(getDisplayOrderCode(order), width / 2, cy + fittedGiant / 2);
  cy += fittedGiant + layout.gap * 1.5;

  ctx.font = `800 ${layout.titleFont}px "Noto Sans Thai", sans-serif`;
  ctx.fillText(order.shopName || 'ร้านค้าของฉัน', width / 2, cy + layout.titleFont / 2, contentW);
  cy += layout.titleFont + layout.gap;

  if (order.customerName) {
    ctx.font = `700 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(`ลูกค้า: ${order.customerName}`, width / 2, cy + layout.baseFont / 2, contentW);
    cy += layout.baseFont + layout.gap;
  }

  if (order.paymentMethod) {
    ctx.font = `700 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(`ชำระเงิน: ${order.paymentMethod}`, width / 2, cy + layout.baseFont / 2, contentW);
    cy += layout.baseFont + layout.gap;
  }

  ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
  ctx.fillStyle = '#1E293B';
  ctx.fillText(
    order.driverArrivalTime
      ? `คนขับมาถึงในเวลา: ${order.driverArrivalTime}`
      : order.orderDateTime,
    width / 2,
    cy + layout.smallFont / 2,
    contentW
  );
  cy += layout.smallFont + layout.gap + extraGap * 0.6;

  // Dashed divider
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2, pxScale * 1.5);
  ctx.setLineDash([5 * pxScale, 3.5 * pxScale]);
  ctx.beginPath();
  ctx.moveTo(padX, cy);
  ctx.lineTo(width - padX, cy);
  ctx.stroke();
  ctx.setLineDash([]);
  cy += layout.gap * 1.2 + extraGap * 0.6;

  // Items
  ctx.fillStyle = '#000000';
  if (layout.wrappedItems.length === 0) {
    ctx.font = `600 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('ป้ายติดถุงจัดส่ง (ไม่มีรายการสินค้าย่อย)', width / 2, cy + layout.baseFont / 2, contentW);
    cy += layout.baseFont + layout.gap * 1.4;
  } else {
    for (const wItem of layout.wrappedItems) {
      const item = wItem.item;
      for (let i = 0; i < wItem.lines.length; i++) {
        ctx.font = `700 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(wItem.lines[i], padX, cy + layout.baseFont / 2);
        if (i === 0 && item.totalPrice !== undefined) {
          ctx.textAlign = 'right';
          ctx.font = `800 ${layout.baseFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
          ctx.fillText(`฿${formatTHB(item.totalPrice)}`, width - padX, cy + layout.baseFont / 2);
        }
        cy += layout.baseFont + layout.lineGap;
      }

      if (item.options) {
        ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'left';
        for (const ln of wrapLines(ctx, `  • ${item.options}`, contentW - 14)) {
          ctx.fillText(ln, padX + 6, cy + layout.smallFont / 2);
          cy += layout.smallFont + 5;
        }
        ctx.fillStyle = '#000000';
      }
      if (item.note) {
        ctx.font = `italic ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
        ctx.fillStyle = '#1E293B';
        ctx.textAlign = 'left';
        for (const ln of wrapLines(ctx, `  หมายเหตุ: ${item.note}`, contentW - 14)) {
          ctx.fillText(ln, padX + 6, cy + layout.smallFont / 2);
          cy += layout.smallFont + 5;
        }
        ctx.fillStyle = '#000000';
      }
      cy += layout.gap;
    }
  }

  cy += extraGap * 0.7;
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2, pxScale * 1.5);
  ctx.setLineDash([5 * pxScale, 3.5 * pxScale]);
  ctx.beginPath();
  ctx.moveTo(padX, cy);
  ctx.lineTo(width - padX, cy);
  ctx.stroke();
  ctx.setLineDash([]);
  cy += layout.gap * 1.2 + extraGap * 0.6;

  if (order.notes) {
    ctx.font = `700 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    for (const ln of wrapLines(ctx, `หมายเหตุออเดอร์: ${order.notes}`, contentW)) {
      ctx.fillText(ln, padX, cy + layout.smallFont / 2);
      cy += layout.smallFont + 6;
    }
    cy += layout.gap;
  }

  const totalQty = validItems.reduce((s, it) => s + it.quantity, 0);
  if (totalQty > 0) {
    ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('รวมจำนวนสินค้าทั้งหมด', padX, cy + layout.smallFont / 2);
    ctx.textAlign = 'right';
    ctx.fillText(`${totalQty} ชิ้น`, width - padX, cy + layout.smallFont / 2);
    cy += layout.smallFont + layout.gap;
  }

  if (order.subtotal !== undefined) {
    ctx.font = `700 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('ยอดรวม', padX, cy + layout.baseFont / 2);
    ctx.textAlign = 'right';
    ctx.font = `800 ${layout.baseFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
    ctx.fillText(`฿${formatTHB(order.subtotal)}`, width - padX, cy + layout.baseFont / 2);
    cy += layout.baseFont + layout.gap;
  }

  if (order.discount !== undefined && order.discount > 0) {
    ctx.fillStyle = '#92400E';
    ctx.font = `700 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('ส่วนลด', padX, cy + layout.baseFont / 2);
    ctx.textAlign = 'right';
    ctx.fillText(`-฿${formatTHB(order.discount)}`, width - padX, cy + layout.baseFont / 2);
    cy += layout.baseFont + layout.gap;
    ctx.fillStyle = '#000000';
  }

  if (order.netTotal !== undefined) {
    ctx.font = `900 ${layout.titleFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('ยอดสุทธิ', padX, cy + layout.titleFont / 2);
    ctx.textAlign = 'right';
    ctx.font = `900 ${layout.titleFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
    ctx.fillText(`฿${formatTHB(order.netTotal)}`, width - padX, cy + layout.titleFont / 2);
  }

  return canvas;
}

/**
 * Derive an OrderReceiptRecord directly from a GrabOrderRecord without mutating the source order
 * and without fabricating missing amounts.
 */
export function buildOrderReceiptFromOrder(
  order: GrabOrderRecord,
  options: { paperWidthMm: number; fontScale: number; darknessLevel: OrderReceiptRecord['darknessLevel'] }
): OrderReceiptRecord {
  const missingFields: string[] = [];
  if (!order.orderNumber.trim()) missingFields.push('หมายเลขออเดอร์');
  if (order.items.length === 0) missingFields.push('รายการสินค้า');
  if (!order.customerName?.trim()) missingFields.push('ชื่อผู้รับออเดอร์');
  if (order.netTotal === undefined) missingFields.push('ยอดสุทธิ (ไม่มีข้อมูลต้นทาง)');

  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, '').slice(2, 12);
  return {
    id: `ord-rcpt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    receiptNumber: `${order.orderType}-${stamp}`,
    orderId: order.id,
    orderType: order.orderType,
    orderNumber: order.orderNumber,
    shopName: order.shopName,
    customerName: order.customerName,
    paymentMethod: order.paymentMethod,
    items: order.items.map((it) => ({ ...it })),
    subtotal: order.subtotal,
    discount: order.discount,
    netTotal: order.netTotal,
    notes: order.notes,
    orderDateTime: order.orderDateTime,
    paperWidthMm: options.paperWidthMm,
    fontScale: options.fontScale,
    darknessLevel: options.darknessLevel,
    missingFields,
    createdAt: new Date().toISOString(),
  };
}

/**
 * Render an Order Receipt (distinct from POS tax receipts) at crisp 16 px/mm high-DPI
 * with pure black thermal contrast and automatic scaling to fill any paper size & orientation.
 */
export function renderOrderReceiptCanvas(
  receipt: OrderReceiptRecord,
  profile?: Partial<ThermalPrinterProfile>
): HTMLCanvasElement {
  const pxPerMm = 16;
  const orientation = profile?.orientation || 'portrait';
  const paperMode = profile?.paperMode || 'continuous';

  const rawW = Math.max(20, profile?.paperWidthMm || receipt.paperWidthMm || 58);
  const rawH = Math.max(20, profile?.paperHeightMm || 96);
  const shortSide = Math.min(rawW, rawH);
  const longSide = Math.max(rawW, rawH);
  const pageWidthMm = orientation === 'landscape' ? longSide : shortSide;
  const pageHeightMm = orientation === 'landscape' ? shortSide : longSide;

  const hasExternalComposer = Boolean(profile);
  const extMarginX = hasExternalComposer
    ? Math.min(profile?.marginLeftMm ?? 2, Math.floor(pageWidthMm * 0.2)) +
      Math.min(profile?.marginRightMm ?? 2, Math.floor(pageWidthMm * 0.2))
    : 0;
  const extMarginY = hasExternalComposer
    ? Math.min(profile?.marginTopMm ?? 2, Math.floor(pageHeightMm * 0.2)) +
      Math.min(profile?.marginBottomMm ?? 2, Math.floor(pageHeightMm * 0.2))
    : 0;

  const targetWidthMm = hasExternalComposer ? Math.max(10, pageWidthMm - extMarginX) : pageWidthMm;
  const targetHeightMm = hasExternalComposer ? Math.max(10, pageHeightMm - extMarginY) : pageHeightMm;

  const width = Math.round(targetWidthMm * pxPerMm);
  const pad = hasExternalComposer ? Math.round(0.3 * pxPerMm) : Math.round(2.0 * pxPerMm);
  const padY = hasExternalComposer ? Math.round(0.4 * pxPerMm) : Math.round(2.5 * pxPerMm);
  const contentW = Math.max(100, width - pad * 2);

  const scaleBase =
    (profile?.fontScale || receipt.fontScale || 1.0) * clamp(targetWidthMm / 58, 0.56, 1.65);

  const measureLayout = (scaleFactor: number) => {
    const titleFont = Math.max(18, Math.round(42 * scaleFactor));
    const codeFont = Math.max(20, Math.round(46 * scaleFactor));
    const baseFont = Math.max(14, Math.round(32 * scaleFactor));
    const smallFont = Math.max(12, Math.round(26 * scaleFactor));
    const gap = Math.max(5, Math.round(14 * scaleFactor));

    const probe = document.createElement('canvas');
    const pCtx = probe.getContext('2d')!;
    let estY = padY * 2;
    estY += titleFont + gap * 0.6;
    estY += baseFont + gap * 0.5;
    estY += smallFont + gap * 0.6;
    estY += codeFont + gap * 0.7;
    estY += smallFont + gap * 0.4;
    estY += smallFont + gap * 0.5;
    if (receipt.customerName) estY += smallFont + gap * 0.5;
    if (receipt.paymentMethod) estY += smallFont + gap * 0.5;
    estY += gap * 1.8;

    const priceReserve = Math.round(contentW * 0.3);
    pCtx.font = `700 ${baseFont}px "Noto Sans Thai", sans-serif`;
    const wrappedItems = receipt.items.map((item) => {
      const lines = wrapLines(pCtx, `${item.quantity}x ${item.name}`, Math.max(80, contentW - priceReserve));
      return { item, lines };
    });
    for (const wItem of wrappedItems) {
      estY += wItem.lines.length * (baseFont + Math.round(9 * scaleFactor)) + Math.round(7 * scaleFactor);
      if (wItem.item.options) estY += smallFont + Math.round(7 * scaleFactor);
    }

    estY += gap * 1.8;
    if (receipt.subtotal !== undefined) estY += baseFont + gap * 0.6;
    if (receipt.discount !== undefined && receipt.discount > 0) estY += baseFont + gap * 0.6;
    estY += titleFont + gap;
    if (receipt.notes) estY += smallFont + gap;

    return { estY, titleFont, codeFont, baseFont, smallFont, gap, wrappedItems };
  };

  let layout = measureLayout(scaleBase);
  const fixedLabelHeightPx =
    paperMode === 'label' || orientation === 'landscape' ? Math.round(targetHeightMm * pxPerMm) : 0;
  if (fixedLabelHeightPx > 0 && layout.estY > fixedLabelHeightPx) {
    const shrink = Math.max(0.45, (fixedLabelHeightPx / layout.estY) * 0.95);
    layout = measureLayout(scaleBase * shrink);
  } else if (fixedLabelHeightPx > 0 && layout.estY < fixedLabelHeightPx * 0.78) {
    const grow = clamp(Math.sqrt(fixedLabelHeightPx / layout.estY) * 0.92, 1.0, 1.48);
    const grown = measureLayout(scaleBase * grow);
    if (grown.estY <= fixedLabelHeightPx) {
      layout = grown;
    }
  }

  const finalHeight =
    fixedLabelHeightPx > 0
      ? Math.max(fixedLabelHeightPx, Math.round(layout.estY))
      : Math.max(Math.round(36 * pxPerMm), Math.round(layout.estY));

  const extraSpace = Math.max(0, finalHeight - layout.estY);
  const extraGap = fixedLabelHeightPx > 0 ? extraSpace / 5 : 0;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  let cy = padY + extraGap * 0.4;
  ctx.fillStyle = '#000000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  ctx.font = `900 ${layout.titleFont}px "Noto Sans Thai", sans-serif`;
  ctx.fillText(receipt.shopName || 'ร้านค้าของฉัน', width / 2, cy + layout.titleFont / 2, contentW);
  cy += layout.titleFont + layout.gap * 0.6;

  const subtitle =
    receipt.orderType === 'GF'
      ? 'ใบเสร็จออเดอร์ #GF (GrabFood)'
      : 'ใบเสร็จออเดอร์ #GM (GrabMart)';
  ctx.font = `800 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
  ctx.fillText(subtitle, width / 2, cy + layout.baseFont / 2, contentW);
  cy += layout.baseFont + layout.gap * 0.5;

  ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
  ctx.fillStyle = '#1E293B';
  ctx.fillText('ใบสรุปรายการออเดอร์ (ไม่ใช่ใบกำกับภาษี)', width / 2, cy + layout.smallFont / 2, contentW);
  cy += layout.smallFont + layout.gap * 0.6;

  ctx.fillStyle = '#000000';
  ctx.font = `900 ${layout.codeFont}px "JetBrains Mono", "Plus Jakarta Sans", sans-serif`;
  ctx.fillText(`#${receipt.orderNumber.replace(/^#/, '') || '---'}`, width / 2, cy + layout.codeFont / 2, contentW);
  cy += layout.codeFont + layout.gap * 0.6;

  ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
  ctx.fillText(`เลขใบเสร็จ: ${receipt.receiptNumber}`, width / 2, cy + layout.smallFont / 2, contentW);
  cy += layout.smallFont + layout.gap * 0.4;
  ctx.fillText(`วันที่: ${receipt.orderDateTime}`, width / 2, cy + layout.smallFont / 2, contentW);
  cy += layout.smallFont + layout.gap * 0.5;
  if (receipt.customerName) {
    ctx.fillText(`ผู้รับ: ${receipt.customerName}`, width / 2, cy + layout.smallFont / 2, contentW);
    cy += layout.smallFont + layout.gap * 0.5;
  }
  if (receipt.paymentMethod) {
    ctx.font = `700 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
    ctx.fillText(`ชำระเงิน: ${receipt.paymentMethod}`, width / 2, cy + layout.smallFont / 2, contentW);
    cy += layout.smallFont + layout.gap * 0.5;
  }

  cy += extraGap * 0.4;
  // Crisp solid divider
  ctx.strokeStyle = '#000000';
  ctx.lineWidth = Math.max(2, Math.round(pxPerMm * 0.16));
  ctx.beginPath();
  ctx.moveTo(pad, Math.round(cy + 4));
  ctx.lineTo(width - pad, Math.round(cy + 4));
  ctx.stroke();
  cy += layout.gap * 1.4 + extraGap * 0.4;

  // Items
  const rowStep = layout.baseFont + Math.round(9 * (layout.baseFont / 32));
  for (const wItem of layout.wrappedItems) {
    for (let i = 0; i < wItem.lines.length; i++) {
      ctx.fillStyle = '#000000';
      ctx.font = `700 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
      ctx.textAlign = 'left';
      ctx.fillText(wItem.lines[i], pad, cy + layout.baseFont / 2);
      if (i === 0) {
        ctx.textAlign = 'right';
        ctx.font = `800 ${layout.baseFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
        const priceTxt =
          wItem.item.totalPrice !== undefined
            ? `฿${formatTHB(wItem.item.totalPrice)}`
            : wItem.item.unitPrice !== undefined
            ? `฿${formatTHB(wItem.item.unitPrice * wItem.item.quantity)}`
            : '-';
        ctx.fillText(priceTxt, width - pad, cy + layout.baseFont / 2);
      }
      cy += rowStep;
    }
    if (wItem.item.options) {
      ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
      ctx.fillStyle = '#1E293B';
      ctx.textAlign = 'left';
      ctx.fillText(`  • ${wItem.item.options}`, pad + Math.round(pxPerMm * 0.5), cy + layout.smallFont / 2, contentW - 12);
      ctx.fillStyle = '#000000';
      cy += layout.smallFont + Math.round(7 * (layout.smallFont / 26));
    }
    cy += Math.round(layout.gap * 0.35);
  }

  cy += extraGap * 0.4;
  ctx.setLineDash([Math.round(pxPerMm * 0.7), Math.round(pxPerMm * 0.45)]);
  ctx.beginPath();
  ctx.moveTo(pad, Math.round(cy + 4));
  ctx.lineTo(width - pad, Math.round(cy + 4));
  ctx.stroke();
  ctx.setLineDash([]);
  cy += layout.gap * 1.4 + extraGap * 0.4;

  if (receipt.subtotal !== undefined) {
    ctx.fillStyle = '#000000';
    ctx.font = `600 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('ยอดรวม', pad, cy + layout.baseFont / 2);
    ctx.textAlign = 'right';
    ctx.font = `700 ${layout.baseFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
    ctx.fillText(`฿${formatTHB(receipt.subtotal)}`, width - pad, cy + layout.baseFont / 2);
    cy += layout.baseFont + layout.gap * 0.6;
  }

  if (receipt.discount !== undefined && receipt.discount > 0) {
    ctx.fillStyle = '#92400E';
    ctx.font = `600 ${layout.baseFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('ส่วนลด', pad, cy + layout.baseFont / 2);
    ctx.textAlign = 'right';
    ctx.font = `700 ${layout.baseFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
    ctx.fillText(`-฿${formatTHB(receipt.discount)}`, width - pad, cy + layout.baseFont / 2);
    cy += layout.baseFont + layout.gap * 0.6;
  }

  ctx.fillStyle = '#000000';
  ctx.font = `900 ${layout.titleFont}px "Noto Sans Thai", sans-serif`;
  ctx.textAlign = 'left';
  ctx.fillText('ยอดสุทธิ', pad, cy + layout.titleFont / 2);
  ctx.textAlign = 'right';
  ctx.font = `900 ${layout.titleFont}px "JetBrains Mono", "Noto Sans Thai", sans-serif`;
  ctx.fillText(
    receipt.netTotal !== undefined ? `฿${formatTHB(receipt.netTotal)}` : 'ไม่มีข้อมูลยอดเงิน',
    width - pad,
    cy + layout.titleFont / 2
  );
  cy += layout.titleFont + layout.gap;

  if (receipt.notes) {
    ctx.fillStyle = '#0F172A';
    ctx.font = `600 ${layout.smallFont}px "Noto Sans Thai", sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText(`หมายเหตุ: ${receipt.notes}`, pad, Math.min(finalHeight - padY, cy + layout.smallFont / 2), contentW);
  }

  return canvas;
}
