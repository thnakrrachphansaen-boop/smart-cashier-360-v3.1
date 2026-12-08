import { jsPDF } from 'jspdf';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { ThermalPrinterProfile } from '../types/printer';
import { DARKNESS_PRESETS } from './printerStorage';

export interface EffectivePaperDimensions {
  pageWidthMm: number;
  pageHeightMm: number;
  printableWidthMm: number;
  printableHeightMm: number;
  marginLeftMm: number;
  marginRightMm: number;
  marginTopMm: number;
  marginBottomMm: number;
}

export function getEffectivePaperDimensions(
  profile: ThermalPrinterProfile,
  sourceAspectRatio?: number
): EffectivePaperDimensions {
  const shortSide = Math.min(profile.paperWidthMm, profile.paperHeightMm);
  const longSide = Math.max(profile.paperWidthMm, profile.paperHeightMm);

  let pageWidthMm = profile.paperWidthMm;
  let pageHeightMm = profile.paperHeightMm;

  if (profile.orientation === 'landscape') {
    pageWidthMm = longSide;
    pageHeightMm = shortSide;
  } else {
    pageWidthMm = shortSide;
    pageHeightMm = longSide;
  }

  const marginLeftMm = Math.min(profile.marginLeftMm, Math.floor(pageWidthMm * 0.2));
  const marginRightMm = Math.min(profile.marginRightMm, Math.floor(pageWidthMm * 0.2));
  const marginTopMm = Math.min(profile.marginTopMm, Math.floor(pageHeightMm * 0.2));
  const marginBottomMm = Math.min(profile.marginBottomMm, Math.floor(pageHeightMm * 0.2));

  const printableWidthMm = Math.max(10, pageWidthMm - marginLeftMm - marginRightMm);

  // For continuous thermal rolls in portrait mode, adjust height dynamically so long receipts aren't squished
  if (
    profile.paperMode === 'continuous' &&
    profile.orientation === 'portrait' &&
    sourceAspectRatio &&
    sourceAspectRatio > 0
  ) {
    const naturalHeightMm = printableWidthMm / sourceAspectRatio;
    pageHeightMm = Math.max(36, Math.ceil(naturalHeightMm + marginTopMm + marginBottomMm));
  }

  const printableHeightMm = Math.max(10, pageHeightMm - marginTopMm - marginBottomMm);

  return {
    pageWidthMm,
    pageHeightMm,
    printableWidthMm,
    printableHeightMm,
    marginLeftMm,
    marginRightMm,
    marginTopMm,
    marginBottomMm,
  };
}

/**
 * Compose any source canvas onto a target thermal paper canvas honoring margins,
 * orientation, auto-fit scaling, aspect ratio, and visual darkness contrast.
 */
