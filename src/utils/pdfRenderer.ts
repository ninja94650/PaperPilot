import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfPageItem } from '../types/paperpilot';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface RenderedPdfResult {
  pageCount: number;
  kb: number;
  pages: PdfPageItem[];
}

export async function renderPdfWithPdfJs(file: File): Promise<RenderedPdfResult> {
  const kb = Math.max(1, Math.round(file.size / 1024));
  const buffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: buffer });
  const pdf = await loadingTask.promise;

  const totalPages = pdf.numPages;
  // Keep the complete document available to the editor for ordinary-sized PDFs.
  // The UI reports when an unusually large file exceeds this safety limit.
  const maxPagesToRender = Math.min(totalPages, 200);
  const baseTitle = file.name.replace(/\.pdf$/i, '');
  const pages: PdfPageItem[] = [];

  for (let pageNum = 1; pageNum <= maxPagesToRender; pageNum += 1) {
    const page = await pdf.getPage(pageNum);
    const baseViewport = page.getViewport({ scale: 1 });
    // Render crisp high-resolution preview matching true text, colors, and design
    const targetScale = Math.min(2, Math.max(1.25, 1100 / Math.max(baseViewport.width, 1)));
    const viewport = page.getViewport({ scale: targetScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');

    let renderedImage: string | undefined;
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({
        canvasContext: ctx,
        viewport,
      } as Parameters<typeof page.render>[0]).promise;
      renderedImage = canvas.toDataURL('image/jpeg', 0.9);
    }

    let extractedText = '';
    try {
      const textContent = await page.getTextContent();
      extractedText = textContent.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim();
    } catch {
      extractedText = '';
    }

    const previewTitle =
      extractedText.length > 0
        ? extractedText.slice(0, 42)
        : totalPages === 1
          ? baseTitle
          : `${baseTitle} — Page ${pageNum}`;

    pages.push({
      id: `upload-${Date.now()}-${pageNum}`,
      title: previewTitle,
      rot: 0,
      watermark: false,
      blocks: [],
      drawings: [],
      renderedImage,
      width: Math.round(baseViewport.width),
      height: Math.round(baseViewport.height),
      extractedText,
    });
  }

  return { pageCount: totalPages, kb, pages };
}
