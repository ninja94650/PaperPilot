import type { DocumentRecord, PdfPageItem, RevisionEntry } from '../types/paperpilot';

export const INITIAL_DOCUMENT_NAME = 'Q4_Financial_Summary.pdf';
export const INITIAL_DOCUMENT_SIZE = '2.4 MB';

export const INITIAL_PAGES: PdfPageItem[] = [
  {
    id: 'page-1',
    title: 'Executive Revenue & Margin Overview',
    rot: 0,
    watermark: false,
    drawings: [],
    blocks: [
      {
        id: 'p1-h1',
        kind: 'heading',
        text: 'Executive Revenue & Margin Overview',
      },
      {
        id: 'p1-body1',
        kind: 'paragraph',
        text: 'Total recognized revenue for Q4 reached $18.4M, driven by recurring enterprise renewals and reduced onboarding cycle times across North America and EMEA.',
      },
      {
        id: 'p1-metrics',
        kind: 'metrics',
        text: 'Key Q4 Financial Metrics',
        metrics: [
          { label: 'Gross Margin', value: '74.2%' },
          { label: 'Net Retention', value: '118%' },
          { label: 'OpEx Ratio', value: '28.6%' },
        ],
      },
    ],
  },
  {
    id: 'page-2',
    title: 'Regional Breakdown & Cost Structure',
    rot: 0,
    watermark: false,
    drawings: [],
    blocks: [
      {
        id: 'p2-h1',
        kind: 'heading',
        text: 'Regional Breakdown & Cost Structure',
      },
      {
        id: 'p2-body1',
        kind: 'paragraph',
        text: 'North America contributed 62% of net new ARR, while EMEA expanded by 24% quarter-over-quarter following localized compliance rollouts.',
      },
      {
        id: 'p2-body2',
        kind: 'paragraph',
        text: 'Infrastructure unit costs declined 11% through batched document rendering and client-side PDF processing.',
      },
    ],
  },
  {
    id: 'page-3',
    title: 'Quarterly Cash Flow & Operating Reserve',
    rot: 0,
    watermark: false,
    drawings: [],
    blocks: [
      {
        id: 'p3-h1',
        kind: 'heading',
        text: 'Quarterly Cash Flow & Operating Reserve',
      },
      {
        id: 'p3-body1',
        kind: 'paragraph',
        text: 'Operating cash flow closed at $4.9M with 18 months of liquid reserve maintained across treasury instruments.',
      },
    ],
  },
  {
    id: 'page-4',
    title: 'FY2027 Forecast & Risk Assumptions',
    rot: 0,
    watermark: false,
    drawings: [],
    blocks: [
      {
        id: 'p4-h1',
        kind: 'heading',
        text: 'FY2027 Forecast & Risk Assumptions',
      },
      {
        id: 'p4-body1',
        kind: 'paragraph',
        text: 'Baseline guidance assumes 22% annual expansion with stable enterprise churn below 4%.',
      },
    ],
  },
];

export const INITIAL_REVISIONS: RevisionEntry[] = [
  {
    id: 'rev-4',
    version: 'v4',
    label: 'Saved · Current working copy',
    timestamp: 'Dec 16, 2026 · 09:28',
    author: 'Alex Kim',
    pageCount: 4,
  },
  {
    id: 'rev-3',
    version: 'v3',
    label: 'Updated regional ARR commentary',
    timestamp: 'Dec 15, 2026 · 17:42',
    author: 'Alex Kim',
    pageCount: 4,
  },
  {
    id: 'rev-2',
    version: 'v2',
    label: 'Added FY2027 forecast assumptions page',
    timestamp: 'Dec 14, 2026 · 11:15',
    author: 'Maya Chen',
    pageCount: 4,
  },
  {
    id: 'rev-1',
    version: 'v1',
    label: 'Imported initial executive draft',
    timestamp: 'Dec 12, 2026 · 14:03',
    author: 'Alex Kim',
    pageCount: 3,
  },
];

export const LIBRARY_DOCUMENTS: DocumentRecord[] = [
  {
    id: 'doc-1',
    name: 'Q4_Financial_Summary.pdf',
    kind: 'PDF',
    pages: 4,
    size: '2.4 MB',
    updatedAt: 'Today, 09:28',
    status: 'Saved · v4',
  },
  {
    id: 'doc-2',
    name: 'Vendor_MSA_Redline_2027.pdf',
    kind: 'PDF',
    pages: 12,
    size: '1.8 MB',
    updatedAt: 'Yesterday, 16:12',
    status: 'Signed locally',
  },
  {
    id: 'doc-3',
    name: 'Product_Roadmap_Q1_Brief.docx',
    kind: 'DOCX',
    pages: 6,
    size: '840 KB',
    updatedAt: 'Dec 14, 2026',
    status: 'Draft',
  },
  {
    id: 'doc-4',
    name: 'Board_Update_Deck_FY26.pptx',
    kind: 'PPTX',
    pages: 18,
    size: '5.2 MB',
    updatedAt: 'Dec 11, 2026',
    status: 'Reviewed',
  },
  {
    id: 'doc-5',
    name: 'Brand_Guidelines_Cover.png',
    kind: 'PNG',
    pages: 1,
    size: '1.1 MB',
    updatedAt: 'Dec 09, 2026',
    status: 'Ready',
  },
];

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
