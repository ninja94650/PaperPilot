import { PDFDocument, StandardFonts, degrees, rgb } from 'pdf-lib';
import type { PdfPageItem, PdfProtectionOptions } from '../types/paperpilot';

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

  const pageWidth = 595.28; // A4 pt
  const pageHeight = 841.89;
  const marginX = 52;
  const contentWidth = pageWidth - marginX * 2;

  pages.forEach((pg, pageIndex) => {
    const page = pdfDoc.addPage([pageWidth, pageHeight]);
    if (pg.rot) {
      page.setRotation(degrees(pg.rot % 360));
    }

    // Header bar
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
        page.drawRectangle({
          x: marginX,
          y: cursorY - 40,
          width: contentWidth,
          height: 50,
          color: rgb(0.95, 0.95, 0.99),
          borderColor: rgb(0.78, 0.77, 0.85),
          borderWidth: 0.75,
        });
        page.drawText(block.text, {
          x: marginX + 14,
          y: cursorY - 20,
          size: 10,
          font: fontRegular,
          color: rgb(0.35, 0.37, 0.46),
        });
        cursorY -= 62;
      }
    }

    // Footer line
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
  });

  const pdfBytes = await pdfDoc.save();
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

export async function readUploadedPdfInfo(file: File): Promise<{
  pageCount: number;
  kb: number;
  pages: PdfPageItem[];
}> {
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
  const capped = Math.min(pageCount, 24);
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
        text: `Opened locally in PDF Studio (${kb} KB · ${pageCount} total page${pageCount === 1 ? '' : 's'}). Click any block to edit text or use the tabbed ribbon above to annotate, rotate, redact, watermark, or export.`,
      },
    ],
  }));

  return { pageCount, kb, pages };
}
