import { PDFDocument, degrees } from 'pdf-lib';

export type PdfResult = { bytes: Uint8Array; filename: string; pageCount?: number };

function outputName(source: string, suffix: string) {
  const stem = source.replace(/\.pdf$/i, '').replace(/[^a-z0-9-_]/gi, '-') || 'document';
  return `${stem}-${suffix}.pdf`;
}

export function validatePageOrder(order: number[], totalPages: number): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error('The source PDF must contain at least one page.');
  }
  if (order.length !== totalPages || order.some((index) =>
    !Number.isInteger(index) || index < 0 || index >= totalPages
  ) || new Set(order).size !== totalPages) {
    throw new Error('Page order must contain every source page exactly once.');
  }
  return [...order];
}

function validatePageIndices(indices: number[], totalPages: number, label: string): number[] {
  if (indices.some((index) => !Number.isInteger(index) || index < 0 || index >= totalPages)) {
    throw new Error(`${label} contains an invalid source page index.`);
  }
  return [...new Set(indices)];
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

export async function mergePdfs(
  files: { file: File; pageRange?: string; rotation?: number }[] | File[],
): Promise<PdfResult> {
  const normalized: { file: File; pageRange?: string; rotation?: number }[] = files.map((item) =>
    item instanceof File ? { file: item } : item,
  );
  if (normalized.length === 0) {
    throw new Error('Select at least one PDF file to prepare a merged preview.');
  }
  const invalidFile = normalized.find(({ file }) => {
    const hasPdfExtension = /\.pdf$/i.test(file.name);
    const declaredType = file.type.trim().toLowerCase();
    const hasCompatibleMime = !declaredType || declaredType === 'application/pdf';
    return !hasPdfExtension || !hasCompatibleMime;
  });
  if (invalidFile) {
    throw new Error(`"${invalidFile.file.name}" is not a PDF file. Remove it and try again.`);
  }

  const merged = await PDFDocument.create();
  for (const item of normalized) {
    const source = await PDFDocument.load(await item.file.arrayBuffer());
    const totalPages = source.getPageCount();
    const indices = item.pageRange
      ? parsePageRange(item.pageRange, totalPages)
      : source.getPageIndices();
    const copied = await merged.copyPages(source, indices);
    copied.forEach((page) => {
      if (item.rotation) {
        page.setRotation(degrees(((page.getRotation().angle + item.rotation) % 360 + 360) % 360));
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


export function resolveSourcePageOrder(pageIds: string[], sourcePageCount: number): number[] {
  if (pageIds.length !== sourcePageCount) {
    throw new Error('The current page arrangement no longer matches the source PDF. Reopen the source before splitting or extracting.');
  }
  const indices = pageIds.map((id) => {
    const match = id.match(/-(\d+)$/);
    return match ? Number(match[1]) - 1 : -1;
  });
  if (indices.some((index) => !Number.isInteger(index) || index < 0 || index >= sourcePageCount)
    || new Set(indices).size !== sourcePageCount) {
    throw new Error('The page arrangement contains inserted, duplicated, or unmapped pages. Split and Extract require original source pages.');
  }
  return indices;
}

export async function splitPdfIntoPages(file: File, pageOrder?: number[]): Promise<PdfResult[]> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const count = source.getPageCount();
  if (count < 2) {
    throw new Error('This PDF has only one page, so it cannot be split into multiple files.');
  }
  const order = validatePageOrder(pageOrder ?? source.getPageIndices(), count);
  const results: PdfResult[] = [];
  for (const [position, sourceIndex] of order.entries()) {
    const output = await PDFDocument.create();
    const [page] = await output.copyPages(source, [sourceIndex]);
    output.addPage(page);
    results.push({
      bytes: await output.save({ useObjectStreams: true }),
      filename: outputName(file.name, `page-${position + 1}-source-${sourceIndex + 1}`),
      pageCount: 1,
    });
  }
  return results;
}

export async function reorderPagesInPdf(file: File, pageOrder: number[]): Promise<PdfResult> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const order = validatePageOrder(pageOrder, source.getPageCount());
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, order);
  copied.forEach((page) => output.addPage(page));
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'reordered'),
    pageCount: output.getPageCount(),
  };
}

export async function rotatePagesInPdf(file: File, pageIndices: number[], angle = 90): Promise<PdfResult> {
  if (!Number.isFinite(angle) || angle % 90 !== 0) {
    throw new Error('Rotation must be a finite multiple of 90 degrees.');
  }
  const source = await PDFDocument.load(await file.arrayBuffer());
  const indices = validatePageIndices(pageIndices, source.getPageCount(), 'Rotation selection');
  const selected = new Set(indices);
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, source.getPageIndices());
  copied.forEach((page, index) => {
    if (selected.has(index)) {
      page.setRotation(degrees(((page.getRotation().angle + angle) % 360 + 360) % 360));
    }
    output.addPage(page);
  });
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'rotated'),
    pageCount: output.getPageCount(),
  };
}

export async function deletePagesFromPdf(file: File, pageIndices: number[]): Promise<PdfResult> {
  const source = await PDFDocument.load(await file.arrayBuffer());
  const indices = validatePageIndices(pageIndices, source.getPageCount(), 'Deletion selection');
  if (indices.length === source.getPageCount()) {
    throw new Error('A PDF must retain at least one page.');
  }
  const removed = new Set(indices);
  const remaining = source.getPageIndices().filter((index) => !removed.has(index));
  const output = await PDFDocument.create();
  const copied = await output.copyPages(source, remaining);
  copied.forEach((page) => output.addPage(page));
  return {
    bytes: await output.save({ useObjectStreams: true }),
    filename: outputName(file.name, 'edited'),
    pageCount: output.getPageCount(),
  };
}
