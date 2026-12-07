import { jsPDF } from 'jspdf';
import { LabelDesign } from '../types/label';
import { renderBarcodeDataUrl, renderQRDataUrl } from './barcodeUtils';
import { triggerFileDownload } from './exportUtils';
import { resolveLabelElementDisplayText } from './labelTemplates';

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('โหลดรูปภาพไม่สำเร็จ'));
    img.src = src;
  });
}

/**
 * Render a LabelDesign at crisp print DPI (default 11.81 px/mm ≈ 300 DPI for image export,
 * or 8 px/mm ≈ 203 DPI for thermal Bluetooth label printers).
 */
export async function renderLabelToCanvas(
  design: LabelDesign,
  pxPerMm = 11.811
): Promise<HTMLCanvasElement> {
  const widthPx = Math.max(40, Math.round(design.widthMm * pxPerMm));
  const heightPx = Math.max(40, Math.round(design.heightMm * pxPerMm));

  const canvas = document.createElement('canvas');
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('ไม่สามารถสร้าง Canvas ป้ายสินค้าได้');

  // Crisp white label background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, widthPx, heightPx);

  for (const el of design.elements) {
    const x = el.xMm * pxPerMm;
    const y = el.yMm * pxPerMm;
    const w = Math.max(1, el.widthMm * pxPerMm);
    const h = Math.max(1, el.heightMm * pxPerMm);

    ctx.save();
    const cx = x + w / 2;
    const cy = y + h / 2;
    ctx.translate(cx, cy);
    if (el.rotation) {
      ctx.rotate((el.rotation * Math.PI) / 180);
    }
    ctx.translate(-w / 2, -h / 2);

    if (el.type === 'rect') {
      if (el.backgroundColor) {
        ctx.fillStyle = el.backgroundColor;
        ctx.fillRect(0, 0, w, h);
      }
      if ((el.borderWidthMm ?? 0.4) > 0) {
        ctx.strokeStyle = el.borderColor || el.color || '#0F172A';
        ctx.lineWidth = Math.max(1, (el.borderWidthMm ?? 0.4) * pxPerMm);
        ctx.strokeRect(0, 0, w, h);
      }
    } else if (el.type === 'line') {
      ctx.strokeStyle = el.color || '#0F172A';
      ctx.lineWidth = Math.max(1, (el.lineWidthMm ?? 0.4) * pxPerMm);
      ctx.beginPath();
      ctx.moveTo(0, h / 2);
      ctx.lineTo(w, h / 2);
      ctx.stroke();
    } else if (el.type === 'text') {
      const displayText = resolveLabelElementDisplayText(el, design.productInfo);
      const fontPt = el.fontSizePt || 10;
      const fontSizePx = (fontPt * 25.4) / 72 * pxPerMm;
      const weight = el.fontWeight === 'bold' ? 'bold' : 'normal';
      const style = el.fontStyle === 'italic' ? 'italic' : 'normal';
      const family = el.fontFamily || '"Noto Sans Thai", "Plus Jakarta Sans", sans-serif';
      ctx.font = `${style} ${weight} ${fontSizePx}px ${family}`;
      ctx.fillStyle = el.color || '#0F172A';
      ctx.textBaseline = 'middle';

      const align = el.textAlign || 'left';
      ctx.textAlign = align;
      const textX = align === 'center' ? w / 2 : align === 'right' ? w : 0;

      // Simple word/line wrap
      const words = displayText.split(/\s+/);
      const lines: string[] = [];
      let current = '';
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width <= w || !current) {
          current = test;
        } else {
          lines.push(current);
          current = word;
        }
      }
      if (current) lines.push(current);

      const lineSpacing = Math.max(0.9, Math.min(2.2, el.lineHeight || 1.15));
      const lineStep = fontSizePx * lineSpacing;
      const totalTextH = lines.length * lineStep;
      let startY = Math.max(fontSizePx / 2, (h - totalTextH) / 2 + lineStep / 2);
      for (const line of lines) {
        ctx.fillText(line, textX, startY, w);
        startY += lineStep;
      }
    } else if (el.type === 'barcode') {
      const val =
        el.productFieldKey && design.productInfo[el.productFieldKey]
          ? design.productInfo[el.productFieldKey]
          : el.barcodeValue || design.productInfo.barcode || '8850123456788';
      const fmt = el.barcodeFormat || 'EAN13';
      const res = renderBarcodeDataUrl(fmt, val, el.color || '#000000');
      if (res.ok && res.dataUrl) {
        try {
          const img = await loadImageElement(res.dataUrl);
          ctx.drawImage(img, 0, 0, w, h);
        } catch {
          // Ignore image load failure
        }
      }
    } else if (el.type === 'qrcode') {
      const val =
        el.productFieldKey && design.productInfo[el.productFieldKey]
          ? design.productInfo[el.productFieldKey]
          : el.qrValue || design.productInfo.qrValue || design.productInfo.productName;
      const res = await renderQRDataUrl(val, el.color || '#000000', Math.max(128, Math.round(Math.max(w, h))));
      if (res.ok && res.dataUrl) {
        try {
          const img = await loadImageElement(res.dataUrl);
          const side = Math.min(w, h);
          ctx.drawImage(img, (w - side) / 2, (h - side) / 2, side, side);
        } catch {
          // Ignore
        }
      }
    } else if (el.type === 'image' && el.imageDataUrl) {
      try {
        const img = await loadImageElement(el.imageDataUrl);
        ctx.drawImage(img, 0, 0, w, h);
      } catch {
        // Ignore
      }
    }

    ctx.restore();
  }

  return canvas;
}

export async function exportLabelAsPNG(design: LabelDesign): Promise<void> {
  const canvas = await renderLabelToCanvas(design, 11.811); // 300 DPI
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ PNG ได้');
  const safeName = (design.name || 'label').replace(/[^\w\u0E00-\u0E7F-]+/g, '-');
  triggerFileDownload(blob, `${safeName}-${design.widthMm}x${design.heightMm}mm.png`);
}

export async function exportLabelAsJPG(design: LabelDesign): Promise<void> {
  const canvas = await renderLabelToCanvas(design, 11.811); // 300 DPI
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.96));
  if (!blob) throw new Error('ไม่สามารถสร้างไฟล์ JPG ได้');
  const safeName = (design.name || 'label').replace(/[^\w\u0E00-\u0E7F-]+/g, '-');
  triggerFileDownload(blob, `${safeName}-${design.widthMm}x${design.heightMm}mm.jpg`);
}

export async function exportLabelAsPDF(design: LabelDesign, copies = 1): Promise<void> {
  const canvas = await renderLabelToCanvas(design, 11.811);
  const imgData = canvas.toDataURL('image/png');
  const orientation = design.widthMm >= design.heightMm ? 'landscape' : 'portrait';
  const doc = new jsPDF({
    orientation,
    unit: 'mm',
    format: [design.widthMm, design.heightMm],
  });

  const totalCopies = Math.max(1, Math.min(100, Math.round(copies)));
  for (let i = 0; i < totalCopies; i++) {
    if (i > 0) doc.addPage([design.widthMm, design.heightMm], orientation);
    doc.addImage(imgData, 'PNG', 0, 0, design.widthMm, design.heightMm, undefined, 'FAST');
  }

  const safeName = (design.name || 'label').replace(/[^\w\u0E00-\u0E7F-]+/g, '-');
  doc.save(`${safeName}-${design.widthMm}x${design.heightMm}mm.pdf`);
}
