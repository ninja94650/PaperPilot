import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bold,
  Clock,
  ChevronDown,
  ChevronUp,
  Download,
  FileEdit,
  FileText,
  FolderOpen,
  Heading2,
  Italic,
  GitMerge,
  Images,
  Lock,
  LogIn,
  LogOut,
  Presentation,
  Plus,
  RotateCw,
  Scissors,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
  List,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { ApiJobRecord } from '../lib/workspaceApi';
import type { DocumentRecord, NavRoute, RevisionEntry } from '../types/paperpilot';
import { exportPagesToPdf, imagesToPdf } from '../utils/pdfEngine';
import { exportWordDraftAsDocx } from '../utils/docxExport';
import { importDocxAsText } from '../utils/docxImport';
import { importPptxAsText } from '../utils/pptxImport';
import { exportPresentationAsPptx } from '../utils/pptxExport';

interface PictureAsset { id: string; file: File; previewUrl: string; }
interface StudioSlide { id: string; title: string; body: string; }

function renderWordInline(value: string): React.ReactNode[] {
  const tokens = value.split(/(\*\*\*[^*]+\*\*\*|\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|`[^`]+`)/g);
  return tokens.map((token, index) => {
    if (token.startsWith('***') && token.endsWith('***')) return <strong key={index}><em>{token.slice(3, -3)}</em></strong>;
    if ((token.startsWith('**') && token.endsWith('**')) || (token.startsWith('__') && token.endsWith('__'))) return <strong key={index}>{token.slice(2, -2)}</strong>;
    if ((token.startsWith('*') && token.endsWith('*')) || (token.startsWith('_') && token.endsWith('_'))) return <em key={index}>{token.slice(1, -1)}</em>;
    if (token.startsWith('`') && token.endsWith('`')) return <code key={index} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.9em]">{token.slice(1, -1)}</code>;
    return <React.Fragment key={index}>{token}</React.Fragment>;
  });
}

function readLocalText(key: string, fallback: string): string {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

function readLocalDraft<T>(key: string, fallback: T): T {
  try { const raw = localStorage.getItem(key); return raw ? (JSON.parse(raw) as T) : fallback; } catch { return fallback; }
}

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface SecondaryViewsProps {
  route: Exclude<NavRoute, 'pdf-studio'>;
  documentName: string;
  pageCount: number;
  revisions: RevisionEntry[];
  libraryDocs: DocumentRecord[];
  recentJobs: ApiJobRecord[];
  theme: 'dark' | 'light';
  storageMode: 'firebase-cloud' | 'supabase';
  onToggleTheme: () => void;
  onNavigate: (route: NavRoute) => void;
  onOpenDocumentInStudio: (name: string, size: string) => void;
  onDeleteDocument: (id: string) => void;
  onSendDraftToPdfStudio: (title: string, bodyLines: string[]) => void;
  onSendSlidesToPdfStudio: (slides: { title: string; body: string }[]) => void;
  onLogJob: (tool: string, label: string, pageCount: number) => void;
  onClearLocalWorkspace: () => Promise<void>;
}

const TOOL_CARDS = [
  {
    title: 'Edit PDF Document',
    desc: 'Modify text, add annotations, place signatures, and manage pages.',
    category: 'Studio',
    route: 'pdf-studio' as NavRoute,
    icon: FileEdit,
  },
  {
    title: 'Merge PDFs',
    desc: 'Combine multiple local PDF documents into a single ordered file.',
    category: 'Organize',
    route: 'pdf-studio' as NavRoute,
    icon: GitMerge,
  },
  {
    title: 'Split & Extract Pages',
    desc: 'Isolate and download individual pages client-side with pdf-lib.',
    category: 'Organize',
    route: 'pdf-studio' as NavRoute,
    icon: Scissors,
  },
  {
    title: 'Picture Studio',
    desc: 'Preview, queue, reorder, and convert PNG, JPEG, or WebP images to PDF.',
    category: 'Studio',
    route: 'picture-studio' as NavRoute,
    icon: Images,
  },
  {
    title: 'Word Studio',
    desc: 'Write text-first documents with Markdown shortcuts, local drafts, and DOCX/PDF export.',
    category: 'Studio',
    route: 'word-studio' as NavRoute,
    icon: FileText,
  },
  {
    title: 'Presentation Studio',
    desc: 'Import PPTX slide text, create and reorder text-first slides, and export editable PPTX or PDF handouts.',
    category: 'Studio',
    route: 'presentation-studio' as NavRoute,
    icon: Presentation,
  },
  {
    title: 'Rotate Pages',
    desc: 'Fix portrait or landscape orientation in 90-degree increments.',
    category: 'Organize',
    route: 'pdf-studio' as NavRoute,
    icon: RotateCw,
  },
  {
    title: 'Watermark & Redact',
    desc: 'Stamp confidential notices or mask sensitive lines before sharing.',
    category: 'Protect',
    route: 'pdf-studio' as NavRoute,
    icon: Stamp,
  },
];

export function SecondaryViews({
  route,
  documentName,
  pageCount,
  revisions,
  libraryDocs,
  recentJobs,
  theme,
  storageMode,
  onToggleTheme,
  onNavigate,
  onOpenDocumentInStudio,
  onDeleteDocument,
  onSendDraftToPdfStudio,
  onSendSlidesToPdfStudio,
  onLogJob,
  onClearLocalWorkspace,
}: SecondaryViewsProps) {
  const { user, isNinjaAdmin, signIn, signOut } = useAuth();
  const [toolFilter, setToolFilter] = useState<'All' | 'Organize' | 'Protect' | 'Studio'>('All');
  const [draftTitle, setDraftTitle] = useState(() => readLocalText('paperpilot-word-title', 'Q1 Executive Memo'));
  const [draftText, setDraftText] = useState(() => readLocalText('paperpilot-word-body', 'Start writing your document here.\n\nUse **bold**, *italic*, ## headings, and - bullets.'));
  const [wordStatus, setWordStatus] = useState('');
  const wordTextAreaRef = useRef<HTMLTextAreaElement>(null);
  const docxFileInputRef = useRef<HTMLInputElement>(null);
  const pptxFileInputRef = useRef<HTMLInputElement>(null);
  const [imageFiles, setImageFiles] = useState<PictureAsset[]>([]);
  const [imageStatus, setImageStatus] = useState<string>('');
  const [isConverting, setIsConverting] = useState(false);
  const [slides, setSlides] = useState<StudioSlide[]>(() => readLocalDraft('paperpilot-presentation-slides', [
    { id: 'slide-1', title: 'Your presentation title', body: 'Introduce the topic and the outcome you want your audience to remember.' },
    { id: 'slide-2', title: 'Key points', body: 'Add the most important facts, decisions, or milestones.' },
    { id: 'slide-3', title: 'Next steps', body: 'Summarize actions, owners, and what happens next.' },
  ]));
  const [activeSlideId, setActiveSlideId] = useState('slide-1');
  const [slideStatus, setSlideStatus] = useState('');
  const activeSlide = slides.find((slide) => slide.id === activeSlideId) ?? slides[0];

  useEffect(() => {
    try { localStorage.setItem('paperpilot-word-title', draftTitle); localStorage.setItem('paperpilot-word-body', draftText); } catch { /* local editing remains available */ }
  }, [draftTitle, draftText]);
  useEffect(() => {
    try { localStorage.setItem('paperpilot-presentation-slides', JSON.stringify(slides)); } catch { /* local editing remains available */ }
  }, [slides]);

    const handleImageSelection = async (files: FileList | File[]) => {
    const selected = Array.from(files);
    const accepted = selected.filter((file) => /\.(png|jpe?g|webp)$/i.test(file.name) && (!file.type || file.type.startsWith('image/')));
    const rejected = selected.length - accepted.length;
    const oversized = accepted.filter((file) => file.size > 20 * 1024 * 1024);
    const ready = accepted.filter((file) => file.size <= 20 * 1024 * 1024);
    try {
      const assets = await Promise.all(ready.map((file) => new Promise<PictureAsset>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => typeof reader.result === 'string' ? resolve({ id: file.name + '-' + file.size + '-' + file.lastModified + '-' + Math.random(), file, previewUrl: reader.result }) : reject(new Error('Could not preview ' + file.name));
        reader.onerror = () => reject(new Error('Could not read ' + file.name));
        reader.readAsDataURL(file);
      })));
      setImageFiles((prev) => [...prev, ...assets]);
      setImageStatus([assets.length ? 'Added ' + assets.length + ' image(s).' : '', rejected ? rejected + ' unsupported file(s) skipped.' : '', oversized.length ? oversized.length + ' file(s) exceeded the 20 MB limit.' : ''].filter(Boolean).join(' '));
    } catch (error) { setImageStatus(error instanceof Error ? error.message : 'Unable to read selected images.'); }
  };

    const handleConvertImages = async () => {
    if (!imageFiles.length) return;
    setIsConverting(true);
    setImageStatus('');
    try {
      const result = await imagesToPdf(imageFiles.map((asset) => asset.file), 'paperpilot-images.pdf');
      setImageStatus(`Exported ${result.filename} (${result.pageCount} page${result.pageCount === 1 ? '' : 's'}).`);
      onLogJob('image-to-pdf', `Converted ${imageFiles.length} image(s) to PDF`, result.pageCount);
    } catch (err) {
      setImageStatus(err instanceof Error ? err.message : 'Unable to convert images.');
    } finally {
      setIsConverting(false);
    }
  };

  const handleExportWordDraft = async () => {
    const lines = draftText.split('\n').filter((line) => line.trim());
    const page = { id: 'word-export-' + Date.now(), title: draftTitle || 'Draft', rot: 0, watermark: false, drawings: [], blocks: [
      { id: 'word-heading', kind: 'heading' as const, text: draftTitle || 'Draft' },
      ...lines.map((line, index) => ({ id: 'word-line-' + index, kind: 'paragraph' as const, text: line.trim() })),
    ] };
    await exportPagesToPdf((draftTitle.trim().replace(/[^a-zA-Z0-9_-]+/g, '_') || 'Draft') + '.pdf', [page]);
    onLogJob('word-to-pdf', 'Exported draft ' + draftTitle + ' to PDF', 1);
  };

  const handleImportWordDocx = async (file?: File) => {
    if (!file) return;
    setWordStatus('Reading DOCX…');
    try {
      const imported = await importDocxAsText(file);
      setDraftTitle(imported.title);
      setDraftText(imported.body);
      setWordStatus('Imported text from ' + file.name + '. The original DOCX layout, images, tables, headers, and advanced formatting are not preserved in this text-first editor.');
      onLogJob('word-import-docx', 'Imported DOCX text from ' + file.name, 1);
    } catch (error) {
      setWordStatus(error instanceof Error ? error.message : 'Unable to import this DOCX file.');
    } finally {
      if (docxFileInputRef.current) docxFileInputRef.current.value = '';
    }
  };

  const handleExportWordDocx = () => {
    try {
      exportWordDraftAsDocx(draftTitle, draftText);
      setWordStatus('Downloaded editable Word document (.docx). Text, headings, lists, bold, italic, and inline code are included; advanced Word layout and media are not yet supported.');
      onLogJob('word-export-docx', 'Exported Word Studio draft as DOCX', 1);
    } catch (error) {
      setWordStatus(error instanceof Error ? error.message : 'Unable to create DOCX file.');
    }
  };

  const insertWordFormatting = (prefix: string, suffix = prefix) => {
    const field = wordTextAreaRef.current;
    if (!field) return;
    const start = field.selectionStart, end = field.selectionEnd;
    const selected = draftText.slice(start, end) || 'text';
    setDraftText(draftText.slice(0, start) + prefix + selected + suffix + draftText.slice(end));
    requestAnimationFrame(() => { field.focus(); field.setSelectionRange(start + prefix.length, start + prefix.length + selected.length); });
  };

  const exportWordDraft = (format: 'md' | 'txt' | 'html') => {
    const safeTitle = draftTitle.trim().replace(/[^a-zA-Z0-9_-]+/g, '_') || 'PaperPilot_Draft';
    if (format === 'html') {
      const escaped = draftText.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const title = draftTitle.replace(/&/g, '&amp;').replace(/</g, '&lt;');
      downloadTextFile(safeTitle + '.html', '<!doctype html><html lang="en"><meta charset="utf-8"><title>' + title + '</title><body><h1>' + title + '</h1><pre style="white-space:pre-wrap;font:16px/1.6 Arial,sans-serif">' + escaped + '</pre></body></html>', 'text/html;charset=utf-8');
    } else {
      downloadTextFile(safeTitle + '.' + format, format === 'txt' ? draftText.replace(/[*#_]/g, '') : draftText, format === 'md' ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8');
    }
    onLogJob('word-export-' + format, 'Downloaded Word Studio draft as ' + format.toUpperCase(), 1);
  };

  const addSlide = () => {
    const slide = { id: 'slide-' + Date.now(), title: 'Slide ' + (slides.length + 1), body: 'Add your talking points here.' };
    setSlides((prev) => [...prev, slide]); setActiveSlideId(slide.id); setSlideStatus('Slide added · saved locally');
  };
  const updateActiveSlide = (patch: Partial<StudioSlide>) => {
    if (!activeSlide) return;
    setSlides((prev) => prev.map((slide) => slide.id === activeSlide.id ? { ...slide, ...patch } : slide));
    setSlideStatus('Draft saved locally');
  };
  const moveSlide = (index: number, direction: -1 | 1) => {
    const target = index + direction; if (target < 0 || target >= slides.length) return;
    setSlides((prev) => { const next = [...prev]; [next[index], next[target]] = [next[target], next[index]]; return next; });
  };
  const presentationPages = slides.map((slide, index) => ({
    id: slide.id, title: slide.title || 'Slide ' + (index + 1), rot: 0, watermark: false, drawings: [],
    blocks: [{ id: slide.id + '-heading', kind: 'heading' as const, text: slide.title || 'Slide ' + (index + 1) }, ...slide.body.split('\n').filter(Boolean).map((line, lineIndex) => ({ id: slide.id + '-line-' + lineIndex, kind: 'paragraph' as const, text: line }))],
  }));
  const exportPresentationPdf = async () => {
    if (!presentationPages.length) return;
    await exportPagesToPdf('paperpilot-presentation-handout.pdf', presentationPages);
    setSlideStatus('Exported ' + presentationPages.length + ' slides as a PDF handout.');
    onLogJob('presentation-to-pdf', 'Exported ' + presentationPages.length + '-slide PDF handout', presentationPages.length);
  };
  const sendSlidesToPdfStudio = () => onSendSlidesToPdfStudio(slides.map(({ title, body }) => ({ title, body })));

  const handleImportPresentationPptx = async (file?: File) => {
    if (!file) return;
    setSlideStatus('Reading PPTX…');
    try {
      const imported = await importPptxAsText(file);
      const nextSlides = imported.slides.map((slide, index) => ({ id: 'pptx-import-' + Date.now() + '-' + index, title: slide.title, body: slide.body }));
      setSlides(nextSlides);
      setActiveSlideId(nextSlides[0]?.id ?? '');
      setSlideStatus('Imported ' + nextSlides.length + ' slide(s) from ' + file.name + '. Text only: images, shapes, themes, layouts, masters, animations, notes, and detailed formatting are not preserved.');
      onLogJob('presentation-import-pptx', 'Imported ' + nextSlides.length + ' PPTX slides from ' + file.name, nextSlides.length);
    } catch (error) {
      setSlideStatus(error instanceof Error ? error.message : 'Unable to import this PPTX file.');
    } finally {
      if (pptxFileInputRef.current) pptxFileInputRef.current.value = '';
    }
  };

  const handleExportPresentationPptx = () => {
    try {
      exportPresentationAsPptx(slides.map(({ title, body }) => ({ title, body })), 'PaperPilot Presentation');
      setSlideStatus('Downloaded editable PowerPoint file (.pptx). This export contains the current text-based slide content.');
      onLogJob('presentation-to-pptx', 'Exported ' + slides.length + '-slide PPTX presentation', slides.length);
    } catch (error) {
      setSlideStatus(error instanceof Error ? error.message : 'Unable to create PPTX file.');
    }
  };

    if (route === 'dashboard') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-7xl w-full mx-auto flex flex-col gap-6">
        <section className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
              Welcome back, Alex
            </h1>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              Browser-side document workspace · Zero server uploads
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pdf-studio')}
            className="ultron-glow-cta inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity whitespace-nowrap shrink-0"
          >
            <span>Open PDF Studio</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Active Document
            </p>
            <p className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface mt-1 truncate">
              {documentName}
            </p>
            <p className="font-mono text-[11px] text-light-success dark:text-dark-success mt-1 tabular-nums">
              {pageCount} pages · Ready
            </p>
          </div>
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Library Documents
            </p>
            <p className="font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface mt-1 tabular-nums">
              {libraryDocs.length}
            </p>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              {storageMode === 'supabase' ? 'Supabase synced' : 'Firebase Cloud synced'}
            </p>
          </div>
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4">
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Saved Revisions
            </p>
            <p className="font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface mt-1 tabular-nums">
              {revisions.length}
            </p>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              pdf-lib local engine
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-hidden">
          <div className="px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between">
            <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
              Recent Documents
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('my-files')}
              className="text-xs font-medium text-light-primary dark:text-dark-primary hover:underline cursor-pointer"
            >
              View all
            </button>
          </div>
          <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {libraryDocs.slice(0, 4).map((doc) => (
              <div
                key={doc.id}
                className="px-4 py-3 flex items-center justify-between gap-4 hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                      {doc.name}
                    </p>
                    <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      {doc.kind} · {doc.pages} pages · {doc.size} · {doc.updatedAt}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onOpenDocumentInStudio(doc.name, doc.size);
                    onNavigate('pdf-studio');
                  }}
                  className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer whitespace-nowrap shrink-0"
                >
                  Open
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    );
  }

  if (route === 'all-tools' || route === 'pdf-tools') {
    const visibleTools =
      toolFilter === 'All'
        ? TOOL_CARDS
        : TOOL_CARDS.filter((t) => t.category === toolFilter);

    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-7xl w-full mx-auto flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
              {route === 'pdf-tools' ? 'PDF Tools' : 'All Tools'}
            </h1>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
              Browser-based document workspaces with local-first editing and export.
            </p>
          </div>
          <div className="flex items-center gap-1 p-1 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
            {(['All', 'Studio', 'Organize', 'Protect'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setToolFilter(cat)}
                className={`px-3 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  toolFilter === cat
                    ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                    : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {visibleTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.title}
                type="button"
                onClick={() => onNavigate(tool.route)}
                className="text-left rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:border-light-primary dark:hover:border-dark-primary p-5 flex flex-col gap-3 transition-colors cursor-pointer"
              >
                <div className="w-9 h-9 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center">
                  <Icon className="w-[18px] h-[18px]" />
                </div>
                <div>
                  <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {tool.category}
                  </p>
                  <h2 className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface mt-0.5">
                    {tool.title}
                  </h2>
                  <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 leading-relaxed">
                    {tool.desc}
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (route === 'word-studio') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-[1500px] w-full mx-auto flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">Word Studio</h1><p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">Local writing workspace · autosaved in this browser</p></div>
          <div className="flex flex-wrap gap-2">
            <input ref={docxFileInputRef} type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" className="hidden" onChange={(event) => { void handleImportWordDocx(event.target.files?.[0]); }} />
            <button type="button" onClick={() => docxFileInputRef.current?.click()} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer">Import .docx</button>
            <button type="button" onClick={() => exportWordDraft('md')} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer">Download .md</button><button type="button" onClick={() => exportWordDraft('txt')} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer">Download .txt</button>
            <button type="button" onClick={handleExportWordDocx} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer">Download .docx</button>
            <button type="button" onClick={() => exportWordDraft('html')} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer">Download .html</button>
            <button type="button" onClick={handleExportWordDraft} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer"><Download className="w-3.5 h-3.5" /> Export PDF</button>
            <button type="button" onClick={() => onSendDraftToPdfStudio(draftTitle, draftText.split('\n'))} className="px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer">Open in PDF Studio</button>
          </div>
        </div>
        {wordStatus && <p role="status" className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">{wordStatus}</p>}
        <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-3 flex flex-col gap-3">
          <input type="text" value={draftTitle} onChange={(event) => setDraftTitle(event.target.value)} placeholder="Document title" className="w-full rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface px-4 py-3 font-headline text-lg font-semibold text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary" />
          <div className="flex flex-wrap items-center gap-1.5 border-y border-light-outline-variant dark:border-dark-outline-variant py-2">
            <button type="button" onClick={() => insertWordFormatting('**')} className="p-2 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high" aria-label="Bold"><Bold className="w-4 h-4" /></button>
            <button type="button" onClick={() => insertWordFormatting('*')} className="p-2 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high" aria-label="Italic"><Italic className="w-4 h-4" /></button>
            <button type="button" onClick={() => insertWordFormatting('## ', '')} className="p-2 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high" aria-label="Heading"><Heading2 className="w-4 h-4" /></button>
            <button type="button" onClick={() => insertWordFormatting('- ', '')} className="p-2 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high" aria-label="Bullet list"><List className="w-4 h-4" /></button>
            <span className="ml-auto font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">{draftText.trim() ? draftText.trim().split(/\s+/).length : 0} words · {draftText.length} characters</span>
          </div>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
            <div className="flex flex-col gap-2"><label className="font-mono text-[10px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">Editor · Markdown shortcuts</label>
              <textarea ref={wordTextAreaRef} value={draftText} onChange={(event) => setDraftText(event.target.value)} rows={22} spellCheck className="w-full min-h-[480px] resize-y rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface dark:bg-dark-surface p-5 font-mono text-sm text-light-on-surface dark:text-dark-on-surface leading-7 focus:outline-none focus:border-light-primary" placeholder="Start writing your document..." />
            </div>
            <div className="flex flex-col gap-2"><label className="font-mono text-[10px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">Live document preview</label>
              <article className="min-h-[480px] rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-white text-slate-900 p-6 sm:p-8 shadow-inner overflow-auto"><h1 className="text-2xl font-bold mb-5">{draftTitle || 'Untitled document'}</h1>
                {draftText.split('\n').map((line, index) => {
                  if (line.startsWith('## ')) return <h2 key={index} className="text-lg font-semibold mt-4 mb-2">{renderWordInline(line.slice(3))}</h2>;
                  if (line.startsWith('# ')) return <h2 key={index} className="text-xl font-bold mt-4 mb-2">{renderWordInline(line.slice(2))}</h2>;
                  if (line.startsWith('- ')) return <p key={index} className="ml-5">• {renderWordInline(line.slice(2))}</p>;
                  if (/^\d+\.\s/.test(line)) return <p key={index} className="ml-5">{renderWordInline(line)}</p>;
                  return <p key={index} className="min-h-6 mb-2 whitespace-pre-wrap">{renderWordInline(line)}</p>;
                })}
              </article>
            </div>
          </div>
          <p className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">Current scope: local text/Markdown editing with basic DOCX text import and DOCX/PDF/HTML/Markdown export. DOCX layout, tables, images, headers, footers, and advanced formatting are not preserved; this is not a full Office round-trip editor.</p>
        </div>
      </div>
    );
  }

    if (route === 'picture-studio') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-[1500px] w-full mx-auto flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div><h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">Picture Studio</h1><p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">PNG · JPEG · WebP to print-ready A4 PDF · local processing</p></div>
          <div className="flex gap-2">
            <button type="button" onClick={() => setImageFiles([])} disabled={!imageFiles.length || isConverting} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer disabled:opacity-40">Clear queue</button>
            <button type="button" disabled={!imageFiles.length || isConverting} onClick={handleConvertImages} className="inline-flex items-center gap-2 px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer disabled:opacity-50"><Download className="w-4 h-4" /><span>{isConverting ? 'Converting...' : 'Export ' + imageFiles.length + ' image(s) to PDF'}</span></button>
          </div>
        </div>
        <label onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void handleImageSelection(event.dataTransfer.files); }} className="rounded-xl border border-dashed border-light-outline dark:border-dark-outline bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-8 flex flex-col items-center text-center gap-3 cursor-pointer hover:border-light-primary dark:hover:border-dark-primary transition-colors">
          <div className="w-11 h-11 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center"><Upload className="w-5 h-5" /></div>
          <div><p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">Add images to your conversion queue</p><p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">Each image becomes one centered A4 page · 20 MB maximum per image · no upload</p></div>
          <input type="file" multiple accept="image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp" onChange={(event) => { if (event.target.files) void handleImageSelection(event.target.files); event.target.value = ''; }} className="sr-only" />
        </label>
        {imageStatus && <p role="status" className="font-mono text-xs text-light-success dark:text-dark-success">{imageStatus}</p>}
        {imageFiles.length > 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
            {imageFiles.map((asset, index) => (
              <article key={asset.id} className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-3 flex gap-3 min-w-0">
                <img src={asset.previewUrl} alt={asset.file.name} className="w-24 h-24 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant object-contain bg-white shrink-0" />
                <div className="min-w-0 flex-1"><p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface truncate">{asset.file.name}</p><p className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">Page {index + 1} · {(asset.file.size / 1024).toFixed(0)} KB</p><button type="button" onClick={() => setImageFiles((prev) => prev.filter((item) => item.id !== asset.id))} className="mt-3 text-xs text-light-error dark:text-dark-error cursor-pointer">Remove</button></div>
              </article>
            ))}
          </div>
        ) : <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant text-center py-8">Your image queue is empty. Select or drop images above to get started.</p>}
      </div>
    );
  }

    if (route === 'presentation-studio') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-[1500px] w-full mx-auto flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">Presentation Studio</h1><p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">Local slide builder · autosaved in this browser</p></div>
          <div className="flex flex-wrap gap-2"><input ref={pptxFileInputRef} type="file" accept=".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation" className="hidden" onChange={(event) => { void handleImportPresentationPptx(event.target.files?.[0]); }} /><button type="button" onClick={() => pptxFileInputRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer"><Upload className="w-4 h-4" /> Import .pptx</button><button type="button" onClick={addSlide} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer"><Plus className="w-4 h-4" /> Add slide</button><button type="button" onClick={exportPresentationPdf} disabled={!slides.length} className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer disabled:opacity-50"><Download className="w-4 h-4" /> Export PDF handout</button><button type="button" onClick={handleExportPresentationPptx} disabled={!slides.length} className="px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium cursor-pointer">Export .pptx</button><button type="button" onClick={sendSlidesToPdfStudio} disabled={!slides.length} className="px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer disabled:opacity-50">Open in PDF Studio</button></div>
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-4 min-h-[620px]">
          <aside className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-3 flex flex-col gap-2"><div className="flex items-center justify-between px-1 pb-1"><span className="font-mono text-[10px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">Slides · {slides.length}</span><button type="button" onClick={addSlide} aria-label="Add slide" className="p-1.5 rounded hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high"><Plus className="w-4 h-4" /></button></div>
            {slides.map((slide, index) => <div key={slide.id} className={'rounded-lg border p-2 flex items-center gap-2 ' + (slide.id === activeSlide?.id ? 'border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-high' : 'border-light-outline-variant dark:border-dark-outline-variant')}><button type="button" onClick={() => setActiveSlideId(slide.id)} className="flex-1 min-w-0 text-left"><span className="block font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">SLIDE {index + 1}</span><span className="block text-xs font-medium text-light-on-surface dark:text-dark-on-surface truncate">{slide.title || 'Untitled slide'}</span></button><div className="flex flex-col"><button type="button" disabled={index === 0} onClick={() => moveSlide(index, -1)} aria-label={'Move slide ' + (index + 1) + ' up'} className="p-0.5 disabled:opacity-25"><ChevronUp className="w-3.5 h-3.5" /></button><button type="button" disabled={index === slides.length - 1} onClick={() => moveSlide(index, 1)} aria-label={'Move slide ' + (index + 1) + ' down'} className="p-0.5 disabled:opacity-25"><ChevronDown className="w-3.5 h-3.5" /></button></div><button type="button" disabled={slides.length === 1} onClick={() => { const next = slides.filter((item) => item.id !== slide.id); setSlides(next); if (activeSlideId === slide.id) setActiveSlideId(next[Math.max(0, index - 1)].id); }} aria-label={'Delete slide ' + (index + 1)} className="p-1 text-light-on-surface-variant hover:text-light-error disabled:opacity-25"><Trash2 className="w-3.5 h-3.5" /></button></div>)}
          </aside>
          <section className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 sm:p-6 flex flex-col gap-4">
            {activeSlide ? <><div className="flex items-center justify-between gap-2"><span className="font-mono text-[10px] uppercase tracking-wider text-light-on-surface-variant dark:text-dark-on-surface-variant">Slide editor</span><span role="status" className="font-mono text-[10px] text-light-success dark:text-dark-success">{slideStatus || 'Autosaved locally'}</span></div>
              <div className="aspect-video max-h-[520px] w-full mx-auto rounded-xl border border-light-outline-variant bg-white text-slate-900 shadow-inner p-6 sm:p-10 flex flex-col justify-center gap-5"><input value={activeSlide.title} onChange={(event) => updateActiveSlide({ title: event.target.value })} placeholder="Slide title" className="w-full bg-transparent text-2xl sm:text-4xl font-bold text-slate-900 border-b border-slate-200 pb-3 focus:outline-none focus:border-blue-500" /><textarea value={activeSlide.body} onChange={(event) => updateActiveSlide({ body: event.target.value })} rows={6} placeholder="Add slide content. Use a new line for each bullet." className="w-full resize-none bg-transparent text-sm sm:text-lg text-slate-700 leading-relaxed focus:outline-none" /></div>
              <p className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">Current scope: text-first slide drafting, PPTX text import/export, reorder, local autosave, and PDF handouts. Import does not preserve images, shapes, themes, layouts, masters, animations, notes, or advanced formatting.</p></> : <p className="text-sm text-light-on-surface-variant">Add a slide to begin.</p>}
          </section>
        </div>
      </div>
    );
  }

    if (route === 'my-files' || route === 'recent-documents') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-7xl w-full mx-auto flex flex-col gap-5">
        <div>
          <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
            {route === 'my-files' ? 'My Files' : 'Recent Documents'}
          </h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            Cloud library ({storageMode === 'supabase' ? 'Supabase' : 'Firebase Cloud'}) · Click any file to open in PDF Studio.
          </p>
        </div>
        <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-light-outline-variant dark:border-dark-outline-variant font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <th className="py-3 px-4 font-medium">Name</th>
                <th className="py-3 px-4 font-medium">Type</th>
                <th className="py-3 px-4 font-medium text-right">Pages</th>
                <th className="py-3 px-4 font-medium text-right">Size</th>
                <th className="py-3 px-4 font-medium">Updated</th>
                <th className="py-3 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant text-sm">
              {libraryDocs.map((doc) => (
                <tr
                  key={doc.id}
                  className="hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors"
                >
                  <td className="py-3 px-4 font-medium text-light-on-surface dark:text-dark-on-surface flex items-center gap-2.5">
                    {route === 'my-files' ? (
                      <FolderOpen className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
                    ) : (
                      <Clock className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
                    )}
                    <span>{doc.name}</span>
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {doc.kind}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-light-on-surface dark:text-dark-on-surface">
                    {doc.pages}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-right tabular-nums text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {doc.size}
                  </td>
                  <td className="py-3 px-4 font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                    {doc.updatedAt}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDocumentInStudio(doc.name, doc.size);
                          onNavigate('pdf-studio');
                        }}
                        className="px-3 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer"
                      >
                        Open
                      </button>
                      {route === 'my-files' && !doc.id.startsWith('doc-') && (
                        <button
                          type="button"
                          onClick={() => onDeleteDocument(doc.id)}
                          aria-label={`Delete ${doc.name}`}
                          className="p-1 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (route === 'revision-history') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-5xl w-full mx-auto flex flex-col gap-5">
        <div>
          <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
            Revision History
          </h1>
          <p className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
            {documentName} · Local session snapshots &amp; processing jobs
          </p>
        </div>

        <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
          {revisions.map((rev) => (
            <div key={rev.id} className="p-4 flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                  {rev.version} · {rev.label}
                </p>
                <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 tabular-nums">
                  {rev.author} · {rev.timestamp} · {rev.pageCount} pages
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('pdf-studio')}
                className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer"
              >
                Open PDF
              </button>
            </div>
          ))}
        </div>

        {recentJobs.length > 0 && (
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-hidden">
            <div className="px-4 py-3 border-b border-light-outline-variant dark:border-dark-outline-variant">
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                Processing Jobs (/api/jobs)
              </h2>
            </div>
            <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {recentJobs.slice(0, 8).map((job) => (
                <div key={job.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono text-xs text-light-on-surface dark:text-dark-on-surface">
                      {job.tool}
                    </p>
                    <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      {new Date(job.created_at).toLocaleTimeString()}
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-light-success dark:text-dark-success">
                    {job.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  if (route === 'settings' || route === 'profile') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-3xl w-full mx-auto flex flex-col gap-5">
        <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
          {route === 'profile' ? 'Account Profile' : 'Settings'}
        </h1>
        <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Account'}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-full object-cover shrink-0"
                />
              ) : (
                <span className="w-10 h-10 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-sm font-semibold flex items-center justify-center shrink-0">
                  {user
                    ? (user.displayName || user.email || 'U')
                        .split(/\s+/)
                        .map((p) => p[0])
                        .join('')
                        .slice(0, 2)
                        .toUpperCase()
                    : 'PP'}
                </span>
              )}
              <div className="min-w-0">
                <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                  {user
                    ? isNinjaAdmin
                      ? `Ninja (${user.email})`
                      : user.displayName || user.email
                    : 'Guest Session'}
                </p>
                <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                  {user
                    ? `Cloud Workspace · ${user.email}`
                    : 'Sign in with Google to sync documents across devices'}
                </p>
              </div>
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => {
                  void signOut();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void signIn();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium hover:opacity-95 cursor-pointer shrink-0"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>
            )}
          </div>
          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                Color Theme
              </p>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Currently using {theme === 'dark' ? 'Dark (Ultron)' : 'Light'} workspace mode
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer"
            >
              Switch to {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
          <div className="p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <ShieldCheck className="w-5 h-5 text-light-success dark:text-dark-success" />
              <div>
                <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                  Storage &amp; Backend Mode
                </p>
                <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  {storageMode === 'supabase'
                    ? 'Connected to Supabase Auth, Postgres metadata, and private documents bucket.'
                    : 'Connected to Firebase Cloud (Firestore database & Google Sign-In) with encrypted per-user access.'}
                </p>
              </div>
            </div>
            <span className="font-mono text-xs text-light-success dark:text-dark-success shrink-0">
              {storageMode === 'supabase' ? 'Supabase' : 'Cloud'}
            </span>
          </div>
          <div className="p-4 flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                Clear Active Draft
              </p>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Clears the current editor draft and returns to the empty upload screen.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onClearLocalWorkspace();
              }}
              className="px-3 py-1.5 rounded border border-light-error/40 text-xs font-medium text-light-error dark:text-dark-error hover:bg-light-error-container/40 dark:hover:bg-dark-error-container/40 cursor-pointer shrink-0"
            >
              Clear Draft
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Help & Support
  return (
    <div className="flex-1 px-4 sm:px-6 py-6 max-w-3xl w-full mx-auto flex flex-col gap-5">
      <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
        Help &amp; Support
      </h1>
      <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-3 text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
        <p className="text-light-on-surface dark:text-dark-on-surface font-medium">
          Quick Tips for PDF Studio
        </p>
        <p>Click directly on any heading, paragraph, or text box inside a page to edit it inline.</p>
        <p>Use the tabbed ribbon above the canvas to add annotations, freehand drawings, signatures, watermarks, or reorder pages.</p>
        <p>Use Picture Studio to convert PNG or JPEG images into a multi-page A4 PDF, or Word Studio to draft text and export directly to PDF.</p>
        <p>Click Export PDF at any time to generate and download a real PDF file directly in your browser using pdf-lib.</p>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => onNavigate('pdf-studio')}
            className="px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer"
          >
            Back to PDF Studio
          </button>
        </div>
      </div>
    </div>
  );
}