export function composeCanvasForThermalProfile(
  sourceCanvas: HTMLCanvasElement,
  profile: ThermalPrinterProfile,
  pxPerMm = 12
): {
  canvas: HTMLCanvasElement;
  dims: EffectivePaperDimensions;
  clippedWarning?: string;
} {
  const srcRatio = sourceCanvas.width / Math.max(1, sourceCanvas.height);
  const dims = getEffectivePaperDimensions(profile, srcRatio);

  const pageW = Math.max(48, Math.round(dims.pageWidthMm * pxPerMm));
  const pageH = Math.max(48, Math.round(dims.pageHeightMm * pxPerMm));
  const printX = Math.round(dims.marginLeftMm * pxPerMm);
  const printY = Math.round(dims.marginTopMm * pxPerMm);
  const printW = Math.max(20, Math.round(dims.printableWidthMm * pxPerMm));
  const printH = Math.max(20, Math.round(dims.printableHeightMm * pxPerMm));

  const out = document.createElement('canvas');
  out.width = pageW;
  out.height = pageH;
  const ctx = out.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas สำหรับจัดหน้าพิมพ์ได้');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, pageW, pageH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let drawW = sourceCanvas.width;
  let drawH = sourceCanvas.height;

  if (profile.autoFitMode === 'fit_width') {
    drawW = printW;
    drawH = profile.maintainAspectRatio ? drawW / srcRatio : printH;
  } else if (profile.autoFitMode === 'fit_height') {
    drawH = printH;
    drawW = profile.maintainAspectRatio ? drawH * srcRatio : printW;
  } else if (profile.autoFitMode === 'fit_printable' || profile.autoFitMode === 'auto_scale') {
    const scaleX = printW / sourceCanvas.width;
    const scaleY = printH / sourceCanvas.height;
    const targetRatio = printW / Math.max(1, printH);
    const ratioDiff = Math.abs(srcRatio - targetRatio) / targetRatio;
    if (profile.maintainAspectRatio && ratioDiff > 0.03) {
      const s =
        Math.min(scaleX, scaleY) * (profile.autoFitMode === 'auto_scale' ? profile.imageScale : 1);
      drawW = sourceCanvas.width * s;
      drawH = sourceCanvas.height * s;
    } else {
      // Exact full-area fill when not preserving mismatched aspect or when ratios already match closely
      const scaleMul = profile.autoFitMode === 'auto_scale' ? profile.imageScale : 1;
      drawW = printW * scaleMul;
      drawH = printH * scaleMul;
    }
  } else {
    // none
    drawW = sourceCanvas.width * profile.imageScale;
    drawH = sourceCanvas.height * profile.imageScale;
  }

  let clippedWarning: string | undefined;
  if (drawW > printW + 2 || drawH > printH + 2) {
    clippedWarning = 'เนื้อหาบางส่วนเกินพื้นที่พิมพ์จริง แนะนำเลือกโหมด Fit to Printable Area หรือปรับระยะขอบ';
  }
  if (dims.pageWidthMm > profile.maxSupportedWidthMm) {
    clippedWarning = `ความกว้างกระดาษ (${dims.pageWidthMm} มม.) เกินขนาดสูงสุดของเครื่องพิมพ์ที่เลือก (${profile.maxSupportedWidthMm} มม.)`;
  }

  const dx =
    profile.textAlign === 'center'
      ? printX + (printW - drawW) / 2
      : profile.textAlign === 'right'
      ? printX + (printW - drawW)
      : printX;
  const dy = printY + Math.max(0, (printH - drawH) / 2);

  ctx.save();
  ctx.beginPath();
  ctx.rect(printX, printY, printW, printH);
  ctx.clip();
  ctx.drawImage(sourceCanvas, dx, dy, drawW, drawH);
  ctx.restore();

  // Apply preview darkness/contrast feedback matching darknessLevel & densityLevel
  const preset = DARKNESS_PRESETS[profile.darknessLevel] || DARKNESS_PRESETS.normal;
  if (profile.darknessLevel !== 'normal' || profile.densityLevel !== 3) {
    const imgData = ctx.getImageData(0, 0, pageW, pageH);
    const data = imgData.data;
    const gamma =
      profile.darknessLevel === 'light'
        ? 0.72
        : profile.darknessLevel === 'dark'
        ? 1.32
        : profile.darknessLevel === 'extra_dark'
        ? 1.65
        : 1.0;
    const densityBoost = 1 + (profile.densityLevel - 3) * 0.1;
    const effectiveGamma = gamma * densityBoost;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > 250 && data[i + 1] > 250 && data[i + 2] > 250) continue;
      if (effectiveGamma > 1) {
        data[i] = Math.max(0, Math.round(data[i] / effectiveGamma));
        data[i + 1] = Math.max(0, Math.round(data[i + 1] / effectiveGamma));
        data[i + 2] = Math.max(0, Math.round(data[i + 2] / effectiveGamma));
      } else {
        const lift = 1 - effectiveGamma;
        data[i] = Math.min(255, Math.round(data[i] + (255 - data[i]) * lift));
        data[i + 1] = Math.min(255, Math.round(data[i + 1] + (255 - data[i + 1]) * lift));
        data[i + 2] = Math.min(255, Math.round(data[i + 2] + (255 - data[i + 2]) * lift));
      }
    }
    ctx.putImageData(imgData, 0, 0);
  }
  void preset;

  return { canvas: out, dims, clippedWarning };
}

// Shared file delivery used by every export/share action in the app.
function safeExportName(filename: string): string {
  return filename.replace(/[\\/:*?"<>|]+/g, '-');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('อ่านข้อมูลไฟล์เพื่อบันทึกไม่สำเร็จ'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      if (comma < 0) reject(new Error('แปลงไฟล์เป็น Base64 ไม่สำเร็จ'));
      else resolve(dataUrl.slice(comma + 1));
    };
    reader.readAsDataURL(blob);
  });
}

function announceExport(message: string): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('sc360:export-toast', { detail: { message } }));
  }
}

