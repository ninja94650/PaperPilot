import type { DocumentRecord, PdfPageItem, RevisionEntry } from '../types/paperpilot';

export const INITIAL_DOCUMENT_NAME = '';
export const INITIAL_DOCUMENT_SIZE = '';

export const INITIAL_PAGES: PdfPageItem[] = [];

export const INITIAL_REVISIONS: RevisionEntry[] = [];

export const LIBRARY_DOCUMENTS: DocumentRecord[] = [];

export function clonePages(pages: PdfPageItem[]): PdfPageItem[] {
  return pages.map((page) => ({
    ...page,
    blocks: page.blocks.map((block) => ({
      ...block,
      metrics: block.metrics ? block.metrics.map((m) => ({ ...m })) : undefined,
    })),
    drawings: page.drawings.map((stroke) => ({
      ...stroke,
      points: stroke.points.map((pt) => ({ ...pt })),
    })),
  }));
}
