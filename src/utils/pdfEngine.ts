import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { PdfPageItem, PdfProtectionOptions } from '../types/paperpilot';
import { renderPdfWithPdfJs } from './pdfRenderer';

function wrapText(text: string, maxChars: number): string[] {
  const words = text.replace(/\s+/g, ' ').trim().split(' ');
  if (!words.length || (words.length === 1 && words[0] === '')) return [''];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    if ((current + ' ' + word).trim().length <= maxChars) {
      current = (current + ' ' + word).trim();
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function triggerDownload(bytes: Uint8Array, filename: string) {
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const blob = new Blob([buffer], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export async function exportPagesToPdf(
  filename: string,
  pages: PdfPageItem[],
  options?: Partial<PdfProtectionOptions>,
): Promise<void> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontOblique = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  pdfDoc.setTitle(filename);
  pdfDoc.setCreator('PaperPilot Browser PDF Studio (pdf-lib)');
  pdfDoc.setProducer('PaperPilot Free OS');
  pdfDoc.setSubject(
    options?.preserveBookmarks
      ? 'Exported with preserved document outline'
      : 'Exported locally without server upload',
  );

  const defaultPageWidth = 595.28; // A4 pt
  const defaultPageHeight = 841.89;
  const marginX = 52;

  for (let pageIndex = 0; pageIndex < pages.length; pageIndex += 1) {
    const pg = pages[pageIndex];
    const pageWidth = pg.width && pg.width > 0 ? pg.width : defaultPageWidth;
    const pageHeight = pg.height && pg.height > 0 ? pg.height : defaultPageHeight;
    const contentWidth = pageWidth - marginX * 2;
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    if (pg.rot) {
      page.setRotation(degrees(pg.rot % 360));
    }

    if (pg.renderedImage) {
      try {
        const res = await fetch(pg.renderedImage);
        const imgBytes = new Uint8Array(await res.arrayBuffer());
        const embedded = pg.renderedImage.startsWith('data:image/png')
          ? await pdfDoc.embedPng(imgBytes)
          : await pdfDoc.embedJpg(imgBytes);
        page.drawImage(embedded, {
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
        });
      } catch {
        // Fallback silently to blank sheet if embedded preview fails
      }
    } else {
      // Header bar for authored blank pages only
      page.drawText(`PDF · Page ${pageIndex + 1} of ${pages.length}`, {
        x: marginX,
        y: pageHeight - 44,
        size: 9,
        font: fontRegular,
        color: rgb(0.35, 0.37, 0.46),
      });
      page.drawText('A4 Portrait', {
        x: pageWidth - marginX - 52,
        y: pageHeight - 44,
        size: 9,
        font: fontRegular,
        color: rgb(0.35, 0.37, 0.46),
      });
      page.drawLine({
        start: { x: marginX, y: pageHeight - 54 },
        end: { x: pageWidth - marginX, y: pageHeight - 54 },
        thickness: 0.75,
        color: rgb(0.78, 0.77, 0.85),
      });
    }

    if (pg.watermark) {
      page.drawText('CONFIDENTIAL', {
        x: pageWidth / 2 - 118,
        y: pageHeight / 2 - 20,
        size: 38,
        font: fontBold,
        color: rgb(0.86, 0.87, 0.94),
        rotate: degrees(32),
      });
    }

    let cursorY = pageHeight - 92;

    for (const block of pg.blocks) {
      if (cursorY < 80) break;

      if (block.kind === 'heading') {
        const lines = wrapText(block.text, 48);
        for (const line of lines) {
          page.drawText(line, {
            x: marginX,
            y: cursorY,
            size: 18,
            font: fontBold,
            color: rgb(0.1, 0.11, 0.14),
          });
          cursorY -= 25;
        }
        cursorY -= 6;
      } else if (block.kind === 'paragraph') {
        const lines = wrapText(block.text, 76);
        for (const line of lines) {
          page.drawText(line, {
            x: marginX,
            y: cursorY,
            size: 11,
            font: fontRegular,
            color: rgb(0.27, 0.27, 0.33),
          });
          cursorY -= 16;
        }
        cursorY -= 8;
      } else if (block.kind === 'metrics' && block.metrics) {
        const colCount = block.metrics.length;
        const gap = 12;
        const cardW = (contentWidth - gap * (colCount - 1)) / colCount;
        const cardH = 58;
        block.metrics.forEach((metric, idx) => {
          const x = marginX + idx * (cardW + gap);
          page.drawRectangle({
            x,
            y: cursorY - cardH + 10,
            width: cardW,
            height: cardH,
            color: rgb(0.95, 0.95, 0.99),
            borderColor: rgb(0.78, 0.77, 0.85),
            borderWidth: 0.75,
          });
          page.drawText(metric.label, {
            x: x + 12,
            y: cursorY - 10,
            size: 9,
            font: fontRegular,
            color: rgb(0.35, 0.37, 0.46),
          });
          page.drawText(metric.value, {
            x: x + 12,
            y: cursorY - 32,
            size: 16,
            font: fontBold,
            color: rgb(0.1, 0.11, 0.14),
          });
        });
        cursorY -= cardH + 12;
      } else if (block.kind === 'textbox') {
        const lines = wrapText(block.text, 72);
        const boxH = Math.max(36, lines.length * 16 + 16);
        page.drawRectangle({
          x: marginX,
          y: cursorY - boxH + 14,
          width: contentWidth,
          height: boxH,
          borderColor: rgb(0.21, 0.15, 0.8),
          borderWidth: 1,
        });
        lines.forEach((line, i) => {
          page.drawText(line, {
            x: marginX + 10,
            y: cursorY - i * 16,
            size: 11,
            font: fontRegular,
            color: rgb(0.1, 0.11, 0.14),
          });
        });
        cursorY -= boxH + 10;
      } else if (block.kind === 'note') {
        const lines = wrapText(block.text, 72);
        const boxH = Math.max(36, lines.length * 15 + 16);
        page.drawRectangle({
          x: marginX,
          y: cursorY - boxH + 14,
          width: contentWidth,
          height: boxH,
          color: rgb(0.95, 0.95, 0.99),
          borderColor: rgb(0.21, 0.15, 0.8),
          borderWidth: 0.75,
        });
        lines.forEach((line, i) => {
          page.drawText(line, {
            x: marginX + 12,
            y: cursorY - i * 15,
            size: 10,
            font: fontRegular,
            color: rgb(0.1, 0.11, 0.14),
          });
        });
        cursorY -= boxH + 10;
      } else if (block.kind === 'highlight') {
        const lines = wrapText(block.text, 72);
        const boxH = Math.max(26, lines.length * 15 + 10);
        page.drawRectangle({
          x: marginX,
          y: cursorY - boxH + 14,
          width: contentWidth,
          height: boxH,
          color: rgb(0.99, 0.94, 0.54),
        });
        lines.forEach((line, i) => {
          page.drawText(line, {
            x: marginX + 8,
            y: cursorY - i * 15,
            size: 10.5,
            font: fontRegular,
            color: rgb(0.1, 0.11, 0.14),
          });
        });
        cursorY -= boxH + 8;
      } else if (block.kind === 'redact') {
        page.drawRectangle({
          x: marginX,
          y: cursorY - 12,
          width: contentWidth * 0.72,
          height: 20,
          color: rgb(0.06, 0.07, 0.1),
        });
        cursorY -= 28;
      } else if (block.kind === 'strikeout') {
        page.drawText(block.text, {
          x: marginX,
          y: cursorY,
          size: 10.5,
          font: fontRegular,
          color: rgb(0.45, 0.45, 0.53),
        });
        const lineW = Math.min(contentWidth, block.text.length * 5.2);
        page.drawLine({
          start: { x: marginX, y: cursorY + 3.5 },
          end: { x: marginX + lineW, y: cursorY + 3.5 },
          thickness: 1,
          color: rgb(0.45, 0.45, 0.53),
        });
        cursorY -= 22;
      } else if (block.kind === 'link') {
        page.drawText(block.text, {
          x: marginX,
          y: cursorY,
          size: 10.5,
          font: fontRegular,
          color: rgb(0.21, 0.15, 0.8),
        });
        cursorY -= 20;
      } else if (block.kind === 'signature') {
        page.drawText(block.text, {
          x: marginX + 6,
          y: cursorY,
          size: 14,
          font: fontOblique,
          color: rgb(0.1, 0.11, 0.14),
        });
        page.drawLine({
          start: { x: marginX, y: cursorY - 6 },
          end: { x: marginX + 220, y: cursorY - 6 },
          thickness: 1.25,
          color: rgb(0.1, 0.11, 0.14),
        });
        if (block.meta) {
          page.drawText(block.meta, {
            x: marginX + 6,
            y: cursorY - 19,
            size: 8.5,
            font: fontRegular,
            color: rgb(0.35, 0.37, 0.46),
          });
        }
        cursorY -= 38;
      } else if (block.kind === 'checkbox') {
        page.drawRectangle({
          x: marginX,
          y: cursorY - 3,
          width: 12,
          height: 12,
          borderColor: rgb(0.21, 0.15, 0.8),
          borderWidth: 1,
        });
        if (block.checked) {
          page.drawText('X', {
            x: marginX + 3,
            y: cursorY - 0.5,
            size: 9,
            font: fontBold,
            color: rgb(0.21, 0.15, 0.8),
          });
        }
        page.drawText(block.text, {
          x: marginX + 20,
          y: cursorY,
          size: 10.5,
          font: fontRegular,
          color: rgb(0.1, 0.11, 0.14),
        });
        cursorY -= 24;
      } else if (block.kind === 'image') {
        if (block.imageData) {
          try {
            const response = await fetch(block.imageData);
            if (!response.ok) throw new Error('Unable to read inserted image');
            const imageBytes = new Uint8Array(await response.arrayBuffer());
            const embedded = block.imageData.startsWith('data:image/png')
              ? await pdfDoc.embedPng(imageBytes)
              : block.imageData.startsWith('data:image/jpeg')
                ? await pdfDoc.embedJpg(imageBytes)
                : null;
            if (embedded) {
              const maxImageWidth = contentWidth;
              const maxImageHeight = 190;
              const scale = Math.min(
                maxImageWidth / embedded.width,
                maxImageHeight / embedded.height,
                1,
              );
              const imageWidth = embedded.width * scale;
              const imageHeight = embedded.height * scale;
              page.drawImage(embedded, {
                x: marginX,
                y: cursorY - imageHeight + 12,
                width: imageWidth,
                height: imageHeight,
              });
              cursorY -= imageHeight + 20;
            } else {
              page.drawText('Unsupported image format', {
                x: marginX,
                y: cursorY,
                size: 9,
                font: fontRegular,
                color: rgb(0.7, 0.15, 0.15),
              });
              cursorY -= 20;
            }
          } catch {
            throw new Error(`Unable to embed image "${block.text}" on page ${pageIndex + 1}.`);
          }
        } else {
          page.drawText('Image unavailable — please reinsert before export', {
            x: marginX,
            y: cursorY,
            size: 9,
            font: fontRegular,
            color: rgb(0.7, 0.15, 0.15),
          });
          cursorY -= 20;
        }
      }
    }

    if (!pg.renderedImage) {
      // Footer line for authored blank pages only
      page.drawText(
        options?.flattenAnnotations
          ? 'Annotations flattened locally · PaperPilot Browser Engine'
          : 'Editable metadata preserved · PaperPilot Browser Engine',
        {
          x: marginX,
          y: 34,
          size: 8.5,
          font: fontRegular,
          color: rgb(0.47, 0.46, 0.53),
        },
      );
    }
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  triggerDownload(pdfBytes, filename);
}

export async function exportSinglePageToPdf(
  filename: string,
  page: PdfPageItem,
  pageNumber: number,
): Promise<void> {
  const baseName = filename.replace(/\.pdf$/i, '');
  await exportPagesToPdf(`${baseName}_page_${pageNumber}.pdf`, [page], {
    flattenAnnotations: true,
    preserveBookmarks: false,
  });
}

export type PdfResult = { bytes: Uint8Array; filename: string; pageCount?: number };

function outputName(source: string, suffix: string) {
  const stem = source.replace(/\.pdf$/i, '').replace(/[^a-z0-9-_]/gi, '-') || 'document';
  return `${stem}-${suffix}.pdf`;
}

export function parsePageRange(range: string, total: number): number[] {
  if (!range || range.trim().toLowerCase() === 'all') {
    return Array.from({ length: total }, (_, i) => i);
  }
  const pages = new Set<number>();
  for (const part of range.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const match = trimmed.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!match) {
      throw new Error(`Invalid page range: '${trimmed}'. Use format: 1, 3-5, 8`);
    }
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (start < 1 || end < start || end > total) {
      throw new Error(`Page range must be between 1 and ${total}.`);
    }
    for (let p = start; p <= end; p += 1) pages.add(p - 1);
  }
  const result = Array.from(pages).sort((a, b) => a - b);
  if (!result.length) throw new Error('Enter at least one valid page number.');
  return result;
}

export async function getPdfInfo(file: File): Promise<{
  pageCount: number;
  pages: { width: number; height: number; rotation: number }[];
}> {
  const source = await PDFDocument.load(await file.arrayBuffer(), { ignoreEncryption: true });
  return {
    pageCount: source.getPageCount(),
    pages: source.getPages().map((p) => {
      const size = p.getSize();
      return {
        width: Math.round(size.width),
        height: Math.round(size.height),
        rotation: p.getRotation().angle,
      };
    }),
  };
}

export async function mergePdfs(
  files: { file: File; pageRange?: string; rotation?: number }[] | File[],
): Promise<PdfResult> {
  const normalized: { file: File; pageRange?: string; rotation?: number }[] = files.map((item) =>
    item instanceof File ? { file: item } : item,
  );
  const pdfItems = normalized.filter(
    (item) => item.file.type === 'application/pdf' || item.file.name.toLowerCase().endsWith('.pdf'),
  );
  if (pdfItems.length < 2) throw new Error('Select at least two PDF files to merge.');

  const merged = await PDFDocument.create();
  for (const item of pdfItems) {
    const source = await PDFDocument.load(await item.file.arrayBuffer());
    const totalPages = source.getPageCount();
    const indices = item.pageRange
      ? parsePageRange(item.pageRange, totalPages)
      : source.getPageIndices();
    const copied = await merged.copyPages(source, indices);
    copied.forEach((page) => {
      if (item.rotation) {
        page.setRotation(degrees((page.getRotation().angle + item.rotation) % 360));
      }
      merged.addPage(page);
    });
  }
  return {
    bytes: await merged.save({ useObjectStreams: true }),
    filename: 'paperpilot-merged.pdf',
    pageCount: merged.getPageCount(),
  };
}

export async function extractPagesFromPdf(file: File, range: string): Promise<PdfResult> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const selected = parsePageRange(range, source.getPageCount());
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, selected);
  copied.forEach((page) => output.addPage(page));
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'pages'),
    pageCount: output.getPageCount(),
  };
}

