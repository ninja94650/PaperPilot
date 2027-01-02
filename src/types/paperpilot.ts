export type NavRoute =
  | 'dashboard'
  | 'all-tools'
  | 'pdf-tools'
  | 'pdf-studio'
  | 'picture-studio'
  | 'word-studio'
  | 'presentation-studio'
  | 'my-files'
  | 'recent-documents'
  | 'revision-history'
  | 'settings'
  | 'help'
  | 'profile'
  | 'admin';

export type RibbonTab = 'home' | 'annotate' | 'organize' | 'protect' | 'view';

export type EditorTool = 'select' | 'text' | 'highlight' | 'draw' | 'redact';

export type BlockKind =
  | 'heading'
  | 'paragraph'
  | 'metrics'
  | 'textbox'
  | 'image'
  | 'link'
  | 'strikeout'
  | 'note'
  | 'signature'
  | 'checkbox'
  | 'highlight'
  | 'redact';

export interface MetricCardItem {
  label: string;
  value: string;
}

export interface PageBlock {
  id: string;
  kind: BlockKind;
  text: string;
  meta?: string;
  imageData?: string;
  checked?: boolean;
  metrics?: MetricCardItem[];
}

export interface DrawingStroke {
  id: string;
  points: { x: number; y: number }[];
  color: string;
  width: number;
}

export interface PdfPageItem {
  id: string;
  title: string;
  rot: number;
  watermark: boolean;
  blocks: PageBlock[];
  drawings: DrawingStroke[];
  renderedImage?: string;
  width?: number;
  height?: number;
  extractedText?: string;
}

export interface RevisionEntry {
  id: string;
  version: string;
  label: string;
  timestamp: string;
  author: string;
  pageCount: number;
}

export interface DocumentRecord {
  id: string;
  name: string;
  kind: 'PDF' | 'DOCX' | 'PPTX' | 'PNG';
  pages: number;
  size: string;
  updatedAt: string;
  status: string;
  isStarred?: boolean;
}

export interface PdfProtectionOptions {
  passwordEnabled: boolean;
  passwordHint: string;
  flattenAnnotations: boolean;
  preserveBookmarks: boolean;
}