export async function exportAndSaveFile(
  blob: Blob,
  filename: string,
  mimeType: string = blob.type || 'application/octet-stream'
): Promise<void> {
  if (!blob || blob.size === 0) throw new Error('ไฟล์ว่าง ไม่สามารถบันทึกได้');
  const safeName = safeExportName(filename);
  if (Capacitor.isNativePlatform()) {
    await Filesystem.requestPermissions().catch(() => undefined);
    const savedPath = `SMART-CASHIER-360/${safeName}`;
    await Filesystem.writeFile({
      path: savedPath,
      data: await blobToBase64(blob),
      directory: Directory.Documents,
      recursive: true,
    });
    announceExport(`บันทึก ${safeName} สำเร็จแล้ว: Documents/SMART-CASHIER-360`);
    return;
  }

  const anchorSupportsDownload = typeof document !== 'undefined' && 'download' in document.createElement('a');
  const canShareFiles = typeof navigator !== 'undefined'
    && typeof navigator.share === 'function'
    && (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [new File([blob], safeName, { type: mimeType })] }));
  if (!anchorSupportsDownload && canShareFiles) {
    const file = new File([blob], safeName, { type: mimeType });
    await navigator.share({ files: [file], title: safeName, text: 'ไฟล์จาก SMART CASHIER 360' });
    return;
  }

  const url = URL.createObjectURL(new Blob([blob], { type: mimeType }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = safeName;
  anchor.rel = 'noopener';
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 15000);
  announceExport(`เริ่มดาวน์โหลด ${safeName}`);
}

export async function shareExportedFile(
  blob: Blob,
  filename: string,
  title: string
): Promise<void> {
  if (!blob || blob.size === 0) throw new Error('ไฟล์ว่าง ไม่สามารถแชร์ได้');
  const safeName = safeExportName(filename);
  if (Capacitor.isNativePlatform()) {
    const cachePath = `share/${safeName}`;
    await Filesystem.writeFile({
      path: cachePath,
      data: await blobToBase64(blob),
      directory: Directory.Cache,
      recursive: true,
    });
    const fileUri = await Filesystem.getUri({ directory: Directory.Cache, path: cachePath });
    await Share.share({
      title,
      text: title,
      files: [fileUri.uri],
      dialogTitle: 'แชร์ไฟล์',
    });
    return;
  }

  const file = new File([blob], safeName, { type: blob.type || 'application/octet-stream' });
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const shareData: ShareData = { files: [file], title, text: title };
    if (typeof navigator.canShare !== 'function' || navigator.canShare({ files: [file] })) {
      await navigator.share(shareData);
      return;
    }
  }
  await exportAndSaveFile(blob, safeName, file.type);
}

export async function exportComposedCanvasAsPNG(
  canvas: HTMLCanvasElement,
  fileName: string
): Promise<void> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ PNG ได้');
  await exportAndSaveFile(blob, fileName.endsWith('.png') ? fileName : `${fileName}.png`, 'image/png');
}

export async function exportComposedCanvasAsJPG(
  canvas: HTMLCanvasElement,
  fileName: string
): Promise<void> {
  const flattened = document.createElement('canvas');
  flattened.width = canvas.width;
  flattened.height = canvas.height;
  const context = flattened.getContext('2d');
  if (!context) throw new Error('ไม่สามารถเตรียมพื้นหลัง JPG ได้');
  context.fillStyle = '#FFFFFF';
  context.fillRect(0, 0, flattened.width, flattened.height);
  context.drawImage(canvas, 0, 0);
  const blob = await new Promise<Blob | null>((resolve) =>
    flattened.toBlob(resolve, 'image/jpeg', 0.95)
  );
  if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ JPG ได้');
  await exportAndSaveFile(blob, fileName.endsWith('.jpg') ? fileName : `${fileName}.jpg`, 'image/jpeg');
}

/**
 * Deliver a jsPDF document through the same native-safe file path used by
 * PNG/JPG exports. doc.save() relies on browser downloads and is unreliable
 * inside Android WebView.
 */
export async function exportJsPdfDocument(doc: jsPDF, fileName: string): Promise<void> {
  const pdfBlob = doc.output('blob');
  if (!pdfBlob || pdfBlob.size === 0) throw new Error('ไม่สามารถสร้างไฟล์ PDF ได้');
  await exportAndSaveFile(pdfBlob, fileName.toLowerCase().endsWith('.pdf') ? fileName : `${fileName}.pdf`, 'application/pdf');
}

export async function exportComposedCanvasAsPDF(
  canvas: HTMLCanvasElement,
  widthMm: number,
  heightMm: number,
  copies: number,
  fileName: string
): Promise<void> {
  const imgData = canvas.toDataURL('image/png');
  const orient = widthMm >= heightMm ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation: orient,
    unit: 'mm',
    format: [widthMm, heightMm],
  });
  const totalCopies = Math.max(1, Math.min(100, Math.round(copies)));
  for (let i = 0; i < totalCopies; i++) {
    if (i > 0) doc.addPage([widthMm, heightMm], orient);
    doc.addImage(imgData, 'PNG', 0, 0, widthMm, heightMm, undefined, 'FAST');
  }
  await exportJsPdfDocument(doc, fileName);
}