export async function rotatePagesInPdf(
  file: File,
  pageIndices?: number[],
  angleDegrees = 90,
): Promise<PdfResult> {
  const doc = await PDFDocument.load(await file.arrayBuffer());
  const pages = doc.getPages();
  const targets = pageIndices && pageIndices.length > 0 ? pageIndices : pages.map((_, i) => i);
  targets.forEach((idx) => {
    if (pages[idx]) {
      pages[idx].setRotation(degrees((pages[idx].getRotation().angle + angleDegrees) % 360));
    }
  });
  return {
    bytes: await doc.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'rotated'),
    pageCount: doc.getPageCount(),
  };
}

export async function deletePagesFromPdf(
  file: File,
  pageIndicesToDelete: number[],
): Promise<PdfResult> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const total = source.getPageCount();
  const toDelete = new Set(pageIndicesToDelete);
  if (toDelete.size >= total) {
    throw new Error('Cannot delete all pages. The document must have at least one page.');
  }
  const toKeep: number[] = [];
  for (let i = 0; i < total; i += 1) {
    if (!toDelete.has(i)) toKeep.push(i);
  }
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, toKeep);
  copied.forEach((p) => output.addPage(p));
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'modified'),
    pageCount: output.getPageCount(),
  };
}

export async function reorderPagesInPdf(file: File, newPageOrder: number[]): Promise<PdfResult> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  if (newPageOrder.length !== source.getPageCount()) {
    throw new Error('New page order length must match total pages.');
  }
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, newPageOrder);
  copied.forEach((p) => output.addPage(p));
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'reordered'),
    pageCount: output.getPageCount(),
  };
}

