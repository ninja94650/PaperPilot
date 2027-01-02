import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { PdfPageItem } from '../types/paperpilot';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorkerUrl;

export interface RenderedPdfResult {
  pageCount: number;
  kb: number;
  pages: PdfPageItem[];
  previewWarning?: string;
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
  const warnings: string[] = [];
  if (totalPages > maxPagesToRender) warnings.push(`Only the first ${maxPagesToRender} of ${totalPages} pages are loaded into the editor.`);

  try {
    for (let pageNum = 1; pageNum <= maxPagesToRender; pageNum += 1) {
      const page = await pdf.getPage(pageNum);
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const maxDimensionScale = 14000 / Math.max(baseViewport.width, baseViewport.height, 1);
        const pixelBudgetScale = Math.sqrt(10_000_000 / Math.max(1, baseViewport.width * baseViewport.height));
        const targetScale = Math.max(0.25, Math.min(2, 1100 / Math.max(baseViewport.width, 1), maxDimensionScale, pixelBudgetScale));
        const viewport = page.getViewport({ scale: targetScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        const ctx = canvas.getContext('2d');
        let renderedImage: string | undefined;
        let pageWarning: string | undefined;
        if (ctx) {
          try {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            await page.render({ canvasContext: ctx, viewport } as Parameters<typeof page.render>[0]).promise;
            renderedImage = canvas.toDataURL('image/jpeg', 0.88);
          } catch (error) {
            pageWarning = error instanceof Error ? error.message : 'Preview rendering failed.';
            warnings.push(`Page ${pageNum}: ${pageWarning}`);
          }
        } else {
          pageWarning = 'The browser could not allocate a preview canvas.';
          warnings.push(`Page ${pageNum}: ${pageWarning}`);
        }

        let extractedText = '';
        try {
          const textContent = await page.getTextContent();
          extractedText = textContent.items
            .map((item) => ('str' in item ? item.str : ''))
            .join(' ')
            .replace(/\\s+/g, ' ')
            .trim();
        } catch {
          extractedText = '';
        }

        const previewTitle = extractedText.length > 0
          ? extractedText.slice(0, 42)
          : totalPages === 1 ? baseTitle : `${baseTitle} — Page ${pageNum}`;
        pages.push({
          id: `upload-${Date.now()}-${pageNum}`,
          title: previewTitle,
          rot: 0,
          watermark: false,
          blocks: pageWarning ? [{ id: `preview-warning-${pageNum}`, kind: 'paragraph', text: `Preview unavailable for this page: ${pageWarning}. The original PDF page remains available for source-preserving operations.` }] : [],
          drawings: [],
          renderedImage,
          width: Math.round(baseViewport.width),
          height: Math.round(baseViewport.height),
          extractedText,
        });
        page.cleanup();
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Unable to process this page.';
        warnings.push(`Page ${pageNum}: ${message}`);
        pages.push({
          id: `upload-${Date.now()}-${pageNum}`,
          title: `${baseTitle} — Page ${pageNum}`,
          rot: 0,
          watermark: false,
          blocks: [{ id: `preview-error-${pageNum}`, kind: 'paragraph', text: `This page could not be previewed: ${message}. The original PDF is unchanged.` }],
          drawings: [],
          width: 595,
          height: 842,
        });
      }
    }
  } finally {
    await loadingTask.destroy();
  }

  return { pageCount: totalPages, kb, pages, previewWarning: warnings.length ? warnings.join(' ') : undefined };
}
