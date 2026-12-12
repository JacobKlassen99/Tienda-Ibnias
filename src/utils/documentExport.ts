import React from 'react';
import type { PrintableDocument } from '../components/admin/PrintDocumentModal';

export type DocumentShareFormat = 'png' | 'pdf';

export interface ExportedDocumentFile {
  blob: Blob;
  file: File;
  filename: string;
  mimeType: string;
  format: DocumentShareFormat;
}

export type NativeShareOutcome =
  | { status: 'shared' }
  | { status: 'cancelled' }
  | { status: 'gesture_expired'; message: string }
  | { status: 'unsupported'; message: string };

const A4_PORTRAIT_WIDTH_PX = 794;
const A4_LANDSCAPE_WIDTH_PX = 1122;
const MAX_PNG_NATURAL_HEIGHT_PX = 8200;
const MAX_CANVAS_PIXELS = 26_000_000;

function sanitizeFilenameSegment(raw: string, maxLength = 42): string {
  const cleaned = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned) return '';
  return cleaned.slice(0, maxLength).replace(/_+$/g, '');
}

/**
 * Construye un nombre de archivo descriptivo para descargas y compartición.
 * Ejemplos:
 * - Recibo_SU-000319_Arminda.png
 * - Recibo_CP-000031_Wilfred_Hiebert.pdf
 * - Reporte_Sueldos_Noviembre_2026.pdf
 */
export function buildDocumentFilename(
  doc: PrintableDocument,
  ext: DocumentShareFormat
): string {
  if (doc.receipt) {
    const receiptNum = sanitizeFilenameSegment(doc.receiptNumber || '', 24);
    const personLine = doc.receipt.metaLines.find((m) =>
      /^(cliente|trabajador|beneficiario|acreedor)/i.test(m.label.trim())
    );
    const personName = sanitizeFilenameSegment(
      personLine?.value || doc.recipientName || '',
      34
    );
    const titleFallback = sanitizeFilenameSegment(doc.title || 'Recibo', 28) || 'Recibo';
    const parts = ['Recibo', receiptNum || titleFallback, personName].filter(Boolean);
    return `${parts.join('_')}.${ext}`;
  }

  const baseTitle = sanitizeFilenameSegment(doc.title || 'Documento', 42) || 'Documento';
  const contextText = sanitizeFilenameSegment(
    doc.recipientName || doc.subtitle || doc.date || '',
    34
  );
  const parts = [baseTitle, contextText].filter(Boolean);
  return `${parts.join('_')}.${ext}`;
}

const dataUriCache = new Map<string, string>();

async function inlineLocalImages(rootEl: HTMLElement): Promise<void> {
  const imgs = Array.from(rootEl.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src') || '';
      if (!src || src.startsWith('data:')) {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            img.onload = () => resolve();
            img.onerror = () => resolve();
          });
        }
        return;
      }
      try {
        let dataUrl = dataUriCache.get(src);
        if (!dataUrl) {
          const resp = await fetch(src, { cache: 'force-cache' });
          if (resp.ok) {
            const blob = await resp.blob();
            dataUrl = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result || ''));
              reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
              reader.readAsDataURL(blob);
            });
            if (dataUrl) dataUriCache.set(src, dataUrl);
          }
        }
        if (dataUrl) {
          img.setAttribute('src', dataUrl);
        }
      } catch {
        // Ignorar errores de carga y esperar decode normal
      }
      if (typeof img.decode === 'function') {
        try {
          await img.decode();
        } catch {
          // Ignorar errores de decodificación
        }
      }
    })
  );
}

function resolveSheetWidthPx(doc: PrintableDocument): number {
  return doc.format !== 'half-a4' && doc.orientation === 'landscape'
    ? A4_LANDSCAPE_WIDTH_PX
    : A4_PORTRAIT_WIDTH_PX;
}

async function renderDocumentToOffscreenHost(doc: PrintableDocument): Promise<{
  host: HTMLDivElement;
  sheetNode: HTMLElement;
  widthPx: number;
  cleanup: () => void;
}> {
  const [{ createRoot }, { PrintableSheetBody }] = await Promise.all([
    import('react-dom/client'),
    import('../components/admin/PrintDocumentModal'),
  ]);

  const widthPx = resolveSheetWidthPx(doc);
  const host = document.createElement('div');
  host.setAttribute('data-doc-export-host', 'true');
  host.style.position = 'fixed';
  host.style.left = '-12000px';
  host.style.top = '0';
  host.style.width = `${widthPx}px`;
  host.style.background = '#ffffff';
  host.style.color = '#000000';
  host.style.pointerEvents = 'none';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  const root = createRoot(host);
  root.render(
    React.createElement(PrintableSheetBody, {
      doc,
      forPreview: false,
    })
  );

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    await document.fonts.ready.catch(() => undefined);
  }
  await inlineLocalImages(host);

  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => resolve());
  });

  const sheetNode = (host.firstElementChild as HTMLElement) || host;

  const cleanup = () => {
    try {
      root.unmount();
    } catch {
      // Ignorar errores al desmontar
    }
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  };

  return { host, sheetNode, widthPx, cleanup };
}