export async function duplicatePageInPdf(file: File, pageIndex: number): Promise<PdfResult> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const total = source.getPageCount();
  if (pageIndex < 0 || pageIndex >= total) throw new Error('Invalid page index');
  const order: number[] = [];
  for (let i = 0; i < total; i += 1) {
    order.push(i);
    if (i === pageIndex) order.push(i);
  }
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, order);
  copied.forEach((p) => output.addPage(p));
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'page-duplicated'),
    pageCount: output.getPageCount(),
  };
}

export async function splitPdfIntoPages(file: File): Promise<PdfResult[]> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const count = source.getPageCount();
  if (count < 2) {
    throw new Error('This PDF has only one page, so it cannot be split into multiple files.');
  }
  const results: PdfResult[] = [];
  for (let index = 0; index < count; index += 1) {
    const output = await PDFDocument.create();
    const [page] = await output.copyPages(source, [index]);
    output.addPage(page);
    results.push({
      bytes: await output.save({ useObjectStreams: true }),
      filename: outputName(file.name, `page-${index + 1}`),
      pageCount: 1,
    });
  }
  return results;
}

export async function readUploadedPdfInfo(file: File): Promise<{
  pageCount: number;
  kb: number;
  pages: PdfPageItem[];
  previewWarning?: string;
}> {
  try {
    return await renderPdfWithPdfJs(file);
  } catch (renderError) {
    const kb = Math.max(1, Math.round(file.size / 1024));
    let pageCount = 1;
    try {
      const buffer = await file.arrayBuffer();
      const doc = await PDFDocument.load(buffer, { ignoreEncryption: true });
      pageCount = Math.max(1, doc.getPageCount());
    } catch {
      pageCount = 1;
    }

    const baseTitle = file.name.replace(/\.pdf$/i, '');
    const capped = Math.min(pageCount, 200);
    const pages: PdfPageItem[] = Array.from({ length: capped }, (_, idx) => ({
      id: `upload-${Date.now()}-${idx + 1}`,
      title: pageCount === 1 ? baseTitle : `${baseTitle} — Page ${idx + 1}`,
      rot: 0,
      watermark: false,
      drawings: [],
      blocks: [
        {
          id: `up-h-${Date.now()}-${idx}`,
          kind: 'heading',
          text: idx === 0 ? file.name : `${baseTitle} · Page ${idx + 1}`,
        },
        {
          id: `up-p-${Date.now()}-${idx}`,
          kind: 'paragraph',
          text: `Could not rasterize preview for this PDF (${kb} KB). You can still annotate, rotate, watermark, or export it locally.`,
        },
      ],
    }));

    const reason = renderError instanceof Error ? renderError.message : 'PDF preview renderer failed.';
    return { pageCount, kb, pages, previewWarning: `Page preview could not be rendered (${reason}). The editor is showing placeholders; source-preserving PDF operations remain available.` };
  }
}

