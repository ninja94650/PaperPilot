import React, { useState } from 'react';
import {
  ArrowRight,
  Clock,
  Download,
  FileEdit,
  FileText,
  FolderOpen,
  GitMerge,
  Images,
  Lock,
  LogIn,
  LogOut,
  Presentation,
  RotateCw,
  Scissors,
  ShieldCheck,
  Stamp,
  Trash2,
  Upload,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { ApiJobRecord } from '../lib/workspaceApi';
import type { DocumentRecord, NavRoute, RevisionEntry } from '../types/paperpilot';
import { exportPagesToPdf, imagesToPdf } from '../utils/pdfEngine';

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
    title: 'Images to PDF',
    desc: 'Convert PNG and JPEG images into a print-ready A4 PDF locally.',
    category: 'Studio',
    route: 'picture-studio' as NavRoute,
    icon: Images,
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
  {
    title: 'Password Protection',
    desc: 'Lock sensitive sessions with client-side protection flags.',
    category: 'Protect',
    route: 'pdf-studio' as NavRoute,
    icon: Lock,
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
  onLogJob,
  onClearLocalWorkspace,
}: SecondaryViewsProps) {
  const { user, isNinjaAdmin, signIn, signOut } = useAuth();
  const [toolFilter, setToolFilter] = useState<'All' | 'Organize' | 'Protect' | 'Studio'>('All');
  const [draftTitle, setDraftTitle] = useState('Q1 Executive Memo');
  const [draftText, setDraftText] = useState(
    'PaperPilot runs document editing and PDF assembly locally inside the browser without uploading files to external servers.\n\nNext Milestones:\n1. Finalize Q4 board financials and sign off.\n2. Archive approved PDF copies in local library.',
  );
  const [imageFiles, setImageFiles] = useState<File[]>([]);
  const [imageStatus, setImageStatus] = useState<string>('');
  const [isConverting, setIsConverting] = useState(false);

  const handleImageSelection = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []).filter(
      (f) =>
        f.type === 'image/png' ||
        f.type === 'image/jpeg' ||
        /\.(png|jpe?g)$/i.test(f.name),
    );
    if (selected.length) {
      setImageFiles((prev) => [...prev, ...selected]);
      setImageStatus('');
    }
    e.target.value = '';
  };

  const handleConvertImages = async () => {
    if (!imageFiles.length) return;
    setIsConverting(true);
    setImageStatus('');
    try {
      const result = await imagesToPdf(imageFiles, 'paperpilot-images.pdf');
      setImageStatus(`Exported ${result.filename} (${result.pageCount} page${result.pageCount === 1 ? '' : 's'}).`);
      onLogJob('image-to-pdf', `Converted ${imageFiles.length} image(s) to PDF`, result.pageCount);
    } catch (err) {
      setImageStatus(err instanceof Error ? err.message : 'Unable to convert images.');
    } finally {
      setIsConverting(false);
    }
  };

  const handleExportWordDraft = async () => {
    const lines = draftText.split('\n').filter((l) => l.trim().length > 0);
    await exportPagesToPdf(`${draftTitle.trim().replace(/[^a-zA-Z0-9_-]+/g, '_') || 'Draft'}.pdf`, [
      {
        id: `export-draft-${Date.now()}`,
        title: draftTitle.trim() || 'Draft',
        rot: 0,
        watermark: false,
        drawings: [],
        blocks: [
          { id: 'dh', kind: 'heading', text: draftTitle.trim() || 'Draft' },
          ...lines.map((line, i) => ({
            id: `dp-${i}`,
            kind: 'paragraph' as const,
            text: line.trim(),
          })),
        ],
      },
    ]);
    onLogJob('word-to-pdf', `Exported draft "${draftTitle}" to PDF`, 1);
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
              Every tool runs directly inside your browser via pdf-lib.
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
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-5xl w-full mx-auto flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">
              Word Studio
            </h1>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Draft locally and convert directly to PDF Studio or download as PDF.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleExportWordDraft}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export PDF</span>
            </button>
            <button
              type="button"
              onClick={() => onSendDraftToPdfStudio(draftTitle, draftText.split('\n'))}
              className="px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer"
            >
              Open in PDF Studio
            </button>
          </div>
        </div>
        <input
          type="text"
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          placeholder="Document title"
          className="w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low px-4 py-3 font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
        />
        <textarea
          value={draftText}
          onChange={(e) => setDraftText(e.target.value)}
          rows={14}
          className="w-full rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-6 font-body text-sm text-light-on-surface dark:text-dark-on-surface leading-relaxed focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
        />
      </div>
    );
  }

  if (route === 'picture-studio') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-5xl w-full mx-auto flex flex-col gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">
              Picture Studio
            </h1>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Convert PNG &amp; JPEG images into a single A4 PDF directly in your browser.
            </p>
          </div>
          <button
            type="button"
            disabled={!imageFiles.length || isConverting}
            onClick={handleConvertImages}
            className="inline-flex items-center gap-2 px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>{isConverting ? 'Converting...' : 'Export Images to PDF'}</span>
          </button>
        </div>

        <label className="rounded-xl border border-dashed border-light-outline dark:border-dark-outline bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-8 flex flex-col items-center text-center gap-3 cursor-pointer hover:border-light-primary dark:hover:border-dark-primary transition-colors">
          <div className="w-11 h-11 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center">
            <Upload className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">
              Click to select PNG or JPEG images
            </p>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
              Each image becomes one centered A4 PDF page · No server upload
            </p>
          </div>
          <input
            type="file"
            multiple
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            onChange={handleImageSelection}
            className="sr-only"
          />
        </label>

        {imageStatus && (
          <p className="font-mono text-xs text-light-success dark:text-dark-success">{imageStatus}</p>
        )}

        {imageFiles.length > 0 && (
          <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
            {imageFiles.map((file, idx) => (
              <div
                key={`${file.name}-${idx}`}
                className="px-4 py-3 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <Images className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                      {file.name}
                    </p>
                    <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                      Page {idx + 1} · {Math.max(1, Math.round(file.size / 1024))} KB
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setImageFiles((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error cursor-pointer"
                  aria-label={`Remove ${file.name}`}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (route === 'presentation-studio') {
    return (
      <div className="flex-1 px-4 sm:px-6 py-6 max-w-5xl w-full mx-auto flex flex-col gap-5">
        <div className="rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-8 flex flex-col items-center text-center gap-4">
          <div className="w-12 h-12 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center">
            <Presentation className="w-6 h-6" />
          </div>
          <div>
            <h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">
              Presentation Studio
            </h1>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1 max-w-md">
              Organize slide decks locally and export print-ready handouts to PDF. Full PPTX conversion workers are planned on the 0.2 roadmap.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pdf-studio')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Launch PDF Studio</span>
          </button>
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