function pickSafePixelRatio(widthPx: number, heightPx: number): number {
  const basePixels = Math.max(1, widthPx * heightPx);
  const ratio2Pixels = basePixels * 4;
  if (ratio2Pixels <= MAX_CANVAS_PIXELS && heightPx * 2 <= 16000) {
    return 2;
  }
  const ratio15Pixels = basePixels * 2.25;
  if (ratio15Pixels <= MAX_CANVAS_PIXELS) {
    return 1.5;
  }
  return 1;
}

/**
 * Encuentra una línea horizontal mayormente blanca cerca del límite de página
 * para evitar cortar texto por la mitad en documentos PDF multipágina.
 */
function findCleanRowBreakY(
  ctx: CanvasRenderingContext2D,
  canvasWidth: number,
  targetY: number,
  minY: number,
  maxY: number
): number {
  const searchTop = Math.max(minY, Math.floor(targetY - 48));
  const searchBottom = Math.min(maxY, Math.floor(targetY + 8));
  if (searchBottom <= searchTop) return targetY;

  const sampleWidth = Math.max(1, Math.min(canvasWidth, 1600));
  const stepX = Math.max(1, Math.floor(sampleWidth / 240));

  for (let y = Math.floor(targetY); y >= searchTop; y -= 2) {
    const rowData = ctx.getImageData(0, y, canvasWidth, 1).data;
    let nonWhite = 0;
    for (let x = 0; x < canvasWidth; x += stepX) {
      const idx = x * 4;
      const r = rowData[idx];
      const g = rowData[idx + 1];
      const b = rowData[idx + 2];
      if (r < 245 || g < 245 || b < 245) {
        nonWhite += 1;
        if (nonWhite > 2) break;
      }
    }
    if (nonWhite <= 2) {
      return y;
    }
  }
  return targetY;
}

/**
 * Genera una imagen PNG de alta nitidez y fondo blanco para cualquier documento imprimible.
 */
export async function generateDocumentPng(doc: PrintableDocument): Promise<ExportedDocumentFile> {
  const { sheetNode, widthPx, cleanup } = await renderDocumentToOffscreenHost(doc);
  try {
    const heightPx = Math.max(sheetNode.scrollHeight, sheetNode.offsetHeight, 200);
    if (heightPx > MAX_PNG_NATURAL_HEIGHT_PX) {
      throw new Error(
        'Este documento es demasiado largo para guardarse como una sola imagen PNG legible. Seleccione «Guardar PDF» o «Documento PDF».'
      );
    }

    const htmlToImage = await import('html-to-image');
    const pixelRatio = pickSafePixelRatio(widthPx, heightPx);

    const blob = await htmlToImage.toBlob(sheetNode, {
      backgroundColor: '#ffffff',
      width: widthPx,
      height: heightPx,
      pixelRatio,
      cacheBust: false,
      style: {
        width: `${widthPx}px`,
        margin: '0',
      },
    });

    if (!blob || blob.size === 0) {
      throw new Error(
        'No se pudo generar la imagen PNG completa. Pruebe exportar como Documento PDF.'
      );
    }

    const filename = buildDocumentFilename(doc, 'png');
    const file = new File([blob], filename, { type: 'image/png' });
    return {
      blob,
      file,
      filename,
      mimeType: 'image/png',
      format: 'png',
    };
  } finally {
    cleanup();
  }
}

/**
 * Genera un archivo PDF real (.pdf) respetando el formato media hoja A4, A4 vertical u horizontal.
 */