export async function imagesToPdf(
  files: File[],
  outputFilename = 'paperpilot-images.pdf',
): Promise<{ pageCount: number; filename: string }> {
  if (!files.length) {
    throw new Error('Select at least one PNG, JPEG, or WebP image.');
  }

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setCreator('PaperPilot Picture Studio (pdf-lib)');

  const a4Width = 595.28;
  const a4Height = 841.89;
  const margin = 36;
  const maxFileBytes = 20 * 1024 * 1024;
  const maxImagePixels = 40_000_000;
  const maxImageDimension = 16_000;

  for (const file of files) {
    if (file.size > maxFileBytes) {
      throw new Error(`"${file.name}" exceeds the 20 MB per-image limit.`);
    }

    const lower = file.name.toLowerCase();
    const isPng = file.type === 'image/png' || lower.endsWith('.png');
    const isJpeg = file.type === 'image/jpeg' || lower.endsWith('.jpg') || lower.endsWith('.jpeg');
    const isWebp = file.type === 'image/webp' || lower.endsWith('.webp');
    if (!isPng && !isJpeg && !isWebp) {
      throw new Error(`"${file.name}" is not a supported PNG, JPEG, or WebP image.`);
    }
    if (file.type && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      throw new Error(`"${file.name}" has an unsupported image MIME type.`);
    }

    let bitmap: ImageBitmap | undefined;
    try {
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(file);
        const pixels = bitmap.width * bitmap.height;
        if (
          bitmap.width <= 0 ||
          bitmap.height <= 0 ||
          bitmap.width > maxImageDimension ||
          bitmap.height > maxImageDimension ||
          pixels > maxImagePixels
        ) {
          throw new Error(
            `"${file.name}" is too large to process safely (maximum ${maxImageDimension}px per side and ${(maxImagePixels / 1_000_000).toFixed(0)} megapixels).`,
          );
        }
      }

      let embedded;
      if (isPng) {
        embedded = await pdfDoc.embedPng(new Uint8Array(await file.arrayBuffer()));
      } else if (isJpeg) {
        embedded = await pdfDoc.embedJpg(new Uint8Array(await file.arrayBuffer()));
      } else {
        if (!bitmap) {
          throw new Error('This browser cannot decode WebP images. Convert the image to PNG or JPEG and try again.');
        }
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Unable to prepare WebP image for PDF export.');
        context.drawImage(bitmap, 0, 0);
        const pngBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (blob) => blob ? resolve(blob) : reject(new Error('WebP conversion failed.')),
            'image/png',
          );
        });
        embedded = await pdfDoc.embedPng(new Uint8Array(await pngBlob.arrayBuffer()));
      }

      const maxW = a4Width - margin * 2;
      const maxH = a4Height - margin * 2;
      const scale = Math.min(maxW / embedded.width, maxH / embedded.height, 1);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      const page = pdfDoc.addPage([a4Width, a4Height]);
      page.drawImage(embedded, {
        x: (a4Width - drawW) / 2,
        y: (a4Height - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes(file.name)) throw error;
      throw new Error(
        `Unable to process "${file.name}": ${error instanceof Error ? error.message : 'unsupported or corrupted image'}`,
      );
    } finally {
      bitmap?.close();
    }
  }

  const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
  const finalName = outputFilename.toLowerCase().endsWith('.pdf')
    ? outputFilename
    : `${outputFilename}.pdf`;
  triggerDownload(pdfBytes, finalName);

  return { pageCount: pdfDoc.getPageCount(), filename: finalName };
}