export async function generateDocumentPdf(doc: PrintableDocument): Promise<ExportedDocumentFile> {
  const { sheetNode, widthPx, cleanup } = await renderDocumentToOffscreenHost(doc);
  try {
    const heightPx = Math.max(sheetNode.scrollHeight, sheetNode.offsetHeight, 200);
    const [htmlToImage, { jsPDF }] = await Promise.all([
      import('html-to-image'),
      import('jspdf'),
    ]);

    const pixelRatio = pickSafePixelRatio(widthPx, heightPx);
    const fullCanvas = await htmlToImage.toCanvas(sheetNode, {
      backgroundColor: '#ffffff',
      width: widthPx,
      height: heightPx,
      pixelRatio,
      cacheBust: false,
      style: {
        width: `${widthPx}px`,
        margin: '0',
      },
    });

    const isLandscape = doc.format !== 'half-a4' && doc.orientation === 'landscape';
    const pageWidthMm = isLandscape ? 297 : 210;
    const totalImgHeightMm = (fullCanvas.height / fullCanvas.width) * pageWidthMm;
    const isHalfA4Fit = doc.format === 'half-a4' && totalImgHeightMm <= 148;
    const pageHeightMm = isHalfA4Fit ? 148 : isLandscape ? 210 : 297;

    const pdf = new jsPDF({
      orientation: isLandscape ? 'landscape' : 'portrait',
      unit: 'mm',
      format: isHalfA4Fit ? [210, 148] : 'a4',
      compress: true,
    });

    if (totalImgHeightMm <= pageHeightMm + 0.5) {
      const renderHeight = Math.min(totalImgHeightMm, pageHeightMm);
      const dataUrl = fullCanvas.toDataURL('image/png');
      pdf.addImage(dataUrl, 'PNG', 0, 0, pageWidthMm, renderHeight, undefined, 'FAST');
    } else {
      const ctx = fullCanvas.getContext('2d');
      const marginTopBottomMm = 5;
      const printablePageHeightMm = pageHeightMm - marginTopBottomMm * 2;
      const pxPerMm = fullCanvas.width / pageWidthMm;
      const sliceMaxPx = Math.max(120, Math.floor(printablePageHeightMm * pxPerMm));

      let currentY = 0;
      let pageIndex = 0;

      while (currentY < fullCanvas.height - 2) {
        const rawEndY = Math.min(fullCanvas.height, currentY + sliceMaxPx);
        const endY =
          rawEndY < fullCanvas.height && ctx
            ? findCleanRowBreakY(ctx, fullCanvas.width, rawEndY, currentY + 80, fullCanvas.height)
            : rawEndY;

        const sliceH = Math.max(1, endY - currentY);
        const sliceCanvas = document.createElement('canvas');
        sliceCanvas.width = fullCanvas.width;
        sliceCanvas.height = sliceH;
        const sliceCtx = sliceCanvas.getContext('2d');
        if (sliceCtx) {
          sliceCtx.fillStyle = '#ffffff';
          sliceCtx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
          sliceCtx.drawImage(
            fullCanvas,
            0,
            currentY,
            fullCanvas.width,
            sliceH,
            0,
            0,
            fullCanvas.width,
            sliceH
          );
        }

        if (pageIndex > 0) {
          pdf.addPage('a4', isLandscape ? 'landscape' : 'portrait');
        }
        const sliceHeightMm = (sliceH / fullCanvas.width) * pageWidthMm;
        const sliceDataUrl = sliceCanvas.toDataURL('image/png');
        pdf.addImage(
          sliceDataUrl,
          'PNG',
          0,
          pageIndex === 0 ? 0 : marginTopBottomMm,
          pageWidthMm,
          sliceHeightMm,
          undefined,
          'FAST'
        );

        currentY = endY;
        pageIndex += 1;
      }
    }

    const blob = pdf.output('blob');
    const filename = buildDocumentFilename(doc, 'pdf');
    const file = new File([blob], filename, { type: 'application/pdf' });
    return {
      blob,
      file,
      filename,
      mimeType: 'application/pdf',
      format: 'pdf',
    };
  } finally {
    cleanup();
  }
}

export function downloadBlobFile(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 4000);
}

export function supportsNativeFileShare(file?: File): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  if (file && typeof navigator.canShare === 'function') {
    try {
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  }
  return typeof navigator.canShare === 'function';
}

export async function tryShareFileNatively(
  exported: ExportedDocumentFile,
  title: string
): Promise<NativeShareOutcome> {
  if (!supportsNativeFileShare(exported.file)) {
    return {
      status: 'unsupported',
      message: 'Este navegador no permite adjuntar archivos directamente desde la página.',
    };
  }

  try {
    await navigator.share({
      files: [exported.file],
      title,
      text: title,
    });
    return { status: 'shared' };
  } catch (err: unknown) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { status: 'cancelled' };
    }
    if (err instanceof DOMException && err.name === 'NotAllowedError') {
      return {
        status: 'gesture_expired',
        message: 'El archivo está listo. Toque «Compartir ahora» para abrir las opciones de envío.',
      };
    }
    return {
      status: 'unsupported',
      message: 'No se pudo abrir la hoja de compartir nativa en este dispositivo.',
    };
  }
}
